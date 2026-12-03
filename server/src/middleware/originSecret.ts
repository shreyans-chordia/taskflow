import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Accepts only requests that came through the web host. Vercel forwards /api/* to the API and sets x-origin-secret,
 * replacing any value a visitor sent, so a request without the right value skipped Vercel and called the API's
 * public URL directly. The health check stays open for the host's uptime probe.
 *
 * Both sides are hashed before comparing so the comparison takes the same time whatever the header's length.
 */
export function requireOriginSecret(secret: string | undefined): RequestHandler {
  if (!secret) return (_req, _res, next) => next();
  const expected = digest(secret);
  return (req, res, next) => {
    if (req.path === '/api/health') return next();
    const given = req.get('x-origin-secret');
    if (given && timingSafeEqual(digest(given), expected)) return next();
    res.status(403).json({ error: { code: 'FORBIDDEN_ORIGIN', message: 'Requests must come through the TaskFlow web app.' } });
  };
}
