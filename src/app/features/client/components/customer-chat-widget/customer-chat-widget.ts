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
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { ChatConversation, ChatEventMessage, ChatMessage } from '@core/models/chat.model';
import { AuthService } from '@core/services/auth.service';
import { ChatApiService } from '@core/services/chat-api.service';
import { ChatSocketService } from '@core/services/chat-socket.service';

/**
 * Floating Chat Widget gắn ở góc dưới phải layout khách hàng.
 * Chỉ hiển thị khi người dùng đã đăng nhập với vai trò `CUSTOMER`.
 */
@Component({
  selector: 'app-customer-chat-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatIconModule],
  templateUrl: './customer-chat-widget.html',
  styleUrl: './customer-chat-widget.css',
})
export class CustomerChatWidget implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly chatApi = inject(ChatApiService);
  protected readonly chatSocket = inject(ChatSocketService);
  private readonly snackBar = inject(MatSnackBar);

  private readonly messagesContainer = viewChild<ElementRef<HTMLDivElement>>('messagesContainer');

  protected readonly isCustomer = computed(
    () => this.authService.isLoggedIn() && this.authService.roles().includes('CUSTOMER'),
  );
  protected readonly currentUserId = computed(() => this.authService.currentUser()?.id ?? null);

  protected readonly isOpen = signal(false);
  protected readonly loading = signal(false);
  protected readonly sending = signal(false);
  protected readonly conversation = signal<ChatConversation | null>(null);
  protected readonly messages = signal<ChatMessage[]>([]);
  protected readonly draftText = signal('');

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

  protected readonly canSend = computed(() => {
    const conv = this.conversation();
    return Boolean(conv && conv.status !== 'CLOSED' && this.draftText().trim().length > 0 && !this.sending());
  });

  private convSubscription: Subscription | null = null;

  constructor() {
    effect(() => {
      if (!this.isCustomer()) {
        this.cleanupRealtime();
        this.isOpen.set(false);
        this.conversation.set(null);
        this.messages.set([]);
      }
    });
  }

  protected toggleWidget(): void {
    const nextOpen = !this.isOpen();
    this.isOpen.set(nextOpen);
    if (nextOpen) {
      this.chatSocket.connect();
      if (!this.conversation()) {
        this.ensureActiveConversation();
      } else {
        this.scrollToBottom();
      }
    }
  }

  protected closeWidget(): void {
    this.isOpen.set(false);
  }

  protected startNewConversation(): void {
    this.conversation.set(null);
    this.messages.set([]);
    this.ensureActiveConversation();
  }

  protected sendTextMessage(): void {
    const text = this.draftText().trim();
    const conv = this.conversation();
    if (!text || !conv || conv.status === 'CLOSED' || this.sending()) {
      return;
    }

    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

    // Fallback qua REST nếu WebSocket chưa sẵn sàng
    this.sending.set(true);
    this.chatApi.sendMessageRest(conv.id, payload).subscribe({
      next: (msg) => {
        this.sending.set(false);
        this.appendMessage(msg);
      },
      error: (err) => {
        this.sending.set(false);
        this.draftText.set(text);
        const msg = err?.error?.message ?? 'Không thể gửi tin nhắn. Vui lòng thử lại.';
        this.snackBar.open(msg, 'Đóng', { duration: 3500 });
      },
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendTextMessage();
    }
  }

  protected isOwnMessage(msg: ChatMessage): boolean {
    return msg.sender_role === 'CUSTOMER' || msg.sender_id === this.currentUserId();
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
    this.cleanupRealtime();
  }

  private ensureActiveConversation(): void {
    this.loading.set(true);
    this.chatApi.createOrGetActiveConversation({}).subscribe({
      next: (conv) => {
        this.conversation.set(conv);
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
    this.chatApi.listMessages(conversationId, { page: 1, size: 50 }).subscribe({
      next: (page) => {
        const sorted = [...(page.items ?? [])].sort((a, b) => a.id - b.id);
        this.messages.set(sorted);
        this.loading.set(false);
        this.scrollToBottom();
      },
      error: () => {
        this.loading.set(false);
      },
    });
  }

  private subscribeToConversation(conversationId: number): void {
    this.cleanupRealtime();
    this.convSubscription = this.chatSocket.watchConversation(conversationId).subscribe({
      next: (event) => this.handleConversationEvent(event),
    });
  }

  private handleConversationEvent(event: ChatEventMessage): void {
    if (event.conversation) {
      this.conversation.set(event.conversation);
    }
    if (event.event_type === 'MESSAGE_NEW' && event.message) {
      this.appendMessage(event.message);
    }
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

  private cleanupRealtime(): void {
    this.convSubscription?.unsubscribe();
    this.convSubscription = null;
  }
}
