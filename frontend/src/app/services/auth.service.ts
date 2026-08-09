import { Injectable, signal } from '@angular/core';

interface User {
  name: string;
  email: string;
  userId: number;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  readonly currentUser = signal<User | null>(null);

  constructor() {
    try {
      const saved = localStorage.getItem('medvibes_user');
      if (saved) {
        this.currentUser.set(JSON.parse(saved));
      }
    } catch (e) {
      console.warn('Failed to parse initial user from localStorage:', e);
    }
  }

  /**
   * The restored user above is only a guess — localStorage outlives both the
   * tab's sessionId and the backend's in-memory session. Ask the backend who it
   * thinks we are and drop the user if it doesn't recognise the session, so the
   * header never shows a login that cannot actually book anything.
   */
  async validateSession(sessionId: string): Promise<void> {
    if (!this.currentUser()) return;
    try {
      const res = await fetch('/api/session', {
        headers: { 'x-session-id': sessionId },
      });
      if (res.status === 401) {
        this.currentUser.set(null);
        localStorage.removeItem('medvibes_user');
        return;
      }
      if (!res.ok) return; // transient failure — keep what we have
      const data = await res.json();
      if (data?.authenticated && data.user) {
        // Trust the backend's copy over the stored one.
        const merged = { ...this.currentUser()!, ...data.user };
        this.currentUser.set(merged);
        localStorage.setItem('medvibes_user', JSON.stringify(merged));
      }
    } catch {
      // Backend unreachable — leave the stored user alone rather than logging
      // the user out on a blip.
    }
  }

  async login(email: string, password: string, sessionId: string): Promise<string | null> {
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': sessionId,
        },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Login failed.');
      }

      this.currentUser.set(data.user);
      localStorage.setItem('medvibes_user', JSON.stringify(data.user));
      return data.pendingMessage || null;
    } catch (err: any) {
      throw new Error(err.message || 'Something went wrong during login.');
    }
  }

  async logout(sessionId: string): Promise<void> {
    try {
      await fetch('/api/logout', {
        method: 'POST',
        headers: {
          'x-session-id': sessionId,
        },
      });
    } catch (err) {
      console.warn('Logout request failed:', err);
    }
    this.currentUser.set(null);
    localStorage.removeItem('medvibes_user');
  }

  async getFamilyMembers(sessionId: string): Promise<any[]> {
    try {
      const res = await fetch(`/search/family-members`, {
        headers: { 'x-session-id': sessionId },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.results || [];
    } catch (err) {
      console.warn('Failed to fetch family members:', err);
      return [];
    }
  }
}
