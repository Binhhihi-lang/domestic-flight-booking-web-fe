import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AdminUser, UserStatus } from '@core/models/auth.model';
import { BulkRoleMode, RbacBulkResult, Role } from '@core/models/rbac.model';
import { AuthService } from '@core/services/auth.service';
import { RoleService, UserService } from '@core/services/catalog.service';
import { formatBulkMessage, summaryFromRbac } from '@core/utils/bulk-result';
import { AppButton } from '@shared/ui/app-button/app-button';
import { AppCard } from '@shared/ui/app-card/app-card';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { LoadingState } from '@shared/ui/loading-state/loading-state';
import { BadgeTone, StatusBadge } from '@shared/ui/status-badge/status-badge';

/**
 * USR-01→05 + RBAC V32: danh sách người dùng nhiều vai trò, khóa/mở khóa nhanh,
 * bulk PATCH trạng thái và bulk PATCH gán/gỡ/thay vai trò.
 */
@Component({
  selector: 'app-admin-users',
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
          <h1 class="m-0 text-xl font-bold text-[var(--color-ink)]">Người dùng</h1>
          <p class="m-0 mt-1 text-sm text-[var(--color-ink-muted)]">
            Quản lý tài khoản, nhiều vai trò, khóa/mở khóa và gán quyền hàng loạt
          </p>
        </div>
        <app-app-button (clicked)="goCreate()">
          <mat-icon>person_add</mat-icon>
          Thêm người dùng
        </app-app-button>
      </header>

      <!-- Thanh tìm kiếm & lọc -->
      <app-app-card class="block mb-4">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            <mat-icon class="text-[var(--color-ink-muted)] text-[18px]">search</mat-icon>
            <input
              type="text"
              class="w-full bg-transparent border-0 outline-none text-sm text-[var(--color-ink)]"
              placeholder="Tìm theo email, họ tên hoặc số điện thoại"
              [ngModel]="keyword()"
              (ngModelChange)="keyword.set($event)"
              (keyup.enter)="applyFilter()"
            />
          </div>

          <select
            class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-ink)]"
            aria-label="Lọc theo trạng thái"
            [ngModel]="statusFilter()"
            (ngModelChange)="statusFilter.set($event); applyFilter()"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="ACTIVE">Hoạt động</option>
            <option value="INACTIVE">Ngừng</option>
          </select>

          <select
            class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-ink)]"
            aria-label="Lọc theo vai trò"
            [ngModel]="roleFilter()"
            (ngModelChange)="roleFilter.set($event); applyFilter()"
          >
            <option value="">Tất cả vai trò</option>
            @for (r of roles(); track r.id) {
              <option [value]="r.name">{{ roleLabel(r.name) }}</option>
            }
          </select>

          <app-app-button variant="ghost" size="sm" (clicked)="applyFilter()">
            <mat-icon>filter_list</mat-icon>
            Lọc
          </app-app-button>
        </div>
      </app-app-card>

      <!-- Thanh Bulk PATCH khi có user được chọn -->
      @if (selectedCount() > 0) {
        <app-app-card class="block mb-4 border-l-4 border-[var(--color-primary)]">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
              <mat-icon class="text-[var(--color-primary)]">checklist</mat-icon>
              <span>Đã chọn {{ selectedCount() }} người dùng</span>
              <button
                type="button"
                class="text-xs underline text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                (click)="clearSelection()"
              >
                Bỏ chọn
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <app-app-button variant="ghost" size="sm" [disabled]="busy()" (clicked)="bulkStatus('INACTIVE')">
                <mat-icon>lock</mat-icon>
                Khóa đã chọn
              </app-app-button>
              <app-app-button variant="ghost" size="sm" [disabled]="busy()" (clicked)="bulkStatus('ACTIVE')">
                <mat-icon>lock_open</mat-icon>
                Mở khóa đã chọn
              </app-app-button>
              <app-app-button size="sm" [disabled]="busy()" (clicked)="toggleBulkRolePanel()">
                <mat-icon>admin_panel_settings</mat-icon>
                Gán vai trò hàng loạt
              </app-app-button>
            </div>
          </div>

          @if (bulkRoleOpen()) {
            <div class="mt-4 pt-3 border-t border-[var(--color-border-soft)] flex flex-col gap-3">
              <div class="flex flex-wrap items-center gap-3">
                <label class="text-xs font-semibold text-[var(--color-ink-muted)]">Chế độ:</label>
                <select
                  class="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                  [ngModel]="bulkRoleMode()"
                  (ngModelChange)="bulkRoleMode.set($event)"
                >
                  <option value="ADD">ADD — Thêm vào vai trò hiện có</option>
                  <option value="REMOVE">REMOVE — Gỡ bớt vai trò</option>
                  <option value="REPLACE">REPLACE — Thay toàn bộ vai trò</option>
                </select>
              </div>

              <div class="flex flex-wrap gap-2">
                @for (r of roles(); track r.id) {
                  <label
                    class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-alt)] text-sm cursor-pointer"
                    [class.opacity-50]="r.is_active === false && bulkRoleMode() !== 'REMOVE'"
                  >
                    <input
                      type="checkbox"
                      [checked]="bulkRoles().includes(r.name)"
                      [disabled]="r.is_active === false && bulkRoleMode() !== 'REMOVE'"
                      (change)="toggleBulkRole(r.name)"
                    />
                    <span class="font-medium">{{ r.name }}</span>
                  </label>
                }
              </div>

              <div class="flex items-center gap-2">
                <app-app-button
                  size="sm"
                  [disabled]="busy() || bulkRoles().length === 0"
                  (clicked)="submitBulkRoles()"
                >
                  Áp dụng cho {{ selectedCount() }} người dùng
                </app-app-button>
                <app-app-button variant="ghost" size="sm" (clicked)="bulkRoleOpen.set(false)">
                  Đóng
                </app-app-button>
              </div>
            </div>
          }
        </app-app-card>
      }

      <!-- Bảng người dùng -->
      <app-app-card class="block">
        @if (loading()) {
          <app-loading-state />
        } @else if (users().length === 0) {
          <app-empty-state
            icon="manage_accounts"
            message="Chưa có người dùng"
            hint="Thử đổi bộ lọc hoặc thêm tài khoản mới"
          />
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="border-b border-[var(--color-border)] bg-[var(--color-surface-alt)] text-left text-xs font-semibold text-[var(--color-ink-muted)]">
                  <th class="p-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả"
                      [checked]="allPageSelected()"
                      (change)="toggleSelectAll()"
                    />
                  </th>
                  <th class="p-3">Họ tên</th>
                  <th class="p-3">Email</th>
                  <th class="p-3">Điện thoại</th>
                  <th class="p-3">Vai trò</th>
                  <th class="p-3">Trạng thái</th>
                  <th class="p-3">Ngày tạo</th>
                  <th class="p-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                @for (u of users(); track u.id) {
                  <tr class="border-b border-[var(--color-border-soft)] hover:bg-[var(--color-surface-alt)] transition-colors">
                    <td class="p-3">
                      <input
                        type="checkbox"
                        [attr.aria-label]="'Chọn ' + u.full_name"
                        [checked]="isSelected(u.id)"
                        (change)="toggleSelect(u.id)"
                      />
                    </td>
                    <td class="p-3 font-medium text-[var(--color-ink)]">
                      <button
                        type="button"
                        class="text-left hover:underline text-[var(--color-primary)] font-semibold"
                        (click)="goDetail(u.id)"
                      >
                        {{ u.full_name }}
                      </button>
                    </td>
                    <td class="p-3 font-mono text-xs text-[var(--color-ink)]">{{ u.email }}</td>
                    <td class="p-3 text-[var(--color-ink-muted)]">{{ u.phone || '—' }}</td>
                    <td class="p-3">
                      <div class="flex flex-wrap gap-1">
                        @for (r of u.roles; track r) {
                          <app-status-badge [label]="roleLabel(r)" [tone]="roleTone(r)" />
                        }
                      </div>
                    </td>
                    <td class="p-3">
                      <app-status-badge
                        [label]="u.status === 'ACTIVE' ? 'Hoạt động' : 'Ngừng'"
                        [tone]="u.status === 'ACTIVE' ? 'success' : 'neutral'"
                      />
                    </td>
                    <td class="p-3 text-[var(--color-ink-muted)] whitespace-nowrap">
                      {{ formatDate(u.created_at) }}
                    </td>
                    <td class="p-3">
                      <div class="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          class="row-action"
                          [title]="u.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa tài khoản'"
                          [disabled]="busy() || u.id === currentUserId()"
                          (click)="toggleUserStatus(u)"
                        >
                          <mat-icon>{{ u.status === 'ACTIVE' ? 'lock' : 'lock_open' }}</mat-icon>
                        </button>
                        <button
                          type="button"
                          class="row-action row-action--primary"
                          title="Chỉnh sửa"
                          (click)="goEdit(u.id)"
                        >
                          <mat-icon>edit</mat-icon>
                        </button>
                        @if (!u.roles.includes('ADMIN')) {
                          <button
                            type="button"
                            class="row-action row-action--danger"
                            title="Ngừng sử dụng (xóa mềm)"
                            [disabled]="busy()"
                            (click)="softDelete(u)"
                          >
                            <mat-icon>delete_outline</mat-icon>
                          </button>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <!-- Phân trang -->
          <div class="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm text-[var(--color-ink-muted)]">
            <span>Tổng {{ totalItems() }} người dùng (Trang {{ page() }} / {{ totalPages() }})</span>
            <div class="flex items-center gap-2">
              <app-app-button variant="ghost" size="sm" [disabled]="page() <= 1" (clicked)="goPage(page() - 1)">
                Trước
              </app-app-button>
              <app-app-button variant="ghost" size="sm" [disabled]="page() >= totalPages()" (clicked)="goPage(page() + 1)">
                Sau
              </app-app-button>
            </div>
          </div>
        }
      </app-app-card>
    </div>
  `,
})
export class AdminUsers {
  private readonly service = inject(UserService);
  private readonly roleService = inject(RoleService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly roles = signal<Role[]>([]);
  protected readonly page = signal(1);
  protected readonly totalItems = signal(0);
  protected readonly totalPages = signal(1);

  protected readonly keyword = signal('');
  protected readonly statusFilter = signal('');
  protected readonly roleFilter = signal('');

  protected readonly selectedIds = signal<Set<number>>(new Set());
  protected readonly bulkRoleOpen = signal(false);
  protected readonly bulkRoleMode = signal<BulkRoleMode>('ADD');
  protected readonly bulkRoles = signal<string[]>([]);

  protected readonly currentUserId = computed(() => this.authService.currentUser()?.id ?? null);
  protected readonly selectedCount = computed(() => this.selectedIds().size);
  protected readonly allPageSelected = computed(() => {
    const items = this.users();
    const sel = this.selectedIds();
    return items.length > 0 && items.every((u) => sel.has(u.id));
  });

  constructor() {
    this.loadRoles();
    this.loadUsers();
  }

  private loadRoles(): void {
    this.roleService.listAll().subscribe({
      next: (res) => this.roles.set(res.data ?? []),
      error: () =>
        this.roles.set([
          { id: 1, name: 'ADMIN', description: null, is_system: true, is_active: true },
          { id: 2, name: 'STAFF', description: null, is_system: true, is_active: true },
          { id: 3, name: 'CUSTOMER', description: null, is_system: true, is_active: true },
        ]),
    });
  }

  protected loadUsers(): void {
    this.loading.set(true);
    this.service
      .list({
        page: this.page(),
        size: 10,
        keyword: this.keyword().trim() || undefined,
        status: this.statusFilter() || undefined,
        role: this.roleFilter() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.users.set(res.data.items);
          this.totalItems.set(res.data.pagination.total_items);
          this.totalPages.set(Math.max(1, res.data.pagination.total_pages));
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.notify(err.message);
          this.loading.set(false);
        },
      });
  }

  protected applyFilter(): void {
    this.page.set(1);
    this.clearSelection();
    this.loadUsers();
  }

  protected goPage(nextPage: number): void {
    this.page.set(nextPage);
    this.loadUsers();
  }

  protected isSelected(id: number): boolean {
    return this.selectedIds().has(id);
  }

  protected toggleSelect(id: number): void {
    const next = new Set(this.selectedIds());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.selectedIds.set(next);
  }

  protected toggleSelectAll(): void {
    const items = this.users();
    if (this.allPageSelected()) {
      const next = new Set(this.selectedIds());
      items.forEach((u) => next.delete(u.id));
      this.selectedIds.set(next);
    } else {
      const next = new Set(this.selectedIds());
      items.forEach((u) => next.add(u.id));
      this.selectedIds.set(next);
    }
  }

  protected clearSelection(): void {
    this.selectedIds.set(new Set());
    this.bulkRoleOpen.set(false);
  }

  protected toggleUserStatus(user: AdminUser): void {
    const nextStatus: UserStatus = user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    this.busy.set(true);
    this.service.updateStatus(user.id, nextStatus).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify(nextStatus === 'INACTIVE' ? `Đã khóa "${user.full_name}"` : `Đã mở khóa "${user.full_name}"`);
        this.loadUsers();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected softDelete(user: AdminUser): void {
    if (!confirm(`Bạn có chắc muốn xóa mềm "${user.full_name}"? Tài khoản sẽ không đăng nhập được nữa.`)) {
      return;
    }
    this.busy.set(true);
    this.service.remove(user.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.notify(res.message || 'Đã vô hiệu hóa người dùng');
        this.loadUsers();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected bulkStatus(status: UserStatus): void {
    const ids = Array.from(this.selectedIds());
    if (!ids.length) return;
    this.busy.set(true);
    this.service.bulkUpdateStatus(ids, status).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.notifyBulkResult(res.data, status === 'INACTIVE' ? 'khóa' : 'mở khóa');
        this.clearSelection();
        this.loadUsers();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected toggleBulkRolePanel(): void {
    this.bulkRoleOpen.set(!this.bulkRoleOpen());
  }

  protected toggleBulkRole(roleName: string): void {
    const cur = this.bulkRoles();
    this.bulkRoles.set(cur.includes(roleName) ? cur.filter((r) => r !== roleName) : [...cur, roleName]);
  }

  protected submitBulkRoles(): void {
    const ids = Array.from(this.selectedIds());
    if (!ids.length || !this.bulkRoles().length) return;
    const mode = this.bulkRoleMode();
    this.busy.set(true);
    this.service
      .bulkAssignRoles({
        ids,
        roles: this.bulkRoles(),
        mode,
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          this.notifyBulkResult(res.data, this.bulkRoleAction(mode));
          this.bulkRoles.set([]);
          this.clearSelection();
          this.loadUsers();
        },
        error: (err: Error) => {
          this.busy.set(false);
          this.notify(err.message);
        },
      });
  }

  protected goCreate(): void {
    this.router.navigate(['/admin/users/new']);
  }

  protected goDetail(id: number): void {
    this.router.navigate(['/admin/users', id]);
  }

  protected goEdit(id: number): void {
    this.router.navigate(['/admin/users', id, 'edit']);
  }

  protected roleLabel(name: string): string {
    if (name === 'ADMIN') return 'Quản trị';
    if (name === 'STAFF') return 'Nhân viên';
    if (name === 'CUSTOMER') return 'Khách hàng';
    return name;
  }

  protected roleTone(name: string): BadgeTone {
    if (name === 'ADMIN') return 'danger';
    if (name === 'STAFF') return 'info';
    if (name === 'CUSTOMER') return 'neutral';
    return 'warning';
  }

  protected formatDate(iso: string): string {
    return iso ? new Date(iso).toLocaleDateString('vi-VN') : '—';
  }

  private notifyBulkResult(result: RbacBulkResult, action: string): void {
    this.notify(
      formatBulkMessage(summaryFromRbac(result), {
        action,
        noun: 'người dùng',
        nameOf: (id) => this.users().find((u) => u.id === id)?.full_name,
      }),
    );
  }

  private bulkRoleAction(mode: BulkRoleMode): string {
    if (mode === 'REMOVE') return 'gỡ vai trò khỏi';
    if (mode === 'REPLACE') return 'thay vai trò cho';
    return 'gán thêm vai trò cho';
  }

  private notify(message: string): void {
    this.snackBar.open(message, 'Đóng', { duration: 4000 });
  }
}
