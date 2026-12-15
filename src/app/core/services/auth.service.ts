import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, tap } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/models/api-response.model';
import {
  AuthenticatedUser,
  ChangePasswordRequest,
  LoginRequest,
  LoginResponse,
  PasswordResetConfirmRequest,
  PasswordResetResponse,
  RegisterRequest,
  UpdateProfileRequest,
  User,
} from '@core/models/auth.model';
import { ChatSocketService } from '@core/services/chat-socket.service';
import { TokenService } from '@core/services/token.service';

/**
 * Xác thực và hồ sơ người dùng — API Design v0.1 mục 2.1, 2.2.
 * Trạng thái đăng nhập giữ trong signal để template phản ứng tức thì.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly tokenService = inject(TokenService);
  private readonly chatSocket = inject(ChatSocketService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly baseUrl = `${environment.apiBaseUrl}`;
  private lastForceLogoutAt = 0;

  private readonly currentUserSignal = signal<AuthenticatedUser | null>(
    this.tokenService.getUser<AuthenticatedUser>(),
  );

  /** User đang đăng nhập, `null` nếu là GUEST. */
  readonly currentUser = this.currentUserSignal.asReadonly();

  readonly isLoggedIn = computed(() => this.currentUserSignal() !== null);

  readonly roles = computed(() => this.currentUserSignal()?.roles ?? []);

  readonly isAdmin = computed(() => this.roles().includes('ADMIN'));

  readonly isStaff = computed(() => this.roles().includes('STAFF') || this.isAdmin());

  /** Kiểm tra quyền theo permission_key — mục 1.5. */
  hasPermission(permissionKey: string): boolean {
    return this.currentUserSignal()?.permissions?.includes(permissionKey) ?? false;
  }

  register(payload: RegisterRequest): Observable<ApiResponse<LoginResponse>> {
    return this.http.post<ApiResponse<LoginResponse>>(`${this.baseUrl}/auth/register`, payload).pipe(
      tap((res) => {
        this.applySession(res.data);
      }),
    );
  }

  login(payload: LoginRequest): Observable<ApiResponse<LoginResponse>> {
    return this.http.post<ApiResponse<LoginResponse>>(`${this.baseUrl}/auth/login`, payload).pipe(
      tap((res) => {
        this.applySession(res.data);
      }),
    );
  }

  loginWithGoogle(idToken: string): Observable<ApiResponse<LoginResponse>> {
    return this.http
      .post<ApiResponse<LoginResponse>>(`${this.baseUrl}/auth/google`, { id_token: idToken })
      .pipe(
        tap((res) => {
          this.applySession(res.data);
        }),
      );
  }

  /** Làm mới cặp access/refresh token bằng `refresh_token` đang lưu. */
  refreshToken(): Observable<ApiResponse<LoginResponse>> {
    const refreshToken = this.tokenService.getRefreshToken() ?? '';
    return this.http
      .post<ApiResponse<LoginResponse>>(`${this.baseUrl}/auth/refresh`, {
        refresh_token: refreshToken,
      })
      .pipe(
        tap((res) => {
          this.applySession(res.data);
        }),
      );
  }

  private applySession(data: LoginResponse): void {
    this.tokenService.setToken(data.access_token);
    if (data.refresh_token) {
      this.tokenService.setRefreshToken(data.refresh_token);
    }
    this.tokenService.setUser(data.user);
    this.currentUserSignal.set(data.user);
  }

  logout(): Observable<ApiResponse<null>> {
    return this.http
      .post<ApiResponse<null>>(`${this.baseUrl}/auth/logout`, {})
      .pipe(tap(() => this.clearSession()));
  }

  /** Xóa phiên cục bộ (dùng khi logout hoặc khi token hết hạn — mục 1.5). */
  clearSession(): void {
    this.chatSocket.disconnect();
    this.tokenService.clear();
    this.currentUserSignal.set(null);
  }

  /**
   * Buộc đăng xuất và đưa ngay về trang `/login` khi tài khoản bị khóa/xóa,
   * vai trò/quyền bị thay đổi hoặc phiên bị thu hồi ở server.
   */
  forceLogout(message?: string): void {
    this.clearSession();
    const now = Date.now();
    const currentUrl = this.router.url || '';
    const onAuthPage =
      currentUrl.startsWith('/login') ||
      currentUrl.startsWith('/register') ||
      currentUrl.startsWith('/forgot-password');

    if (now - this.lastForceLogoutAt > 2000) {
      this.lastForceLogoutAt = now;
      this.snackBar.open(
        message || 'Phiên đăng nhập đã hết hạn hoặc phân quyền thay đổi. Vui lòng đăng nhập lại.',
        'Đóng',
        { duration: 4000 },
      );
    }

    if (!onAuthPage) {
      this.router.navigate(['/login'], {
        queryParams: currentUrl && currentUrl !== '/' ? { returnUrl: currentUrl } : undefined,
      });
    }
  }

  getProfile(): Observable<ApiResponse<User>> {
    return this.http.get<ApiResponse<User>>(`${this.baseUrl}/profile`);
  }

  updateProfile(payload: UpdateProfileRequest): Observable<ApiResponse<User>> {
    return this.http
      .put<ApiResponse<User>>(`${this.baseUrl}/profile`, payload)
      .pipe(tap((res) => this.patchCurrentUser(res.data)));
  }

  changePassword(payload: ChangePasswordRequest): Observable<ApiResponse<null>> {
    return this.http.post<ApiResponse<null>>(`${this.baseUrl}/auth/change-password`, payload);
  }

  /**
   * Yêu cầu đặt lại mật khẩu — LUÔN thành công với email bất kỳ (chống dò tài
   * khoản). `data.reset_token` chỉ có ở MVP để test; có thể null.
   */
  requestPasswordReset(email: string): Observable<ApiResponse<PasswordResetResponse>> {
    return this.http.post<ApiResponse<PasswordResetResponse>>(
      `${this.baseUrl}/auth/password-reset/request`,
      { email },
    );
  }

  confirmPasswordReset(payload: PasswordResetConfirmRequest): Observable<ApiResponse<null>> {
    return this.http.post<ApiResponse<null>>(
      `${this.baseUrl}/auth/password-reset/confirm`,
      payload,
    );
  }

  /** Cập nhật ngay một phần hồ sơ vào phiên hiện tại (vd. avatar vừa upload) để header đổi theo. */
  updateCurrentUser(patch: Partial<User>): void {
    const current = this.currentUserSignal();
    if (!current) {
      return;
    }
    const merged: AuthenticatedUser = { ...current, ...patch };
    this.tokenService.setUser(merged);
    this.currentUserSignal.set(merged);
  }

  private patchCurrentUser(user: User): void {
    this.updateCurrentUser(user);
  }
}
