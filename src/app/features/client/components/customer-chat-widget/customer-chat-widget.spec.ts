import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { ChatConversation, ChatEventMessage } from '@core/models/chat.model';
import { AuthService } from '@core/services/auth.service';
import { BookingFlowService } from '@core/services/booking-flow.service';
import { ChatApiService } from '@core/services/chat-api.service';
import { ChatSocketService } from '@core/services/chat-socket.service';
import { CustomerChatWidget } from '@features/client/components/customer-chat-widget/customer-chat-widget';

const SAMPLE_CONVERSATION: ChatConversation = {
  id: 10,
  customer_id: 42,
  customer_name: 'Nguyễn Minh Anh',
  customer_email: 'anh@example.com',
  customer_phone: null,
  customer_avatar_url: null,
  assigned_staff_id: null,
  assigned_staff_name: null,
  status: 'CLOSED',
  last_message_preview: 'Tôi cần hỗ trợ đổi vé',
  last_message_at: '2026-12-02T10:00:00',
  unread_customer_count: 0,
  unread_staff_count: 0,
  assigned_at: null,
  closed_at: '2026-12-02T10:10:00',
  booking: null,
  created_at: '2026-12-02T09:50:00',
  updated_at: '2026-12-02T10:10:00',
};

const ACTIVE_CONVERSATION: ChatConversation = {
  ...SAMPLE_CONVERSATION,
  status: 'OPEN',
  closed_at: null,
};

const SAMPLE_MESSAGE = {
  id: 101,
  conversation_id: 10,
  sender_id: 42,
  sender_name: 'Nguyễn Minh Anh',
  sender_role: 'CUSTOMER' as const,
  message_type: 'TEXT' as const,
  content: 'Tin nhắn trong cuộc trò chuyện trước',
  attachment_url: null,
  booking: null,
  is_read: true,
  read_at: '2026-12-02T10:01:00',
  client_temp_id: null,
  created_at: '2026-12-02T10:00:00',
};

describe('CustomerChatWidget conversation history', () => {
  it('loads and displays customer conversation history when opened', async () => {
    const listMyConversations = vi.fn().mockReturnValue(
      of({
        items: [SAMPLE_CONVERSATION],
        pagination: { page: 1, size: 20, total_items: 1, total_pages: 1 },
      }),
    );
    const listMessages = vi.fn().mockReturnValue(
      of({
        items: [SAMPLE_MESSAGE],
        pagination: { page: 1, size: 50, total_items: 1, total_pages: 1 },
      }),
    );
    const createOrGetActiveConversation = vi.fn().mockReturnValue(of(ACTIVE_CONVERSATION));
    const sendMessage = vi.fn().mockReturnValue(true);

    await TestBed.configureTestingModule({
      imports: [CustomerChatWidget],
      providers: [
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ id: 42 }),
            isLoggedIn: signal(true),
            roles: signal(['CUSTOMER']),
          },
        },
        {
          provide: BookingFlowService,
          useValue: { listMyBookings: () => of({ data: { items: [] } }) },
        },
        {
          provide: ChatApiService,
          useValue: {
            listMyConversations,
            createOrGetActiveConversation,
            listMessages,
            getPresence: () => of({ online_staff_count: 0, is_support_online: false }),
          },
        },
        {
          provide: ChatSocketService,
          useValue: {
            reconnectedCount: signal(0),
            watchPresence: () => of(null),
            watchConversation: () => of(),
            sendReadReceipt: () => true,
            sendTyping: () => true,
            sendMessage,
            connect: vi.fn(),
            disconnect: vi.fn(),
          },
        },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(CustomerChatWidget);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.chat-fab') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Hỗ trợ VinaFly');
    const historyButton = fixture.nativeElement.querySelector(
      '[aria-label="Xem lịch sử hội thoại"]',
    ) as HTMLButtonElement;
    historyButton.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(listMyConversations).toHaveBeenCalledWith(1, 20);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Tôi cần hỗ trợ đổi vé',
    );

    (fixture.nativeElement.querySelector('.chat-history__item') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(listMessages).toHaveBeenCalledWith(10, { page: 1, size: 50 });
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Tin nhắn trong cuộc trò chuyện trước',
    );
    expect(
      fixture.nativeElement.querySelector('.chat-msg__time')?.textContent?.trim(),
    ).toBe('17:00');

    (fixture.nativeElement.querySelector(
      '[aria-label="Xem lịch sử hội thoại"]',
    ) as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.chat-history__new') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    (fixture.nativeElement.querySelector(
      '[aria-label="Trả lời tin nhắn của Nguyễn Minh Anh"]',
    ) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Đang trả lời Nguyễn Minh Anh',
    );
    const input = fixture.nativeElement.querySelector('.chat-input') as HTMLTextAreaElement;
    input.value = 'Tôi muốn hỏi thêm';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.chat-send-btn') as HTMLButtonElement).click();
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ conversation_id: 10, reply_to_message_id: 101 }),
    );

    expect(createOrGetActiveConversation).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('.chat-history')).toBeNull();
  });

  it('clears input immediately on Enter, auto-scrolls on new WS message, and opens from notification deep-link', async () => {
    const convEvents$ = new Subject<ChatEventMessage>();
    const queryParamMap$ = new BehaviorSubject(
      convertToParamMap({ openChat: '1', conversationId: '10' }),
    );
    const sendMessage = vi.fn().mockReturnValue(true);
    const navigate = vi.fn().mockResolvedValue(true);
    const getConversationDetail = vi.fn().mockReturnValue(of(ACTIVE_CONVERSATION));

    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });

    try {
      await TestBed.configureTestingModule({
        imports: [CustomerChatWidget],
        providers: [
          {
            provide: ActivatedRoute,
            useValue: { queryParamMap: queryParamMap$.asObservable() },
          },
          {
            provide: Router,
            useValue: { navigate },
          },
          {
            provide: AuthService,
            useValue: {
              currentUser: signal({ id: 42 }),
              isLoggedIn: signal(true),
              roles: signal(['CUSTOMER']),
            },
          },
          {
            provide: BookingFlowService,
            useValue: { listMyBookings: () => of({ data: { items: [] } }) },
          },
          {
            provide: ChatApiService,
            useValue: {
              listMyConversations: () =>
                of({
                  items: [],
                  pagination: { page: 1, size: 5, total_items: 0, total_pages: 1 },
                }),
              getConversationDetail,
              createOrGetActiveConversation: () => of(ACTIVE_CONVERSATION),
              listMessages: () =>
                of({
                  items: [SAMPLE_MESSAGE],
                  pagination: { page: 1, size: 50, total_items: 1, total_pages: 1 },
                }),
              getPresence: () => of({ online_staff_count: 1, is_support_online: true }),
              markAsRead: () => of(null),
            },
          },
          {
            provide: ChatSocketService,
            useValue: {
              reconnectedCount: signal(0),
              watchPresence: () => of(null),
              watchConversation: () => convEvents$.asObservable(),
              sendReadReceipt: () => true,
              sendTyping: () => true,
              sendMessage,
              connect: vi.fn(),
              disconnect: vi.fn(),
            },
          },
          { provide: MatSnackBar, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(CustomerChatWidget);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      // Deep-link tự động mở widget và tải hội thoại 10
      expect(getConversationDetail).toHaveBeenCalledWith(10);
      expect(fixture.nativeElement.querySelector('.chat-panel')).toBeTruthy();

      const input = fixture.nativeElement.querySelector('.chat-input') as HTMLTextAreaElement;
      input.value = 'Xin chào nhân viên';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();

      // Shift+Enter không gửi
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true }),
      );
      expect(sendMessage).not.toHaveBeenCalled();

      // Enter gửi và xóa sạch textarea ngay lập tức
      const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
      input.dispatchEvent(enterEvent);
      fixture.detectChanges();

      expect(enterEvent.defaultPrevented).toBe(true);
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ conversation_id: 10, content: 'Xin chào nhân viên' }),
      );
      expect(input.value).toBe('');

      // Tin nhắn mới qua WebSocket tự cuộn xuống đáy
      const body = fixture.nativeElement.querySelector('.chat-panel__body') as HTMLDivElement;
      Object.defineProperty(body, 'scrollHeight', { value: 840, configurable: true });
      body.scrollTop = 0;

      convEvents$.next({
        event_type: 'MESSAGE_NEW',
        conversation_id: 10,
        message: {
          ...SAMPLE_MESSAGE,
          id: 102,
          sender_id: 7,
          sender_name: 'Nhân viên hỗ trợ',
          sender_role: 'STAFF',
          content: 'Chào bạn, mình hỗ trợ ngay nhé!',
        },
        conversation: null,
        actor_id: 7,
        actor_name: 'Nhân viên hỗ trợ',
        actor_role: 'STAFF',
        is_typing: null,
        occurred_at: '2026-12-04T08:05:00Z',
      });
      fixture.detectChanges();

      expect(body.scrollTop).toBe(840);
    } finally {
      rafSpy.mockRestore();
    }
  });
});
