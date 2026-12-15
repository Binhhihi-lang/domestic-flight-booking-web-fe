import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, catchError, finalize, map, shareReplay, switchMap, throwError } from 'rxjs';
import { ApiCode, ApiResponse, FieldError } from '@core/models/api-response.model';
import { AuthService } from '@core/services/auth.service';
import { TokenService } from '@core/services/token.service';

/**
 * Gắn access token vào request và xử lý lỗi tập trung.
 *
 * - 401 (1002): nếu có `refresh_token` và không phải endpoint `/auth/*` công khai,
 *   tự động gọi `POST /api/auth/refresh` một lần (single-flight cho nhiều request song song)
 *   rồi retry request ban đầu với token mới; nếu refresh thất bại thì xóa phiên.
 * - Các mã lỗi khác: chuyển envelope của Backend thành `Error` với message
 *   hiển thị được, để component chỉ cần `error.message`.
 *
 * KHÔNG gắn token vào endpoint công khai của `/auth`: token cũ/còn rác trong
 * localStorage sẽ bị `BearerTokenAuthenticationFilter` giải mã thất bại và trả
 * 401 NGAY, chặn luôn chính request đăng nhập — kể cả khi endpoint đó permitAll.
 */
const PUBLIC_AUTH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/password-reset'];

let refreshInFlight$: Observable<string> | null = null;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const tokenService = inject(TokenService);
  const token = tokenService.getToken();
  const isPublicAuth = PUBLIC_AUTH_PATHS.some((path) => req.url.includes(path));

  const authorizedReq =
    token && !isPublicAuth ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(authorizedReq).pipe(
    catchError((error: HttpErrorResponse) => {
      const body = error.error as ApiResponse<unknown> | null;
      const isAccountInactive = body?.code === ApiCode.ACCOUNT_INACTIVE;
      const isUnauthorized = error.status === 401 || body?.code === ApiCode.UNAUTHENTICATED;

      // Tài khoản bị khóa/vô hiệu hóa → buộc đăng xuất ngay, không thử refresh.
      if (isAccountInactive && !isPublicAuth) {
        authService.forceLogout(extractMessage(error, body));
        return throwError(() => new Error(extractMessage(error, body)));
      }

      if (isUnauthorized && !isPublicAuth) {
        const refreshToken = tokenService.getRefreshToken();
        if (!refreshToken) {
          authService.forceLogout(extractMessage(error, body));
          return throwError(() => new Error(extractMessage(error, body)));
        }

        if (!refreshInFlight$) {
          refreshInFlight$ = authService.refreshToken().pipe(
            map((res) => res.data.access_token),
            catchError((refreshErr: HttpErrorResponse) => {
              const refreshBody = refreshErr.error as ApiResponse<unknown> | null;
              authService.forceLogout(extractMessage(refreshErr, refreshBody));
              return throwError(() => refreshErr);
            }),
            finalize(() => {
              refreshInFlight$ = null;
            }),
            shareReplay(1),
          );
        }

        return refreshInFlight$.pipe(
          switchMap((newToken) =>
            next(req.clone({ setHeaders: { Authorization: `Bearer ${newToken}` } })).pipe(
              catchError((retryErr: HttpErrorResponse) => {
                const retryBody = retryErr.error as ApiResponse<unknown> | null;
                if (
                  retryErr.status === 401 ||
                  retryBody?.code === ApiCode.UNAUTHENTICATED ||
                  retryBody?.code === ApiCode.ACCOUNT_INACTIVE
                ) {
                  authService.forceLogout(extractMessage(retryErr, retryBody));
                }
                return throwError(() => new Error(extractMessage(retryErr, retryBody)));
              }),
            ),
          ),
        );
      }

      if (isUnauthorized) {
        authService.clearSession();
      }

      return throwError(() => new Error(extractMessage(error, body)));
    }),
  );
};

/** Lấy thông điệp hiển thị được từ response lỗi (mục 1.3, 1.4). */
function extractMessage(error: HttpErrorResponse, body: ApiResponse<unknown> | null): string {
  if (body?.code === ApiCode.VALIDATION_ERROR && Array.isArray(body.data)) {
    return (body.data as FieldError[]).map((e) => e.message).join('\n');
  }
  if (body?.message) {
    return body.message;
  }
  if (error.status === 0) {
    return 'Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng.';
  }
  return 'Đã xảy ra lỗi. Vui lòng thử lại.';
}
