import { expect, test } from 'bun:test';
import { EMPTY_STATE, INITIAL_STATE } from '../src/data/seed';
import { normalizeState } from '../src/utils/migrate';
import { legacyPasswordHash, passwordProblem } from '../src/utils/auth';
import { applyModification, findByReference, mergeSubmissions } from '../src/utils/requests';
import {
  changeVaultPassword,
  createVault,
  openSealed,
  parseBackup,
  sealForAdmin,
  sealState,
  serializeBackup,
  unlockVault,
  WrongPasswordError,
} from '../src/utils/vault';
import { AppState, ModificationRequest } from '../src/types/schema';

const PASSWORD = 'جملة مرور طويلة';

test('the vault opens only with its password and holds no readable data', async () => {
  const record = await createVault(PASSWORD, INITIAL_STATE);
  const raw = Buffer.from(record.state.data).toString('utf8');
  expect(raw).not.toContain(INITIAL_STATE.entities[0].core.name);
  await expect(unlockVault(record, 'wrong password')).rejects.toBeInstanceOf(WrongPasswordError);
  expect((await unlockVault(record, PASSWORD)).state).toEqual(JSON.parse(JSON.stringify(INITIAL_STATE)));
});

test('a password change keeps the data, the staff inbox key, and retires the old password', async () => {
  const record = await createVault(PASSWORD, EMPTY_STATE);
  const sealed = await sealForAdmin(record.publicKey, { hello: 'سر' });
  await expect(changeVaultPassword(record, 'wrong', 'x')).rejects.toBeInstanceOf(WrongPasswordError);
  const changed = await changeVaultPassword(record, PASSWORD, 'another long one');
  await expect(unlockVault(changed, PASSWORD)).rejects.toBeInstanceOf(WrongPasswordError);
  const { keys } = await unlockVault(changed, 'another long one');
  expect(await openSealed(keys, sealed)).toEqual({ hello: 'سر' });
});

test('a backup file survives the round trip and stays encrypted', async () => {
  const record = await createVault(PASSWORD, INITIAL_STATE);
  const { keys } = await unlockVault(record, PASSWORD);
  const file = serializeBackup(await sealState(record, keys, INITIAL_STATE));
  expect(file).not.toContain(INITIAL_STATE.entities[0].core.name);
  const restored = parseBackup(JSON.parse(file))!;
  expect(normalizeState((await unlockVault(restored, PASSWORD)).state).entities).toHaveLength(
    INITIAL_STATE.entities.length
  );
  expect(parseBackup({ entities: [], cases: [] })).toBeNull();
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
