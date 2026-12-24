import { describe, expect, test, vi } from 'vitest';
import { RunOAuthCredentialStore } from '../../src/pi/oauth-credential-store';

const credential = {
  type: 'oauth',
  access: 'old-access',
  refresh: 'old-refresh',
  expires: 1,
} as const;

async function setup() {
  const warning = vi.fn<(message: string) => void>();
  const store = await RunOAuthCredentialStore.create('openai', credential, { warning });
  return { store, warning };
}

describe('run-scoped OAuth credentials', () => {
  test('warns once on rotation without disclosing tokens or interrupting refresh', async () => {
    const { store, warning } = await setup();
    for (const refresh of ['new-refresh', 'another-refresh']) {
      const next = { ...credential, refresh, access: 'new-access' };
      await store.modify('openai', () => Promise.resolve(next));
      expect(await store.read('openai')).toEqual(next);
    }
    expect(warning).toHaveBeenCalledTimes(1);
    const [message] = warning.mock.calls[0]!;
    expect(message).toContain('openai rotated its OAuth refresh token');
    expect(message).toContain('replace the secret');
    expect(message).not.toMatch(/old-access|new-access|old-refresh|new-refresh|another-refresh/);
  });

  test('does not warn on seeding, access-only refresh, failed refresh, or unrelated credentials', async () => {
    const { store, warning } = await setup();
    await store.modify('openai', () =>
      Promise.resolve({ ...credential, access: 'new-access', expires: 2 })
    );
    await expect(
      store.modify('openai', () => Promise.reject(new Error('offline')))
    ).rejects.toThrow('offline');
    await store.modify('other', () => Promise.resolve({ ...credential, refresh: 'other-refresh' }));
    expect(warning).not.toHaveBeenCalled();
  });
});
