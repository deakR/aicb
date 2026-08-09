import { CONFIG } from "../../config.js";
import { logger } from "../logger.js";

// USER AUTHENTICATION (per-customer login for booking)

export async function authenticateUser(
  username: string,
  password: string
): Promise<{ token: string; userId: number; customerId: number; partnerId?: number; name: string }> {
  const authRes = await fetch(`${CONFIG.API_BASE_URL}/api/authenticate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username,
      password,
      appName: CONFIG.AUTH_APP_NAME,
      rememberMe: false,
    }),
  });

  if (!authRes.ok) {
    throw new Error(`Login failed: HTTP ${authRes.status}`);
  }

  const authData = (await authRes.json()) as { id_token?: string };
  if (!authData.id_token) throw new Error("Invalid credentials");

  const token = authData.id_token;

  const acctRes = await fetch(`${CONFIG.API_BASE_URL}/api/account`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!acctRes.ok) throw new Error(`Failed to fetch account: HTTP ${acctRes.status}`);

  const acct = (await acctRes.json()) as { id: number; firstName?: string; lastName?: string; login?: string; partnerId?: number };
  const name = [acct.firstName, acct.lastName].filter(Boolean).join(" ") || acct.login || "there";

  let customerId = acct.id;
  let partnerId = acct.partnerId || null;
  try {
    const custRes = await fetch(`${CONFIG.API_BASE_URL}/api/query/get-logined-customer-details?userId=${acct.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (custRes.ok) {
      const custData = await custRes.json();
      if (custData && custData.result) {
        if (custData.result.customerId) {
          customerId = custData.result.customerId;
        }
        if (custData.result.partnerId) {
          partnerId = custData.result.partnerId;
        }
        logger.info("[Auth] Resolved customer profile", { userId: acct.id, customerId, partnerId });
      }
    }
  } catch (err: any) {
    logger.warn("[Auth] Failed to fetch customer details", { error: err.message });
  }

  logger.info("[UserAuth] Authenticated user", { userId: acct.id, customerId, partnerId });
  return { token, userId: acct.id, customerId, partnerId: partnerId || undefined, name };
}

export interface FamilyMember {
  id: number;
  name: string;
  relation: string;
  age: number;
  gender: string;
  partnerId?: number;
}

// fetches the caller's real family circle, never fall back to placeholder people on failure
export async function getFamilyMembers(token: string, customerId: number): Promise<FamilyMember[]> {
  const res = await fetch(`${CONFIG.API_BASE_URL}/api/query/family-and-friends?size=100&page=0&customerId=${customerId}`, {
    headers: { "Authorization": `Bearer ${token}`, "Accept": "application/json" },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) {
    throw new Error(`family-and-friends fetch failed: HTTP ${res.status}`);
  }

  const data = await res.json();
  const list = data?.result?.familyCircleDTOList;
  if (!Array.isArray(list)) {
    throw new Error("family-and-friends response missing familyCircleDTOList");
  }

  return list.map((item: any) => ({
    id: item.customerDetailsOfFamilyMember?.id || item.userInformationDTO?.id || item.familyMemberId || item.id,
    name: item.familyMemberName || item.customerDetailsOfFamilyMember?.customerName || item.userInformationDTO?.firstName || "Family Member",
    relation: item.relationShipName || item.relationsDTO?.name || "Family Member",
    age: item.customerDetailsOfFamilyMember?.age || item.userInformationDTO?.age || 0,
    gender: item.customerDetailsOfFamilyMember?.gender || item.userInformationDTO?.gender || "Unknown",
    partnerId: item.familyMemberPartnerId || item.customerDetailsOfFamilyMember?.partnerId || item.partnerId
  }));
}
