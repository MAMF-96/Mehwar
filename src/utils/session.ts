import { AppState } from '../types/schema';
import { saveVault } from './storage';
import { changeVaultPassword, sealState, serializeBackup, VaultKeys, VaultRecord } from './vault';

export type SaveStatus = 'saved' | 'saving' | 'failed';

const SAVE_DELAY_MS = 400;

/** An unlocked vault. Writes run one after another, and always write the newest state. */
export class VaultSession {
  onStatus: (status: SaveStatus) => void = () => {};
  private pending: AppState | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    public record: VaultRecord,
    private keys: VaultKeys
  ) {}

  get hasUnsavedChanges(): boolean {
    return this.pending !== null;
  }

  schedule(state: AppState): void {
    this.pending = state;
    this.onStatus('saving');
    clearTimeout(this.timer);
    // A failure is reported through onStatus.
    this.timer = setTimeout(() => void this.flush().catch(() => {}), SAVE_DELAY_MS);
  }

  /** Rejects when the newest state could not be written. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    return this.enqueue(async () => {
      const state = this.pending;
      if (!state) return;
      try {
        const next = await sealState(this.record, this.keys, state);
        await saveVault(next);
        this.record = next;
      } catch (err) {
        this.onStatus('failed');
        throw err;
      }
      if (this.pending === state) {
        this.pending = null;
        this.onStatus('saved');
      }
    });
  }

  changePassword(current: string, next: string): Promise<void> {
    return this.enqueue(async () => {
      const record = await changeVaultPassword(this.record, current, next);
      await saveVault(record);
      this.record = record;
    });
  }

  async exportBackup(state: AppState): Promise<string> {
    return serializeBackup(await sealState(this.record, this.keys, state));
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => {});
    return run;
  }
}
