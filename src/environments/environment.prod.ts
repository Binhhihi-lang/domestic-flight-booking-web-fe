export const environment = {
  production: true,
  /**
   * Dùng đường dẫn tương đối '/api' để Nginx trên VPS (hoặc trong container)
   * vừa phục vụ Frontend vừa proxy /api/* sang Backend (http://127.0.0.1:8089).
   * Cùng origin nên chạy trực tiếp bằng IP VPS (http://103.74.100.134) hay tên miền đều được.
   */
  apiBaseUrl: '/api',
  useMock: false,
  /** Production: KHÔNG hiện nút xác nhận thanh toán nhanh (Demo). */
  allowPaymentSimulation: false,
  /** Google OAuth 2.0 Client ID (Web application) cho môi trường production. */
  googleClientId: '971635717798-496fpf19ojoc66vrl3lmc476kn4cqjjo.apps.googleusercontent.com',
};
