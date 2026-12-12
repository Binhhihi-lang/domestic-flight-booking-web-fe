import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MockRegistry } from '@core/mock/mock-registry';
import { mockInterceptor } from '@core/mock/mock.interceptor';
import { ApiResponse, PageData } from '@core/models/api-response.model';
import {
  BookingSegmentSummary,
  BookingStatus,
  BookingSummary,
} from '@core/models/booking.model';
import { BookingFlowService } from '@core/services/booking-flow.service';
import { AccountBookings } from '@features/client/pages/account/account-bookings';
import { of } from 'rxjs';

const DRAFT: BookingSummary = {
  id: 77,
  booking_code: '',
  order_code: 'DH-77',
  user_id: 3,
  customer_name: 'Nguyễn Huyền Anh',
  customer_email: 'customer@flightbooking.local',
  customer_phone: '0987654321',
  trip_type: 'ONE_WAY',
  status: 'DRAFT',
  passenger_count: 1,
  fare_amount: 1_000_000,
  promotion_discount_amount: 0,
  voucher_discount_amount: 0,
  seat_surcharge_amount: 0,
  baggage_amount: 0,
  total_amount: 1_000_000,
  currency: 'VND',
  payment_expires_at: null,
  cancelled_at: null,
  cancel_reason: null,
  created_at: '2026-12-12T17:00:00',
  segments: [
    {
      departure_airport_code: 'HAN',
      arrival_airport_code: 'SGN',
      scheduled_departure: '2026-12-13T08:00:00',
    } as BookingSegmentSummary,
  ],
};

function page(items: BookingSummary[]): ApiResponse<PageData<BookingSummary>> {
  return {
    code: 1000,
    message: 'Success',
    data: {
      items,
      pagination: { page: 1, size: 20, total_items: items.length, total_pages: 1 },
    },
  } as ApiResponse<PageData<BookingSummary>>;
}

describe('AccountBookings — đơn đang làm dở', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AccountBookings],
      providers: [
        provideRouter([]),
        MockRegistry,
        provideHttpClient(withInterceptors([mockInterceptor])),
      ],
    }).compileComponents();
  });

  it('hiển thị đơn nháp và mở lại bước chọn ghế khi bấm tiếp tục', async () => {
    const listMyBookings = vi.fn((status: BookingStatus | '') =>
      of(page(status === 'DRAFT' ? [DRAFT] : [])),
    );
    TestBed.overrideProvider(BookingFlowService, { useValue: { listMyBookings } });

    const fixture = TestBed.createComponent(AccountBookings);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 400));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Đơn đang làm dở');
    expect(el.textContent).toContain('DH-77');
    expect(el.textContent).toContain('Tiếp tục đặt vé');

    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    (el.querySelector('.mb-draft__side button') as HTMLButtonElement).click();

    expect(navigate).toHaveBeenCalledWith(['/booking/seats'], {
      queryParams: { bookingId: 77 },
    });
    expect(listMyBookings).toHaveBeenCalledWith('DRAFT');
  });
});
