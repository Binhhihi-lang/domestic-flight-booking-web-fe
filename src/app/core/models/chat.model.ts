/**
 * Kiểu dữ liệu cho chức năng Chat Realtime Hỗ trợ Khách hàng (WebSocket + STOMP).
 * Toàn bộ thuộc tính dùng `snake_case` khớp 100% hợp đồng API Backend.
 */

export type ChatConversationStatus = 'WAITING' | 'OPEN' | 'CLOSED';

export type ChatMessageType = 'TEXT' | 'IMAGE' | 'BOOKING_CARD' | 'SYSTEM_NOTICE';

export type ChatSenderRole = 'CUSTOMER' | 'STAFF' | 'ADMIN' | 'SYSTEM';

export type ChatSupportTab = 'WAITING' | 'MINE' | 'ALL' | 'CLOSED';

export type ChatEventType =
  | 'MESSAGE_NEW'
  | 'TYPING'
  | 'READ_RECEIPT'
  | 'CONVERSATION_CREATED'
  | 'CONVERSATION_ASSIGNED'
  | 'CONVERSATION_UPDATED'
  | 'CONVERSATION_CLOSED'
  | 'STAFF_PRESENCE';

export interface ChatBookingSummary {
  id: number;
  booking_code: string;
  order_code: string | null;
  status: string;
  trip_type: string | null;
  total_amount: number | null;
  currency: string | null;
  created_at: string | null;
}

export interface ChatConversation {
  id: number;
  customer_id: number;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  customer_avatar_url: string | null;
  assigned_staff_id: number | null;
  assigned_staff_name: string | null;
  status: ChatConversationStatus;
  last_message_preview: string | null;
  last_message_at: string | null;
  unread_customer_count: number;
  unread_staff_count: number;
  assigned_at: string | null;
  closed_at: string | null;
  booking: ChatBookingSummary | null;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  sender_id: number | null;
  sender_name: string | null;
  sender_role: ChatSenderRole;
  message_type: ChatMessageType;
  content: string;
  attachment_url: string | null;
  reply_to?: ChatReplyPreview | null;
  booking: ChatBookingSummary | null;
  is_read: boolean;
  read_at: string | null;
  client_temp_id: string | null;
  created_at: string;
}

export interface ChatReplyPreview {
  id: number;
  sender_name: string | null;
  sender_role: ChatSenderRole;
  message_type: ChatMessageType;
  content: string;
  attachment_url: string | null;
}

export interface ChatEventMessage {
  event_type: ChatEventType;
  conversation_id: number | null;
  conversation: ChatConversation | null;
  message: ChatMessage | null;
  actor_id: number | null;
  actor_name: string | null;
  actor_role: string | null;
  is_typing: boolean | null;
  occurred_at: string;
}

export interface ChatAgent {
  id: number;
  full_name: string;
  email: string;
  avatar_url: string | null;
  role: string;
  online: boolean;
  is_online?: boolean;
  active_conversation_count: number;
}

export interface ChatPresence {
  online_staff_count: number;
  is_support_online: boolean;
  support_online?: boolean;
}

export interface CreateConversationRequest {
  booking_id?: number | null;
  initial_message?: string | null;
}

export interface SendChatMessageRequest {
  conversation_id: number;
  message_type?: ChatMessageType;
  content?: string | null;
  attachment_url?: string | null;
  booking_id?: number | null;
  client_temp_id?: string | null;
  reply_to_message_id?: number | null;
}

export interface ChatTypingRequest {
  conversation_id: number;
  is_typing: boolean;
}

export interface ChatReadRequest {
  conversation_id: number;
  last_read_message_id?: number | null;
}

export interface ReassignConversationRequest {
  target_staff_id: number;
}

export interface ChatAttachmentUploadResponse {
  attachment_url: string;
  url?: string;
}

export type ChatConnectionState = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING';
