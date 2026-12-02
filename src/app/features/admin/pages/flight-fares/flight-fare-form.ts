import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import { FlightFare, FlightRecord } from '@core/models/flight.model';
import { FareClassService } from '@core/services/catalog.service';
import { FlightAdminService, FlightFareService } from '@core/services/flight-admin.service';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { FlightSearchPicker } from '@shared/components/flight-search-picker/flight-search-picker';
import { ServerPager } from '@shared/components/server-pager/server-pager';
import { AppAlert } from '@shared/ui/app-alert/app-alert';
import { AppButton } from '@shared/ui/app-button/app-button';
import { SkeletonBlock } from '@shared/ui/skeleton-block/skeleton-block';

const moneyFmt = new Intl.NumberFormat('vi-VN');

/**
 * Trang riêng Thêm / Sửa dòng bảng giá chuyến bay (`/admin/flight-fares/new`, `/admin/flight-fares/:id/edit`).
 * Hỗ trợ ô "Sao chép từ chuyến khác" ngay trên trang tạo mới và popup danh sách dòng giá bị chồng lấn có phân trang.
 */
@Component({
  selector: 'app-admin-flight-fare-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    MatIconModule,
    AppAlert,
    AppButton,
    EmptyState,
    FlightSearchPicker,
    ServerPager,
    SkeletonBlock,
  ],
  template: `
    <section class="wrap fff-page">
      <header class="fff-head">
        <div>
          <h1>{{ isEdit() ? 'Cập nhật dòng bảng giá' : 'Thêm dòng bảng giá mới' }}</h1>
          <p class="fff-sub">
            {{
              isEdit()
                ? 'Điều chỉnh giá vé cơ bản, thuế phí và khoảng thời gian hiệu lực'
                : 'Cấu hình giá vé theo chuyến bay & hạng vé, hoặc sao chép nhanh từ một chuyến bay khác'
            }}
          </p>
        </div>
        <a
          [routerLink]="isEdit() ? ['/admin/flight-fares', editId] : ['/admin/flight-fares']"
          [queryParams]="!isEdit() && formFlightId() ? { flight_id: formFlightId() } : null"
          class="fff-back"
        >
          <mat-icon aria-hidden="true">arrow_back</mat-icon>
          {{ isEdit() ? 'Về chi tiết dòng giá' : 'Quay lại bảng giá' }}
        </a>
      </header>

      @if (!isEdit()) {
        <div class="fff-card fff-card--overflow fff-copy-card">
          <div class="fff-copy-head">
            <div>
              <h2>Sao chép từ chuyến bay khác</h2>
              <p class="fff-hint">
                Chọn một chuyến bay đã có bảng giá để sao chép toàn bộ các hạng giá sang chuyến đích bên dưới.
              </p>
            </div>
          </div>

          @if (copyError()) {
            <app-alert tone="error" title="Không thể sao chép" [message]="copyError()!" />
          }

          <div class="fff-grid">
            <div class="fff-field">
              <label>Chuyến bay nguồn</label>
              <app-flight-search-picker
                [multiple]="false"
                [selectedId]="copySourceFlightId()"
                placeholder="Tìm chuyến bay nguồn đã có bảng giá..."
                (selectedIdChange)="onCopySourceChange($event)"
              />
            </div>

            <div class="fff-field">
              <label>Chuyến bay đích (nhận bảng giá)</label>
              <app-flight-search-picker
                [multiple]="false"
                [selectedId]="formFlightId()"
                [selectedLabels]="formFlightLabels()"
                placeholder="Chọn chuyến bay đích..."
                (selectedIdChange)="onTargetFlightIdChange($event)"
                (flightSelected)="onFormFlightSelected($event)"
              />
            </div>
          </div>

          @if (copySourceFares().length > 0) {
            <div class="fff-copy-preview">
              <span class="fff-copy-lbl">
                Sẽ sao chép {{ copySourceFares().length }} dòng giá sang chuyến đích:
              </span>
              <ul>
                @for (f of copySourceFares(); track f.id) {
                  <li>
                    <strong>{{ f.fare_class_code }}</strong> — {{ f.fare_class_name }} · Người lớn
                    <span class="tabular">{{ formatMoney(f.adult_price) }}</span>
                  </li>
                }
              </ul>
              <div class="fff-copy-actions">
                <app-app-button
                  variant="primary"
                  size="sm"
                  [disabled]="copying() || !formFlightId()"
                  (clicked)="executeCopyFares()"
                >
                  <mat-icon aria-hidden="true">content_copy</mat-icon>
                  {{ copying() ? 'Đang sao chép...' : 'Sao chép bảng giá sang chuyến đích' }}
                </app-app-button>
              </div>
            </div>
          }
        </div>
      }

      <div class="fff-card fff-card--overflow">
        <div class="fff-form-head">
          <h2>{{ isEdit() ? 'Thông tin dòng giá' : 'Nhập thủ công một dòng giá' }}</h2>
        </div>

        @if (formError()) {
          <app-alert tone="error" title="Không thể lưu bảng giá" [message]="formError()!" />
          @if (hasOverlapConflict()) {
            <div class="fff-overlap-cta">
              <app-app-button variant="ghost" size="sm" (clicked)="openOverlapModal()">
                <mat-icon aria-hidden="true">layers</mat-icon>
                Xem danh sách {{ overlapTotalItems() || '' }} dòng giá bị trùng
              </app-app-button>
            </div>
          }
        }

        @if (loading()) {
          <div class="fff-skel">
            <app-skeleton-block height="42px" />
            <app-skeleton-block height="42px" />
            <app-skeleton-block height="42px" />
          </div>
        } @else {
          <form class="fff-form" (ngSubmit)="saveFare()">
            <div class="fff-grid">
              <div class="fff-field">
                <label>Chuyến bay *</label>
                <app-flight-search-picker
                  [multiple]="false"
                  [selectedId]="formFlightId()"
                  [selectedLabels]="formFlightLabels()"
                  [disabled]="isEdit()"
                  placeholder="Tìm chuyến bay theo số hiệu hoặc tuyến..."
                  (selectedIdChange)="onTargetFlightIdChange($event)"
                  (flightSelected)="onFormFlightSelected($event)"
                />
              </div>

              <div class="fff-field">
                <label for="fff-fc">Hạng vé *</label>
                <select
                  id="fff-fc"
                  name="fare_class_id"
                  [disabled]="isEdit()"
                  [ngModel]="formFareClassId()"
                  (ngModelChange)="formFareClassId.set(+$event)"
                >
                  <option [ngValue]="0">— Chọn hạng vé —</option>
                  @for (fc of matchingFareClasses(); track fc.id) {
                    <option [ngValue]="fc.id">
                      {{ fc.fare_class_code }} — {{ fc.fare_class_name }}
                    </option>
                  }
                </select>
              </div>

              <div class="fff-field">
                <label for="fff-base">Giá vé cơ bản (VNĐ) *</label>
                <input
                  id="fff-base"
                  name="base_fare"
                  type="number"
                  min="0"
                  step="10000"
                  [ngModel]="formBaseFare()"
                  (ngModelChange)="formBaseFare.set(+$event)"
                />
              </div>

              <div class="fff-field">
                <label for="fff-tax">Thuế &amp; phí (VNĐ) *</label>
                <input
                  id="fff-tax"
                  name="tax_fee"
                  type="number"
                  min="0"
                  step="10000"
                  [ngModel]="formTaxFee()"
                  (ngModelChange)="formTaxFee.set(+$event)"
                />
              </div>

              <div class="fff-field">
                <label for="fff-from">Hiệu lực từ</label>
                <input
                  id="fff-from"
                  name="effective_from"
                  type="datetime-local"
                  [ngModel]="formEffectiveFrom()"
                  (ngModelChange)="formEffectiveFrom.set($event)"
                />
              </div>

              <div class="fff-field">
                <label for="fff-to">Hiệu lực đến (để trống = không giới hạn)</label>
                <input
                  id="fff-to"
                  name="effective_to"
                  type="datetime-local"
                  [ngModel]="formEffectiveTo()"
                  (ngModelChange)="formEffectiveTo.set($event)"
                />
              </div>
            </div>

            <div class="fff-preview" aria-label="Xem trước giá tự động tính">
              <div class="fff-preview__item">
                <span>Người lớn (100%)</span>
                <strong class="tabular">{{ formatMoney(previewAdult()) }}</strong>
              </div>
              <div class="fff-preview__item">
                <span>Trẻ em (75%)</span>
                <strong class="tabular">{{ formatMoney(previewChild()) }}</strong>
              </div>
              <div class="fff-preview__item">
                <span>Em bé (10%)</span>
                <strong class="tabular">{{ formatMoney(previewInfant()) }}</strong>
              </div>
            </div>

            <div class="fff-actions">
              <a
                [routerLink]="isEdit() ? ['/admin/flight-fares', editId] : ['/admin/flight-fares']"
                class="fff-cancel"
              >
                Hủy
              </a>
              <app-app-button variant="primary" type="submit" [disabled]="saving()">
                {{
                  saving()
                    ? 'Đang lưu...'
                    : isEdit()
                      ? 'Cập nhật bảng giá'
                      : 'Lưu bảng giá'
                }}
              </app-app-button>
            </div>
          </form>
        }
      </div>

      @if (overlapModalOpen()) {
        <div class="vf-modal-backdrop" (click)="closeOverlapModal()">
          <div
            class="vf-modal-panel fff-overlap-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fff-overlap-title"
            (click)="$event.stopPropagation()"
          >
            <div class="fff-modal-head">
              <div>
                <h2 id="fff-overlap-title">
                  Chồng lấn với {{ overlapTotalItems() }} dòng giá khác
                </h2>
                <p class="fff-hint">
                  Các dòng giá bên dưới có khoảng hiệu lực trùng với khoảng bạn đang lưu. Hãy điều chỉnh lại khoảng thời gian hoặc mở dòng giá cũ để cập nhật.
                </p>
              </div>
              <button
                type="button"
                class="fff-modal-close"
                aria-label="Đóng"
                (click)="closeOverlapModal()"
              >
                <mat-icon>close</mat-icon>
              </button>
            </div>

            <div class="fff-modal-body">
              @if (overlapLoading()) {
                <div class="fff-skel">
                  <app-skeleton-block height="38px" />
                  <app-skeleton-block height="38px" />
                </div>
              } @else if (overlapRows().length === 0) {
                <app-empty-state icon="layers" message="Không tìm thấy dòng giá trùng khớp" />
              } @else {
                <div class="fff-table-wrap">
                  <table class="fff-table">
                    <thead>
                      <tr>
                        <th>Hạng vé</th>
                        <th class="col-num">Giá người lớn</th>
                        <th>Hiệu lực từ</th>
                        <th>Hiệu lực đến</th>
                        <th class="col-actions">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (item of overlapRows(); track item.id) {
                        <tr>
                          <td>
                            <div class="fff-primary">{{ item.fare_class_code }}</div>
                            <div class="fff-muted">{{ item.flight_number }}</div>
                          </td>
                          <td class="col-num"><strong>{{ formatMoney(item.adult_price) }}</strong></td>
                          <td class="tabular">{{ formatDateTime(item.effective_from) }}</td>
                          <td class="tabular">{{ item.effective_to ? formatDateTime(item.effective_to) : 'Không giới hạn' }}</td>
                          <td class="col-actions">
                            <div class="fff-row-acts">
                              <button type="button" class="rowbtn" (click)="editOverlapFare(item.id)">
                                Sửa dòng này
                              </button>
                              <button type="button" class="rowbtn" (click)="openOverlapDetail(item.id)">
                                Chi tiết
                              </button>
                            </div>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>

                @if (overlapTotalPages() > 1) {
                  <app-server-pager
                    [page]="overlapPage()"
                    [size]="overlapSize()"
                    [totalItems]="overlapTotalItems()"
                    [totalPages]="overlapTotalPages()"
                    [pageSizeOptions]="[5, 10, 20]"
                    (pageChange)="onOverlapPageChange($event)"
                    (sizeChange)="onOverlapSizeChange($event)"
                  />
                }
              }
            </div>

            <div class="fff-modal-foot">
              <app-app-button variant="primary" size="sm" (clicked)="closeOverlapModal()">
                Đã hiểu
              </app-app-button>
            </div>
          </div>
        </div>
      }
    </section>
  `,
  styles: `
    .fff-page {
      display: flex;
      flex-direction: column;
      gap: 20px;
      max-width: 960px;
    }
    .fff-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .fff-head h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h1);
      color: var(--color-ink);
    }
    .fff-sub {
      margin: 4px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .fff-back {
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
    }
    .fff-back:hover {
      background: var(--color-surface-alt);
      border-color: var(--color-primary-bright);
      color: var(--color-primary);
    }
    .fff-back mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .fff-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .fff-card--overflow {
      overflow: visible;
    }
    .fff-copy-card {
      border-color: var(--color-primary-bright);
      background: var(--color-surface);
    }
    .fff-copy-head h2,
    .fff-form-head h2 {
      margin: 0;
      font-size: var(--text-h3);
      color: var(--color-ink);
    }
    .fff-hint {
      margin: 4px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .fff-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }
    @media (max-width: 768px) {
      .fff-grid {
        grid-template-columns: 1fr;
      }
    }
    .fff-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .fff-field label {
      font-size: var(--text-small);
      font-weight: 600;
      color: var(--color-ink);
    }
    .fff-field input,
    .fff-field select {
      height: 42px;
      padding: 0 12px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-ink);
      font-size: var(--text-small);
    }
    .fff-field input:disabled,
    .fff-field select:disabled {
      background: var(--color-surface-alt);
      color: var(--color-ink-muted);
      cursor: not-allowed;
    }
    .fff-copy-preview {
      padding: 14px;
      border-radius: var(--radius);
      background: var(--color-surface-alt);
      border: 1px solid var(--color-border-soft);
      font-size: var(--text-small);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .fff-copy-lbl {
      font-weight: 600;
      color: var(--color-ink);
    }
    .fff-copy-preview ul {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      color: var(--color-ink-muted);
    }
    .fff-copy-actions {
      display: flex;
      justify-content: flex-end;
      padding-top: 6px;
    }
    .fff-preview {
      margin-top: 14px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--radius);
      background: var(--color-primary-soft);
    }
    @media (max-width: 640px) {
      .fff-preview {
        grid-template-columns: 1fr;
      }
    }
    .fff-preview__item {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .fff-preview__item span {
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
    }
    .fff-preview__item strong {
      font-size: var(--text-h3);
      color: var(--color-primary);
    }
    .tabular {
      font-variant-numeric: tabular-nums;
    }
    .fff-actions {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 12px;
      margin-top: 18px;
      padding-top: 14px;
      border-top: 1px solid var(--color-border-soft);
    }
    .fff-cancel {
      padding: 8px 16px;
      border-radius: var(--radius);
      border: 1px solid var(--color-border);
      color: var(--color-ink);
      text-decoration: none;
      font-size: var(--text-small);
    }
    .fff-overlap-cta {
      display: flex;
      justify-content: flex-start;
    }
    .fff-skel {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .fff-overlap-modal {
      max-width: 780px;
      width: min(94vw, 780px);
      max-height: 90vh;
      overflow-y: auto;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    @media (max-width: 640px) {
      .fff-actions,
      .fff-copy-actions {
        flex-wrap: wrap;
        justify-content: stretch;
      }
    }
    .fff-modal-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .fff-modal-head h2 {
      margin: 0;
      font-size: var(--text-h3);
      color: var(--color-ink);
    }
    .fff-modal-close {
      border: 0;
      background: transparent;
      color: var(--color-ink-muted);
      cursor: pointer;
      display: inline-flex;
      padding: 4px;
      border-radius: var(--radius-sm);
    }
    .fff-modal-close:hover {
      background: var(--color-surface-alt);
      color: var(--color-ink);
    }
    .fff-modal-body {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .fff-modal-foot {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .fff-table-wrap {
      overflow-x: auto;
    }
    .fff-table {
      width: 100%;
      border-collapse: collapse;
      min-width: 560px;
    }
    .fff-table th,
    .fff-table td {
      padding: 10px 12px;
      text-align: left;
      border-bottom: 1px solid var(--color-border-soft);
      font-size: var(--text-small);
      vertical-align: middle;
    }
    .fff-table th {
      font-size: var(--text-caption);
      font-weight: 700;
      text-transform: uppercase;
      color: var(--color-ink-muted);
      background: var(--color-surface-alt);
      border-bottom: 1px solid var(--color-border);
    }
    .col-num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .col-actions {
      text-align: right;
    }
    .fff-primary {
      font-weight: 600;
      color: var(--color-ink);
    }
    .fff-muted {
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
    }
    .fff-row-acts {
      display: inline-flex;
      gap: 6px;
    }
    .rowbtn {
      font-family: var(--font-body);
      font-size: 12.5px;
      font-weight: 600;
      padding: 6px 11px;
      border-radius: var(--radius-sm);
      border: 1.5px solid var(--color-border);
      background: var(--color-surface);
      color: var(--color-ink);
      cursor: pointer;
    }
    .rowbtn:hover {
      background: var(--color-surface-alt);
      border-color: var(--color-primary-bright);
      color: var(--color-primary);
    }
  `,
})
export class AdminFlightFareForm {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly flightService = inject(FlightAdminService);
  private readonly fareService = inject(FlightFareService);
  private readonly fareClassService = inject(FareClassService);
  private readonly snackBar = inject(MatSnackBar);

  private readonly idParam = this.route.snapshot.paramMap.get('id');
  protected readonly editId = this.idParam ? Number(this.idParam) : null;
  protected readonly isEdit = computed(() => this.editId !== null);

  protected readonly loading = signal(this.editId !== null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly hasOverlapConflict = signal(false);

  protected readonly formFlightId = signal<number | null>(null);
  protected readonly formFlightLabels = signal<Record<number, string>>({});
  protected readonly selectedFormFlight = signal<FlightRecord | null>(null);
  protected readonly formFareClassId = signal<number>(0);
  protected readonly formBaseFare = signal(1200000);
  protected readonly formTaxFee = signal(490000);
  protected readonly formEffectiveFrom = signal(this.nowLocalInput());
  protected readonly formEffectiveTo = signal('');

  protected readonly copySourceFlightId = signal<number | null>(null);
  protected readonly copySourceFares = signal<FlightFare[]>([]);
  protected readonly copyError = signal<string | null>(null);
  protected readonly copying = signal(false);

  protected readonly overlapModalOpen = signal(false);
  protected readonly overlapLoading = signal(false);
  protected readonly overlapRows = signal<FlightFare[]>([]);
  protected readonly overlapPage = signal(1);
  protected readonly overlapSize = signal(5);
  protected readonly overlapTotalItems = signal(0);
  protected readonly overlapTotalPages = signal(1);

  private readonly fareClassesRes = toSignal(this.fareClassService.list({ page: 1, size: 100 }), {
    initialValue: null,
  });

  protected readonly allFareClasses = computed(() => this.fareClassesRes()?.data.items ?? []);

  protected readonly matchingFareClasses = computed(() => {
    const fl = this.selectedFormFlight();
    if (!fl) return this.allFareClasses();
    const byAirline = this.allFareClasses().filter((fc) => fc.airline_id === fl.airline.id);
    return byAirline.length > 0 ? byAirline : this.allFareClasses();
  });

  protected readonly previewAdult = computed(() =>
    Math.max(0, Math.round((this.formBaseFare() || 0) + (this.formTaxFee() || 0))),
  );
  protected readonly previewChild = computed(() => Math.round(this.previewAdult() * 0.75));
  protected readonly previewInfant = computed(() => Math.round(this.previewAdult() * 0.1));

  constructor() {
    if (this.editId !== null) {
      this.fareService.getById(this.editId).subscribe({
        next: (res) => {
          const row = res.data;
          this.formFlightId.set(row.flight_id);
          this.formFlightLabels.set({ [row.flight_id]: row.flight_number });
          this.formFareClassId.set(row.fare_class_id);
          this.formBaseFare.set(row.base_fare);
          this.formTaxFee.set(row.tax_fee);
          this.formEffectiveFrom.set(row.effective_from ? row.effective_from.slice(0, 16) : '');
          this.formEffectiveTo.set(row.effective_to ? row.effective_to.slice(0, 16) : '');
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.formError.set(err.message || 'Không tải được dòng giá vé');
          this.loading.set(false);
        },
      });
      return;
    }

    const qFlight = this.route.snapshot.queryParamMap.get('flight_id');
    const preFlightId = qFlight ? Number(qFlight) : 0;
    if (preFlightId > 0) {
      this.prefillFlight(preFlightId);
    }
  }

  protected onTargetFlightIdChange(flightId: number | null): void {
    this.formFlightId.set(flightId);
    if (flightId) {
      this.prefillFlight(flightId);
    } else {
      this.selectedFormFlight.set(null);
    }
  }

  protected onFormFlightSelected(flight: FlightRecord | null): void {
    this.selectedFormFlight.set(flight);
    if (flight) {
      const matching = this.matchingFareClasses();
      if (matching.length > 0 && !matching.some((fc) => fc.id === this.formFareClassId())) {
        this.formFareClassId.set(matching[0].id);
      }
      if (!this.isEdit() && flight.scheduled_departure && !this.formEffectiveTo()) {
        this.formEffectiveTo.set(flight.scheduled_departure.slice(0, 16));
      }
    }
  }

  protected onCopySourceChange(flightId: number | null): void {
    this.copySourceFlightId.set(flightId);
    this.copyError.set(null);
    this.copySourceFares.set([]);
    if (!flightId) return;
    this.fareService.list({ page: 1, size: 100, flight_id: flightId }).subscribe({
      next: (res) => {
        this.copySourceFares.set(res.data.items);
        if (res.data.items.length === 0) {
          this.copyError.set('Chuyến bay nguồn chưa có dòng giá nào.');
        }
      },
      error: (err: Error) => {
        this.copyError.set(err.message || 'Không tải được bảng giá chuyến nguồn');
      },
    });
  }

  protected executeCopyFares(): void {
    const targetId = this.formFlightId();
    const sourceId = this.copySourceFlightId();
    const fares = this.copySourceFares();
    if (!targetId || !sourceId || fares.length === 0) return;
    if (targetId === sourceId) {
      this.copyError.set('Chuyến bay đích phải khác chuyến bay nguồn.');
      return;
    }
    this.copying.set(true);
    this.copyError.set(null);
    const reqs = fares.map((f) =>
      this.fareService
        .create({
          flight_id: targetId,
          fare_class_id: f.fare_class_id,
          base_fare: f.base_fare,
          tax_fee: f.tax_fee,
          currency: f.currency || 'VND',
          effective_from: f.effective_from,
          effective_to: f.effective_to,
        })
        .pipe(catchError(() => of(null))),
    );
    forkJoin(reqs).subscribe((results) => {
      this.copying.set(false);
      const okCount = results.filter(Boolean).length;
      this.snackBar.open(`Đã sao chép ${okCount}/${fares.length} dòng giá`, 'Đóng', {
        duration: 3500,
      });
      void this.router.navigate(['/admin/flight-fares'], {
        queryParams: { flight_id: targetId },
      });
    });
  }

  protected saveFare(): void {
    this.formError.set(null);
    this.hasOverlapConflict.set(false);
    const flightId = this.formFlightId();
    if (!flightId) {
      this.formError.set('Vui lòng chọn chuyến bay');
      return;
    }
    if (!this.formFareClassId()) {
      this.formError.set('Vui lòng chọn hạng vé');
      return;
    }
    if (this.formBaseFare() < 0 || this.formTaxFee() < 0) {
      this.formError.set('Giá cơ bản và thuế phí không được âm');
      return;
    }
    if (
      this.formEffectiveFrom() &&
      this.formEffectiveTo() &&
      this.formEffectiveTo() <= this.formEffectiveFrom()
    ) {
      this.formError.set('Thời điểm kết thúc phải sau thời điểm bắt đầu');
      return;
    }

    const payload = {
      flight_id: flightId,
      fare_class_id: this.formFareClassId(),
      base_fare: this.formBaseFare(),
      tax_fee: this.formTaxFee(),
      currency: 'VND',
      effective_from: this.formEffectiveFrom() ? `${this.formEffectiveFrom()}:00` : null,
      effective_to: this.formEffectiveTo() ? `${this.formEffectiveTo()}:00` : null,
    };

    this.saving.set(true);
    const req$ =
      this.editId !== null
        ? this.fareService.update(this.editId, payload)
        : this.fareService.create(payload);

    req$.subscribe({
      next: (res) => {
        this.saving.set(false);
        this.snackBar.open(
          res.message || (this.editId !== null ? 'Đã cập nhật bảng giá' : 'Đã thêm bảng giá mới'),
          'Đóng',
          { duration: 3000 },
        );
        void this.router.navigate(['/admin/flight-fares', res.data?.id ?? this.editId ?? '']);
      },
      error: (err: Error) => {
        this.saving.set(false);
        const msg =
          err.message ||
          (this.editId !== null ? 'Không thể cập nhật bảng giá' : 'Không thể tạo bảng giá');
        this.formError.set(msg);
        if (msg.toLowerCase().includes('chồng lấn') || msg.toLowerCase().includes('trùng')) {
          this.hasOverlapConflict.set(true);
          this.overlapPage.set(1);
          this.overlapModalOpen.set(true);
          this.loadOverlaps();
        }
      },
    });
  }

  protected openOverlapModal(): void {
    this.overlapModalOpen.set(true);
    this.loadOverlaps();
  }

  protected closeOverlapModal(): void {
    this.overlapModalOpen.set(false);
  }

  protected onOverlapPageChange(nextPage: number): void {
    this.overlapPage.set(nextPage);
    this.loadOverlaps();
  }

  protected onOverlapSizeChange(nextSize: number): void {
    this.overlapSize.set(nextSize);
    this.overlapPage.set(1);
    this.loadOverlaps();
  }

  protected editOverlapFare(id: number): void {
    this.closeOverlapModal();
    void this.router.navigate(['/admin/flight-fares', id, 'edit']);
  }

  protected openOverlapDetail(id: number): void {
    this.closeOverlapModal();
    void this.router.navigate(['/admin/flight-fares', id]);
  }

  protected formatMoney(val: number): string {
    return `${moneyFmt.format(val)}đ`;
  }

  protected formatDateTime(iso: string | null): string {
    if (!iso) return 'Ngay lập tức';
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

  private prefillFlight(flightId: number): void {
    this.formFlightId.set(flightId);
    this.flightService
      .getById(flightId)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (!res?.data) return;
        const f = res.data;
        this.formFlightLabels.set({
          ...this.formFlightLabels(),
          [f.id]: `${f.flight_number} · ${f.departure_airport.airport_code} → ${f.arrival_airport.airport_code}`,
        });
        this.onFormFlightSelected(f);
        if (!this.isEdit() && f.scheduled_departure) {
          this.formEffectiveTo.set(f.scheduled_departure.slice(0, 16));
        }
      });
  }

  private loadOverlaps(): void {
    const flightId = this.formFlightId();
    const fareClassId = this.formFareClassId();
    if (!flightId || !fareClassId) return;
    this.overlapLoading.set(true);
    this.fareService
      .overlaps({
        flight_id: flightId,
        fare_class_id: fareClassId,
        effective_from: this.formEffectiveFrom() ? `${this.formEffectiveFrom()}:00` : null,
        effective_to: this.formEffectiveTo() ? `${this.formEffectiveTo()}:00` : null,
        exclude_id: this.editId,
        page: this.overlapPage(),
        size: this.overlapSize(),
      })
      .subscribe({
        next: (res) => {
          this.overlapRows.set(res.data.items);
          this.overlapTotalItems.set(res.data.pagination.total_items);
          this.overlapTotalPages.set(res.data.pagination.total_pages || 1);
          this.overlapLoading.set(false);
        },
        error: () => {
          this.overlapLoading.set(false);
        },
      });
  }

  private nowLocalInput(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
