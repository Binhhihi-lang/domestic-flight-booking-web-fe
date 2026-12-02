import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  FlightDetailRecord,
  FlightOperationStatus,
  MAX_FLIGHT_DURATION_MINUTES,
} from '@core/models/flight.model';
import { FlightAdminService } from '@core/services/flight-admin.service';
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
  COMPLETED: { label: 'Hoàn thành', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
};

/**
 * Cập nhật vận hành chuyến bay cho Staff/Admin (`/admin/flights/:id/operation`).
 * Điều chỉnh giờ cất/hạ cánh và trạng thái khai thác với nhãn tiếng Việt rõ ràng;
 * tách riêng vùng nguy hiểm "Hủy chuyến bay" kèm hộp thoại xác nhận.
 */
@Component({
  selector: 'app-admin-flight-edit',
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
    <section class="wrap fe-page">
      <header class="fe-head">
        <div>
          <h1>Cập nhật vận hành chuyến {{ flight()?.flight_number ?? '' }}</h1>
          <p class="fe-sub">Điều chỉnh giờ cất/hạ cánh và trạng thái khai thác (dành cho Staff/Admin)</p>
        </div>
        <a [routerLink]="['/admin/flights', flightId]" class="fe-back">
          <mat-icon aria-hidden="true">arrow_back</mat-icon>
          Về chi tiết chuyến bay
        </a>
      </header>

      <div class="fe-card">
        @if (error()) {
          <app-alert tone="error" title="Không thể cập nhật" [message]="error()!" />
        }

        @if (loading()) {
          <div class="fe-skel">
            <app-skeleton-block height="44px" />
            <app-skeleton-block height="44px" />
          </div>
        } @else if (flight(); as f) {
          <div class="fe-info">
            <span><strong>Chặng:</strong> {{ f.departure_airport.airport_code }} → {{ f.arrival_airport.airport_code }}</span>
            <span><strong>Hãng:</strong> {{ f.airline.airline_name }}</span>
            <span><strong>Tàu bay:</strong> {{ f.aircraft.aircraft_code }} ({{ f.aircraft.model }})</span>
            <span class="fe-info__status">
              <strong>Hiện tại:</strong>
              <app-status-badge
                [tone]="opStatusMeta(f.operation_status).tone"
                [label]="opStatusMeta(f.operation_status).label"
              />
            </span>
          </div>

          @if (!isStatusUpdateAllowed(f)) {
            <app-alert
              tone="info"
              title="Chuyến bay chưa mở bán"
              message="Chỉ chuyến bay đang mở bán mới được cập nhật trạng thái vận hành (Đúng giờ, Chậm chuyến, Đang lên tàu, Đã cất cánh). Bạn vẫn có thể Hủy chuyến bay ở mục bên dưới."
            />
          }

          <form class="fe-form" (ngSubmit)="save()">
            <div class="fe-grid">
              <div class="fe-field">
                <label for="fe-op">Trạng thái vận hành *</label>
                <select
                  id="fe-op"
                  name="operation_status"
                  [disabled]="isTerminalStatus(f.operation_status) || !isStatusUpdateAllowed(f)"
                  [ngModel]="operationStatus()"
                  (ngModelChange)="operationStatus.set($event)"
                >
                  @for (opt of allowedNextStatusOptions(); track opt.value) {
                    <option [value]="opt.value">{{ opt.label }}</option>
                  }
                </select>
                <small class="fe-hint">
                  Theo quy trình: Nháp → Đúng giờ → Đang lên tàu (≤3h trước giờ bay) → Đã cất cánh (≥30p trước giờ bay) → Đã hạ cánh (sau giờ khởi hành).
                </small>
              </div>

              <div class="fe-field">
                <label for="fe-dep">Giờ khởi hành dự kiến *</label>
                <input
                  id="fe-dep"
                  name="scheduled_departure"
                  type="datetime-local"
                  required
                  [disabled]="isScheduleLocked(f)"
                  [ngModel]="scheduledDeparture()"
                  (ngModelChange)="scheduledDeparture.set($event)"
                />
              </div>

              <div class="fe-field">
                <label for="fe-arr">Giờ đến dự kiến *</label>
                <input
                  id="fe-arr"
                  name="scheduled_arrival"
                  type="datetime-local"
                  required
                  [disabled]="isScheduleLocked(f)"
                  [ngModel]="scheduledArrival()"
                  (ngModelChange)="scheduledArrival.set($event)"
                />
              </div>

              @if (isScheduleLocked(f)) {
                <div class="fe-field fe-field--full">
                  <small class="fe-hint">
                    Chuyến bay đã mở bán hoặc đã có khách đặt — giờ khởi hành và giờ đến dự kiến được khóa, chỉ cập nhật trạng thái vận hành và lý do.
                  </small>
                </div>
              }

              <div class="fe-field fe-field--full">
                <label for="fe-reason">
                  Lý do thay đổi trạng thái {{ operationStatus() === 'DELAYED' ? '*' : '(tùy chọn)' }}
                </label>
                <textarea
                  id="fe-reason"
                  name="status_reason"
                  rows="3"
                  [ngModel]="statusReason()"
                  (ngModelChange)="statusReason.set($event)"
                  placeholder="VD: Chậm 30 phút do thời tiết tại sân bay Tân Sơn Nhất..."
                ></textarea>
              </div>
            </div>

            <div class="fe-actions">
              <a [routerLink]="['/admin/flights', flightId]" class="fe-cancel">Hủy</a>
              <app-app-button variant="primary" type="submit" [disabled]="saving()">
                {{ saving() ? 'Đang lưu...' : 'Lưu cập nhật vận hành' }}
              </app-app-button>
            </div>
          </form>

          @if (canCancelFlight(f.operation_status)) {
            <section class="fe-danger" aria-label="Vùng hủy chuyến bay">
              <div class="fe-danger__body">
                <div class="fe-danger__title">
                  <mat-icon aria-hidden="true">warning</mat-icon>
                  <h2>Hủy chuyến bay</h2>
                </div>
                <p>
                  Hủy chuyến <strong>{{ f.flight_number }}</strong> sẽ tự động đóng bán vé, chuyển trạng
                  thái vận hành sang <strong>Đã hủy</strong> và gửi thông báo kèm lý do tới tất cả hành khách đã đặt vé.
                </p>
              </div>
              <app-app-button
                variant="danger"
                size="sm"
                [disabled]="saving()"
                (clicked)="openCancelFlightModal()"
              >
                <mat-icon aria-hidden="true">cancel</mat-icon>
                Hủy chuyến bay
              </app-app-button>
            </section>
          }
        }
      </div>

      @if (showCancelModal() && flight(); as f) {
        <div
          class="vf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận hủy chuyến bay"
          (click)="closeCancelFlightModal()"
        >
          <div class="vf-modal-panel fe-modal" (click)="$event.stopPropagation()">
            <header class="fe-modal__head">
              <h2>Xác nhận hủy chuyến bay {{ f.flight_number }}</h2>
              <button
                type="button"
                class="fe-close"
                aria-label="Đóng hộp thoại hủy chuyến bay"
                (click)="closeCancelFlightModal()"
              >
                <mat-icon>close</mat-icon>
              </button>
            </header>

            <app-alert
              tone="warning"
              title="Đóng bán &amp; thông báo hành khách"
              [message]="'Chặng ' + f.departure_airport.airport_code + ' → ' + f.arrival_airport.airport_code + '. Lý do hủy sẽ hiển thị trực tiếp cho hành khách trong chi tiết đặt chỗ và thông báo.'"
            />

            @if (cancelModalError()) {
              <app-alert tone="error" title="Thiếu thông tin" [message]="cancelModalError()!" />
            }

            <div class="fe-field">
              <label for="fe-cancel-reason">Lý do hủy chuyến bay *</label>
              <textarea
                id="fe-cancel-reason"
                rows="3"
                [ngModel]="cancelReasonInput()"
                (ngModelChange)="cancelReasonInput.set($event); cancelModalError.set(null)"
                placeholder="VD: Thời tiết xấu tại sân bay đến, điều chỉnh lịch khai thác tàu bay..."
              ></textarea>
            </div>

            <footer class="fe-modal__foot">
              <app-app-button variant="ghost" size="sm" (clicked)="closeCancelFlightModal()">
                Quay lại
              </app-app-button>
              <app-app-button
                variant="danger"
                size="sm"
                [disabled]="saving()"
                (clicked)="submitCancelFlight()"
              >
                {{ saving() ? 'Đang xử lý...' : 'Xác nhận hủy chuyến' }}
              </app-app-button>
            </footer>
          </div>
        </div>
      }
    </section>
  `,
  styles: `
    .fe-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
      max-width: 820px;
    }
    .fe-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .fe-head h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h1);
      color: var(--color-ink);
    }
    .fe-sub {
      margin: 4px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .fe-back {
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
    .fe-back:hover {
      background: var(--color-surface-alt);
      border-color: var(--color-primary-bright);
      color: var(--color-primary);
    }
    .fe-back mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .fe-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .fe-skel {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .fe-info {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 16px;
      padding: 12px 14px;
      border-radius: var(--radius);
      background: var(--color-primary-soft);
      color: var(--color-ink);
      font-size: var(--text-small);
    }
    .fe-info__status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .fe-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 768px) {
      .fe-grid {
        grid-template-columns: 1fr;
      }
    }
    .fe-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .fe-field--full {
      grid-column: 1 / -1;
    }
    .fe-field label {
      font-size: var(--text-small);
      font-weight: 600;
      color: var(--color-ink);
    }
    .fe-field input,
    .fe-field select,
    .fe-field textarea {
      padding: 8px 12px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-ink);
      font-size: var(--text-small);
      font-family: inherit;
    }
    .fe-field input,
    .fe-field select {
      height: 40px;
    }
    .fe-hint {
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
      line-height: 1.4;
    }
    .fe-actions {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 12px;
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid var(--color-border-soft);
    }
    .fe-cancel {
      padding: 8px 16px;
      border-radius: var(--radius);
      border: 1px solid var(--color-border);
      color: var(--color-ink);
      text-decoration: none;
      font-size: var(--text-small);
    }
    .fe-danger {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-md);
      margin-top: var(--sp-sm);
      padding: var(--sp-lg);
      border: 1px solid var(--color-danger);
      border-radius: var(--radius);
      background: var(--color-danger-soft);
    }
    .fe-danger__body {
      flex: 1 1 320px;
      color: var(--color-on-danger-soft);
    }
    .fe-danger__title {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 4px;
    }
    .fe-danger__title h2 {
      margin: 0;
      font-size: var(--text-body);
      font-weight: 700;
      color: var(--color-on-danger-soft);
    }
    .fe-danger__title mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .fe-danger__body p {
      margin: 0;
      font-size: var(--text-small);
      line-height: var(--leading-normal);
    }
    .fe-modal {
      max-width: 520px;
      padding: var(--sp-lg);
      display: flex;
      flex-direction: column;
      gap: var(--sp-md);
    }
    .fe-modal__head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--sp-sm);
    }
    .fe-modal__head h2 {
      margin: 0;
      font-size: var(--text-h3);
      color: var(--color-ink);
    }
    .fe-close {
      border: 1px solid var(--color-border);
      background: var(--color-surface-alt);
      color: var(--color-ink);
      border-radius: 999px;
      width: 34px;
      height: 34px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .fe-modal__foot {
      display: flex;
      justify-content: flex-end;
      gap: var(--sp-sm);
    }
  `,
})
export class AdminFlightEdit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly flightService = inject(FlightAdminService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly flightId = Number(this.route.snapshot.paramMap.get('id'));
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly flight = signal<FlightDetailRecord | null>(null);

  protected readonly operationStatus = signal<FlightOperationStatus>('SCHEDULED');
  protected readonly scheduledDeparture = signal('');
  protected readonly scheduledArrival = signal('');
  protected readonly statusReason = signal('');
  protected readonly showCancelModal = signal(false);
  protected readonly cancelReasonInput = signal('');
  protected readonly cancelModalError = signal<string | null>(null);

  protected readonly allowedNextStatusOptions = computed(() => {
    const f = this.flight();
    const cur = f?.operation_status ?? 'SCHEDULED';
    if (f && !this.isStatusUpdateAllowed(f)) {
      return [{ value: cur, label: this.opStatusMeta(cur).label }];
    }
    const nextMap: Record<string, FlightOperationStatus[]> = {
      DRAFT: ['DRAFT', 'SCHEDULED'],
      SCHEDULED: ['SCHEDULED', 'BOARDING', 'DELAYED'],
      DELAYED: ['DELAYED', 'SCHEDULED', 'BOARDING'],
      BOARDING: ['BOARDING', 'DELAYED', 'DEPARTED'],
      DEPARTED: ['DEPARTED', 'ARRIVED'],
      ARRIVED: ['ARRIVED'],
      CANCELLED: ['CANCELLED'],
    };
    const list = nextMap[cur] ?? [cur as FlightOperationStatus];
    return list.map((v) => ({ value: v, label: this.opStatusMeta(v).label }));
  });

  protected isStatusUpdateAllowed(f: FlightDetailRecord): boolean {
    if (this.isTerminalStatus(f.operation_status)) return false;
    return f.sales_status === 'OPEN' || f.operation_status === 'DEPARTED';
  }

  protected isScheduleLocked(f: FlightDetailRecord): boolean {
    return (
      this.isTerminalStatus(f.operation_status) ||
      f.sales_status === 'OPEN' ||
      (f.passengers?.length ?? 0) > 0
    );
  }

  protected isTerminalStatus(status: FlightOperationStatus): boolean {
    return status === 'ARRIVED' || status === 'CANCELLED';
  }

  protected canCancelFlight(status: FlightOperationStatus): boolean {
    return status !== 'CANCELLED' && status !== 'DEPARTED' && status !== 'ARRIVED';
  }

  constructor() {
    this.flightService.getById(this.flightId).subscribe({
      next: (res) => {
        const f = res.data;
        this.flight.set(f);
        this.operationStatus.set(f.operation_status === 'CANCELLED' ? 'SCHEDULED' : f.operation_status);
        this.scheduledDeparture.set(f.scheduled_departure.slice(0, 16));
        this.scheduledArrival.set(f.scheduled_arrival.slice(0, 16));
        this.statusReason.set(f.status_reason ?? '');
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message || 'Không tải được chuyến bay');
        this.loading.set(false);
      },
    });
  }

  protected opStatusMeta(status: FlightOperationStatus | string): { label: string; tone: BadgeTone } {
    return OP_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  }

  protected save(): void {
    const f = this.flight();
    if (!f) return;
    this.error.set(null);
    if (this.scheduledArrival() <= this.scheduledDeparture()) {
      this.error.set('Giờ đến phải sau giờ khởi hành');
      return;
    }
    const depDay = this.scheduledDeparture().slice(0, 10);
    const arrDay = this.scheduledArrival().slice(0, 10);
    if (arrDay < depDay) {
      this.error.set('Ngày đến dự kiến không được trước ngày khởi hành');
      return;
    }
    if (arrDay > depDay) {
      this.error.set('Ngày đến dự kiến phải trùng ngày khởi hành (chuyến nội địa không bay qua ngày)');
      return;
    }
    const diffMins = Math.round(
      (new Date(`${this.scheduledArrival()}:00`).getTime() -
        new Date(`${this.scheduledDeparture()}:00`).getTime()) /
        60_000,
    );
    if (diffMins > MAX_FLIGHT_DURATION_MINUTES) {
      this.error.set(
        `Thời gian bay ${diffMins} phút vượt quá giới hạn ${MAX_FLIGHT_DURATION_MINUTES} phút của tuyến nội địa`,
      );
      return;
    }
    const reason = this.statusReason().trim();
    if (this.operationStatus() === 'DELAYED' && !reason) {
      this.error.set('Vui lòng nhập lý do khi cập nhật trạng thái chậm chuyến.');
      return;
    }
    this.submitUpdate(f, this.operationStatus(), f.sales_status, reason || null);
  }

  protected openCancelFlightModal(): void {
    this.cancelReasonInput.set(this.statusReason().trim());
    this.cancelModalError.set(null);
    this.showCancelModal.set(true);
  }

  protected closeCancelFlightModal(): void {
    this.showCancelModal.set(false);
    this.cancelModalError.set(null);
  }

  protected submitCancelFlight(): void {
    const f = this.flight();
    if (!f) return;
    const reason = this.cancelReasonInput().trim();
    if (!reason) {
      this.cancelModalError.set('Vui lòng nhập lý do hủy chuyến bay.');
      return;
    }
    this.submitUpdate(f, 'CANCELLED', 'CLOSED', reason);
  }

  private submitUpdate(
    f: FlightDetailRecord,
    nextStatus: FlightOperationStatus,
    nextSales: 'OPEN' | 'CLOSED',
    reason: string | null,
  ): void {
    this.saving.set(true);
    this.flightService
      .update(f.id, {
        flight_number: f.flight_number,
        airline_id: f.airline.id,
        aircraft_id: f.aircraft.id,
        departure_airport_id: f.departure_airport.id,
        arrival_airport_id: f.arrival_airport.id,
        scheduled_departure: `${this.scheduledDeparture()}:00`,
        scheduled_arrival: `${this.scheduledArrival()}:00`,
        operation_status: nextStatus,
        sales_status: nextSales,
        parent_flight_id: f.parent_flight_id,
        status_reason: reason,
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.showCancelModal.set(false);
          this.snackBar.open(
            nextStatus === 'CANCELLED'
              ? `Đã hủy chuyến bay ${f.flight_number}`
              : 'Đã cập nhật trạng thái vận hành chuyến bay',
            'Đóng',
            { duration: 3000 },
          );
          this.router.navigate(['/admin/flights', f.id]);
        },
        error: (err: Error) => {
          this.saving.set(false);
          this.error.set(err.message || 'Không thể cập nhật vận hành');
        },
      });
  }
}
