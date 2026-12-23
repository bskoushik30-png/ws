import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import pkg from 'whatsapp-web.js';
import { env, getUploadsDir } from '../config/env.js';
import {
  IMessagingProvider,
  MessageAckStatus,
  ProviderEvents,
  ProviderStatus,
  SendMessagePayload,
  SendMessageResult,
  SyncedWhatsAppChat,
  SyncedWhatsAppMessage,
} from './messaging.interface.js';

const { Client, LocalAuth, MessageMedia } = pkg;

export class WhatsAppWebProvider implements IMessagingProvider {
  readonly type = 'whatsapp_web' as const;
  private client: InstanceType<typeof Client> | null = null;
  private isInitializing = false;
  private initToken = 0;
  private wasConnected = false;
  private hasRetriedFresh = false;
  private isAutoRecovering = false;
  private status: ProviderStatus = {
    state: 'disconnected',
    providerType: 'whatsapp_web',
  };

  constructor(
    private readonly orgId: string,
    private readonly events: ProviderEvents,
    private readonly userId: string = 'default'
  ) {}

  private getClientId(): string {
    // Keep clientId short so Windows MAX_PATH (260 chars) never breaks Chromium IndexedDB/LevelDB
    const hash = crypto
      .createHash('sha256')
      .update(`${this.orgId}:${this.userId}`)
      .digest('hex')
      .slice(0, 12);
    return `wa_${hash}`;
  }

  private getSessionPath(): string {
    return path.resolve(env.WWEBJS_SESSION_DIR, `session-${this.getClientId()}`);
  }

  private async clearSessionDir(): Promise<void> {
    const sessionPath = this.getSessionPath();
    try {
      await fs.rm(sessionPath, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 250,
      });
    } catch (err) {
      console.warn(
        `[WhatsAppWebProvider] Could not remove session dir ${sessionPath}, attempting rename:`,
        err instanceof Error ? err.message : err
      );
      try {
        await fs.rename(sessionPath, `${sessionPath}.stale.${Date.now()}`);
      } catch (renameErr) {
        console.error(
          `[WhatsAppWebProvider] Failed to rename locked session dir ${sessionPath}:`,
          renameErr instanceof Error ? renameErr.message : renameErr
        );
      }
    }
  }

  private async clearLockFiles(): Promise<void> {
    const sessionPath = this.getSessionPath();
    for (const lockFile of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile']) {
      await fs.rm(path.join(sessionPath, lockFile), { force: true }).catch(() => {});
    }
  }

  private buildClient() {
    return new Client({
      authStrategy: new LocalAuth({
        clientId: this.getClientId(),
        dataPath: path.resolve(env.WWEBJS_SESSION_DIR),
      }),
      // Pin a pre-/login/ WhatsApp Web build to avoid WAWebSocketModel timeout on /login/
      webVersion: '2.3000.1054966512-alpha',
      webVersionCache: {
        type: 'remote',
        remotePath:
          'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/{version}.html',
      },
      authTimeoutMs: 60_000,
      puppeteer: {
        headless: true,
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
        protocolTimeout: 60_000,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-software-rasterizer',
        ],
      },
    });
  }

  async connect(orgId: string, opts?: { fresh?: boolean; _isRetry?: boolean }): Promise<void> {
    if (this.isInitializing) return;
    this.isInitializing = true;

    if (!opts?._isRetry) {
      this.hasRetriedFresh = false;
      this.isAutoRecovering = false;
    }

    try {
      if (this.client) {
        const old = this.client;
        this.client = null;
        await old.destroy().catch(() => {});
      }

      this.wasConnected = false;

      if (opts?.fresh || this.status.lastError?.includes('LOGOUT') || this.status.lastError?.includes('logged out')) {
        console.log(`[WhatsAppWebProvider] Starting fresh session for org=${orgId} user=${this.userId}`);
        await this.clearSessionDir();
      } else {
        await this.clearLockFiles();
      }

      const client = this.buildClient();
      const myToken = ++this.initToken;
      this.client = client;
      this.status = {
        state: 'authenticating',
        providerType: 'whatsapp_web',
        qrDataUrl: undefined,
        qrExpiresAt: undefined,
        lastError: undefined,
      };
      this.events.onStatusChange(orgId, this.status);

      client.on('qr', async (qr: string) => {
        if (this.client !== client) return;
        console.log(`[WhatsAppWebProvider] QR received for org=${orgId} user=${this.userId}`);
        try {
          const qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
          this.status = {
            state: 'waiting_for_qr',
            providerType: 'whatsapp_web',
            qrDataUrl,
            qrExpiresAt: new Date(Date.now() + 45_000).toISOString(),
            lastError: undefined,
          };
          this.events.onStatusChange(orgId, this.status);
        } catch (err) {
          console.error(`[WhatsAppWebProvider] QR render error user=${this.userId}:`, err);
        }
      });

      client.on('loading_screen', (percent: number, message: string) => {
        if (this.client !== client) return;
        console.log(`[WhatsAppWebProvider] Loading ${percent}% (${message}) user=${this.userId}`);
      });

      client.on('authenticated', () => {
        if (this.client !== client) return;
        console.log(`[WhatsAppWebProvider] Authenticated org=${orgId} user=${this.userId}, syncing session...`);
        this.status = {
          state: 'authenticating',
          providerType: 'whatsapp_web',
          qrDataUrl: undefined,
          qrExpiresAt: undefined,
          lastError: undefined,
        };
        this.events.onStatusChange(orgId, this.status);
      });

      client.on('ready', () => {
        if (this.client !== client) return;
        const info = client.info;
        this.wasConnected = true;
        this.hasRetriedFresh = false;
        this.isAutoRecovering = false;
        console.log(`[WhatsAppWebProvider] Ready org=${orgId} user=${this.userId}: +${info?.wid?.user}`);
        this.status = {
          state: 'connected',
          providerType: 'whatsapp_web',
          phoneNumber: info?.wid?.user ? `+${info.wid.user}` : undefined,
          accountName: info?.pushname || undefined,
          qrDataUrl: undefined,
          qrExpiresAt: undefined,
          lastError: undefined,
        };
        this.events.onStatusChange(orgId, this.status);
      });

      client.on('auth_failure', (msg: string) => {
        if (this.client !== client) return;
        console.error(`[WhatsAppWebProvider] auth_failure user=${this.userId}:`, msg);
        this.status = {
          state: 'authentication_failed',
          providerType: 'whatsapp_web',
          qrDataUrl: undefined,
          qrExpiresAt: undefined,
          lastError: msg,
        };
        this.events.onStatusChange(orgId, this.status);
      });

      client.on('disconnected', async (reason: string) => {
        if (this.client !== client) return;
        const reasonStr = String(reason);
        console.warn(`[WhatsAppWebProvider] Disconnected org=${orgId} user=${this.userId}: ${reasonStr}`);

        const wasStaleSession = reasonStr === 'LOGOUT' && !this.wasConnected;
        this.client = null;
        this.wasConnected = false;

        await client.destroy().catch(() => {});
        // Allow Windows Chromium child processes to release IndexedDB handles
        await new Promise((r) => setTimeout(r, 350));

        if (reasonStr === 'LOGOUT') {
          await this.clearSessionDir();
        }

        // If a saved session was revoked before we even connected, automatically wipe & generate a fresh QR once
        if (wasStaleSession && !this.hasRetriedFresh && !this.isAutoRecovering) {
          this.hasRetriedFresh = true;
          this.isAutoRecovering = true;
          this.isInitializing = false;
          console.log(`[WhatsAppWebProvider] Stale session logged out for user=${this.userId}; auto-restarting fresh for QR...`);
          this.status = {
            state: 'reconnecting',
            providerType: 'whatsapp_web',
            qrDataUrl: undefined,
            qrExpiresAt: undefined,
            lastError: undefined,
          };
          this.events.onStatusChange(orgId, this.status);
          void this.connect(orgId, { fresh: true, _isRetry: true }).finally(() => {
            this.isAutoRecovering = false;
          });
          return;
        }

        this.status = {
          state: 'disconnected',
          providerType: 'whatsapp_web',
          qrDataUrl: undefined,
          qrExpiresAt: undefined,
          lastError:
            reasonStr === 'LOGOUT'
              ? 'Session logged out from WhatsApp. Click "Generate QR / Connect" to link again.'
              : reasonStr,
        };
        this.events.onStatusChange(orgId, this.status);
      });

      client.on('message_create', async (msg) => {
        if (this.client !== client) return;
        const peerId = msg.fromMe ? msg.to : msg.from;
        if (!peerId || peerId.endsWith('@g.us') || peerId === 'status@broadcast') return;

        const bodyText = (msg.body || '').trim() || (msg.hasMedia ? `[${msg.type || 'Media'}]` : '');
        if (!bodyText) return;

        let digits = peerId.replace(/@.*/, '');
        const contact = msg.fromMe
          ? await client.getContactById(peerId).catch(() => null)
          : await msg.getContact().catch(() => null);
        if (peerId.endsWith('@lid')) {
          if (contact?.number) {
            digits = contact.number;
          } else {
            const lidMap = await client.getContactLidAndPhone([peerId]).catch(() => null);
            const pn = lidMap?.[0]?.pn?.replace(/@.*/, '');
            if (pn) digits = pn;
          }
        }
        const senderName = contact?.pushname || contact?.name || undefined;
        const direction = msg.fromMe ? 'outbound' : 'inbound';
        console.log(`[WhatsAppWebProvider] ${direction} message ${peerId} (+${digits}): ${bodyText.slice(0, 80)}`);
        this.events.onInboundMessage(orgId, {
          fromPhone: `+${digits}`,
          chatId: peerId,
          senderName,
          body: bodyText,
          externalId: msg.id._serialized,
          timestamp: new Date((msg.timestamp || Date.now() / 1000) * 1000).toISOString(),
          direction,
        });
      });

      client.on('message_ack', (msg, ack) => {
        if (this.client !== client) return;
        let status: MessageAckStatus | null = null;
        if (ack === 1) status = 'sent';
        else if (ack === 2) status = 'delivered';
        else if (ack === 3) status = 'read';
        else if (ack < 0) status = 'failed';
        if (status) {
          this.events.onMessageAck(orgId, {
            externalId: msg.id._serialized,
            status,
          });
        }
      });

      // Initialize asynchronously so HTTP /connect returns immediately; QR arrives via Socket.IO/polling
      void client
        .initialize()
        .catch((err: unknown) => {
          if (this.client !== client) return;
          const msg = err instanceof Error ? err.message : 'Failed to initialize WhatsApp Web client';
          console.error(`[WhatsAppWebProvider] initialize error user=${this.userId}:`, msg);
          this.client = null;
          void client.destroy().catch(() => {});
          this.status = {
            state: 'authentication_failed',
            providerType: 'whatsapp_web',
            lastError: msg,
          };
          this.events.onStatusChange(orgId, this.status);
        })
        .finally(() => {
          if (this.initToken === myToken) {
            this.isInitializing = false;
          }
        });
    } catch (err) {
      this.isInitializing = false;
      throw err;
    }
  }

  async reconnect(orgId: string): Promise<void> {
    this.status = { state: 'reconnecting', providerType: 'whatsapp_web', lastError: undefined };
    this.events.onStatusChange(orgId, this.status);
    await this.connect(orgId);
  }

  async logout(orgId: string): Promise<void> {
    this.isInitializing = false;
    this.wasConnected = false;
    this.hasRetriedFresh = false;
    this.isAutoRecovering = false;
    if (this.client) {
      const old = this.client;
      this.client = null;
      await old.logout().catch(() => {});
      await old.destroy().catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 350));
    await this.clearSessionDir();

    this.status = { state: 'disconnected', providerType: 'whatsapp_web', lastError: undefined };
    this.events.onStatusChange(orgId, this.status);
  }

  async destroy(): Promise<void> {
    if (this.client) {
      const old = this.client;
      this.client = null;
      await old.destroy().catch(() => {});
    }
  }

  getStatus(): ProviderStatus {
    return this.status;
  }

  async fetchRecentChats(opts?: { chatLimit?: number; messageLimit?: number }): Promise<SyncedWhatsAppChat[]> {
    if (!this.client || this.status.state !== 'connected') {
      throw new Error('WhatsApp Web is not connected');
    }
    const chatLimit = opts?.chatLimit ?? 25;
    const messageLimit = opts?.messageLimit ?? 25;
    const allChats = await this.client.getChats();
    const directChats = allChats
      .filter((c) => !c.isGroup && !c.id._serialized.endsWith('@g.us') && c.id._serialized !== 'status@broadcast')
      .slice(0, chatLimit);

    const results: SyncedWhatsAppChat[] = [];
    for (const chat of directChats) {
      try {
        const chatId = chat.id._serialized;
        let digits = chat.id.user || chatId.replace(/@.*/, '');
        const contact = await chat.getContact().catch(() => null);
        if (chatId.endsWith('@lid')) {
          if (contact?.number) {
            digits = contact.number;
          } else {
            const lidMap = await this.client.getContactLidAndPhone([chatId]).catch(() => null);
            const pn = lidMap?.[0]?.pn?.replace(/@.*/, '');
            if (pn) digits = pn;
          }
        }
        const senderName = chat.name || contact?.pushname || contact?.name || undefined;
        const rawMsgs = await chat.fetchMessages({ limit: messageLimit }).catch(() => []);
        const messages: SyncedWhatsAppMessage[] = [];
        for (const m of rawMsgs) {
          const body = (m.body || '').trim() || (m.hasMedia ? `[${m.type || 'Media'}]` : '');
          if (!body) continue;
          let status: MessageAckStatus = 'sent';
          if (m.ack === 2) status = 'delivered';
          else if (m.ack === 3) status = 'read';
          else if (typeof m.ack === 'number' && m.ack < 0) status = 'failed';
          messages.push({
            externalId: m.id._serialized,
            direction: m.fromMe ? 'outbound' : 'inbound',
            body,
            timestamp: new Date((m.timestamp || Date.now() / 1000) * 1000).toISOString(),
            status,
          });
        }
        if (messages.length > 0) {
          results.push({
            chatId,
            fromPhone: `+${digits}`,
            senderName,
            unreadCount: chat.unreadCount ?? 0,
            messages,
          });
        }
      } catch (err) {
        console.warn('[WhatsAppWebProvider] Skipping chat during sync:', err instanceof Error ? err.message : err);
      }
    }
    return results;
  }

  async sendMessage(payload: SendMessagePayload): Promise<SendMessageResult> {
    const client = this.client;
    if (!client || this.status.state !== 'connected') {
      return { externalId: '', status: 'failed', error: 'WhatsApp Web is not connected' };
    }

    const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((_, reject) =>
          setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms)
        ),
      ]);

    const sendOnce = async (targetChatId: string) => {
      if (payload.mediaUrl) {
        let media;
        const uploadsMatch = payload.mediaUrl.match(/\/uploads\/([a-zA-Z0-9._-]+)$/);
        if (uploadsMatch) {
          media = MessageMedia.fromFilePath(path.join(getUploadsDir(), uploadsMatch[1]));
        } else {
          media = await MessageMedia.fromUrl(payload.mediaUrl, { unsafeMime: true });
        }
        return withTimeout(
          client.sendMessage(targetChatId, media, {
            caption: payload.body,
            sendSeen: false,
            linkPreview: false,
          }),
          30_000,
          'WhatsApp media send'
        );
      }
      return withTimeout(
        client.sendMessage(targetChatId, payload.body, {
          sendSeen: false,
          linkPreview: false,
        }),
        30_000,
        'WhatsApp send'
      );
    };

    const t0 = Date.now();
    try {
      const digits = payload.toPhone.replace(/\D/g, '');
      // Skip blocking getNumberId() RPC on the fast path (32ms–85ms)
      let chatId =
        payload.chatId || (digits.length >= 14 ? `${digits}@lid` : `${digits}@c.us`);

      console.log(`[WhatsAppWebProvider] sendMessage start chatId=${chatId} hasMedia=${Boolean(payload.mediaUrl)}`);

      let sentMsg;
      try {
        sentMsg = await sendOnce(chatId);
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        // Only fall back to getNumberId() when WhatsApp explicitly rejects the WID/LID format
        if (!payload.chatId && /no lid|invalid wid|not registered/i.test(firstMsg)) {
          const resolved = await withTimeout(
            client.getNumberId(digits).catch(() => null),
            6_000,
            'WhatsApp number lookup'
          ).catch(() => null);
          if (resolved?._serialized && resolved._serialized !== chatId) {
            chatId = resolved._serialized;
            sentMsg = await sendOnce(chatId);
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }
      console.log(`[WhatsAppWebProvider] sendMessage ok chatId=${chatId} t=${Date.now() - t0}ms id=${sentMsg.id._serialized}`);
      return { externalId: sentMsg.id._serialized, status: 'sent' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send message';
      const sockState = await withTimeout(client.getState().catch(() => 'UNKNOWN'), 3_000, 'getState').catch(() => 'TIMEOUT');
      console.error(`[WhatsAppWebProvider] sendMessage failed t=${Date.now() - t0}ms state=${sockState} err=${msg}`);
      return {
        externalId: '',
        status: 'failed',
        error: msg,
      };
    }
  }
}
