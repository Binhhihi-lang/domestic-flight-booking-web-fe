import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { MockRegistry } from '@core/mock/mock-registry';
import { mockInterceptor } from '@core/mock/mock.interceptor';
import { ApiResponse } from '@core/models/api-response.model';
import { FlightFare } from '@core/models/flight.model';
import { AdminFlightFareDetail } from '@features/admin/pages/flight-fares/flight-fare-detail';
import { AdminFlightFareForm } from '@features/admin/pages/flight-fares/flight-fare-form';
import { AdminFlightFares } from '@features/admin/pages/flight-fares/flight-fares';

describe('AdminFlightFares (Bảng giá chuyến bay — Cụm DA2.2 / 3A)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminFlightFares, AdminFlightFareDetail, AdminFlightFareForm],
      providers: [
        provideRouter([]),
        MockRegistry,
        provideHttpClient(withInterceptors([mockInterceptor])),
      ],
    }).compileComponents();
  });

  it('render bảng giá với Hạng dịch vụ, ServerPager, FlightSearchPicker và nút Sửa', async () => {
    const fixture = TestBed.createComponent(AdminFlightFares);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('VN-210');
    expect(text).toContain('VN_ECO_SAVER');
    expect(text).toContain('Hạng vé');
    expect(text).toContain('Hạng dịch vụ');
    expect(text).toContain('Sao chép từ chuyến khác');
    expect(text).toContain('1.640.000đ');
    expect(text).toContain('1.230.000đ');
    expect(text).toContain('164.000đ');
    expect(text).toContain('Sửa');
    expect(el.querySelector('app-server-pager')).toBeTruthy();
    expect(el.querySelector('app-flight-search-picker')).toBeTruthy();
  });

  it('MockRegistry tự động tính giá trẻ em 75% & em bé 10% khi tạo dòng giá hợp lệ', () => {
    const registry = new MockRegistry();
    const res = registry.resolve('POST', '/api/admin/flight-fares', {
      flight_id: 101,
      fare_class_id: 1,
      base_fare: 1500000,
      tax_fee: 500000,
      currency: 'VND',
      effective_from: '2026-12-05T00:00:00',
      effective_to: '2026-12-31T23:59:00',
    }) as ApiResponse<FlightFare>;

    expect(res.code).toBe(1000);
    expect(res.data.adult_price).toBe(2000000);
    expect(res.data.child_price).toBe(1500000);
    expect(res.data.infant_price).toBe(200000);
  });

  it('MockRegistry chặn chồng lấn khoảng hiệu lực cùng chuyến và hạng vé (1006)', () => {
    const registry = new MockRegistry();
    const res = registry.resolve('POST', '/api/admin/flight-fares', {
      flight_id: 101,
      fare_class_id: 1,
      base_fare: 1200000,
      tax_fee: 490000,
      effective_from: '2026-11-15T00:00:00',
      effective_to: '2026-11-25T23:59:00',
    }) as ApiResponse<null>;

    expect(res.code).toBe(1006);
  });

  it('MockRegistry chặn gán hạng vé không thuộc hãng bay của chuyến (1006)', () => {
    const registry = new MockRegistry();
    // Chuyến 101 của VN, hạng vé 5 (VJ_ECO) của VJ
    const res = registry.resolve('POST', '/api/admin/flight-fares', {
      flight_id: 101,
      fare_class_id: 5,
      base_fare: 900000,
      tax_fee: 480000,
    }) as ApiResponse<null>;

    expect(res.code).toBe(1006);
  });

  it('click vào 1 dòng trong Bảng giá chuyến bay điều hướng sang trang chi tiết /admin/flight-fares/:id', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminFlightFares);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const firstRow = (fixture.nativeElement as HTMLElement).querySelector(
      'tbody tr.ffare-row',
    ) as HTMLTableRowElement;
    expect(firstRow).toBeTruthy();
    firstRow.click();

    expect(navSpy).toHaveBeenCalledWith(['/admin/flight-fares', expect.any(Number)]);
  });

  it('AdminFlightFareDetail hiển thị đầy đủ giá Người lớn / Trẻ em 75% / Em bé 10% và thông tin hiệu lực', async () => {
    const registry = new MockRegistry();
    const listRes = registry.resolve('GET', '/api/admin/flight-fares?page=1&size=1') as ApiResponse<{
      items: FlightFare[];
    }>;
    const firstFare = listRes.data.items[0];
    expect(firstFare).toBeTruthy();

    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: {
          paramMap: convertToParamMap({ id: String(firstFare.id) }),
          queryParamMap: convertToParamMap({}),
        },
      },
    });

    const fixture = TestBed.createComponent(AdminFlightFareDetail);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 850));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain(firstFare.fare_class_code);
    expect(text).toContain(firstFare.flight_number);
    expect(text).toContain('Giá Người lớn (100%)');
    expect(text).toContain('Giá Trẻ em (75%)');
    expect(text).toContain('Giá Em bé (10%)');
    expect(text).toContain('Sửa dòng giá');
  });

  it('MockRegistry lọc bảng giá theo khoảng ngày (valid_from/valid_to) và trả danh sách chồng lấn phân trang', () => {
    const registry = new MockRegistry();
    const invalidRange = registry.resolve(
      'GET',
      '/api/admin/flight-fares?valid_from=2026-12-20&valid_to=2026-12-01',
    ) as ApiResponse<null>;
    expect(invalidRange.code).toBe(1006);

    const overlaps = registry.resolve(
      'GET',
      '/api/admin/flight-fares/overlaps?flight_id=101&fare_class_id=1&effective_from=2026-11-15T00:00:00&effective_to=2026-11-25T23:59:00&page=1&size=5',
    ) as ApiResponse<{ items: FlightFare[]; pagination: { total_items: number } }>;
    expect(overlaps.code).toBe(1000);
    expect(overlaps.data.pagination.total_items).toBeGreaterThanOrEqual(1);
    expect(overlaps.data.items.length).toBeGreaterThanOrEqual(1);
  });

  it('AdminFlightFareForm (trang riêng thêm dòng giá) hiển thị cả ô Sao chép từ chuyến bay khác và form nhập thủ công', async () => {
    const fixture = TestBed.createComponent(AdminFlightFareForm);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 400));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Thêm dòng bảng giá mới');
    expect(text).toContain('Sao chép từ chuyến bay khác');
    expect(text).toContain('Nhập thủ công một dòng giá');
  });
});
