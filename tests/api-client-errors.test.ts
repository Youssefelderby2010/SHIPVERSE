import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from '../src/client/api.ts';
import { isBootstrapStatus } from '../src/client/bootstrap.ts';
import { t } from '../src/client/i18n.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Response) {
  vi.stubGlobal('fetch', vi.fn(async () => response));
}

describe('client API error handling (no misleading "secret not set" state)', () => {
  it('rejects an HTML 200 (SPA fallback when no Worker serves /api/*) instead of returning {}', async () => {
    stubFetch(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    await expect(apiRequest('/api/auth/bootstrap-status')).rejects.toMatchObject({
      code: 'INVALID_API_RESPONSE',
    });
    await expect(apiRequest('/api/auth/bootstrap-status')).rejects.toBeInstanceOf(ApiError);
  });

  it('still returns JSON payloads and preserves server error codes', async () => {
    stubFetch(
      new Response(JSON.stringify({ passcodeRequired: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await apiRequest('/api/auth/bootstrap-status')).toEqual({ passcodeRequired: true });

    stubFetch(
      new Response(JSON.stringify({ error: 'RECOVERY_DISABLED', message: 'disabled' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(apiRequest('/api/auth/platform/reset-owner-password')).rejects.toMatchObject({
      status: 403,
      code: 'RECOVERY_DISABLED',
    });
  });

  it('only trusts a complete bootstrap payload', () => {
    expect(isBootstrapStatus({})).toBe(false);
    expect(isBootstrapStatus(null)).toBe(false);
    expect(isBootstrapStatus({ ownerInitialized: true, passcodeRequired: true })).toBe(false);
    expect(
      isBootstrapStatus({ ownerInitialized: true, passcodeRequired: false, setupAllowed: false }),
    ).toBe(true);
  });

  it('has a distinct, non-secret "service unavailable" message in both languages', () => {
    for (const locale of ['ar', 'en'] as const) {
      const unavailable = t(locale, 'apiUnavailableNote');
      expect(unavailable.length).toBeGreaterThan(10);
      expect(unavailable).not.toBe(t(locale, 'ownerResetUnavailableNote'));
      expect(unavailable).not.toContain('SHIPVERSE_OWNER_PASSCODE');
    }
  });
});
