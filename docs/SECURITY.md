# Security design

TaskFlow is a single-user personal task manager, but it stores personal data behind accounts, so the API is built to the
standard of any public web service. This document records what is protected, how, and what is still open.
It expands the security requirements in [REQUIREMENTS.md](REQUIREMENTS.md). To report a vulnerability, see
the [security policy](../.github/SECURITY.md).

## Threats and controls

| Threat | Control | Where |
| --- | --- | --- |
| Stolen database leaks passwords | bcrypt (cost 12) with a per-hash salt; passwords over 72 bytes rejected (bcrypt truncates) | `services/passwords.ts` |
| Stolen database leaks sessions | Refresh tokens are 384-bit random values stored only as SHA-256 hashes | `services/tokens.ts`, `models/RefreshToken.ts` |
| Token theft via XSS | Access and refresh tokens live in `HttpOnly` cookies, never in `localStorage` or JS memory | `services/cookies.ts` |
| Long-lived stolen token | Access token expires in 15 min; refresh tokens rotate on every use and keep their original 30-day expiry | `services/tokens.ts` |
| Replayed refresh token | Reuse of an already-rotated token revokes the whole token family (both thief and owner must sign in again); a race between two refreshes is settled atomically | `rotateRefreshToken` |
| Forged JWT | HS256 only (`alg: none` and algorithm swapping rejected), issuer and audience checked, secret ≥ 32 chars enforced at boot | `verifyAccessToken`, `config/env.ts` |
| Cross-site request forgery | `SameSite` cookies + Origin allow-list + double-submit CSRF token in the `X-CSRF-Token` header on every unsafe request, including sign-in | `middleware/csrf.ts` |
| Cookie injection from a sibling subdomain | `__Host-` / `__Secure-` cookie prefixes in production | `services/cookies.ts` |
| Password guessing | 20 failed sign-ins per IP per 15 min (shared with code checks); account locks for 15 min after 10 consecutive failures | `middleware/rateLimit.ts`, `auth.controller.ts` |
| Stolen or guessed password | Two-step sign-in: a correct password only emails a 6-digit code; the session starts when the code comes back (AUTH-6). The code email also warns the owner that someone has the password | `login`, `verifyLogin` |
| Guessing a one-time code | 5 tries per code, counted atomically before the comparison (parallel guesses cannot exceed it), then the challenge is deleted; codes expire after 10 min and work once; 20 failed attempts per IP per 15 min | `services/otp.ts`, `middleware/rateLimit.ts` |
| Stolen database leaks codes | Codes stored only as HMAC-SHA256 keyed with a secret derived from `JWT_ACCESS_SECRET` and bound to their challenge; challenge tokens stored only as SHA-256 | `services/otp.ts`, `models/OtpChallenge.ts` |
| Code phished or read over a shoulder | The code only works in the browser holding the matching HttpOnly `tf_otp` challenge cookie (path `/api/auth`) | `services/cookies.ts` |
| A sign-in code reused to reset the password | Every challenge has a purpose (`login` or `reset`) and is only accepted by its own endpoint | `verifyChallenge` |
| Account enumeration via "Forgot password?" | Same status, body and cookie for every email; unknown emails get a challenge that can never succeed; the email is sent after the response so timing does not differ | `forgotPassword` |
| Inbox flooding through code requests | 10 code requests per IP per 15 min (every request counts), 60 s between resends, 5 codes per challenge, 10 code emails per account per hour | `middleware/rateLimit.ts`, `claimCodeEmail` |
| Attacker keeps a session after the password is reset | A reset revokes every refresh token of the account, clears the lockout, deletes pending codes and emails a "password changed" notice | `resetPassword` |
| Codes sent over a plain connection | The Gmail API transport uses HTTPS only; SMTP uses implicit TLS (465) or must upgrade with STARTTLS (587, `requireTLS`); production refuses to boot without one of them | `services/gmail.ts`, `services/mailer.ts`, `config/env.ts` |
| Mail credentials misused | The Gmail OAuth token is limited to the `gmail.send` scope of a dedicated account (it cannot read any inbox); token-endpoint errors are reduced to their error code before they can reach a log | `services/gmail.ts` |
| Bypassing the web host to call the API directly | The web host forwards `/api/*` with an `x-origin-secret` header it sets itself; the API refuses every request without the right value (timing-safe compare) except `/api/health`, production refuses to boot without the secret, and the header is redacted from logs | `middleware/originSecret.ts`, `web/vercel.json` |
| Script injection in the web app | Content-Security-Policy `default-src 'self'`, `script-src 'self'`, no inline scripts or styles, Google Fonts as the only third-party origins, `frame-ancestors 'none'`, plus HSTS and `nosniff` | `web/vercel.json` |
| Account enumeration via sign-in | Same message and same work (dummy bcrypt compare) for unknown email and wrong password | `login` |
| NoSQL operator injection | Strict zod schemas reject non-string values and unknown keys; Mongoose `sanitizeFilter` wraps any stray `$` operator; intentional operators are marked with `mongoose.trusted()` | `schemas/index.ts`, `db/connect.ts` |
| Reading or editing another user's data (IDOR) | Every query is scoped by `userId` from the verified token; foreign ids return 404; category and priority ids are checked for ownership before they are attached to a task | controllers, `tests/tasks.test.ts` |
| Mass assignment | Unknown body fields are rejected (`z.strictObject`) | `schemas/index.ts` |
| Oversized payloads / ReDoS | 100 kB JSON limit, length limits on every field, search text escaped before it becomes a regex | `app.ts`, `tasks.controller.ts` |
| Leaking internals | Generic 500 messages in production, `x-powered-by` off, secrets redacted from logs, `Cache-Control: no-store` | `middleware/error.ts`, `utils/logger.ts` |
| Clickjacking, MIME sniffing, etc. | Helmet headers with a deny-all CSP (the API serves JSON only) | `app.ts` |
| Session theft from the web app | The React client never reads or stores tokens: it sends cookies with `credentials: 'include'`, keeps the CSRF token in memory, and uses `localStorage` only for the theme. A Playwright test checks that page scripts cannot see the session cookies | `web/src/api/client.ts`, `web/e2e` |
| Stale CSRF token after a long idle | A 403 with code `CSRF` makes the client fetch a new token and retry once; any other 403 (for example a foreign `Origin`) is final | `middleware/csrf.ts`, `web/src/api/client.ts` |
| Weak deployment config | All config validated at boot; the server refuses to start with a missing, short, repetitive or placeholder secret, or `SameSite=None` outside production | `config/env.ts` |

## Known gaps / next steps

- **Sign-up reveals whether an email is registered.** This is a deliberate UX trade-off (the design shows
  "This email already has a desk"); it is rate-limited. Email verification would remove the need.
- **Sign-up does not verify the email.** A mistyped address works until the session ends, then sign-in codes go to the
  wrong inbox. Verifying the address with a code at sign-up would close this and the enumeration gap above.
- **Email is a single second factor.** Whoever controls the inbox can reset the password. An authenticator app (TOTP)
  or passkeys would be stronger; they are not in the current scope.
- **Rate limits are in-memory.** Fine for one instance; use a shared store (Redis) if the API is scaled out.
- **The web app's security headers depend on the host.** They are defined in `web/vercel.json`; another host
  needs the same headers configured.
- **The API sleeps on a free host.** Render's free tier stops the API after 15 idle minutes, which also clears the
  in-memory rate-limit counters. A paid instance or a shared store removes both.
- **Supply chain**: `npm audit` runs in CI, GitHub security alerts stay on, CodeQL
  scans every push and pull request, and gitleaks checks the full commit history for leaked secrets.
