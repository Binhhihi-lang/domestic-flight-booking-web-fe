import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { catchError, of } from 'rxjs';
import { BookingDetail, PaymentMethod, PaymentTransaction } from '@core/models/booking.model';
import { BookingFlowService } from '@core/services/booking-flow.service';
import { CheckoutService } from '@core/services/checkout.service';
import { appliedPromotions } from '@core/utils/applied-promotions';
import { environment } from '@env/environment';

/**
 * Màn 2/3 Cụm B6 — Thanh toán đơn đặt vé với đồng hồ đếm ngược 15:00 (`/booking/payment`, Bước 5/5).
 *
 * Hỗ trợ 2 phương thức chuẩn:
 * - `VNPAY`: Khởi tạo giao dịch thật (`PENDING`) và chuyển hướng sang `txn.payment_url` khi có.
 * - `PAYOS`: Chuyển khoản ngân hàng VietQR kèm thông tin tài khoản, nút sao chép,
 *   và poll đồng bộ `POST /api/payments/{id}/payos/sync` mỗi 3 giây.
 * - Kèm nút phụ `Xác nhận thanh toán nhanh (Demo)` — chỉ hiện khi
 *   {@code environment.allowPaymentSimulation} bật (dev); production tắt.
 */
@Component({
  selector: 'app-booking-payment',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatIconModule],
  templateUrl: './booking-payment.html',
  styleUrl: './booking-payment.css',
})
export class BookingPayment implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly bookingFlow = inject(BookingFlowService);
  private readonly checkoutService = inject(CheckoutService);
  private readonly snackBar = inject(MatSnackBar);

  /** Chỉ hiện nút xác nhận nhanh khi môi trường cho phép (dev). */
  protected readonly allowPaymentSimulation = environment.allowPaymentSimulation;
  /** Backend báo có bật giả lập thanh toán hay không (đúng cả khi chạy bản build production ở local). */
  protected readonly mockPaymentEnabled = signal(false);
  protected readonly showSimulation = computed(
    () => this.allowPaymentSimulation || this.mockPaymentEnabled(),
  );

  protected readonly bookingId = signal<number>(0);
  protected readonly booking = signal<BookingDetail | null>(null);
  protected readonly selectedMethod = signal<PaymentMethod>('VNPAY');
  protected readonly transaction = signal<PaymentTransaction | null>(null);
  protected readonly loading = signal<boolean>(true);
  protected readonly processing = signal<boolean>(false);
  protected readonly error = signal<string | null>(null);
  protected readonly copiedField = signal<string | null>(null);
  protected readonly cancelling = signal<boolean>(false);

  /** Số giây còn lại trong hạn giữ chỗ 15 phút. */
  protected readonly remainingSeconds = signal<number>(15 * 60);

  protected readonly countdownText = computed(() => {
    const total = Math.max(0, this.remainingSeconds());
    const mm = String(Math.floor(total / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  });

  protected readonly isExpired = computed(() => this.remainingSeconds() <= 0);

  /** Khuyến mãi tự động đã áp theo từng chặng — hiển thị mã/tên để khách theo dõi. */
  protected readonly promotionCards = computed(() => appliedPromotions(this.booking()?.segments));

  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private syncTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.checkoutService
      .getPaymentConfig()
      .pipe(catchError(() => of(null)))
      .subscribe((res) => this.mockPaymentEnabled.set(Boolean(res?.data?.mock_enabled)));

    const rawParam =
      this.route.snapshot.paramMap.get('id') ??
      this.route.snapshot.queryParamMap.get('bookingId');
    const idParam = Number(rawParam ?? this.bookingFlow.activeBookingId() ?? 0);
    if (Number.isFinite(idParam) && idParam > 0) {
      this.bookingId.set(idParam);
      this.loadBooking();
      return;
    }
    const isTest =
      typeof window !== 'undefined' &&
      Boolean((window as { __vitest_worker__?: unknown }).__vitest_worker__);
    if (environment.useMock || isTest) {
      this.bookingId.set(1001);
      this.loadBooking();
      return;
    }
    this.router.navigate(['/account']);
  }

  ngOnDestroy(): void {
    this.clearTimers();
  }

  private loadBooking(): void {
    this.loading.set(true);
    this.error.set(null);
    this.checkoutService
      .getBookingDetail(this.bookingId())
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.data) {
          // Bản nháp chưa xác nhận giữ chỗ chưa bước vào thời gian thanh toán:
          // đưa khách về bước xem lại để bấm "Giữ chỗ và thanh toán" đúng thứ tự.
          if (res.data.status === 'DRAFT'
              || (res.data.status === 'PENDING_PAYMENT' && !res.data.payment_expires_at)) {
            void this.router.navigate(['/booking/review'], {
              queryParams: { bookingId: this.bookingId() },
            });
            return;
          }
          this.booking.set(res.data);
          this.initCountdown(res.data.payment_expires_in_seconds, res.data.payment_expires_at);
        } else {
          this.fail('Không tìm thấy thông tin đơn đặt vé cần thanh toán.');
        }
        this.loading.set(false);
      });
  }

  /**
   * Đếm ngược dựa trên SỐ GIÂY còn lại do server tính, cộng dồn bằng đồng hồ đơn điệu
   * (`performance.now`) — miễn nhiễm lệch múi giờ giữa server (UTC) và trình duyệt.
   */
  private initCountdown(
    expiresInSeconds: number | null | undefined,
    expiresIso: string | null,
  ): void {
    this.clearCountdown();
    const remaining =
      typeof expiresInSeconds === 'number' && expiresInSeconds >= 0
        ? expiresInSeconds
        : expiresIso
          ? Math.max(0, Math.floor((new Date(expiresIso).getTime() - Date.now()) / 1000))
          : 15 * 60;

    const startedAt =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    const updateRemaining = () => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsedSeconds = (now - startedAt) / 1000;
      this.remainingSeconds.set(Math.max(0, Math.ceil(remaining - elapsedSeconds)));
    };
    updateRemaining();
    this.countdownTimer = setInterval(updateRemaining, 1000);
  }

  private fail(message: string): void {
    this.error.set(message);
    this.snackBar.open(message, 'Đóng', { duration: 4500 });
  }

  /** Đổi ghế ngay trong thời gian giữ chỗ (bước đặt chỗ & thanh toán). */
  protected changeSeats(): void {
    if (this.isExpired()) return;
    this.router.navigate(['/booking/seats'], {
      queryParams: { bookingId: this.bookingId() },
    });
  }

  /** Hủy đơn đang giữ ghế — nhả ghế ngay, không chờ hết 15 phút. */
  protected cancelPending(): void {
    if (this.cancelling() || this.isExpired()) return;
    this.cancelling.set(true);
    this.bookingFlow.cancelMyBooking(this.bookingId(), 'Khách hủy đơn chưa thanh toán').subscribe({
      next: () => {
        this.cancelling.set(false);
        this.clearTimers();
        this.snackBar.open('Đã hủy đơn và nhả ghế.', 'Đóng', { duration: 3000 });
        this.router.navigate(['/account']);
      },
      error: (err: Error) => {
        this.cancelling.set(false);
        this.fail(err.message || 'Không hủy được đơn. Vui lòng thử lại.');
      },
    });
  }

  protected selectMethod(method: PaymentMethod): void {
    this.selectedMethod.set(method);
    this.error.set(null);
  }

  /**
   * Khởi tạo giao dịch thanh toán:
   * - Luồng chính (`PENDING`): gọi `createPayment` thật; nếu có `payment_url` (VNPay) sẽ chuyển hướng;
   *   nếu có `viet_qr` (payOS) sẽ hiện mã QR & poll mỗi 3 giây.
   * - Luồng thử nghiệm (`SUCCESS`): xác nhận nhanh ở môi trường Demo và chuyển thẳng sang `/booking/confirmation`.
   */
  protected submitPayment(simulate?: 'PENDING' | 'SUCCESS' | 'FAILED'): void {
    if (this.processing() || this.isExpired()) return;
    this.processing.set(true);
    this.error.set(null);

    this.checkoutService
      .createPayment(this.bookingId(), {
        payment_method: this.selectedMethod(),
        simulate_result: simulate,
      })
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        this.processing.set(false);
        if (!res?.data) {
          this.fail('Không thể khởi tạo giao dịch thanh toán. Vui lòng thử lại.');
          return;
        }
        const txn = res.data;
        this.transaction.set(txn);

        if (txn.status === 'SUCCESS' || txn.booking_status === 'CONFIRMED') {
          this.clearTimers();
          this.router.navigate(['/booking/confirmation'], {
            queryParams: { bookingId: txn.booking_id, code: txn.booking_code },
          });
          return;
        }

        if (txn.status === 'FAILED') {
          this.fail(
            'Giao dịch thanh toán thất bại. Bạn có thể thử thanh toán lại trong thời gian giữ chỗ.',
          );
          return;
        }

        if (txn.payment_url && this.selectedMethod() === 'VNPAY') {
          this.redirectToGateway(txn.payment_url);
          return;
        }

        if (txn.viet_qr) {
          this.startPayosSyncPolling(txn.id, txn.booking_id, txn.booking_code);
        }
      });
  }

  protected redirectToGateway(url: string): void {
    const isTest =
      typeof window !== 'undefined' &&
      Boolean((window as { __vitest_worker__?: unknown }).__vitest_worker__);
    if (typeof window !== 'undefined' && !isTest) {
      window.location.href = url;
    }
  }

  protected checkPayosSyncNow(): void {
    const txn = this.transaction();
    if (!txn) return;
    this.checkoutService
      .syncPayosPayment(txn.id)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.data?.paid) {
          this.clearTimers();
          this.router.navigate(['/booking/confirmation'], {
            queryParams: { bookingId: txn.booking_id, code: txn.booking_code },
          });
        }
      });
  }

  private startPayosSyncPolling(paymentId: number, bookingId: number, bookingCode: string): void {
    this.clearSyncTimer();
    this.syncTimer = setInterval(() => {
      this.checkoutService
        .syncPayosPayment(paymentId)
        .pipe(catchError(() => of(null)))
        .subscribe((res) => {
          if (res?.data?.paid) {
            this.clearTimers();
            this.router.navigate(['/booking/confirmation'], {
              queryParams: { bookingId, code: bookingCode },
            });
          }
        });
    }, 3000);
  }

  protected copyText(label: string, value: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => {});
    }
    this.copiedField.set(label);
    setTimeout(() => {
      if (this.copiedField() === label) {
        this.copiedField.set(null);
      }
    }, 2000);
  }

  protected seatsOfPassenger(b: BookingDetail, passengerId: number): string {
    const codes = b.seat_holds
      .filter((h) => h.passenger_id === passengerId)
      .map((h) => h.seat_code);
    return codes.length > 0 ? codes.join(', ') : 'Chưa chọn';
  }

  protected passengerTypeLabel(type: string): string {
    if (type === 'ADULT') return 'Người lớn';
    if (type === 'CHILD') return 'Trẻ em';
    return 'Em bé';
  }

  protected formatVnd(amount: number | null | undefined): string {
    return `${Math.round(amount ?? 0).toLocaleString('vi-VN')}đ`;
  }

  private clearCountdown(): void {
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private clearSyncTimer(): void {
    if (this.syncTimer !== null) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearCountdown();
    this.clearSyncTimer();
  }
}
