import QRCode from 'qrcode';
import { env } from '../config/env.js';
import {
  IMessagingProvider,
  ProviderEvents,
  ProviderStatus,
  SendMessagePayload,
  SendMessageResult,
} from './messaging.interface.js';

export class SimulatedMessagingProvider implements IMessagingProvider {
  readonly type = 'simulated' as const;
  private status: ProviderStatus = {
    state: 'disconnected',
    providerType: 'simulated',
  };
  private qrTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly orgId: string,
    private readonly events: ProviderEvents
  ) {}

  async connect(orgId: string): Promise<void> {
    if (this.qrTimer) clearTimeout(this.qrTimer);

    const qrDataUrl = await QRCode.toDataURL(`hindustan-connect-sim://${orgId}/${Date.now()}`);
    const qrExpiresAt = new Date(Date.now() + 45_000).toISOString();

    this.status = {
      state: 'waiting_for_qr',
      providerType: 'simulated',
      qrDataUrl,
      qrExpiresAt,
    };
    this.events.onStatusChange(orgId, this.status);

    // In simulated mode, transition to connected after 3 seconds for local dev verification
    this.qrTimer = setTimeout(() => {
      this.status = {
        state: 'connected',
        providerType: 'simulated',
        phoneNumber: env.DEFAULT_BUSINESS_PHONE,
        accountName: 'Hindustan Saw Mill (Simulated)',
      };
      this.events.onStatusChange(orgId, this.status);
    }, 3000);
  }

  async reconnect(orgId: string): Promise<void> {
    this.status = {
      ...this.status,
      state: 'reconnecting',
    };
    this.events.onStatusChange(orgId, this.status);
    await this.connect(orgId);
  }

  async logout(orgId: string): Promise<void> {
    if (this.qrTimer) clearTimeout(this.qrTimer);
    this.status = {
      state: 'disconnected',
      providerType: 'simulated',
    };
    this.events.onStatusChange(orgId, this.status);
  }

  getStatus(): ProviderStatus {
    return this.status;
  }

  async sendMessage(payload: SendMessagePayload): Promise<SendMessageResult> {
    if (this.status.state !== 'connected') {
      return { externalId: '', status: 'failed', error: 'Simulated WhatsApp is disconnected' };
    }
    const externalId = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Emit realistic simulated acks asynchronously
    setTimeout(() => {
      this.events.onMessageAck(this.orgId, { externalId, status: 'delivered' });
    }, 1200);

    return { externalId, status: 'sent' };
  }
}
