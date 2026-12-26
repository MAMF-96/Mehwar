import { AppState } from '../types/schema';
import { saveState, saveVault } from './storage';
import { changeVaultPassword, createBackup, StoredPieces, VaultKeys, VaultRecord } from './vault';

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
    private keys: VaultKeys,
    private stored: StoredPieces
  ) {}

  /** Large databases are encrypted with the same key as the workspace. */
  get dataKey(): CryptoKey {
    return this.keys.dataKey;
  }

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
        const next = await saveState(this.record, this.keys, state, this.stored);
        this.record = next.record;
        this.stored = next.stored;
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

  exportBackup(state: AppState): Promise<Blob> {
    return createBackup(this.record, this.keys, state);
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => {});
    return run;
  }
}
