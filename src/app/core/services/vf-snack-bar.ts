import { Injectable } from '@angular/core';
import { MatSnackBar, MatSnackBarConfig, MatSnackBarRef, TextOnlySnackBar } from '@angular/material/snack-bar';

export type SnackKind = 'success' | 'error' | 'warning' | 'info';

// Dấu hiệu lỗi/cảnh báo/thành công trong câu thông báo tiếng Việt.
// Kiểm tra theo thứ tự: lỗi → cảnh báo → thành công → mặc định thông tin.
const ERROR_RE =
  /(không\s+(thể|thành công|hợp lệ|nhận được|hủy được|huỷ được|tìm thấy|đủ|tải|gửi|lưu|xóa|xoá|còn)|thất bại|\blỗi\b|sai\b|bị từ chối|hết hạn|quá hạn|vượt quá|hết ghế|đã có người)/i;
const WARNING_RE = /(vui lòng|chỉ hỗ trợ|tối đa|tối thiểu|không được|bắt buộc|cần )/i;
const SUCCESS_RE = /(^đã\s|thành công|chào mừng|sao chép|đã được|hoàn tất|cập nhật xong)/i;

/** Suy ra loại thông báo từ nội dung để chọn màu. */
export function detectSnackKind(message: string): SnackKind {
  const text = (message ?? '').trim();
  if (ERROR_RE.test(text)) return 'error';
  if (WARNING_RE.test(text)) return 'warning';
  if (SUCCESS_RE.test(text)) return 'success';
  return 'info';
}

/**
 * MatSnackBar có tự gắn panelClass `vf-snack--<loại>` để styles.css tô màu.
 * Thay thế MatSnackBar toàn cục (xem app.config.ts) nên hơn 90 chỗ gọi
 * `snackBar.open(...)` hiện có không cần sửa. Nếu nơi gọi tự truyền
 * `panelClass` thì giữ nguyên, không ghi đè.
 */
@Injectable()
export class VfSnackBar extends MatSnackBar {
  override open(
    message: string,
    action: string = '',
    config?: MatSnackBarConfig,
  ): MatSnackBarRef<TextOnlySnackBar> {
    const hasCustom = config?.panelClass !== undefined;
    const merged: MatSnackBarConfig = hasCustom
      ? { ...config }
      : { ...config, panelClass: ['vf-snack', `vf-snack--${detectSnackKind(message)}`] };
    return super.open(message, action, merged);
  }
}
