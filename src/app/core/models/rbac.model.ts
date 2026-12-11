/**
 * Role, Permission & Audit Log — API quản trị RBAC (V32: multi-role, CRUD role,
 * khóa role/permission, bulk PATCH, nhật ký phân quyền).
 */

export interface Role {
  id: number;
  name: string;
  description: string | null;
  is_system?: boolean;
  is_active?: boolean;
}

export interface Permission {
  id: number;
  permission_key: string;
  description: string | null;
  module: string | null;
  is_active?: boolean;
  is_system?: boolean;
}

export interface RoleDetail extends Role {
  user_count: number;
  permissions: Permission[];
}

export interface CreateRolePayload {
  name: string;
  description?: string | null;
  permission_ids?: number[];
}

export interface UpdateRolePayload {
  name?: string | null;
  description?: string | null;
}

/** Kết quả bulk RIÊNG của RBAC: khác hợp đồng bulk master data (`succeeded`/`failed`). */
export interface RbacBulkResultItem {
  id: number;
  success: boolean;
  message: string;
}

export interface RbacBulkResult {
  total: number;
  success_count: number;
  failed_count: number;
  items: RbacBulkResultItem[];
}

export type BulkRoleMode = 'ADD' | 'REMOVE' | 'REPLACE';

export interface BulkUserRolesPayload {
  ids: number[];
  roles: string[];
  mode?: BulkRoleMode;
}

export interface RbacAuditLog {
  id: number;
  actor_id: number | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  detail: string | null;
  created_at: string;
}
