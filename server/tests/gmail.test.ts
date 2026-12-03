import { describe, expect, it, vi } from 'vitest';
import { createGmailSender, GmailError } from '../src/services/gmail.js';

const config = { clientId: 'client-id', clientSecret: 'client-secret', refreshToken: 'refresh-token', from: 'TaskFlow <taskflow.desk@gmail.com>' };
const mail = { to: 'owner@example.com', subject: '123456 is your TaskFlow sign-in code', text: 'Use 123456', html: '<p>Use 123456</p>' };

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fakeGoogle(sendStatuses: number[] = [200]) {
  let tokens = 0;
  const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
      tokens += 1;
      return json(200, { access_token: `access-${tokens}`, expires_in: 3599 });
    }
    const status = sendStatuses.shift() ?? 200;
    return status === 200 ? json(200, { id: 'msg-1' }) : json(status, { error: { status: 'UNAUTHENTICATED' } });
  });
  return fetchMock;
}

describe('Gmail API mail transport', () => {
  it('exchanges the refresh token, then sends the message as base64url MIME', async () => {
    const fetchMock = fakeGoogle();
    await createGmailSender(config, fetchMock as unknown as typeof fetch)(mail);

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]!;
    expect(String(tokenUrl)).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(String(tokenInit!.body));
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe('refresh-token');

    const [sendUrl, sendInit] = fetchMock.mock.calls[1]!;
    expect(String(sendUrl)).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(new Headers(sendInit!.headers).get('authorization')).toBe('Bearer access-1');
    const raw = Buffer.from(JSON.parse(String(sendInit!.body)).raw, 'base64url').toString('utf8');
    expect(raw).toContain('To: owner@example.com');
    expect(raw).toContain('From: TaskFlow <taskflow.desk@gmail.com>');
    expect(raw).toContain('Subject: 123456 is your TaskFlow sign-in code');
    expect(raw).toContain('multipart/alternative');
  });

  it('reuses the access token until it expires', async () => {
    const fetchMock = fakeGoogle();
    const send = createGmailSender(config, fetchMock as unknown as typeof fetch);
    await send(mail);
    await send(mail);
    const tokenCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes('oauth2'));
    expect(tokenCalls).toHaveLength(1);
  });

  it('refreshes the token once and retries when Gmail answers 401', async () => {
    const fetchMock = fakeGoogle([401, 200]);
    await createGmailSender(config, fetchMock as unknown as typeof fetch)(mail);
    const sends = fetchMock.mock.calls.filter(([url]) => String(url).includes('messages/send'));
    expect(sends).toHaveLength(2);
    expect(new Headers(sends[1]![1]!.headers).get('authorization')).toBe('Bearer access-2');
  });

  it('throws without leaking tokens when the refresh token is rejected', async () => {
    const fetchMock = vi.fn(async () => json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }));
    const promise = createGmailSender(config, fetchMock as unknown as typeof fetch)(mail);
    await expect(promise).rejects.toBeInstanceOf(GmailError);
    await expect(promise).rejects.toThrow('HTTP 400 (invalid_grant)');
    await expect(promise).rejects.not.toThrow(/refresh-token|client-secret/);
  });

  it('throws when Gmail refuses the message', async () => {
    const fetchMock = fakeGoogle([403]);
    await expect(createGmailSender(config, fetchMock as unknown as typeof fetch)(mail)).rejects.toThrow('Gmail send failed with HTTP 403');
  });
});
