import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { GoogleIdentityService } from '@core/services/google-identity.service';

/**
 * Nút "Tiếp tục với Google" dùng chung cho trang Đăng nhập và Đăng ký.
 * Tự động render nút GIS chính thức khi đã cấu hình `googleClientId`,
 * hoặc hiển thị nút dự phòng đồng bộ theme khi local chưa điền Client ID.
 */
@Component({
  selector: 'app-google-auth-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="g-auth">
      <div class="g-auth__divider"><span>hoặc</span></div>

      @if (configured) {
        <div
          #googleBtnHost
          class="g-auth__host"
          [class.g-auth__host--disabled]="disabled()"
        ></div>
      } @else {
        <button
          type="button"
          class="g-auth__fallback"
          [disabled]="disabled()"
          (click)="handleUnconfiguredClick()"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.96-1.07 7.95-2.9l-3.88-3.01c-1.08.72-2.46 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.26v3.1A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.26a12 12 0 0 0 0 10.76l4.01-3.1z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.26 6.62l4.01 3.1C6.22 6.86 8.87 4.75 12 4.75z"
            />
          </svg>
          <span>{{ mode() === 'signup_with' ? 'Đăng ký với Google' : 'Tiếp tục với Google' }}</span>
        </button>
      }

      @if (scriptLoadError()) {
        <p class="g-auth__hint">{{ scriptLoadError() }}</p>
      }
    </div>
  `,
  styles: `
    .g-auth {
      margin-top: var(--sp-lg);
      display: flex;
      flex-direction: column;
      gap: var(--sp-md);
    }

    .g-auth__divider {
      display: flex;
      align-items: center;
      gap: var(--sp-md);
      font-size: var(--text-caption);
      color: var(--color-ink-subtle);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .g-auth__divider::before,
    .g-auth__divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--color-border);
    }

    .g-auth__host {
      display: flex;
      justify-content: center;
      min-height: 44px;
    }

    .g-auth__host--disabled {
      opacity: 0.6;
      pointer-events: none;
    }

    .g-auth__fallback {
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 11px 14px;
      border: 1.5px solid var(--color-border);
      border-radius: var(--radius);
      background: var(--color-surface);
      color: var(--color-ink);
      font-family: var(--font-body);
      font-size: var(--text-small);
      font-weight: 600;
      line-height: 1.2;
      cursor: pointer;
      transition:
        border-color 0.15s ease,
        background-color 0.15s ease;
    }

    .g-auth__fallback svg {
      display: block;
      flex-shrink: 0;
    }

    .g-auth__fallback:hover:not(:disabled) {
      border-color: var(--color-primary-bright);
      background: var(--color-surface-subtle, var(--color-surface));
    }

    .g-auth__fallback:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .g-auth__hint {
      margin: 0;
      text-align: center;
      font-size: var(--text-caption);
      color: var(--color-danger);
    }
  `,
})
export class GoogleAuthButton implements AfterViewInit {
  private readonly googleIdentity = inject(GoogleIdentityService);

  readonly mode = input<'signin_with' | 'signup_with'>('signin_with');
  readonly disabled = input(false);
  readonly credential = output<string>();
  readonly authError = output<string>();

  protected readonly configured = this.googleIdentity.isConfigured();
  protected readonly scriptLoadError = signal('');
  private readonly hostRef = viewChild<ElementRef<HTMLDivElement>>('googleBtnHost');

  ngAfterViewInit(): void {
    const host = this.hostRef()?.nativeElement;
    if (!this.configured || !host) {
      return;
    }

    this.googleIdentity
      .renderButton(host, this.mode(), (idToken) => this.credential.emit(idToken))
      .catch((err: unknown) => {
        const message =
          err instanceof Error ? err.message : 'Không thể tải nút đăng nhập Google.';
        this.scriptLoadError.set(message);
      });
  }

  protected handleUnconfiguredClick(): void {
    this.authError.emit(
      'Chưa cấu hình Google Client ID. Vui lòng cập nhật googleClientId trong environment.ts.',
    );
  }
}
