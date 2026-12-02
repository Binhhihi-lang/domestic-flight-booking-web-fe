import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AirlineService } from '@core/services/airline.service';
import { AircraftService, AirportService } from '@core/services/catalog.service';
import { FlightAdminService } from '@core/services/flight-admin.service';
import { FlightSearchPicker } from '@shared/components/flight-search-picker/flight-search-picker';
import { AdminFlightForm } from '@features/admin/pages/flights/flight-form';

@Component({
  selector: 'app-flight-search-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
})
class FlightSearchPickerStub {
  readonly multiple = input(false);
  readonly selectedId = input<number | null>(null);
  readonly selectedLabels = input<Record<number, string>>({});
  readonly placeholder = input('');
  readonly selectedIdChange = output<number | null>();
}

const EMPTY_PAGE = {
  data: {
    items: [],
    pagination: { page: 1, size: 100, total_items: 0, total_pages: 0 },
  },
};

describe('AdminFlightForm', () => {
  beforeEach(async () => {
    const testingModule = TestBed.configureTestingModule({
      imports: [AdminFlightForm],
      providers: [
        provideRouter([]),
        { provide: AirlineService, useValue: { list: vi.fn(() => of(EMPTY_PAGE)) } },
        { provide: AircraftService, useValue: { list: vi.fn(() => of(EMPTY_PAGE)) } },
        { provide: AirportService, useValue: { list: vi.fn(() => of(EMPTY_PAGE)) } },
        { provide: FlightAdminService, useValue: {} },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    });
    testingModule.overrideComponent(AdminFlightForm, {
      remove: { imports: [FlightSearchPicker] },
      add: { imports: [FlightSearchPickerStub] },
    });
    await testingModule.compileComponents();
  });

  it('hiển thị đầy đủ quy ước sinh số hiệu trên một hàng riêng, dễ đọc', async () => {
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
    if (field) expect(getComputedStyle(field).gridColumn).toBe('1 / -1');
    if (hint) expect(getComputedStyle(hint).display).not.toBe('flex');
  });
});
