/**
 * Tiện ích thời gian dùng chung.
 *
 * Backend chạy JVM ở UTC và serialize `LocalDateTime` **không kèm hậu tố múi giờ**
 * (ví dụ `2026-11-27T03:12:00`). Trình duyệt sẽ hiểu nhầm chuỗi đó là giờ địa phương,
 * gây lệch 7 giờ với người dùng Việt Nam. Các mốc tuyệt đối (thời điểm đặt vé, hạn
 * thanh toán, thông báo...) phải được hiểu là UTC rồi hiển thị theo giờ Việt Nam.
 *
 * Lưu ý: giờ khởi hành/hạ cánh là nhãn giờ địa phương (wall-clock) nên KHÔNG dùng
 * các hàm này — vẫn hiển thị nguyên văn như trước.
 */
export const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const HAS_ZONE = /[zZ]$|[+-]\d{2}:?\d{2}$/;

/** Chuỗi thời gian naive của backend được hiểu là UTC; chuỗi đã có múi giờ thì giữ nguyên. */
export function parseServerInstant(iso: string | null | undefined): Date {
  if (!iso) {
    return new Date(Number.NaN);
  }
  return new Date(HAS_ZONE.test(iso) ? iso : `${iso}Z`);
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
