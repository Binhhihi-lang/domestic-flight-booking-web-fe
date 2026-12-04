import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { BookingSummary } from '@core/models/booking.model';
import {
  ChatBookingSummary,
  ChatConversation,
  ChatEventMessage,
  ChatMessage,
  ChatPresence,
} from '@core/models/chat.model';
import { formatVnTime, parseServerInstant, VN_TIME_ZONE } from '@core/utils/datetime';
import { AuthService } from '@core/services/auth.service';
import { BookingFlowService } from '@core/services/booking-flow.service';
import { ChatApiService } from '@core/services/chat-api.service';
import { ChatSocketService } from '@core/services/chat-socket.service';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const moneyFmt = new Intl.NumberFormat('vi-VN');

/**
 * Floating Chat Widget gắn ở góc dưới phải layout khách hàng.
 * Chỉ hiển thị khi người dùng đã đăng nhập với vai trò `CUSTOMER`.
 * Hỗ trợ: chat chữ realtime, typing indicator, read receipt, badge chưa đọc,
 * gửi ảnh đính kèm và chọn nhanh đơn đặt vé (`BOOKING_CARD`).
 */
@Component({
  selector: 'app-customer-chat-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  templateUrl: './customer-chat-widget.html',
  styleUrl: './customer-chat-widget.css',
})
export class CustomerChatWidget implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly bookingFlow = inject(BookingFlowService);
  private readonly chatApi = inject(ChatApiService);
  protected readonly chatSocket = inject(ChatSocketService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });

  private readonly messagesContainer = viewChild<ElementRef<HTMLDivElement>>('messagesContainer');
  private readonly composerInput = viewChild<ElementRef<HTMLTextAreaElement>>('composerInput');

  protected readonly isCustomer = computed(
    () => this.authService.isLoggedIn() && this.authService.roles().includes('CUSTOMER'),
  );
  protected readonly currentUserId = computed(() => this.authService.currentUser()?.id ?? null);

  protected readonly isOpen = signal(false);
  protected readonly loading = signal(false);
  protected readonly historyOpen = signal(false);
  protected readonly historyLoading = signal(false);
  protected readonly historyLoadingMore = signal(false);
  protected readonly historyError = signal(false);
  protected readonly historyConversations = signal<ChatConversation[]>([]);
  protected readonly historyPage = signal(1);
  protected readonly historyTotalPages = signal(1);
  protected readonly sending = signal(false);
  protected readonly uploading = signal(false);
  protected readonly conversation = signal<ChatConversation | null>(null);
  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly replyingTo = signal<ChatMessage | null>(null);
  protected readonly draftText = signal('');
  protected readonly unreadCount = signal(0);
  protected readonly typingActorName = signal<string | null>(null);

  protected readonly bookingPickerOpen = signal(false);
  protected readonly loadingBookings = signal(false);
  protected readonly myBookings = signal<BookingSummary[]>([]);
  protected readonly previewImageUrl = signal<string | null>(null);

  protected readonly supportOnline = signal(false);
  protected readonly onlineStaffCount = signal(0);
  protected readonly presenceLoaded = signal(false);

  protected readonly presenceLabel = computed(() => {
    if (!this.presenceLoaded()) {
      return 'Đang kiểm tra trạng thái trực tuyến...';
    }
    if (this.supportOnline()) {
      const count = this.onlineStaffCount();
      return count > 0
        ? `Nhân viên hỗ trợ đang trực tuyến (${count})`
        : 'Nhân viên hỗ trợ đang trực tuyến';
    }
    return 'Hiện ngoài giờ trực — để lại tin nhắn, chúng tôi sẽ phản hồi sớm';
  });

  protected readonly headerSubtitle = computed(() => {
    const conv = this.conversation();
    if (!conv) {
      return 'Hỗ trợ đặt vé & hành trình nội địa';
    }
    if (conv.status === 'CLOSED') {
      return 'Hội thoại đã kết thúc';
    }
    if (conv.status === 'OPEN' && conv.assigned_staff_name) {
      return `Đang hỗ trợ: ${conv.assigned_staff_name}`;
    }
    return 'Đang chờ nhân viên tiếp nhận...';
  });

  protected readonly lastOwnMessageId = computed(() => {
    const list = this.messages();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (this.isOwnMessage(list[i])) {
        return list[i].id;
      }
    }
    return null;
  });

  protected readonly canSend = computed(() => {
    const conv = this.conversation();
    return Boolean(
      conv &&
        conv.status !== 'CLOSED' &&
        this.draftText().trim().length > 0 &&
        !this.sending() &&
        !this.uploading(),
    );
  });

  private convSubscription: Subscription | null = null;
  private presenceSubscription: Subscription | null = null;
  private queryParamSubscription: Subscription | null = null;
  private remoteTypingTimer: ReturnType<typeof setTimeout> | null = null;
  private localTypingStopTimer: ReturnType<typeof setTimeout> | null = null;
  private scrollRafId: number | null = null;
  private isLocalTyping = false;
  private preloadedForUserId: number | null = null;
  private lastReconnectCount = 0;
  private readonly pendingDeepLink = signal<number | 'active' | null>(null);

  constructor() {
    if (this.route) {
      this.queryParamSubscription = this.route.queryParamMap.subscribe((params) => {
        const openChat = params.get('openChat');
        if (openChat === '1' || openChat === 'true') {
          const rawId = params.get('conversationId');
          const convId = rawId ? Number(rawId) : NaN;
          this.pendingDeepLink.set(Number.isInteger(convId) && convId > 0 ? convId : 'active');
        }
      });
    }

    effect(() => {
      const customer = this.isCustomer();
      const uid = this.currentUserId();
      if (!customer) {
        this.cleanupRealtime();
        this.preloadedForUserId = null;
        this.isOpen.set(false);
        this.conversation.set(null);
        this.messages.set([]);
        this.replyingTo.set(null);
        this.unreadCount.set(0);
        this.typingActorName.set(null);
        this.bookingPickerOpen.set(false);
        this.previewImageUrl.set(null);
        this.supportOnline.set(false);
        this.onlineStaffCount.set(0);
        this.presenceLoaded.set(false);
        return;
      }

      if (uid && this.preloadedForUserId !== uid) {
        this.preloadedForUserId = uid;
        this.preloadActiveConversation();
        this.loadPresence();
        this.subscribePresence();
      }
    });

    effect(() => {
      const target = this.pendingDeepLink();
      if (target !== null && this.isCustomer()) {
        this.pendingDeepLink.set(null);
        this.openFromDeepLink(target);
      }
    });

    effect(() => {
      const count = this.chatSocket.reconnectedCount();
      if (count > 0 && count !== this.lastReconnectCount) {
        this.lastReconnectCount = count;
        this.syncAfterReconnect();
      }
    });

    effect(() => {
      const open = this.isOpen();
      const history = this.historyOpen();
      const msgCount = this.messages().length;
      const typing = this.typingActorName();
      if (open && !history && (msgCount > 0 || typing)) {
        this.scrollToBottom();
      }
    });
  }

  protected toggleWidget(): void {
    const nextOpen = !this.isOpen();
    this.isOpen.set(nextOpen);
    if (nextOpen) {
      this.chatSocket.connect();
      const conv = this.conversation();
      if (!conv) {
        this.ensureActiveConversation();
      } else {
        if (this.messages().length === 0) {
          this.loadMessages(conv.id);
        } else {
          this.markConversationRead(conv.id);
          this.scrollToBottom();
        }
      }
    } else {
      this.bookingPickerOpen.set(false);
      this.stopLocalTyping();
    }
  }

  protected closeWidget(): void {
    this.isOpen.set(false);
    this.bookingPickerOpen.set(false);
    this.stopLocalTyping();
  }

  protected toggleHistory(): void {
    const showHistory = !this.historyOpen();
    this.historyOpen.set(showHistory);
    if (showHistory) {
      this.loadConversationHistory(1);
    }
  }

  protected loadMoreHistory(): void {
    if (this.historyPage() < this.historyTotalPages() && !this.historyLoadingMore()) {
      this.loadConversationHistory(this.historyPage() + 1, true);
    }
  }

  protected retryHistory(): void {
    this.loadConversationHistory(1);
  }

  protected selectConversation(conversation: ChatConversation): void {
    this.historyOpen.set(false);
    this.bookingPickerOpen.set(false);
    this.typingActorName.set(null);
    this.replyingTo.set(null);
    this.conversation.set(conversation);
    this.messages.set([]);
    this.unreadCount.set(Math.max(0, conversation.unread_customer_count ?? 0));
    this.subscribeToConversation(conversation.id);
    this.loadMessages(conversation.id);
  }

  protected startNewConversation(): void {
    this.historyOpen.set(false);
    this.replyingTo.set(null);
    this.conversation.set(null);
    this.messages.set([]);
    this.unreadCount.set(0);
    this.ensureActiveConversation();
  }

  protected onDraftInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    this.onDraftChange(target?.value ?? '');
  }

  protected onDraftChange(value: string): void {
    this.draftText.set(value);
    const conv = this.conversation();
    if (!conv || conv.status === 'CLOSED') {
      return;
    }

    if (value.trim().length === 0) {
      this.stopLocalTyping();
      return;
    }

    if (!this.isLocalTyping) {
      this.isLocalTyping = true;
      this.chatSocket.sendTyping({ conversation_id: conv.id, is_typing: true });
    }

    if (this.localTypingStopTimer !== null) {
      clearTimeout(this.localTypingStopTimer);
    }
    this.localTypingStopTimer = setTimeout(() => {
      this.stopLocalTyping();
    }, 2500);
  }

  protected sendTextMessage(): void {
    const text = this.draftText().trim();
    const conv = this.conversation();
    if (!text || !conv || conv.status === 'CLOSED' || this.sending()) {
      return;
    }

    this.stopLocalTyping();
    const reply = this.replyingTo();
    this.replyingTo.set(null);
    this.setDraftValue('');
    this.dispatchMessage(
      conv.id,
      {
        conversation_id: conv.id,
        message_type: 'TEXT',
        content: text,
        client_temp_id: this.buildTempId(),
        ...(reply ? { reply_to_message_id: reply.id } : {}),
      },
      () => {
        this.setDraftValue(text);
        this.replyingTo.set(reply);
      },
    );
  }

  private setDraftValue(value: string): void {
    this.draftText.set(value);
    const inputEl = this.composerInput()?.nativeElement;
    if (inputEl && inputEl.value !== value) {
      inputEl.value = value;
    }
  }

  protected replyToMessage(message: ChatMessage): void {
    if (this.conversation()?.status !== 'CLOSED' && message.message_type !== 'SYSTEM_NOTICE') {
      this.replyingTo.set(message);
    }
  }

  protected cancelReply(): void {
    this.replyingTo.set(null);
  }

  protected replyPreviewText(message: {
    message_type: ChatMessage['message_type'] | null;
    content: string | null;
  }): string {
    if (message.message_type === 'IMAGE') {
      return 'Ảnh đính kèm';
    }
    return message.content || 'Đơn đặt vé';
  }

  protected replySenderName(message: Pick<ChatMessage, 'sender_name'>): string {
    return message.sender_name || 'Hệ thống';
  }

  protected onImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }

    const conv = this.conversation();
    if (!conv || conv.status === 'CLOSED') {
      return;
    }

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      this.snackBar.open('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.', 'Đóng', { duration: 3500 });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      this.snackBar.open('Ảnh đính kèm tối đa 5MB.', 'Đóng', { duration: 3500 });
      return;
    }

    this.uploading.set(true);
    this.chatApi.uploadAttachment(file).subscribe({
      next: (url) => {
        this.uploading.set(false);
        if (!url) {
          this.snackBar.open('Không nhận được đường dẫn ảnh từ máy chủ.', 'Đóng', {
            duration: 3500,
          });
          return;
        }
        const reply = this.replyingTo();
        this.replyingTo.set(null);
        this.dispatchMessage(conv.id, {
          conversation_id: conv.id,
          message_type: 'IMAGE',
          content: '',
          attachment_url: url,
          client_temp_id: this.buildTempId(),
          ...(reply ? { reply_to_message_id: reply.id } : {}),
        }, () => this.replyingTo.set(reply));
      },
      error: (err) => {
        this.uploading.set(false);
        this.snackBar.open(err?.error?.message ?? 'Tải ảnh thất bại. Vui lòng thử lại.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  protected toggleBookingPicker(): void {
    const next = !this.bookingPickerOpen();
    this.bookingPickerOpen.set(next);
    if (next && this.myBookings().length === 0) {
      this.loadingBookings.set(true);
      this.bookingFlow.listMyBookings().subscribe({
        next: (res) => {
          this.myBookings.set((res.data?.items ?? []).slice(0, 10));
          this.loadingBookings.set(false);
        },
        error: () => {
          this.loadingBookings.set(false);
          this.snackBar.open('Không thể tải danh sách đơn đặt vé.', 'Đóng', { duration: 3000 });
        },
      });
    }
  }

  protected sendBookingCard(booking: BookingSummary): void {
    const conv = this.conversation();
    if (!conv || conv.status === 'CLOSED') {
      return;
    }
    this.bookingPickerOpen.set(false);
    const reply = this.replyingTo();
    this.replyingTo.set(null);
    this.dispatchMessage(conv.id, {
      conversation_id: conv.id,
      message_type: 'BOOKING_CARD',
      content: `Đơn đặt vé ${booking.booking_code}`,
      booking_id: booking.id,
      client_temp_id: this.buildTempId(),
      ...(reply ? { reply_to_message_id: reply.id } : {}),
    }, () => this.replyingTo.set(reply));
  }

  protected openImagePreview(url: string): void {
    this.previewImageUrl.set(url);
  }

  protected closeImagePreview(): void {
    this.previewImageUrl.set(null);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendTextMessage();
    }
  }

  protected isOwnMessage(msg: ChatMessage): boolean {
    return msg.sender_role === 'CUSTOMER' || msg.sender_id === this.currentUserId();
  }

  protected formatMoney(amount: number | null | undefined): string {
    if (amount === null || amount === undefined) {
      return '';
    }
    return `${moneyFmt.format(amount)}đ`;
  }

  protected bookingStatusLabel(status: string | null | undefined): string {
    switch (status) {
      case 'PENDING_PAYMENT':
        return 'Chờ thanh toán';
      case 'CONFIRMED':
        return 'Đã xác nhận';
      case 'CANCELLED':
        return 'Đã hủy';
      case 'EXPIRED':
        return 'Hết hạn';
      default:
        return status ?? '';
    }
  }

  protected formatBookingSummary(booking: ChatBookingSummary): string {
    const trip = booking.trip_type === 'ROUND_TRIP' ? 'Khứ hồi' : 'Một chiều';
    const money = this.formatMoney(booking.total_amount);
    return money ? `${trip} · ${money}` : trip;
  }

  protected formatTime(iso: string | null): string {
    return formatVnTime(iso);
  }

  protected formatConversationStatus(status: ChatConversation['status']): string {
    switch (status) {
      case 'WAITING':
        return 'Đang chờ';
      case 'OPEN':
        return 'Đang hỗ trợ';
      case 'CLOSED':
        return 'Đã kết thúc';
    }
  }

  protected formatHistoryDate(iso: string | null): string {
    const date = parseServerInstant(iso);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleDateString('vi-VN', {
      timeZone: VN_TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  ngOnDestroy(): void {
    this.queryParamSubscription?.unsubscribe();
    this.queryParamSubscription = null;
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
      this.scrollRafId = null;
    }
    this.cleanupRealtime();
  }

  private openFromDeepLink(target: number | 'active'): void {
    this.isOpen.set(true);
    this.historyOpen.set(false);
    this.bookingPickerOpen.set(false);
    this.chatSocket.connect();

    if (typeof target === 'number') {
      const current = this.conversation();
      if (current?.id === target) {
        if (this.messages().length === 0) {
          this.loadMessages(target);
        } else {
          this.markConversationRead(target);
          this.scrollToBottom();
        }
      } else {
        this.chatApi.getConversationDetail(target).subscribe({
          next: (detail) => this.selectConversation(detail),
          error: () => this.ensureActiveConversation(),
        });
      }
    } else if (!this.conversation()) {
      this.ensureActiveConversation();
    } else if (this.messages().length === 0) {
      this.loadMessages(this.conversation()!.id);
    } else {
      this.markConversationRead(this.conversation()!.id);
      this.scrollToBottom();
    }

    if (this.router && this.route) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { openChat: null, conversationId: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  private loadConversationHistory(page: number, append = false): void {
    this.historyError.set(false);
    if (append) {
      this.historyLoadingMore.set(true);
    } else {
      this.historyLoading.set(true);
    }

    this.chatApi.listMyConversations(page, 20).subscribe({
      next: (result) => {
        this.historyConversations.update((current) => {
          const items = append ? current : [];
          const byId = new Map(items.map((item) => [item.id, item]));
          for (const item of result.items ?? []) {
            byId.set(item.id, item);
          }
          return [...byId.values()];
        });
        this.historyPage.set(result.pagination.page);
        this.historyTotalPages.set(result.pagination.total_pages);
        this.historyLoading.set(false);
        this.historyLoadingMore.set(false);
      },
      error: () => {
        this.historyError.set(true);
        this.historyLoading.set(false);
        this.historyLoadingMore.set(false);
      },
    });
  }

  private preloadActiveConversation(): void {
    this.chatApi.listMyConversations(1, 5).subscribe({
      next: (page) => {
        const active = (page.items ?? []).find((c) => c.status !== 'CLOSED');
        if (!active) {
          return;
        }
        this.conversation.set(active);
        this.unreadCount.set(Math.max(0, active.unread_customer_count ?? 0));
        this.subscribeToConversation(active.id);
      },
      error: () => {
        // Không làm phiền khách khi preload nền thất bại
      },
    });
  }

  private ensureActiveConversation(): void {
    this.loading.set(true);
    this.chatApi.createOrGetActiveConversation({}).subscribe({
      next: (conv) => {
        this.conversation.set(conv);
        this.unreadCount.set(Math.max(0, conv.unread_customer_count ?? 0));
        this.subscribeToConversation(conv.id);
        this.loadMessages(conv.id);
      },
      error: (err) => {
        this.loading.set(false);
        const msg = err?.error?.message ?? 'Không thể kết nối hộp thoại hỗ trợ.';
        this.snackBar.open(msg, 'Đóng', { duration: 3500 });
      },
    });
  }

  private loadMessages(conversationId: number): void {
    this.loading.set(true);
    this.chatApi.listMessages(conversationId, { page: 1, size: 50 }).subscribe({
      next: (page) => {
        const sorted = [...(page.items ?? [])].sort((a, b) => a.id - b.id);
        this.messages.set(sorted);
        this.loading.set(false);
        if (this.isOpen()) {
          this.markConversationRead(conversationId);
        }
        this.scrollToBottom();
      },
      error: () => {
        this.loading.set(false);
      },
    });
  }

  private subscribeToConversation(conversationId: number): void {
    this.convSubscription?.unsubscribe();
    this.convSubscription = this.chatSocket.watchConversation(conversationId).subscribe({
      next: (event) => this.handleConversationEvent(event),
    });
  }

  private handleConversationEvent(event: ChatEventMessage): void {
    if (event.conversation) {
      this.conversation.set(event.conversation);
      if (!this.isOpen()) {
        this.unreadCount.set(Math.max(0, event.conversation.unread_customer_count ?? 0));
      }
    }

    if (event.event_type === 'MESSAGE_NEW' && event.message) {
      const msg = event.message;
      const fromStaff = !this.isOwnMessage(msg) && msg.message_type !== 'SYSTEM_NOTICE';
      this.appendMessage(msg);
      if (fromStaff) {
        this.typingActorName.set(null);
        if (this.isOpen()) {
          this.markConversationRead(msg.conversation_id, msg.id);
        } else {
          this.unreadCount.update((c) => c + 1);
        }
      }
      return;
    }

    if (event.event_type === 'TYPING') {
      if (event.actor_id && event.actor_id === this.currentUserId()) {
        return;
      }
      if (event.is_typing) {
        this.typingActorName.set(event.actor_name || 'Nhân viên hỗ trợ');
        this.resetRemoteTypingTimer();
      } else {
        this.typingActorName.set(null);
      }
      return;
    }

    if (event.event_type === 'READ_RECEIPT') {
      if (event.actor_id && event.actor_id === this.currentUserId()) {
        return;
      }
      const now = event.occurred_at || new Date().toISOString();
      this.messages.update((list) =>
        list.map((m) => (this.isOwnMessage(m) ? { ...m, is_read: true, read_at: m.read_at ?? now } : m)),
      );
    }
  }

  private markConversationRead(conversationId: number, lastMessageId?: number): void {
    this.unreadCount.set(0);
    const lastId = lastMessageId ?? this.messages().at(-1)?.id ?? null;
    const sent = this.chatSocket.sendReadReceipt({
      conversation_id: conversationId,
      last_read_message_id: lastId,
    });
    if (!sent) {
      this.chatApi.markAsRead(conversationId).subscribe({ error: () => undefined });
    }
  }

  private dispatchMessage(
    conversationId: number,
    payload: {
      conversation_id: number;
      message_type: 'TEXT' | 'IMAGE' | 'BOOKING_CARD';
      content?: string;
      attachment_url?: string;
      booking_id?: number;
      client_temp_id?: string;
      reply_to_message_id?: number;
    },
    onErrorRollback?: () => void,
  ): void {
    if (this.chatSocket.sendMessage(payload)) {
      return;
    }

    this.sending.set(true);
    this.chatApi.sendMessageRest(conversationId, payload).subscribe({
      next: (msg) => {
        this.sending.set(false);
        this.appendMessage(msg);
      },
      error: (err) => {
        this.sending.set(false);
        onErrorRollback?.();
        const msg = err?.error?.message ?? 'Không thể gửi tin nhắn. Vui lòng thử lại.';
        this.snackBar.open(msg, 'Đóng', { duration: 3500 });
      },
    });
  }

  private appendMessage(msg: ChatMessage): void {
    this.messages.update((list) => {
      if (list.some((item) => item.id === msg.id)) {
        return list;
      }
      return [...list, msg];
    });
    this.scrollToBottom();
  }

  private resetRemoteTypingTimer(): void {
    if (this.remoteTypingTimer !== null) {
      clearTimeout(this.remoteTypingTimer);
    }
    this.remoteTypingTimer = setTimeout(() => {
      this.typingActorName.set(null);
      this.remoteTypingTimer = null;
    }, 3000);
  }

  private stopLocalTyping(): void {
    if (this.localTypingStopTimer !== null) {
      clearTimeout(this.localTypingStopTimer);
      this.localTypingStopTimer = null;
    }
    if (this.isLocalTyping) {
      this.isLocalTyping = false;
      const conv = this.conversation();
      if (conv) {
        this.chatSocket.sendTyping({ conversation_id: conv.id, is_typing: false });
      }
    }
  }

  private buildTempId(): string {
    return `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  protected scrollToBottom(): void {
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
    }
    const applyScroll = () => {
      this.scrollRafId = null;
      const el = this.messagesContainer()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      this.scrollRafId = requestAnimationFrame(applyScroll);
    } else {
      queueMicrotask(applyScroll);
    }
  }

  private loadPresence(): void {
    this.chatApi.getPresence().subscribe({
      next: (presence) => this.applyPresence(presence),
      error: () => {
        this.presenceLoaded.set(true);
      },
    });
  }

  private subscribePresence(): void {
    this.presenceSubscription?.unsubscribe();
    this.presenceSubscription = this.chatSocket.watchPresence().subscribe({
      next: (presence) => this.applyPresence(presence),
    });
  }

  private applyPresence(presence: ChatPresence | null | undefined): void {
    if (!presence) {
      return;
    }
    const count = Math.max(0, presence.online_staff_count ?? 0);
    const online = Boolean(presence.is_support_online ?? presence.support_online ?? count > 0);
    this.onlineStaffCount.set(count);
    this.supportOnline.set(online);
    this.presenceLoaded.set(true);
  }

  private syncAfterReconnect(): void {
    if (!this.isCustomer()) {
      return;
    }
    this.loadPresence();
    const conv = this.conversation();
    if (!conv) {
      return;
    }
    const lastId = this.messages().at(-1)?.id ?? null;
    this.chatApi.getConversationDetail(conv.id).subscribe({
      next: (detail) => {
        this.conversation.set(detail);
        if (!this.isOpen()) {
          this.unreadCount.set(Math.max(0, detail.unread_customer_count ?? 0));
        }
      },
      error: () => undefined,
    });
    this.chatApi.listMessages(conv.id, { page: 1, size: 50, after_id: lastId }).subscribe({
      next: (page) => {
        const missed = [...(page.items ?? [])].sort((a, b) => a.id - b.id);
        if (missed.length === 0) {
          return;
        }
        this.messages.update((list) => {
          const existingIds = new Set(list.map((m) => m.id));
          const merged = [...list];
          for (const item of missed) {
            if (!existingIds.has(item.id)) {
              merged.push(item);
            }
          }
          return merged.sort((a, b) => a.id - b.id);
        });
        if (this.isOpen()) {
          this.markConversationRead(conv.id, missed.at(-1)?.id);
          this.scrollToBottom();
        }
      },
      error: () => undefined,
    });
  }

  private cleanupRealtime(): void {
    this.stopLocalTyping();
    if (this.remoteTypingTimer !== null) {
      clearTimeout(this.remoteTypingTimer);
      this.remoteTypingTimer = null;
    }
    this.convSubscription?.unsubscribe();
    this.convSubscription = null;
    this.presenceSubscription?.unsubscribe();
    this.presenceSubscription = null;
  }
}
