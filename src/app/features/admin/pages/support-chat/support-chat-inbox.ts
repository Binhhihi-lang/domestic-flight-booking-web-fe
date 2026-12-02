import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import {
  ChatConversation,
  ChatEventMessage,
  ChatMessage,
  ChatSupportTab,
} from '@core/models/chat.model';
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

/**
 * Trang Hộp thư Hỗ trợ (`/admin/support-chat`) cho `STAFF` và `ADMIN`.
 * Hỗ trợ 4 tab, tìm kiếm, tiếp nhận chống tranh chấp (409), trả về hàng chờ, đóng hội thoại và chat realtime.
 */
@Component({
  selector: 'app-support-chat-inbox',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatIconModule],
  templateUrl: './support-chat-inbox.html',
  styleUrl: './support-chat-inbox.css',
})
export class SupportChatInbox implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly chatApi = inject(ChatApiService);
  protected readonly chatSocket = inject(ChatSocketService);
  private readonly snackBar = inject(MatSnackBar);

  private readonly messagesContainer = viewChild<ElementRef<HTMLDivElement>>('messagesContainer');

  protected readonly tabs = SUPPORT_TABS;
  protected readonly activeTab = signal<ChatSupportTab>('WAITING');
  protected readonly keyword = signal('');
  protected readonly loadingList = signal(false);
  protected readonly loadingMessages = signal(false);
  protected readonly actionBusy = signal(false);
  protected readonly sending = signal(false);

  protected readonly conversations = signal<ChatConversation[]>([]);
  protected readonly selectedConversation = signal<ChatConversation | null>(null);
  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly draftText = signal('');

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

  private queueSub: Subscription | null = null;
  private convSub: Subscription | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.chatSocket.connect();
    this.loadConversations();
    this.subscribeQueue();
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
    if (this.selectedConversation()?.id === conv.id) {
      return;
    }
    this.selectedConversation.set(conv);
    this.messages.set([]);
    this.subscribeConversation(conv.id);
    this.loadMessages(conv.id);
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

  protected sendTextMessage(): void {
    const conv = this.selectedConversation();
    const text = this.draftText().trim();
    if (!conv || !text || !this.canReply() || this.sending()) {
      return;
    }

    const tempId = `staff-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const payload = {
      conversation_id: conv.id,
      message_type: 'TEXT' as const,
      content: text,
      client_temp_id: tempId,
    };

    this.draftText.set('');

    if (this.chatSocket.sendMessage(payload)) {
      return;
    }

    this.sending.set(true);
    this.chatApi.sendMessageRest(conv.id, payload).subscribe({
      next: (msg) => {
        this.sending.set(false);
        this.appendMessage(msg);
      },
      error: (err) => {
        this.sending.set(false);
        this.draftText.set(text);
        this.snackBar.open(err?.error?.message ?? 'Không thể gửi phản hồi.', 'Đóng', {
          duration: 3500,
        });
      },
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendTextMessage();
    }
  }

  protected isStaffMessage(msg: ChatMessage): boolean {
    return msg.sender_role === 'STAFF' || msg.sender_role === 'ADMIN';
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

  protected formatTime(iso: string | null): string {
    if (!iso) {
      return '';
    }
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  ngOnDestroy(): void {
    if (this.searchTimer !== null) {
      clearTimeout(this.searchTimer);
    }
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
    this.upsertConversationInList(conv);
    if (this.selectedConversation()?.id === conv.id) {
      this.selectedConversation.set(conv);
    }
  }

  private handleConversationEvent(event: ChatEventMessage): void {
    if (event.conversation) {
      this.selectedConversation.set(event.conversation);
      this.upsertConversationInList(event.conversation);
    }
    if (event.event_type === 'MESSAGE_NEW' && event.message) {
      this.appendMessage(event.message);
    }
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

  private appendMessage(msg: ChatMessage): void {
    this.messages.update((list) => {
      if (list.some((item) => item.id === msg.id)) {
        return list;
      }
      return [...list, msg];
    });
    this.scrollToBottom();
  }

  private scrollToBottom(): void {
    queueMicrotask(() => {
      const el = this.messagesContainer()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }
}
