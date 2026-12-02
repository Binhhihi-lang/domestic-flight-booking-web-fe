import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AirlineService } from '@core/services/airline.service';
import { AircraftService, AirportService } from '@core/services/catalog.service';
import { FlightAdminService, FlightFareService } from '@core/services/flight-admin.service';
import { AdminFlightForm } from '@features/admin/pages/flights/flight-form';

const EMPTY_PAGE = {
  data: {
    items: [],
    pagination: { page: 1, size: 100, total_items: 0, total_pages: 0 },
  },
};

const PARENT_FLIGHT_DETAIL = {
  code: 1000,
  message: 'OK',
  data: {
    id: 101,
    flight_number: 'VN210_20261205',
    airline: { id: 1, airline_code: 'VN', airline_name: 'Vietnam Airlines', logo_url: null, status: 'ACTIVE' },
    aircraft: { id: 2, aircraft_code: 'VN-A321-01', model: 'Airbus A321', manufacturer: 'Airbus', seat_capacity: 180, aisle_after: 'C', status: 'ACTIVE' },
    departure_airport: { id: 1, airport_code: 'HAN', airport_name: 'Nội Bài', city_id: 1, city_name: 'Hà Nội', status: 'ACTIVE' },
    arrival_airport: { id: 3, airport_code: 'DAD', airport_name: 'Đà Nẵng', city_id: 3, city_name: 'Đà Nẵng', status: 'ACTIVE' },
    scheduled_departure: '2026-12-05T08:00:00',
    scheduled_arrival: '2026-12-05T09:25:00',
    duration_minutes: 85,
    operation_status: 'SCHEDULED',
    sales_status: 'OPEN',
    parent_flight_id: null as number | null,
    parent_flight_number: null as string | null,
    total_seats: 180,
    available_seats: 4,
    fares: [],
    passengers: [],
    created_at: '2026-11-20T00:00:00',
    updated_at: '2026-11-20T00:00:00',
  },
};

describe('AdminFlightForm', () => {
  const snackBarMock = {
    open: vi.fn(() => ({ onAction: () => of(void 0) })),
  };

  const flightServiceMock = {
    getById: vi.fn(() => of(PARENT_FLIGHT_DETAIL)),
    routeDuration: vi.fn(() =>
      of({ code: 1000, message: 'OK', data: { expected_minutes: 120, warn_minutes: 156, max_minutes: 240 } }),
    ),
    create: vi.fn(() =>
      of({
        code: 1000,
        message: 'Tạo chuyến bay thành công',
        data: {
          ...PARENT_FLIGHT_DETAIL.data,
          id: 999,
          flight_number: 'VN409_20261205',
          operation_status: 'DRAFT',
          sales_status: 'CLOSED',
        },
      }),
    ),
    update: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [AdminFlightForm],
      providers: [
        provideRouter([]),
        {
          provide: AirlineService,
          useValue: {
            list: vi.fn(() =>
              of({
                data: {
                  items: [{ id: 1, airline_code: 'VN', airline_name: 'Vietnam Airlines', status: 'ACTIVE' }],
                  pagination: { page: 1, size: 100, total_items: 1, total_pages: 1 },
                },
              }),
            ),
          },
        },
        {
          provide: AircraftService,
          useValue: {
            list: vi.fn(() =>
              of({
                data: {
                  items: [{ id: 2, aircraft_code: 'VN-A321-01', model: 'Airbus A321', seat_capacity: 180, status: 'ACTIVE' }],
                  pagination: { page: 1, size: 100, total_items: 1, total_pages: 1 },
                },
              }),
            ),
          },
        },
        {
          provide: AirportService,
          useValue: {
            list: vi.fn(() =>
              of({
                data: {
                  items: [
                    { id: 1, airport_code: 'HAN', airport_name: 'Nội Bài', status: 'ACTIVE' },
                    { id: 2, airport_code: 'SGN', airport_name: 'Tân Sơn Nhất', status: 'ACTIVE' },
                    { id: 3, airport_code: 'DAD', airport_name: 'Đà Nẵng', status: 'ACTIVE' },
                  ],
                  pagination: { page: 1, size: 100, total_items: 3, total_pages: 1 },
                },
              }),
            ),
          },
        },
        { provide: FlightAdminService, useValue: flightServiceMock },
        { provide: FlightFareService, useValue: { create: vi.fn(() => of({})) } },
        { provide: MatSnackBar, useValue: snackBarMock },
      ],
    }).compileComponents();
  });

  it('hiển thị đầy đủ quy ước sinh số hiệu trên một hàng riêng, dễ đọc và không có chọn chuyến gốc tự do', async () => {
    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const field = el.querySelector('.ff-field--generated-number') as HTMLElement;
    const hint = el.querySelector('.ff-hint') as HTMLElement;

    expect(field).not.toBeNull();
    expect(hint?.textContent).toContain('<mã hãng><STT>_yyyyMMdd');
    expect(hint?.textContent).toContain('9G401_20260701');
    expect(el.querySelector('app-flight-search-picker')).toBeNull();
    if (field) expect(getComputedStyle(field).gridColumn).toBe('1 / -1');
    if (hint) expect(getComputedStyle(hint).display).not.toBe('flex');
  });

  it('chế độ mở chuyến bổ sung (?parent_id=101) khóa cứng hãng, chặng bay và ngày khởi hành theo chuyến gốc', async () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({}),
          queryParamMap: convertToParamMap({ parent_id: '101' }),
        },
      },
    });

    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Mở chuyến bay bổ sung');
    expect(el.textContent).toContain('VN210_20261205');
    expect((el.querySelector('#ff-airline') as HTMLSelectElement).disabled).toBe(true);
    expect((el.querySelector('#ff-dep') as HTMLSelectElement).disabled).toBe(true);
    expect((el.querySelector('#ff-arr') as HTMLSelectElement).disabled).toBe(true);
    const depDate = el.querySelector('#ff-dep-date') as HTMLInputElement;
    expect(depDate.readOnly).toBe(true);
    expect(depDate.value).toBe('2026-12-05');
  });

  it('tạo chuyến bay thành công hiện Toast chứa số hiệu và điều hướng về chi tiết chuyến', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const form = (fixture.nativeElement as HTMLElement).querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(flightServiceMock.create).toHaveBeenCalledTimes(1);
    expect(snackBarMock.open).toHaveBeenCalledWith(
      expect.stringContaining('VN409_20261205'),
      'Sao chép mã',
      expect.objectContaining({ duration: 8000 }),
    );
    expect(navSpy).toHaveBeenCalledWith(['/admin/flights', 999]);
  });

  it('chặn giờ đến qua ngày hoặc quá 4 giờ và cảnh báo khi vượt thời gian dự kiến của tuyến', async () => {
    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      scheduledDeparture: { set(v: string): void };
      scheduledArrival: { set(v: string): void };
      scheduleError(): string | null;
      scheduleWarning(): string | null;
    };

    // Qua ngày -> chặn
    comp.scheduledDeparture.set('2026-12-01T22:00');
    comp.scheduledArrival.set('2026-12-02T00:15');
    fixture.detectChanges();
    expect(comp.scheduleError()).toContain('trùng ngày khởi hành');

    // Quá 4 giờ (250 phút) -> chặn
    comp.scheduledDeparture.set('2026-12-01T08:00');
    comp.scheduledArrival.set('2026-12-01T12:10');
    fixture.detectChanges();
    expect(comp.scheduleError()).toContain('240 phút');

    // Vượt dự kiến 120p (> 156p) nhưng <= 240p -> cảnh báo, không chặn
    comp.scheduledDeparture.set('2026-12-01T08:00');
    comp.scheduledArrival.set('2026-12-01T11:00');
    fixture.detectChanges();
    expect(comp.scheduleError()).toBeNull();
    expect(comp.scheduleWarning()).toContain('vượt thời gian dự kiến');
  });

  it('chặn mở chuyến bổ sung nếu chuyến gốc chưa đạt 95% lấp đầy', async () => {
    flightServiceMock.getById.mockReturnValueOnce(
      of({
        ...PARENT_FLIGHT_DETAIL,
        data: { ...PARENT_FLIGHT_DETAIL.data, total_seats: 180, available_seats: 30 }, // 83.3%
      }),
    );
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({}),
          queryParamMap: convertToParamMap({ parent_id: '101' }),
        },
      },
    });

    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('95%');
  });

  it('sửa chuyến bay bổ sung khóa ngày khởi hành/đến theo chuyến gốc và hiện chú thích chuyến gốc', async () => {
    flightServiceMock.getById.mockReturnValueOnce(
      of({
        ...PARENT_FLIGHT_DETAIL,
        data: {
          ...PARENT_FLIGHT_DETAIL.data,
          id: 205,
          flight_number: 'VN409_20261205',
          parent_flight_id: 101,
          parent_flight_number: 'VN210_20261205',
          operation_status: 'DRAFT',
          sales_status: 'CLOSED',
        },
      }),
    );
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({ id: '205' }),
          queryParamMap: convertToParamMap({}),
        },
      },
    });

    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Chuyến bay bổ sung cho chuyến gốc');
    expect(el.textContent).toContain('VN210_20261205');
    expect((el.querySelector('#ff-dep-date') as HTMLInputElement)?.readOnly).toBe(true);
    expect(el.querySelector('#ff-dep-time-only')).not.toBeNull();
    expect(el.querySelector('#ff-arr-time-only')).not.toBeNull();
  });

  it('sửa chuyến bay đang mở bán (OPEN) khóa giờ khởi hành và giờ đến dự kiến', async () => {
    flightServiceMock.getById.mockReturnValueOnce(
      of({
        ...PARENT_FLIGHT_DETAIL,
        data: { ...PARENT_FLIGHT_DETAIL.data, id: 101, sales_status: 'OPEN' },
      }),
    );
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({ id: '101' }),
          queryParamMap: convertToParamMap({}),
        },
      },
    });

    const fixture = TestBed.createComponent(AdminFlightForm);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect((el.querySelector('#ff-dep-time') as HTMLInputElement)?.disabled).toBe(true);
    expect((el.querySelector('#ff-arr-time') as HTMLInputElement)?.disabled).toBe(true);
  });
});
