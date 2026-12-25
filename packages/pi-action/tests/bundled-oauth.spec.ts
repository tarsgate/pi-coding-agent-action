import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

// Exercise the deployed entry point, not the SDK in node_modules: only the
// bundle has to resolve the lazy flow without openai-chatgpt.js beside it.
test.each([true, false])('bundled OAuth: expired=%s', expired => {
  const dist = fileURLToPath(new URL('../../../dist/index.js', import.meta.url));
  const cwd = mkdtempSync(join(tmpdir(), 'pi-bundled-oauth-'));
  const output = join(cwd, 'output');
  writeFileSync(output, '');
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
          RUNNER_TEMP: cwd,
          GITHUB_OUTPUT: output,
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
              expires: expired ? 1 : Date.now() + 86_400_000,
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
    const outputs = readFileSync(output, 'utf8');
    const logs = result.stdout + result.stderr;
    expect(outputs + logs).not.toMatch(/new-access|new-refresh/);
    if (expired) {
      const file = /^refreshed_auth_path<<[^\n]+\n([^\n]+)/m.exec(outputs)?.[1];
      expect(file).toBeDefined();
      expect(statSync(file!).mode & 0o777).toBe(0o600);
      expect(JSON.parse(readFileSync(file!, 'utf8'))).toEqual({
        openai: expect.objectContaining({
          type: 'oauth',
          access: 'new-access',
          refresh: 'new-refresh',
        }),
      });
    } else {
      expect(outputs).not.toContain('refreshed_auth_path');
      expect(readdirSync(cwd).some(name => name.startsWith('pi-oauth-'))).toBe(false);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
