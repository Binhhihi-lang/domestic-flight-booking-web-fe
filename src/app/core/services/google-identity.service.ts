import { Injectable, NgZone, inject } from '@angular/core';
import { environment } from '@env/environment';

interface GoogleAccountsId {
  initialize(config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      type?: 'standard' | 'icon';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      logo_alignment?: 'left' | 'center';
      width?: number | string;
      locale?: string;
    },
  ): void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const PLACEHOLDER_PREFIX = 'YOUR_GOOGLE_CLIENT_ID';

/**
 * Tải lười (lazy-load) Google Identity Services và render nút đăng nhập Google.
 * Chỉ nạp script ngoài khi người dùng mở trang /login hoặc /register để không
 * ảnh hưởng LCP trang chủ.
 */
@Injectable({ providedIn: 'root' })
export class GoogleIdentityService {
  private readonly ngZone = inject(NgZone);
  private loadPromise: Promise<void> | null = null;

  isConfigured(): boolean {
    const clientId = (environment.googleClientId ?? '').trim();
    return clientId.length > 0 && !clientId.startsWith(PLACEHOLDER_PREFIX);
  }

  async renderButton(
    host: HTMLElement,
    mode: 'signin_with' | 'signup_with',
    onCredential: (idToken: string) => void,
  ): Promise<void> {
    if (!this.isConfigured()) {
      return;
    }

    await this.ensureScriptLoaded();
    const gis = window.google?.accounts?.id;
    if (!gis) {
      throw new Error('Không thể khởi tạo Google Identity Services.');
    }

    host.innerHTML = '';
    gis.initialize({
      client_id: environment.googleClientId.trim(),
      callback: (response) => {
        if (response.credential) {
          this.ngZone.run(() => onCredential(response.credential!));
        }
      },
    });

    const width = Math.min(Math.max(host.clientWidth || 360, 220), 400);
    gis.renderButton(host, {
      theme: 'outline',
      size: 'large',
      type: 'standard',
      text: mode,
      shape: 'rectangular',
      logo_alignment: 'center',
      width,
      locale: 'vi',
    });
  }

  private ensureScriptLoaded(): Promise<void> {
    if (window.google?.accounts?.id) {
      return Promise.resolve();
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${GIS_SCRIPT_URL}"]`,
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => {
            this.loadPromise = null;
            reject(new Error('Không tải được script Google Identity Services.'));
          },
          { once: true },
        );
        return;
      }

      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        this.loadPromise = null;
        reject(new Error('Không tải được script Google Identity Services.'));
      };
      document.head.appendChild(script);
    });

    return this.loadPromise;
  }
}
