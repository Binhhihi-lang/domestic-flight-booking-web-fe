import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import { FlightFare, FlightRecord } from '@core/models/flight.model';
import { SeatClass } from '@core/models/fleet-news.model';
import { FareClassService } from '@core/services/catalog.service';
import { FlightAdminService, FlightFareService } from '@core/services/flight-admin.service';
import { ConfirmDialog, ConfirmDialogData } from '@shared/components/confirm-dialog/confirm-dialog';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { FlightSearchPicker } from '@shared/components/flight-search-picker/flight-search-picker';
import { PageHeader } from '@shared/components/page-header/page-header';
import { ServerPager } from '@shared/components/server-pager/server-pager';
import { AppAlert } from '@shared/ui/app-alert/app-alert';
import { AppButton } from '@shared/ui/app-button/app-button';
import { SkeletonBlock } from '@shared/ui/skeleton-block/skeleton-block';
import { StatusBadge } from '@shared/ui/status-badge/status-badge';

const moneyFmt = new Intl.NumberFormat('vi-VN');

const SEAT_CLASS_LABELS: Record<SeatClass, string> = {
  ECONOMY: 'Phổ thông',
  PREMIUM_ECONOMY: 'Phổ thông đặc biệt',
  BUSINESS: 'Thương gia',
};

/**
 * Quản lý bảng giá theo chuyến bay & hạng vé (`/admin/flight-fares`).
 * Bám sát `admin.html`: bộ lọc `.adm-filter--card` với `<app-flight-search-picker>`,
 * lọc hạng vé, nút `Sao chép từ chuyến khác` (modal sao chép hàng loạt),
 * và bảng 9 cột: `Hạng vé`, `Hạng dịch vụ`, `Giá cơ bản`, `Thuế & phí`,
 * `Giá người lớn`, `Trẻ em 75%`, `Em bé 10%`, `Hiệu lực`, `Thao tác`.
 */
@Component({
  selector: 'app-admin-flight-fares',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatIconModule,
    AppAlert,
    AppButton,
    EmptyState,
    FlightSearchPicker,
    PageHeader,
    ServerPager,
    SkeletonBlock,
    StatusBadge,
  ],
  template: `
    <section class="wrap ffare-page">
      <app-page-header
        title="Bảng giá chuyến bay"
        subtitle="Cấu hình giá cơ bản + thuế phí người lớn theo từng chuyến và hạng vé (Trẻ em 75%, Em bé 10%)"
      >
        <app-app-button variant="ghost" (clicked)="openCopyModal()">
          <mat-icon aria-hidden="true">content_copy</mat-icon>
          Sao chép từ chuyến khác
        </app-app-button>
        <app-app-button variant="primary" (clicked)="goToCreate()">
          <mat-icon aria-hidden="true">add</mat-icon>
          Thêm dòng giá
        </app-app-button>
      </app-page-header>

      <div class="adm-filter adm-filter--card" role="search" aria-label="Bộ lọc bảng giá">
        <div class="ffare-field ffare-field--picker">
          <label>Chuyến bay</label>
          <app-flight-search-picker
            [multiple]="false"
            [selectedId]="filterFlightId()"
            placeholder="Tìm chuyến bay để lọc bảng giá..."
            (selectedIdChange)="onFilterFlightChange($event)"
          />
        </div>
        <div class="ffare-field ffare-field--select">
          <label for="fc-filter">Hạng vé</label>
          <select
            id="fc-filter"
            [ngModel]="filterFareClassId()"
            (ngModelChange)="filterFareClassId.set($event); onFilterChange()"
          >
            <option value="">Tất cả hạng vé</option>
            @for (fc of allFareClasses(); track fc.id) {
              <option [value]="fc.id">{{ fc.fare_class_code }} — {{ fc.fare_class_name }}</option>
            }
          </select>
        </div>
        <div class="ffare-field ffare-field--date">
          <label for="ff-valid-from">Hiệu lực từ ngày</label>
          <input
            id="ff-valid-from"
            type="date"
            [ngModel]="filterValidFrom()"
            (ngModelChange)="filterValidFrom.set($event); onFilterChange()"
          />
        </div>
        <div class="ffare-field ffare-field--date">
          <label for="ff-valid-to">Hiệu lực đến ngày</label>
          <input
            id="ff-valid-to"
            type="date"
            [ngModel]="filterValidTo()"
            (ngModelChange)="filterValidTo.set($event); onFilterChange()"
          />
        </div>
        @if (hasActiveFilters()) {
          <div class="ffare-field ffare-field--clear">
            <app-app-button variant="ghost" size="sm" (clicked)="clearFilters()">
              <mat-icon aria-hidden="true">filter_alt_off</mat-icon>
              Bỏ lọc
            </app-app-button>
          </div>
        }
      </div>

      @if (showForm()) {
        <div class="ffare-card ffare-form-card ffare-card--overflow">
          <div class="ffare-form-head">
            <h2>{{ editingFareId() !== null ? 'Cập nhật bảng giá' : 'Thêm bảng giá mới' }}</h2>
            @if (editingFareId() !== null) {
              <button type="button" class="ffare-btn-ghost" (click)="closeForm()">Hủy chỉnh sửa</button>
            }
          </div>

          @if (formError()) {
            <app-alert tone="error" title="Không thể lưu bảng giá" [message]="formError()!" />
            @if (hasOverlapConflict()) {
              <div class="ffare-overlap-cta">
                <app-app-button variant="ghost" size="sm" (clicked)="openOverlapModal()">
                  <mat-icon aria-hidden="true">layers</mat-icon>
                  Xem danh sách {{ overlapTotalItems() || '' }} dòng giá bị trùng
                </app-app-button>
              </div>
            }
          }

          <form class="ffare-form" (ngSubmit)="saveFare()">
            <div class="ffare-grid">
              <div class="ffare-field">
                <label>Chuyến bay *</label>
                <app-flight-search-picker
                  [multiple]="false"
                  [selectedId]="formFlightId()"
                  [selectedLabels]="formFlightLabels()"
                  [disabled]="editingFareId() !== null"
                  placeholder="Tìm chuyến bay theo số hiệu hoặc tuyến..."
                  (selectedIdChange)="formFlightId.set($event)"
                  (flightSelected)="onFormFlightSelected($event)"
                />
              </div>

              <div class="ffare-field">
                <label for="ff-fc">Hạng vé *</label>
                <select
                  id="ff-fc"
                  name="fare_class_id"
                  [disabled]="editingFareId() !== null"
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

              <div class="ffare-field">
                <label for="ff-base">Giá vé cơ bản (VNĐ) *</label>
                <input
                  id="ff-base"
                  name="base_fare"
                  type="number"
                  min="0"
                  step="10000"
                  [ngModel]="formBaseFare()"
                  (ngModelChange)="formBaseFare.set(+$event)"
                />
              </div>

              <div class="ffare-field">
                <label for="ff-tax">Thuế & phí (VNĐ) *</label>
                <input
                  id="ff-tax"
                  name="tax_fee"
                  type="number"
                  min="0"
                  step="10000"
                  [ngModel]="formTaxFee()"
                  (ngModelChange)="formTaxFee.set(+$event)"
                />
              </div>

              <div class="ffare-field">
                <label for="ff-from">Hiệu lực từ</label>
                <input
                  id="ff-from"
                  name="effective_from"
                  type="datetime-local"
                  [ngModel]="formEffectiveFrom()"
                  (ngModelChange)="formEffectiveFrom.set($event)"
                />
              </div>

              <div class="ffare-field">
                <label for="ff-to">Hiệu lực đến (để trống = không giới hạn)</label>
                <input
                  id="ff-to"
                  name="effective_to"
                  type="datetime-local"
                  [ngModel]="formEffectiveTo()"
                  (ngModelChange)="formEffectiveTo.set($event)"
                />
              </div>
            </div>

            <div class="ffare-preview" aria-label="Xem trước giá tự động tính">
              <div class="ffare-preview__item">
                <span>Người lớn (100%)</span>
                <strong class="tabular">{{ formatMoney(previewAdult()) }}</strong>
              </div>
              <div class="ffare-preview__item">
                <span>Trẻ em (75%)</span>
                <strong class="tabular">{{ formatMoney(previewChild()) }}</strong>
              </div>
              <div class="ffare-preview__item">
                <span>Em bé (10%)</span>
                <strong class="tabular">{{ formatMoney(previewInfant()) }}</strong>
              </div>
            </div>

            <div class="ffare-form-actions">
              <app-app-button variant="ghost" size="sm" (clicked)="closeForm()">Hủy</app-app-button>
              <app-app-button variant="primary" size="sm" type="submit" [disabled]="saving()">
                {{
                  saving()
                    ? 'Đang lưu...'
                    : editingFareId() !== null
                      ? 'Cập nhật bảng giá'
                      : 'Lưu bảng giá'
                }}
              </app-app-button>
            </div>
          </form>
        </div>
      }

      <div class="ffare-card">
        @if (error()) {
          <div class="ffare-pad">
            <app-alert tone="error" title="Không thể tải bảng giá" [message]="error()!" />
          </div>
        }

        @if (loading()) {
          <div class="ffare-pad ffare-skel">
            <app-skeleton-block height="42px" />
            <app-skeleton-block height="42px" />
            <app-skeleton-block height="42px" />
          </div>
        } @else if (rows().length === 0) {
          <app-empty-state
            icon="sell"
            message="Chưa có bảng giá cho bộ lọc hiện tại"
            hint="Bấm 'Thêm dòng giá' hoặc 'Sao chép từ chuyến khác' để cấu hình giá bán"
          />
        } @else {
          <div class="ffare-table-wrap">
            <table class="ffare-table">
              <thead>
                <tr>
                  <th>Hạng vé</th>
                  <th>Hạng dịch vụ</th>
                  <th class="col-num">Giá cơ bản</th>
                  <th class="col-num">Thuế & phí</th>
                  <th class="col-num">Giá người lớn</th>
                  <th class="col-num">Trẻ em 75%</th>
                  <th class="col-num">Em bé 10%</th>
                  <th>Hiệu lực</th>
                  <th class="col-actions"></th>
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.id) {
                  <tr
                    class="ffare-row"
                    tabindex="0"
                    role="link"
                    (click)="goToDetail(row.id)"
                    (keydown.enter)="goToDetail(row.id)"
                  >
                    <td>
                      <div class="ffare-primary">{{ row.fare_class_code }} — {{ row.fare_class_name }}</div>
                      <div class="ffare-flight-sub">{{ row.flight_number }}</div>
                    </td>
                    <td>
                      <app-status-badge tone="info" [label]="seatClassLabel(row.seat_class)" />
                    </td>
                    <td class="col-num">{{ formatMoney(row.base_fare) }}</td>
                    <td class="col-num">{{ formatMoney(row.tax_fee) }}</td>
                    <td class="col-num"><strong>{{ formatMoney(row.adult_price) }}</strong></td>
                    <td class="col-num">{{ formatMoney(row.child_price) }}</td>
                    <td class="col-num">{{ formatMoney(row.infant_price) }}</td>
                    <td class="ffare-eff">
                      <span>{{ formatDate(row.effective_from) }}</span>
                      <span>→ {{ row.effective_to ? formatDate(row.effective_to) : 'Không giới hạn' }}</span>
                    </td>
                    <td class="col-actions" (click)="$event.stopPropagation()">
                      <div class="ffare-row-acts">
                        <button
                          type="button"
                          class="rowbtn"
                          (click)="startEdit(row)"
                          [attr.aria-label]="'Sửa giá vé ' + row.fare_class_code"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          class="rowbtn rowbtn--danger"
                          (click)="confirmRemoveFare(row)"
                          [attr.aria-label]="'Xóa giá vé ' + row.fare_class_code"
                        >
                          Xóa
                        </button>
                        <mat-icon class="rowchev" aria-hidden="true">chevron_right</mat-icon>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <app-server-pager
            [page]="page()"
            [size]="size()"
            [totalItems]="totalItems()"
            [totalPages]="totalPages()"
            [pageSizeOptions]="[20, 50, 100]"
            noun="dòng giá"
            (pageChange)="onPageChange($event)"
            (sizeChange)="onSizeChange($event)"
          />
        }
      </div>

      @if (copyModalOpen()) {
        <div class="vf-modal-backdrop" (click)="closeCopyModal()">
          <div
            class="vf-modal-panel ffare-copy-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="copy-fare-title"
            (click)="$event.stopPropagation()"
          >
            <div class="ffare-modal-head">
              <h2 id="copy-fare-title">Sao chép bảng giá từ chuyến khác</h2>
              <button
                type="button"
                class="ffare-modal-close"
                aria-label="Đóng"
                (click)="closeCopyModal()"
              >
                <mat-icon>close</mat-icon>
              </button>
            </div>

            <div class="ffare-modal-body">
              @if (copyError()) {
                <app-alert tone="error" title="Không thể sao chép" [message]="copyError()!" />
              }

              <div class="ffare-field">
                <label>Chuyến bay nguồn *</label>
                <app-flight-search-picker
                  [multiple]="false"
                  [selectedId]="copySourceFlightId()"
                  placeholder="Chọn chuyến bay đã có bảng giá..."
                  (selectedIdChange)="onCopySourceChange($event)"
                />
              </div>

              <div class="ffare-field">
                <label>Chuyến bay đích *</label>
                <app-flight-search-picker
                  [multiple]="false"
                  [selectedId]="copyTargetFlightId()"
                  placeholder="Chọn chuyến bay nhận bảng giá..."
                  (selectedIdChange)="copyTargetFlightId.set($event)"
                />
              </div>

              @if (copySourceFares().length > 0) {
                <div class="ffare-copy-preview">
                  <span class="ffare-copy-lbl">
                    Sẽ sao chép {{ copySourceFares().length }} dòng giá:
                  </span>
                  <ul>
                    @for (f of copySourceFares(); track f.id) {
                      <li>
                        <strong>{{ f.fare_class_code }}</strong> · Người lớn
                        <span class="tabular">{{ formatMoney(f.adult_price) }}</span>
                      </li>
                    }
                  </ul>
                </div>
              }
            </div>

            <div class="ffare-modal-foot">
              <app-app-button variant="ghost" size="sm" (clicked)="closeCopyModal()">Hủy</app-app-button>
              <app-app-button
                variant="primary"
                size="sm"
                [disabled]="copying() || copySourceFares().length === 0 || !copyTargetFlightId()"
                (clicked)="executeCopyFares()"
              >
                {{ copying() ? 'Đang sao chép...' : 'Xác nhận sao chép' }}
              </app-app-button>
            </div>
          </div>
        </div>
      }

      @if (overlapModalOpen()) {
        <div class="vf-modal-backdrop" (click)="closeOverlapModal()">
          <div
            class="vf-modal-panel ffare-overlap-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="overlap-fare-title"
            (click)="$event.stopPropagation()"
          >
            <div class="ffare-modal-head">
              <div>
                <h2 id="overlap-fare-title">
                  Chồng lấn với {{ overlapTotalItems() }} dòng giá khác
                </h2>
                <p class="ffare-overlap-sub">
                  Các dòng giá bên dưới có khoảng hiệu lực trùng với khoảng bạn đang lưu. Hãy điều chỉnh lại khoảng thời gian hoặc mở dòng giá cũ để cập nhật.
                </p>
              </div>
              <button
                type="button"
                class="ffare-modal-close"
                aria-label="Đóng"
                (click)="closeOverlapModal()"
              >
                <mat-icon>close</mat-icon>
              </button>
            </div>

            <div class="ffare-modal-body">
              @if (overlapLoading()) {
                <div class="ffare-skel">
                  <app-skeleton-block height="38px" />
                  <app-skeleton-block height="38px" />
                  <app-skeleton-block height="38px" />
                </div>
              } @else if (overlapRows().length === 0) {
                <app-empty-state
                  icon="layers"
                  message="Không tìm thấy dòng giá trùng khớp"
                />
              } @else {
                <div class="ffare-table-wrap">
                  <table class="ffare-table ffare-table--compact">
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
                            <div class="ffare-primary">{{ item.fare_class_code }}</div>
                            <div class="ffare-flight-sub">{{ item.flight_number }}</div>
                          </td>
                          <td class="col-num"><strong>{{ formatMoney(item.adult_price) }}</strong></td>
                          <td class="tabular">{{ formatDateTime(item.effective_from) }}</td>
                          <td class="tabular">{{ item.effective_to ? formatDateTime(item.effective_to) : 'Không giới hạn' }}</td>
                          <td class="col-actions">
                            <div class="ffare-row-acts">
                              <button
                                type="button"
                                class="rowbtn"
                                (click)="editOverlapFare(item)"
                              >
                                Sửa dòng này
                              </button>
                              <button
                                type="button"
                                class="rowbtn"
                                (click)="openOverlapDetail(item.id)"
                              >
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

            <div class="ffare-modal-foot">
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
    .ffare-page {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .ffare-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .ffare-head h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h1);
      color: var(--color-ink);
    }
    .ffare-sub {
      margin: 4px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .ffare-head__actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .adm-filter--card {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--sp-md);
      padding: var(--sp-md) var(--sp-lg);
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
    }
    .ffare-field--picker {
      flex: 1 1 300px;
      min-width: 240px;
    }
    .ffare-field--select {
      flex: 0 1 240px;
      min-width: 200px;
    }
    .ffare-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
      overflow: hidden;
    }
    .ffare-card--overflow {
      overflow: visible;
    }
    .ffare-form-card {
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .ffare-form-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .ffare-form-card h2 {
      margin: 0;
      font-size: var(--text-h3);
      color: var(--color-ink);
    }
    .ffare-btn-ghost {
      padding: 5px 10px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-ink-muted);
      font-size: var(--text-caption);
      cursor: pointer;
    }
    .ffare-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 14px;
    }
    .ffare-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .ffare-field label {
      font-size: var(--text-caption);
      font-weight: 600;
      color: var(--color-ink-muted);
    }
    .ffare-field input,
    .ffare-field select {
      height: 42px;
      padding: 0 10px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-sm);
      background: var(--color-surface);
      color: var(--color-ink);
      font-size: var(--text-small);
    }
    .ffare-field select:disabled {
      background: var(--color-surface-alt);
      color: var(--color-ink-subtle);
      cursor: not-allowed;
    }
    .ffare-preview {
      margin-top: 14px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
      padding: 12px 16px;
      border-radius: var(--radius);
      background: var(--color-primary-soft);
    }
    @media (max-width: 640px) {
      .ffare-preview {
        grid-template-columns: 1fr;
      }
    }
    .ffare-preview__item {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ffare-preview__item span {
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
    }
    .ffare-preview__item strong {
      font-size: var(--text-h3);
      color: var(--color-primary);
    }
    .tabular {
      font-variant-numeric: tabular-nums;
    }
    .ffare-form-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 14px;
    }
    .ffare-pad {
      padding: 16px;
    }
    .ffare-skel {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ffare-table-wrap {
      overflow-x: auto;
    }
    .ffare-table {
      width: 100%;
      border-collapse: collapse;
      min-width: 880px;
    }
    .ffare-table th,
    .ffare-table td {
      padding: var(--sp-md) var(--sp-lg);
      text-align: left;
      border-bottom: 1px solid var(--color-border-soft);
      font-size: var(--text-small);
      vertical-align: middle;
    }
    .ffare-table th {
      font-size: var(--text-caption);
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--color-ink-muted);
      background: var(--color-surface-alt);
      border-bottom: 1px solid var(--color-border);
      white-space: nowrap;
    }
    .ffare-row {
      cursor: pointer;
      transition: background-color var(--dur-fast) var(--ease);
    }
    .ffare-table tbody tr:hover {
      background: var(--color-primary-soft);
    }
    .rowchev {
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--color-ink-subtle);
      opacity: 0;
      transition: opacity var(--dur-fast) var(--ease);
    }
    .ffare-row:hover .rowchev,
    .ffare-row:focus-visible .rowchev {
      opacity: 1;
      color: var(--color-primary);
    }
    .col-num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .col-actions {
      text-align: right;
    }
    .ffare-primary {
      font-weight: 600;
      color: var(--color-ink);
    }
    .ffare-flight-sub {
      margin-top: 2px;
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
    }
    .ffare-eff {
      display: flex;
      flex-direction: column;
      font-size: var(--text-caption);
      color: var(--color-ink-muted);
      white-space: nowrap;
    }
    .ffare-row-acts {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: var(--sp-xs);
      white-space: nowrap;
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
      transition:
        background-color var(--dur-fast) var(--ease),
        border-color var(--dur-fast) var(--ease),
        color var(--dur-fast) var(--ease);
    }
    .rowbtn:hover {
      background: var(--color-surface-alt);
      border-color: var(--color-primary-bright);
      color: var(--color-primary);
    }
    .rowbtn--danger {
      border-color: transparent;
      background: transparent;
      color: var(--color-primary);
    }
    .rowbtn--danger:hover {
      background: var(--color-danger-soft);
      border-color: transparent;
      color: var(--color-on-danger-soft);
    }
    .ffare-copy-modal {
      max-width: 520px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .ffare-overlap-modal {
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
      .ffare-field--picker,
      .ffare-field--select,
      .ffare-field--date {
        flex: 1 1 100%;
        min-width: 0;
        width: 100%;
      }
    }
    .ffare-overlap-sub {
      margin: 4px 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .ffare-overlap-cta {
      display: flex;
      justify-content: flex-start;
    }
    .ffare-table--compact {
      min-width: 560px;
    }
    .ffare-field--date {
      flex: 0 1 170px;
      min-width: 150px;
    }
    .ffare-field--clear {
      flex: 0 0 auto;
      justify-content: flex-end;
    }
    .ffare-modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .ffare-modal-head h2 {
      margin: 0;
      font-size: var(--text-h3);
      color: var(--color-ink);
    }
    .ffare-modal-close {
      border: 0;
      background: transparent;
      color: var(--color-ink-muted);
      cursor: pointer;
      display: inline-flex;
      padding: 4px;
      border-radius: var(--radius-sm);
    }
    .ffare-modal-close:hover {
      background: var(--color-surface-alt);
      color: var(--color-ink);
    }
    .ffare-modal-body {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .ffare-copy-preview {
      padding: 12px;
      border-radius: var(--radius);
      background: var(--color-surface-alt);
      border: 1px solid var(--color-border-soft);
      font-size: var(--text-small);
    }
    .ffare-copy-lbl {
      display: block;
      font-weight: 600;
      margin-bottom: 6px;
      color: var(--color-ink);
    }
    .ffare-copy-preview ul {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      color: var(--color-ink-muted);
    }
    .ffare-modal-foot {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class AdminFlightFares {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly flightService = inject(FlightAdminService);
  private readonly fareService = inject(FlightFareService);
  private readonly fareClassService = inject(FareClassService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly showForm = signal(false);
  protected readonly editingFareId = signal<number | null>(null);
  protected readonly rows = signal<FlightFare[]>([]);

  protected readonly page = signal(1);
  protected readonly size = signal(20);
  protected readonly totalItems = signal(0);
  protected readonly totalPages = signal(1);

  private readonly initialFlightQuery = this.route.snapshot.queryParamMap.get('flight_id');
  protected readonly filterFlightId = signal<number | null>(
    this.initialFlightQuery ? Number(this.initialFlightQuery) || null : null,
  );
  protected readonly filterFareClassId = signal('');
  protected readonly filterValidFrom = signal('');
  protected readonly filterValidTo = signal('');
  protected readonly hasActiveFilters = computed(
    () =>
      this.filterFlightId() !== null ||
      !!this.filterFareClassId() ||
      !!this.filterValidFrom() ||
      !!this.filterValidTo(),
  );

  protected readonly overlapModalOpen = signal(false);
  protected readonly overlapLoading = signal(false);
  protected readonly overlapRows = signal<FlightFare[]>([]);
  protected readonly overlapPage = signal(1);
  protected readonly overlapSize = signal(5);
  protected readonly overlapTotalItems = signal(0);
  protected readonly overlapTotalPages = signal(1);
  protected readonly hasOverlapConflict = signal(false);

  protected readonly formFlightId = signal<number | null>(null);
  protected readonly formFlightLabels = signal<Record<number, string>>({});
  protected readonly selectedFormFlight = signal<FlightRecord | null>(null);
  protected readonly formFareClassId = signal<number>(0);
  protected readonly formBaseFare = signal(1200000);
  protected readonly formTaxFee = signal(490000);
  protected readonly formEffectiveFrom = signal('2026-12-01T00:00');
  protected readonly formEffectiveTo = signal('');

  protected readonly copyModalOpen = signal(false);
  protected readonly copySourceFlightId = signal<number | null>(null);
  protected readonly copyTargetFlightId = signal<number | null>(null);
  protected readonly copySourceFares = signal<FlightFare[]>([]);
  protected readonly copyError = signal<string | null>(null);
  protected readonly copying = signal(false);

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
    this.load();
    const editIdParam = this.route.snapshot.queryParamMap.get('edit_id');
    const editId = editIdParam ? Number(editIdParam) : 0;
    if (editId > 0) {
      this.fareService.getById(editId).subscribe({
        next: (res) => {
          if (res.data) {
            this.startEdit(res.data);
          }
        },
        error: () => {
          // Bỏ qua nếu dòng giá không tồn tại
        },
      });
    } else if (
      this.route.snapshot.queryParamMap.get('open_new') === '1' &&
      this.filterFlightId()
    ) {
      this.openCreateForFlight(this.filterFlightId()!);
    }
  }

  protected goToDetail(id: number): void {
    void this.router.navigate(['/admin/flight-fares', id]);
  }

  protected goToCreate(): void {
    const flightId = this.filterFlightId();
    void this.router.navigate(
      ['/admin/flight-fares/new'],
      flightId ? { queryParams: { flight_id: flightId } } : undefined,
    );
  }

  protected onFilterFlightChange(flightId: number | null): void {
    this.filterFlightId.set(flightId);
    this.onFilterChange();
  }

  protected onFilterChange(): void {
    this.page.set(1);
    this.load();
  }

  protected clearFilters(): void {
    this.filterFlightId.set(null);
    this.filterFareClassId.set('');
    this.filterValidFrom.set('');
    this.filterValidTo.set('');
    void this.router.navigate([], { queryParams: {}, replaceUrl: true });
    this.onFilterChange();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.load();
  }

  protected onSizeChange(nextSize: number): void {
    this.size.set(nextSize);
    this.page.set(1);
    this.load();
  }

  protected openCopyModal(): void {
    this.copyError.set(null);
    this.copySourceFlightId.set(null);
    this.copyTargetFlightId.set(this.filterFlightId());
    this.copySourceFares.set([]);
    this.copyModalOpen.set(true);
  }

  protected closeCopyModal(): void {
    this.copyModalOpen.set(false);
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
    const targetId = this.copyTargetFlightId();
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
      this.closeCopyModal();
      this.filterFlightId.set(targetId);
      this.snackBar.open(`Đã sao chép ${okCount}/${fares.length} dòng giá`, 'Đóng', {
        duration: 3000,
      });
      this.load();
    });
  }

  protected toggleCreateForm(): void {
    if (this.showForm()) {
      this.closeForm();
      return;
    }
    const flightId = this.filterFlightId();
    if (flightId) {
      this.openCreateForFlight(flightId);
      return;
    }
    this.editingFareId.set(null);
    this.formError.set(null);
    this.hasOverlapConflict.set(false);
    this.formFlightId.set(null);
    this.selectedFormFlight.set(null);
    this.formFareClassId.set(this.allFareClasses()[0]?.id ?? 0);
    this.formBaseFare.set(1200000);
    this.formTaxFee.set(490000);
    this.formEffectiveFrom.set(this.nowLocalInput());
    this.formEffectiveTo.set('');
    this.showForm.set(true);
  }

  private openCreateForFlight(flightId: number): void {
    this.editingFareId.set(null);
    this.formError.set(null);
    this.hasOverlapConflict.set(false);
    this.formFlightId.set(flightId);
    this.selectedFormFlight.set(null);
    this.formBaseFare.set(1200000);
    this.formTaxFee.set(490000);
    this.formEffectiveFrom.set(this.nowLocalInput());
    this.formEffectiveTo.set('');
    this.showForm.set(true);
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
        if (f.scheduled_departure) {
          this.formEffectiveTo.set(f.scheduled_departure.slice(0, 16));
        }
      });
  }

  protected startEdit(row: FlightFare): void {
    void this.router.navigate(['/admin/flight-fares', row.id, 'edit']);
  }

  protected closeForm(): void {
    this.showForm.set(false);
    this.editingFareId.set(null);
    this.formError.set(null);
    this.hasOverlapConflict.set(false);
  }

  protected onFormFlightSelected(flight: FlightRecord | null): void {
    this.selectedFormFlight.set(flight);
    if (flight) {
      const matching = this.matchingFareClasses();
      if (matching.length > 0 && !matching.some((fc) => fc.id === this.formFareClassId())) {
        this.formFareClassId.set(matching[0].id);
      }
    }
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    if (
      this.filterValidFrom() &&
      this.filterValidTo() &&
      this.filterValidTo() < this.filterValidFrom()
    ) {
      this.loading.set(false);
      this.error.set('Ngày kết thúc khoảng lọc phải sau hoặc bằng ngày bắt đầu');
      return;
    }
    this.fareService
      .list({
        page: this.page(),
        size: this.size(),
        flight_id: this.filterFlightId() ?? undefined,
        fare_class_id: this.filterFareClassId() || undefined,
        valid_from: this.filterValidFrom() || undefined,
        valid_to: this.filterValidTo() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.rows.set(res.data.items);
          this.totalItems.set(res.data.pagination.total_items);
          this.totalPages.set(res.data.pagination.total_pages || 1);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message || 'Không tải được bảng giá chuyến bay');
          this.loading.set(false);
        },
      });
  }

  protected saveFare(): void {
    this.formError.set(null);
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
    const editId = this.editingFareId();
    const req$ =
      editId !== null ? this.fareService.update(editId, payload) : this.fareService.create(payload);

    req$.subscribe({
      next: (res) => {
        this.saving.set(false);
        this.closeForm();
        this.snackBar.open(
          res.message || (editId !== null ? 'Đã cập nhật bảng giá' : 'Đã thêm bảng giá mới'),
          'Đóng',
          { duration: 3000 },
        );
        this.load();
      },
      error: (err: Error) => {
        this.saving.set(false);
        const msg =
          err.message || (editId !== null ? 'Không thể cập nhật bảng giá' : 'Không thể tạo bảng giá');
        this.formError.set(msg);
        if (msg.toLowerCase().includes('chồng lấn') || msg.toLowerCase().includes('trùng')) {
          this.hasOverlapConflict.set(true);
          this.overlapPage.set(1);
          this.overlapModalOpen.set(true);
          this.loadOverlaps();
        } else {
          this.hasOverlapConflict.set(false);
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

  protected editOverlapFare(item: FlightFare): void {
    this.closeOverlapModal();
    this.startEdit(item);
  }

  protected openOverlapDetail(id: number): void {
    this.closeOverlapModal();
    void this.router.navigate(['/admin/flight-fares', id]);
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
        exclude_id: this.editingFareId(),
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

  protected confirmRemoveFare(row: FlightFare): void {
    const data: ConfirmDialogData = {
      title: `Xóa dòng giá ${row.fare_class_code}?`,
      message: `Chuyến bay ${row.flight_number} — ${row.fare_class_name} (${this.formatMoney(row.adult_price)}).`,
      confirmText: 'Xóa dòng giá',
      cancelText: 'Hủy',
      tone: 'warn',
    };
    this.dialog
      .open(ConfirmDialog, { data, panelClass: 'vf-confirm-panel' })
      .afterClosed()
      .subscribe((ok) => {
        if (!ok) return;
        this.fareService.remove(row.id).subscribe({
          next: () => {
            this.snackBar.open('Đã xóa dòng giá vé', 'Đóng', { duration: 2500 });
            this.load();
          },
          error: (err: Error) => {
            this.snackBar.open(err.message || 'Không thể xóa dòng giá', 'Đóng', {
              duration: 4000,
            });
          },
        });
      });
  }

  protected seatClassLabel(cls: SeatClass): string {
    return SEAT_CLASS_LABELS[cls] ?? cls;
  }

  protected formatMoney(val: number): string {
    return `${moneyFmt.format(val)}đ`;
  }

  protected formatDate(iso: string | null): string {
    if (!iso) return 'Ngay lập tức';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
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
}
