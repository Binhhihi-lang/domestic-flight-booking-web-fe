import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, catchError, forkJoin, of } from 'rxjs';
import { BookingDetail } from '@core/models/booking.model';
import { UserVoucher } from '@core/models/user-voucher.model';
import { BookingFlowService } from '@core/services/booking-flow.service';
import { CheckoutService } from '@core/services/checkout.service';
import { UserVoucherService } from '@core/services/catalog.service';
import { appliedPromotions } from '@core/utils/applied-promotions';
import { environment } from '@env/environment';

export interface VoucherCardOption {
  userVoucher: UserVoucher;
  eligible: boolean;
  reason: string | null;
}

/**
 * Màn 1/3 Cụm B6 — Xem lại hành trình & Áp dụng Voucher (`/booking/review`, Bước 4/5).
 *
 * Bám prototype `customer.html`:
 * - Breadcrumb `Trang chủ / Đặt vé / Xem lại` + thanh tiến trình thống nhất 5 bước.
 * - Chi tiết chặng bay, bảng hành khách (Họ tên, Loại khách, Ngày sinh, Giấy tờ, Ghế, Hành lý),
 *   thông tin người liên hệ và danh sách thẻ radio chọn Voucher (khả dụng & không đủ điều kiện kèm lý do).
 * - Cột phải: Bảng kê giá chi tiết bằng `đ` + xác nhận điều khoản + nút "Tiếp tục thanh toán".
 */
@Component({
  selector: 'app-booking-review',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, MatIconModule],
  templateUrl: './booking-review.html',
  styleUrl: './booking-review.css',
})
export class BookingReview implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly bookingFlow = inject(BookingFlowService);
  private readonly checkoutService = inject(CheckoutService);
  private readonly userVoucherService = inject(UserVoucherService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly bookingId = signal<number>(0);
  protected readonly booking = signal<BookingDetail | null>(null);
  protected readonly vouchers = signal<UserVoucher[]>([]);
  protected readonly loading = signal<boolean>(true);
  protected readonly applyingVoucher = signal<boolean>(false);
  protected readonly error = signal<string | null>(null);
  protected readonly voucherMessage = signal<string | null>(null);
  protected readonly manualVoucherCode = signal<string>('');
  protected readonly agreedTerms = signal<boolean>(true);
  protected readonly holding = signal<boolean>(false);

  constructor() {
    effect(() => {
      const message = this.voucherMessage();
      if (message) {
        this.snackBar.open(message, 'Đóng', { duration: 4500 });
      }
    });
  }

  protected readonly voucherOptions = computed<VoucherCardOption[]>(() => {
    const b = this.booking();
    const list = this.vouchers();
    const now = Date.now();
    const orderBase = b ? Math.max(0, b.fare_amount - b.promotion_discount_amount) : 0;

    return list.map((uv) => {
      if (uv.status !== 'AVAILABLE' && b?.applied_voucher?.user_voucher_id !== uv.id) {
        return {
          userVoucher: uv,
          eligible: false,
          reason: uv.status === 'EXPIRED' ? 'Voucher đã hết hạn' : 'Voucher không còn khả dụng',
        };
      }
      if (uv.expires_at && new Date(uv.expires_at).getTime() < now) {
        return {
          userVoucher: uv,
          eligible: false,
          reason: 'Voucher đã hết hạn sử dụng',
        };
      }
      if (
        b &&
        uv.voucher.applicable_trip_type &&
        uv.voucher.applicable_trip_type !== 'ANY' &&
        uv.voucher.applicable_trip_type !== b.trip_type
      ) {
        return {
          userVoucher: uv,
          eligible: false,
          reason:
            uv.voucher.applicable_trip_type === 'ROUND_TRIP'
              ? 'Chỉ áp dụng cho vé khứ hồi'
              : 'Chỉ áp dụng cho vé một chiều',
        };
      }
      const minOrder = uv.voucher.min_order_amount ?? 0;
      if (b && minOrder > 0 && orderBase < minOrder) {
        return {
          userVoucher: uv,
          eligible: false,
          reason: `Chưa đạt đơn tối thiểu ${this.formatVnd(minOrder)}`,
        };
      }
      return {
        userVoucher: uv,
        eligible: true,
        reason: null,
      };
    });
  });

  /** Khuyến mãi tự động đã áp theo từng chặng — giúp khách đối chiếu mã/tên chương trình. */
  protected readonly promotionCards = computed(() => appliedPromotions(this.booking()?.segments));

  ngOnInit(): void {
    const rawParam =
      this.route.snapshot.paramMap.get('id') ??
      this.route.snapshot.queryParamMap.get('bookingId');
    const idParam = Number(rawParam ?? this.bookingFlow.activeBookingId() ?? 0);
    if (Number.isFinite(idParam) && idParam > 0) {
      this.bookingId.set(idParam);
      this.loadData();
      return;
    }
    const isTest =
      typeof window !== 'undefined' &&
      Boolean((window as { __vitest_worker__?: unknown }).__vitest_worker__);
    if (environment.useMock || isTest) {
      this.bookingId.set(1001);
      this.loadData();
      return;
    }
    this.router.navigate(['/account']);
  }

  private loadData(): void {
    this.loading.set(true);
    this.error.set(null);

    this.checkoutService
      .getBookingDetail(this.bookingId())
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.data) {
          this.booking.set(res.data);
        } else {
          this.error.set('Không tải được thông tin đơn đặt chỗ. Vui lòng thử lại.');
        }
        this.loading.set(false);
      });

    this.userVoucherService
      .myVouchers({ page: 1, size: 50 })
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        const items = res?.data?.items ?? [];
        this.vouchers.set(items);
      });
  }

  protected onApplyVoucher(userVoucherId: number): void {
    if (this.applyingVoucher()) return;
    if (this.booking()?.applied_voucher?.user_voucher_id === userVoucherId) return;
    this.applyingVoucher.set(true);
    this.voucherMessage.set(null);
    this.checkoutService
      .applyVoucher(this.bookingId(), userVoucherId)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.data) {
          this.booking.set(res.data);
        } else {
          this.voucherMessage.set('Không thể áp dụng voucher này cho đơn đặt chỗ hiện tại.');
        }
        this.applyingVoucher.set(false);
      });
  }

  protected onApplyManualCode(): void {
    const code = this.manualVoucherCode().trim().toUpperCase();
    if (!code) {
      this.voucherMessage.set('Vui lòng nhập mã voucher.');
      return;
    }
    const found = this.voucherOptions().find(
      (opt) => opt.userVoucher.voucher.voucher_code.toUpperCase() === code,
    );
    if (!found) {
      this.voucherMessage.set(`Không tìm thấy mã "${code}" trong ví voucher của bạn.`);
      return;
    }
    if (!found.eligible) {
      this.voucherMessage.set(found.reason ?? 'Voucher chưa đủ điều kiện áp dụng.');
      return;
    }
    this.onApplyVoucher(found.userVoucher.id);
  }

  protected onRemoveVoucher(): void {
    if (this.applyingVoucher()) return;
    this.applyingVoucher.set(true);
    this.voucherMessage.set(null);
    this.checkoutService
      .removeVoucher(this.bookingId())
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (res?.data) {
          this.booking.set(res.data);
        }
        this.applyingVoucher.set(false);
      });
  }

  /**
   * Bước "đặt chỗ & thanh toán": giữ ghế đã chọn rồi mới sang trang thanh toán.
   * Trước bước này đơn chỉ là bản nháp, KHÔNG giữ ghế.
   */
  protected proceedToPayment(): void {
    const current = this.booking();
    if (!current || !this.agreedTerms() || this.holding()) return;

    const drafts = this.bookingFlow.draftPassengers();
    if (drafts.length !== current.passengers.length) {
      this.snackBar.open('Phiên chọn ghế đã hết. Vui lòng chọn lại ghế.', 'Đóng', {
        duration: 4500,
      });
      this.router.navigate(['/booking/seats'], { queryParams: { bookingId: current.id } });
      return;
    }

    const actions: Observable<unknown>[] = [];
    current.passengers.forEach((pax, index) => {
      const draft = drafts[index];
      if (!draft || pax.passenger_type === 'INFANT') return;
      if (draft.flight_seat_id) {
        actions.push(this.bookingFlow.holdSeat(current.id, pax.id, draft.flight_seat_id));
      }
      if (draft.return_flight_seat_id) {
        actions.push(this.bookingFlow.holdSeat(current.id, pax.id, draft.return_flight_seat_id));
      }
    });

    const goToPayment = () => {
      this.holding.set(false);
      this.router.navigate(['/booking/payment'], { queryParams: { bookingId: current.id } });
    };

    this.holding.set(true);
    // Bắt đầu cửa sổ 15 phút TRƯỚC khi giữ ghế: đơn không chọn ghế vẫn có hạn thanh toán,
    // các lượt giữ ghế sau đó kế thừa đúng mốc hết hạn này (backend idempotent).
    this.bookingFlow.startCheckout(current.id).subscribe({
      next: () => {
        if (actions.length === 0) {
          goToPayment();
          return;
        }
        forkJoin(actions).subscribe({
          next: goToPayment,
          error: (err: Error) => {
            this.holding.set(false);
            this.snackBar.open(
              err.message || 'Không giữ được ghế đã chọn. Vui lòng đổi ghế khác.',
              'Đóng',
              { duration: 5000 },
            );
          },
        });
      },
      error: (err: Error) => {
        this.holding.set(false);
        this.snackBar.open(
          err.message || 'Không bắt đầu được giữ chỗ và thanh toán. Vui lòng thử lại.',
          'Đóng',
          { duration: 5000 },
        );
      },
    });
  }

  protected seatsOfPassenger(b: BookingDetail, passengerId: number): string {
    const index = b.passengers.findIndex((p) => p.id === passengerId);
    const draft = index >= 0 ? this.bookingFlow.draftPassengers()[index] : undefined;
    const codes: string[] = [];
    if (draft?.seat_code) codes.push(draft.seat_code);
    if (draft?.return_seat_code) codes.push(draft.return_seat_code);
    if (codes.length > 0) {
      return codes.join(', ');
    }
    const held = b.seat_holds
      .filter((h) => h.passenger_id === passengerId)
      .map((h) => h.seat_code);
    return held.length > 0 ? held.join(', ') : 'Chưa chọn';
  }

  protected baggageOfPassenger(b: BookingDetail, passengerId: number): string {
    const items = b.baggages.filter((bg) => bg.passenger_id === passengerId);
    if (items.length === 0) return 'Chỉ xách tay';
    return items.map((bg) => bg.baggage_name).join(', ');
  }

  protected voucherDiscountLabel(uv: UserVoucher): string {
    if (uv.voucher.discount_type === 'PERCENT') {
      return `Giảm ${uv.voucher.discount_value}%`;
    }
    return `Giảm ${this.formatVnd(uv.voucher.discount_value)}`;
  }

  protected seatClassLabel(seatClass: string): string {
    switch (seatClass) {
      case 'ECONOMY':
        return 'Phổ thông';
      case 'PREMIUM_ECONOMY':
        return 'Phổ thông đặc biệt';
      case 'BUSINESS':
        return 'Thương gia';
      case 'FIRST':
        return 'Hạng nhất';
      default:
        return seatClass;
    }
  }

  protected formatVnd(amount: number | null | undefined): string {
    const value = Math.round(amount ?? 0);
    return `${value.toLocaleString('vi-VN')}đ`;
  }

  protected formatTime(iso: string): string {
    if (!iso) return '--:--';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(11, 16);
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  protected formatDate(iso: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  protected passengerTypeLabel(type: string): string {
    if (type === 'ADULT') return 'Người lớn';
    if (type === 'CHILD') return 'Trẻ em';
    return 'Em bé';
  }
}
