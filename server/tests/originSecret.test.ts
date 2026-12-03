import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { requireOriginSecret } from '../src/middleware/originSecret.js';

const SECRET = 'Zq8vN2xLp4Rt7Kw1Ys9Hb3Mc6Df0Gj5Ae';

function appWith(secret: string | undefined) {
  const app = express();
  app.use(requireOriginSecret(secret));
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.get('/api/tasks', (_req, res) => res.json({ tasks: [] }));
  return app;
}

describe('origin secret (requests must come through the web host)', () => {
  it('refuses an API request with no x-origin-secret header', async () => {
    const res = await request(appWith(SECRET)).get('/api/tasks');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('refuses a wrong secret, including one of a different length', async () => {
    expect((await request(appWith(SECRET)).get('/api/tasks').set('x-origin-secret', SECRET.slice(0, -1) + 'x')).status).toBe(403);
    expect((await request(appWith(SECRET)).get('/api/tasks').set('x-origin-secret', 'short')).status).toBe(403);
  });

  it('lets a request with the right secret through', async () => {
    const res = await request(appWith(SECRET)).get('/api/tasks').set('x-origin-secret', SECRET);
    expect(res.status).toBe(200);
  });

  it('keeps the health check open for the host uptime probe', async () => {
    expect((await request(appWith(SECRET)).get('/api/health')).status).toBe(200);
  });

  it('does nothing when no secret is configured (local development and tests)', async () => {
    expect((await request(appWith(undefined)).get('/api/tasks')).status).toBe(200);
  });
});
