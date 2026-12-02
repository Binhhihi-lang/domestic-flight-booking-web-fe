import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { NotificationItem } from '@core/models/notification.model';
import { NotificationService } from '@core/services/notification.service';
import { NotificationListPage } from '@shared/pages/notifications/notification-list';

const ALL_ITEMS: NotificationItem[] = [
  {
    id: 101,
    type: 'FLIGHT_DELAYED',
    title: 'Chuyến bay 9G401_20260701 bị chậm chuyến',
    body: 'Lý do: Thời tiết xấu tại sân bay Nội Bài.',
    link_url: '/account/bookings/1049',
    is_read: false,
    read_at: null,
    created_at: new Date().toISOString(),
  },
  {
    id: 102,
    type: 'BOOKING_CONFIRMED',
    title: 'Đơn đặt vé DH1049 đã thanh toán thành công',
    body: 'Mã đặt chỗ PNR đã được kích hoạt.',
    link_url: '/account/bookings/1049',
    is_read: true,
    read_at: new Date().toISOString(),
    created_at: new Date(Date.now() - 3600_000).toISOString(),
  },
];

describe('NotificationListPage Component', () => {
  const unreadCountSig = signal(1);
  const mockNotificationService = {
    unreadCount: () => unreadCountSig(),
    loadNotifications: vi.fn((page: number, size: number, unreadOnly?: boolean) => {
      const filtered = unreadOnly ? ALL_ITEMS.filter((i) => !i.is_read) : ALL_ITEMS;
      return of({
        code: 1000,
        message: 'Thành công',
        data: {
          items: filtered,
          pagination: {
            page,
            size,
            total_items: unreadOnly ? filtered.length : 25,
            total_pages: unreadOnly ? 1 : 3,
          },
        },
      });
    }),
    markAsRead: vi.fn(() => of({ code: 1000, message: 'OK', data: ALL_ITEMS[0] })),
    markAllAsRead: vi.fn(() => {
      unreadCountSig.set(0);
      return of({ code: 1000, message: 'OK', data: null });
    }),
  };

  beforeEach(async () => {
    unreadCountSig.set(1);
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [NotificationListPage],
      providers: [
        provideRouter([]),
        { provide: NotificationService, useValue: mockNotificationService },
      ],
    }).compileComponents();
  });

  it('tải trang đầu tiên, hiển thị phân trang và chuyển bộ lọc Chưa đọc', async () => {
    const fixture = TestBed.createComponent(NotificationListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(mockNotificationService.loadNotifications).toHaveBeenCalledWith(1, 10, undefined);
    expect(el.querySelectorAll('[data-testid="nl-item"]').length).toBe(2);
    expect(el.querySelector('app-server-pager')).not.toBeNull();

    const unreadTab = el.querySelector('[data-testid="nl-tab-unread"]') as HTMLButtonElement;
    unreadTab.click();
    fixture.detectChanges();

    expect(mockNotificationService.loadNotifications).toHaveBeenCalledWith(1, 10, true);
    expect(el.querySelectorAll('[data-testid="nl-item"]').length).toBe(1);
  });

  it('bấm vào thông báo chưa đọc sẽ gọi markAsRead và điều hướng tới đúng link_url', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(NotificationListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const first = fixture.nativeElement.querySelector('[data-testid="nl-item"]') as HTMLButtonElement;
    first.click();
    fixture.detectChanges();

    expect(mockNotificationService.markAsRead).toHaveBeenCalledWith(101);
    expect(navSpy).toHaveBeenCalledWith('/account/bookings/1049');
  });
});
