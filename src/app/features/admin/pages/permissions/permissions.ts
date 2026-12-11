import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Permission, RbacBulkResult } from '@core/models/rbac.model';
import { PermissionService } from '@core/services/catalog.service';
import { formatBulkMessage, summaryFromRbac } from '@core/utils/bulk-result';
import { AppButton } from '@shared/ui/app-button/app-button';
import { AppCard } from '@shared/ui/app-card/app-card';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { LoadingState } from '@shared/ui/loading-state/loading-state';
import { StatusBadge } from '@shared/ui/status-badge/status-badge';

/** Danh sách module để lọc — khớp 100% với `permissions.module` trong DB. */
const MODULES = [
  'AUTH', 'USER', 'RBAC', 'AIRLINE', 'CITY', 'AIRPORT', 'AIRCRAFT',
  'SEAT_TYPE', 'SEAT_CONFIG', 'FARE', 'FLIGHT', 'FLIGHT_FARE',
  'SEAT_INVENTORY', 'BAGGAGE', 'BOOKING', 'PASSENGER', 'PAYMENT',
  'ETICKET', 'PROMOTION', 'VOUCHER', 'NEWS', 'NEWS_CATEGORY',
  'DASHBOARD', 'NOTIFICATION', 'CHAT',
];

/**
 * RBAC-02 + V32: Quản trị danh mục quyền — lọc theo nhóm/từ khóa,
 * khóa/mở khóa quyền đơn lẻ (`PATCH /permissions/{id}/status`) và hàng loạt
 * (`PATCH /permissions/bulk/status`). Quyền hệ thống không bị khóa.
 */
@Component({
  selector: 'app-admin-permissions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    MatIconModule,
    AppButton,
    AppCard,
    EmptyState,
    LoadingState,
    StatusBadge,
  ],
  template: `
    <div class="wrap">
      <header class="page-h flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 class="m-0 text-xl font-bold text-[var(--color-ink)]">Quyền hạn</h1>
          <p class="m-0 mt-1 text-sm text-[var(--color-ink-muted)]">
            Tra cứu và khóa/mở khóa quyền hạn hệ thống (đơn lẻ hoặc chọn nhiều)
          </p>
        </div>
      </header>

      <!-- Thanh tìm kiếm & lọc -->
      <app-app-card class="block mb-4">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            <mat-icon class="text-[var(--color-ink-muted)] text-[18px]">search</mat-icon>
            <input
              type="text"
              class="w-full bg-transparent border-0 outline-none text-sm text-[var(--color-ink)]"
              placeholder="Tìm theo mã quyền hoặc mô tả"
              [ngModel]="keyword()"
              (ngModelChange)="keyword.set($event)"
              (keyup.enter)="loadPermissions()"
            />
          </div>

          <select
            class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-ink)]"
            aria-label="Lọc theo nhóm"
            [ngModel]="moduleFilter()"
            (ngModelChange)="moduleFilter.set($event); clearSelection(); loadPermissions()"
          >
            <option value="">Tất cả nhóm</option>
            @for (mod of modules; track mod) {
              <option [value]="mod">{{ mod }}</option>
            }
          </select>

          <select
            class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-ink)]"
            aria-label="Lọc theo trạng thái"
            [ngModel]="statusFilter()"
            (ngModelChange)="statusFilter.set($event); clearSelection()"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang bật</option>
            <option value="INACTIVE">Đã khóa</option>
          </select>

          <app-app-button variant="ghost" size="sm" (clicked)="loadPermissions()">
            <mat-icon>filter_list</mat-icon>
            Lọc
          </app-app-button>
        </div>
      </app-app-card>

      <!-- Thanh Bulk PATCH quyền -->
      @if (selectedCount() > 0) {
        <app-app-card class="block mb-4 border-l-4 border-[var(--color-primary)]">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
              <mat-icon class="text-[var(--color-primary)]">checklist</mat-icon>
              <span>Đã chọn {{ selectedCount() }} quyền</span>
              <button type="button" class="text-xs underline text-[var(--color-ink-muted)]" (click)="clearSelection()">
                Bỏ chọn
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <app-app-button variant="ghost" size="sm" [disabled]="busy()" (clicked)="bulkStatus(false)">
                <mat-icon>lock</mat-icon>
                Khóa đã chọn
              </app-app-button>
              <app-app-button variant="ghost" size="sm" [disabled]="busy()" (clicked)="bulkStatus(true)">
                <mat-icon>lock_open</mat-icon>
                Mở khóa đã chọn
              </app-app-button>
            </div>
          </div>
        </app-app-card>
      }

      <!-- Bảng quyền -->
      <app-app-card class="block">
        @if (loading()) {
          <app-loading-state />
        } @else if (visiblePermissions().length === 0) {
          <app-empty-state icon="vpn_key" message="Chưa có quyền" hint="" />
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="border-b border-[var(--color-border)] bg-[var(--color-surface-alt)] text-left text-xs font-semibold text-[var(--color-ink-muted)]">
                  <th class="p-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả quyền có thể khóa"
                      [checked]="allLockableSelected()"
                      [disabled]="lockablePermissions().length === 0"
                      (change)="toggleSelectAll()"
                    />
                  </th>
                  <th class="p-3">Mã quyền</th>
                  <th class="p-3">Nhóm</th>
                  <th class="p-3">Trạng thái</th>
                  <th class="p-3">Mô tả</th>
                  <th class="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                @for (p of visiblePermissions(); track p.id) {
                  <tr class="border-b border-[var(--color-border-soft)] hover:bg-[var(--color-surface-alt)]">
                    <td class="p-3">
                      <input
                        type="checkbox"
                        [disabled]="p.is_system === true"
                        [checked]="selectedIds().has(p.id)"
                        (change)="toggleSelect(p.id)"
                      />
                    </td>
                    <td class="p-3 font-mono text-xs font-semibold text-[var(--color-ink)]">
                      {{ p.permission_key }}
                      @if (p.is_system) {
                        <span class="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-sans">
                          Hệ thống
                        </span>
                      }
                    </td>
                    <td class="p-3 text-xs text-[var(--color-ink-muted)]">{{ p.module || '—' }}</td>
                    <td class="p-3">
                      <app-status-badge
                        [label]="p.is_active === false ? 'Đã khóa' : 'Đang bật'"
                        [tone]="p.is_active === false ? 'danger' : 'success'"
                      />
                    </td>
                    <td class="p-3 text-[var(--color-ink)]">{{ p.description || '—' }}</td>
                    <td class="p-3 text-right">
                      @if (!p.is_system) {
                        <button
                          type="button"
                          class="row-action"
                          [title]="p.is_active === false ? 'Mở khóa quyền' : 'Khóa quyền'"
                          [disabled]="busy()"
                          (click)="toggleStatus(p)"
                        >
                          <mat-icon>{{ p.is_active === false ? 'lock_open' : 'lock' }}</mat-icon>
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </app-app-card>
    </div>
  `,
})
export class AdminPermissions {
  private readonly service = inject(PermissionService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly modules = MODULES;
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly permissions = signal<Permission[]>([]);
  protected readonly keyword = signal('');
  protected readonly moduleFilter = signal('');
  protected readonly statusFilter = signal('');
  protected readonly selectedIds = signal<Set<number>>(new Set());

  protected readonly visiblePermissions = computed(() => {
    const status = this.statusFilter();
    if (!status) {
      return this.permissions();
    }
    const wantActive = status === 'ACTIVE';
    return this.permissions().filter((p) => (p.is_active !== false) === wantActive);
  });

  protected readonly lockablePermissions = computed(() =>
    this.visiblePermissions().filter((p) => !p.is_system),
  );
  protected readonly selectedCount = computed(() => this.selectedIds().size);
  protected readonly allLockableSelected = computed(() => {
    const list = this.lockablePermissions();
    const sel = this.selectedIds();
    return list.length > 0 && list.every((p) => sel.has(p.id));
  });

  constructor() {
    this.loadPermissions();
  }

  protected loadPermissions(): void {
    this.loading.set(true);
    this.service
      .searchAll({
        keyword: this.keyword().trim() || undefined,
        module: this.moduleFilter() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.permissions.set(res.data ?? []);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.notify(err.message);
          this.loading.set(false);
        },
      });
  }

  protected toggleSelect(id: number): void {
    const next = new Set(this.selectedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedIds.set(next);
  }

  protected toggleSelectAll(): void {
    const list = this.lockablePermissions();
    if (this.allLockableSelected()) {
      this.selectedIds.set(new Set());
    } else {
      this.selectedIds.set(new Set(list.map((p) => p.id)));
    }
  }

  protected clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  protected toggleStatus(permission: Permission): void {
    const nextActive = permission.is_active === false;
    this.busy.set(true);
    this.service.setStatus(permission.id, nextActive).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify(
          nextActive
            ? `Đã mở khóa quyền ${permission.permission_key}`
            : `Đã khóa quyền ${permission.permission_key}`,
        );
        this.loadPermissions();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected bulkStatus(isActive: boolean): void {
    const ids = Array.from(this.selectedIds());
    if (!ids.length) return;
    this.busy.set(true);
    this.service.bulkSetStatus(ids, isActive).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.notifyBulkResult(res.data, isActive ? 'mở khóa' : 'khóa');
        this.clearSelection();
        this.loadPermissions();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  private notifyBulkResult(result: RbacBulkResult, action: string): void {
    this.notify(
      formatBulkMessage(summaryFromRbac(result), {
        action,
        noun: 'quyền',
        nameOf: (id) => this.permissions().find((p) => p.id === id)?.permission_key,
      }),
    );
  }

  private notify(message: string): void {
    this.snackBar.open(message, 'Đóng', { duration: 4000 });
  }
}
