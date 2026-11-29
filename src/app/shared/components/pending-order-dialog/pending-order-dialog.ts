import { ChangeDetectionStrategy, Component, OnDestroy, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

export interface PendingOrderDialogData {
  orderCode: string;
  /** Số giây còn lại server trả về — hiển thị đếm ngược realtime trong popup. */
  expiresInSeconds: number | null;
}

/** Popup chặn đặt đơn mới khi khách còn đơn đang giữ chỗ / chờ thanh toán. */
@Component({
  selector: 'app-pending-order-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatIconModule],
  template: `
    <div class="pending-dlg" role="document">
      <div class="pending-dlg__head">
        <span class="pending-dlg__ic" aria-hidden="true">
          <mat-icon>schedule</mat-icon>
        </span>
        <div>
          <h3 class="pending-dlg__title">Bạn đang có đơn chờ thanh toán</h3>
          <p class="pending-dlg__sub">
            Đơn <b>{{ data.orderCode }}</b> đang giữ chỗ và chờ thanh toán.
            @if (remainingSeconds() > 0) {
              Còn <b class="tabular">{{ countdownText() }}</b>.
            } @else if (remainingSeconds() === 0) {
              Đã hết thời gian giữ chỗ.
            }
          </p>
        </div>
      </div>

      <p class="pending-dlg__note">
        Vui lòng thanh toán hoặc hủy đơn cũ trước khi đặt đơn mới.
      </p>

      <div class="pending-dlg__foot">
        <button type="button" class="pending-dlg__btn pending-dlg__btn--ghost" (click)="close(false)">
          Đóng
        </button>
        <button type="button" class="pending-dlg__btn pending-dlg__btn--primary" (click)="close(true)">
          Thanh toán ngay
        </button>
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      width: min(460px, 92vw);
    }
    .pending-dlg {
      background: var(--color-surface);
      border-radius: var(--radius-xl);
      padding: var(--sp-xl);
      font-family: var(--font-body);
      color: var(--color-ink);
    }
    .pending-dlg__head {
      display: flex;
      gap: var(--sp-md);
      align-items: flex-start;
    }
    .pending-dlg__ic {
      display: grid;
      place-items: center;
      width: 42px;
      height: 42px;
      flex: none;
      border-radius: 50%;
      background: var(--color-primary-soft);
      color: var(--color-primary);
    }
    .pending-dlg__title {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h3);
      font-weight: 700;
    }
    .pending-dlg__sub {
      margin: var(--sp-xs) 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
      line-height: 1.5;
    }
    .pending-dlg__note {
      margin: var(--sp-md) 0 0;
      padding: var(--sp-md);
      border-radius: var(--radius);
      background: var(--color-primary-soft);
      font-size: var(--text-small);
      line-height: 1.5;
    }
    .pending-dlg__foot {
      display: flex;
      justify-content: flex-end;
      gap: var(--sp-md);
      margin-top: var(--sp-xl);
    }
    .pending-dlg__btn {
      height: 40px;
      padding: 0 var(--sp-lg);
      border: 1.5px solid transparent;
      border-radius: var(--radius);
      font-family: var(--font-body);
      font-size: var(--text-small);
      font-weight: 600;
      cursor: pointer;
    }
    .pending-dlg__btn--ghost {
      background: var(--color-surface);
      border-color: var(--color-border);
      color: var(--color-ink);
    }
    .pending-dlg__btn--primary {
      background: var(--color-primary);
      border-color: var(--color-primary);
      color: var(--color-on-primary);
    }
    .pending-dlg__btn--primary:hover {
      background: var(--color-primary-hover);
    }
  `,
})
export class PendingOrderDialog implements OnDestroy {
  protected readonly data = inject<PendingOrderDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<PendingOrderDialog, boolean>);

  protected readonly remainingSeconds = signal(
    this.data.expiresInSeconds == null ? -1 : Math.max(0, this.data.expiresInSeconds),
  );
  protected readonly countdownText = signal(this.formatSeconds(this.remainingSeconds()));

  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const initial = this.remainingSeconds();
    if (initial <= 0) {
      return;
    }
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.ticker = setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const left = Math.max(0, Math.ceil(initial - (now - startedAt) / 1000));
      this.remainingSeconds.set(left);
      this.countdownText.set(this.formatSeconds(left));
      if (left <= 0 && this.ticker !== null) {
        clearInterval(this.ticker);
        this.ticker = null;
      }
    }, 1000);
  }

  ngOnDestroy(): void {
    if (this.ticker !== null) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  close(result: boolean): void {
    this.dialogRef.close(result);
  }

  private formatSeconds(total: number): string {
    const mm = String(Math.floor(total / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }
}
