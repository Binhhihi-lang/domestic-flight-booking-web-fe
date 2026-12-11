import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { authInterceptor } from '@core/interceptors/auth.interceptor';
import { AuthService } from '@core/services/auth.service';
import { TokenService } from '@core/services/token.service';

describe('authInterceptor — Luồng Refresh Token tự động', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let tokenService: TokenService;
  let authService: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    tokenService = TestBed.inject(TokenService);
    authService = TestBed.inject(AuthService);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('tự động gọi /auth/refresh khi gặp 401 và retry request thành công với token mới', async () => {
    tokenService.setToken('expired-access');
    tokenService.setRefreshToken('valid-refresh');

    const resPromise = firstValueFrom(http.get<{ code: number; data: string }>('/api/bookings'));

    const firstReq = httpMock.expectOne('/api/bookings');
    expect(firstReq.request.headers.get('Authorization')).toBe('Bearer expired-access');
    firstReq.flush({ code: 1002, message: 'Token hết hạn' }, { status: 401, statusText: 'Unauthorized' });

    const refreshReq = httpMock.expectOne((r) => r.url.endsWith('/auth/refresh'));
    expect(refreshReq.request.method).toBe('POST');
    expect(refreshReq.request.headers.has('Authorization')).toBe(false);
    expect(refreshReq.request.body).toEqual({ refresh_token: 'valid-refresh' });
    refreshReq.flush({
      code: 1000,
      message: 'OK',
      data: {
        access_token: 'fresh-access',
        refresh_token: 'rotated-refresh',
        token_type: 'Bearer',
        expires_in: 3600,
        user: {
          id: 10,
          email: 'khach@vinafly.vn',
          full_name: 'Nguyễn Minh Anh',
          phone: null,
          avatar_url: null,
          status: 'ACTIVE',
          roles: ['CUSTOMER'],
          permissions: ['BOOKING_READ_SELF'],
        },
      },
    });

    const retriedReq = httpMock.expectOne('/api/bookings');
    expect(retriedReq.request.headers.get('Authorization')).toBe('Bearer fresh-access');
    retriedReq.flush({ code: 1000, data: 'ok' });

    const body = await resPromise;
    expect(body.data).toBe('ok');
    expect(tokenService.getToken()).toBe('fresh-access');
    expect(tokenService.getRefreshToken()).toBe('rotated-refresh');
  });

  it('2 request cùng gặp 401 chỉ gọi /auth/refresh đúng 1 lần rồi retry cả hai', async () => {
    tokenService.setToken('expired-access');
    tokenService.setRefreshToken('valid-refresh');

    const p1 = firstValueFrom(http.get<{ ok: number }>('/api/bookings/1'));
    const p2 = firstValueFrom(http.get<{ ok: number }>('/api/notifications/unread-count'));

    const req1 = httpMock.expectOne('/api/bookings/1');
    const req2 = httpMock.expectOne('/api/notifications/unread-count');

    req1.flush({ code: 1002 }, { status: 401, statusText: 'Unauthorized' });
    req2.flush({ code: 1002 }, { status: 401, statusText: 'Unauthorized' });

    const refreshReqs = httpMock.match((r) => r.url.endsWith('/auth/refresh'));
    expect(refreshReqs.length).toBe(1);

    refreshReqs[0].flush({
      code: 1000,
      message: 'OK',
      data: {
        access_token: 'new-access-99',
        refresh_token: 'new-refresh-99',
        token_type: 'Bearer',
        expires_in: 3600,
        user: {
          id: 10,
          email: 'khach@vinafly.vn',
          full_name: 'Nguyễn Minh Anh',
          phone: null,
          avatar_url: null,
          status: 'ACTIVE',
          roles: ['CUSTOMER'],
          permissions: [],
        },
      },
    });

    const retry1 = httpMock.expectOne('/api/bookings/1');
    const retry2 = httpMock.expectOne('/api/notifications/unread-count');
    expect(retry1.request.headers.get('Authorization')).toBe('Bearer new-access-99');
    expect(retry2.request.headers.get('Authorization')).toBe('Bearer new-access-99');

    retry1.flush({ ok: 1 });
    retry2.flush({ ok: 2 });

    expect(await p1).toEqual({ ok: 1 });
    expect(await p2).toEqual({ ok: 2 });
  });

  it('xóa phiên đăng nhập và buộc về /login khi refresh token thất bại', async () => {
    tokenService.setToken('expired-access');
    tokenService.setRefreshToken('revoked-refresh');
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const forceLogoutSpy = vi.spyOn(authService, 'forceLogout');

    const p = firstValueFrom(http.get('/api/bookings'));

    const req = httpMock.expectOne('/api/bookings');
    req.flush({ code: 1002 }, { status: 401, statusText: 'Unauthorized' });

    const refreshReq = httpMock.expectOne((r) => r.url.endsWith('/auth/refresh'));
    refreshReq.flush({ code: 1002, message: 'Phiên đăng nhập hết hạn' }, { status: 401, statusText: 'Unauthorized' });

    await expect(p).rejects.toThrow();
    expect(forceLogoutSpy).toHaveBeenCalled();
    expect(navSpy).toHaveBeenCalledWith(['/login'], expect.anything());
    expect(tokenService.getToken()).toBeNull();
    expect(tokenService.getRefreshToken()).toBeNull();
  });

  it('buộc đăng xuất ngay về /login khi nhận mã 1008 ACCOUNT_INACTIVE (không thử refresh)', async () => {
    tokenService.setToken('valid-access');
    tokenService.setRefreshToken('valid-refresh');
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const p = firstValueFrom(http.get('/api/profile'));
    const req = httpMock.expectOne('/api/profile');
    req.flush(
      { code: 1008, message: 'Tài khoản đã bị vô hiệu hóa' },
      { status: 403, statusText: 'Forbidden' },
    );

    await expect(p).rejects.toThrow('Tài khoản đã bị vô hiệu hóa');
    httpMock.expectNone((r) => r.url.endsWith('/auth/refresh'));
    expect(navSpy).toHaveBeenCalledWith(['/login'], expect.anything());
    expect(tokenService.getToken()).toBeNull();
  });
});
