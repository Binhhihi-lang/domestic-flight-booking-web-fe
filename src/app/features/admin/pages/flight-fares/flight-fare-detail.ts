import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { catchError, forkJoin, of } from 'rxjs';
import { FareRule } from '@core/models/fare-baggage.model';
import { FlightDetailRecord, FlightFare } from '@core/models/flight.model';
import { SeatClass } from '@core/models/fleet-news.model';
import { FareRuleService } from '@core/services/catalog.service';
import { FlightAdminService, FlightFareService } from '@core/services/flight-admin.service';
import { ConfirmDialog, ConfirmDialogData } from '@shared/components/confirm-dialog/confirm-dialog';
import { AppAlert } from '@shared/ui/app-alert/app-alert';
import { AppButton } from '@shared/ui/app-button/app-button';
import { AppCard } from '@shared/ui/app-card/app-card';
import { SkeletonBlock } from '@shared/ui/skeleton-block/skeleton-block';
import { BadgeTone, StatusBadge } from '@shared/ui/status-badge/status-badge';

const moneyFmt = new Intl.NumberFormat('vi-VN');

const SEAT_CLASS_LABELS: Record<SeatClass, string> = {
  ECONOMY: 'Phổ thông',
  PREMIUM_ECONOMY: 'Phổ thông đặc biệt',
  BUSINESS: 'Thương gia',
};

/**
 * Chi tiết một dòng Bảng giá chuyến bay (`/admin/flight-fares/:id`, Use Case `FFR-02`).
 * Đồng bộ chuẩn UI trang chi tiết khu vực quản trị: breadcrumb, header hành động,
 * 3 thẻ mức giá suy diễn (Người lớn 100%, Trẻ em 75%, Em bé 10%), thông tin chuyến bay,
 * thời hạn hiệu lực và chính sách hoàn vé hiện hành của hạng vé.
 */
@Component({
  selector: 'app-admin-flight-fare-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatIconModule,
    AppAlert,
    AppButton,
    AppCard,
    SkeletonBlock,
    StatusBadge,
  ],
  template: `
    <section class="wrap ffd-page">
      <nav class="ffd-crumbs" aria-label="Đường dẫn">
        <a routerLink="/admin/flight-fares">Bảng giá chuyến bay</a>
        <mat-icon aria-hidden="true">chevron_right</mat-icon>
        <span>Chi tiết dòng giá</span>
      </nav>

      @if (error()) {
        <app-alert tone="error" title="Không tải được chi tiết giá vé" [message]="error()!" />
      }

      @if (loading()) {
        <div class="ffd-card ffd-skel">
          <app-skeleton-block height="64px" />
          <app-skeleton-block height="120px" />
          <app-skeleton-block height="220px" />
        </div>
      } @else if (fare(); as item) {
        <header class="ffd-head">
          <div class="ffd-head__info">
            <div class="ffd-title-row">
              <h1>{{ item.fare_class_code }} — {{ item.fare_class_name }}</h1>
              <app-status-badge tone="info" [label]="seatClassLabel(item.seat_class)" />
              <app-status-badge
                [tone]="validityMeta(item).tone"
                [label]="validityMeta(item).label"
              />
            </div>
            <p class="ffd-sub">
              Chuyến bay
              <a [routerLink]="['/admin/flights', item.flight_id]" class="ffd-link">
                <strong>{{ item.flight_number }}</strong>
              </a>
              @if (flight(); as fl) {
                · {{ fl.airline.airline_name }} ·
                {{ fl.departure_airport.airport_code }} → {{ fl.arrival_airport.airport_code }} ·
                Khởi hành {{ formatDateTime(fl.scheduled_departure) }}
              }
            </p>
          </div>

          <div class="ffd-head__actions">
            <a
              routerLink="/admin/flight-fares"
              [queryParams]="{ flight_id: item.flight_id }"
              class="ffd-btn"
            >
              <mat-icon aria-hidden="true">arrow_back</mat-icon>
              Quay lại bảng giá
            </a>
            <a [routerLink]="['/admin/flights', item.flight_id]" class="ffd-btn">
              <mat-icon aria-hidden="true">flight</mat-icon>
              Xem chuyến bay
            </a>
            <a
              routerLink="/admin/flight-fares"
              [queryParams]="{ flight_id: item.flight_id, edit_id: item.id }"
              class="ffd-btn ffd-btn--primary"
            >
              <mat-icon aria-hidden="true">edit</mat-icon>
              Sửa dòng giá
            </a>
            <app-app-button variant="danger" size="sm" (clicked)="confirmDelete(item)">
              <mat-icon aria-hidden="true">delete_outline</mat-icon>
              Xóa
            </app-app-button>
          </div>
        </header>

        <!-- 3 thẻ giá trọn gói theo đối tượng hành khách -->
        <div class="ffd-prices" aria-label="Bảng phân rã mức giá">
          <div class="ffd-price-card ffd-price-card--main">
            <span class="ffd-price-card__label">Giá Người lớn (100%)</span>
            <strong class="ffd-price-card__val tabular">{{ formatMoney(item.adult_price) }}</strong>
            <span class="ffd-price-card__note tabular">
              Giá cơ bản {{ formatMoney(item.base_fare) }} + Thuế &amp; phí {{ formatMoney(item.tax_fee) }}
            </span>
          </div>
          <div class="ffd-price-card">
            <span class="ffd-price-card__label">Giá Trẻ em (75%)</span>
            <strong class="ffd-price-card__val tabular">{{ formatMoney(item.child_price) }}</strong>
            <span class="ffd-price-card__note">Áp dụng cho hành khách từ 2 đến 11 tuổi</span>
          </div>
          <div class="ffd-price-card">
            <span class="ffd-price-card__label">Giá Em bé (10%)</span>
            <strong class="ffd-price-card__val tabular">{{ formatMoney(item.infant_price) }}</strong>
            <span class="ffd-price-card__note">Em bé dưới 2 tuổi ngồi cùng người lớn</span>
          </div>
        </div>

        <div class="ffd-grid">
          <app-app-card title="Thông tin cấu hình giá &amp; hiệu lực">
            <dl class="ffd-dl">
              <div class="ffd-dl__row">
                <dt>Chuyến bay</dt>
                <dd>
                  <a [routerLink]="['/admin/flights', item.flight_id]" class="ffd-link">
                    <strong>{{ item.flight_number }}</strong>
                  </a>
                </dd>
              </div>
              @if (flight(); as fl) {
                <div class="ffd-dl__row">
                  <dt>Hành trình</dt>
                  <dd>
                    {{ fl.departure_airport.airport_code }} ({{ fl.departure_airport.airport_name }})
                    → {{ fl.arrival_airport.airport_code }} ({{ fl.arrival_airport.airport_name }})
                  </dd>
                </div>
                <div class="ffd-dl__row">
                  <dt>Thời gian bay dự kiến</dt>
                  <dd class="tabular">
                    {{ formatDateTime(fl.scheduled_departure) }} → {{ formatDateTime(fl.scheduled_arrival) }}
                  </dd>
                </div>
              }
              <div class="ffd-dl__row">
                <dt>Hạng vé</dt>
                <dd><strong>{{ item.fare_class_code }}</strong> — {{ item.fare_class_name }}</dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Khoang dịch vụ</dt>
                <dd>{{ seatClassLabel(item.seat_class) }}</dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Giá vé cơ bản (Người lớn)</dt>
                <dd class="tabular">{{ formatMoney(item.base_fare) }}</dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Thuế &amp; phí gộp</dt>
                <dd class="tabular">{{ formatMoney(item.tax_fee) }}</dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Đơn vị tiền tệ</dt>
                <dd>{{ item.currency || 'VND' }}</dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Hiệu lực từ</dt>
                <dd class="tabular">{{ formatDateTime(item.effective_from) }}</dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Hiệu lực đến</dt>
                <dd class="tabular">
                  {{ item.effective_to ? formatDateTime(item.effective_to) : 'Không giới hạn' }}
                </dd>
              </div>
              <div class="ffd-dl__row">
                <dt>Ngày tạo bản ghi</dt>
                <dd class="tabular">{{ formatDateTime(item.created_at) }}</dd>
              </div>
            </dl>
          </app-app-card>

          <app-app-card title="Quy định hoàn vé áp dụng cho hạng vé">
            @if (activeFareRule(); as rule) {
              <dl class="ffd-dl">
                <div class="ffd-dl__row">
                  <dt>Phiên bản quy định</dt>
                  <dd><strong>v{{ rule.version }}</strong></dd>
                </div>
                <div class="ffd-dl__row">
                  <dt>Chính sách hoàn vé</dt>
                  <dd>
                    <app-status-badge
                      [tone]="rule.is_refundable ? 'success' : 'neutral'"
                      [label]="rule.is_refundable ? 'Được phép hoàn vé' : 'Không hoàn vé'"
                    />
                  </dd>
                </div>
                <div class="ffd-dl__row">
                  <dt>Tỷ lệ hoàn</dt>
                  <dd class="tabular">{{ rule.is_refundable ? rule.refund_percent + '%' : '0%' }}</dd>
                </div>
                <div class="ffd-dl__row">
                  <dt>Hủy trước tối thiểu</dt>
                  <dd class="tabular">
                    {{ rule.is_refundable ? rule.refund_min_hours_before_departure + ' giờ' : '—' }}
                  </dd>
                </div>
                @if (rule.description) {
                  <div class="ffd-dl__row">
                    <dt>Mô tả chi tiết</dt>
                    <dd>{{ rule.description }}</dd>
                  </div>
                }
              </dl>
            } @else {
              <p class="ffd-empty">
                Chưa có quy định hoàn vé đang hoạt động cho hạng vé {{ item.fare_class_code }}.
              </p>
            }
          </app-app-card>
        </div>
      }
    </section>
  `,
  styles: `
    .ffd-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .ffd-crumbs {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .ffd-crumbs a {
      color: var(--color-primary);
      text-decoration: none;
      font-weight: 500;
    }
    .ffd-crumbs a:hover {
      text-decoration: underline;
    }
    .ffd-crumbs mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .ffd-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .ffd-title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .ffd-head h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h1);
      color: var(--color-ink);
    }
    .ffd-sub {
      margin: 6px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .ffd-head__actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .ffd-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: var(--radius);
      border: 1px solid var(--color-border);
      background: var(--color-surface);
      color: var(--color-ink);
      font-family: var(--font-body);
      font-size: var(--text-small);
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
      transition:
        border-color var(--dur-fast) var(--ease),
        color var(--dur-fast) var(--ease);
    }
    .ffd-btn:hover {
      border-color: var(--color-primary);
      color: var(--color-primary);
    }
    .ffd-btn--primary {
      background: var(--color-primary);
      border-color: var(--color-primary);
      color: var(--color-on-primary);
    }
    .ffd-btn--primary:hover {
      background: var(--color-primary-hover);
      border-color: var(--color-primary-hover);
      color: var(--color-on-primary);
    }
    .ffd-btn mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .ffd-link {
      color: var(--color-primary);
      text-decoration: none;
      font-weight: 500;
    }
    .ffd-link:hover {
      text-decoration: underline;
    }
    .ffd-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      padding: 20px;
    }
    .ffd-skel {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .ffd-prices {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 14px;
    }
    .ffd-price-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ffd-price-card--main {
      background: var(--color-primary-soft);
      border-color: var(--color-primary-bright);
    }
    .ffd-price-card__label {
      font-size: var(--text-caption);
      font-weight: 600;
      color: var(--color-ink-muted);
    }
    .ffd-price-card__val {
      font-family: var(--font-heading);
      font-size: var(--text-h2);
      color: var(--color-primary);
    }
    .ffd-price-card__note {
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
    }
    .tabular {
      font-variant-numeric: tabular-nums;
    }
    .ffd-grid {
      display: grid;
      grid-template-columns: 1.3fr 1fr;
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 960px) {
      .ffd-grid {
        grid-template-columns: 1fr;
      }
    }
    .ffd-dl {
      margin: 0;
      display: flex;
      flex-direction: column;
    }
    .ffd-dl__row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 16px;
      padding: 10px 0;
      border-bottom: 1px solid var(--color-border-soft);
      font-size: var(--text-small);
    }
    .ffd-dl__row:last-child {
      border-bottom: 0;
    }
    .ffd-dl__row dt {
      color: var(--color-ink-muted);
      flex-shrink: 0;
    }
    .ffd-dl__row dd {
      margin: 0;
      text-align: right;
      color: var(--color-ink);
    }
    .ffd-empty {
      margin: 0;
      color: var(--color-ink-muted);
      font-size: var(--text-small);
    }
  `,
})
export class AdminFlightFareDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fareService = inject(FlightFareService);
  private readonly flightService = inject(FlightAdminService);
  private readonly fareRuleService = inject(FareRuleService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly fare = signal<FlightFare | null>(null);
  protected readonly flight = signal<FlightDetailRecord | null>(null);
  protected readonly activeFareRule = computed<FareRule | null>(() => this.fareRule());
  private readonly fareRule = signal<FareRule | null>(null);

  constructor() {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!id) {
      this.error.set('Mã dòng giá vé không hợp lệ');
      this.loading.set(false);
      return;
    }
    this.loadDetail(id);
  }

  private loadDetail(id: number): void {
    this.loading.set(true);
    this.error.set(null);
    this.fareService.getById(id).subscribe({
      next: (res) => {
        const item = res.data;
        this.fare.set(item);
        this.loading.set(false);
        forkJoin({
          flight: this.flightService.getById(item.flight_id).pipe(catchError(() => of(null))),
          rules: this.fareRuleService
            .list({ page: 1, size: 20, fare_class_id: item.fare_class_id })
            .pipe(catchError(() => of(null))),
        }).subscribe(({ flight, rules }) => {
          this.flight.set(flight?.data ?? null);
          const ruleList = (rules?.data.items ?? []).filter((r) => r.status === 'ACTIVE');
          ruleList.sort((a, b) => b.version - a.version);
          this.fareRule.set(ruleList[0] ?? null);
        });
      },
      error: (err: Error) => {
        this.error.set(err.message || 'Không tải được chi tiết bảng giá');
        this.loading.set(false);
      },
    });
  }

  protected validityMeta(item: FlightFare): { label: string; tone: BadgeTone } {
    const now = Date.now();
    const from = item.effective_from ? new Date(item.effective_from).getTime() : 0;
    const to = item.effective_to ? new Date(item.effective_to).getTime() : Number.MAX_SAFE_INTEGER;
    if (from > now) {
      return { label: 'Chưa bắt đầu', tone: 'warning' };
    }
    if (to <= now) {
      return { label: 'Đã hết hiệu lực', tone: 'neutral' };
    }
    return { label: 'Đang áp dụng', tone: 'success' };
  }

  protected seatClassLabel(cls: SeatClass): string {
    return SEAT_CLASS_LABELS[cls] ?? cls;
  }

  protected formatMoney(val: number): string {
    return `${moneyFmt.format(val)}đ`;
  }

  protected formatDateTime(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString('vi-VN', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
  }

  protected confirmDelete(item: FlightFare): void {
    const data: ConfirmDialogData = {
      title: `Xóa dòng giá ${item.fare_class_code}?`,
      message: `Chuyến bay ${item.flight_number} — ${item.fare_class_name} (${this.formatMoney(item.adult_price)}).`,
      confirmText: 'Xóa dòng giá',
      cancelText: 'Hủy',
      tone: 'warn',
    };
    this.dialog
      .open(ConfirmDialog, { data, panelClass: 'vf-confirm-panel' })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.fareService.remove(item.id).subscribe({
          next: () => {
            this.snackBar.open('Đã xóa dòng giá vé', 'Đóng', { duration: 2500 });
            void this.router.navigate(['/admin/flight-fares'], {
              queryParams: { flight_id: item.flight_id },
            });
          },
          error: (err: Error) => {
            this.snackBar.open(err.message || 'Không thể xóa dòng giá', 'Đóng', {
              duration: 4000,
            });
          },
        });
      });
  }
}
