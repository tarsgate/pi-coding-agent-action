import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import type { Credential, OAuthCredential } from '@earendil-works/pi-ai';
import type { Logger } from '../types';

/** Run-scoped storage: Pi can rotate a refresh token here, but not in the workflow secret. */
export class RunOAuthCredentialStore extends InMemoryCredentialStore {
  private warned = false;

  private constructor(
    private readonly provider: string,
    private readonly initialRefresh: string,
    private readonly logger: Pick<Logger, 'warning'>
  ) {
    super();
  }

  static async create(
    provider: string,
    credential: OAuthCredential,
    logger: Pick<Logger, 'warning'>
  ): Promise<RunOAuthCredentialStore> {
    const store = new RunOAuthCredentialStore(provider, credential.refresh, logger);
    await store.modify(provider, () => Promise.resolve(credential));
    return store;
  }

  override async modify(
    ...[provider, update, options]: Parameters<InMemoryCredentialStore['modify']>
  ): Promise<Credential | undefined> {
    const stored = await super.modify(provider, update, options);
    if (
      !this.warned &&
      provider === this.provider &&
      stored?.type === 'oauth' &&
      stored.refresh !== this.initialRefresh
    ) {
      this.warned = true;
      this.logger.warning(
        `[auth] ${this.provider} rotated its OAuth refresh token. The workflow secret was not updated. ` +
          'Before the next run, sign in again with Pi /login and replace the secret used by the `auth` input.'
      );
    }
    return stored;
  }
}
