export const environment = {
  production: false,
  /** Base path của Backend API — khớp tài liệu API Design v0.4 */
  apiBaseUrl: 'http://localhost:8080/api',
  /**
   * Kết nối trực tiếp API Backend thật (chỉ bật mock trong unit test Vitest).
   */
  useMock: false,
  /**
   * Hiện nút "Xác nhận thanh toán nhanh (Demo)" — chỉ bật ở máy dev.
   * Production phải false để không ai tự đánh dấu đơn đã thanh toán.
   */
  allowPaymentSimulation: true,
  /**
   * Google OAuth 2.0 Client ID (Web application) lấy từ Google Cloud Console.
   * Thay giá trị placeholder bên dưới bằng Client ID thật khi cấu hình.
   */
  googleClientId: '971635717798-496fpf19ojoc66vrl3lmc476kn4cqjjo.apps.googleusercontent.com',
};
