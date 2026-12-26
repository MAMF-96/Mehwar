import { expect, test } from 'bun:test';
import { EMPTY_STATE } from '../src/data/seed';
import { SAMPLE_STATE } from './fixtures';
import { normalizeState } from '../src/utils/migrate';
import { legacyPasswordHash, passwordProblem } from '../src/utils/auth';
import { applyModification, findByReference, mergeSubmissions } from '../src/utils/requests';
import {
  changeVaultPassword,
  createBackup,
  createVault,
  openSealed,
  openBackup,
  openState,
  readBackupRecord,
  sealForAdmin,
  Sealed,
  sealState,
  StoredPieces,
  unlockVault,
  WrongPasswordError,
} from '../src/utils/vault';
import { AppState, ModificationRequest } from '../src/types/schema';

const PASSWORD = 'جملة مرور طويلة';

/** A disk in memory that counts what is written. */
async function openDisk(state: AppState) {
  const { record, keys } = await createVault(PASSWORD);
  const pieces = new Map<string, Sealed>();
  const disk = {
    record,
    keys,
    pieces,
    stored: new Map() as StoredPieces,
    async save(next: AppState) {
      let written = 0;
      Object.assign(
        disk,
        await sealState(disk.record, keys, next, disk.stored, async (id, piece) => {
          written++;
          pieces.set(id, piece);
        })
      );
      return written;
    },
    load: () => openState(disk.record, keys, async (id) => pieces.get(id)!),
  };
  await disk.save(state);
  return disk;
}

const manyPeople = (n: number): AppState => ({
  ...EMPTY_STATE,
  entities: Array.from({ length: n }, (_, i) => ({ ...SAMPLE_STATE.entities[0], core: { ...SAMPLE_STATE.entities[0].core, id: `p${i}` } })),
  relations: Array.from({ length: n }, (_, i) => ({ ...SAMPLE_STATE.relations[0], id: `r${i}` })),
});

test('the vault opens only with its password and holds no readable data', async () => {
  const disk = await openDisk(SAMPLE_STATE);
  for (const { data } of [disk.record.state, ...disk.pieces.values()]) {
    expect(Buffer.from(data).toString('utf8')).not.toContain(SAMPLE_STATE.entities[0].core.name);
  }
  await expect(unlockVault(disk.record, 'wrong password')).rejects.toBeInstanceOf(WrongPasswordError);
  expect((await disk.load()).state).toEqual(normalizeState(JSON.parse(JSON.stringify(SAMPLE_STATE))));
});

test('a save writes only the pieces that changed', async () => {
  const start = manyPeople(20_000);
  const disk = await openDisk(start);
  expect(disk.pieces.size).toBeGreaterThan(20);

  const opened = await disk.load();
  disk.stored = opened.stored;
  expect(await disk.save(opened.state)).toBe(0);
  const edited = {
    ...opened.state,
    entities: opened.state.entities.map((e, i) => (i === 9_000 ? { ...e, notes: 'جديد' } : e)),
  };
  expect(await disk.save(edited)).toBe(1);
  // Everyone after the deleted person moves up one place, but stays in the same piece.
  const shorter = { ...edited, entities: edited.entities.filter((_, i) => i !== 50) };
  expect(await disk.save(shorter)).toBe(1);
  expect((await disk.load()).state.entities).toEqual(shorter.entities);
});

test('pieces cannot be swapped or go missing unnoticed', async () => {
  const disk = await openDisk(manyPeople(5_000));
  const [a, b] = [...disk.pieces.keys()];
  const first = disk.pieces.get(a)!;
  disk.pieces.set(a, disk.pieces.get(b)!);
  disk.pieces.set(b, first);
  await expect(disk.load()).rejects.toThrow();
});

test('a password change keeps the data, the staff inbox key, and retires the old password', async () => {
  const { record } = await createVault(PASSWORD);
  const sealed = await sealForAdmin(record.publicKey, { hello: 'سر' });
  await expect(changeVaultPassword(record, 'wrong', 'x')).rejects.toBeInstanceOf(WrongPasswordError);
  const changed = await changeVaultPassword(record, PASSWORD, 'another long one');
  await expect(unlockVault(changed, PASSWORD)).rejects.toBeInstanceOf(WrongPasswordError);
  const keys = await unlockVault(changed, 'another long one');
  expect(await openSealed(keys, sealed)).toEqual({ hello: 'سر' });
});

test('a backup file survives the round trip and stays encrypted', async () => {
  const start = manyPeople(5_000);
  const { record, keys } = await openDisk(start);
  const file = await createBackup(record, keys, start);
  const content = await file.text();
  expect(content).not.toContain(start.entities[0].core.name);
  const header = (await readBackupRecord(file))!;
  expect((await openBackup(file, header, PASSWORD)).entities).toHaveLength(5_000);
  await expect(openBackup(file, header, 'wrong')).rejects.toBeInstanceOf(WrongPasswordError);
  const cut = new Blob([content.slice(0, content.lastIndexOf('\n'))]);
  await expect(openBackup(cut, header, PASSWORD)).rejects.toThrow();
  expect(await readBackupRecord(new Blob(['{\n"entities": [], "cases": []}']))).toBeNull();
});

test('data written before there were pieces still opens', async () => {
  const { record, keys } = await createVault(PASSWORD);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(SAMPLE_STATE));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.dataKey, plain));
  const old = { ...record, state: { iv, data } };
  const { state } = await openState(old, keys, () => Promise.reject(new Error('no pieces')));
  expect(state.entities).toHaveLength(SAMPLE_STATE.entities.length);
});

test('old or partial data is completed, and foreign files are refused', () => {
  const state = normalizeState({
    entities: [{ core: { id: 1, name: 'علي', photo: '/src/assets/images/a.jpg' } }],
    cases: [{ id: 'c1', title: 'قضية' }],
    adminPasswordHash: 'abc',
  });
  expect(state.entities[0]).toMatchObject({
    core: { id: '1', photo: '/portraits/a.jpg' },
    identifiers: { phones: [] },
    dynamicRecords: [],
  });
  expect(state.cases[0].timeline).toEqual([]);
  expect(state.pendingEntries).toEqual([]);
  expect(state.customPreset.labels.cases).toBeTruthy();
  expect(state).not.toHaveProperty('adminPasswordHash');
  expect(() => normalizeState({ hello: 1 })).toThrow();
  expect(() => normalizeState({ entities: [{ core: {} }], cases: [] })).toThrow();
});

test('passwords', () => {
  expect(passwordProblem('short', 'short')).toBeTruthy();
  expect(passwordProblem('aaaaaaaaaaaa', 'aaaaaaaaaaaa')).toBeTruthy();
  expect(passwordProblem(PASSWORD, PASSWORD + '1')).toBeTruthy();
  expect(passwordProblem(PASSWORD, PASSWORD)).toBeNull();
  expect(legacyPasswordHash(undefined)).toBeNull();
  expect(legacyPasswordHash({ adminPasswordHash: 'custom' })).toBe('custom');
});

const request = (referenceId: string): ModificationRequest => ({
  id: 'm1',
  referenceId,
  domain: 'default',
  fieldKey: 'phone',
  fieldLabel: 'رقم الهاتف',
  originalValue: '',
  requestedValue: '0100, 0111',
  reason: 'r',
  submittedAt: '2026-01-01T00:00:00Z',
  submittedBy: 'سارة',
  status: 'pending',
});

const person = (id: string, code: string) =>
  normalizeState({ entities: [{ core: { id, name: id }, identifiers: { code, phones: ['1'] } }], cases: [] }).entities[0];

test('an edit request changes exactly one record, or none', () => {
  const state: AppState = { ...EMPTY_STATE, entities: [person('a', '#1001'), person('b', 'X-2'), person('c', 'x2')] };
  const merged = mergeSubmissions(state, [{ kind: 'modification', request: request('#١٠٠١') }]);
  expect(merged.modificationRequests[0]).toMatchObject({ targetEntityId: 'a', originalValue: '1' });
  expect(merged.auditLog[0].actor).toBe('موظف: سارة');
  const done = applyModification(merged, merged.modificationRequests[0])!;
  expect(done.entities.map((e) => e.identifiers.phones)).toEqual([['0100', '0111'], ['1'], ['1']]);
  expect(done.modificationRequests[0].status).toBe('approved');

  // Two records share the reference, and no record has it.
  expect(findByReference(state, 'x2')).toBeUndefined();
  expect(applyModification(state, request('x2'))).toBeNull();
  expect(applyModification(state, request('#9999'))).toBeNull();
});

test('a staff reference finds the record even when it was given its own code', () => {
  const entity = person('p', 'OWN-7');
  const state = mergeSubmissions(EMPTY_STATE, [
    {
      kind: 'entry',
      entry: {
        id: 'e1',
        referenceId: '#1001',
        domain: 'default',
        workspaceMode: 'custom',
        submittedAt: '',
        submittedBy: 's',
        status: 'pending',
        entity,
      },
    },
  ]);
  expect(findByReference(state, '#1001')).toBeUndefined();
  expect(findByReference({ ...state, entities: [entity] }, '#1001')?.core.id).toBe('p');
});
