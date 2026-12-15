import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  Permission,
  RbacAuditLog,
  RbacBulkResult,
  Role,
  RoleDetail,
} from '@core/models/rbac.model';
import { PermissionService, RoleService } from '@core/services/catalog.service';
import { formatBulkMessage, summaryFromRbac } from '@core/utils/bulk-result';
import { AppButton } from '@shared/ui/app-button/app-button';
import { AppCard } from '@shared/ui/app-card/app-card';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { LoadingState } from '@shared/ui/loading-state/loading-state';
import { StatusBadge } from '@shared/ui/status-badge/status-badge';

/**
 * RBAC-01 + V32: Quản trị vai trò đầy đủ (CRUD vai trò, gán quyền theo nhóm module,
 * khóa/mở khóa vai trò đơn lẻ & bulk PATCH) kèm tab Nhật ký phân quyền.
 */
@Component({
  selector: 'app-admin-roles',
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
          <h1 class="m-0 text-xl font-bold text-[var(--color-ink)]">Vai trò & Phân quyền</h1>
          <p class="m-0 mt-1 text-sm text-[var(--color-ink-muted)]">
            Tạo vai trò tùy biến, gán quyền hạn theo nhóm chức năng, khóa/mở khóa và theo dõi nhật ký
          </p>
        </div>

        <div class="flex items-center gap-2">
          <app-app-button
            [variant]="activeTab() === 'roles' ? 'primary' : 'ghost'"
            size="sm"
            (clicked)="switchTab('roles')"
          >
            <mat-icon>admin_panel_settings</mat-icon>
            Danh sách vai trò
          </app-app-button>
          <app-app-button
            [variant]="activeTab() === 'audit' ? 'primary' : 'ghost'"
            size="sm"
            (clicked)="switchTab('audit')"
          >
            <mat-icon>history</mat-icon>
            Nhật ký phân quyền
          </app-app-button>
          @if (activeTab() === 'roles') {
            <app-app-button size="sm" (clicked)="openCreateForm()">
              <mat-icon>add</mat-icon>
              Tạo vai trò mới
            </app-app-button>
          }
        </div>
      </header>

      <!-- TAB 1: DANH SÁCH VAI TRÒ -->
      @if (activeTab() === 'roles') {
        <!-- Form tạo / sửa vai trò -->
        @if (formMode(); as mode) {
          <app-app-card [title]="mode === 'create' ? 'Tạo vai trò mới' : 'Chỉnh sửa vai trò'" class="block mb-4">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div class="flex flex-col gap-1">
                <label class="text-xs font-semibold text-[var(--color-ink-muted)]">
                  Mã vai trò <span class="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm font-mono uppercase"
                  placeholder="VD: TICKET_MANAGER"
                  [disabled]="mode === 'edit' && editingRoleIsSystem()"
                  [ngModel]="formName()"
                  (ngModelChange)="formName.set($event)"
                />
                <span class="text-xs text-[var(--color-ink-muted)]">
                  3–50 ký tự gồm chữ hoa A–Z, số 0–9 và dấu gạch dưới. Role hệ thống không đổi tên.
                </span>
              </div>

              <div class="flex flex-col gap-1">
                <label class="text-xs font-semibold text-[var(--color-ink-muted)]">Mô tả</label>
                <input
                  type="text"
                  class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
                  placeholder="Mô tả phạm vi nhiệm vụ của vai trò"
                  [ngModel]="formDesc()"
                  (ngModelChange)="formDesc.set($event)"
                />
              </div>
            </div>

            @if (mode === 'create') {
              <div class="mt-4 pt-3 border-t border-[var(--color-border-soft)]">
                <div class="flex items-center justify-between mb-2">
                  <span class="text-sm font-semibold text-[var(--color-ink)]">
                    Gán quyền ban đầu (đã chọn {{ formPermIds().size }} quyền)
                  </span>
                </div>
                <div class="max-h-72 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3 pr-1">
                  @for (group of groupedPermissions(); track group.module) {
                    <div class="p-3 rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-surface-alt)]">
                      <div class="text-xs font-bold text-[var(--color-primary)] mb-2">{{ group.module }}</div>
                      <div class="flex flex-col gap-1.5">
                        @for (p of group.items; track p.id) {
                          <label
                            class="flex items-start gap-2 text-xs cursor-pointer"
                            [class.opacity-50]="p.is_active === false"
                          >
                            <input
                              type="checkbox"
                              [disabled]="p.is_active === false"
                              [checked]="formPermIds().has(p.id)"
                              (change)="toggleFormPermission(p.id)"
                            />
                            <span>
                              <code class="font-semibold">{{ p.permission_key }}</code>
                              @if (p.description) {
                                <span class="text-[var(--color-ink-muted)]"> — {{ p.description }}</span>
                              }
                            </span>
                          </label>
                        }
                      </div>
                    </div>
                  }
                </div>
              </div>
            }

            <div class="flex items-center justify-end gap-2 mt-4">
              <app-app-button variant="ghost" size="sm" (clicked)="closeForm()">Hủy</app-app-button>
              <app-app-button size="sm" [disabled]="busy()" (clicked)="submitRoleForm()">
                {{ mode === 'create' ? 'Tạo vai trò' : 'Lưu thay đổi' }}
              </app-app-button>
            </div>
          </app-app-card>
        }

        <!-- Panel Phân quyền cho 1 vai trò -->
        @if (permRole(); as detail) {
          <app-app-card [title]="'Phân quyền cho vai trò: ' + detail.name" class="block mb-4">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-[var(--color-ink-muted)]">
              <span>
                Đang gán cho <strong>{{ detail.user_count }}</strong> người dùng • Đã chọn
                <strong>{{ permDraftIds().size }}</strong> quyền
              </span>
              @if (detail.name === 'ADMIN') {
                <span class="text-rose-600 font-semibold">Vai trò ADMIN bất biến — chỉ xem</span>
              }
            </div>

            <div class="max-h-96 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-3 pr-1">
              @for (group of groupedPermissions(); track group.module) {
                <div class="p-3 rounded-lg border border-[var(--color-border-soft)] bg-[var(--color-surface-alt)]">
                  <div class="text-xs font-bold text-[var(--color-primary)] mb-2">{{ group.module }}</div>
                  <div class="flex flex-col gap-1.5">
                    @for (p of group.items; track p.id) {
                      <label
                        class="flex items-start gap-2 text-xs cursor-pointer"
                        [class.opacity-50]="detail.name === 'ADMIN' || (p.is_active === false && !permDraftIds().has(p.id))"
                      >
                        <input
                          type="checkbox"
                          [disabled]="detail.name === 'ADMIN' || (p.is_active === false && !permDraftIds().has(p.id))"
                          [checked]="permDraftIds().has(p.id)"
                          (change)="togglePermDraft(p.id)"
                        />
                        <span>
                          <code class="font-semibold">{{ p.permission_key }}</code>
                          @if (p.is_active === false) {
                            <span class="text-rose-600"> (Đang khóa)</span>
                          }
                          @if (p.description) {
                            <span class="text-[var(--color-ink-muted)]"> — {{ p.description }}</span>
                          }
                        </span>
                      </label>
                    }
                  </div>
                </div>
              }
            </div>

            <div class="flex items-center justify-end gap-2 mt-4">
              <app-app-button variant="ghost" size="sm" (clicked)="permRole.set(null)">Đóng</app-app-button>
              @if (detail.name !== 'ADMIN') {
                <app-app-button size="sm" [disabled]="busy()" (clicked)="saveRolePermissions()">
                  Lưu phân quyền
                </app-app-button>
              }
            </div>
          </app-app-card>
        }

        <!-- Thanh Bulk PATCH vai trò -->
        @if (selectedCount() > 0) {
          <app-app-card class="block mb-4 border-l-4 border-[var(--color-primary)]">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
                <mat-icon class="text-[var(--color-primary)]">checklist</mat-icon>
                <span>Đã chọn {{ selectedCount() }} vai trò tùy biến</span>
                <button type="button" class="text-xs underline text-[var(--color-ink-muted)]" (click)="clearSelection()">
                  Bỏ chọn
                </button>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <app-app-button variant="ghost" size="sm" [disabled]="busy()" (clicked)="bulkRoleStatus(false)">
                  <mat-icon>lock</mat-icon>
                  Khóa đã chọn
                </app-app-button>
                <app-app-button variant="ghost" size="sm" [disabled]="busy()" (clicked)="bulkRoleStatus(true)">
                  <mat-icon>lock_open</mat-icon>
                  Mở khóa đã chọn
                </app-app-button>
              </div>
            </div>
          </app-app-card>
        }

        <!-- Bảng vai trò -->
        <app-app-card class="block">
          @if (loading()) {
            <app-loading-state />
          } @else if (roles().length === 0) {
            <app-empty-state icon="admin_panel_settings" message="Chưa có vai trò" hint="" />
          } @else {
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-sm">
                <thead>
                  <tr class="border-b border-[var(--color-border)] bg-[var(--color-surface-alt)] text-left text-xs font-semibold text-[var(--color-ink-muted)]">
                    <th class="p-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả vai trò tùy biến"
                        [checked]="allCustomSelected()"
                        [disabled]="customRoles().length === 0"
                        (change)="toggleSelectAll()"
                      />
                    </th>
                    <th class="p-3">Vai trò</th>
                    <th class="p-3">Loại</th>
                    <th class="p-3">Trạng thái</th>
                    <th class="p-3">Mô tả</th>
                    <th class="p-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of roles(); track r.id) {
                    <tr class="border-b border-[var(--color-border-soft)] hover:bg-[var(--color-surface-alt)]">
                      <td class="p-3">
                        <input
                          type="checkbox"
                          [disabled]="r.is_system === true"
                          [checked]="selectedIds().has(r.id)"
                          (change)="toggleSelect(r.id)"
                        />
                      </td>
                      <td class="p-3">
                        <app-status-badge
                          [label]="r.name"
                          [tone]="r.name === 'ADMIN' ? 'danger' : r.name === 'STAFF' ? 'info' : r.is_system ? 'neutral' : 'warning'"
                        />
                      </td>
                      <td class="p-3 text-xs text-[var(--color-ink-muted)]">
                        {{ r.is_system ? 'Hệ thống' : 'Tùy biến' }}
                      </td>
                      <td class="p-3">
                        <app-status-badge
                          [label]="r.is_active === false ? 'Đã khóa' : 'Hoạt động'"
                          [tone]="r.is_active === false ? 'danger' : 'success'"
                        />
                      </td>
                      <td class="p-3 text-[var(--color-ink)]">{{ r.description || '—' }}</td>
                      <td class="p-3">
                        <div class="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            class="row-action row-action--primary"
                            title="Quản lý quyền của vai trò"
                            (click)="openPermissions(r)"
                          >
                            <mat-icon>vpn_key</mat-icon>
                          </button>
                          <button
                            type="button"
                            class="row-action row-action--primary"
                            title="Sửa thông tin"
                            (click)="openEditForm(r)"
                          >
                            <mat-icon>edit</mat-icon>
                          </button>
                          @if (!r.is_system) {
                            <button
                              type="button"
                              class="row-action"
                              [title]="r.is_active === false ? 'Mở khóa vai trò' : 'Khóa vai trò'"
                              [disabled]="busy()"
                              (click)="toggleRoleStatus(r)"
                            >
                              <mat-icon>{{ r.is_active === false ? 'lock_open' : 'lock' }}</mat-icon>
                            </button>
                            <button
                              type="button"
                              class="row-action row-action--danger"
                              title="Xóa vai trò"
                              [disabled]="busy()"
                              (click)="deleteRole(r)"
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
          }
        </app-app-card>
      }

      <!-- TAB 2: NHẬT KÝ PHÂN QUYỀN -->
      @if (activeTab() === 'audit') {
        <app-app-card class="block mb-4">
          <div class="flex flex-wrap items-center gap-3">
            <select
              class="px-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm"
              [ngModel]="auditTargetType()"
              (ngModelChange)="auditTargetType.set($event); auditPage.set(1); loadAuditLogs()"
            >
              <option value="">Tất cả đối tượng</option>
              <option value="ROLE">ROLE</option>
              <option value="PERMISSION">PERMISSION</option>
              <option value="USER">USER</option>
            </select>
            <app-app-button variant="ghost" size="sm" (clicked)="loadAuditLogs()">
              <mat-icon>refresh</mat-icon>
              Tải lại
            </app-app-button>
          </div>
        </app-app-card>

        <app-app-card class="block">
          @if (auditLoading()) {
            <app-loading-state />
          } @else if (auditLogs().length === 0) {
            <app-empty-state icon="history" message="Chưa có nhật ký thay đổi phân quyền" hint="" />
          } @else {
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-sm">
                <thead>
                  <tr class="border-b border-[var(--color-border)] bg-[var(--color-surface-alt)] text-left text-xs font-semibold text-[var(--color-ink-muted)]">
                    <th class="p-3">Thời gian</th>
                    <th class="p-3">Người thực hiện</th>
                    <th class="p-3">Hành động</th>
                    <th class="p-3">Đối tượng</th>
                    <th class="p-3">Chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  @for (log of auditLogs(); track log.id) {
                    <tr class="border-b border-[var(--color-border-soft)]">
                      <td class="p-3 whitespace-nowrap text-xs text-[var(--color-ink-muted)]">
                        {{ formatDateTime(log.created_at) }}
                      </td>
                      <td class="p-3 font-mono text-xs">{{ log.actor_email || ('#' + log.actor_id) }}</td>
                      <td class="p-3">
                        <app-status-badge [label]="log.action" tone="info" />
                      </td>
                      <td class="p-3 text-xs font-mono">{{ log.target_type }} #{{ log.target_id }}</td>
                      <td class="p-3 text-xs text-[var(--color-ink-muted)] max-w-md break-words">
                        {{ log.detail || '—' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="flex items-center justify-between pt-4 text-sm text-[var(--color-ink-muted)]">
              <span>Trang {{ auditPage() }} / {{ auditTotalPages() }}</span>
              <div class="flex gap-2">
                <app-app-button variant="ghost" size="sm" [disabled]="auditPage() <= 1" (clicked)="goAuditPage(auditPage() - 1)">
                  Trước
                </app-app-button>
                <app-app-button variant="ghost" size="sm" [disabled]="auditPage() >= auditTotalPages()" (clicked)="goAuditPage(auditPage() + 1)">
                  Sau
                </app-app-button>
              </div>
            </div>
          }
        </app-app-card>
      }
    </div>
  `,
})
export class AdminRoles {
  private readonly roleService = inject(RoleService);
  private readonly permissionService = inject(PermissionService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly activeTab = signal<'roles' | 'audit'>('roles');
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly roles = signal<Role[]>([]);
  protected readonly allPermissions = signal<Permission[]>([]);

  // Form tạo / sửa role
  protected readonly formMode = signal<'create' | 'edit' | null>(null);
  protected readonly editingRoleId = signal<number | null>(null);
  protected readonly editingRoleIsSystem = signal(false);
  protected readonly formName = signal('');
  protected readonly formDesc = signal('');
  protected readonly formPermIds = signal<Set<number>>(new Set());

  // Panel phân quyền
  protected readonly permRole = signal<RoleDetail | null>(null);
  protected readonly permDraftIds = signal<Set<number>>(new Set());

  // Bulk selection
  protected readonly selectedIds = signal<Set<number>>(new Set());
  protected readonly customRoles = computed(() => this.roles().filter((r) => !r.is_system));
  protected readonly selectedCount = computed(() => this.selectedIds().size);
  protected readonly allCustomSelected = computed(() => {
    const list = this.customRoles();
    const sel = this.selectedIds();
    return list.length > 0 && list.every((r) => sel.has(r.id));
  });

  // Audit logs
  protected readonly auditLoading = signal(false);
  protected readonly auditLogs = signal<RbacAuditLog[]>([]);
  protected readonly auditPage = signal(1);
  protected readonly auditTotalPages = signal(1);
  protected readonly auditTargetType = signal('');

  protected readonly groupedPermissions = computed(() => {
    const map = new Map<string, Permission[]>();
    for (const p of this.allPermissions()) {
      const mod = p.module || 'OTHER';
      const arr = map.get(mod) ?? [];
      arr.push(p);
      map.set(mod, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([module, items]) => ({ module, items }));
  });

  constructor() {
    this.loadRoles();
    this.loadPermissions();
  }

  protected switchTab(tab: 'roles' | 'audit'): void {
    this.activeTab.set(tab);
    if (tab === 'audit') {
      this.loadAuditLogs();
    }
  }

  protected loadRoles(): void {
    this.loading.set(true);
    this.roleService.listAll().subscribe({
      next: (res) => {
        this.roles.set(res.data ?? []);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.notify(err.message);
        this.loading.set(false);
      },
    });
  }

  private loadPermissions(): void {
    this.permissionService.searchAll({}).subscribe({
      next: (res) => this.allPermissions.set(res.data ?? []),
      error: () => this.allPermissions.set([]),
    });
  }

  protected openCreateForm(): void {
    this.permRole.set(null);
    this.formMode.set('create');
    this.editingRoleId.set(null);
    this.editingRoleIsSystem.set(false);
    this.formName.set('');
    this.formDesc.set('');
    this.formPermIds.set(new Set());
  }

  protected openEditForm(role: Role): void {
    this.permRole.set(null);
    this.formMode.set('edit');
    this.editingRoleId.set(role.id);
    this.editingRoleIsSystem.set(Boolean(role.is_system));
    this.formName.set(role.name);
    this.formDesc.set(role.description ?? '');
  }

  protected closeForm(): void {
    this.formMode.set(null);
  }

  protected toggleFormPermission(id: number): void {
    const next = new Set(this.formPermIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.formPermIds.set(next);
  }

  protected submitRoleForm(): void {
    const mode = this.formMode();
    if (!mode) return;
    const name = this.formName().trim().toUpperCase();
    const desc = this.formDesc().trim();

    if (mode === 'create' && !/^[A-Z][A-Z0-9_]{2,49}$/.test(name)) {
      this.notify('Tên role phải 3–50 ký tự, chỉ gồm A–Z, 0–9, gạch dưới, bắt đầu bằng chữ.');
      return;
    }

    this.busy.set(true);
    const req$ =
      mode === 'create'
        ? this.roleService.createRole({
            name,
            description: desc || null,
            permission_ids: Array.from(this.formPermIds()),
          })
        : this.roleService.updateRole(this.editingRoleId()!, {
            name: this.editingRoleIsSystem() ? null : name,
            description: desc,
          });

    req$.subscribe({
      next: (res) => {
        this.busy.set(false);
        this.notify(res.message);
        this.closeForm();
        this.loadRoles();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected openPermissions(role: Role): void {
    this.closeForm();
    this.busy.set(true);
    this.roleService.getDetail(role.id).subscribe({
      next: (res) => {
        this.permRole.set(res.data);
        this.permDraftIds.set(new Set(res.data.permissions.map((p) => p.id)));
        this.busy.set(false);
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected togglePermDraft(id: number): void {
    const next = new Set(this.permDraftIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.permDraftIds.set(next);
  }

  protected saveRolePermissions(): void {
    const role = this.permRole();
    if (!role) return;
    this.busy.set(true);
    this.roleService.setPermissions(role.id, Array.from(this.permDraftIds())).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.permRole.set(res.data);
        this.notify(res.message);
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected toggleRoleStatus(role: Role): void {
    const nextActive = role.is_active === false;
    this.busy.set(true);
    this.roleService.setStatus(role.id, nextActive).subscribe({
      next: () => {
        this.busy.set(false);
        this.notify(nextActive ? `Đã mở khóa vai trò "${role.name}"` : `Đã khóa vai trò "${role.name}"`);
        this.loadRoles();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected deleteRole(role: Role): void {
    if (!confirm(`Bạn có chắc muốn xóa vai trò "${role.name}"?`)) return;
    this.busy.set(true);
    this.roleService.deleteRole(role.id).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.notify(res.message || 'Đã xóa vai trò');
        if (this.permRole()?.id === role.id) this.permRole.set(null);
        this.clearSelection();
        this.loadRoles();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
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
    const list = this.customRoles();
    if (this.allCustomSelected()) {
      this.selectedIds.set(new Set());
    } else {
      this.selectedIds.set(new Set(list.map((r) => r.id)));
    }
  }

  protected clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  protected bulkRoleStatus(isActive: boolean): void {
    const ids = Array.from(this.selectedIds());
    if (!ids.length) return;
    this.busy.set(true);
    this.roleService.bulkSetStatus(ids, isActive).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.notifyBulkResult(res.data, isActive ? 'mở khóa' : 'khóa');
        this.clearSelection();
        this.loadRoles();
      },
      error: (err: Error) => {
        this.busy.set(false);
        this.notify(err.message);
      },
    });
  }

  protected loadAuditLogs(): void {
    this.auditLoading.set(true);
    this.roleService
      .listAuditLogs({
        page: this.auditPage(),
        size: 15,
        target_type: this.auditTargetType() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.auditLogs.set(res.data.items);
          this.auditTotalPages.set(Math.max(1, res.data.pagination.total_pages));
          this.auditLoading.set(false);
        },
        error: (err: Error) => {
          this.auditLoading.set(false);
          this.notify(err.message);
        },
      });
  }

  protected goAuditPage(page: number): void {
    this.auditPage.set(page);
    this.loadAuditLogs();
  }

  protected formatDateTime(iso: string): string {
    return iso ? new Date(iso).toLocaleString('vi-VN') : '—';
  }

  private notifyBulkResult(result: RbacBulkResult, action: string): void {
    this.notify(
      formatBulkMessage(summaryFromRbac(result), {
        action,
        noun: 'vai trò',
        nameOf: (id) => this.roles().find((r) => r.id === id)?.name,
      }),
    );
  }

  private notify(message: string): void {
    this.snackBar.open(message, 'Đóng', { duration: 4000 });
  }
}
