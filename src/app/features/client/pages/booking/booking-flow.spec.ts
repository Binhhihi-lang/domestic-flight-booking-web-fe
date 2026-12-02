import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockRegistry } from '@core/mock/mock-registry';
import { mockInterceptor } from '@core/mock/mock.interceptor';
import { BookingFlowService, PublicFlightSearchItem } from '@core/services/booking-flow.service';
import { BookingPassengers } from '@features/client/pages/booking/booking-passengers';
import { BookingSeats } from '@features/client/pages/booking/booking-seats';
import { FlightResults } from '@features/client/pages/flight-results/flight-results';

const RETURN_FLIGHT: PublicFlightSearchItem = {
  id: 101,
  flight_id: 101,
  flight_number: 'VN-210',
  airline: { id: 1, airline_code: 'VN', airline_name: 'Vietnam Airlines', logo_url: null },
  aircraft: {
    id: 1,
    aircraft_code: 'VN-A321',
    model: 'Airbus A321',
    seat_capacity: 180,
    aisle_after: 'C',
  },
  departure_airport: {
    id: 1,
    airport_code: 'HAN',
    airport_name: 'Nội Bài',
    city_code: 'HAN',
    city_name: 'Hà Nội',
  },
  arrival_airport: {
    id: 2,
    airport_code: 'SGN',
    airport_name: 'Tân Sơn Nhất',
    city_code: 'SGN',
    city_name: 'TP. Hồ Chí Minh',
  },
  scheduled_departure: '2026-12-10T08:00:00',
  scheduled_arrival: '2026-12-10T10:10:00',
  duration_minutes: 130,
  operation_status: 'SCHEDULED',
  sales_status: 'OPEN',
  lowest_adult_price: 1_000_000,
  lowest_fare_class_code: null,
  lowest_fare_class_name: null,
  fares: [],
};

describe('Luồng Đặt vé Khách hàng Bước 1–3 (Cụm 5A)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FlightResults, BookingSeats, BookingPassengers],
      providers: [
        provideRouter([]),
        MockRegistry,
        provideHttpClient(withInterceptors([mockInterceptor])),
      ],
    }).compileComponents();
  });

  it('FlightResults tải danh sách chuyến và mở modal 3 tầng (tab khoang, thẻ hạng vé, bảng so sánh, gợi ý nâng hạng)', async () => {
    const fixture = TestBed.createComponent(FlightResults);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('VN-210');

    const compareBtn = el.querySelector('article.fr-card button') as HTMLButtonElement;
    compareBtn.click();
    fixture.detectChanges();

    const modal = el.querySelector('.vf-modal-panel');
    expect(modal).not.toBeNull();
    expect(modal?.querySelectorAll('.cabtab').length).toBeGreaterThanOrEqual(2);
    expect(modal?.querySelectorAll('.fdcol').length).toBeGreaterThanOrEqual(1);

    const table = modal?.querySelector('table.fr-compare-table');
    expect(table).not.toBeNull();
    expect(table?.textContent).toContain('Giá vé');
    expect(table?.textContent).toContain('Hành lý xách tay');
    expect(table?.textContent).toContain('Hành lý ký gửi');
    expect(table?.textContent).toContain('Đổi vé');
    expect(table?.textContent).toContain('Hoàn vé');
    expect(table?.textContent).toContain('Chọn ghế');
    expect(table?.textContent).toContain('Phổ thông tiết kiệm');

    // Chuyển tab sang Thương gia để kiểm tra lọc theo khoang
    const tabs = modal?.querySelectorAll('.cabtab') as NodeListOf<HTMLButtonElement>;
    const bizTab = Array.from(tabs).find((t) => t.textContent?.includes('Thương gia'));
    expect(bizTab).toBeTruthy();
    bizTab!.click();
    fixture.detectChanges();
    expect(modal?.querySelector('table.fr-compare-table')?.textContent).toContain('Thương gia linh hoạt');
  });

  it('BookingSeats chỉ render ghế thuộc khoang đã mua (ECONOMY), ẩn hoàn toàn ghế BUSINESS khỏi DOM', async () => {
    const fixture = TestBed.createComponent(BookingSeats);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Stepper 5 bước chuẩn (không lặp số)
    expect(el.textContent).toContain('Chọn chuyến');
    expect(el.textContent).toContain('Chọn ghế');
    expect(el.textContent).toContain('Hành khách');
    expect(el.textContent).toContain('Xem lại');
    expect(el.textContent).toContain('Thanh toán');
    expect(el.textContent).not.toContain('2. Chọn ghế');

    // Hàng 1 là BUSINESS và Hàng 2 là PREMIUM_ECONOMY → KHÔNG ĐƯỢC render trong DOM
    const seat1B = el.querySelector('button[aria-label^="Ghế 1B"]');
    const seat2A = el.querySelector('button[aria-label^="Ghế 2A"]');
    expect(seat1B).toBeNull();
    expect(seat2A).toBeNull();

    // Hàng 3 là ECONOMY và AVAILABLE → hiển thị và chọn được
    const seat3A = el.querySelector('button[aria-label^="Ghế 3A"]') as HTMLButtonElement;
    expect(seat3A).not.toBeNull();
    expect(seat3A.disabled).toBe(false);
    seat3A.click();
    fixture.detectChanges();

    const flow = TestBed.inject(BookingFlowService);
    expect(flow.draftPassengers()[0].seat_code).toBe('3A');
    expect(el.textContent).toContain('Chú thích loại ghế & phụ thu');
  });

  it('BookingSeats hiển thị màu ghế đặc theo cấu hình, không tô viền theo màu loại ghế', async () => {
    const fixture = TestBed.createComponent(BookingSeats);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const seat = fixture.nativeElement.querySelector(
      'button[aria-label^="Ghế 3A"]',
    ) as HTMLButtonElement;
    expect(seat.style.background).toBe('rgb(45, 156, 219)');
    expect(getComputedStyle(seat).borderTopStyle).toBe('none');
  });

  it('BookingSeats không cho tiếp tục khi còn hành khách chưa chọn ghế', async () => {
    const fixture = TestBed.createComponent(BookingSeats);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const continueButton = el.querySelector('app-app-button button') as HTMLButtonElement;
    const availableSeats = Array.from(
      el.querySelectorAll<HTMLButtonElement>('button.bs-seat--available'),
    );

    expect(continueButton.disabled).toBe(true);
    availableSeats[0].click();
    fixture.detectChanges();
    expect(continueButton.disabled).toBe(true);

    availableSeats[1].click();
    fixture.detectChanges();
    expect(continueButton.disabled).toBe(false);
  });

  it('BookingSeats không yêu cầu chọn ghế riêng cho em bé', async () => {
    TestBed.inject(BookingFlowService).setPassengerCounts(1, 0, 1);
    const fixture = TestBed.createComponent(BookingSeats);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const continueButton = el.querySelector('app-app-button button') as HTMLButtonElement;
    expect(continueButton.disabled).toBe(true);

    const firstAvailableSeat = el.querySelector('button.bs-seat--available') as HTMLButtonElement;
    firstAvailableSeat.click();
    fixture.detectChanges();
    expect(continueButton.disabled).toBe(false);
  });

  it('BookingSeats yêu cầu cả ghế chiều về trước khi tiếp tục với vé khứ hồi', async () => {
    const flow = TestBed.inject(BookingFlowService);
    flow.tripType.set('ROUND_TRIP');
    flow.selectedReturnFlight.set(RETURN_FLIGHT);
    const fixture = TestBed.createComponent(BookingSeats);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const availableSeats = Array.from(
      el.querySelectorAll<HTMLButtonElement>('button.bs-seat--available'),
    );
    const continueButton = el.querySelector('app-app-button button') as HTMLButtonElement;
    availableSeats[0].click();
    fixture.detectChanges();
    availableSeats[1].click();
    fixture.detectChanges();

    expect(flow.draftPassengers().every((passenger) => passenger.seat_code)).toBe(true);
    expect(flow.draftPassengers().every((passenger) => !passenger.return_seat_code)).toBe(true);
    expect(continueButton.disabled).toBe(true);
  });

  it('BookingSeats gán được ghế cho nhiều hành khách, chọn xong tự chuyển sang khách kế tiếp', async () => {
    const fixture = TestBed.createComponent(BookingSeats);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const flow = TestBed.inject(BookingFlowService);
    const el = fixture.nativeElement as HTMLElement;
    const seats = Array.from(
      el.querySelectorAll<HTMLButtonElement>('button.bs-seat.bs-seat--available'),
    );
    expect(seats.length).toBeGreaterThanOrEqual(2);

    seats[0].click();
    fixture.detectChanges();
    seats[1].click();
    fixture.detectChanges();

    const pax = flow.draftPassengers();
    expect(pax[0].seat_code).toBeTruthy();
    expect(pax[1].seat_code).toBeTruthy();
    expect(pax[0].seat_code).not.toBe(pax[1].seat_code);
    expect(el.textContent).toContain('Đang chọn ghế cho');
  });

  it('BookingPassengers mở popup hành lý ký gửi chia 2 cột, chọn gói và tăng số lượng kiện', async () => {
    const fixture = TestBed.createComponent(BookingPassengers);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 600));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Không tự điền dữ liệu giả cho hành khách mới
    expect(el.textContent).toContain('Chưa nhập thông tin');

    // Mở popup hành lý từ card Hành lý ký gửi theo chặng (W-RT-04)
    const bagCard = el.querySelector('.bagf__c') as HTMLElement;
    expect(bagCard).not.toBeNull();
    bagCard.click();
    fixture.detectChanges();

    const modal = el.querySelector('.vf-modal-panel');
    expect(modal).not.toBeNull();
    expect(modal?.querySelector('.bagsplit')).not.toBeNull();
    expect(modal?.textContent).toContain('Ký gửi tiêu chuẩn 23kg');

    // Chọn gói hành lý đầu tiên và tăng số lượng lên 2
    const pickBtns = modal?.querySelectorAll('.bp-bag-opt__pick') as NodeListOf<HTMLButtonElement>;
    expect(pickBtns.length).toBeGreaterThan(0);
    pickBtns[0].click();
    fixture.detectChanges();

    const incBtn = modal?.querySelector('button[aria-label="Tăng số kiện"]') as HTMLButtonElement;
    expect(incBtn).not.toBeNull();
    incBtn.click();
    fixture.detectChanges();

    const flow = TestBed.inject(BookingFlowService);
    expect(flow.draftPassengers()[0].baggage_option_id).not.toBeNull();
    expect(flow.draftPassengers()[0].baggage_price).toBeGreaterThan(0);

    // Hành khách thứ 2 chọn gói riêng — lựa chọn của người thứ nhất phải được giữ nguyên
    const paxCards = modal?.querySelectorAll('.bagpax') as NodeListOf<HTMLElement>;
    expect(paxCards.length).toBeGreaterThanOrEqual(2);
    const secondPick = paxCards[1].querySelector('.bp-bag-opt__pick') as HTMLButtonElement;
    secondPick.click();
    fixture.detectChanges();

    expect(flow.draftPassengers()[0].baggage_option_id).not.toBeNull();
    expect(flow.draftPassengers()[1].baggage_option_id).not.toBeNull();
  });

  it('BookingPassengers chặn lưu modal và báo lỗi ngay trong modal khi ngày sinh không khớp độ tuổi', async () => {
    const fixture = TestBed.createComponent(BookingPassengers);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 300));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const editBtn = el.querySelector('.bp-paxitem app-app-button button') as HTMLButtonElement;
    expect(editBtn).not.toBeNull();
    editBtn.click();
    fixture.detectChanges();

    const modal = el.querySelector('.vf-modal-panel') as HTMLElement;
    expect(modal).not.toBeNull();

    const nameInput = modal.querySelector('#edit-pax-name') as HTMLInputElement;
    const dobInput = modal.querySelector('#edit-pax-dob') as HTMLInputElement;
    nameInput.value = 'Nguyễn Minh Anh';
    nameInput.dispatchEvent(new Event('input'));
    // Nhập tuổi 5 cho hành khách ADULT
    const tooYoungYear = new Date().getFullYear() - 5;
    dobInput.value = `${tooYoungYear}-05-10`;
    dobInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const buttons = Array.from(modal.querySelectorAll('footer button')) as HTMLButtonElement[];
    const saveBtn = buttons.find((b) => b.textContent?.includes('Lưu hành khách'));
    expect(saveBtn).toBeTruthy();
    saveBtn!.click();
    fixture.detectChanges();

    // Modal vẫn mở và thông báo lỗi nằm ngay bên trong modal
    expect(el.querySelector('.vf-modal-panel')).not.toBeNull();
    expect(modal.textContent).toContain('Người lớn phải từ 12 tuổi trở lên');
  });
});
