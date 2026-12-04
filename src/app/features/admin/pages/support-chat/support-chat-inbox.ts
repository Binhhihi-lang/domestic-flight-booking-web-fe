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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import {
  ChatAgent,
  ChatBookingSummary,
  ChatConversation,
  ChatEventMessage,
  ChatMessage,
  ChatSupportTab,
} from '@core/models/chat.model';
import { formatVnTime } from '@core/utils/datetime';
import { AuthService } from '@core/services/auth.service';
import { ChatApiService } from '@core/services/chat-api.service';
import { ChatSocketService } from '@core/services/chat-socket.service';

interface TabOption {
  key: ChatSupportTab;
  label: string;
}

const SUPPORT_TABS: TabOption[] = [
  { key: 'WAITING', label: 'Chờ tiếp nhận' },
  { key: 'MINE', label: 'Của tôi' },
  { key: 'ALL', label: 'Tất cả' },
  { key: 'CLOSED', label: 'Đã đóng' },
];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const moneyFmt = new Intl.NumberFormat('vi-VN');

/**
 * Trang Hộp thư Hỗ trợ (`/admin/support-chat`) cho `STAFF` và `ADMIN` — bố cục 3 cột:
 * - Cột trái: Danh sách hội thoại (4 tab, tìm kiếm, badge chưa đọc realtime).
 * - Cột giữa: Khung chat realtime (typing, đã xem, gửi ảnh, thẻ đặt vé, tiếp nhận/trả về/chuyển giao/đóng).
 * - Cột phải: Thông tin khách hàng & đơn đặt vé liên quan.
 */
@Component({
  selector: 'app-support-chat-inbox',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, MatIconModule],
  templateUrl: './support-chat-inbox.html',
  styleUrl: './support-chat-inbox.css',
})
export class SupportChatInbox implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly chatApi = inject(ChatApiService);
  protected readonly chatSocket = inject(ChatSocketService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute, { optional: true });

  private readonly messagesContainer = viewChild<ElementRef<HTMLDivElement>>('messagesContainer');
  private readonly composerInput = viewChild<ElementRef<HTMLTextAreaElement>>('composerInput');

  protected readonly mobileView = signal<'list' | 'chat' | 'info'>('list');

  protected readonly tabs = SUPPORT_TABS;
  protected readonly activeTab = signal<ChatSupportTab>('WAITING');
  protected readonly keyword = signal('');
  protected readonly loadingList = signal(false);
  protected readonly loadingMessages = signal(false);
  protected readonly actionBusy = signal(false);
  protected readonly sending = signal(false);
  protected readonly uploading = signal(false);

  protected readonly conversations = signal<ChatConversation[]>([]);
  protected readonly selectedConversation = signal<ChatConversation | null>(null);
  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly replyingTo = signal<ChatMessage | null>(null);
  protected readonly draftText = signal('');
  protected readonly typingActorName = signal<string | null>(null);
  protected readonly previewImageUrl = signal<string | null>(null);

  protected readonly reassignModalOpen = signal(false);
  protected readonly loadingAgents = signal(false);
  protected readonly agents = signal<ChatAgent[]>([]);

  protected readonly currentUserId = computed(() => this.authService.currentUser()?.id ?? null);
  protected readonly isAdmin = computed(() => this.authService.isAdmin());

  protected readonly canAssign = computed(() => {
    const conv = this.selectedConversation();
    return Boolean(conv && conv.status === 'WAITING');
  });

  protected readonly canRelease = computed(() => {
    const conv = this.selectedConversation();
    if (!conv || conv.status !== 'OPEN') {
      return false;
    }
    return this.isAdmin() || conv.assigned_staff_id === this.currentUserId();
  });

  protected readonly canReassign = computed(() => {
    const conv = this.selectedConversation();
    return Boolean(this.isAdmin() && conv && conv.status !== 'CLOSED');
  });

  protected readonly canClose = computed(() => {
    const conv = this.selectedConversation();
    if (!conv || conv.status === 'CLOSED') {
      return false;
    }
    return (
      this.isAdmin() ||
      conv.status === 'WAITING' ||
      conv.assigned_staff_id === this.currentUserId()
    );
  });

  protected readonly canReply = computed(() => {
    const conv = this.selectedConversation();
    if (!conv || conv.status !== 'OPEN') {
      return false;
    }
    return this.isAdmin() || conv.assigned_staff_id === this.currentUserId();
  });

  protected readonly replyBlockedReason = computed(() => {
    const conv = this.selectedConversation();
    if (!conv) {
      return '';
    }
    if (conv.status === 'CLOSED') {
      return 'Hội thoại này đã đóng.';
    }
    if (conv.status === 'WAITING') {
      return 'Vui lòng bấm "Tiếp nhận" trước khi phản hồi khách hàng.';
    }
    if (!this.canReply()) {
      return `Hội thoại đang được phụ trách bởi ${conv.assigned_staff_name ?? 'nhân viên khác'}.`;
    }
    return '';
  });

  protected readonly lastStaffMessageId = computed(() => {
    const list = this.messages();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (this.isStaffMessage(list[i])) {
        return list[i].id;
      }
    }
    return null;
  });

  /** Đơn đặt vé hiển thị ở cột phải: ưu tiên thẻ BOOKING_CARD mới nhất hoặc booking gắn trên hội thoại. */
  protected readonly activeBooking = computed<ChatBookingSummary | null>(() => {
    const list = this.messages();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].message_type === 'BOOKING_CARD' && list[i].booking) {
        return list[i].booking;
      }
    }
    return this.selectedConversation()?.booking ?? null;
  });

  private queueSub: Subscription | null = null;
  private convSub: Subscription | null = null;
  private queryParamSub: Subscription | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteTypingTimer: ReturnType<typeof setTimeout> | null = null;
  private localTypingStopTimer: ReturnType<typeof setTimeout> | null = null;
  private scrollRafId: number | null = null;
  private isLocalTyping = false;
  private lastReconnectCount = 0;

  constructor() {
    this.chatSocket.connect();
    this.loadConversations();
    this.subscribeQueue();

    if (this.route) {
      this.queryParamSub = this.route.queryParamMap.subscribe((params) => {
        const rawId = params.get('conversationId');
        const convId = rawId ? Number(rawId) : NaN;
        if (Number.isInteger(convId) && convId > 0) {
          this.openConversationById(convId);
        }
      });
    }

    effect(() => {
      const count = this.chatSocket.reconnectedCount();
      if (count > 0 && count !== this.lastReconnectCount) {
        this.lastReconnectCount = count;
        this.syncAfterReconnect();
      }
    });

    effect(() => {
      const convId = this.selectedConversation()?.id;
      const msgCount = this.messages().length;
      const typing = this.typingActorName();
      const view = this.mobileView();
      if (convId && (msgCount > 0 || typing) && view !== 'info') {
        this.scrollToBottom();
      }
    });
  }

  protected selectTab(tab: ChatSupportTab): void {
    if (this.activeTab() === tab) {
      return;
    }
    this.activeTab.set(tab);
    this.loadConversations();
  }

  protected onKeywordChange(value: string): void {
    this.keyword.set(value);
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => this.loadConversations(), 300);
  }

  protected loadConversations(): void {
    this.loadingList.set(true);
    this.chatApi.listSupportConversations(this.activeTab(), this.keyword(), 1, 40).subscribe({
      next: (page) => {
        const items = page.items ?? [];
        this.conversations.set(items);
        this.loadingList.set(false);

        const current = this.selectedConversation();
        if (current) {
          const updated = items.find((c) => c.id === current.id);
          if (updated) {
            this.selectedConversation.set(updated);
          }
        }
      },
      error: (err) => {
        this.loadingList.set(false);
        const msg = err?.error?.message ?? 'Không thể tải danh sách hội thoại hỗ trợ.';
        this.snackBar.open(msg, 'Đóng', { duration: 3500 });
      },
    });
  }

  protected selectConversation(conv: ChatConversation): void {
    this.mobileView.set('chat');
    if (this.selectedConversation()?.id === conv.id) {
      this.scrollToBottom();
      return;
    }
    this.stopLocalTyping();
    this.typingActorName.set(null);
    this.replyingTo.set(null);
    this.selectedConversation.set(conv);
    this.messages.set([]);
    this.subscribeConversation(conv.id);
    this.loadMessages(conv.id);
  }

  protected showMobileList(): void {
    this.mobileView.set('list');
  }

  protected toggleMobileInfo(): void {
    this.mobileView.update((view) => (view === 'info' ? 'chat' : 'info'));
  }

  private openConversationById(conversationId: number): void {
    const existing = this.conversations().find((c) => c.id === conversationId);
    if (existing) {
      this.selectConversation(existing);
      return;
    }
    this.chatApi.getConversationDetail(conversationId).subscribe({
      next: (detail) => {
        const targetTab: ChatSupportTab = detail.status === 'CLOSED' ? 'CLOSED' : 'ALL';
        if (this.activeTab() !== targetTab) {
          this.activeTab.set(targetTab);
        }
        this.upsertConversationInList(detail);
        this.selectConversation(detail);
      },
      error: () => undefined,
    });
  }

  protected assignSelected(): void {
    const conv = this.selectedConversation();
    if (!conv || this.actionBusy()) {
      return;
    }
    this.actionBusy.set(true);
    this.chatApi.assignConversation(conv.id).subscribe({
      next: (updated) => {
        this.actionBusy.set(false);
        this.selectedConversation.set(updated);
        this.upsertConversationInList(updated);
        this.snackBar.open('Đã tiếp nhận hội thoại thành công.', 'Đóng', { duration: 3000 });
      },
      error: (err) => {
        this.actionBusy.set(false);
        const status = err?.status;
        const serverMsg = err?.error?.message;
        if (status === 409) {
          this.snackBar.open(
            serverMsg ?? 'Hội thoại đã được nhân viên khác tiếp nhận trước đó.',
            'Đóng',
            { duration: 4500 },
          );
          this.loadConversations();
          this.refreshSelectedDetail(conv.id);
        } else {
          this.snackBar.open(serverMsg ?? 'Không thể tiếp nhận hội thoại.', 'Đóng', {
            duration: 3500,
          });
        }
      },
    });
  }

  protected releaseSelected(): void {
    const conv = this.selectedConversation();
    if (!conv || this.actionBusy()) {
      return;
    }
    this.actionBusy.set(true);
    this.chatApi.releaseConversation(conv.id).subscribe({
      next: (updated) => {
        this.actionBusy.set(false);
        this.selectedConversation.set(updated);
        this.upsertConversationInList(updated);
        this.snackBar.open('Đã trả hội thoại về hàng chờ.', 'Đóng', { duration: 3000 });
      },
      error: (err) => {
        this.actionBusy.set(false);
        this.snackBar.open(err?.error?.message ?? 'Không thể trả hội thoại về hàng chờ.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  protected openReassignModal(): void {
    if (!this.canReassign()) {
      return;
    }
    this.reassignModalOpen.set(true);
    this.loadingAgents.set(true);
    this.chatApi.listAgents().subscribe({
      next: (list) => {
        this.agents.set(list);
        this.loadingAgents.set(false);
      },
      error: (err) => {
        this.loadingAgents.set(false);
        this.snackBar.open(err?.error?.message ?? 'Không thể tải danh sách nhân viên hỗ trợ.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  protected closeReassignModal(): void {
    this.reassignModalOpen.set(false);
  }

  protected reassignToAgent(agent: ChatAgent): void {
    const conv = this.selectedConversation();
    if (!conv || this.actionBusy()) {
      return;
    }
    this.actionBusy.set(true);
    this.chatApi.reassignConversation(conv.id, { target_staff_id: agent.id }).subscribe({
      next: (updated) => {
        this.actionBusy.set(false);
        this.reassignModalOpen.set(false);
        this.selectedConversation.set(updated);
        this.upsertConversationInList(updated);
        this.snackBar.open(`Đã chuyển giao hội thoại cho ${agent.full_name}.`, 'Đóng', {
          duration: 3500,
        });
      },
      error: (err) => {
        this.actionBusy.set(false);
        this.snackBar.open(err?.error?.message ?? 'Không thể chuyển giao hội thoại.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  protected isAgentOnline(agent: ChatAgent): boolean {
    return Boolean(agent.online ?? agent.is_online);
  }

  protected closeSelected(): void {
    const conv = this.selectedConversation();
    if (!conv || this.actionBusy()) {
      return;
    }
    this.actionBusy.set(true);
    this.chatApi.closeConversation(conv.id).subscribe({
      next: (updated) => {
        this.actionBusy.set(false);
        this.selectedConversation.set(updated);
        this.upsertConversationInList(updated);
        this.snackBar.open('Đã đóng hội thoại.', 'Đóng', { duration: 3000 });
      },
      error: (err) => {
        this.actionBusy.set(false);
        this.snackBar.open(err?.error?.message ?? 'Không thể đóng hội thoại.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  protected onDraftInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    this.onDraftChange(target?.value ?? '');
  }

  protected onDraftChange(value: string): void {
    this.draftText.set(value);
    const conv = this.selectedConversation();
    if (!conv || !this.canReply()) {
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
    const conv = this.selectedConversation();
    const text = this.draftText().trim();
    if (!conv || !text || !this.canReply() || this.sending()) {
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
    if (this.canReply() && message.message_type !== 'SYSTEM_NOTICE') {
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

    const conv = this.selectedConversation();
    if (!conv || !this.canReply()) {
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

  protected isStaffMessage(msg: ChatMessage): boolean {
    return msg.sender_role === 'STAFF' || msg.sender_role === 'ADMIN';
  }

  protected initials(name: string | null | undefined): string {
    const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
      return '?';
    }
    const first = parts[0][0] ?? '';
    const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
    return (first + last).toUpperCase();
  }

  protected statusLabel(status: ChatConversation['status']): string {
    switch (status) {
      case 'WAITING':
        return 'Chờ tiếp nhận';
      case 'OPEN':
        return 'Đang xử lý';
      case 'CLOSED':
        return 'Đã đóng';
    }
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

  protected formatMoney(amount: number | null | undefined): string {
    if (amount === null || amount === undefined) {
      return '';
    }
    return `${moneyFmt.format(amount)}đ`;
  }

  protected formatTime(iso: string | null): string {
    return formatVnTime(iso);
  }

  ngOnDestroy(): void {
    this.stopLocalTyping();
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
    }
    if (this.remoteTypingTimer !== null) {
      clearTimeout(this.remoteTypingTimer);
    }
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
      this.scrollRafId = null;
    }
    this.queryParamSub?.unsubscribe();
    this.queueSub?.unsubscribe();
    this.convSub?.unsubscribe();
  }

  private subscribeQueue(): void {
    this.queueSub = this.chatSocket.watchQueue().subscribe({
      next: (event) => this.handleQueueEvent(event),
    });
  }

  private subscribeConversation(conversationId: number): void {
    this.convSub?.unsubscribe();
    this.convSub = this.chatSocket.watchConversation(conversationId).subscribe({
      next: (event) => this.handleConversationEvent(event),
    });
  }

  private handleQueueEvent(event: ChatEventMessage): void {
    const conv = event.conversation;
    if (!conv) {
      return;
    }
    const normalized =
      this.selectedConversation()?.id === conv.id ? { ...conv, unread_staff_count: 0 } : conv;
    this.upsertConversationInList(normalized);
    if (this.selectedConversation()?.id === conv.id) {
      this.selectedConversation.set(normalized);
    }
  }

  private handleConversationEvent(event: ChatEventMessage): void {
    if (event.conversation) {
      const normalized = { ...event.conversation, unread_staff_count: 0 };
      this.selectedConversation.set(normalized);
      this.upsertConversationInList(normalized);
    }

    if (event.event_type === 'MESSAGE_NEW' && event.message) {
      const msg = event.message;
      this.appendMessage(msg);
      if (msg.sender_role === 'CUSTOMER') {
        this.typingActorName.set(null);
        this.markConversationRead(msg.conversation_id, msg.id);
      }
      return;
    }

    if (event.event_type === 'TYPING') {
      if (event.actor_id && event.actor_id === this.currentUserId()) {
        return;
      }
      if (event.is_typing) {
        this.typingActorName.set(event.actor_name || 'Khách hàng');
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
        list.map((m) =>
          this.isStaffMessage(m) ? { ...m, is_read: true, read_at: m.read_at ?? now } : m,
        ),
      );
    }
  }

  private markConversationRead(conversationId: number, lastMessageId?: number): void {
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, unread_staff_count: 0 } : c)),
    );
    const selected = this.selectedConversation();
    if (selected?.id === conversationId && selected.unread_staff_count > 0) {
      this.selectedConversation.set({ ...selected, unread_staff_count: 0 });
    }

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
      message_type: 'TEXT' | 'IMAGE';
      content?: string;
      attachment_url?: string;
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
        this.snackBar.open(err?.error?.message ?? 'Không thể gửi phản hồi.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  private upsertConversationInList(conv: ChatConversation): void {
    const tab = this.activeTab();
    const uid = this.currentUserId();
    const matchesTab =
      (tab === 'WAITING' && conv.status === 'WAITING') ||
      (tab === 'MINE' && conv.status === 'OPEN' && conv.assigned_staff_id === uid) ||
      (tab === 'ALL' && conv.status !== 'CLOSED') ||
      (tab === 'CLOSED' && conv.status === 'CLOSED');

    this.conversations.update((list) => {
      const filtered = list.filter((item) => item.id !== conv.id);
      if (!matchesTab) {
        return filtered;
      }
      return [conv, ...filtered];
    });
  }

  private loadMessages(conversationId: number): void {
    this.loadingMessages.set(true);
    this.chatApi.listMessages(conversationId, { page: 1, size: 60 }).subscribe({
      next: (page) => {
        const sorted = [...(page.items ?? [])].sort((a, b) => a.id - b.id);
        this.messages.set(sorted);
        this.loadingMessages.set(false);
        this.markConversationRead(conversationId);
        this.scrollToBottom();
      },
      error: () => {
        this.loadingMessages.set(false);
      },
    });
  }

  private refreshSelectedDetail(conversationId: number): void {
    this.chatApi.getConversationDetail(conversationId).subscribe({
      next: (detail) => {
        this.selectedConversation.set(detail);
        this.upsertConversationInList(detail);
      },
    });
  }

  private syncAfterReconnect(): void {
    this.loadConversations();
    const conv = this.selectedConversation();
    if (!conv) {
      return;
    }
    this.refreshSelectedDetail(conv.id);
    const lastId = this.messages().at(-1)?.id ?? null;
    this.chatApi.listMessages(conv.id, { page: 1, size: 60, after_id: lastId }).subscribe({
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
        this.markConversationRead(conv.id, missed.at(-1)?.id);
        this.scrollToBottom();
      },
      error: () => undefined,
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
      const conv = this.selectedConversation();
      if (conv) {
        this.chatSocket.sendTyping({ conversation_id: conv.id, is_typing: false });
      }
    }
  }

  private buildTempId(): string {
    return `staff-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
}
