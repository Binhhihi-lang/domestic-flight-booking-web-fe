import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import {
  FlightDetailRecord,
  FlightOperationStatus,
  FlightSalesStatus,
  MAX_FLIGHT_DURATION_MINUTES,
  RouteDurationEstimate,
  SUPPLEMENTARY_MIN_OCCUPANCY_PERCENT,
  flightOccupancyPercent,
  meetsSupplementaryThreshold,
} from '@core/models/flight.model';
import { AirlineService } from '@core/services/airline.service';
import { AircraftService, AirportService } from '@core/services/catalog.service';
import { FlightAdminService, FlightFareService } from '@core/services/flight-admin.service';
import { AppAlert } from '@shared/ui/app-alert/app-alert';
import { AppButton } from '@shared/ui/app-button/app-button';
import { SkeletonBlock } from '@shared/ui/skeleton-block/skeleton-block';
import { BadgeTone, StatusBadge } from '@shared/ui/status-badge/status-badge';

const OP_STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' },
  SCHEDULED: { label: 'Đúng giờ', tone: 'info' },
  BOARDING: { label: 'Đang lên tàu', tone: 'warning' },
  DELAYED: { label: 'Chậm chuyến', tone: 'warning' },
  DEPARTED: { label: 'Đã cất cánh', tone: 'info' },
  ARRIVED: { label: 'Đã hạ cánh', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
};

/**
 * Biểu mẫu Tạo / Sửa chuyến bay & Mở chuyến bay bổ sung (`/admin/flights/new`, `/admin/flights/:id/edit`).
 *
 * 3 chế độ rõ ràng:
 * - Tạo chuyến thường: không cho chọn chuyến gốc tự do; khóa mặc định Nháp (`DRAFT`) + Đóng bán (`CLOSED`).
 * - Mở chuyến bổ sung (`/admin/flights/new?parent_id=...`): khóa cứng hãng bay, chặng bay và ngày khởi hành
 *   theo chuyến gốc, tự sinh số hiệu mới khác chuyến gốc, hỗ trợ tự động sao chép bảng giá.
 * - Sửa chuyến bay (`/admin/flights/:id/edit`): khóa hãng/chặng/tàu bay khi đã có đặt chỗ; khóa sửa lịch
 *   khi chuyến đã kết thúc (`DEPARTED`/`ARRIVED`/`CANCELLED`).
 */
@Component({
  selector: 'app-admin-flight-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    MatIconModule,
    AppAlert,
    AppButton,
    SkeletonBlock,
    StatusBadge,
  ],
  template: `
    <section class="wrap ff-page">
      <header class="ff-head">
        <div>
          <h1>
            {{
              isEdit()
                ? 'Sửa chuyến bay'
                : isSupplementary()
                  ? 'Mở chuyến bay bổ sung'
                  : 'Thêm chuyến bay mới'
            }}
          </h1>
          <p class="ff-sub">
            {{
              isSupplementary()
                ? 'Tăng cường chuyến bay cùng hãng, cùng chặng và trong cùng ngày với chuyến gốc'
                : 'Cấu hình lịch khai thác, tàu bay và tuyến bay'
            }}
          </p>
        </div>
        <a
          [routerLink]="isSupplementary() && parentId ? ['/admin/flights', parentId] : ['/admin/flights']"
          class="ff-back"
        >
          <mat-icon aria-hidden="true">arrow_back</mat-icon>
          {{ isSupplementary() ? 'Về chi tiết chuyến gốc' : 'Quay lại danh sách' }}
        </a>
      </header>

      @if (isSupplementary() && parentFlight(); as parent) {
        <div class="ff-parent-banner" role="region" aria-label="Thông tin chuyến bay gốc">
          <div class="ff-parent-banner__icon">
            <mat-icon aria-hidden="true">flight_takeoff</mat-icon>
          </div>
          <div class="ff-parent-banner__body">
            <div class="ff-parent-banner__title">
              Đang mở chuyến bay bổ sung cho chuyến gốc
              <strong>{{ parent.flight_number }}</strong>
            </div>
            <p class="ff-parent-banner__meta">
              {{ parent.airline.airline_name }} ·
              {{ parent.departure_airport.airport_code }} → {{ parent.arrival_airport.airport_code }} ·
              Ngày {{ formatDisplayDate(parent.scheduled_departure) }} ·
              Còn <strong>{{ parent.available_seats }}/{{ parent.total_seats || parent.aircraft.seat_capacity }}</strong> ghế ·
              Hệ thống sẽ tự cấp số hiệu mới khác với chuyến gốc.
            </p>
          </div>
        </div>
      } @else if (isEdit() && isChildFlight()) {
        <div class="ff-parent-banner" role="region" aria-label="Thông tin chuyến bay gốc">
          <div class="ff-parent-banner__icon">
            <mat-icon aria-hidden="true">flight_takeoff</mat-icon>
          </div>
          <div class="ff-parent-banner__body">
            <div class="ff-parent-banner__title">
              Chuyến bay bổ sung cho chuyến gốc
              @if (parentFlightId()) {
                <a [routerLink]="['/admin/flights', parentFlightId()]" class="ff-op-link">
                  {{ parentFlightNumber() || ('#' + parentFlightId()) }}
                </a>
              }
            </div>
            <p class="ff-parent-banner__meta">
              Hãng khai thác, chặng bay và ngày khởi hành/đến ({{ parentDepDate() }}) được cố định theo chuyến bay gốc.
            </p>
          </div>
        </div>
      }

      <div class="ff-card">
        @if (error()) {
          <app-alert tone="error" title="Dữ liệu chưa hợp lệ" [message]="error()!" />
        }

        @if (parentLoadError()) {
          <app-alert tone="error" title="Không thể mở chuyến bổ sung" [message]="parentLoadError()!" />
        }

        @if (isEdit() && isTerminal()) {
          <app-alert
            tone="warning"
            title="Chuyến bay đã khóa chỉnh sửa"
            message="Chuyến bay đã cất cánh, đã hạ cánh hoặc đã hủy nên không thể chỉnh sửa lịch trình. Nếu cần cập nhật trạng thái hạ cánh, vui lòng vào màn Cập nhật vận hành."
          />
        } @else if (isEdit() && (salesStatus() === 'OPEN' || hasBookings())) {
          <app-alert
            tone="info"
            title="Chuyến bay đang mở bán / đã có đặt chỗ"
            message="Giờ khởi hành, giờ đến dự kiến, hãng khai thác và chặng bay được khóa để đảm bảo tính chặt chẽ cho vé đã bán. Nếu cần cập nhật tình trạng chậm chuyến / hủy chuyến, vui lòng vào màn Cập nhật vận hành."
          />
        }

        @if (loading()) {
          <div class="ff-skel">
            <app-skeleton-block height="42px" />
            <app-skeleton-block height="42px" />
            <app-skeleton-block height="42px" />
          </div>
        } @else {
          <form class="ff-form" (ngSubmit)="submit()">
            <div class="ff-grid">
              @if (isEdit()) {
                <div class="ff-field">
                  <label for="ff-number">Số hiệu chuyến bay</label>
                  <input
                    id="ff-number"
                    name="flight_number"
                    type="text"
                    maxlength="20"
                    readonly
                    [ngModel]="flightNumber()"
                  />
                </div>
              } @else {
                <div class="ff-field ff-field--generated-number">
                  <span class="ff-field__label">Số hiệu chuyến bay</span>
                  <p class="ff-hint">
                    Hệ thống tự sinh khi lưu theo quy ước
                    <b>&lt;mã hãng&gt;&lt;STT&gt;_yyyyMMdd</b>
                    — ví dụ <b>9G401_20260701</b>.
                    @if (isSupplementary()) {
                      <span>Chuyến bổ sung luôn được cấp mã định danh mới khác chuyến gốc.</span>
                    }
                  </p>
                </div>
              }

              <div class="ff-field">
                <label for="ff-airline">Hãng hàng không *</label>
                <select
                  id="ff-airline"
                  name="airline_id"
                  required
                  [disabled]="lockRouteAndAirline()"
                  [ngModel]="airlineId()"
                  (ngModelChange)="airlineId.set(+$event)"
                >
                  <option [ngValue]="0">— Chọn hãng bay —</option>
                  @for (a of airlines(); track a.id) {
                    <option [ngValue]="a.id">{{ a.airline_code }} — {{ a.airline_name }}</option>
                  }
                </select>
              </div>

              <div class="ff-field">
                <label for="ff-aircraft">Tàu bay khai thác (đang hoạt động) *</label>
                <select
                  id="ff-aircraft"
                  name="aircraft_id"
                  required
                  [disabled]="isEdit() && (hasBookings() || isTerminal())"
                  [ngModel]="aircraftId()"
                  (ngModelChange)="aircraftId.set(+$event)"
                >
                  <option [ngValue]="0">— Chọn tàu bay —</option>
                  @for (ac of activeAircrafts(); track ac.id) {
                    <option [ngValue]="ac.id">
                      {{ ac.aircraft_code }} — {{ ac.model }} ({{ ac.seat_capacity }} ghế)
                    </option>
                  }
                </select>
              </div>

              <div class="ff-field">
                <label for="ff-dep">Sân bay khởi hành *</label>
                <select
                  id="ff-dep"
                  name="departure_airport_id"
                  required
                  [disabled]="lockRouteAndAirline()"
                  [ngModel]="departureAirportId()"
                  (ngModelChange)="departureAirportId.set(+$event)"
                >
                  <option [ngValue]="0">— Chọn sân bay đi —</option>
                  @for (ap of airports(); track ap.id) {
                    <option [ngValue]="ap.id">{{ ap.airport_code }} — {{ ap.airport_name }}</option>
                  }
                </select>
              </div>

              <div class="ff-field">
                <label for="ff-arr">Sân bay đến *</label>
                <select
                  id="ff-arr"
                  name="arrival_airport_id"
                  required
                  [disabled]="lockRouteAndAirline()"
                  [ngModel]="arrivalAirportId()"
                  (ngModelChange)="arrivalAirportId.set(+$event)"
                >
                  <option [ngValue]="0">— Chọn sân bay đến —</option>
                  @for (ap of airports(); track ap.id) {
                    <option [ngValue]="ap.id">{{ ap.airport_code }} — {{ ap.airport_name }}</option>
                  }
                </select>
              </div>

              @if (isChildFlight()) {
                <div class="ff-field">
                  <label for="ff-dep-date">Ngày khởi hành (cố định theo chuyến gốc) *</label>
                  <input
                    id="ff-dep-date"
                    name="parent_dep_date"
                    type="date"
                    readonly
                    [ngModel]="parentDepDate()"
                  />
                </div>

                <div class="ff-field">
                  <label for="ff-dep-time-only">Giờ khởi hành dự kiến *</label>
                  <input
                    id="ff-dep-time-only"
                    name="supplementary_dep_time"
                    type="time"
                    required
                    [disabled]="lockSchedule()"
                    [ngModel]="supplementaryDepTime()"
                    (ngModelChange)="onSupplementaryTimeChange($event)"
                  />
                </div>
              } @else {
                <div class="ff-field">
                  <label for="ff-dep-time">Giờ khởi hành dự kiến *</label>
                  <input
                    id="ff-dep-time"
                    name="scheduled_departure"
                    type="datetime-local"
                    required
                    [disabled]="lockSchedule()"
                    [ngModel]="scheduledDeparture()"
                    (ngModelChange)="scheduledDeparture.set($event)"
                  />
                </div>
              }

              @if (isChildFlight()) {
                <div class="ff-field">
                  <label for="ff-arr-time-only">Giờ đến dự kiến (cùng ngày {{ parentDepDate() }}) *</label>
                  <input
                    id="ff-arr-time-only"
                    name="supplementary_arr_time"
                    type="time"
                    required
                    [disabled]="lockSchedule()"
                    [ngModel]="supplementaryArrTime()"
                    (ngModelChange)="onSupplementaryArrTimeChange($event)"
                  />
                </div>
              } @else {
                <div class="ff-field">
                  <label for="ff-arr-time">Giờ đến dự kiến *</label>
                  <input
                    id="ff-arr-time"
                    name="scheduled_arrival"
                    type="datetime-local"
                    required
                    [disabled]="lockSchedule()"
                    [ngModel]="scheduledArrival()"
                    (ngModelChange)="scheduledArrival.set($event)"
                  />
                </div>
              }

              @if (scheduleError()) {
                <div class="ff-field ff-field--full">
                  <app-alert
                    tone="error"
                    title="Giờ đến không hợp lệ"
                    [message]="scheduleError()!"
                  />
                </div>
              } @else if (scheduleWarning()) {
                <div class="ff-field ff-field--full">
                  <app-alert
                    tone="warning"
                    title="Cảnh báo thời gian bay"
                    [message]="scheduleWarning()!"
                  />
                </div>
              }

              <div class="ff-field ff-field--full">
                <span class="ff-field__label">Trạng thái vận hành &amp; mở bán</span>
                @if (isEdit()) {
                  <div class="ff-status-box">
                    <div class="ff-status-badges">
                      <app-status-badge
                        [tone]="opStatusMeta(operationStatus()).tone"
                        [label]="opStatusMeta(operationStatus()).label"
                      />
                      <app-status-badge
                        [tone]="salesStatus() === 'OPEN' ? 'success' : 'neutral'"
                        [label]="salesStatus() === 'OPEN' ? 'Đang mở bán' : 'Đóng bán'"
                      />
                    </div>
                    <a [routerLink]="['/admin/flights', editId, 'operation']" class="ff-op-link">
                      Chuyển trạng thái vận hành →
                    </a>
                  </div>
                } @else {
                  <div class="ff-status-box">
                    <div class="ff-status-badges">
                      <app-status-badge tone="neutral" label="Nháp (DRAFT)" />
                      <app-status-badge tone="neutral" label="Đóng bán (CLOSED)" />
                    </div>
                    <span class="ff-status-note">
                      Chuyến mới tạo mặc định ở trạng thái Nháp &amp; Đóng bán; chỉ mở bán sau khi đủ bảng giá và tồn ghế.
                    </span>
                  </div>
                }
              </div>

              @if (isSupplementary() && parentFlight(); as parent) {
                <div class="ff-field ff-field--full">
                  <label class="ff-checkbox-row">
                    <input
                      type="checkbox"
                      name="copy_parent_fares"
                      [ngModel]="copyParentFares()"
                      (ngModelChange)="copyParentFares.set($event)"
                    />
                    <span>
                      Tự động sao chép bảng giá từ chuyến gốc
                      (<strong>{{ parent.fares.length }}</strong> hạng giá đang áp dụng)
                    </span>
                  </label>
                </div>
              }
            </div>

            <div class="ff-actions">
              <a routerLink="/admin/flights" class="ff-cancel">Hủy</a>
              <app-app-button
                variant="primary"
                type="submit"
                [disabled]="saving() || !!parentLoadError() || (isEdit() && isTerminal())"
              >
                {{
                  saving()
                    ? 'Đang lưu...'
                    : isEdit()
                      ? 'Lưu thay đổi'
                      : isSupplementary()
                        ? 'Tạo chuyến bổ sung'
                        : 'Tạo chuyến bay'
                }}
              </app-app-button>
            </div>
          </form>
        }
      </div>
    </section>
  `,
  styles: `
    .ff-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
      max-width: 920px;
    }
    .ff-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .ff-head h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h1);
      color: var(--color-ink);
    }
    .ff-sub {
      margin: 4px 0 0;
      color: var(--color-ink-muted);
      font-size: var(--text-small);
    }
    .ff-back {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: var(--radius);
      border: 1px solid var(--color-border);
      background: var(--color-surface);
      color: var(--color-ink);
      text-decoration: none;
      font-size: var(--text-small);
      font-weight: 600;
      transition:
        background-color var(--dur-fast) var(--ease),
        border-color var(--dur-fast) var(--ease),
        color var(--dur-fast) var(--ease);
    }
    .ff-back:hover {
      background: var(--color-surface-alt);
      border-color: var(--color-primary-bright);
      color: var(--color-primary);
    }
    .ff-back mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .ff-parent-banner {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 16px 18px;
      border-radius: var(--radius-lg);
      border: 1px solid var(--color-primary-bright);
      background: var(--color-primary-soft);
      color: var(--color-ink);
    }
    .ff-parent-banner__icon {
      width: 40px;
      height: 40px;
      border-radius: var(--radius);
      background: var(--color-surface);
      color: var(--color-primary);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ff-parent-banner__title {
      font-size: var(--text-body);
      color: var(--color-ink);
    }
    .ff-parent-banner__meta {
      margin: 4px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .ff-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .ff-skel {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ff-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 768px) {
      .ff-grid {
        grid-template-columns: 1fr;
      }
    }
    @media (max-width: 640px) {
      .ff-parent-banner {
        flex-direction: column;
      }
      .ff-actions {
        flex-wrap: wrap;
      }
    }
    .ff-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ff-field--full {
      grid-column: 1 / -1;
    }
    .ff-field label,
    .ff-field__label {
      font-size: var(--text-small);
      font-weight: 600;
      color: var(--color-ink);
    }
    .ff-field--generated-number {
      grid-column: 1 / -1;
    }
    .ff-field input,
    .ff-field select {
      height: 42px;
      padding: 0 12px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-ink);
      font-size: var(--text-small);
    }
    .ff-field input[readonly],
    .ff-field input:disabled,
    .ff-field select:disabled {
      background: var(--color-surface-alt);
      color: var(--color-ink-muted);
      cursor: not-allowed;
    }
    .ff-hint {
      margin: 0;
      min-height: 42px;
      padding: 8px 12px;
      border: 1px dashed var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface-alt);
      color: var(--color-ink-muted);
      font-size: var(--text-small);
      line-height: 1.45;
    }
    .ff-status-box {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--color-border-soft);
      background: var(--color-surface-alt);
    }
    .ff-status-badges {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ff-status-note {
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
    }
    .ff-op-link {
      color: var(--color-primary);
      font-size: var(--text-small);
      font-weight: 600;
      text-decoration: none;
    }
    .ff-op-link:hover {
      text-decoration: underline;
    }
    .ff-checkbox-row {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--color-border);
      background: var(--color-surface-alt);
      cursor: pointer;
      font-weight: 500;
    }
    .ff-checkbox-row input[type='checkbox'] {
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--color-primary);
    }
    .ff-actions {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 12px;
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid var(--color-border-soft);
    }
    .ff-cancel {
      padding: 8px 16px;
      border-radius: var(--radius);
      border: 1px solid var(--color-border);
      color: var(--color-ink);
      text-decoration: none;
      font-size: var(--text-small);
    }
  `,
})
export class AdminFlightForm {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly flightService = inject(FlightAdminService);
  private readonly flightFareService = inject(FlightFareService);
  private readonly airlineService = inject(AirlineService);
  private readonly aircraftService = inject(AircraftService);
  private readonly airportService = inject(AirportService);
  private readonly snackBar = inject(MatSnackBar);

  private readonly idParam = this.route.snapshot.paramMap.get('id');
  protected readonly editId = this.idParam ? Number(this.idParam) : null;
  protected readonly isEdit = computed(() => this.editId !== null);

  private readonly parentQueryParam = this.route.snapshot.queryParamMap?.get('parent_id');
  protected readonly parentId =
    this.editId === null && this.parentQueryParam ? Number(this.parentQueryParam) || null : null;
  protected readonly isSupplementary = computed(() => !this.isEdit() && this.parentId !== null);

  protected readonly loading = signal(this.editId !== null || this.parentId !== null);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly parentLoadError = signal<string | null>(null);

  protected readonly flightNumber = signal('');
  protected readonly airlineId = signal(1);
  protected readonly aircraftId = signal(1);
  protected readonly departureAirportId = signal(1);
  protected readonly arrivalAirportId = signal(2);
  protected readonly scheduledDeparture = signal('2026-12-05T08:00');
  protected readonly scheduledArrival = signal('2026-12-05T10:10');
  protected readonly operationStatus = signal<FlightOperationStatus>('DRAFT');
  protected readonly salesStatus = signal<FlightSalesStatus>('CLOSED');
  protected readonly parentFlightId = signal<number | null>(null);
  protected readonly parentFlightNumber = signal<string | null>(null);
  protected readonly parentFlight = signal<FlightDetailRecord | null>(null);
  protected readonly hasBookings = signal(false);
  protected readonly isTerminal = signal(false);
  protected readonly isChildFlight = computed(
    () => this.isSupplementary() || this.parentFlightId() !== null,
  );
  protected readonly lockSchedule = computed(
    () => this.isEdit() && (this.isTerminal() || this.salesStatus() === 'OPEN' || this.hasBookings()),
  );

  protected readonly parentDepDate = signal('');
  protected readonly supplementaryDepTime = signal('08:30');
  protected readonly supplementaryArrTime = signal('10:00');
  protected readonly parentDurationMinutes = signal(90);
  protected readonly copyParentFares = signal(true);
  protected readonly routeDuration = signal<RouteDurationEstimate | null>(null);

  protected readonly flightDurationMinutes = computed(() => {
    const dep = this.scheduledDeparture();
    const arr = this.scheduledArrival();
    if (!dep || !arr) return null;
    const d1 = new Date(`${dep}:00`);
    const d2 = new Date(`${arr}:00`);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return null;
    return Math.round((d2.getTime() - d1.getTime()) / 60_000);
  });

  protected readonly scheduleError = computed<string | null>(() => {
    const dep = this.scheduledDeparture();
    const arr = this.scheduledArrival();
    if (!dep || !arr) return null;
    const depDay = dep.slice(0, 10);
    const arrDay = arr.slice(0, 10);
    if (arrDay < depDay) {
      return 'Ngày đến dự kiến không được trước ngày khởi hành.';
    }
    if (arrDay > depDay) {
      return 'Ngày đến dự kiến phải trùng ngày khởi hành (chuyến bay nội địa không bay qua ngày).';
    }
    const mins = this.flightDurationMinutes();
    if (mins === null) return null;
    if (mins <= 0) {
      return 'Giờ đến dự kiến phải sau giờ khởi hành.';
    }
    if (mins > MAX_FLIGHT_DURATION_MINUTES) {
      return `Thời gian bay ${mins} phút vượt quá giới hạn ${MAX_FLIGHT_DURATION_MINUTES} phút (4 giờ) của tuyến nội địa.`;
    }
    return null;
  });

  protected readonly scheduleWarning = computed<string | null>(() => {
    if (this.scheduleError()) return null;
    const mins = this.flightDurationMinutes();
    const est = this.routeDuration();
    if (mins === null || !est?.warn_minutes || !est.expected_minutes) return null;
    if (mins > est.warn_minutes) {
      return `Thời gian bay ${mins} phút vượt thời gian dự kiến của tuyến (khoảng ${est.expected_minutes} phút). Vui lòng kiểm tra xem có nhập nhầm giờ đến không.`;
    }
    return null;
  });

  protected readonly lockRouteAndAirline = computed(
    () =>
      this.isChildFlight() ||
      (this.isEdit() && (this.hasBookings() || this.isTerminal() || this.salesStatus() === 'OPEN')),
  );

  private readonly airlinesRes = toSignal(this.airlineService.list({ page: 1, size: 100 }), {
    initialValue: null,
  });
  private readonly aircraftsRes = toSignal(this.aircraftService.list({ page: 1, size: 100 }), {
    initialValue: null,
  });
  private readonly airportsRes = toSignal(this.airportService.list({ page: 1, size: 100 }), {
    initialValue: null,
  });

  protected readonly airlines = computed(() => this.airlinesRes()?.data.items ?? []);
  protected readonly activeAircrafts = computed(() =>
    (this.aircraftsRes()?.data.items ?? []).filter((a) => a.status === 'ACTIVE'),
  );
  protected readonly airports = computed(() => this.airportsRes()?.data.items ?? []);

  constructor() {
    effect(() => {
      const depId = this.departureAirportId();
      const arrId = this.arrivalAirportId();
      if (!depId || !arrId || depId === arrId) {
        this.routeDuration.set(null);
        return;
      }
      const obs$ = this.flightService.routeDuration?.(depId, arrId);
      if (!obs$) {
        this.routeDuration.set(null);
        return;
      }
      obs$.pipe(catchError(() => of(null))).subscribe((res) => {
        this.routeDuration.set(res?.data ?? null);
      });
    });

    if (this.editId !== null) {
      this.flightService.getById(this.editId).subscribe({
        next: (res) => {
          const f = res.data;
          this.flightNumber.set(f.flight_number);
          this.airlineId.set(f.airline.id);
          this.aircraftId.set(f.aircraft.id);
          this.departureAirportId.set(f.departure_airport.id);
          this.arrivalAirportId.set(f.arrival_airport.id);
          this.scheduledDeparture.set(f.scheduled_departure.slice(0, 16));
          this.scheduledArrival.set(f.scheduled_arrival.slice(0, 16));
          this.operationStatus.set(f.operation_status);
          this.salesStatus.set(f.sales_status);
          this.parentFlightId.set(f.parent_flight_id ?? null);
          this.parentFlightNumber.set(f.parent_flight_number ?? null);
          if (f.parent_flight_id) {
            this.parentDepDate.set(f.scheduled_departure.slice(0, 10));
            this.supplementaryDepTime.set(f.scheduled_departure.slice(11, 16));
            this.supplementaryArrTime.set(f.scheduled_arrival.slice(11, 16));
            this.parentDurationMinutes.set(Math.max(30, f.duration_minutes || 90));
          }
          this.hasBookings.set((f.passengers?.length ?? 0) > 0);
          this.isTerminal.set(
            f.operation_status === 'DEPARTED' ||
              f.operation_status === 'ARRIVED' ||
              f.operation_status === 'CANCELLED',
          );
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message || 'Không tải được thông tin chuyến bay');
          this.loading.set(false);
        },
      });
      return;
    }

    if (this.parentId !== null) {
      this.flightService.getById(this.parentId).subscribe({
        next: (res) => {
          const p = res.data;
          this.parentFlight.set(p);
          if (p.parent_flight_id) {
            this.parentLoadError.set(
              'Chuyến bay này đã là chuyến bổ sung — chỉ được mở chuyến bổ sung từ chuyến bay gốc.',
            );
          } else if (
            p.operation_status === 'CANCELLED' ||
            p.operation_status === 'DRAFT' ||
            p.operation_status === 'DEPARTED' ||
            p.operation_status === 'ARRIVED'
          ) {
            this.parentLoadError.set(
              'Chỉ được mở chuyến bổ sung từ chuyến bay gốc đã lên lịch, chưa cất cánh và chưa bị hủy.',
            );
          } else if (p.sales_status !== 'OPEN') {
            this.parentLoadError.set(
              'Chuyến bay gốc chưa mở bán — chỉ được mở chuyến bổ sung từ chuyến đang mở bán.',
            );
          } else {
            const totalSeats = p.total_seats || p.seat_capacity || p.aircraft?.seat_capacity || 0;
            if (!meetsSupplementaryThreshold(totalSeats, p.available_seats)) {
              this.parentLoadError.set(
                `Chuyến bay gốc mới lấp đầy ${flightOccupancyPercent(totalSeats, p.available_seats)}% — cần đạt tối thiểu ${SUPPLEMENTARY_MIN_OCCUPANCY_PERCENT}% số ghế mới được mở chuyến bổ sung.`,
              );
            }
          }

          this.parentFlightId.set(p.id);
          this.airlineId.set(p.airline.id);
          this.departureAirportId.set(p.departure_airport.id);
          this.arrivalAirportId.set(p.arrival_airport.id);
          this.aircraftId.set(p.aircraft.id);

          const datePart = p.scheduled_departure.slice(0, 10);
          const durationMins = Math.max(30, p.duration_minutes || 90);
          this.parentDepDate.set(datePart);
          this.parentDurationMinutes.set(durationMins);

          const suggestedTime = this.suggestSupplementaryTime(p.scheduled_departure);
          this.supplementaryDepTime.set(suggestedTime);
          this.applySupplementarySchedule(datePart, suggestedTime, durationMins);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.parentLoadError.set(err.message || 'Không tải được thông tin chuyến bay gốc');
          this.loading.set(false);
        },
      });
    }
  }

  protected onSupplementaryTimeChange(time: string): void {
    this.supplementaryDepTime.set(time);
    if (!time || !this.parentDepDate()) return;
    this.applySupplementarySchedule(this.parentDepDate(), time, this.parentDurationMinutes());
  }

  protected onSupplementaryArrTimeChange(time: string): void {
    this.supplementaryArrTime.set(time);
    if (!time || !this.parentDepDate()) return;
    this.scheduledArrival.set(`${this.parentDepDate()}T${time}`);
  }

  protected opStatusMeta(status: FlightOperationStatus | string): { label: string; tone: BadgeTone } {
    return OP_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  }

  protected formatDisplayDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso.slice(0, 10)
      : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  protected submit(): void {
    this.error.set(null);
    if (this.parentLoadError()) {
      return;
    }
    if (this.isEdit() && this.isTerminal()) {
      this.error.set('Chuyến bay đã kết thúc — không thể chỉnh sửa.');
      return;
    }
    if (this.isEdit() && !this.flightNumber().trim()) {
      this.error.set('Số hiệu chuyến bay không được để trống');
      return;
    }
    if (this.departureAirportId() === this.arrivalAirportId()) {
      this.error.set('Sân bay đi và sân bay đến không được trùng nhau');
      return;
    }
    const schedErr = this.scheduleError();
    if (schedErr) {
      this.error.set(schedErr);
      return;
    }

    const payload = {
      flight_number: this.isEdit() ? this.flightNumber().trim().toUpperCase() : null,
      airline_id: this.airlineId(),
      aircraft_id: this.aircraftId(),
      departure_airport_id: this.departureAirportId(),
      arrival_airport_id: this.arrivalAirportId(),
      scheduled_departure: `${this.scheduledDeparture()}:00`,
      scheduled_arrival: `${this.scheduledArrival()}:00`,
      operation_status: this.isEdit() ? this.operationStatus() : ('DRAFT' as FlightOperationStatus),
      sales_status: this.isEdit() ? this.salesStatus() : ('CLOSED' as FlightSalesStatus),
      parent_flight_id: this.isChildFlight() ? this.parentFlightId() : null,
    };

    this.saving.set(true);
    if (this.editId !== null) {
      this.flightService.update(this.editId, payload).subscribe({
        next: (res) => {
          this.saving.set(false);
          this.snackBar.open(res.message || 'Đã cập nhật chuyến bay', 'Đóng', { duration: 3000 });
          this.router.navigate(['/admin/flights', this.editId]);
        },
        error: (err: Error) => {
          this.saving.set(false);
          this.error.set(err.message || 'Không thể lưu chuyến bay');
        },
      });
      return;
    }

    this.flightService.create(payload).subscribe({
      next: (res) => {
        const created = res.data;
        const parentFares = this.parentFlight()?.fares ?? [];
        if (this.isSupplementary() && this.copyParentFares() && parentFares.length > 0) {
          const fareReqs = parentFares.map((f) =>
            this.flightFareService
              .create({
                flight_id: created.id,
                fare_class_id: f.fare_class_id,
                base_fare: f.base_fare,
                tax_fee: f.tax_fee,
                currency: f.currency || 'VND',
                effective_from: f.effective_from,
                effective_to: f.effective_to,
              })
              .pipe(catchError(() => of(null))),
          );
          forkJoin(fareReqs).subscribe((results) => {
            this.saving.set(false);
            const okCount = results.filter(Boolean).length;
            this.showCreatedToast(
              created.flight_number,
              `Đã tạo chuyến bổ sung ${created.flight_number} (đã sao chép ${okCount}/${parentFares.length} dòng giá)`,
            );
            this.router.navigate(['/admin/flights', created.id]);
          });
          return;
        }

        this.saving.set(false);
        this.showCreatedToast(
          created.flight_number,
          this.isSupplementary()
            ? `Đã tạo chuyến bổ sung ${created.flight_number}`
            : `Đã tạo chuyến bay ${created.flight_number}`,
        );
        this.router.navigate(['/admin/flights', created.id]);
      },
      error: (err: Error) => {
        this.saving.set(false);
        this.error.set(err.message || 'Không thể lưu chuyến bay');
      },
    });
  }

  private showCreatedToast(flightNumber: string, message: string): void {
    const ref = this.snackBar.open(message, 'Sao chép mã', { duration: 8000 });
    ref.onAction().subscribe(() => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(flightNumber);
      }
    });
  }

  private suggestSupplementaryTime(parentIso: string): string {
    const hh = Number(parentIso.slice(11, 13));
    const mm = Number(parentIso.slice(14, 16));
    if (Number.isNaN(hh) || Number.isNaN(mm)) return '09:00';
    const total = Math.min(23 * 60 + 55, hh * 60 + mm + 30);
    const nextH = String(Math.floor(total / 60)).padStart(2, '0');
    const nextM = String(total % 60).padStart(2, '0');
    return `${nextH}:${nextM}`;
  }

  private applySupplementarySchedule(datePart: string, timePart: string, durationMinutes: number): void {
    const depStr = `${datePart}T${timePart}`;
    this.scheduledDeparture.set(depStr);
    const depDate = new Date(`${depStr}:00`);
    if (Number.isNaN(depDate.getTime())) return;
    const arrDate = new Date(depDate.getTime() + durationMinutes * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const clampedSameDay =
      `${arrDate.getFullYear()}-${pad(arrDate.getMonth() + 1)}-${pad(arrDate.getDate())}` === datePart;
    const arrTime = clampedSameDay
      ? `${pad(arrDate.getHours())}:${pad(arrDate.getMinutes())}`
      : '23:55';
    this.supplementaryArrTime.set(arrTime);
    this.scheduledArrival.set(`${datePart}T${arrTime}`);
  }
}
