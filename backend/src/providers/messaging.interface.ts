export type ConnectionState =
  | 'disconnected'
  | 'waiting_for_qr'
  | 'authenticating'
  | 'connected'
  | 'reconnecting'
  | 'authentication_failed';

export type MessageAckStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface TemplateButton {
  type: 'url' | 'phone' | 'quick_reply';
  label: string;
  value?: string;
}

export interface TemplatePoll {
  question: string;
  options: string[];
}

export interface ProviderStatus {
  state: ConnectionState;
  providerType: 'whatsapp_web' | 'simulated' | 'meta_cloud_api';
  phoneNumber?: string;
  accountName?: string;
  qrDataUrl?: string;
  qrExpiresAt?: string;
  lastError?: string;
}

export interface SendMessagePayload {
  toPhone: string;
  chatId?: string;
  body: string;
  mediaUrl?: string;
  mediaBase64?: string;
  mediaMimeType?: string;
  mediaFilename?: string;
  buttons?: TemplateButton[];
  poll?: TemplatePoll;
}

export interface SendMessageResult {
  externalId: string;
  status: 'sent' | 'failed';
  error?: string;
}

export interface SyncedWhatsAppMessage {
  externalId: string;
  direction: 'inbound' | 'outbound';
  body: string;
  timestamp: string;
  status: MessageAckStatus;
}

export interface SyncedWhatsAppChat {
  chatId: string;
  fromPhone: string;
  senderName?: string;
  unreadCount: number;
  messages: SyncedWhatsAppMessage[];
}

export interface ProviderEvents {
  onStatusChange: (orgId: string, status: ProviderStatus) => void;
  onInboundMessage: (
    orgId: string,
    msg: {
      fromPhone: string;
      chatId?: string;
      senderName?: string;
      body: string;
      externalId: string;
      timestamp: string;
      direction?: 'inbound' | 'outbound';
    }
  ) => void;
  onMessageAck: (
    orgId: string,
    ack: { externalId: string; status: MessageAckStatus }
  ) => void;
  onReadySync?: (orgId: string) => void;
}

export interface IMessagingProvider {
  readonly type: 'whatsapp_web' | 'simulated' | 'meta_cloud_api';
  connect(orgId: string, opts?: { fresh?: boolean }): Promise<void>;
  reconnect(orgId: string): Promise<void>;
  logout(orgId: string): Promise<void>;
  destroy?(): Promise<void>;
  getStatus(): ProviderStatus;
  sendMessage(payload: SendMessagePayload): Promise<SendMessageResult>;
  fetchRecentChats?(opts?: { chatLimit?: number; messageLimit?: number }): Promise<SyncedWhatsAppChat[]>;
}
