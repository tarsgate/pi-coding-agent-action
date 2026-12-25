import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as core from '@actions/core';
import type { PiConfig } from '@alexanderfortin/pi-orchestrator';

/** Keep refreshes in memory until the agent is done, even when its run fails. */
export function captureRefreshedAuth(config: PiConfig): (() => void) | undefined {
  if (!config.oauthCredential) {
    return undefined;
  }

  const initial = JSON.stringify({ [config.provider]: config.oauthCredential });
  let latest = initial;
  config.onOAuthCredential = credential => {
    latest = JSON.stringify({ [config.provider]: credential });
  };
  return () => {
    if (latest === initial) {
      return;
    }
    const temp = process.env.RUNNER_TEMP;
    if (!temp) {
      throw new Error('RUNNER_TEMP is required to export the refreshed OAuth credential.');
    }
    const dir = mkdtempSync(join(temp, 'pi-oauth-'));
    const file = join(dir, 'auth.json');
    try {
      writeFileSync(file, latest, {
        mode: 0o600,
        flag: 'wx',
      });
      core.setOutput('refreshed_auth_path', file);
    } catch (error) {
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  };
}
