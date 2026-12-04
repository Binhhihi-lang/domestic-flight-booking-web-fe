import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { ChatConversation, ChatEventMessage } from '@core/models/chat.model';
import { AuthService } from '@core/services/auth.service';
import { ChatApiService } from '@core/services/chat-api.service';
import { ChatSocketService } from '@core/services/chat-socket.service';
import { SupportChatInbox } from '@features/admin/pages/support-chat/support-chat-inbox';

const OPEN_CONV: ChatConversation = {
  id: 25,
  customer_id: 99,
  customer_name: 'Trần Thu Hà',
  customer_email: 'ha@example.com',
  customer_phone: '0901234567',
  customer_avatar_url: null,
  assigned_staff_id: 7,
  assigned_staff_name: 'Nhân viên An',
  status: 'OPEN',
  last_message_preview: 'Cho mình hỏi đổi giờ bay',
  last_message_at: '2026-12-04T08:00:00Z',
  unread_customer_count: 0,
  unread_staff_count: 1,
  assigned_at: '2026-12-04T07:55:00Z',
  closed_at: null,
  booking: null,
  created_at: '2026-12-04T07:50:00Z',
  updated_at: '2026-12-04T08:00:00Z',
};

describe('SupportChatInbox — Enter clear, auto-scroll, deep-link', () => {
  it('clears textarea immediately on Enter, respects Shift+Enter and IME composition, and auto-scrolls on new WS message', async () => {
    const convEvents$ = new Subject<ChatEventMessage>();
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({}));
    const sendMessage = vi.fn().mockReturnValue(true);

    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });

    try {
      await TestBed.configureTestingModule({
        imports: [SupportChatInbox],
        providers: [
          provideRouter([]),
          {
            provide: ActivatedRoute,
            useValue: { queryParamMap: queryParamMap$.asObservable() },
          },
          {
            provide: AuthService,
            useValue: {
              currentUser: signal({ id: 7, full_name: 'Nhân viên An' }),
              isAdmin: signal(true),
            },
          },
          {
            provide: ChatApiService,
            useValue: {
              listSupportConversations: () =>
                of({
                  items: [OPEN_CONV],
                  pagination: { page: 1, size: 40, total_items: 1, total_pages: 1 },
                }),
              getConversationDetail: () => of(OPEN_CONV),
              listMessages: () =>
                of({
                  items: [
                    {
                      id: 1,
                      conversation_id: 25,
                      sender_id: 99,
                      sender_name: 'Trần Thu Hà',
                      sender_role: 'CUSTOMER' as const,
                      message_type: 'TEXT' as const,
                      content: 'Cho mình hỏi đổi giờ bay',
                      attachment_url: null,
                      booking: null,
                      is_read: false,
                      read_at: null,
                      client_temp_id: null,
                      created_at: '2026-12-04T08:00:00Z',
                    },
                  ],
                  pagination: { page: 1, size: 60, total_items: 1, total_pages: 1 },
                }),
              markAsRead: () => of(null),
            },
          },
          {
            provide: ChatSocketService,
            useValue: {
              connected: signal(true),
              reconnectedCount: signal(0),
              connect: vi.fn(),
              watchQueue: () => of(),
              watchConversation: () => convEvents$.asObservable(),
              sendMessage,
              sendTyping: () => true,
              sendReadReceipt: () => true,
            },
          },
          { provide: MatSnackBar, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(SupportChatInbox);
      fixture.detectChanges();

      // Mở hội thoại bằng click
      (fixture.nativeElement.querySelector('.conv-item') as HTMLButtonElement).click();
      fixture.detectChanges();

      const textarea = fixture.nativeElement.querySelector('.composer-input') as HTMLTextAreaElement;
      expect(textarea).toBeTruthy();

      // Nhập chữ và bấm Shift+Enter -> KHÔNG gửi
      textarea.value = 'Xin chào khách hàng';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();

      const shiftEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        cancelable: true,
      });
      textarea.dispatchEvent(shiftEnter);
      expect(sendMessage).not.toHaveBeenCalled();
      expect(textarea.value).toBe('Xin chào khách hàng');

      // Đang gõ IME (isComposing = true) -> KHÔNG gửi
      const composingEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        cancelable: true,
      });
      textarea.dispatchEvent(composingEnter);
      expect(sendMessage).not.toHaveBeenCalled();

      // Bấm Enter -> preventDefault, gửi tin nhắn và xóa trắng textarea ngay lập tức
      const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
      textarea.dispatchEvent(enterEvent);
      fixture.detectChanges();

      expect(enterEvent.defaultPrevented).toBe(true);
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          conversation_id: 25,
          message_type: 'TEXT',
          content: 'Xin chào khách hàng',
        }),
      );
      expect(textarea.value).toBe('');

      // Giả lập tin nhắn mới đến qua WebSocket -> auto-scroll xuống cuối
      const feed = fixture.nativeElement.querySelector('.chat-feed') as HTMLDivElement;
      Object.defineProperty(feed, 'scrollHeight', { value: 960, configurable: true });
      feed.scrollTop = 0;

      convEvents$.next({
        event_type: 'MESSAGE_NEW',
        conversation_id: 25,
        message: {
          id: 2,
          conversation_id: 25,
          sender_id: 99,
          sender_name: 'Trần Thu Hà',
          sender_role: 'CUSTOMER',
          message_type: 'TEXT',
          content: 'Cảm ơn nhân viên!',
          attachment_url: null,
          booking: null,
          is_read: false,
          read_at: null,
          client_temp_id: null,
          created_at: '2026-12-04T08:01:00Z',
        },
        conversation: null,
        actor_id: 99,
        actor_name: 'Trần Thu Hà',
        actor_role: 'CUSTOMER',
        is_typing: null,
        occurred_at: '2026-12-04T08:01:00Z',
      });
      fixture.detectChanges();

      expect(feed.scrollTop).toBe(960);
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('opens target conversation from ?conversationId query param (notification deep-link)', async () => {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ conversationId: '25' }));
    const getConversationDetail = vi.fn().mockReturnValue(of(OPEN_CONV));

    await TestBed.configureTestingModule({
      imports: [SupportChatInbox],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: queryParamMap$.asObservable() },
        },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ id: 7, full_name: 'Nhân viên An' }),
            isAdmin: signal(false),
          },
        },
        {
          provide: ChatApiService,
          useValue: {
            listSupportConversations: () =>
              of({
                items: [],
                pagination: { page: 1, size: 40, total_items: 0, total_pages: 1 },
              }),
            getConversationDetail,
            listMessages: () =>
              of({
                items: [],
                pagination: { page: 1, size: 60, total_items: 0, total_pages: 1 },
              }),
            markAsRead: () => of(null),
          },
        },
        {
          provide: ChatSocketService,
          useValue: {
            connected: signal(true),
            reconnectedCount: signal(0),
            connect: vi.fn(),
            watchQueue: () => of(),
            watchConversation: () => of(),
            sendMessage: () => true,
            sendTyping: () => true,
            sendReadReceipt: () => true,
          },
        },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(SupportChatInbox);
    fixture.detectChanges();

    expect(getConversationDetail).toHaveBeenCalledWith(25);
    const shell = fixture.nativeElement.querySelector('.inbox-shell') as HTMLElement;
    expect(shell.getAttribute('data-mobile-view')).toBe('chat');
    expect(fixture.nativeElement.textContent).toContain('Trần Thu Hà');
  });
});
