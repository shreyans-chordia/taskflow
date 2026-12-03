import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * src/config/env.ts validates the environment at import time and exits on bad config, so each case runs it in a
 * fresh child process with only the variables under test.
 */
function boot(overrides: Record<string, string>) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', '-e', "import('./src/config/env.ts')"], {
    cwd: new URL('..', import.meta.url),
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'development',
      MONGODB_URI: 'mongodb://127.0.0.1:1/never-connected',
      DOTENV_CONFIG_PATH: 'no-such-file.env', // ignore any local .env
      ...overrides,
    },
    encoding: 'utf8',
  });
  return { code: result.status, stderr: result.stderr };
}

describe('JWT_ACCESS_SECRET validation at boot', () => {
  it('starts with a long random secret', () => {
    expect(boot({ JWT_ACCESS_SECRET: 'kS3v9QxZ2pLm7TnB4wYc8HdJ1fRgA6uE0oVi5' }).code).toBe(0);
  });

  it('refuses the placeholder copied from .env.example', () => {
    const { code, stderr } = boot({ JWT_ACCESS_SECRET: 'replace-me-with-a-long-random-string' });
    expect(code).toBe(1);
    expect(stderr).toContain('placeholder');
  });

  it('refuses a secret shorter than 32 characters', () => {
    expect(boot({ JWT_ACCESS_SECRET: 'kS3v9QxZ2pLm7TnB' }).code).toBe(1);
  });

  it('refuses a long but repetitive secret', () => {
    const { code, stderr } = boot({ JWT_ACCESS_SECRET: 'abababababababababababababababababab' });
    expect(code).toBe(1);
    expect(stderr).toContain('repetitive');
  });
});

describe('production boot checks for the deployment settings', () => {
  const prod = {
    NODE_ENV: 'production',
    JWT_ACCESS_SECRET: 'kS3v9QxZ2pLm7TnB4wYc8HdJ1fRgA6uE0oVi5',
    ORIGIN_SECRET: 'Zq8vN2xLp4Rt7Kw1Ys9Hb3Mc6Df0Gj5Ae',
    MAIL_TRANSPORT: 'gmail',
    GMAIL_CLIENT_ID: 'id.apps.googleusercontent.com',
    GMAIL_CLIENT_SECRET: 'client-secret',
    GMAIL_REFRESH_TOKEN: 'refresh-token',
  };

  it('starts with the Gmail API transport and an origin secret', () => {
    expect(boot(prod).code).toBe(0);
  });

  it('refuses MAIL_TRANSPORT=gmail without a refresh token', () => {
    const { code, stderr } = boot({ ...prod, GMAIL_REFRESH_TOKEN: '' });
    expect(code).toBe(1);
    expect(stderr).toContain('GMAIL_REFRESH_TOKEN');
  });

  it('refuses to start without ORIGIN_SECRET', () => {
    const { code, stderr } = boot({ ...prod, ORIGIN_SECRET: '' });
    expect(code).toBe(1);
    expect(stderr).toContain('ORIGIN_SECRET');
  });

  it('refuses an unexpanded $ORIGIN_SECRET placeholder', () => {
    const { code, stderr } = boot({ ...prod, ORIGIN_SECRET: '$ORIGIN_SECRET-padding-to-32-chars-xyz' });
    expect(code).toBe(1);
    expect(stderr).toContain('placeholder');
  });

  it('treats an empty ORIGIN_SECRET as unset outside production', () => {
    expect(boot({ JWT_ACCESS_SECRET: prod.JWT_ACCESS_SECRET, ORIGIN_SECRET: '' }).code).toBe(0);
  });

  it('still refuses the console transport in production', () => {
    expect(boot({ ...prod, MAIL_TRANSPORT: 'console' }).code).toBe(1);
  });
});
