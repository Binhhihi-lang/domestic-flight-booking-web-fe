import { Injectable, InjectionToken, OnDestroy, computed, inject, signal } from '@angular/core';
import { Client, IMessage, StompConfig, StompSubscription } from '@stomp/stompjs';
import { Observable, Subject } from 'rxjs';
import { environment } from '@env/environment';
import {
  ChatConnectionState,
  ChatEventMessage,
  ChatPresence,
  ChatReadRequest,
  ChatTypingRequest,
  SendChatMessageRequest,
} from '@core/models/chat.model';
import { TokenService } from '@core/services/token.service';

export type StompClientFactory = (config: StompConfig) => Client;

export const CHAT_STOMP_CLIENT_FACTORY = new InjectionToken<StompClientFactory>(
  'CHAT_STOMP_CLIENT_FACTORY',
  {
    providedIn: 'root',
    factory: () => (config: StompConfig) => new Client(config),
  },
);

interface ActiveSubscriptionEntry {
  destination: string;
  stompSub: StompSubscription | null;
  subject: Subject<IMessage>;
  refCount: number;
}

/**
 * Singleton quản lý kết nối WebSocket STOMP (`/ws`) bằng `@stomp/stompjs`.
 *
 * - Tự suy ra URL `ws://.../ws` hoặc `wss://.../ws` từ `environment.apiBaseUrl`.
 * - Nạp `Authorization: Bearer <token>` mới nhất trong `beforeConnect` (không gắn lên URL).
 * - Hỗ trợ auto-reconnect (5s), heartbeat 10s, và tự động khôi phục các topic đã subscribe
 *   sau khi mất mạng & kết nối lại.
 */
@Injectable({ providedIn: 'root' })
export class ChatSocketService implements OnDestroy {
  private readonly tokenService = inject(TokenService);
  private readonly createStompClient = inject(CHAT_STOMP_CLIENT_FACTORY);

  private readonly connectionStateSignal = signal<ChatConnectionState>('DISCONNECTED');
  private readonly reconnectedSignal = signal<number>(0);

  readonly connectionState = this.connectionStateSignal.asReadonly();
  readonly connected = computed(() => this.connectionStateSignal() === 'CONNECTED');
  /** Tăng bộ đếm mỗi khi kết nối lại thành công sau 1 lần đứt kết nối (dùng cho sync `after_id`). */
  readonly reconnectedCount = this.reconnectedSignal.asReadonly();

  private client: Client | null = null;
  private hasConnectedOnce = false;
  private readonly subscriptions = new Map<string, ActiveSubscriptionEntry>();

  /** Suy ra WebSocket URL từ `environment.apiBaseUrl` (ví dụ `http://localhost:8080/api` → `ws://localhost:8080/ws`, `/api` → `ws(s)://<host>/ws`). */
  static resolveBrokerUrl(apiBaseUrl: string): string {
    const trimmed = apiBaseUrl.trim().replace(/\/+$/, '');
    const withoutApi = trimmed.replace(/\/api$/i, '');
    if (withoutApi.startsWith('wss://') || withoutApi.startsWith('ws://')) {
      return withoutApi.endsWith('/ws') ? withoutApi : `${withoutApi}/ws`;
    }
    if (withoutApi.startsWith('https://')) {
      return `wss://${withoutApi.slice('https://'.length)}/ws`;
    }
    if (withoutApi.startsWith('http://')) {
      return `ws://${withoutApi.slice('http://'.length)}/ws`;
    }
    if (typeof window !== 'undefined' && window.location?.host) {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const basePath = withoutApi.startsWith('/') ? withoutApi : '';
      return `${protocol}//${window.location.host}${basePath}/ws`;
    }
    return 'ws://localhost:8080/ws';
  }

  /** Ẩn giá trị JWT trong log frame STOMP để tránh lộ token ra Console. */
  static sanitizeDebugMessage(message: string): string {
    return message.replace(/(Authorization:\s*Bearer\s+)[^\r\n\s]+/gi, '$1***');
  }

  /** Kích hoạt kết nối STOMP (idempotent — an toàn khi nhiều component cùng gọi). */
  connect(): void {
    const token = this.tokenService.getToken();
    if (!token) {
      return;
    }

    if (this.client?.active) {
      return;
    }

    this.connectionStateSignal.set(this.hasConnectedOnce ? 'RECONNECTING' : 'CONNECTING');

    const brokerURL = ChatSocketService.resolveBrokerUrl(environment.apiBaseUrl);
    const client = this.createStompClient({
      brokerURL,
      reconnectDelay: 5000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      debug: (message: string) => {
        console.debug('[WS-STOMP]', ChatSocketService.sanitizeDebugMessage(message));
      },
      beforeConnect: () => {
        const latestToken = this.tokenService.getToken();
        client.connectHeaders = latestToken ? { Authorization: `Bearer ${latestToken}` } : {};
      },
      onConnect: () => {
        const isReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.connectionStateSignal.set('CONNECTED');
        this.resubscribeAll();
        if (isReconnect) {
          this.reconnectedSignal.update((c) => c + 1);
        }
      },
      onWebSocketClose: () => {
        for (const entry of this.subscriptions.values()) {
          entry.stompSub = null;
        }
        if (this.client?.active) {
          this.connectionStateSignal.set('RECONNECTING');
        } else {
          this.connectionStateSignal.set('DISCONNECTED');
        }
      },
      onStompError: () => {
        if (this.client?.active) {
          this.connectionStateSignal.set('RECONNECTING');
        }
      },
    });

    this.client = client;
    client.activate();
  }

  /** Ngắt kết nối STOMP hoàn toàn (ví dụ khi người dùng đăng xuất). */
  disconnect(): void {
    for (const entry of this.subscriptions.values()) {
      entry.stompSub?.unsubscribe();
      entry.stompSub = null;
    }
    const activeClient = this.client;
    this.client = null;
    this.hasConnectedOnce = false;
    this.connectionStateSignal.set('DISCONNECTED');
    if (activeClient) {
      void activeClient.deactivate();
    }
  }

  /** Subscribe một STOMP destination bất kỳ và parse JSON tự động. */
  watchTopic<T>(destination: string): Observable<T> {
    this.connect();

    return new Observable<T>((observer) => {
      let entry = this.subscriptions.get(destination);
      if (!entry) {
        entry = {
          destination,
          stompSub: null,
          subject: new Subject<IMessage>(),
          refCount: 0,
        };
        this.subscriptions.set(destination, entry);
      }

      entry.refCount += 1;
      if (this.client?.connected && !entry.stompSub) {
        this.bindStompSubscription(entry);
      }

      const innerSub = entry.subject.subscribe({
        next: (msg) => {
          try {
            const parsed = JSON.parse(msg.body) as T;
            observer.next(parsed);
          } catch {
            // Bỏ qua payload không phải JSON hợp lệ
          }
        },
        error: (err) => observer.error(err),
      });

      return () => {
        innerSub.unsubscribe();
        const current = this.subscriptions.get(destination);
        if (!current) {
          return;
        }
        current.refCount -= 1;
        if (current.refCount <= 0) {
          current.stompSub?.unsubscribe();
          current.subject.complete();
          this.subscriptions.delete(destination);
        }
      };
    });
  }

  watchConversation(conversationId: number): Observable<ChatEventMessage> {
    return this.watchTopic<ChatEventMessage>(`/topic/chat/conversations/${conversationId}`);
  }

  watchQueue(): Observable<ChatEventMessage> {
    return this.watchTopic<ChatEventMessage>('/topic/chat/queue');
  }

  watchPresence(): Observable<ChatPresence> {
    return this.watchTopic<ChatPresence>('/topic/chat/presence');
  }

  /** Gửi frame tới `/app/...`. Trả về `true` nếu đã publish qua STOMP, `false` nếu chưa kết nối. */
  publish(destination: string, body: unknown): boolean {
    if (!this.client?.connected) {
      return false;
    }
    this.client.publish({
      destination,
      body: JSON.stringify(body),
    });
    return true;
  }

  sendMessage(payload: SendChatMessageRequest): boolean {
    return this.publish('/app/chat.send', payload);
  }

  sendTyping(payload: ChatTypingRequest): boolean {
    return this.publish('/app/chat.typing', payload);
  }

  sendReadReceipt(payload: ChatReadRequest): boolean {
    return this.publish('/app/chat.read', payload);
  }

  ngOnDestroy(): void {
    this.disconnect();
  }

  private resubscribeAll(): void {
    if (!this.client?.connected) {
      return;
    }
    for (const entry of this.subscriptions.values()) {
      if (entry.refCount > 0 && !entry.stompSub) {
        this.bindStompSubscription(entry);
      }
    }
  }

  private bindStompSubscription(entry: ActiveSubscriptionEntry): void {
    if (!this.client?.connected) {
      return;
    }
    entry.stompSub = this.client.subscribe(entry.destination, (message) => {
      entry.subject.next(message);
    });
  }
}
