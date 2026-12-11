import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse, ListQuery, PageData } from '@core/models/api-response.model';
import { BaseCrudService } from '@core/services/base-crud.service';
import {
  AdminUser,
  AdminUserCreatePayload,
  AdminUserUpdatePayload,
  UserStatus,
} from '@core/models/auth.model';
import {
  Aircraft,
  AircraftSeat,
  NewsCategory,
  NewsItem,
  SeatMap,
  SeatType,
} from '@core/models/fleet-news.model';
import { Airport, City } from '@core/models/location.model';
import { Promotion, Voucher } from '@core/models/promotion.model';
import {
  BulkUserRolesPayload,
  CreateRolePayload,
  Permission,
  RbacAuditLog,
  RbacBulkResult,
  Role,
  RoleDetail,
  UpdateRolePayload,
} from '@core/models/rbac.model';
import { BaggageOption, FareClass, FareRule, PublicFareRule } from '@core/models/fare-baggage.model';
import {
  UserVoucher,
  UserVoucherStatus,
  VoucherStoreItem,
} from '@core/models/user-voucher.model';

/**
 * Service CRUD cho các module master data.
 *
 * Vì sao gom nhiều service nhỏ vào một file: mỗi lớp chỉ có một constructor
 * gọi `super('đường-dẫn')` — tách thành 8 file thì phải mở 8 chỗ để đối chiếu
 * đường dẫn với API v0.2. Một file giúp thấy ngay module nào trỏ vào đâu.
 */
@Injectable({ providedIn: 'root' })
export class CityService extends BaseCrudService<City> {
  constructor() {
    super('admin/cities');
  }
}

@Injectable({ providedIn: 'root' })
export class AirportService extends BaseCrudService<Airport> {
  constructor() {
    super('admin/airports');
  }

  /**
   * Backend trả `city` lồng và có thể không có `city_id` phẳng — chuẩn hóa
   * `city_id` để form sửa Sân bay điền đúng dropdown Thành phố.
   */
  override getById(id: number): Observable<ApiResponse<Airport>> {
    return super.getById(id).pipe(
      map((res) =>
        res.data
          ? {
              ...res,
              data: {
                ...res.data,
                city_id: res.data.city_id ?? res.data.city?.id,
              },
            }
          : res,
      ),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class PromotionService extends BaseCrudService<Promotion> {
  constructor() {
    super('admin/promotions');
  }
}

@Injectable({ providedIn: 'root' })
export class VoucherService extends BaseCrudService<Voucher> {
  constructor() {
    super('admin/vouchers');
  }

  /** Tặng voucher (ASSIGNED) cho danh sách người dùng. */
  assign(
    voucherId: number,
    userIds: number[],
  ): Observable<ApiResponse<{ assigned_count: number }>> {
    return this.http.post<ApiResponse<{ assigned_count: number }>>(
      `${this.baseUrl}/${voucherId}/assign`,
      { user_ids: userIds },
    );
  }
}

@Injectable({ providedIn: 'root' })
export class AircraftService extends BaseCrudService<Aircraft> {
  constructor() {
    super('admin/aircrafts');
  }
}

@Injectable({ providedIn: 'root' })
export class SeatTypeService extends BaseCrudService<SeatType> {
  constructor() {
    super('admin/seat-types');
  }
}

@Injectable({ providedIn: 'root' })
export class FareClassService extends BaseCrudService<FareClass> {
  constructor() {
    super('admin/fare-classes');
  }
}

@Injectable({ providedIn: 'root' })
export class FareRuleService extends BaseCrudService<FareRule> {
  constructor() {
    super('admin/fare-rules');
  }
}

@Injectable({ providedIn: 'root' })
export class BaggageOptionService extends BaseCrudService<BaggageOption> {
  constructor() {
    super('admin/baggage-options');
  }
}

@Injectable({ providedIn: 'root' })
export class NewsService extends BaseCrudService<NewsItem> {
  constructor() {
    super('admin/news');
  }
}

@Injectable({ providedIn: 'root' })
export class NewsCategoryService extends BaseCrudService<NewsCategory> {
  constructor() {
    super('admin/news-categories');
  }
}

/**
 * Vai trò và quyền — CHỈ ĐỌC.
 *
 * Vì sao vẫn kế thừa `BaseCrudService` dù không dùng create/update/remove:
 * `CrudPage` khai `service = input.required<BaseCrudService<T, P>>()`, nên service
 * đưa vào bắt buộc phải là lớp con của nó. Không gọi tới các method ghi ở đâu cả —
 * việc chặn ghi nằm ở `readonly: true` của `CrudConfig` (ẩn mọi nút thêm/sửa/xóa).
 *
 * Hai module này trả MẢNG TRẦN (BR-LIST-05) nên màn của chúng dùng `listAll()`
 * qua cờ `unpaginated: true`, không dùng `list()`.
 */
@Injectable({ providedIn: 'root' })
export class RoleService extends BaseCrudService<Role> {
  constructor() {
    super('admin/roles');
  }

  getDetail(id: number): Observable<ApiResponse<RoleDetail>> {
    return this.http.get<ApiResponse<RoleDetail>>(`${this.baseUrl}/${id}`);
  }

  createRole(payload: CreateRolePayload): Observable<ApiResponse<RoleDetail>> {
    return this.http.post<ApiResponse<RoleDetail>>(this.baseUrl, payload);
  }

  updateRole(id: number, payload: UpdateRolePayload): Observable<ApiResponse<RoleDetail>> {
    return this.http.put<ApiResponse<RoleDetail>>(`${this.baseUrl}/${id}`, payload);
  }

  deleteRole(id: number): Observable<ApiResponse<null>> {
    return this.http.delete<ApiResponse<null>>(`${this.baseUrl}/${id}`);
  }

  setPermissions(id: number, permissionIds: number[]): Observable<ApiResponse<RoleDetail>> {
    return this.http.put<ApiResponse<RoleDetail>>(`${this.baseUrl}/${id}/permissions`, {
      permission_ids: permissionIds,
    });
  }

  setStatus(id: number, isActive: boolean): Observable<ApiResponse<Role>> {
    return this.http.patch<ApiResponse<Role>>(`${this.baseUrl}/${id}/status`, {
      is_active: isActive,
    });
  }

  bulkSetStatus(ids: number[], isActive: boolean): Observable<ApiResponse<RbacBulkResult>> {
    return this.http.patch<ApiResponse<RbacBulkResult>>(`${this.baseUrl}/bulk/status`, {
      ids,
      is_active: isActive,
    });
  }

  listAuditLogs(query: ListQuery = {}): Observable<ApiResponse<PageData<RbacAuditLog>>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<ApiResponse<PageData<RbacAuditLog>>>(
      `${environment.apiBaseUrl}/admin/rbac-audit-logs`,
      { params },
    );
  }
}

@Injectable({ providedIn: 'root' })
export class PermissionService extends BaseCrudService<Permission> {
  constructor() {
    super('admin/permissions');
  }

  /**
   * Quyền có search/filter/sort theo BR-LIST-05 nhưng vẫn trả mảng trần.
   * Vì vậy cần bản có query — `listAll()` của lớp cha không nhận tham số.
   */
  searchAll(query: ListQuery = {}): Observable<ApiResponse<Permission[]>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<ApiResponse<Permission[]>>(this.baseUrl, { params });
  }

  setStatus(id: number, isActive: boolean): Observable<ApiResponse<Permission>> {
    return this.http.patch<ApiResponse<Permission>>(`${this.baseUrl}/${id}/status`, {
      is_active: isActive,
    });
  }

  bulkSetStatus(ids: number[], isActive: boolean): Observable<ApiResponse<RbacBulkResult>> {
    return this.http.patch<ApiResponse<RbacBulkResult>>(`${this.baseUrl}/bulk/status`, {
      ids,
      is_active: isActive,
    });
  }
}

/**
 * Người dùng (ADMIN) — API v0.2 mục 2.3 + V32 (nhiều role, khóa nhanh, bulk PATCH).
 */
@Injectable({ providedIn: 'root' })
export class UserService extends BaseCrudService<AdminUser, AdminUserUpdatePayload> {
  constructor() {
    super('admin/users');
  }

  override create(payload: AdminUserCreatePayload): Observable<ApiResponse<AdminUser>> {
    return this.http.post<ApiResponse<AdminUser>>(this.baseUrl, payload);
  }

  resetPassword(id: number): Observable<ApiResponse<{ temporary_password: string }>> {
    return this.http.post<ApiResponse<{ temporary_password: string }>>(
      `${this.baseUrl}/${id}/reset-password`,
      {},
    );
  }

  updateStatus(id: number, status: UserStatus): Observable<ApiResponse<AdminUser>> {
    return this.http.patch<ApiResponse<AdminUser>>(`${this.baseUrl}/${id}/status`, { status });
  }

  bulkUpdateStatus(ids: number[], status: UserStatus): Observable<ApiResponse<RbacBulkResult>> {
    return this.http.patch<ApiResponse<RbacBulkResult>>(`${this.baseUrl}/bulk/status`, { ids, status });
  }

  bulkAssignRoles(payload: BulkUserRolesPayload): Observable<ApiResponse<RbacBulkResult>> {
    return this.http.patch<ApiResponse<RbacBulkResult>>(`${this.baseUrl}/bulk/roles`, payload);
  }
}

/**
 * Sơ đồ ghế của máy bay — API v0.2 mục 2.6.
 *
 * Vì sao KHÔNG kế thừa `BaseCrudService`: sơ đồ ghế không CRUD từng ghế. Có
 * đúng hai thao tác — đọc cả sơ đồ, và lưu cả sơ đồ (Backend thay thế toàn bộ
 * trong một transaction). Không có endpoint tạo/sửa/xóa một ghế riêng lẻ.
 */
@Injectable({ providedIn: 'root' })
export class SeatMapService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/admin/aircrafts`;

  getMap(aircraftId: number): Observable<ApiResponse<SeatMap>> {
    return this.http
      .get<ApiResponse<SeatMap>>(`${this.baseUrl}/${aircraftId}/seat-map`)
      .pipe(map(withSeatTypeId));
  }

  /**
   * Gửi TOÀN BỘ danh sách ghế, không phải phần chênh lệch.
   *
   * Vì sao gửi cả sơ đồ thay vì diff: Backend thay thế trong một transaction nên
   * không có trạng thái trung gian — hoặc sơ đồ cũ còn nguyên, hoặc sơ đồ mới đã
   * đủ. Gửi diff thì phải tin client tính đúng phần chênh, mà sai một ô là lệch
   * cả sơ đồ.
   */
  saveMap(aircraftId: number, seats: AircraftSeat[]): Observable<ApiResponse<SeatMap>> {
    return this.http
      .put<ApiResponse<SeatMap>>(`${this.baseUrl}/${aircraftId}/seat-map`, { seats })
      .pipe(map(withSeatTypeId));
  }
}

/**
 * Backend trả `seat_type` lồng và KHÔNG có `seat_type_id` trần (API v0.4 mục
 * 2.6). Màn cấu hình và lưới ghế đọc `seat_type_id` để tra loại ghế, nên phải
 * bơm lại từ `seat_type.id` — thiếu bước này thì mọi ô rơi về màu mặc định và
 * legend rỗng.
 */
function withSeatTypeId(res: ApiResponse<SeatMap>): ApiResponse<SeatMap> {
  if (!res.data?.seats) {
    return res;
  }
  return {
    ...res,
    data: {
      ...res.data,
      seats: res.data.seats.map((s) => ({
        ...s,
        seat_type_id: s.seat_type?.id ?? s.seat_type_id,
      })),
    },
  };
}

/**
 * Ví voucher của khách — API v0.2 mục 2.8.
 *
 * Vì sao KHÔNG kế thừa `BaseCrudService`: ba endpoint này đều là góc nhìn của
 * CHÍNH khách (SELF), không phải CRUD theo id. Đặc biệt `claim` là hành động
 * nghiệp vụ có ràng buộc ở server (đếm lượt nhận, UNIQUE theo khách).
 */
@Injectable({ providedIn: 'root' })
export class UserVoucherService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}`;

  /**
   * Kho voucher: GLOBAL đang hiệu lực, còn lượt nhận.
   *
   * Trả MẢNG TRẦN, không phải `PageData`: BE `VoucherCustomerController` khai
   * `ApiResponse<List<VoucherStoreItem>>`. Kho là danh sách ngắn (chỉ GLOBAL đang
   * phát) nên BE không phân trang — đọc `data.items` sẽ ra `undefined`.
   */
  store(): Observable<ApiResponse<VoucherStoreItem[]>> {
    return this.http.get<ApiResponse<VoucherStoreItem[]>>(`${this.baseUrl}/voucher-store`);
  }

  /** Nhận một voucher GLOBAL vào ví. */
  claim(
    voucherId: number,
  ): Observable<ApiResponse<{ user_voucher_id: number; status: UserVoucherStatus }>> {
    return this.http.post<ApiResponse<{ user_voucher_id: number; status: UserVoucherStatus }>>(
      `${this.baseUrl}/vouchers/${voucherId}/claim`,
      {},
    );
  }

  /** Ví của khách đang đăng nhập. */
  myVouchers(
    query: { page?: number; size?: number; status?: string } = {},
  ): Observable<ApiResponse<PageData<UserVoucher>>> {
    return this.http.get<ApiResponse<PageData<UserVoucher>>>(`${this.baseUrl}/my-vouchers`, {
      params: new HttpParams({ fromObject: query as Record<string, string> }),
    });
  }

  /** Chi tiết một voucher trong ví của khách đang đăng nhập. */
  getById(id: number): Observable<ApiResponse<UserVoucher>> {
    return this.http.get<ApiResponse<UserVoucher>>(`${this.baseUrl}/my-vouchers/${id}`);
  }
}

/**
 * Quy định hoàn/đổi vé công khai — `GET /api/public/fare-rules`.
 * Hỗ trợ cả trường hợp Backend trả mảng trần hoặc `PageData`.
 */
@Injectable({ providedIn: 'root' })
export class PublicFareRuleService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/public/fare-rules`;

  list(airlineId?: number | null): Observable<ApiResponse<PublicFareRule[]>> {
    let params = new HttpParams();
    if (airlineId !== undefined && airlineId !== null) {
      params = params.set('airline_id', String(airlineId));
    }
    return this.http
      .get<ApiResponse<PublicFareRule[] | PageData<PublicFareRule>>>(this.baseUrl, { params })
      .pipe(
        map((res) => {
          const data = res.data;
          if (data && !Array.isArray(data) && 'items' in data) {
            return { ...res, data: data.items };
          }
          return { ...res, data: Array.isArray(data) ? data : [] };
        }),
      );
  }
}
