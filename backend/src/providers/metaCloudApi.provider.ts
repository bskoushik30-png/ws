import { env } from '../config/env.js';
import {
  IMessagingProvider,
  ProviderEvents,
  ProviderStatus,
  SendMessagePayload,
  SendMessageResult,
} from './messaging.interface.js';

interface MetaPhoneResponse {
  display_phone_number?: string;
  verified_name?: string;
  error?: { message?: string };
}

interface MetaSendResponse {
  messages?: Array<{ id?: string }>;
  error?: { message?: string; error_user_msg?: string; code?: number };
}

export class MetaCloudApiProvider implements IMessagingProvider {
  readonly type = 'meta_cloud_api' as const;
  private status: ProviderStatus = {
    state: 'disconnected',
    providerType: 'meta_cloud_api',
  };

  constructor(
    private readonly orgId: string,
    private readonly events: ProviderEvents
  ) {}

  private getBaseUrl(): string {
    return `https://graph.facebook.com/${env.META_API_VERSION}/${env.META_PHONE_NUMBER_ID}`;
  }

  private getHeaders(): Record<string, string> {
    return {
      Authorization: `Bearer ${env.META_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    };
  }

  async connect(orgId: string): Promise<void> {
    if (!env.META_PHONE_NUMBER_ID || !env.META_ACCESS_TOKEN) {
      this.status = {
        state: 'authentication_failed',
        providerType: 'meta_cloud_api',
        lastError: 'Missing META_PHONE_NUMBER_ID or META_ACCESS_TOKEN in backend environment variables.',
      };
      this.events.onStatusChange(orgId, this.status);
      return;
    }

    this.status = { state: 'authenticating', providerType: 'meta_cloud_api', lastError: undefined };
    this.events.onStatusChange(orgId, this.status);

    try {
      const res = await fetch(`${this.getBaseUrl()}?fields=display_phone_number,verified_name`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      const data = (await res.json()) as MetaPhoneResponse;

      if (!res.ok || data.error) {
        this.status = {
          state: 'authentication_failed',
          providerType: 'meta_cloud_api',
          lastError: data.error?.message || `Meta API HTTP ${res.status}`,
        };
        this.events.onStatusChange(orgId, this.status);
        return;
      }

      this.status = {
        state: 'connected',
        providerType: 'meta_cloud_api',
        phoneNumber: data.display_phone_number || env.DEFAULT_BUSINESS_PHONE,
        accountName: data.verified_name || 'Hindustan Saw Mill',
        lastError: undefined,
      };
      this.events.onStatusChange(orgId, this.status);
      console.log(
        `[MetaCloudApiProvider] Connected org=${orgId}: ${this.status.phoneNumber} (${this.status.accountName})`
      );
    } catch (err) {
      this.status = {
        state: 'authentication_failed',
        providerType: 'meta_cloud_api',
        lastError: err instanceof Error ? err.message : 'Failed to verify Meta Cloud API credentials',
      };
      this.events.onStatusChange(orgId, this.status);
    }
  }

  async reconnect(orgId: string): Promise<void> {
    await this.connect(orgId);
  }

  async logout(orgId: string): Promise<void> {
    this.status = {
      state: 'disconnected',
      providerType: 'meta_cloud_api',
      lastError: undefined,
    };
    this.events.onStatusChange(orgId, this.status);
  }

  getStatus(): ProviderStatus {
    return this.status;
  }

  async sendMessage(payload: SendMessagePayload): Promise<SendMessageResult> {
    if (!env.META_PHONE_NUMBER_ID || !env.META_ACCESS_TOKEN) {
      return {
        externalId: '',
        status: 'failed',
        error: 'Meta Cloud API credentials are not configured',
      };
    }

    const to = payload.toPhone.replace(/\D/g, '');
    if (!to) {
      return { externalId: '', status: 'failed', error: 'Invalid recipient phone number' };
    }

    const buttons = (payload.buttons ?? []).filter((b) => b.label.trim());
    const urlBtn = buttons.find((b) => b.type === 'url' && b.value?.trim());
    const replyBtns = buttons.filter((b) => b.type === 'quick_reply').slice(0, 3);
    const phoneBtns = buttons.filter((b) => b.type === 'phone' && b.value?.trim());

    let bodyPayload: Record<string, unknown>;

    if (urlBtn) {
      // Native Meta Call-to-Action URL button (bordered tappable button)
      const extraLines: string[] = [];
      for (const pb of phoneBtns) {
        extraLines.push(`📞 ${pb.label.trim()}: ${pb.value!.trim()}`);
      }
      const bodyText = extraLines.length
        ? `${payload.body.trim()}\n\n${extraLines.join('\n')}`
        : payload.body;

      const interactive: Record<string, unknown> = {
        type: 'cta_url',
        body: { text: bodyText.slice(0, 1024) },
        action: {
          name: 'cta_url',
          parameters: {
            display_text: urlBtn.label.trim().slice(0, 20),
            url: urlBtn.value!.trim(),
          },
        },
      };
      if (payload.mediaUrl && !payload.mediaUrl.includes('/uploads/')) {
        interactive.header = {
          type: 'image',
          image: { link: payload.mediaUrl },
        };
      }
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive,
      };
    } else if (replyBtns.length > 0) {
      // Native Meta Quick Reply buttons (up to 3 bordered tappable buttons)
      const extraLines: string[] = [];
      for (const pb of phoneBtns) {
        extraLines.push(`📞 ${pb.label.trim()}: ${pb.value!.trim()}`);
      }
      const bodyText = extraLines.length
        ? `${payload.body.trim()}\n\n${extraLines.join('\n')}`
        : payload.body;

      const interactive: Record<string, unknown> = {
        type: 'button',
        body: { text: bodyText.slice(0, 1024) },
        action: {
          buttons: replyBtns.map((b, idx) => ({
            type: 'reply',
            reply: {
              id: `btn_${idx + 1}_${b.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`,
              title: b.label.trim().slice(0, 20),
            },
          })),
        },
      };
      if (payload.mediaUrl && !payload.mediaUrl.includes('/uploads/')) {
        interactive.header = {
          type: 'image',
          image: { link: payload.mediaUrl },
        };
      }
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive,
      };
    } else if (payload.mediaUrl) {
      const isDoc = /\.pdf(\?|$)/i.test(payload.mediaUrl);
      bodyPayload = isDoc
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'document',
            document: {
              link: payload.mediaUrl,
              caption: payload.body.slice(0, 1024),
              filename: payload.mediaFilename || 'document.pdf',
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to,
            type: 'image',
            image: {
              link: payload.mediaUrl,
              caption: payload.body.slice(0, 1024),
            },
          };
    } else {
      bodyPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: {
          preview_url: true,
          body: payload.body,
        },
      };
    }

    try {
      const res = await fetch(`${this.getBaseUrl()}/messages`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(bodyPayload),
      });
      const data = (await res.json()) as MetaSendResponse;

      if (!res.ok || data.error) {
        const errMsg = data.error?.error_user_msg || data.error?.message || `Meta API HTTP ${res.status}`;
        console.error(`[MetaCloudApiProvider] Send failed to=${to}: ${errMsg}`);
        return { externalId: '', status: 'failed', error: errMsg };
      }

      const externalId = data.messages?.[0]?.id ?? '';
      return { externalId, status: 'sent' };
    } catch (err) {
      return {
        externalId: '',
        status: 'failed',
        error: err instanceof Error ? err.message : 'Meta Cloud API request failed',
      };
    }
  }
}
