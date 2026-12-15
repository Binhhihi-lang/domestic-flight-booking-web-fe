import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MockRegistry } from '@core/mock/mock-registry';
import { mockInterceptor } from '@core/mock/mock.interceptor';
import { AdminBookings } from '@features/admin/pages/bookings/bookings';

describe('AdminBookings — bộ lọc', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminBookings],
      providers: [
        provideRouter([]),
        MockRegistry,
        provideHttpClient(withInterceptors([mockInterceptor])),
      ],
    }).compileComponents();
  });

  it('chỉ hiện nút Bỏ lọc khi có điều kiện lọc và xóa sạch khi bấm', async () => {
    const fixture = TestBed.createComponent(AdminBookings);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 200));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#abk-clear')).toBeNull();

    const input = el.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'DH';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 400));
    fixture.detectChanges();

    expect(el.querySelector('#abk-clear')).toBeTruthy();

    (el.querySelector('#abk-clear button') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(input.value).toBe('');
    expect(el.querySelector('#abk-clear')).toBeNull();
  });
});
