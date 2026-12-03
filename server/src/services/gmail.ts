import MailComposer from 'nodemailer/lib/mail-composer';

/**
 * Sends email through the Gmail API over HTTPS (port 443).
 *
 * Hosts such as Render's free tier block outbound SMTP ports, so this transport talks to Google's REST API instead.
 * It uses an OAuth refresh token for a dedicated Gmail account, limited to the `gmail.send` scope: the token can send
 * mail as that account and cannot read its inbox.
 */
export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  from: string;
}

export interface GmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const TIMEOUT_MS = 10_000;
/** Refresh the access token this long before Google says it expires. */
const EXPIRY_MARGIN_MS = 60_000;

export class GmailError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'GmailError';
  }
}

/** Google's error body is a short JSON object; keep only its code words so no token or message text reaches a log. */
async function describeFailure(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string | { status?: string } };
    const code = typeof body.error === 'string' ? body.error : body.error?.status;
    return code ? ` (${code})` : '';
  } catch {
    return '';
  }
}

export function createGmailSender(config: GmailConfig, fetchImpl: typeof fetch = fetch) {
  let cached: { token: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && Date.now() < cached.expiresAt) return cached.token;
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      // invalid_grant here usually means the refresh token was revoked or expired (an OAuth app left in "Testing").
      throw new GmailError(`Gmail token refresh failed with HTTP ${res.status}${await describeFailure(res)}`, res.status);
    }
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new GmailError('Gmail token refresh returned no access token', res.status);
    cached = { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 - EXPIRY_MARGIN_MS };
    return cached.token;
  }

  async function buildRaw(mail: GmailMessage): Promise<string> {
    const mime = await new MailComposer({ from: config.from, ...mail }).compile().build();
    return mime.toString('base64url');
  }

  return async function send(mail: GmailMessage): Promise<void> {
    const raw = await buildRaw(mail);
    const post = async (token: string) =>
      fetchImpl(SEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

    let res = await post(await accessToken());
    if (res.status === 401) {
      // The cached token was revoked early: fetch a fresh one and try once more.
      cached = null;
      res = await post(await accessToken());
    }
    if (!res.ok) throw new GmailError(`Gmail send failed with HTTP ${res.status}${await describeFailure(res)}`, res.status);
  };
}
