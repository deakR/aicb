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
