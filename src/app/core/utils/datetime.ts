/**
 * Tiện ích thời gian dùng chung.
 *
 * Quy ước toàn hệ thống: mọi mốc thời gian tuyệt đối (thời điểm đặt vé, hạn
 * thanh toán, thông báo...) đều là giờ Việt Nam. Backend ép JVM chạy
 * `Asia/Ho_Chi_Minh` khi khởi động và serialize `LocalDateTime` **không kèm
 * hậu tố múi giờ** (ví dụ `2026-12-12T17:24:17`). Trình duyệt phải hiểu chuỗi
 * đó là UTC+7, nếu không sẽ bị lệch 7 giờ.
 *
 * Lưu ý: giờ khởi hành/hạ cánh là nhãn giờ địa phương (wall-clock) nên KHÔNG dùng
 * các hàm này — vẫn hiển thị nguyên văn như trước.
 */
export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const VN_OFFSET = '+07:00';
const HAS_ZONE = /[zZ]$|[+-]\d{2}:?\d{2}$/;

/** Chuỗi thời gian naive của backend được hiểu là giờ Việt Nam; chuỗi đã có múi giờ thì giữ nguyên. */
export function parseServerInstant(iso: string | null | undefined): Date {
  if (!iso) {
    return new Date(Number.NaN);
  }
  return new Date(HAS_ZONE.test(iso) ? iso : `${iso}${VN_OFFSET}`);
}

/** Định dạng ngày + giờ theo giờ Việt Nam. */
export function formatVnDateTime(
  iso: string | null | undefined,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const date = parseServerInstant(iso);
  if (Number.isNaN(date.getTime())) {
    return iso ?? '—';
  }
  return date.toLocaleString('vi-VN', {
    timeZone: VN_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  });
}

/** Định dạng thời điểm theo giờ Việt Nam, dùng trong dấu thời gian của chat. */
export function formatVnTime(iso: string | null | undefined): string {
  const date = parseServerInstant(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString('vi-VN', {
    timeZone: VN_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
  });
}
