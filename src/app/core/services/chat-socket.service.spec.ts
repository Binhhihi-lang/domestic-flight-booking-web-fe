import { TestBed } from '@angular/core/testing';
import { Client, StompConfig } from '@stomp/stompjs';
import {
  CHAT_STOMP_CLIENT_FACTORY,
  ChatSocketService,
} from '@core/services/chat-socket.service';
import { TokenService } from '@core/services/token.service';

class MockStompClient {
  brokerURL: string;
  reconnectDelay: number;
  heartbeatIncoming: number;
  heartbeatOutgoing: number;
  connectHeaders: Record<string, string> = {};
  active = false;
  connected = false;
  published: { destination: string; body: string }[] = [];
  subscriptions = new Map<string, (msg: { body: string }) => void>();

  private readonly config: StompConfig;

  constructor(config: StompConfig) {
    this.config = config;
    this.brokerURL = config.brokerURL ?? '';
    this.reconnectDelay = config.reconnectDelay ?? 0;
    this.heartbeatIncoming = config.heartbeatIncoming ?? 0;
    this.heartbeatOutgoing = config.heartbeatOutgoing ?? 0;
  }

  activate(): void {
    this.active = true;
    void this.config.beforeConnect?.(this as unknown as Client);
  }

  deactivate(): Promise<void> {
    this.active = false;
    this.connected = false;
    this.subscriptions.clear();
    return Promise.resolve();
  }

  subscribe(destination: string, cb: (msg: { body: string }) => void) {
    this.subscriptions.set(destination, cb);
    return {
      unsubscribe: () => {
        this.subscriptions.delete(destination);
      },
    };
  }

  publish(params: { destination: string; body: string }): void {
    this.published.push(params);
  }

  triggerConnect(): void {
    this.connected = true;
    this.config.onConnect?.({} as never);
  }

  triggerClose(): void {
    this.connected = false;
    this.config.onWebSocketClose?.({} as never);
  }

  triggerDebug(message: string): void {
    this.config.debug?.(message);
  }

  emitMessage(destination: string, payload: unknown): void {
    this.subscriptions.get(destination)?.({ body: JSON.stringify(payload) });
  }
}

describe('ChatSocketService — STOMP WebSocket client & signals', () => {
  let service: ChatSocketService;
  let tokenValue: string | null = 'jwt-token-123';
  let mockInstances: MockStompClient[] = [];

  beforeEach(() => {
    mockInstances = [];
    tokenValue = 'jwt-token-123';
    TestBed.configureTestingModule({
      providers: [
        ChatSocketService,
        {
          provide: TokenService,
          useValue: {
            getToken: () => tokenValue,
          },
        },
        {
          provide: CHAT_STOMP_CLIENT_FACTORY,
          useValue: (config: StompConfig) => {
            const instance = new MockStompClient(config);
            mockInstances.push(instance);
            return instance as unknown as Client;
          },
        },
      ],
    });
    service = TestBed.inject(ChatSocketService);
  });

  afterEach(() => {
    service.disconnect();
  });

  it('resolveBrokerUrl: chuyển đổi http/https/relative apiBaseUrl sang ws/wss /ws chuẩn xác', () => {
    expect(ChatSocketService.resolveBrokerUrl('http://localhost:8080/api')).toBe(
      'ws://localhost:8080/ws',
    );
    expect(ChatSocketService.resolveBrokerUrl('https://api.vinafly.vn/api/')).toBe(
      'wss://api.vinafly.vn/ws',
    );
    expect(ChatSocketService.resolveBrokerUrl('wss://chat.vinafly.vn/ws')).toBe(
      'wss://chat.vinafly.vn/ws',
    );
    const expectedSameOrigin = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;
    expect(ChatSocketService.resolveBrokerUrl('/api')).toBe(expectedSameOrigin);
  });

  it('connect: không mở kết nối khi chưa có access token', () => {
    tokenValue = null;
    service.connect();

    expect(mockInstances).toHaveLength(0);
    expect(service.connectionState()).toBe('DISCONNECTED');
    expect(service.connected()).toBe(false);
  });

  it('connect: cấu hình STOMP chuẩn (Authorization header, reconnect 5s, heartbeat 10s) và cập nhật signal', () => {
    service.connect();

    expect(mockInstances).toHaveLength(1);
    const client = mockInstances[0];
    expect(client.brokerURL).toBe('ws://localhost:8080/ws');
    expect(client.reconnectDelay).toBe(5000);
    expect(client.heartbeatIncoming).toBe(10000);
    expect(client.heartbeatOutgoing).toBe(10000);
    expect(client.connectHeaders['Authorization']).toBe('Bearer jwt-token-123');
    expect(service.connectionState()).toBe('CONNECTING');

    client.triggerConnect();
    expect(service.connectionState()).toBe('CONNECTED');
    expect(service.connected()).toBe(true);
    expect(service.reconnectedCount()).toBe(0);

    // Giả lập rớt mạng và kết nối lại → tăng reconnectedCount
    client.triggerClose();
    expect(service.connectionState()).toBe('RECONNECTING');
    expect(service.connected()).toBe(false);

    client.triggerConnect();
    expect(service.connectionState()).toBe('CONNECTED');
    expect(service.reconnectedCount()).toBe(1);
  });

  it('watchConversation & publish: nhận event realtime, tự resubscribe sau reconnect và gửi STOMP frame', () => {
    const events: unknown[] = [];
    const sub = service.watchConversation(10).subscribe((ev) => events.push(ev));

    const client = mockInstances[0];
    expect(service.sendMessage({ conversation_id: 10, content: 'Chưa kết nối' })).toBe(false);

    client.triggerConnect();
    expect(client.subscriptions.has('/topic/chat/conversations/10')).toBe(true);

    client.emitMessage('/topic/chat/conversations/10', {
      event_type: 'MESSAGE_NEW',
      conversation_id: 10,
    });
    expect(events).toHaveLength(1);

    // Gửi tin nhắn & typing & read receipt khi đã connected
    expect(service.sendMessage({ conversation_id: 10, message_type: 'TEXT', content: 'Hi' })).toBe(
      true,
    );
    expect(service.sendTyping({ conversation_id: 10, is_typing: true })).toBe(true);
    expect(service.sendReadReceipt({ conversation_id: 10, last_read_message_id: 55 })).toBe(true);
    expect(client.published.map((p) => p.destination)).toEqual([
      '/app/chat.send',
      '/app/chat.typing',
      '/app/chat.read',
    ]);

    // Rớt mạng rồi nối lại → tự resubscribe topic
    client.triggerClose();
    client.subscriptions.clear();
    client.triggerConnect();
    expect(client.subscriptions.has('/topic/chat/conversations/10')).toBe(true);

    sub.unsubscribe();
    expect(client.subscriptions.has('/topic/chat/conversations/10')).toBe(false);
  });

  it('debug: ghi log frame STOMP qua console.debug và che JWT trong header Authorization', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    try {
      service.connect();
      const client = mockInstances[0];
      client.triggerDebug('>>> CONNECT\nAuthorization:Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig\n\n');
      client.triggerDebug('>>> CONNECT\nAuthorization: Bearer another.jwt.token\n\n');

      expect(debugSpy).toHaveBeenNthCalledWith(
        1,
        '[WS-STOMP]',
        '>>> CONNECT\nAuthorization:Bearer ***\n\n',
      );
      expect(debugSpy).toHaveBeenNthCalledWith(
        2,
        '[WS-STOMP]',
        '>>> CONNECT\nAuthorization: Bearer ***\n\n',
      );
    } finally {
      debugSpy.mockRestore();
    }
  });
});
