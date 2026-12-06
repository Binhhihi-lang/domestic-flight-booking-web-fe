import { describe, expect, it } from 'vitest';
import { detectSnackKind } from './vf-snack-bar';

describe('detectSnackKind', () => {
  it('nhận diện lỗi', () => {
    expect(detectSnackKind('Không thể khóa ghế')).toBe('error');
    expect(detectSnackKind('Tải ảnh thất bại. Vui lòng thử lại.')).toBe('error');
    expect(detectSnackKind('Không hủy được đơn.')).toBe('error');
  });
  it('nhận diện cảnh báo', () => {
    expect(detectSnackKind('Ảnh đính kèm tối đa 5MB.')).toBe('warning');
    expect(detectSnackKind('Phụ thu không được âm')).toBe('warning');
  });
  it('nhận diện thành công', () => {
    expect(detectSnackKind('Đã khóa ghế A1')).toBe('success');
    expect(detectSnackKind('Đăng ký thành công. Chào mừng bạn!')).toBe('success');
  });
  it('mặc định là thông tin', () => {
    expect(detectSnackKind('Chuyển sang trân trọng')).toBe('info');
  });
});
