import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, forkJoin, of, catchError } from 'rxjs';
import { BookingSegmentSummary, BookingStatus, BookingSummary } from '@core/models/booking.model';
import { BookingFlowService } from '@core/services/booking-flow.service';
import { ConfirmDialog } from '@shared/components/confirm-dialog/confirm-dialog';
import { formatVnDateTime } from '@core/utils/datetime';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { AppButton } from '@shared/ui/app-button/app-button';
import { SkeletonBlock } from '@shared/ui/skeleton-block/skeleton-block';
import { BadgeTone, StatusBadge } from '@shared/ui/status-badge/status-badge';

const moneyFmt = new Intl.NumberFormat('vi-VN');
const perfNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const STATUS_TABS: { key: BookingStatus | ''; label: string }[] = [
  { key: '', label: 'Tất cả' },
  { key: 'PENDING_PAYMENT', label: 'Chờ thanh toán' },
  { key: 'CONFIRMED', label: 'Đã xác nhận' },
  { key: 'CANCELLED', label: 'Đã hủy' },
  { key: 'EXPIRED', label: 'Hết hạn' },
];

/**
 * Vé của tôi (`/account`) — bám prototype `customer.html`.
 */
@Component({
  selector: 'app-account-bookings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatIconModule, AppButton, StatusBadge, EmptyState, SkeletonBlock],
  templateUrl: './account-bookings.html',
  styleUrl: './account-bookings.css',
})
export class AccountBookings implements OnDestroy {
  private readonly bookingFlow = inject(BookingFlowService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);

  protected readonly tabs = STATUS_TABS;
  protected readonly activeStatus = signal<BookingStatus | ''>('');
  protected readonly loading = signal(true);
  protected readonly allBookings = signal<BookingSummary[]>([]);
  protected readonly drafts = signal<BookingSummary[]>([]);

  protected readonly tabCounts = computed<Record<BookingStatus | '', number>>(() => {
    const all = this.allBookings();
    return {
      '': all.length,
      DRAFT: 0,
      PENDING_PAYMENT: all.filter((b) => b.status === 'PENDING_PAYMENT').length,
      CONFIRMED: all.filter((b) => b.status === 'CONFIRMED').length,
      CANCELLED: all.filter((b) => b.status === 'CANCELLED').length,
      EXPIRED: all.filter((b) => b.status === 'EXPIRED').length,
    };
  });

  protected readonly bookings = computed(() => {
    const status = this.activeStatus();
    if (!status) {
      return this.allBookings();
    }
    return this.allBookings().filter((b) => b.status === status);
  });

  constructor() {
    this.load();
    this.tickTimer = setInterval(() => this.nowTick.set(perfNow()), 1_000);
  }

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private readonly nowTick = signal<number>(perfNow());
  private loadedAt = perfNow();

  ngOnDestroy(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  /** Nhãn thời gian còn lại của đơn chờ thanh toán (tính từ số giây server trả về). */
  protected remainingLabel(b: BookingSummary): string | null {
    if (b.status !== 'PENDING_PAYMENT' || b.payment_expires_in_seconds == null) {
      return null;
    }
    const elapsed = Math.floor((this.nowTick() - this.loadedAt) / 1000);    const left = Math.max(0, b.payment_expires_in_seconds - elapsed);
    if (left <= 0) {
      return 'Đã hết hạn giữ chỗ';
    }
    const mm = String(Math.floor(left / 60)).padStart(2, '0');
    const ss = String(left % 60).padStart(2, '0');
    return `Còn ${mm}:${ss} giữ chỗ`;
  }

  protected changeSeats(b: BookingSummary): void {
    this.router.navigate(['/booking/seats'], { queryParams: { bookingId: b.id } });
  }

  /** Đơn nháp chưa giữ ghế: mở lại bước chọn ghế để dựng lại phiên rồi mới sang xem lại đơn. */
  protected continueDraft(b: BookingSummary): void {
    this.router.navigate(['/booking/seats'], { queryParams: { bookingId: b.id } });
  }

  protected async cancelPending(b: BookingSummary): Promise<void> {
    const ref = this.dialog.open(ConfirmDialog, {
      data: {
        title: 'Hủy đơn chưa thanh toán?',
        message: `Đơn ${b.order_code || 'DH-' + b.id} sẽ bị hủy và nhả ghế ngay.`,
        confirmText: 'Hủy đơn',
        tone: 'warn',
        warningNote: 'Ghế đang giữ sẽ được trả lại cho khách khác. Bạn có thể đặt lại sau.',
        hideSoftDeleteNote: true,
      },
    });
    const confirmed = await firstValueFrom(ref.afterClosed());
    if (!confirmed) {
      return;
    }
    this.bookingFlow.cancelMyBooking(b.id, 'Khách hủy đơn chưa thanh toán').subscribe({
      next: () => {
        this.snackBar.open('Đã hủy đơn và nhả ghế.', 'Đóng', { duration: 3000 });
        this.load();
      },
      error: (err: Error) =>
        this.snackBar.open(err.message || 'Không hủy được đơn.', 'Đóng', { duration: 4000 }),
    });
  }

  protected selectTab(status: BookingStatus | ''): void {
    this.activeStatus.set(status);
  }

  private load(): void {
    this.loading.set(true);
    forkJoin({
      all: this.bookingFlow.listMyBookings(''),
      // Bản nháp bị ẩn khỏi danh sách mặc định nên phải hỏi riêng để hiện mục "Đơn đang làm dở".
      drafts: this.bookingFlow.listMyBookings('DRAFT').pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ all, drafts }) => {
        const items = [...(all.data?.items ?? [])].sort((a, b) => {
          const tA = new Date(a.created_at).getTime();
          const tB = new Date(b.created_at).getTime();
          if (!Number.isNaN(tA) && !Number.isNaN(tB) && tA !== tB) {
            return tB - tA;
          }
          return (b.id ?? 0) - (a.id ?? 0);
        });
        const draftItems = [...(drafts?.data?.items ?? [])]
          .filter((b) => b.status === 'DRAFT')
          .sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
        this.allBookings.set(items);
        this.drafts.set(draftItems);
        this.loadedAt = perfNow();
        this.nowTick.set(perfNow());
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  protected statusLabel(s: BookingStatus): string {
    if (s === 'CONFIRMED') return 'Đã xác nhận';
    if (s === 'PENDING_PAYMENT') return 'Chờ thanh toán';
    if (s === 'DRAFT') return 'Bản nháp';
    if (s === 'CANCELLED') return 'Đã hủy';
    return 'Hết hạn';
  }

  protected statusTone(s: BookingStatus): BadgeTone {
    if (s === 'CONFIRMED') return 'success';
    if (s === 'PENDING_PAYMENT') return 'warning';
    if (s === 'CANCELLED' || s === 'EXPIRED') return 'danger';
    return 'neutral';
  }

  protected formatMoney(val: number): string {
    return `${moneyFmt.format(val)}đ`;
  }

  protected formatTime(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  /** Hiển thị đầy đủ ngày + giờ đặt vé theo giờ Việt Nam. */
  protected formatDateTime(iso: string): string {
    return formatVnDateTime(iso);
  }

  protected formatDate(iso: string): string {    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  protected formatDuration(seg: BookingSegmentSummary): string {
    const dep = new Date(seg.scheduled_departure).getTime();
    const arr = new Date(seg.scheduled_arrival).getTime();
    if (Number.isNaN(dep) || Number.isNaN(arr) || arr <= dep) {
      return 'Bay thẳng';
    }
    const mins = Math.round((arr - dep) / 60_000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}g ${m > 0 ? `${m}p` : ''}`.trim() : `${m}p`;
  }
}
