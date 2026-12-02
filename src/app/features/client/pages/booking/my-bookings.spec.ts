import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MockRegistry } from '@core/mock/mock-registry';
import { mockInterceptor } from '@core/mock/mock.interceptor';
import { ApiResponse } from '@core/models/api-response.model';
import { BookingDetail } from '@core/models/booking.model';
import { AdminBookings } from '@features/admin/pages/bookings/bookings';
import { AccountBookings } from '@features/client/pages/account/account-bookings';
import { BookingDetailPage } from '@features/client/pages/booking/booking-detail';

describe('Quản lý Đặt chỗ Khách hàng & Admin/Staff (Cụm DA3.2 / 5B)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AccountBookings, BookingDetailPage, AdminBookings],
      providers: [
        provideRouter([]),
        MockRegistry,
        provideHttpClient(withInterceptors([mockInterceptor])),
      ],
    }).compileComponents();
  });

  it('AccountBookings hiển thị danh sách vé của tôi và các tab lọc trạng thái', async () => {
    const fixture = TestBed.createComponent(AccountBookings);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('DH-1049');
    expect(text).toContain('Chờ thanh toán');
    expect(text).toContain('Đã xác nhận');
    expect(text).toContain('Đã hủy');
  });

  it('BookingDetailPage hiển thị bảng hành khách tiếng Việt và mở modal hủy vé có checkbox xác nhận + 1900 1234', async () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({ id: '1049' }),
          data: {},
        },
      },
    });
    const fixture = TestBed.createComponent(BookingDetailPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('DH-1049');
    expect(el.textContent).toContain('2.959.000đ');

    const paxTable = el.querySelector('[data-testid="detail-pax-table"]');
    expect(paxTable).not.toBeNull();
    expect(paxTable?.textContent).toContain('Người lớn');
    expect(paxTable?.textContent).not.toContain('ADULT');

    const cancelBtn = el.querySelector('.bd-head__actions button') as HTMLButtonElement;
    cancelBtn.click();
    fixture.detectChanges();

    const modal = el.querySelector('.vf-modal-panel');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('KHÔNG tự động hoàn tiền');
    expect(modal?.textContent).toContain('1900 1234');
    expect(modal?.textContent).toContain('hotro@vinafly.vn');
    expect(el.querySelector('[data-testid="cancel-refund-estimate"]')).not.toBeNull();

    // Checkbox xác nhận bắt buộc phải được tích trước khi mở khóa nút xác nhận hủy
    const checkbox = el.querySelector('[data-testid="cancel-confirm-checkbox"]') as HTMLInputElement;
    const confirmBtn = el.querySelector('[data-testid="btn-confirm-cancel"] button') as HTMLButtonElement;
    expect(checkbox).not.toBeNull();
    expect(confirmBtn.disabled).toBe(true);

    checkbox.click();
    fixture.detectChanges();
    expect(confirmBtn.disabled).toBe(false);
  });

  it('AdminBookings hiển thị danh sách đơn đặt chỗ cho Admin/Staff', async () => {
    const fixture = TestBed.createComponent(AdminBookings);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('DH-1049');
    expect(text).toContain('DH-1055');
  });

  it('MockRegistry hủy đơn đặt chỗ chuyển trạng thái CANCELLED và trả thông tin đại lý', () => {
    const registry = new MockRegistry();
    const res = registry.resolve('POST', '/api/bookings/1049/cancel', {
      reason: 'Thay đổi lịch bay',
    }) as ApiResponse<BookingDetail>;

    expect(res.code).toBe(1000);
    expect(res.data.status).toBe('CANCELLED');
    expect(res.data.agency_contact?.hotline).toBe('1900 1234');
  });

  it('BookingDetailPage hiển thị đúng trạng thái chuyến bay DELAYED kèm lý do và hoàn tiền đúng hạn / quá hạn', async () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({ id: '1049' }),
          data: {},
        },
      },
    });
    const registry = TestBed.inject(MockRegistry);
    const list = (registry as unknown as { mockBookingsList: BookingDetail[] }).mockBookingsList;
    const baseBooking = list.find((b) => b.id === 1049)!;
    const origDep = baseBooking.segments[0].scheduled_departure;
    const origOp = baseBooking.segments[0].operation_status;
    const origReason = baseBooking.segments[0].status_reason;

    try {
      // Trường hợp 1: Đúng hạn (khởi hành sau 48h, hạn hoàn 24h) + chuyến bị DELAYED có lý do
      baseBooking.segments[0].scheduled_departure = new Date(Date.now() + 48 * 3600_000).toISOString();
      baseBooking.segments[0].operation_status = 'DELAYED';
      baseBooking.segments[0].status_reason = 'Thời tiết xấu tại Nội Bài';

      const fixtureOnTime = TestBed.createComponent(BookingDetailPage);
      fixtureOnTime.detectChanges();
      await new Promise((r) => setTimeout(r, 600));
      fixtureOnTime.detectChanges();

      const el1 = fixtureOnTime.nativeElement as HTMLElement;
      expect(el1.querySelector('[data-testid="segment-flight-status"]')?.textContent).toContain('Chậm chuyến');
      expect(el1.querySelector('[data-testid="segment-status-reason"]')?.textContent).toContain(
        'Thời tiết xấu tại Nội Bài',
      );

      // Mở modal hủy khi đúng hạn: phải hiện tiền hoàn > 0đ và chặn submit khi thiếu lý do
      (el1.querySelector('.bd-head__actions button') as HTMLButtonElement).click();
      fixtureOnTime.detectChanges();
      expect(el1.querySelector('[data-testid="cancel-overdue-refund-warning"]')).toBeNull();
      expect(el1.querySelector('[data-testid="cancel-refund-estimate"]')?.textContent).not.toContain(
        'Đã quá hạn hoàn vé',
      );

      (el1.querySelector('[data-testid="cancel-confirm-checkbox"]') as HTMLInputElement).click();
      fixtureOnTime.detectChanges();
      (el1.querySelector('[data-testid="btn-confirm-cancel"] button') as HTMLButtonElement).click();
      fixtureOnTime.detectChanges();
      expect(el1.querySelector('.vf-modal-panel')?.textContent).toContain('Vui lòng nhập lý do hủy vé');

      // Trường hợp 2: Quá hạn hoàn vé (khởi hành sau 4h khi quy định yêu cầu trước 24h) -> tiền hoàn 0đ
      baseBooking.segments[0].scheduled_departure = new Date(Date.now() + 4 * 3600_000).toISOString();
      const fixtureOverdue = TestBed.createComponent(BookingDetailPage);
      fixtureOverdue.detectChanges();
      await new Promise((r) => setTimeout(r, 600));
      fixtureOverdue.detectChanges();

      const el2 = fixtureOverdue.nativeElement as HTMLElement;
      (el2.querySelector('.bd-head__actions button') as HTMLButtonElement).click();
      fixtureOverdue.detectChanges();

      const overdueWarn = el2.querySelector('[data-testid="cancel-overdue-refund-warning"]');
      expect(overdueWarn).not.toBeNull();
      expect(overdueWarn?.textContent).toContain('Đã quá hạn hoàn vé');
      expect(el2.querySelector('[data-testid="cancel-refund-estimate"]')?.textContent).toContain('0đ');
    } finally {
      baseBooking.segments[0].scheduled_departure = origDep;
      baseBooking.segments[0].operation_status = origOp;
      baseBooking.segments[0].status_reason = origReason;
    }
  });
});
