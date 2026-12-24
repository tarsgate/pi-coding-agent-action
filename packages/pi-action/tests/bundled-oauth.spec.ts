import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

// Exercise the deployed entry point, not the SDK in node_modules: only the
// bundle has to resolve the lazy flow without openai-chatgpt.js beside it.
test('bundled action refreshes an expired OpenAI credential', () => {
  const dist = fileURLToPath(new URL('../../../dist/index.js', import.meta.url));
  const cwd = mkdtempSync(join(tmpdir(), 'pi-bundled-oauth-'));
  try {
    const result = spawnSync(
      process.execPath,
      [
        '-e',
        `
      globalThis.fetch = async (_url, init) => {
        if (init?.body instanceof URLSearchParams && init.body.get('refresh_token') === 'test-refresh') {
          return Response.json({ access_token: 'new-access', refresh_token: 'new-refresh',
            expires_in: 3600, scope: 'chatgpt.tokens.use.direct' });
        }
        return new Response('Offline test: no model or GitHub requests', { status: 400 });
      };
      require(process.argv[1]);
    `,
        dist,
      ],
      {
        cwd,
        encoding: 'utf8',
        timeout: 12_000,
        env: {
          HOME: cwd,
          PATH: process.env.PATH,
          PI_OFFLINE: '1',
          PI_CODING_AGENT_DIR: join(cwd, 'agent'),
          GITHUB_REPOSITORY: 'example/repo',
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          INPUT_GITHUB_TOKEN: 'test-github',
          INPUT_PROMPT: 'test',
          INPUT_PROVIDER: 'openai',
          INPUT_MODEL: 'gpt-5.4',
          INPUT_REFRESH_MODEL_CATALOG: 'false',
          INPUT_LOAD_BUILTIN_EXTENSIONS: 'false',
          INPUT_AUTH: JSON.stringify({
            openai: {
              type: 'oauth',
              access: 'test-access',
              refresh: 'test-refresh',
              expires: 1,
              clientId: 'test-client',
            },
          }),
        },
      }
    );
    if (result.error) {
      throw result.error;
    }
    // The later model call is intentionally rejected. Rotation proves that the
    // bundled refresh implementation loaded and processed our token response.
    expect(result.stdout + result.stderr).toContain(
      '[auth] openai rotated its OAuth refresh token'
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
