import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '@core/services/auth.service';
import { TokenService } from '@core/services/token.service';

describe('AuthService — Đăng ký vào thẳng session & Đăng nhập Google', () => {
  let authService: AuthService;
  let tokenService: TokenService;
  let httpMock: HttpTestingController;

  const mockSession = {
    access_token: 'access-jwt-123',
    refresh_token: 'refresh-jwt-456',
    token_type: 'Bearer',
    expires_in: 3600,
    user: {
      id: 77,
      email: 'khach@vinafly.vn',
      full_name: 'Nguyễn Văn Mới',
      phone: null,
      avatar_url: null,
      status: 'ACTIVE' as const,
      roles: ['CUSTOMER' as const],
      permissions: ['BOOKING_READ_SELF'],
    },
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    authService = TestBed.inject(AuthService);
    tokenService = TestBed.inject(TokenService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('register() tự động lưu access_token, refresh_token và currentUser', async () => {
    const promise = firstValueFrom(
      authService.register({
        email: 'khach@vinafly.vn',
        password: 'Password@123',
        full_name: 'Nguyễn Văn Mới',
      }),
    );

    const req = httpMock.expectOne((r) => r.url.endsWith('/auth/register'));
    expect(req.request.method).toBe('POST');
    req.flush({ code: 1000, message: 'Đăng ký thành công', data: mockSession });

    const res = await promise;
    expect(res.data.access_token).toBe('access-jwt-123');
    expect(tokenService.getToken()).toBe('access-jwt-123');
    expect(tokenService.getRefreshToken()).toBe('refresh-jwt-456');
    expect(authService.isLoggedIn()).toBe(true);
    expect(authService.currentUser()?.email).toBe('khach@vinafly.vn');
  });

  it('loginWithGoogle() gửi id_token tới /auth/google và cập nhật session', async () => {
    const promise = firstValueFrom(authService.loginWithGoogle('google-id-token-xyz'));

    const req = httpMock.expectOne((r) => r.url.endsWith('/auth/google'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ id_token: 'google-id-token-xyz' });
    req.flush({ code: 1000, message: 'Đăng nhập Google thành công', data: mockSession });

    await promise;
    expect(tokenService.getToken()).toBe('access-jwt-123');
    expect(authService.isLoggedIn()).toBe(true);
  });
});
