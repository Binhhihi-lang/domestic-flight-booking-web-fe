import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { catchError, of } from 'rxjs';
import { NotificationItem, NotificationType } from '@core/models/notification.model';
import { NotificationService } from '@core/services/notification.service';
import { formatVnDateTime } from '@core/utils/datetime';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ServerPager } from '@shared/components/server-pager/server-pager';
import { AppButton } from '@shared/ui/app-button/app-button';
import { SkeletonBlock } from '@shared/ui/skeleton-block/skeleton-block';

/**
 * Trang danh sách thông báo đầy đủ có lọc chưa đọc & phân trang (`/account/notifications` & `/admin/notifications`).
 */
@Component({
  selector: 'app-notification-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, EmptyState, ServerPager, AppButton, SkeletonBlock],
  template: `
    <section class="nl-page" [class.wrap]="isAdminArea()">
      <header class="nl-head">
        <div>
          <h1>Thông báo</h1>
          <p class="nl-sub">Theo dõi cập nhật đặt vé, thanh toán, thay đổi lịch bay và ưu đãi</p>
        </div>
        @if (notificationService.unreadCount() > 0) {
          <app-app-button
            variant="secondary"
            size="sm"
            data-testid="nl-mark-all"
            (clicked)="onMarkAllAsRead()"
          >
            <mat-icon aria-hidden="true">done_all</mat-icon>
            Đánh dấu tất cả đã đọc
          </app-app-button>
        }
      </header>

      <div class="nl-tabs" role="tablist" aria-label="Lọc thông báo">
        <button
          type="button"
          role="tab"
          class="nl-tab"
          data-testid="nl-tab-all"
          [class.is-active]="filterMode() === 'ALL'"
          [attr.aria-selected]="filterMode() === 'ALL'"
          (click)="setFilter('ALL')"
        >
          Tất cả
        </button>
        <button
          type="button"
          role="tab"
          class="nl-tab"
          data-testid="nl-tab-unread"
          [class.is-active]="filterMode() === 'UNREAD'"
          [attr.aria-selected]="filterMode() === 'UNREAD'"
          (click)="setFilter('UNREAD')"
        >
          Chưa đọc
          @if (notificationService.unreadCount() > 0) {
            <span class="nl-pill">{{ notificationService.unreadCount() }}</span>
          }
        </button>
      </div>

      <div class="nl-card">
        @if (loading()) {
          <div class="nl-pad">
            <app-skeleton-block height="56px" />
            <app-skeleton-block height="56px" />
            <app-skeleton-block height="56px" />
          </div>
        } @else if (items().length === 0) {
          <app-empty-state
            icon="notifications_none"
            [message]="filterMode() === 'UNREAD' ? 'Không có thông báo chưa đọc' : 'Chưa có thông báo nào'"
            hint="Các thông báo về chuyến bay, đơn đặt chỗ và ưu đãi sẽ hiển thị tại đây"
          />
        } @else {
          <ul class="nl-list" data-testid="nl-list">
            @for (item of items(); track item.id) {
              <li>
                <button
                  type="button"
                  class="nl-item"
                  [class.nl-item--unread]="!item.is_read"
                  data-testid="nl-item"
                  (click)="onSelect(item)"
                >
                  <span class="nl-icon" [attr.data-tone]="toneFor(item.type)" aria-hidden="true">
                    <mat-icon>{{ iconFor(item.type) }}</mat-icon>
                  </span>
                  <div class="nl-content">
                    <div class="nl-title-row">
                      <strong>{{ item.title }}</strong>
                      @if (!item.is_read) {
                        <span class="nl-dot" aria-label="Chưa đọc"></span>
                      }
                    </div>
                    <p class="nl-body">{{ item.body }}</p>
                    <span class="nl-time">{{ formatTime(item.created_at) }}</span>
                  </div>
                  @if (item.link_url) {
                    <mat-icon class="nl-chevron" aria-hidden="true">chevron_right</mat-icon>
                  }
                </button>
              </li>
            }
          </ul>

          <app-server-pager
            [page]="page()"
            [size]="size()"
            [totalItems]="totalItems()"
            [totalPages]="totalPages()"
            [pageSizeOptions]="[10, 20, 50]"
            noun="thông báo"
            (pageChange)="onPageChange($event)"
            (sizeChange)="onSizeChange($event)"
          />
        }
      </div>
    </section>
  `,
  styles: `
    .nl-page {
      display: flex;
      flex-direction: column;
      gap: var(--sp-lg);
    }
    .nl-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: var(--sp-md);
    }
    .nl-head h1 {
      margin: 0;
      font-family: var(--font-heading);
      font-size: var(--text-h1);
      color: var(--color-ink);
    }
    .nl-sub {
      margin: var(--sp-xs) 0 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
    }
    .nl-tabs {
      display: flex;
      gap: var(--sp-sm);
    }
    .nl-tab {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1px solid var(--color-border);
      background: var(--color-surface);
      color: var(--color-ink-muted);
      font-size: var(--text-small);
      font-weight: 600;
      cursor: pointer;
    }
    .nl-tab.is-active {
      background: var(--color-primary);
      border-color: var(--color-primary);
      color: var(--color-on-primary);
    }
    .nl-pill {
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--color-danger);
      color: var(--color-on-primary);
      font-size: 11px;
      font-weight: 700;
    }
    .nl-card {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-sm);
      overflow: hidden;
    }
    .nl-pad {
      padding: var(--sp-lg);
      display: flex;
      flex-direction: column;
      gap: var(--sp-sm);
    }
    .nl-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .nl-list li + li {
      border-top: 1px solid var(--color-border-soft);
    }
    .nl-item {
      width: 100%;
      border: 0;
      background: var(--color-surface);
      padding: var(--sp-md) var(--sp-lg);
      display: flex;
      align-items: flex-start;
      gap: var(--sp-md);
      text-align: left;
      cursor: pointer;
      font-family: inherit;
    }
    .nl-item:hover {
      background: var(--color-surface-alt);
    }
    .nl-item--unread {
      background: var(--color-primary-soft);
    }
    .nl-icon {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      background: var(--color-info-soft);
      color: var(--color-on-info-soft);
    }
    .nl-icon[data-tone='warning'] {
      background: var(--color-warning-soft);
      color: var(--color-on-warning-soft);
    }
    .nl-icon[data-tone='danger'] {
      background: var(--color-danger-soft);
      color: var(--color-on-danger-soft);
    }
    .nl-icon[data-tone='success'] {
      background: var(--color-success-soft);
      color: var(--color-on-success-soft);
    }
    .nl-content {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .nl-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .nl-title-row strong {
      font-size: var(--text-body);
      color: var(--color-ink);
    }
    .nl-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--color-primary-bright);
      flex-shrink: 0;
    }
    .nl-body {
      margin: 0;
      font-size: var(--text-small);
      color: var(--color-ink-muted);
      line-height: 1.45;
    }
    .nl-time {
      font-size: var(--text-caption);
      color: var(--color-ink-subtle);
    }
    .nl-chevron {
      color: var(--color-ink-subtle);
      align-self: center;
      flex-shrink: 0;
    }
  `,
})
export class NotificationListPage implements OnInit {
  protected readonly notificationService = inject(NotificationService);
  private readonly router = inject(Router);

  protected readonly isAdminArea = computed(() => this.router.url.startsWith('/admin'));
  protected readonly loading = signal(true);
  protected readonly filterMode = signal<'ALL' | 'UNREAD'>('ALL');
  protected readonly items = signal<NotificationItem[]>([]);
  protected readonly page = signal(1);
  protected readonly size = signal(10);
  protected readonly totalItems = signal(0);
  protected readonly totalPages = signal(1);

  ngOnInit(): void {
    this.load();
  }

  protected setFilter(mode: 'ALL' | 'UNREAD'): void {
    if (this.filterMode() === mode) return;
    this.filterMode.set(mode);
    this.page.set(1);
    this.load();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.load();
  }

  protected onSizeChange(nextSize: number): void {
    this.size.set(nextSize);
    this.page.set(1);
    this.load();
  }

  protected onSelect(item: NotificationItem): void {
    if (!item.is_read) {
      this.notificationService
        .markAsRead(item.id)
        .pipe(catchError(() => of(null)))
        .subscribe();
      this.items.update((list) =>
        list.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)),
      );
    }
    if (item.link_url) {
      this.router.navigateByUrl(item.link_url);
    }
  }

  protected onMarkAllAsRead(): void {
    this.notificationService
      .markAllAsRead()
      .pipe(catchError(() => of(null)))
      .subscribe(() => {
        if (this.filterMode() === 'UNREAD') {
          this.page.set(1);
          this.load();
        } else {
          this.items.update((list) => list.map((n) => ({ ...n, is_read: true })));
        }
      });
  }

  protected load(): void {
    this.loading.set(true);
    const unreadOnly = this.filterMode() === 'UNREAD' ? true : undefined;
    this.notificationService
      .loadNotifications(this.page(), this.size(), unreadOnly)
      .subscribe({
        next: (res) => {
          this.items.set(res?.data?.items ?? []);
          this.totalItems.set(res?.data?.pagination?.total_items ?? 0);
          this.totalPages.set(res?.data?.pagination?.total_pages || 1);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
        },
      });
  }

  protected iconFor(type: NotificationType): string {
    switch (type) {
      case 'FLIGHT_SCHEDULE_CHANGED':
        return 'schedule';
      case 'FLIGHT_DELAYED':
        return 'flight_takeoff';
      case 'FLIGHT_CANCELLED':
        return 'flight_land';
      case 'BOOKING_PAYMENT_EXPIRING':
        return 'hourglass_top';
      case 'BOOKING_CONFIRMED':
        return 'check_circle';
      case 'BOOKING_CANCELLED':
        return 'cancel';
      case 'ETICKET_ISSUED':
        return 'confirmation_number';
      case 'VOUCHER_ASSIGNED':
      case 'VOUCHER_EXPIRING':
        return 'redeem';
      case 'CHAT_MESSAGE':
        return 'chat';
      case 'CHAT_CONVERSATION_ASSIGNED':
        return 'assignment_ind';
      default:
        return 'notifications';
    }
  }

  protected toneFor(type: NotificationType): 'info' | 'warning' | 'danger' | 'success' {
    switch (type) {
      case 'FLIGHT_CANCELLED':
      case 'BOOKING_CANCELLED':
        return 'danger';
      case 'FLIGHT_DELAYED':
      case 'FLIGHT_SCHEDULE_CHANGED':
      case 'BOOKING_PAYMENT_EXPIRING':
      case 'VOUCHER_EXPIRING':
      case 'CHAT_CONVERSATION_ASSIGNED':
        return 'warning';
      case 'BOOKING_CONFIRMED':
      case 'ETICKET_ISSUED':
        return 'success';
      case 'CHAT_MESSAGE':
      default:
        return 'info';
    }
  }

  protected formatTime(iso: string): string {
    return formatVnDateTime(iso, { second: '2-digit' });
  }
}
