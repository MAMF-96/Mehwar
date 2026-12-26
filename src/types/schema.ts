export type WorkspaceModeId = 'custom';

export type WorkspaceDomain = 'default' | 'hr' | 'intel';

export type EntityType = 'person' | 'company' | 'location' | 'asset' | 'vehicle' | 'account';

export type EntityStatus =
  | 'alive'
  | 'deceased'
  | 'trusted'
  | 'suspect'
  | 'active'
  | 'archived';

export interface EntityCore {
  id: string;
  name: string;
  nameEn?: string;
  type: EntityType;
  photo?: string; // URL path or base64 data URL
  status: EntityStatus;
  roleLabel: string;
  preferredLang?: 'auto' | 'ar' | 'en';
  createdAt: string;
}

export interface EntityIdentifiers {
  nationalId?: string;
  passport?: string;
  phones: string[];
  email?: string;
  address?: string;
  birthDate?: string;
  deathDate?: string;
  motherName?: string;
  code?: string;
  [key: string]: unknown;
}

export interface DynamicRecord {
  id: string;
  sourceName: string;
  importedAt: string;
  matchedBy?: string[];
  fields: Record<string, string | number | boolean | null>;
}

export interface Entity {
  domain?: WorkspaceDomain;
  core: EntityCore;
  identifiers: EntityIdentifiers;
  modeFields: Record<string, string>;
  dynamicRecords: DynamicRecord[];
  notes: string;
  attachments: string[]; // local file paths or document labels
  /** Where the user dragged the card on each map layout */
  pinnedPos?: Partial<Record<'tree' | 'graph', { x: number; y: number }>>;
  isKeySlide?: boolean;
  slideSummary?: string;
  generation?: number; // for clean hierarchical tree layout (0 = apex, 1 = middle, 2 = leaf)
  /** Ids of records that were merged into this one: archives and old references still use them */
  mergedIds?: string[];
  managerId?: string; // HR direct manager reference for clickable jump in Focus Detail Mode
}

export type RelationStrength = 'confirmed' | 'suspected';

export interface RelationEdge {
  domain?: WorkspaceDomain;
  id: string;
  sourceId: string;
  targetId: string;
  label: string;
  strength: RelationStrength;
  notes?: string;
  caseId?: string;
}

export type CaseStatus = 'active' | 'pending' | 'closed' | 'archived';
export type CasePriority = 'high' | 'medium' | 'low';

export interface TimelineEvent {
  id: string;
  date: string;
  title: string;
  type: 'session' | 'document' | 'decision' | 'meeting' | 'evidence';
  details: string;
}

export interface CaseFile {
  domain?: WorkspaceDomain;
  id: string;
  referenceNumber: string;
  title: string;
  category: string;
  status: CaseStatus;
  priority: CasePriority;
  createdAt: string;
  nextDate?: string;
  nextDateLabel?: string;
  courtOrAgency?: string;
  summary: string;
  outcome?: string;
  entityIds: string[];
  modeFields: Record<string, string>;
  timeline: TimelineEvent[];
  attachments: string[];
}

export interface ArchivedSnapshot {
  domain?: WorkspaceDomain;
  id: string;
  caseId: string;
  archivedAt: string;
  outcome: string;
  caseData: CaseFile;
  entitiesSnapshot: Entity[];
  relationsSnapshot: RelationEdge[];
}

export interface SearchHistoryItem {
  id: string;
  query: string;
  timestamp: string;
  resultCount: number;
  pinned?: boolean;
}

export interface WorkspaceCustomField {
  key: string;
  label: string;
  placeholder: string;
  isPrimary?: boolean;
}

export interface WorkspacePreset {
  id: WorkspaceModeId;
  name: string;
  shortName: string;
  description: string;
  primaryIdentifiers?: string[];
  labels: {
    cases: string;
    caseSingular: string;
    mainEntity: string;
    entities: string;
    map: string;
    nextDate: string;
    archiveAction: string;
    archiveVault: string;
  };
  customFields: WorkspaceCustomField[];
  relationSuggestions: string[];
  defaultCategories: string[];
}

export type AppView =
  | 'dashboard'
  | 'map'
  | 'cases'
  | 'entities'
  | 'import'
  | 'archive'
  | 'history'
  | 'approvals'
  | 'bigsearch'
  | 'settings';


export interface PendingEntry {
  id: string;
  referenceId: string;
  domain: WorkspaceDomain;
  workspaceMode: WorkspaceModeId;
  submittedAt: string;
  submittedBy: string;
  status: 'pending' | 'approved' | 'rejected';
  entity: Entity;
}

export interface ModificationRequest {
  id: string;
  referenceId: string;
  targetEntityId?: string;
  targetEntityName?: string;
  domain: WorkspaceDomain;
  fieldKey: string;
  fieldLabel: string;
  originalValue: string;
  requestedValue: string;
  reason: string;
  submittedAt: string;
  submittedBy: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  details: string;
}

/** A deleted entity with everything needed to put it back */
export interface TrashItem {
  deletedAt: string;
  entity: Entity;
  relations: RelationEdge[];
  caseIds: string[];
}

export interface AppState {
  activeMode: WorkspaceModeId;
  customPreset: WorkspacePreset;
  entities: Entity[];
  relations: RelationEdge[];
  cases: CaseFile[];
  archivedSnapshots: ArchivedSnapshot[];
  trash: TrashItem[];
  searchHistory: SearchHistoryItem[];
  pendingEntries: PendingEntry[];
  modificationRequests: ModificationRequest[];
  auditLog: AuditLogEntry[];
  nextRefNumber: number;
  darkMode?: boolean;
  onboardingCompleted?: boolean;
  lastUpdated: string;
  lastBackupAt?: string;
}

export type BigSearchQueryMode = 'any' | 'all' | 'exact' | 'compact';

export interface ExternalDbFileMeta {
  id: string;
  name: string;
  relativePath: string;
  sizeBytes: number;
  ext: string;
  lastModified: number;
  addedAt: string;
  hasPersistentHandle: boolean;
  isDemo?: boolean;
}

export interface BigSearchHit {
  id: string;
  fileId: string;
  fileName: string;
  relativePath: string;
  subSource?: string; // Excel sheet name, SQLite/Access table name, SQL INSERT table
  rowNumber: number;
  matchedColumn: string;
  rawLine: string;
  fields: Record<string, string>;
}

