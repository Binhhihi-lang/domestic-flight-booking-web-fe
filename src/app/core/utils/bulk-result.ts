import { BulkResult as CrudBulkResult } from '@core/models/api-response.model';
import { RbacBulkResult } from '@core/models/rbac.model';

/**
 * Chuẩn hóa kết quả bulk từ hai hợp đồng API khác nhau về cùng một dạng tóm tắt:
 * - Master data: `{ succeeded: number[], failed: [{ id, code, message }] }`
 * - RBAC:        `{ total, success_count, failed_count, items: [{ id, success, message }] }`
 *
 * Nhờ vậy mọi màn hình hiển thị thông báo theo cùng một quy ước.
 */
export interface BulkSummaryFailure {
  id: number;
  message: string;
}

export interface BulkSummary {
  total: number;
  successCount: number;
  successIds: number[];
  failures: BulkSummaryFailure[];
}

export interface BulkMessageOptions {
  /** Động từ hành động, viết thường: "khóa", "mở khóa", "xuất bản", "xóa"... */
  action: string;
  /** Danh từ số nhiều: "vai trò", "người dùng", "quyền", "hãng hàng không"... */
  noun: string;
  /** Tra tên hiển thị để thông báo dễ đọc thay cho "#id". */
  nameOf?: (id: number) => string | null | undefined;
}

export function summaryFromRbac(result: RbacBulkResult): BulkSummary {
  const items = result.items ?? [];
  return {
    total: result.total,
    successCount: result.success_count,
    successIds: items.filter((item) => item.success).map((item) => item.id),
    failures: items
      .filter((item) => !item.success)
      .map((item) => ({ id: item.id, message: item.message })),
  };
}

export function summaryFromCrud(result: CrudBulkResult): BulkSummary {
  const succeeded = result.succeeded ?? [];
  const failed = result.failed ?? [];
  return {
    total: succeeded.length + failed.length,
    successCount: succeeded.length,
    successIds: succeeded,
    failures: failed.map((item) => ({ id: item.id, message: item.message })),
  };
}

/**
 * Câu thông báo thống nhất:
 * - 1 thành công:   Đã khóa vai trò "TICKET_MANAGER"
 * - 1 thất bại:     <đúng lý do backend trả về> (không kèm "Thành công 0/1")
 * - Toàn bộ thành công: Đã mở khóa 3/3 vai trò
 * - Thất bại một phần:  Đã khóa 2/3 vai trò. Không xử lý được 1: TICKET_MANAGER: ...
 * - Thất bại toàn bộ:   Không thể khóa vai trò nào. Chi tiết: ...
 */
export function formatBulkMessage(summary: BulkSummary, options: BulkMessageOptions): string {
  const { action, noun, nameOf } = options;
  const label = (id: number) => nameOf?.(id) || `#${id}`;

  if (summary.total === 0) {
    return `Đã ${action} ${noun}`;
  }

  if (summary.total === 1) {
    if (summary.failures.length === 1) {
      return summary.failures[0].message;
    }
    const name = nameOf?.(summary.successIds[0]);
    return name ? `Đã ${action} ${noun} "${name}"` : `Đã ${action} ${noun}`;
  }

  if (summary.failures.length === 0) {
    return `Đã ${action} ${summary.successCount}/${summary.total} ${noun}`;
  }

  const detail = summary.failures.map((item) => `${label(item.id)} — ${item.message}`).join('; ');

  if (summary.successCount === 0) {
    return `Không thể ${action} ${noun} nào. Chi tiết: ${detail}`;
  }
  return `Đã ${action} ${summary.successCount}/${summary.total} ${noun}. Không xử lý được ${summary.failures.length}: ${detail}`;
}
