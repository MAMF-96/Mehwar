import { AppState } from '../types/schema';
import { WORKSPACE_PRESETS } from './presets';

/** The program brings no data of its own: everything comes from imports and from what people enter. */
export const EMPTY_STATE: AppState = {
  activeMode: 'custom',
  customPreset: WORKSPACE_PRESETS.custom,
  entities: [],
  relations: [],
  cases: [],
  archivedSnapshots: [],
  trash: [],
  searchHistory: [],
  pendingEntries: [],
  modificationRequests: [],
  auditLog: [],
  nextRefNumber: 1001,
  darkMode: false,
  onboardingCompleted: false,
  lastUpdated: '',
};
