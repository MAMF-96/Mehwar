import { useEffect, useState } from 'react';
import { AppState } from './types/schema';
import { EMPTY_STATE } from './data/seed';
import {
  addToInbox,
  loadInbox,
  loadLegacyState,
  loadState,
  loadVault,
  removeLegacyState,
  removeStrayPieces,
  saveState,
} from './utils/storage';
import { createVault, openSealed, sealForAdmin, unlockVault, VaultRecord } from './utils/vault';
import { createIndexer, Indexer } from './utils/peopleIndex';
import { VaultSession } from './utils/session';
import { normalizeState } from './utils/migrate';
import { isLegacyPassword, legacyPasswordHash } from './utils/auth';
import { auditEntry, mergeSubmissions, StaffSubmission } from './utils/requests';
import { EntryGate } from './components/EntryGate';
import { DataEntryView } from './components/DataEntryView';
import { SetupVault } from './components/SetupVault';
import { Workspace } from './components/Workspace';

type Phase =
  | { name: 'loading' }
  | { name: 'error'; message: string }
  | { name: 'setup'; legacy: unknown }
  | { name: 'locked'; record: VaultRecord }
  | { name: 'data_entry'; record: VaultRecord }
  | { name: 'unlocked'; session: VaultSession; state: AppState; indexer: Indexer; notice?: string };

const isSupported = window.isSecureContext && Boolean(crypto.subtle && navigator.locks);

/**
 * Two windows would overwrite each other's changes, so only one works at a time. The browser
 * frees the lock when that window closes, and the waiting one goes on.
 */
const onlyWindow = new Promise<void>((resolve) => {
  if (!isSupported) return;
  void navigator.locks.request('mihwar-workspace', () => {
    resolve();
    return new Promise(() => {});
  });
});

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div dir="rtl" className="min-h-screen flex items-center justify-center p-6 bg-[#f8fafc]">
      <div role="status" className="max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-sm text-slate-700">
        <h1 className="text-lg font-bold text-[#0f1f3d]">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export default function App() {
  const [hasLock, setHasLock] = useState(false);
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });

  const load = async () => {
    try {
      const record = await loadVault();
      setPhase(record ? { name: 'locked', record } : { name: 'setup', legacy: await loadLegacyState() });
    } catch (err) {
      setPhase({ name: 'error', message: String(err) });
    }
  };

  useEffect(() => {
    // Asks the browser not to clear the data by itself when the disk runs low.
    void navigator.storage?.persist?.();
    void onlyWindow.then(() => {
      setHasLock(true);
      return load();
    });
  }, []);

  const record = phase.name === 'locked' || phase.name === 'data_entry' ? phase.record : undefined;
  useEffect(() => {
    if (record) document.documentElement.classList.toggle('dark', record.publicInfo.darkMode);
  }, [record]);

  /** Throws WrongPasswordError when the password does not open the vault. */
  const unlock = async (current: VaultRecord, password: string) => {
    const keys = await unlockVault(current, password);
    const opened = await loadState(current, keys);
    let { state } = opened;

    const submissions: StaffSubmission[] = [];
    const mergedKeys: string[] = [];
    let unreadable = 0;
    for (const { key, item } of await loadInbox()) {
      try {
        const submission = (await openSealed(keys, item)) as StaffSubmission;
        // A damaged one throws here, alone. All of them are merged together below.
        mergeSubmissions({ ...state, entities: [] }, [submission]);
        submissions.push(submission);
        mergedKeys.push(key);
      } catch {
        unreadable++; // Stays in the inbox: nothing a member of staff sent is dropped silently.
      }
    }
    state = mergeSubmissions(state, submissions);
    state = {
      ...state,
      nextRefNumber: Math.max(state.nextRefNumber, current.publicInfo.nextRefNumber),
      auditLog: [auditEntry('المدير (Admin)', 'تسجيل دخول المدير', 'تم فتح لوحة الإدارة الكاملة.'), ...state.auditLog],
    };
    const next = await saveState(current, keys, state, opened.stored, mergedKeys);
    await removeStrayPieces(next.stored);
    // The encrypted copy opened, so an unencrypted one left behind is no longer needed.
    await removeLegacyState();

    // Built here, while the button still says that the program is opening.
    const indexer = createIndexer();
    await indexer(state.entities, state.relations).prepare();

    const notices = [
      submissions.length > 0 && `وصل ${submissions.length} طلب جديد من موظفي الإدخال.`,
      unreadable > 0 && `تعذّرت قراءة ${unreadable} طلب من موظفي الإدخال.`,
    ].filter(Boolean);
    setPhase({
      name: 'unlocked',
      session: new VaultSession(next.record, keys, next.stored),
      state,
      indexer,
      notice: notices.join(' ') || undefined,
    });
  };

  if (!isSupported) {
    return (
      <Message title="تعذّر تشغيل التشفير">
        <p>
          افتح البرنامج من العنوان <span dir="ltr">http://localhost:3000</span> في متصفح حديث.
        </p>
      </Message>
    );
  }
  if (!hasLock) {
    return (
      <Message title="البرنامج مفتوح في نافذة أخرى">
        <p>أغلق النافذة الأخرى لتكمل هنا تلقائياً. نافذة واحدة فقط تمنع ضياع التعديلات.</p>
      </Message>
    );
  }

  switch (phase.name) {
    case 'loading':
      return <Message title="مِحور">جارٍ فتح البيانات المحلية...</Message>;

    case 'error':
      return (
        <Message title="تعذّرت قراءة البيانات المحفوظة">
          <p>لم يُحذف أو يُستبدل أي شيء.</p>
          <p dir="ltr" className="text-xs font-mono text-slate-500 break-words">
            {phase.message}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="px-4 py-2 rounded-lg bg-[#0f1f3d] text-white text-xs font-bold"
          >
            إعادة المحاولة
          </button>
        </Message>
      );

    case 'setup': {
      const { legacy } = phase;
      const oldHash = legacyPasswordHash(legacy);
      return (
        <SetupVault
          hasLegacyData={legacy !== undefined}
          needsOldPassword={oldHash !== null}
          onCreate={async ({ password, oldPassword }) => {
            if (oldHash && !isLegacyPassword(oldPassword, oldHash)) return 'كلمة المرور الحالية غير صحيحة.';
            try {
              const initial = legacy !== undefined ? normalizeState(legacy) : EMPTY_STATE;
              const vault = await createVault(password);
              await saveState(vault.record, vault.keys, initial, new Map());
              // Read back from disk before unlock() removes the unencrypted copy.
              const saved = await loadVault();
              if (!saved) throw new Error('لم تُحفظ البيانات');
              await unlock(saved, password);
              return null;
            } catch (err) {
              return `تعذّر إنشاء قاعدة البيانات: ${err instanceof Error ? err.message : String(err)}`;
            }
          }}
        />
      );
    }

    case 'locked':
      return (
        <EntryGate
          onEnterDataEntry={() => setPhase({ name: 'data_entry', record: phase.record })}
          onAdminLogin={(password) => unlock(phase.record, password)}
        />
      );

    case 'data_entry': {
      const submit = async (submission: StaffSubmission, nextRefNumber: number) => {
        const item = await sealForAdmin(phase.record.publicKey, submission);
        const next = await addToInbox(phase.record, item, { ...phase.record.publicInfo, nextRefNumber });
        setPhase({ name: 'data_entry', record: next });
      };
      return (
        <DataEntryView
          preset={phase.record.publicInfo.customPreset}
          nextReference={`#${phase.record.publicInfo.nextRefNumber}`}
          onSubmitEntry={(entry) => submit({ kind: 'entry', entry }, phase.record.publicInfo.nextRefNumber + 1)}
          onSubmitModRequest={(request) =>
            submit({ kind: 'modification', request }, phase.record.publicInfo.nextRefNumber)
          }
          onExit={() => setPhase({ name: 'locked', record: phase.record })}
        />
      );
    }

    case 'unlocked':
      return (
        <Workspace
          session={phase.session}
          initialState={phase.state}
          indexer={phase.indexer}
          notice={phase.notice}
          onLocked={() => setPhase({ name: 'locked', record: phase.session.record })}
        />
      );
  }
}
