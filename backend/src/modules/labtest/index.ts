// Lab test module: manifest-driven search, booking, and receipt flow.
import { BotModule, ExtractedParameters, ChatBlock } from "../../types.js";
import { searchLabTests, getLabTestProviders, getLabTestsForCompany, searchLabCompanies, createLabReceipt, getLabReceiptDetails, LABORATORY_URL } from "../../lib/medvibesApi.js";
import { CONFIG } from "../../config.js";
import { logger } from "../../lib/logger.js";
import { LabTestManifest } from "./manifest.js";
import { buildPendingReservationResponse, buildPaymentStatusResponse, buildExecutionErrorResponse } from "../../lib/responseTemplates.js";
import { buildSearchFormResponse, buildAuthRequiredResponse } from "../../core/genericFlow.js";
import { resolveLocation, sortByDistance, formatDistance, formatLocationForSummary } from "../../lib/location.js";
import { resolvePatientDisplay, resolveBookedForId, resolveBookingCustomerId, formatSearchCriteria, mapWithConcurrency, stripCategoryWords, stripRequestWords, LAB_TEST_CATEGORY_WORDS } from "../../lib/utils.js";
import { deriveParameterSchema } from "../../core/manifestSchema.js";
import { matchProviderName, formatSuggestions } from "../../lib/nameMatch.js";

const { zodSchema: labTestParamsSchema, jsonSchema: labTestParamsJsonSchema } = deriveParameterSchema(LabTestManifest);

export const LabTestModule: BotModule = {
  intent: "labtest",
  description: "User wants to book a diagnostic lab test, blood test, panel, checkup, or find laboratory locations.",
  rules: [
    "Extract labName ONLY if a specific laboratory or diagnostic company name is mentioned (e.g. Apollo Diagnostics, Thyrocare).",
    "Extract labTestName if a specific medical diagnostic test is requested (e.g. CBC, blood test, thyroid panel, sugar test).",
    "Extract dateStr if they specify a booking date.",
  ],
  examples: [
    { input: "book a blood test at thyrocare", output: { intent: "labtest", parameters: { labTestName: "blood test", labName: "thyrocare" } as any, reply: null } },
    { input: "i need a thyroid panel diagnostic", output: { intent: "labtest", parameters: { labTestName: "thyroid panel" } as any, reply: null } },
    { input: "book a health checkup lab test", output: { intent: "labtest", parameters: { labTestName: "health checkup" } as any, reply: null } },
    { input: "diagnostics near me for blood sugar test", output: { intent: "labtest", parameters: { labTestName: "blood sugar test" } as any, reply: null } },
    { input: "schedule a CBC test at Aster Labs for tomorrow", output: { intent: "labtest", parameters: { labTestName: "CBC", labName: "Aster Labs", dateStr: "tomorrow" } as any, reply: null } },
  ],
  keywords: ["lab", "test", "panel", "cbc", "diagnostics", "checkup", "blood test", "thyroid", "urine test"],
  parameterSchema: labTestParamsSchema,
  parameterJsonSchema: labTestParamsJsonSchema,
  prefill: (params: ExtractedParameters | null) => ({
    labTestName: params?.labTestName || null,
    labName: params?.labName || null,
    dateStr: params?.dateStr || null,
    locationQuery: params?.locationQuery || null,
  }),
  search: async (data: any, session?: any, location?: any) => {
    const labQuery = String(data.labName || "").trim();
    // Strip the generic category words a user naturally adds ("...lab test", "...panel").
    // Deliberately NOT falling back to labName here: feeding a lab's name into the *test*
    // search is what made a lab-only search return nothing ("AQ LABORATORY" matches no test name).
    const rawTestQuery = data.labTestName || data.q || "";
    const testQuery = stripCategoryWords(stripRequestWords(rawTestQuery) || rawTestQuery, LAB_TEST_CATEGORY_WORDS);
    const q = rawTestQuery || labQuery;

    if (!rawTestQuery && !labQuery) {
      return buildSearchFormResponse(LabTestManifest, data, "Please enter a Test or Package Name, or a Lab, to search:");
    }

    // Resolve a named lab to real company records up front. This does two
    // things the old inline name-substring filter couldn't: it scopes the
    // provider lookup by the *queried* lab's id (rather than by whichever
    // company happened to own the test record), and it lets an unknown lab
    // name fail loudly instead of quietly widening the search.
    let matchedLabs: any[] = [];
    let correctedLabName: string | undefined;
    let resolvedLabName = labQuery;
    if (labQuery) {
      matchedLabs = await searchLabCompanies(labQuery);
      if (matchedLabs.length === 0) {
        // searchLabCompanies only does substring matching, so a misspelling
        // lands here. Fall back to the full catalogue and let the tiered
        // matcher decide whether this is a typo worth correcting or a name
        // worth asking about.
        const allLabs = await searchLabCompanies("");
        const match = matchProviderName(allLabs, labQuery, (l: any) => l.name || l.companyName || "");
        if (match.kind === "none") {
          return buildSearchFormResponse(
            LabTestManifest,
            { ...data, labName: "" },
            `I couldn't find a lab called **${labQuery}**. Try a different name, or leave it blank to search every lab:`
          );
        }
        if (match.kind === "suggestions") {
          return buildSearchFormResponse(
            LabTestManifest,
            { ...data, labName: "" },
            `I couldn't find a lab called **${labQuery}**. Did you mean ${formatSuggestions(match.names)}?`
          );
        }
        matchedLabs = [match.item];
        resolvedLabName = match.matchedName;
        if (match.kind === "corrected") correctedLabName = match.matchedName;
      }
    }
    const matchedLabIds = new Set(matchedLabs.map((l) => Number(l.id)));

    const searchLocation = data.locationLat != null && data.locationLng != null
      ? { lat: Number(data.locationLat), lng: Number(data.locationLng) }
      : await resolveLocation(data.locationQuery, location);

    const customerId = Number(session?.customerId) || undefined;
    let providerRows: any[];

    if (!rawTestQuery && matchedLabs.length > 0) {
      // Lab-only search — show that lab's own catalogue. Going through
      // searchLabTests() here would search test *names* for the lab's name
      // and always come back empty.
      const catalogueLists = await mapWithConcurrency(matchedLabs, 5, async (lab) => {
        const tests = await getLabTestsForCompany(Number(lab.id));
        return tests
          .filter((t: any) => t?.id && t.isActive !== false)
          .map((test: any) => ({ lab: { ...lab, id: lab.id, name: lab.name }, test }));
      });
      providerRows = catalogueLists.flat();
    } else if (!session?.token) {
      // This branch needs search-lab-test / test-by-company-id, both 401 for a
      // guest. Reached when a lab-name search matched no company, so the
      // manifest's searchRequiresAuth predicate could not catch it up front.
      return buildAuthRequiredResponse(LabTestManifest);
    } else {
      // Fetch every matching test (not just the first page) and look up
      // providers for all of them in parallel — a narrow top-N cut here was
      // silently hiding real, active, sometimes-cheaper labs from results.
      const testCandidates = await searchLabTests(testQuery || rawTestQuery, session?.token, 100);
      const scopedCompanyId = matchedLabs.length === 1 ? Number(matchedLabs[0].id) : undefined;
      const providerRowLists = await mapWithConcurrency(testCandidates, 10, async (test) => {
        const providers = await getLabTestProviders(Number(test.id), session?.token, customerId, scopedCompanyId);
        const rows: any[] = [];
        for (const provider of providers) {
          const availableTest = (provider.availableTests || []).find((t: any) => Number(t.id) === Number(test.id)) || test;
          // Match on the resolved ids first; keep the name check as a fallback
          // for records whose provider id doesn't line up with the
          // company record, so this stays a superset of the old filter.
          if (resolvedLabName &&
              !matchedLabIds.has(Number(provider.id)) &&
              !(provider.name || "").toLowerCase().includes(resolvedLabName.toLowerCase())) continue;
          rows.push({
            lab: { ...provider, id: provider.id, name: provider.name },
            test: availableTest
          });
        }
        return rows;
      });
      providerRows = providerRowLists.flat();
    }

    // Resolve lab coordinates if missing on provider objects
    await mapWithConcurrency(providerRows, 10, async (row) => {
      const rawLat = row.lab.latitude ?? row.lab.lat ?? row.lab.locationLat ?? row.lab.companyDto?.latitude;
      const rawLng = row.lab.longitude ?? row.lab.lng ?? row.lab.locationLng ?? row.lab.companyDto?.longitude;
      if (rawLat != null && rawLng != null) {
        row.lab._lat = Number(rawLat);
        row.lab._lng = Number(rawLng);
      } else {
        const queryLoc = row.lab.district || row.lab.city || row.lab.address || row.lab.name;
        if (queryLoc) {
          const loc = await resolveLocation(queryLoc);
          if (loc) {
            row.lab._lat = loc.lat;
            row.lab._lng = loc.lng;
          }
        }
      }
    });

    const rows = sortByDistance(providerRows, searchLocation, (row: any) => ({
      lat: row.lab._lat ?? row.lab.latitude ?? row.lab.lat,
      lng: row.lab._lng ?? row.lab.longitude ?? row.lab.lng,
    }));

    const displayQuery = [resolvedLabName, testQuery].filter(Boolean).join(" ") || q || "Lab Test";
    const criteriaDesc = formatSearchCriteria(
      [testQuery && `**${testQuery}**`, resolvedLabName && `at **${resolvedLabName}**`, data.locationQuery && `near **${formatLocationForSummary(data.locationQuery)}**`],
      { separator: ", ", fallback: `**"${displayQuery}"**` }
    );
    // A lab-only search has no test to name, so the usual "for <criteria>"
    // would read "for at **AQ LABORATORY**".
    const criteriaPhrase = testQuery ? `for ${criteriaDesc}` : criteriaDesc;
    // Say so when the typed name was corrected, rather than quietly showing a
    // different lab's tests under the name the user typed.
    const correctionNote = correctedLabName
      ? `No lab called **${labQuery}** — showing **${correctedLabName}** instead.\n\n`
      : "";

    if (rows.length === 0) {
      return buildSearchFormResponse(
        LabTestManifest,
        { ...data, labTestName: testQuery, labName: resolvedLabName },
        `${correctionNote}No lab centers found ${criteriaPhrase}. Try another search:`
      );
    }

    const count = rows.length;
    const blocks: ChatBlock[] = [
      {
        type: "object_picker",
        objectType: "lab_test",
        items: rows.map(({ lab: l, test, distance }: any) => {
          const labName = l.name || l.companyName || "Diagnostic Center";
          const locationStr = l.district || l.city || l.location || "";
          const distStr = formatDistance(distance);
          const subtitleParts = [labName];
          if (locationStr) subtitleParts.push(locationStr);
          if (distStr) subtitleParts.push(distStr);

          return {
            id: `${l.id}-${test.id}`,
            title: test.testName || test.name || `Lab Test ${test.id}`,
            subtitle: subtitleParts.join(" • "),
            badge: `₹${test.amount ?? test.price ?? 0}`,
            imageUrl: l.imageUrl || l.logoUrl,
            // The main site has no per-test page, so link the laboratory that
            // offers it — the closest thing to a details page for this card.
            ...(l.id ? { linkUrl: `${LABORATORY_URL}/${l.id}`, linkLabel: "View lab" } : {}),
            payload: {
              type: "flow_event",
              domain: "lab_test",
              step: "select_labtest",
              action: "selected",
              data: {
                labObj: l,
                labTestObj: test,
                labName,
                labTestName: test.testName || test.name || testQuery,
                // Only carry a date the user actually chose. Emitting null
                // here used to overwrite the schedule form's own default date
                // with nothing, so the booking ended up with no date at all.
                ...(data.dateStr ? { dateStr: data.dateStr } : {})
              }
            }
          };
        })
      }
    ];

    return {
      text: `${correctionNote}Found **${count} lab center${count > 1 ? 's' : ''}** ${criteriaPhrase}:`,
      blocks,
      // Carry the resolved spelling forward so a re-search or "back" uses the
      // real lab name rather than the typo.
      ...(resolvedLabName ? { flowState: { labName: resolvedLabName } } : {}),
      intent: "labtest"
    };
  },
  execute: async (data: any, session: any) => {
    const labCompanyId = Number(data.labObj?.id || data.labObj?.companyId);
    const labTestId = Number(data.labTestObj?.id || data.labTestObj?.testId);
    const price = Number(data.labTestObj?.amount || data.labTestObj?.sellingAmount || data.labTestObj?.price || data.labTestObj?.total || data.labTestObj?.unitPrice || 0);
    if (!session?.token || !session?.customerId || !labCompanyId || !labTestId || price <= 0) {
      return buildExecutionErrorResponse({
        domain: "lab_test",
        text: "I couldn't book this lab test because the selected lab/test does not contain the required staging booking details.",
        flowState: data,
      });
    }

    const now = new Date().toISOString();
    const collectionDate = data.dateStr
      ? `${data.dateStr}T05:30:00Z`
      : now;
    const bookedForId = resolveBookedForId(data);
    // Debugging aid for a real report where a family-member booking landed
    // with the booker's own id in both fields, despite the bot's own
    // receipt correctly displaying the family member's name. IDs only, no PII.
    // Remove once that report is confirmed fixed.
    logger.info(
      `[LabTest] patientType=${JSON.stringify(data.patientType)} ` +
      `familyMemberId=${data.familyMemberId ?? "none"} familyPartnerId=${data.familyPartnerId ?? "none"} ` +
      `-> resolvedBookedForId=${bookedForId ?? "none"}`
    );

    let receipt: { id: number };
    try {
      receipt = await createLabReceipt({
        token: session.token,
        companyId: labCompanyId,
        labTestId,
        customerId: resolveBookingCustomerId(session)!,
        bookedForId,
        price,
        bookingDate: now,
        collectionDate,
        homeCollection: data.collectionType !== "Walk-in Visit",
      });
    } catch (err: any) {
      logger.error("[LabTestModule] Staging API booking failed", { error: err.message });
      return buildExecutionErrorResponse({
        domain: "lab_test",
        text: "I couldn't create the lab booking because the staging service rejected the request.",
        flowState: data,
      });
    }

    const bookingId = String(receipt.id);
    const labName = data.labName || data.labObj?.companyName || data.labObj?.name || "Diagnostic Center";
    const testName = data.labTestName || data.labTestObj?.testName || data.labTestObj?.name || data.q || "Lab Test";
    const patientDisplay = resolvePatientDisplay(data, session);

    return buildPendingReservationResponse({
      domain: "lab_test",
      bookingId,
      checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/lab-booking-confirmation/${receipt.id}`,
      itemTitle: testName,
      entityLabel: "Lab Test",
      providerName: labName,
      dateDisplay: data.dateStr || "Scheduled Date",
      patientDisplay,
      expiresInMinutes: 5,
      paymentKind: "lab_receipt",
      extraReceiptLines: [
        { label: "Collection Mode", value: data.collectionType || "Home Collection" }
      ]
    });
  },
  checkPayment: async (data: any, session: any) => {
    const receiptId = Number(data.bookingId);
    if (!session?.token || !receiptId) return { text: "I need a valid lab receipt to check payment status.", isSuccess: false };
    try {
      const receipt = await getLabReceiptDetails(receiptId, session.token);
      const test = receipt.packageProfileTestDtos?.[0]?.labTestDtoList?.[0] || receipt.receiptsTestDtos?.[0];
      const paymentLines = [];
      if (test?.price != null || test?.amount != null) paymentLines.push({ label: "Test Amount", value: `₹${Number(test.price ?? test.amount).toFixed(2)}` });
      if (receipt.serviceChargePaid != null) paymentLines.push({ label: "Handling / Platform Fee", value: `₹${Number(receipt.serviceChargePaid).toFixed(2)}` });
      if (receipt.amountFromWallet != null) paymentLines.push({ label: "Paid Online", value: `₹${Number(receipt.amountFromWallet).toFixed(2)}` });
      return buildPaymentStatusResponse({
        domain: "lab_test",
        paymentKind: LabTestManifest.paymentKind,
        bookingId: String(receipt.bookingId || receipt.id || receiptId),
        itemTitle: test?.testName || "Lab Test",
        entityLabel: "Lab Test",
        providerName: receipt.laboratoryName,
        dateDisplay: receipt.collectionDate || receipt.bookingDate,
        patientDisplay: receipt.customerName || session.name || "Myself",
        paymentStatus: receipt.paymentStatusName || "Pending",
        paymentMode: receipt.paymentMethod || receipt.receiptType,
        paymentLines,
        checkoutUrl: `${CONFIG.CLIENT_BASE_URL}/lab-booking-confirmation/${receiptId}`
      });
    } catch (err: any) {
      return { text: `I couldn't check this lab receipt yet: ${err.message}`, isSuccess: false };
    }
  },
  manifest: LabTestManifest
};
