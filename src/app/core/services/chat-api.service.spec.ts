import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ChatAgent,
  ChatConversation,
  ChatMessage,
  ChatPresence,
} from '@core/models/chat.model';
import { ChatApiService } from '@core/services/chat-api.service';

const BASE_URL = 'http://localhost:8080/api/chat';

const SAMPLE_CONV: ChatConversation = {
  id: 10,
  customer_id: 42,
  customer_name: 'Nguyễn Minh Anh',
  customer_email: 'anh@example.com',
  customer_phone: '0901234567',
  customer_avatar_url: null,
  assigned_staff_id: 5,
  assigned_staff_name: 'Trần Hỗ Trợ',
  status: 'OPEN',
  last_message_preview: 'Xin chào, tôi cần đổi giờ bay',
  last_message_at: '2026-12-02T10:00:00',
  unread_customer_count: 1,
  unread_staff_count: 2,
  assigned_at: '2026-12-02T09:55:00',
  closed_at: null,
  booking: null,
  created_at: '2026-12-02T09:50:00',
  updated_at: '2026-12-02T10:00:00',
};

const SAMPLE_MSG: ChatMessage = {
  id: 101,
  conversation_id: 10,
  sender_id: 42,
  sender_name: 'Nguyễn Minh Anh',
  sender_role: 'CUSTOMER',
  message_type: 'TEXT',
  content: 'Xin chào, tôi cần đổi giờ bay',
  attachment_url: null,
  booking: null,
  is_read: false,
  read_at: null,
  client_temp_id: 'tmp-1',
  created_at: '2026-12-02T10:00:00',
};

describe('ChatApiService — REST API /api/chat', () => {
  let service: ChatApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), ChatApiService],
    });
    service = TestBed.inject(ChatApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('createOrGetActiveConversation: gọi POST /api/chat/conversations và unwrap data', () => {
    let result: ChatConversation | undefined;
    service.createOrGetActiveConversation({ booking_id: 99 }).subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne(`${BASE_URL}/conversations`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ booking_id: 99 });
    req.flush({ code: 1000, message: 'Thành công', data: SAMPLE_CONV });

    expect(result).toEqual(SAMPLE_CONV);
  });

  it('listSupportConversations: truyền đúng tab, keyword, page, size', () => {
    let count = 0;
    service.listSupportConversations('WAITING', 'Minh Anh', 2, 15).subscribe((page) => {
      count = page.items.length;
    });

    const req = httpMock.expectOne(
      `${BASE_URL}/conversations?tab=WAITING&page=2&size=15&keyword=Minh%20Anh`,
    );
    expect(req.request.method).toBe('GET');
    req.flush({
      code: 1000,
      message: 'Thành công',
      data: {
        items: [SAMPLE_CONV],
        pagination: { page: 2, size: 15, total_items: 1, total_pages: 1 },
      },
    });

    expect(count).toBe(1);
  });

  it('listMessages: hỗ trợ tham số after_id để đồng bộ tin bị lỡ sau reconnect', () => {
    let received: ChatMessage[] = [];
    service.listMessages(10, { page: 1, size: 50, after_id: 99 }).subscribe((page) => {
      received = page.items;
    });

    const req = httpMock.expectOne(`${BASE_URL}/conversations/10/messages?page=1&size=50&after_id=99`);
    expect(req.request.method).toBe('GET');
    req.flush({
      code: 1000,
      message: 'Thành công',
      data: {
        items: [SAMPLE_MSG],
        pagination: { page: 1, size: 50, total_items: 1, total_pages: 1 },
      },
    });

    expect(received).toHaveLength(1);
    expect(received[0].id).toBe(101);
  });

  it('assign / release / reassign / close: gọi đúng endpoint hành động hội thoại', () => {
    service.assignConversation(10).subscribe();
    httpMock
      .expectOne({ method: 'POST', url: `${BASE_URL}/conversations/10/assign` })
      .flush({ code: 1000, message: 'OK', data: SAMPLE_CONV });

    service.releaseConversation(10).subscribe();
    httpMock
      .expectOne({ method: 'POST', url: `${BASE_URL}/conversations/10/release` })
      .flush({ code: 1000, message: 'OK', data: { ...SAMPLE_CONV, status: 'WAITING' } });

    service.reassignConversation(10, { target_staff_id: 7 }).subscribe();
    const reassignReq = httpMock.expectOne(`${BASE_URL}/conversations/10/reassign`);
    expect(reassignReq.request.method).toBe('POST');
    expect(reassignReq.request.body).toEqual({ target_staff_id: 7 });
    reassignReq.flush({ code: 1000, message: 'OK', data: SAMPLE_CONV });

    service.closeConversation(10).subscribe();
    httpMock
      .expectOne({ method: 'POST', url: `${BASE_URL}/conversations/10/close` })
      .flush({ code: 1000, message: 'OK', data: { ...SAMPLE_CONV, status: 'CLOSED' } });
  });

  it('uploadAttachment: gửi FormData tới /api/chat/attachments và trả về attachment_url', () => {
    const file = new File(['dummy'], 'ticket.png', { type: 'image/png' });
    let url = '';
    service.uploadAttachment(file).subscribe((res) => {
      url = res;
    });

    const req = httpMock.expectOne(`${BASE_URL}/attachments`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body instanceof FormData).toBe(true);
    req.flush({
      code: 1000,
      message: 'Thành công',
      data: { attachment_url: 'https://cdn.example.com/chat/ticket.png' },
    });

    expect(url).toBe('https://cdn.example.com/chat/ticket.png');
  });

  it('listAgents & getPresence: unwrap đúng danh sách nhân viên và trạng thái trực tuyến', () => {
    const agents: ChatAgent[] = [
      {
        id: 5,
        full_name: 'Trần Hỗ Trợ',
        email: 'staff@vinafly.vn',
        avatar_url: null,
        role: 'STAFF',
        online: true,
        active_conversation_count: 2,
      },
    ];
    let loadedAgents: ChatAgent[] = [];
    service.listAgents().subscribe((res) => {
      loadedAgents = res;
    });
    httpMock
      .expectOne(`${BASE_URL}/agents`)
      .flush({ code: 1000, message: 'OK', data: agents });
    expect(loadedAgents).toHaveLength(1);
    expect(loadedAgents[0].online).toBe(true);

    let presence: ChatPresence | undefined;
    service.getPresence().subscribe((res) => {
      presence = res;
    });
    httpMock
      .expectOne(`${BASE_URL}/presence`)
      .flush({
        code: 1000,
        message: 'OK',
        data: { online_staff_count: 3, is_support_online: true },
      });
    expect(presence).toEqual({ online_staff_count: 3, is_support_online: true });
  });
});
