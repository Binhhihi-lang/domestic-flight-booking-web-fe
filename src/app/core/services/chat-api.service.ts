import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse, PageData } from '@core/models/api-response.model';
import {
  ChatAgent,
  ChatAttachmentUploadResponse,
  ChatConversation,
  ChatMessage,
  ChatPresence,
  ChatSupportTab,
  CreateConversationRequest,
  ReassignConversationRequest,
  SendChatMessageRequest,
} from '@core/models/chat.model';

/**
 * REST API service cho hệ thống Chat Hỗ trợ Khách hàng (`/api/chat/...`).
 * Tự động unwrap `ApiResponse<T>` trả về `data` trực tiếp cho các component.
 */
@Injectable({ providedIn: 'root' })
export class ChatApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiBaseUrl}/chat`;

  createOrGetActiveConversation(
    request: CreateConversationRequest = {},
  ): Observable<ChatConversation> {
    return this.http
      .post<ApiResponse<ChatConversation>>(`${this.baseUrl}/conversations`, request)
      .pipe(map((res) => res.data));
  }

  listMyConversations(page = 1, size = 20): Observable<PageData<ChatConversation>> {
    const params = new HttpParams().set('page', String(page)).set('size', String(size));
    return this.http
      .get<ApiResponse<PageData<ChatConversation>>>(`${this.baseUrl}/conversations/me`, { params })
      .pipe(map((res) => res.data));
  }

  listSupportConversations(
    tab: ChatSupportTab = 'WAITING',
    keyword = '',
    page = 1,
    size = 30,
  ): Observable<PageData<ChatConversation>> {
    let params = new HttpParams()
      .set('tab', tab)
      .set('page', String(page))
      .set('size', String(size));
    if (keyword.trim()) {
      params = params.set('keyword', keyword.trim());
    }
    return this.http
      .get<ApiResponse<PageData<ChatConversation>>>(`${this.baseUrl}/conversations`, { params })
      .pipe(map((res) => res.data));
  }

  getConversationDetail(conversationId: number): Observable<ChatConversation> {
    return this.http
      .get<ApiResponse<ChatConversation>>(`${this.baseUrl}/conversations/${conversationId}`)
      .pipe(map((res) => res.data));
  }

  listMessages(
    conversationId: number,
    options: { page?: number; size?: number; after_id?: number | null } = {},
  ): Observable<PageData<ChatMessage>> {
    let params = new HttpParams()
      .set('page', String(options.page ?? 1))
      .set('size', String(options.size ?? 50));
    if (options.after_id !== undefined && options.after_id !== null) {
      params = params.set('after_id', String(options.after_id));
    }
    return this.http
      .get<ApiResponse<PageData<ChatMessage>>>(
        `${this.baseUrl}/conversations/${conversationId}/messages`,
        { params },
      )
      .pipe(map((res) => res.data));
  }

  sendMessageRest(
    conversationId: number,
    payload: SendChatMessageRequest,
  ): Observable<ChatMessage> {
    return this.http
      .post<ApiResponse<ChatMessage>>(
        `${this.baseUrl}/conversations/${conversationId}/messages`,
        payload,
      )
      .pipe(map((res) => res.data));
  }

  assignConversation(conversationId: number): Observable<ChatConversation> {
    return this.http
      .post<ApiResponse<ChatConversation>>(
        `${this.baseUrl}/conversations/${conversationId}/assign`,
        {},
      )
      .pipe(map((res) => res.data));
  }

  releaseConversation(conversationId: number): Observable<ChatConversation> {
    return this.http
      .post<ApiResponse<ChatConversation>>(
        `${this.baseUrl}/conversations/${conversationId}/release`,
        {},
      )
      .pipe(map((res) => res.data));
  }

  reassignConversation(
    conversationId: number,
    payload: ReassignConversationRequest,
  ): Observable<ChatConversation> {
    return this.http
      .post<ApiResponse<ChatConversation>>(
        `${this.baseUrl}/conversations/${conversationId}/reassign`,
        payload,
      )
      .pipe(map((res) => res.data));
  }

  closeConversation(conversationId: number): Observable<ChatConversation> {
    return this.http
      .post<ApiResponse<ChatConversation>>(
        `${this.baseUrl}/conversations/${conversationId}/close`,
        {},
      )
      .pipe(map((res) => res.data));
  }

  markAsRead(conversationId: number): Observable<void> {
    return this.http
      .post<ApiResponse<unknown>>(`${this.baseUrl}/conversations/${conversationId}/read`, {})
      .pipe(map(() => undefined));
  }

  uploadAttachment(file: File): Observable<string> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http
      .post<ApiResponse<ChatAttachmentUploadResponse>>(`${this.baseUrl}/attachments`, formData)
      .pipe(map((res) => res.data?.attachment_url ?? res.data?.url ?? ''));
  }

  listAgents(): Observable<ChatAgent[]> {
    return this.http
      .get<ApiResponse<ChatAgent[]>>(`${this.baseUrl}/agents`)
      .pipe(map((res) => res.data ?? []));
  }

  getPresence(): Observable<ChatPresence> {
    return this.http
      .get<ApiResponse<ChatPresence>>(`${this.baseUrl}/presence`)
      .pipe(map((res) => res.data));
  }
}
