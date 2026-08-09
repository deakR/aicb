import { Component, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChatService } from '../services/chat.service';
import { AuthService } from '../services/auth.service';

@Component({
  selector: 'app-chat-header',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="px-4 py-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/85 backdrop-blur-lg relative z-10 shrink-0 select-none">
      <div class="flex items-center gap-2.5">
        <div class="w-8.5 h-8.5 rounded-xl bg-brand-cyan/10 dark:bg-brand-cyan/20 flex items-center justify-center shrink-0 border border-brand-cyan/25 relative">
          <span class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-slate-900 animate-pulse"></span>
          <img src="/bot-logo.png" alt="Medvibes AI" class="w-7 h-7 object-contain" />
        </div>
        <div>
          <h3 class="text-sm font-black tracking-wide leading-tight bg-gradient-to-r from-brand-cyan via-teal-400 to-blue-500 bg-clip-text text-transparent">Medvibes AI</h3>
        </div>
      </div>

      <div class="flex items-center gap-1.5">
        <button (click)="chatService.helpOpen.set(true)" class="w-7.5 h-7.5 rounded-xl flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition duration-200 active:scale-90 cursor-pointer border-none bg-transparent" title="How to ask" aria-label="How to ask">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </button>
        <button (click)="toggleTheme()" class="w-7.5 h-7.5 rounded-xl flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition duration-200 active:scale-90 cursor-pointer border-none bg-transparent" title="Toggle Theme">
          <ng-container *ngIf="chatService.isDarkMode(); else lightIcon">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
          </ng-container>
          <ng-template #lightIcon>
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 0 1 1-9-9Z"/></svg>
          </ng-template>
        </button>

        <ng-container *ngIf="authService.currentUser() as user; else loginButton">
          <div class="flex items-center gap-1.5 text-xs font-semibold text-brand-cyan bg-brand-cyan/8 dark:bg-brand-cyan/15 border-l-2 border-l-brand-cyan border border-brand-cyan/20 pl-2 pr-2 py-1 rounded-r-full shadow-2xs">
              <span class="truncate max-w-[65px] font-bold text-xs">{{ user.name }}</span>
            <button (click)="logout()" class="hover:text-brand-red text-xs font-black ml-1 select-none focus:outline-none cursor-pointer border-none bg-transparent" title="Logout">x</button>
          </div>
        </ng-container>
        <ng-template #loginButton>
          <button (click)="showLogin.set(true)" class="text-xs font-bold bg-brand-cyan hover:bg-brand-cyan-dark text-white px-3 py-1.5 rounded-xl transition duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-95 border-none">
            Login
          </button>
        </ng-template>

        <button (click)="minimize()" class="w-7.5 h-7.5 rounded-xl flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition duration-200 active:scale-90 cursor-pointer border-none bg-transparent" title="Minimize Chat">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="5" y1="12" x2="19" y2="12"/></svg>
        </button>

        <button (click)="handleClose()" class="w-7.5 h-7.5 rounded-xl flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition duration-200 active:scale-90 cursor-pointer border-none bg-transparent" title="Close Chat">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    </div>

    <div *ngIf="showLogin()" class="absolute inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl p-5 w-full max-w-[300px] border border-slate-200/70 dark:border-slate-700/80 animate-fade-in-up">
        <div class="flex justify-between items-center mb-4">
          <h3 class="font-bold text-slate-800 dark:text-slate-100 text-sm">Log in to Medvibes</h3>
          <button (click)="closeModal()" class="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold text-lg cursor-pointer border-none bg-transparent">x</button>
        </div>

        <form (ngSubmit)="handleLogin()">
          <div class="flex flex-col gap-3.5 mb-4">
            <div>
              <label class="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 block">Email Address</label>
              <input type="email" [(ngModel)]="email" name="email" required placeholder="name@email.com"
                     class="w-full px-3.5 py-2.5 text-xs border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/60 text-slate-800 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-3 focus:ring-brand-cyan/15 focus:border-brand-cyan transition-all duration-200" />
            </div>
            <div>
              <label class="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1 block">Password</label>
              <input type="password" [(ngModel)]="password" name="password" required placeholder="••••••••"
                     class="w-full px-3.5 py-2.5 text-xs border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/60 text-slate-800 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-3 focus:ring-brand-cyan/15 focus:border-brand-cyan transition-all duration-200" />
            </div>
          </div>

          <div *ngIf="error()" class="text-xs text-red-500 dark:text-red-400 mb-3 flex items-center gap-1.5">
            <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span class="font-medium">{{ error() }}</span>
          </div>

          <button type="submit" [disabled]="loading()" class="w-full py-2.5 bg-brand-cyan hover:bg-brand-cyan-dark text-white text-xs font-bold rounded-xl transition duration-200 disabled:opacity-50 active:scale-[0.98] border-none cursor-pointer">
            {{ loading() ? 'Logging in...' : 'Sign In' }}
          </button>
        </form>
      </div>
    </div>
  `,
})
export class ChatHeader {
  protected readonly chatService = inject(ChatService);
  protected readonly authService = inject(AuthService);

  readonly showLogin = signal(false);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  email = '';
  password = '';

  toggleTheme() {
    this.chatService.isDarkMode.update((v) => !v);
  }

  minimize() {
    this.chatService.isOpen.set(false);
  }

  handleClose() {
    if (this.chatService.messages().length > 1) {
      this.chatService.showCloseDialog.set(true);
    } else {
      this.chatService.isOpen.set(false);
    }
  }

  closeModal() {
    this.showLogin.set(false);
    this.error.set(null);
    this.email = '';
    this.password = '';
  }

  async handleLogin() {
    if (!this.email || !this.password) return;
    this.error.set(null);
    this.loading.set(true);

    try {
      await this.authService.login(this.email, this.password, this.chatService.sessionId);
      this.closeModal();
      this.chatService.initGreeting(); // dynamically re-trigger greeting with user name!
    } catch (err: any) {
      this.error.set(err.message || 'Login failed.');
    } finally {
      this.loading.set(false);
    }
  }

  async logout() {
    await this.authService.logout(this.chatService.sessionId);
    this.chatService.initGreeting(); // dynamically clear/reset greeting!
  }
}
