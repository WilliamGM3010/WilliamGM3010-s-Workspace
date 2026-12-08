import {
  createDefaultSopTemplates,
  createInitialSeedData,
  createSupabaseFirstRunSeed,
  SEED_IDS,
  SEED_OWNER_ID,
} from '../data/seed';
import {
  getSupabaseEnvConfig,
  isSupabaseEnabled,
  supabase,
  SUPABASE_BUCKETS,
  uploadToSupabaseStorage,
} from '../lib/supabase';
import type {
  AtomicRule,
  AudioBookmark,
  AuditItem,
  AuditSession,
  CheatSheetItem,
  DatabaseState,
  DeadlineHistoryEntry,
  Deliverable,
  DeliverableColorTag,
  DeliverableOutputType,
  DocumentChunk,
  DocumentItem,
  EisenhowerQuadrant,
  FlashcardItem,
  ManualChecklistEntry,
  NoteItem,
  PracticeQuestionItem,
  RawCapture,
  SopMilestoneTemplate,
  SopRuleTemplate,
  SopTemplate,
  Space,
  Stakeholder,
  StudyPack,
  Workspace,
} from '../types/schema';
import { generateEmbeddings, splitDocumentIntoChunks } from './ai';
import {
  getAuthenticatedUserId,
  readAppSettingsRow,
  writeAppSettingsPatch,
} from './appSettings';
import { extractMatchSnippet, normalizeVietnamese } from '../utils/format';

const STORAGE_KEY = 'academic_work_os_mvp_v2';
const SAMPLE_DATA_CLEARED_KEY = 'os_sample_data_cleared';
const DRL_LOCAL_STORAGE_KEY = 'os_drl_tracker_v1';
const PLAYBOOK_LOCAL_STORAGE_KEY = 'os_kickoff_playbooks_v1';

export function isSampleDataClearedLocal(): boolean {
  try {
    return window.localStorage.getItem(SAMPLE_DATA_CLEARED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSampleDataClearedLocal(cleared: boolean): void {
  try {
    if (cleared) {
      window.localStorage.setItem(SAMPLE_DATA_CLEARED_KEY, 'true');
    } else {
      window.localStorage.removeItem(SAMPLE_DATA_CLEARED_KEY);
    }
  } catch {
    // ignore quota errors
  }
}

export function createCleanEmptyDatabase(
  existingWorkspaces?: Workspace[],
  ownerId: string = SEED_OWNER_ID
): DatabaseState {
  const defaultWorkspaces: Workspace[] =
    existingWorkspaces && existingWorkspaces.length > 0
      ? existingWorkspaces
      : [
          {
            id: SEED_IDS.WS_STUDY,
            owner_id: ownerId,
            name: 'Học tập — Học kỳ 1 (2026–2027)',
            type: 'study',
            allow_public_share: true,
          },
          {
            id: SEED_IDS.WS_WORK,
            owner_id: ownerId,
            name: 'Công việc cá nhân (Riêng tư)',
            type: 'work',
            allow_public_share: false,
          },
        ];

  return {
    workspaces: defaultWorkspaces,
    spaces: [],
    stakeholders: [],
    documents: [],
    document_chunks: [],
    study_packs: [],
    sop_templates: [],
    notes: [],
    raw_captures: [],
    rules: [],
    deliverables: [],
    audit_sessions: [],
    audit_items: [],
  };
}

export interface SupabaseAdapterConfig {
  url: string;
  anonKey: string;
  configured: boolean;
}

export function getSupabaseConfig(): SupabaseAdapterConfig {
  return getSupabaseEnvConfig();
}

export function generateId(_prefix?: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ============================================================================
// LOCALSTORAGE FALLBACK LAYER (Guaranteed non-blocking preview)
// ============================================================================

export function loadDatabase(): DatabaseState {
  const sampleCleared = isSampleDataClearedLocal();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      if (sampleCleared) {
        const clean = createCleanEmptyDatabase();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
        return clean;
      }
      const seed = createInitialSeedData();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    if (!parsed || !Array.isArray(parsed.workspaces) || parsed.workspaces.length === 0) {
      if (sampleCleared) {
        const clean = createCleanEmptyDatabase();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
        return clean;
      }
      const seed = createInitialSeedData();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }

    if (sampleCleared) {
      return {
        workspaces: parsed.workspaces,
        spaces: Array.isArray(parsed.spaces) ? parsed.spaces : [],
        stakeholders: Array.isArray(parsed.stakeholders) ? parsed.stakeholders : [],
        documents: Array.isArray(parsed.documents) ? parsed.documents : [],
        document_chunks: Array.isArray(parsed.document_chunks) ? parsed.document_chunks : [],
        study_packs: Array.isArray(parsed.study_packs) ? parsed.study_packs : [],
        sop_templates: Array.isArray(parsed.sop_templates) ? parsed.sop_templates : [],
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        raw_captures: Array.isArray(parsed.raw_captures) ? parsed.raw_captures : [],
        rules: Array.isArray(parsed.rules) ? parsed.rules : [],
        deliverables: Array.isArray(parsed.deliverables) ? parsed.deliverables : [],
        audit_sessions: Array.isArray(parsed.audit_sessions) ? parsed.audit_sessions : [],
        audit_items: Array.isArray(parsed.audit_items) ? parsed.audit_items : [],
      };
    }

    const seedFallback = createInitialSeedData();
    const docs = parsed.documents || seedFallback.documents;
    let chunks = parsed.document_chunks;
    if (!Array.isArray(chunks) || chunks.length === 0) {
      // Backfill chunks locally for existing cached documents so page highlights work immediately
      chunks =
        seedFallback.document_chunks.filter((c) =>
          docs.some((d) => d.id === c.document_id)
        );
      if (chunks.length === 0) {
        chunks = docs.flatMap((d) =>
          splitDocumentIntoChunks(d.content_text || d.summary_text).map((c) => ({
            id: generateId('chunk'),
            document_id: d.id,
            page_number: c.page_number,
            content_snippet: c.content_snippet,
          }))
        );
      }
    }

    return {
      workspaces: parsed.workspaces || seedFallback.workspaces,
      spaces: parsed.spaces || seedFallback.spaces,
      stakeholders: parsed.stakeholders || seedFallback.stakeholders,
      documents: docs,
      document_chunks: chunks,
      study_packs: Array.isArray(parsed.study_packs) ? parsed.study_packs : [],
      sop_templates:
        Array.isArray(parsed.sop_templates) && parsed.sop_templates.length > 0
          ? parsed.sop_templates
          : seedFallback.sop_templates,
      notes: parsed.notes || seedFallback.notes,
      raw_captures: parsed.raw_captures || [],
      rules: parsed.rules || seedFallback.rules,
      deliverables: parsed.deliverables || seedFallback.deliverables,
      audit_sessions: parsed.audit_sessions || [],
      audit_items: parsed.audit_items || [],
    };
  } catch {
    return sampleCleared ? createCleanEmptyDatabase() : createInitialSeedData();
  }
}

export function saveDatabase(state: DatabaseState): void {
  try {
    // Strip heavy embedding vectors from localStorage to keep browser storage crisp & fast
    const lightweight: DatabaseState = {
      ...state,
      document_chunks: (state.document_chunks || []).map((c) => ({
        id: c.id,
        document_id: c.document_id,
        page_number: c.page_number,
        content_snippet: c.content_snippet,
      })),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lightweight));
  } catch (err) {
    console.error('Failed to persist database to localStorage:', err);
  }
}

export function resetDatabaseToSeed(): DatabaseState {
  const seed = createInitialSeedData();
  saveDatabase(seed);
  return seed;
}

// ============================================================================
// SUPABASE ROW MAPPERS (12 PRD Tables incl. study_packs & document_chunks)
// ============================================================================

async function resolveCurrentOwnerId(): Promise<string> {
  if (!supabase) return SEED_OWNER_ID;
  try {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || SEED_OWNER_ID;
  } catch {
    return SEED_OWNER_ID;
  }
}

function toSpaceRow(space: Space) {
  return {
    id: space.id,
    workspace_id: space.workspace_id,
    name: space.name,
    code: space.code,
    stakeholder_id: space.stakeholder_id,
    pinned_links_json: space.pinned_links_json || [],
    calendar_keyword: space.calendar_keyword || space.code,
  };
}

function toDocumentRow(doc: DocumentItem, ownerId: string) {
  return {
    id: doc.id,
    workspace_id: doc.workspace_id,
    space_id: doc.space_id,
    uploader_id: doc.uploader_id || ownerId,
    title: doc.title,
    file_url: doc.file_url || '',
    file_type: doc.file_type,
    tags_array: doc.tags_array || [],
    exam_or_phase_tag: doc.exam_or_phase_tag || '',
    summary_text: doc.summary_text || '',
    created_at: doc.created_at || new Date().toISOString(),
  };
}

function toNoteRow(note: NoteItem, includeAudio = true) {
  const base = {
    id: note.id,
    space_id: note.space_id,
    title: note.title,
    content_json: note.content_json,
    note_kind: note.note_kind,
    attached_document_id: note.attached_document_id,
  };
  if (includeAudio && Array.isArray(note.audio_bookmarks_json)) {
    return { ...base, audio_bookmarks_json: note.audio_bookmarks_json };
  }
  return base;
}

function toStakeholderRow(st: Stakeholder) {
  return {
    id: st.id,
    workspace_id: st.workspace_id,
    name: st.name,
    role: st.role,
    contact_info: st.contact_info,
    unspoken_rules_text: st.unspoken_rules_text,
  };
}

function toRawCaptureRow(capture: RawCapture, authUserId: string | null) {
  const validUserId = isUuid(authUserId)
    ? authUserId
    : isUuid(capture.user_id) && capture.user_id !== SEED_OWNER_ID
      ? capture.user_id
      : null;

  return {
    ...(isUuid(capture.id) ? { id: capture.id } : {}),
    ...(validUserId ? { user_id: validUserId } : {}),
    source_text: capture.source_text,
    created_at: capture.created_at || new Date().toISOString(),
  };
}

function toRuleRow(rule: AtomicRule) {
  return {
    id: rule.id,
    space_id: rule.space_id,
    stakeholder_id: rule.stakeholder_id,
    content: rule.content,
    activity_type: rule.activity_type,
    note_type: rule.note_type,
    severity: rule.severity,
    check_mode: rule.check_mode,
    scope: rule.scope,
    visibility: rule.visibility,
  };
}

function toDeliverableRow(
  del: Deliverable,
  includeExtended = true,
  includeWorkspaceId = false
) {
  const base = {
    id: del.id,
    space_id: del.space_id,
    ...(includeWorkspaceId && del.workspace_id ? { workspace_id: del.workspace_id } : {}),
    title: del.title,
    due_at: del.due_at,
    channel: del.channel,
    submission_url: del.submission_url || '',
    required_format: del.required_format || '',
    naming_pattern: del.naming_pattern || '',
    pipeline_stage: del.pipeline_stage,
    direction: del.direction,
    proof_url: del.proof_url || '',
  };
  const calendarMeta = {
    ...(del.start_at !== undefined ? { start_at: del.start_at } : {}),
    ...(del.item_type ? { item_type: del.item_type } : { item_type: 'deadline' }),
    ...(del.google_event_id !== undefined ? { google_event_id: del.google_event_id } : {}),
    ...(del.last_synced_at !== undefined ? { last_synced_at: del.last_synced_at } : {}),
    ...(del.external_source !== undefined ? { external_source: del.external_source } : {}),
  };
  if (includeExtended) {
    return {
      ...base,
      ...calendarMeta,
      ...(del.eisenhower_quadrant ? { eisenhower_quadrant: del.eisenhower_quadrant } : {}),
      ...(del.color_tag ? { color_tag: del.color_tag } : {}),
      ...(del.phase !== undefined ? { phase: del.phase } : {}),
      ...(del.task_group !== undefined ? { task_group: del.task_group } : {}),
      ...(typeof del.sort_order === 'number' ? { sort_order: del.sort_order } : {}),
      ...(Array.isArray(del.pics) ? { pics: del.pics } : {}),
      ...(del.output_title !== undefined ? { output_title: del.output_title } : {}),
      ...(del.output_url !== undefined ? { output_url: del.output_url } : {}),
      ...(del.output_type !== undefined ? { output_type: del.output_type } : {}),
      ...(del.note !== undefined ? { note: del.note } : {}),
      ...(del.deadline_history_json && del.deadline_history_json.length > 0
        ? { deadline_history_json: del.deadline_history_json }
        : {}),
    };
  }
  return {
    ...base,
    ...calendarMeta,
  };
}

function toDeliverableCoreOnlyRow(del: Deliverable) {
  return {
    id: del.id,
    space_id: del.space_id,
    title: del.title,
    due_at: del.due_at,
    channel: del.channel,
    submission_url: del.submission_url || '',
    required_format: del.required_format || '',
    naming_pattern: del.naming_pattern || '',
    pipeline_stage: del.pipeline_stage,
    direction: del.direction,
    proof_url: del.proof_url || '',
  };
}

export function hydrateDeliverableRows(
  rows: Record<string, unknown>[],
  spaces: Space[],
  cachedDeliverables: Deliverable[] = []
): Deliverable[] {
  const spaceMap = new Map(spaces.map((s) => [s.id, s]));
  const cachedDelivMap = new Map(cachedDeliverables.map((d) => [d.id, d]));
  const validQuads: EisenhowerQuadrant[] = [
    'urgent_important',
    'important',
    'urgent',
    'later',
  ];
  const validColors: DeliverableColorTag[] = [
    'ink',
    'amber',
    'crimson',
    'forest',
    'slate',
  ];
  const validOutputTypes: DeliverableOutputType[] = [
    'sheet',
    'doc',
    'slides',
    'design',
    'link',
  ];

  return rows.map((row) => {
    const id = String(row.id);
    const spaceId = String(row.space_id || '');
    const sp = spaceMap.get(spaceId);
    const cached = cachedDelivMap.get(id);

    const rowQuad = validQuads.includes(row.eisenhower_quadrant as EisenhowerQuadrant)
      ? (row.eisenhower_quadrant as EisenhowerQuadrant)
      : cached?.eisenhower_quadrant;
    const rowColor = validColors.includes(row.color_tag as DeliverableColorTag)
      ? (row.color_tag as DeliverableColorTag)
      : cached?.color_tag;
    const rowOutputType = validOutputTypes.includes(row.output_type as DeliverableOutputType)
      ? (row.output_type as DeliverableOutputType)
      : cached?.output_type;

    return {
      id,
      space_id: spaceId,
      workspace_id:
        typeof row.workspace_id === 'string'
          ? row.workspace_id
          : sp?.workspace_id || cached?.workspace_id,
      title: String(row.title || ''),
      start_at:
        typeof row.start_at === 'string'
          ? row.start_at
          : row.start_at === null
            ? null
            : cached?.start_at ?? null,
      due_at: String(row.due_at || new Date().toISOString()),
      channel: String(row.channel || ''),
      submission_url: String(row.submission_url || ''),
      required_format: String(row.required_format || ''),
      naming_pattern: String(row.naming_pattern || ''),
      pipeline_stage:
        (row.pipeline_stage as Deliverable['pipeline_stage']) || 'Chưa bắt đầu',
      direction: row.direction === 'waiting_for' ? 'waiting_for' : 'mine',
      eisenhower_quadrant: rowQuad,
      color_tag: rowColor,
      phase: typeof row.phase === 'string' ? row.phase : cached?.phase,
      task_group: typeof row.task_group === 'string' ? row.task_group : cached?.task_group,
      sort_order: typeof row.sort_order === 'number' ? row.sort_order : cached?.sort_order,
      pics: Array.isArray(row.pics)
        ? (row.pics as string[]).map((p) => String(p))
        : cached?.pics,
      output_title:
        typeof row.output_title === 'string' ? row.output_title : cached?.output_title,
      output_url: typeof row.output_url === 'string' ? row.output_url : cached?.output_url,
      output_type: rowOutputType,
      note: typeof row.note === 'string' ? row.note : cached?.note,
      item_type:
        row.item_type === 'event'
          ? 'event'
          : row.item_type === 'deadline'
            ? 'deadline'
            : cached?.item_type || 'deadline',
      proof_url: String(row.proof_url || ''),
      proof_note: (row.proof_note as string) || cached?.proof_note || '',
      deadline_history_json: Array.isArray(row.deadline_history_json)
        ? (row.deadline_history_json as DeadlineHistoryEntry[])
        : cached?.deadline_history_json || [],
      google_event_id:
        typeof row.google_event_id === 'string'
          ? row.google_event_id
          : row.google_event_id === null
            ? null
            : cached?.google_event_id ?? null,
      last_synced_at:
        typeof row.last_synced_at === 'string'
          ? row.last_synced_at
          : cached?.last_synced_at ?? null,
      external_source:
        row.external_source === 'google_calendar' || row.external_source === 'web'
          ? row.external_source
          : cached?.external_source ?? null,
      is_sensitive: sp?.is_sensitive ?? false,
      created_at: String(row.created_at || new Date().toISOString()),
    };
  });
}

export async function fetchDeliverablesFromSupabase(
  spaces: Space[],
  cachedDeliverables: Deliverable[] = []
): Promise<{ ok: boolean; deliverables: Deliverable[]; error?: string }> {
  if (!supabase) {
    return { ok: false, deliverables: cachedDeliverables };
  }
  try {
    const { data, error } = await supabase
      .from('deliverables')
      .select('*')
      .order('due_at', { ascending: true });
    if (error || !Array.isArray(data)) {
      return {
        ok: false,
        deliverables: cachedDeliverables,
        error: error?.message,
      };
    }
    const hydrated = hydrateDeliverableRows(
      data as Record<string, unknown>[],
      spaces,
      cachedDeliverables
    );
    return { ok: true, deliverables: hydrated };
  } catch (err) {
    return {
      ok: false,
      deliverables: cachedDeliverables,
      error: err instanceof Error ? err.message : 'Lỗi mạng khi tải deliverables từ Supabase.',
    };
  }
}

function toSopTemplateRow(tpl: SopTemplate, ownerId: string) {
  return {
    id: tpl.id,
    owner_id: tpl.owner_id || ownerId,
    workspace_type: tpl.workspace_type,
    title: tpl.title,
    description: tpl.description || '',
    milestones_json: tpl.milestones_json || [],
    rules_json: tpl.rules_json || [],
    created_at: tpl.created_at || new Date().toISOString(),
  };
}

function toStudyPackRow(pack: StudyPack, includeGenerated = true) {
  const base = {
    id: pack.id,
    workspace_id: pack.workspace_id,
    space_id: pack.space_id,
    title: pack.title,
    source_document_ids: pack.source_document_ids,
    created_at: pack.created_at || new Date().toISOString(),
  };
  if (includeGenerated) {
    return {
      ...base,
      ...(pack.source_note_ids ? { source_note_ids: pack.source_note_ids } : {}),
      ...(pack.cheat_sheet_json ? { cheat_sheet_json: pack.cheat_sheet_json } : {}),
      ...(pack.flashcards_json ? { flashcards_json: pack.flashcards_json } : {}),
      ...(pack.practice_questions_json
        ? { practice_questions_json: pack.practice_questions_json }
        : {}),
    };
  }
  return base;
}

function toAuditSessionRow(session: AuditSession, includeChecklist = true) {
  const base = {
    id: session.id,
    deliverable_id: session.deliverable_id,
    file_name: session.file_name,
    version_number: session.version_number,
    readiness_score: session.readiness_score,
  };
  if (includeChecklist && session.manual_checklist_json) {
    return { ...base, manual_checklist_json: session.manual_checklist_json };
  }
  return base;
}

function toAuditItemRow(item: AuditItem, includeResolved = true) {
  const base = {
    id: item.id,
    session_id: item.session_id,
    rule_id: isUuid(item.rule_id) ? item.rule_id : null,
    status: item.status,
    location: item.location,
    evidence_quote: item.evidence_quote,
    fix_suggestion: item.fix_suggestion,
  };
  if (includeResolved && typeof item.is_resolved === 'boolean') {
    return { ...base, is_resolved: item.is_resolved };
  }
  return base;
}

function isUuid(val: string | null | undefined): boolean {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    val
  );
}

// ============================================================================
// DOCUMENT CHUNKING & VECTOR EMBEDDING (text-embedding-004, 768-dim)
// ============================================================================

export async function buildIndexedChunksForDocument(
  docId: string,
  contentText: string
): Promise<DocumentChunk[]> {
  const draftChunks = splitDocumentIntoChunks(contentText);
  if (draftChunks.length === 0) return [];

  const { embeddings } = await generateEmbeddings(
    draftChunks.map((c) => c.content_snippet)
  );

  return draftChunks.map((c, idx) => ({
    id: generateId('chunk'),
    document_id: docId,
    page_number: c.page_number,
    content_snippet: c.content_snippet,
    embedding: embeddings[idx] || null,
  }));
}

// ============================================================================
// HYBRID SEARCH (Supabase pgvector RPC `match_document_chunks` + Full-Text)
// ============================================================================

export interface HybridDocumentHit {
  document: DocumentItem;
  pageNumber: number | null;
  matchedSnippet: string;
  score: number;
  matchSource: 'vector' | 'hybrid' | 'keyword';
}

export interface HybridNoteHit {
  note: NoteItem;
  matchedSnippet: string;
  score: number;
}

export interface HybridSearchResult {
  documentHits: HybridDocumentHit[];
  noteHits: HybridNoteHit[];
  usedVectorRpc: boolean;
}

export async function runHybridSearch(params: {
  query: string;
  scopeAllWorkspaces: boolean;
  currentWorkspaceId: string;
  fixedSpaceId?: string;
  documents: DocumentItem[];
  documentChunks: DocumentChunk[];
  notes: NoteItem[];
  spaces: Space[];
}): Promise<HybridSearchResult> {
  const {
    query,
    scopeAllWorkspaces,
    currentWorkspaceId,
    fixedSpaceId,
    documents,
    documentChunks,
    notes,
    spaces,
  } = params;

  const trimmed = query.trim();
  const spaceMap = new Map(spaces.map((s) => [s.id, s]));

  // Scope documents & notes according to workspace toggle
  const scopedDocs = documents.filter((d) => {
    if (fixedSpaceId && d.space_id !== fixedSpaceId) return false;
    if (!scopeAllWorkspaces && d.workspace_id !== currentWorkspaceId) return false;
    return true;
  });
  const scopedDocMap = new Map(scopedDocs.map((d) => [d.id, d]));

  const scopedNotes = notes.filter((n) => {
    if (fixedSpaceId && n.space_id !== fixedSpaceId) return false;
    const sp = spaceMap.get(n.space_id);
    if (!scopeAllWorkspaces && sp && sp.workspace_id !== currentWorkspaceId) return false;
    return true;
  });

  if (!trimmed) {
    return {
      documentHits: scopedDocs.map((doc) => ({
        document: doc,
        pageNumber: null,
        matchedSnippet: doc.summary_text,
        score: 0,
        matchSource: 'keyword',
      })),
      noteHits: [],
      usedVectorRpc: false,
    };
  }

  // Branch A: Semantic Vector RPC on Supabase (`match_document_chunks`)
  const vectorPromise = (async (): Promise<
    Array<{
      document_id: string;
      page_number: number;
      content_snippet: string;
      similarity: number;
    }>
  > => {
    if (!supabase) return [];
    try {
      const { embeddings, engine } = await generateEmbeddings([trimmed]);
      const queryVec = embeddings[0];
      if (engine !== 'gemini' || !Array.isArray(queryVec) || queryVec.length !== 768) {
        return [];
      }

      const rpcPayload: Record<string, unknown> = {
        query_embedding: queryVec,
        match_threshold: 0.32,
        match_count: 15,
      };
      const { data, error } = await supabase.rpc('match_document_chunks', rpcPayload);
      if (error || !Array.isArray(data)) {
        return [];
      }
      return data
        .map((row: Record<string, unknown>) => ({
          document_id: String(row.document_id || ''),
          page_number: Number(row.page_number || 1),
          content_snippet: String(row.content_snippet || ''),
          similarity: Number(row.similarity || 0.5),
        }))
        .filter((r) => scopedDocMap.has(r.document_id));
    } catch {
      return [];
    }
  })();

  // Branch B: Full-text / Intent keyword search on document_chunks, documents & notes
  const normQuery = normalizeVietnamese(trimmed);
  const terms = normQuery.split(/\s+/).filter((t) => t.length >= 2);

  const scoreText = (text: string): number => {
    const norm = normalizeVietnamese(text);
    if (!norm) return 0;
    let s = 0;
    if (norm.includes(normQuery)) s += 1.2;
    let matchedTerms = 0;
    for (const t of terms) {
      if (norm.includes(t)) matchedTerms += 1;
    }
    if (terms.length > 0 && matchedTerms > 0) {
      s += (matchedTerms / terms.length) * 0.9;
    }
    return s;
  };

  const keywordHitByDoc = new Map<
    string,
    { pageNumber: number | null; snippet: string; score: number }
  >();

  // Score chunks first for exact page numbers
  for (const chunk of documentChunks) {
    if (!scopedDocMap.has(chunk.document_id)) continue;
    const sc = scoreText(chunk.content_snippet);
    if (sc <= 0) continue;
    const prev = keywordHitByDoc.get(chunk.document_id);
    if (!prev || sc > prev.score) {
      keywordHitByDoc.set(chunk.document_id, {
        pageNumber: chunk.page_number,
        snippet:
          extractMatchSnippet(chunk.content_snippet, trimmed) ||
          chunk.content_snippet.slice(0, 200),
        score: sc,
      });
    }
  }

  // Score document title, tags, phase, summary & content_text
  for (const doc of scopedDocs) {
    const sp = spaceMap.get(doc.space_id);
    const metaText = [
      doc.title,
      doc.exam_or_phase_tag,
      doc.tags_array.join(' '),
      sp?.code || '',
      sp?.name || '',
    ].join(' ');
    const metaScore = scoreText(metaText) * 1.1;
    const bodyScore = scoreText(doc.content_text || doc.summary_text) * 0.95;
    const totalKw = Math.max(metaScore, bodyScore);
    if (totalKw <= 0) continue;

    const existing = keywordHitByDoc.get(doc.id);
    if (existing) {
      keywordHitByDoc.set(doc.id, {
        ...existing,
        score: Math.max(existing.score, totalKw) + 0.25,
      });
    } else {
      keywordHitByDoc.set(doc.id, {
        pageNumber: 1,
        snippet:
          extractMatchSnippet(doc.content_text || doc.summary_text, trimmed) ||
          doc.summary_text,
        score: totalKw,
      });
    }
  }

  // Score notes in parallel
  const noteHits: HybridNoteHit[] = [];
  for (const note of scopedNotes) {
    const sc =
      scoreText(note.title) * 1.2 + scoreText(note.content_json?.body || '') * 0.9;
    if (sc > 0.25) {
      noteHits.push({
        note,
        matchedSnippet:
          extractMatchSnippet(note.content_json?.body || note.title, trimmed) ||
          note.content_json?.body.slice(0, 160) ||
          note.title,
        score: sc,
      });
    }
  }
  noteHits.sort((a, b) => b.score - a.score);

  // Merge Vector RPC results + Keyword results
  const vectorRows = await vectorPromise;
  const usedVectorRpc = vectorRows.length > 0;
  const merged = new Map<string, HybridDocumentHit>();

  for (const [docId, kw] of keywordHitByDoc.entries()) {
    const doc = scopedDocMap.get(docId);
    if (!doc) continue;
    merged.set(docId, {
      document: doc,
      pageNumber: kw.pageNumber,
      matchedSnippet: kw.snippet,
      score: kw.score,
      matchSource: 'keyword',
    });
  }

  for (const vr of vectorRows) {
    const doc = scopedDocMap.get(vr.document_id);
    if (!doc) continue;
    const prev = merged.get(vr.document_id);
    if (prev) {
      merged.set(vr.document_id, {
        document: doc,
        pageNumber: vr.page_number || prev.pageNumber,
        matchedSnippet:
          extractMatchSnippet(vr.content_snippet, trimmed) ||
          vr.content_snippet.slice(0, 200) ||
          prev.matchedSnippet,
        score: prev.score + vr.similarity * 1.4,
        matchSource: 'hybrid',
      });
    } else {
      merged.set(vr.document_id, {
        document: doc,
        pageNumber: vr.page_number,
        matchedSnippet: vr.content_snippet.slice(0, 200),
        score: vr.similarity * 1.3,
        matchSource: 'vector',
      });
    }
  }

  const documentHits = Array.from(merged.values()).sort((a, b) => b.score - a.score);
  return {
    documentHits,
    noteHits: noteHits.slice(0, 6),
    usedVectorRpc,
  };
}

// ============================================================================
// ONE-TIME SUPABASE BOOTSTRAP & SEEDING (Protected against duplicates)
// ============================================================================

let bootstrapInFlight: Promise<DatabaseState | null> | null = null;

export async function loadSampleDataClearedFromSupabase(): Promise<boolean> {
  if (!supabase) return isSampleDataClearedLocal();
  try {
    const row = await readAppSettingsRow();
    if (row && typeof row.sample_data_cleared === 'boolean') {
      if (row.sample_data_cleared) {
        setSampleDataClearedLocal(true);
      }
      return row.sample_data_cleared;
    }
  } catch {
    // app_settings table is optional
  }
  return isSampleDataClearedLocal();
}

export async function saveSampleDataClearedToSupabase(cleared: boolean): Promise<void> {
  setSampleDataClearedLocal(cleared);
  if (!supabase) return;
  try {
    await writeAppSettingsPatch({ sample_data_cleared: cleared });
  } catch {
    // app_settings table is optional; localStorage still blocks sample re-seeding
  }
}

async function seedSupabaseOnce(sampleCleared: boolean): Promise<boolean> {
  if (!supabase) return false;
  const ownerId = await resolveCurrentOwnerId();
  const seed = createSupabaseFirstRunSeed(ownerId);

  const { data: existingWs, error: checkErr } = await supabase
    .from('workspaces')
    .select('id')
    .limit(1);

  if (checkErr) {
    console.warn('[Supabase] Unable to verify workspaces before seed:', checkErr.message);
    return false;
  }
  if (existingWs && existingWs.length > 0) {
    return true;
  }

  const { error: wsErr } = await supabase.from('workspaces').insert(seed.workspaces);
  if (wsErr) {
    console.warn('[Supabase] Seed workspaces failed:', wsErr.message);
    return false;
  }

  // Strictly block re-seeding sample data if user already cleared samples or ran Factory Reset
  if (sampleCleared || isSampleDataClearedLocal()) {
    return true;
  }

  const { error: stErr } = await supabase.from('stakeholders').insert(seed.stakeholders);
  if (stErr) console.warn('[Supabase] Seed stakeholders warning:', stErr.message);

  const { error: spErr } = await supabase.from('spaces').insert(seed.spaces.map(toSpaceRow));
  if (spErr) {
    console.warn('[Supabase] Seed spaces failed:', spErr.message);
    return false;
  }

  const { error: docErr } = await supabase
    .from('documents')
    .insert(seed.documents.map((d) => toDocumentRow(d, ownerId)));
  if (docErr) console.warn('[Supabase] Seed documents warning:', docErr.message);

  const seedChunks = seed.document_chunks.map((c) => ({
    id: c.id,
    document_id: c.document_id,
    page_number: c.page_number,
    content_snippet: c.content_snippet,
  }));
  const { error: chunkErr } = await supabase.from('document_chunks').insert(seedChunks);
  if (chunkErr) console.warn('[Supabase] Seed document_chunks warning:', chunkErr.message);

  const { error: noteErr } = await supabase
    .from('notes')
    .insert(seed.notes.map((n) => toNoteRow(n, false)));
  if (noteErr) console.warn('[Supabase] Seed notes warning:', noteErr.message);

  const { error: ruleErr } = await supabase.from('rules').insert(seed.rules.map(toRuleRow));
  if (ruleErr) console.warn('[Supabase] Seed rules warning:', ruleErr.message);

  const { error: delErr } = await supabase
    .from('deliverables')
    .insert(seed.deliverables.map((d) => toDeliverableRow(d, false)));
  if (delErr) console.warn('[Supabase] Seed deliverables warning:', delErr.message);

  return true;
}

export async function bootstrapDatabaseFromSupabase(): Promise<DatabaseState | null> {
  if (!isSupabaseEnabled() || !supabase) return null;

  if (bootstrapInFlight) {
    return bootstrapInFlight;
  }

  bootstrapInFlight = (async (): Promise<DatabaseState | null> => {
    try {
      const sampleCleared =
        isSampleDataClearedLocal() || (await loadSampleDataClearedFromSupabase());

      const { data: wsCheck, error: wsCheckErr } = await supabase
        .from('workspaces')
        .select('id')
        .limit(1);

      if (wsCheckErr) {
        console.warn(
          '[Supabase] Falling back to localStorage (workspaces check failed):',
          wsCheckErr.message
        );
        return null;
      }

      if (!wsCheck || wsCheck.length === 0) {
        const seeded = await seedSupabaseOnce(sampleCleared);
        if (!seeded) return null;
      }

      const [
        wsRes,
        stRes,
        spRes,
        docRes,
        chunkRes,
        packRes,
        sopRes,
        noteRes,
        capRes,
        ruleRes,
        delRes,
        sessRes,
        itemRes,
      ] = await Promise.all([
        supabase.from('workspaces').select('*'),
        supabase.from('stakeholders').select('*'),
        supabase.from('spaces').select('*'),
        supabase.from('documents').select('*'),
        supabase.from('document_chunks').select('id, document_id, page_number, content_snippet'),
        supabase.from('study_packs').select('*'),
        supabase.from('sop_templates').select('*'),
        supabase.from('notes').select('*'),
        supabase.from('raw_captures').select('*'),
        supabase.from('rules').select('*'),
        supabase.from('deliverables').select('*'),
        supabase.from('audit_sessions').select('*'),
        supabase.from('audit_items').select('*'),
      ]);

      if (wsRes.error || !wsRes.data || wsRes.data.length === 0) {
        console.warn('[Supabase] Unable to load workspaces, keeping localStorage.');
        return null;
      }

      const localCache = loadDatabase();
      const localSpacesMap = new Map(localCache.spaces.map((s) => [s.id, s]));
      const localDocsMap = new Map(localCache.documents.map((d) => [d.id, d]));
      const localDelivMap = new Map(localCache.deliverables.map((d) => [d.id, d]));
      const localSessMap = new Map(localCache.audit_sessions.map((s) => [s.id, s]));
      const localItemMap = new Map(localCache.audit_items.map((i) => [i.id, i]));

      const workspaces: Workspace[] = (wsRes.data as Workspace[]).map((w) => ({
        id: w.id,
        owner_id: w.owner_id || SEED_OWNER_ID,
        name: w.name,
        type: w.type === 'work' ? 'work' : 'study',
        allow_public_share: w.type === 'work' ? false : Boolean(w.allow_public_share),
      }));

      const wsTypeMap = new Map(workspaces.map((w) => [w.id, w.type]));

      const stakeholders: Stakeholder[] = ((stRes.data as Stakeholder[]) || []).map((st) => ({
        id: st.id,
        workspace_id: st.workspace_id,
        name: st.name,
        role: st.role || '',
        contact_info: st.contact_info || '',
        unspoken_rules_text: st.unspoken_rules_text || '',
      }));

      const spaces: Space[] = ((spRes.data as Record<string, unknown>[]) || []).map((row) => {
        const id = String(row.id);
        const wsId = String(row.workspace_id);
        const cached = localSpacesMap.get(id);
        const isWorkSpace = wsTypeMap.get(wsId) === 'work';
        return {
          id,
          workspace_id: wsId,
          name: String(row.name || ''),
          code: String(row.code || ''),
          stakeholder_id: row.stakeholder_id ? String(row.stakeholder_id) : null,
          pinned_links_json: Array.isArray(row.pinned_links_json)
            ? (row.pinned_links_json as Space['pinned_links_json'])
            : [],
          calendar_keyword: String(row.calendar_keyword || row.code || ''),
          semester_or_client:
            (row.semester_or_client as string) ||
            cached?.semester_or_client ||
            (isWorkSpace ? 'Dự án nội bộ' : 'Học phần hiện hành'),
          is_sensitive:
            typeof row.is_sensitive === 'boolean'
              ? row.is_sensitive
              : cached?.is_sensitive ?? isWorkSpace,
        };
      });

      const document_chunks: DocumentChunk[] = (
        (chunkRes.data as Array<{
          id: string;
          document_id: string;
          page_number?: number;
          content_snippet?: string;
        }>) || []
      ).map((ch) => ({
        id: String(ch.id),
        document_id: String(ch.document_id),
        page_number: Number(ch.page_number || 1),
        content_snippet: String(ch.content_snippet || ''),
      }));

      const chunksByDoc = new Map<string, DocumentChunk[]>();
      for (const ch of document_chunks) {
        const list = chunksByDoc.get(ch.document_id) || [];
        list.push(ch);
        chunksByDoc.set(ch.document_id, list);
      }

      const documents: DocumentItem[] = ((docRes.data as Record<string, unknown>[]) || []).map(
        (row) => {
          const id = String(row.id);
          const wsId = String(row.workspace_id);
          const cached = localDocsMap.get(id);
          const docChunks = (chunksByDoc.get(id) || []).sort(
            (a, b) => a.page_number - b.page_number
          );
          const chunkText = docChunks.map((c) => c.content_snippet).join('\n\n');
          return {
            id,
            workspace_id: wsId,
            space_id: String(row.space_id),
            uploader_id: String(row.uploader_id || SEED_OWNER_ID),
            title: String(row.title || ''),
            file_url: String(row.file_url || ''),
            file_type: (row.file_type as DocumentItem['file_type']) || 'pdf',
            tags_array: Array.isArray(row.tags_array) ? (row.tags_array as string[]) : [],
            exam_or_phase_tag: String(row.exam_or_phase_tag || ''),
            summary_text: String(row.summary_text || ''),
            content_text:
              chunkText ||
              (row.content_text as string) ||
              cached?.content_text ||
              String(row.summary_text || ''),
            is_sensitive:
              typeof row.is_sensitive === 'boolean'
                ? row.is_sensitive
                : cached?.is_sensitive ?? wsTypeMap.get(wsId) === 'work',
            created_at: String(row.created_at || new Date().toISOString()),
          };
        }
      );

      const localPackMap = new Map(localCache.study_packs.map((p) => [p.id, p]));
      const localNoteMap = new Map(localCache.notes.map((n) => [n.id, n]));

      const study_packs: StudyPack[] = packRes.error
        ? localCache.study_packs
        : ((packRes.data as Record<string, unknown>[]) || []).map((row) => {
            const id = String(row.id);
            const cached = localPackMap.get(id);
            return {
              id,
              workspace_id: String(row.workspace_id || workspaces[0]?.id || ''),
              space_id: row.space_id ? String(row.space_id) : null,
              title: String(row.title || 'Bộ ôn tập'),
              source_document_ids: Array.isArray(row.source_document_ids)
                ? (row.source_document_ids as string[])
                : [],
              source_note_ids: Array.isArray(row.source_note_ids)
                ? (row.source_note_ids as string[])
                : cached?.source_note_ids,
              cheat_sheet_json: Array.isArray(row.cheat_sheet_json)
                ? (row.cheat_sheet_json as CheatSheetItem[])
                : cached?.cheat_sheet_json,
              flashcards_json: Array.isArray(row.flashcards_json)
                ? (row.flashcards_json as FlashcardItem[])
                : cached?.flashcards_json,
              practice_questions_json: Array.isArray(row.practice_questions_json)
                ? (row.practice_questions_json as PracticeQuestionItem[])
                : cached?.practice_questions_json,
              created_at: String(row.created_at || new Date().toISOString()),
            };
          });

      const notes: NoteItem[] = ((noteRes.data as Record<string, unknown>[]) || []).map((row) => {
        const id = String(row.id);
        const cached = localNoteMap.get(id);
        const rawJson = row.content_json as { body?: string } | string | null;
        const body =
          typeof rawJson === 'string'
            ? rawJson
            : rawJson && typeof rawJson.body === 'string'
              ? rawJson.body
              : '';
        const nowIso = new Date().toISOString();
        return {
          id,
          space_id: String(row.space_id),
          title: String(row.title || ''),
          content_json: { body },
          note_kind: (row.note_kind as NoteItem['note_kind']) || 'lecture',
          attached_document_id: row.attached_document_id
            ? String(row.attached_document_id)
            : null,
          audio_bookmarks_json: Array.isArray(row.audio_bookmarks_json)
            ? (row.audio_bookmarks_json as AudioBookmark[])
            : cached?.audio_bookmarks_json || [],
          created_at: String(row.created_at || nowIso),
          updated_at: String(row.updated_at || row.created_at || nowIso),
        };
      });

      const raw_captures: RawCapture[] = ((capRes.data as Record<string, unknown>[]) || []).map(
        (row) => ({
          id: String(row.id),
          user_id: String(row.user_id || SEED_OWNER_ID),
          source_text: String(row.source_text || ''),
          created_at: String(row.created_at || new Date().toISOString()),
        })
      );

      const rules: AtomicRule[] = ((ruleRes.data as Record<string, unknown>[]) || []).map(
        (row) => ({
          id: String(row.id),
          space_id: String(row.space_id),
          stakeholder_id: row.stakeholder_id ? String(row.stakeholder_id) : null,
          content: String(row.content || ''),
          activity_type: String(row.activity_type || 'Tiểu luận'),
          note_type: String(row.note_type || 'Bảng kiểm tra'),
          severity: (row.severity as AtomicRule['severity']) || 'warning',
          check_mode: row.check_mode === 'manual' ? 'manual' : 'auto',
          scope: (row.scope as AtomicRule['scope']) || 'space',
          visibility: (row.visibility as AtomicRule['visibility']) || 'private',
          created_at: String(row.created_at || new Date().toISOString()),
        })
      );

      const ruleTextMap = new Map(rules.map((r) => [r.id, r.content]));

      // Hydrate or auto-seed sop_templates when empty (skip auto-seed when sample data was cleared)
      const activeOwnerId = await resolveCurrentOwnerId();
      let sop_templates: SopTemplate[] = [];
      if (sopRes.error) {
        sop_templates =
          localCache.sop_templates.length > 0
            ? localCache.sop_templates
            : sampleCleared
              ? []
              : createDefaultSopTemplates(activeOwnerId);
      } else if (!sopRes.data || sopRes.data.length === 0) {
        if (sampleCleared) {
          sop_templates = [];
        } else {
          const defaults = createDefaultSopTemplates(activeOwnerId);
          sop_templates = defaults;
          try {
            await supabase
              .from('sop_templates')
              .insert(defaults.map((t) => toSopTemplateRow(t, activeOwnerId)));
          } catch {
            // Table may have stricter RLS or optional columns — local defaults remain usable
          }
        }
      } else {
        sop_templates = (sopRes.data as Record<string, unknown>[]).map((row) => ({
          id: String(row.id),
          owner_id: String(row.owner_id || activeOwnerId),
          workspace_type: row.workspace_type === 'work' ? 'work' : 'study',
          title: String(row.title || 'Mẫu quy trình'),
          description: String(row.description || ''),
          milestones_json: Array.isArray(row.milestones_json)
            ? (row.milestones_json as SopMilestoneTemplate[])
            : [],
          rules_json: Array.isArray(row.rules_json)
            ? (row.rules_json as SopRuleTemplate[])
            : [],
          created_at: String(row.created_at || new Date().toISOString()),
          updated_at: row.updated_at ? String(row.updated_at) : undefined,
        }));
      }

      const deliverables: Deliverable[] = ((delRes.data as Record<string, unknown>[]) || []).map(
        (row) => {
          const id = String(row.id);
          const spaceId = String(row.space_id);
          const cached = localDelivMap.get(id);
          const sp = spaces.find((s) => s.id === spaceId);
          const validQuadrants: EisenhowerQuadrant[] = [
            'urgent_important',
            'important',
            'urgent',
            'later',
          ];
          const validColors: DeliverableColorTag[] = [
            'ink',
            'amber',
            'crimson',
            'forest',
            'slate',
          ];
          const rowQuad = validQuadrants.includes(row.eisenhower_quadrant as EisenhowerQuadrant)
            ? (row.eisenhower_quadrant as EisenhowerQuadrant)
            : cached?.eisenhower_quadrant;
          const rowColor = validColors.includes(row.color_tag as DeliverableColorTag)
            ? (row.color_tag as DeliverableColorTag)
            : cached?.color_tag;

          const validOutputTypes: DeliverableOutputType[] = [
            'sheet',
            'doc',
            'slides',
            'design',
            'link',
          ];
          const rowOutputType = validOutputTypes.includes(
            row.output_type as DeliverableOutputType
          )
            ? (row.output_type as DeliverableOutputType)
            : cached?.output_type;

          return {
            id,
            space_id: spaceId,
            workspace_id:
              typeof row.workspace_id === 'string'
                ? row.workspace_id
                : sp?.workspace_id || cached?.workspace_id,
            title: String(row.title || ''),
            start_at:
              typeof row.start_at === 'string'
                ? row.start_at
                : cached?.start_at ?? null,
            due_at: String(row.due_at || new Date().toISOString()),
            channel: String(row.channel || ''),
            submission_url: String(row.submission_url || ''),
            required_format: String(row.required_format || ''),
            naming_pattern: String(row.naming_pattern || ''),
            pipeline_stage:
              (row.pipeline_stage as Deliverable['pipeline_stage']) || 'Chưa bắt đầu',
            direction: row.direction === 'waiting_for' ? 'waiting_for' : 'mine',
            eisenhower_quadrant: rowQuad,
            color_tag: rowColor,
            phase:
              typeof row.phase === 'string' ? row.phase : cached?.phase,
            task_group:
              typeof row.task_group === 'string' ? row.task_group : cached?.task_group,
            sort_order:
              typeof row.sort_order === 'number' ? row.sort_order : cached?.sort_order,
            pics: Array.isArray(row.pics)
              ? (row.pics as string[]).map((p) => String(p))
              : cached?.pics,
            output_title:
              typeof row.output_title === 'string'
                ? row.output_title
                : cached?.output_title,
            output_url:
              typeof row.output_url === 'string' ? row.output_url : cached?.output_url,
            output_type: rowOutputType,
            note: typeof row.note === 'string' ? row.note : cached?.note,
            item_type:
              row.item_type === 'event'
                ? 'event'
                : row.item_type === 'deadline'
                  ? 'deadline'
                  : cached?.item_type || 'deadline',
            proof_url: String(row.proof_url || ''),
            proof_note: (row.proof_note as string) || cached?.proof_note || '',
            deadline_history_json: Array.isArray(row.deadline_history_json)
              ? (row.deadline_history_json as DeadlineHistoryEntry[])
              : cached?.deadline_history_json || [],
            google_event_id:
              typeof row.google_event_id === 'string'
                ? row.google_event_id
                : cached?.google_event_id ?? null,
            last_synced_at:
              typeof row.last_synced_at === 'string'
                ? row.last_synced_at
                : cached?.last_synced_at ?? null,
            external_source:
              row.external_source === 'google_calendar' || row.external_source === 'web'
                ? row.external_source
                : cached?.external_source ?? null,
            is_sensitive: sp?.is_sensitive ?? false,
            created_at: String(row.created_at || new Date().toISOString()),
          };
        }
      );

      const delivSpaceMap = new Map(deliverables.map((d) => [d.id, d.space_id]));

      const audit_sessions: AuditSession[] = (
        (sessRes.data as Record<string, unknown>[]) || []
      ).map((row) => {
        const id = String(row.id);
        const delId = String(row.deliverable_id);
        const spaceId = delivSpaceMap.get(delId) || localSessMap.get(id)?.space_id || '';
        const cached = localSessMap.get(id);
        const manualRuleIds = rules
          .filter((r) => r.space_id === spaceId && r.check_mode === 'manual')
          .map((r) => r.id);
        const checklistFromRow = Array.isArray(row.manual_checklist_json)
          ? (row.manual_checklist_json as ManualChecklistEntry[])
          : cached?.manual_checklist_json;
        const checkedFromChecklist = checklistFromRow
          ? checklistFromRow.filter((e) => e.checked).map((e) => e.rule_id)
          : cached?.manual_checked_ids || [];

        return {
          id,
          deliverable_id: delId,
          space_id: spaceId,
          file_name: String(row.file_name || ''),
          version_number: Number(row.version_number || 1),
          readiness_score: Number(row.readiness_score || 0),
          previous_session_id: cached?.previous_session_id ?? null,
          previous_readiness_score: cached?.previous_readiness_score ?? null,
          brief_reference_title: cached?.brief_reference_title,
          slide_image_count: cached?.slide_image_count,
          engine: cached?.engine || 'gemini',
          engine_note:
            cached?.engine_note || 'Báo cáo đã đồng bộ từ Supabase (Zero Retention cho bản nháp).',
          summary: cached?.summary || `Phiên kiểm duyệt v${row.version_number || 1}`,
          manual_rule_ids: cached?.manual_rule_ids || manualRuleIds,
          manual_checked_ids: checkedFromChecklist,
          manual_checklist_json: checklistFromRow,
          pii_masked_count: cached?.pii_masked_count || 0,
          created_at: String(row.created_at || cached?.created_at || new Date().toISOString()),
        };
      });

      const audit_items: AuditItem[] = (
        (itemRes.data as Record<string, unknown>[]) || []
      ).map((row) => {
        const id = String(row.id);
        const ruleId = row.rule_id ? String(row.rule_id) : 'tech-check';
        const cached = localItemMap.get(id);
        return {
          id,
          session_id: String(row.session_id),
          rule_id: ruleId,
          rule_content:
            cached?.rule_content ||
            ruleTextMap.get(ruleId) ||
            (row.location === 'Tên tệp đầu vào'
              ? 'Chuẩn đặt tên tệp (Regex)'
              : 'Tiêu chuẩn kiểm duyệt'),
          status: (row.status as AuditItem['status']) || 'warning',
          location: String(row.location || ''),
          evidence_quote: String(row.evidence_quote || ''),
          fix_suggestion: String(row.fix_suggestion || ''),
          is_technical:
            cached?.is_technical ?? (!row.rule_id || String(row.location).includes('tệp')),
          cluster: cached?.cluster,
          is_resolved:
            typeof row.is_resolved === 'boolean'
              ? row.is_resolved
              : cached?.is_resolved ?? false,
        };
      });

      const hydrated: DatabaseState = {
        workspaces,
        stakeholders,
        spaces,
        documents,
        document_chunks,
        study_packs,
        sop_templates,
        notes,
        raw_captures,
        rules,
        deliverables,
        audit_sessions,
        audit_items,
      };

      saveDatabase(hydrated);
      return hydrated;
    } catch (err) {
      console.warn('[Supabase] Bootstrap error, falling back to localStorage:', err);
      return null;
    } finally {
      bootstrapInFlight = null;
    }
  })();

  return bootstrapInFlight;
}

// ============================================================================
// SUPABASE STORAGE UPLOAD HELPERS (os-documents & os-proofs)
// ============================================================================

export async function uploadDocumentFile(
  file: File,
  spaceId: string
): Promise<string | null> {
  return uploadToSupabaseStorage(SUPABASE_BUCKETS.DOCUMENTS, spaceId || 'general', file);
}

export async function uploadProofFile(
  file: File,
  deliverableId: string
): Promise<string | null> {
  return uploadToSupabaseStorage(SUPABASE_BUCKETS.PROOFS, deliverableId || 'proofs', file);
}

// ============================================================================
// TABLE-BY-TABLE SUPABASE CRUD SYNC OPERATIONS (Fail-safe, never crashes UI)
// ============================================================================

export async function syncCreateSpace(
  space: Space
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const { error } = await supabase.from('spaces').insert(toSpaceRow(space));
    if (error) {
      console.warn('[Supabase] insert spaces:', error.message);
      return { ok: false, error: `Lỗi tạo không gian trên Supabase: ${error.message}` };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi mạng khi tạo không gian.';
    console.warn('[Supabase] insert spaces network error:', err);
    return { ok: false, error: msg };
  }
}

export async function syncUpdateSpace(space: Space): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('spaces')
      .update(toSpaceRow(space))
      .eq('id', space.id);
    if (error) console.warn('[Supabase] update spaces:', error.message);
  } catch (err) {
    console.warn('[Supabase] update spaces network error:', err);
  }
}

export async function syncCreateDocument(
  doc: DocumentItem,
  indexedChunks?: DocumentChunk[]
): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveCurrentOwnerId();
    const { error } = await supabase.from('documents').insert(toDocumentRow(doc, ownerId));
    if (error) {
      console.warn('[Supabase] insert documents:', error.message);
      return;
    }

    const chunksToSave =
      indexedChunks && indexedChunks.length > 0
        ? indexedChunks
        : await buildIndexedChunksForDocument(doc.id, doc.content_text || doc.summary_text);

    if (chunksToSave.length > 0) {
      const withVectors = chunksToSave.map((c) => ({
        id: c.id,
        document_id: c.document_id,
        page_number: c.page_number,
        content_snippet: c.content_snippet,
        ...(Array.isArray(c.embedding) && c.embedding.length === 768
          ? { embedding: c.embedding }
          : {}),
      }));

      const { error: chunkErr } = await supabase.from('document_chunks').insert(withVectors);
      if (chunkErr) {
        // Retry strictly with text & page_number so Full-text Search always persists
        const plainChunks = chunksToSave.map((c) => ({
          id: c.id,
          document_id: c.document_id,
          page_number: c.page_number,
          content_snippet: c.content_snippet,
        }));
        const { error: retryErr } = await supabase
          .from('document_chunks')
          .insert(plainChunks);
        if (retryErr) {
          console.warn('[Supabase] insert document_chunks:', retryErr.message);
        }
      }
    }
  } catch (err) {
    console.warn('[Supabase] insert documents network error:', err);
  }
}

export async function syncDeleteDocument(docId: string): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from('document_chunks').delete().eq('document_id', docId);
    const { error } = await supabase.from('documents').delete().eq('id', docId);
    if (error) console.warn('[Supabase] delete documents:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete documents network error:', err);
  }
}

export async function syncCreateStakeholder(st: Stakeholder): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('stakeholders').insert(toStakeholderRow(st));
    if (error) console.warn('[Supabase] insert stakeholders:', error.message);
  } catch (err) {
    console.warn('[Supabase] insert stakeholders network error:', err);
  }
}

export async function syncUpdateStakeholder(st: Stakeholder): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('stakeholders')
      .update(toStakeholderRow(st))
      .eq('id', st.id);
    if (error) console.warn('[Supabase] update stakeholders:', error.message);
  } catch (err) {
    console.warn('[Supabase] update stakeholders network error:', err);
  }
}

export async function syncDeleteStakeholder(stakeholderId: string): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('stakeholders').delete().eq('id', stakeholderId);
    if (error) console.warn('[Supabase] delete stakeholders:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete stakeholders network error:', err);
  }
}

export async function syncCreateStudyPack(pack: StudyPack): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('study_packs').insert(toStudyPackRow(pack, true));
    if (error) {
      await supabase.from('study_packs').insert(toStudyPackRow(pack, false));
    }
  } catch (err) {
    console.warn('[Supabase] insert study_packs network error:', err);
  }
}

export async function syncUpdateStudyPack(pack: StudyPack): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('study_packs')
      .update(toStudyPackRow(pack, true))
      .eq('id', pack.id);
    if (error) {
      await supabase
        .from('study_packs')
        .update(toStudyPackRow(pack, false))
        .eq('id', pack.id);
    }
  } catch (err) {
    console.warn('[Supabase] update study_packs network error:', err);
  }
}

export async function syncDeleteStudyPack(packId: string): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('study_packs').delete().eq('id', packId);
    if (error) console.warn('[Supabase] delete study_packs:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete study_packs network error:', err);
  }
}

export async function syncCreateNote(note: NoteItem): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('notes').insert(toNoteRow(note, true));
    if (error) {
      await supabase.from('notes').insert(toNoteRow(note, false));
    }
  } catch (err) {
    console.warn('[Supabase] insert notes network error:', err);
  }
}

const noteUpdateTimers = new Map<string, number>();

export function syncUpdateNoteDebounced(note: NoteItem): void {
  if (!supabase) return;
  const prev = noteUpdateTimers.get(note.id);
  if (prev) window.clearTimeout(prev);
  const timer = window.setTimeout(async () => {
    noteUpdateTimers.delete(note.id);
    if (!supabase) return;
    try {
      const { error } = await supabase
        .from('notes')
        .update(toNoteRow(note, true))
        .eq('id', note.id);
      if (error) {
        await supabase
          .from('notes')
          .update(toNoteRow(note, false))
          .eq('id', note.id);
      }
    } catch (err) {
      console.warn('[Supabase] update notes network error:', err);
    }
  }, 500);
  noteUpdateTimers.set(note.id, timer);
}

export async function syncDeleteNote(noteId: string): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('notes').delete().eq('id', noteId);
    if (error) console.warn('[Supabase] delete notes:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete notes network error:', err);
  }
}

export async function syncCreateRawCapture(capture: RawCapture): Promise<void> {
  if (!supabase) return;
  try {
    const authUserId = await getAuthenticatedUserId();
    const { error } = await supabase
      .from('raw_captures')
      .insert(toRawCaptureRow(capture, authUserId));
    if (error) console.warn('[Supabase] insert raw_captures:', error.message);
  } catch (err) {
    console.warn('[Supabase] insert raw_captures network error:', err);
  }
}

export async function syncCreateRule(rule: AtomicRule): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('rules').insert(toRuleRow(rule));
    if (error) console.warn('[Supabase] insert rules:', error.message);
  } catch (err) {
    console.warn('[Supabase] insert rules network error:', err);
  }
}

export async function syncCreateRulesBatch(rules: AtomicRule[]): Promise<void> {
  if (!supabase || rules.length === 0) return;
  try {
    const { error } = await supabase.from('rules').insert(rules.map(toRuleRow));
    if (error) console.warn('[Supabase] batch insert rules:', error.message);
  } catch (err) {
    console.warn('[Supabase] batch insert rules network error:', err);
  }
}

export async function syncUpdateRule(rule: AtomicRule): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('rules')
      .update(toRuleRow(rule))
      .eq('id', rule.id);
    if (error) console.warn('[Supabase] update rules:', error.message);
  } catch (err) {
    console.warn('[Supabase] update rules network error:', err);
  }
}

export async function syncDeleteRule(ruleId: string): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('rules').delete().eq('id', ruleId);
    if (error) console.warn('[Supabase] delete rules:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete rules network error:', err);
  }
}

export async function syncCreateDeliverable(
  del: Deliverable
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const hasWs = Boolean(del.workspace_id);
    const { error } = await supabase
      .from('deliverables')
      .insert(toDeliverableRow(del, true, hasWs));
    if (!error) return { ok: true };

    if (hasWs) {
      const retryNoWs = await supabase
        .from('deliverables')
        .insert(toDeliverableRow(del, true, false));
      if (!retryNoWs.error) return { ok: true };
    }

    // Preserve calendar sync columns (google_event_id, start_at, item_type, last_synced_at)
    const retryCalMeta = await supabase
      .from('deliverables')
      .insert(toDeliverableRow(del, false, false));
    if (!retryCalMeta.error) return { ok: true };

    const retryCore = await supabase
      .from('deliverables')
      .insert(toDeliverableCoreOnlyRow(del));
    if (retryCore.error) {
      console.warn('[Supabase] insert deliverables:', retryCore.error.message);
      return { ok: false, error: retryCore.error.message };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi mạng khi lưu đầu việc.';
    console.warn('[Supabase] insert deliverables network error:', err);
    return { ok: false, error: msg };
  }
}

export async function syncCreateDeliverablesBatch(
  items: Deliverable[]
): Promise<{ ok: boolean; error?: string; savedCount: number; failedCount: number }> {
  if (!supabase || items.length === 0) {
    return { ok: true, savedCount: items.length, failedCount: 0 };
  }
  try {
    const anyHasWs = items.some((d) => Boolean(d.workspace_id));
    const firstTry = await supabase
      .from('deliverables')
      .insert(items.map((d) => toDeliverableRow(d, true, anyHasWs)));
    if (!firstTry.error) {
      return { ok: true, savedCount: items.length, failedCount: 0 };
    }

    // Retry without workspace_id if remote table does not define deliverables.workspace_id
    if (anyHasWs) {
      const secondTry = await supabase
        .from('deliverables')
        .insert(items.map((d) => toDeliverableRow(d, true, false)));
      if (!secondTry.error) {
        return { ok: true, savedCount: items.length, failedCount: 0 };
      }
    }

    // Retry preserving calendar sync columns (google_event_id, start_at, item_type, last_synced_at)
    const calMetaTry = await supabase
      .from('deliverables')
      .insert(items.map((d) => toDeliverableRow(d, false, false)));
    if (!calMetaTry.error) {
      return { ok: true, savedCount: items.length, failedCount: 0 };
    }

    // If pipeline_stage CHECK rejects 'not_started' vs Vietnamese, retry with alternate stage while keeping calendar columns
    const stageConstraintErr = /pipeline_stage|check constraint/i.test(
      `${firstTry.error.message} ${calMetaTry.error.message}`
    );
    if (stageConstraintErr) {
      const altStageItems = items.map((d) => ({
        ...d,
        pipeline_stage: (d.pipeline_stage === 'not_started'
          ? 'Chưa bắt đầu'
          : 'not_started') as Deliverable['pipeline_stage'],
      }));
      const altTry = await supabase
        .from('deliverables')
        .insert(altStageItems.map((d) => toDeliverableRow(d, true, false)));
      if (!altTry.error) {
        return { ok: true, savedCount: items.length, failedCount: 0 };
      }
      const altCalTry = await supabase
        .from('deliverables')
        .insert(altStageItems.map((d) => toDeliverableRow(d, false, false)));
      if (!altCalTry.error) {
        return { ok: true, savedCount: items.length, failedCount: 0 };
      }
    }

    // Final fallback with core columns only if extended columns are not yet migrated
    const coreTry = await supabase
      .from('deliverables')
      .insert(items.map((d) => toDeliverableCoreOnlyRow(d)));
    if (!coreTry.error) {
      return { ok: true, savedCount: items.length, failedCount: 0 };
    }

    const finalMsg = coreTry.error.message || calMetaTry.error.message || firstTry.error.message;
    console.warn('[Supabase] batch insert deliverables:', finalMsg);
    return {
      ok: false,
      error: `Lỗi lưu Supabase (deliverables): ${finalMsg}`,
      savedCount: 0,
      failedCount: items.length,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi mạng khi lưu hàng loạt lên Supabase.';
    console.warn('[Supabase] batch insert deliverables network error:', err);
    return { ok: false, error: msg, savedCount: 0, failedCount: items.length };
  }
}

export async function syncUpdateDeliverable(
  del: Deliverable
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const { error } = await supabase
      .from('deliverables')
      .update(toDeliverableRow(del, true, false))
      .eq('id', del.id);
    if (!error) return { ok: true };

    // Fallback keeping calendar sync columns (google_event_id, start_at, item_type, last_synced_at)
    const { error: calMetaErr } = await supabase
      .from('deliverables')
      .update(toDeliverableRow(del, false, false))
      .eq('id', del.id);
    if (!calMetaErr) return { ok: true };

    // Final fallback if extended columns haven't been migrated yet
    const { error: retryErr } = await supabase
      .from('deliverables')
      .update(toDeliverableCoreOnlyRow(del))
      .eq('id', del.id);
    if (retryErr) {
      console.warn('[Supabase] update deliverables:', retryErr.message);
      return { ok: false, error: `Lỗi cập nhật Supabase: ${retryErr.message}` };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi mạng khi cập nhật đầu việc.';
    console.warn('[Supabase] update deliverables network error:', err);
    return { ok: false, error: msg };
  }
}

export async function syncDeleteDeliverable(delId: string): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('deliverables').delete().eq('id', delId);
    if (error) console.warn('[Supabase] delete deliverables:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete deliverables network error:', err);
  }
}

/**
 * Zero Retention for AI Audit Drafts:
 * Strictly saves structured report metadata (`audit_sessions`) and evidence rows (`audit_items`).
 * Never uploads draft files to Supabase Storage.
 */
export async function syncCreateAuditSession(
  session: AuditSession,
  items: AuditItem[]
): Promise<void> {
  if (!supabase) return;
  try {
    const { error: sessErr } = await supabase
      .from('audit_sessions')
      .insert(toAuditSessionRow(session, true));
    if (sessErr) {
      const { error: retryErr } = await supabase
        .from('audit_sessions')
        .insert(toAuditSessionRow(session, false));
      if (retryErr) {
        console.warn('[Supabase] insert audit_sessions:', retryErr.message);
        return;
      }
    }

    if (items.length > 0) {
      const { error: itemErr } = await supabase
        .from('audit_items')
        .insert(items.map((it) => toAuditItemRow(it, true)));
      if (itemErr) {
        const { error: retryItemErr } = await supabase
          .from('audit_items')
          .insert(items.map((it) => toAuditItemRow(it, false)));
        if (retryItemErr) {
          console.warn('[Supabase] insert audit_items:', retryItemErr.message);
        }
      }
    }
  } catch (err) {
    console.warn('[Supabase] insert audit_sessions network error:', err);
  }
}

export async function syncUpdateAuditSessionChecklist(
  sessionId: string,
  checklist: ManualChecklistEntry[]
): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('audit_sessions')
      .update({ manual_checklist_json: checklist })
      .eq('id', sessionId);
    if (error) console.warn('[Supabase] update audit_sessions checklist:', error.message);
  } catch (err) {
    console.warn('[Supabase] update audit_sessions checklist network error:', err);
  }
}

export async function syncCreateSopTemplate(tpl: SopTemplate): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveCurrentOwnerId();
    const { error } = await supabase
      .from('sop_templates')
      .insert(toSopTemplateRow(tpl, ownerId));
    if (error) console.warn('[Supabase] insert sop_templates:', error.message);
  } catch (err) {
    console.warn('[Supabase] insert sop_templates network error:', err);
  }
}

export async function syncUpdateSopTemplate(tpl: SopTemplate): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveCurrentOwnerId();
    const { error } = await supabase
      .from('sop_templates')
      .update(toSopTemplateRow(tpl, ownerId))
      .eq('id', tpl.id);
    if (error) console.warn('[Supabase] update sop_templates:', error.message);
  } catch (err) {
    console.warn('[Supabase] update sop_templates network error:', err);
  }
}

export async function syncDeleteSopTemplate(templateId: string): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('sop_templates').delete().eq('id', templateId);
    if (error) console.warn('[Supabase] delete sop_templates:', error.message);
  } catch (err) {
    console.warn('[Supabase] delete sop_templates network error:', err);
  }
}

// ============================================================================
// DATA MANAGEMENT: CLEAR SAMPLE DATA & FACTORY RESET (NEVER TOUCHES VAULT)
// ============================================================================

const SEED_SPACE_IDS = new Set<string>([
  SEED_IDS.SP_NCKH,
  SEED_IDS.SP_ECON,
  SEED_IDS.SP_NOVA,
]);

const SEED_SPACE_CODES_OR_NAMES = new Set<string>([
  'nckh301',
  'econ204',
  'nova-q4',
  'phương pháp nghiên cứu khoa học',
  'kinh tế lượng ứng dụng',
  'chiến dịch ra mắt q4 — nova retail',
]);

const SEED_STAKEHOLDER_IDS = new Set<string>([
  SEED_IDS.ST_QUAN,
  SEED_IDS.ST_LAN,
  SEED_IDS.ST_HA,
]);

const SEED_STAKEHOLDER_NAMES = new Set<string>([
  'ts. nguyễn minh quân',
  'pgs.ts. trần thị lan',
  'lê thu hà',
]);

const SEED_DOC_IDS = new Set<string>([
  SEED_IDS.DOC_1,
  SEED_IDS.DOC_2,
  SEED_IDS.DOC_3,
  SEED_IDS.DOC_4,
  SEED_IDS.DOC_5,
  SEED_IDS.DOC_6,
]);

const SEED_NOTE_IDS = new Set<string>([
  SEED_IDS.NOTE_1,
  SEED_IDS.NOTE_2,
  SEED_IDS.NOTE_3,
  SEED_IDS.NOTE_4,
]);

const SEED_RULE_IDS = new Set<string>([
  SEED_IDS.RULE_1,
  SEED_IDS.RULE_2,
  SEED_IDS.RULE_3,
  SEED_IDS.RULE_4,
  SEED_IDS.RULE_5,
  SEED_IDS.RULE_6,
  SEED_IDS.RULE_7,
  SEED_IDS.RULE_8,
  SEED_IDS.RULE_9,
  SEED_IDS.RULE_10,
  SEED_IDS.RULE_11,
]);

const SEED_DELIVERABLE_IDS = new Set<string>([
  SEED_IDS.DEL_1,
  SEED_IDS.DEL_2,
  SEED_IDS.DEL_3,
  SEED_IDS.DEL_4,
  SEED_IDS.DEL_5,
  SEED_IDS.DEL_6,
  SEED_IDS.DEL_7,
  SEED_IDS.DEL_8,
  SEED_IDS.DEL_9,
  SEED_IDS.DEL_10,
]);

const SEED_SOP_IDS = new Set<string>([SEED_IDS.SOP_STUDY, SEED_IDS.SOP_WORK]);

const SEED_SOP_TITLES = new Set<string>([
  'quy trình tiểu luận / nckh chuẩn',
  'quy trình chạy kế hoạch truyền thông / sự kiện',
]);

async function safeDeleteByIds(table: string, column: string, ids: string[]): Promise<void> {
  if (!supabase || ids.length === 0) return;
  try {
    await supabase.from(table).delete().in(column, ids);
  } catch {
    // ignore optional table or FK errors
  }
}

async function safeDeleteWhereIsSample(table: string): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from(table).delete().eq('is_sample', true);
  } catch {
    // ignore if is_sample column is absent on remote table
  }
}

/**
 * Deletes all initial sample records (is_sample = true or matching seed IDs/names)
 * from both Supabase and localStorage, keeping user-created data & the 2 Workspaces.
 * Sets sample_data_cleared = true so sample data is never auto-seeded again.
 */
export async function clearSampleDataAll(
  currentState: DatabaseState
): Promise<{ nextState: DatabaseState; removedCount: number }> {
  const sampleSpaceIds = new Set<string>(SEED_SPACE_IDS);
  for (const sp of currentState.spaces) {
    if (
      sp.is_sample ||
      SEED_SPACE_IDS.has(sp.id) ||
      SEED_SPACE_CODES_OR_NAMES.has((sp.code || '').trim().toLowerCase()) ||
      SEED_SPACE_CODES_OR_NAMES.has((sp.name || '').trim().toLowerCase())
    ) {
      sampleSpaceIds.add(sp.id);
    }
  }

  const sampleStakeholderIds = new Set<string>(SEED_STAKEHOLDER_IDS);
  for (const st of currentState.stakeholders) {
    if (
      st.is_sample ||
      SEED_STAKEHOLDER_IDS.has(st.id) ||
      SEED_STAKEHOLDER_NAMES.has((st.name || '').trim().toLowerCase())
    ) {
      sampleStakeholderIds.add(st.id);
    }
  }

  const sampleDocIds = new Set<string>(SEED_DOC_IDS);
  for (const doc of currentState.documents) {
    if (doc.is_sample || SEED_DOC_IDS.has(doc.id) || sampleSpaceIds.has(doc.space_id)) {
      sampleDocIds.add(doc.id);
    }
  }

  const sampleNoteIds = new Set<string>(SEED_NOTE_IDS);
  for (const note of currentState.notes) {
    if (note.is_sample || SEED_NOTE_IDS.has(note.id) || sampleSpaceIds.has(note.space_id)) {
      sampleNoteIds.add(note.id);
    }
  }

  const sampleRuleIds = new Set<string>(SEED_RULE_IDS);
  for (const rule of currentState.rules) {
    if (rule.is_sample || SEED_RULE_IDS.has(rule.id) || sampleSpaceIds.has(rule.space_id)) {
      sampleRuleIds.add(rule.id);
    }
  }

  const sampleDeliverableIds = new Set<string>(SEED_DELIVERABLE_IDS);
  for (const del of currentState.deliverables) {
    if (del.is_sample || SEED_DELIVERABLE_IDS.has(del.id) || sampleSpaceIds.has(del.space_id)) {
      sampleDeliverableIds.add(del.id);
    }
  }

  const sampleSopIds = new Set<string>(SEED_SOP_IDS);
  for (const sop of currentState.sop_templates) {
    if (
      sop.is_sample ||
      SEED_SOP_IDS.has(sop.id) ||
      SEED_SOP_TITLES.has((sop.title || '').trim().toLowerCase())
    ) {
      sampleSopIds.add(sop.id);
    }
  }

  const sampleAuditSessionIds = new Set<string>();
  for (const sess of currentState.audit_sessions) {
    if (sampleDeliverableIds.has(sess.deliverable_id) || sampleSpaceIds.has(sess.space_id)) {
      sampleAuditSessionIds.add(sess.id);
    }
  }

  const keptSpaces = currentState.spaces.filter((sp) => !sampleSpaceIds.has(sp.id));
  const keptStakeholders = currentState.stakeholders.filter(
    (st) => !sampleStakeholderIds.has(st.id)
  );
  const keptDocuments = currentState.documents.filter((doc) => !sampleDocIds.has(doc.id));
  const keptChunks = currentState.document_chunks.filter((ch) => !sampleDocIds.has(ch.document_id));
  const keptNotes = currentState.notes.filter((note) => !sampleNoteIds.has(note.id));
  const keptRules = currentState.rules.filter((rule) => !sampleRuleIds.has(rule.id));
  const keptDeliverables = currentState.deliverables.filter(
    (del) => !sampleDeliverableIds.has(del.id)
  );
  const keptSops = currentState.sop_templates.filter((sop) => !sampleSopIds.has(sop.id));
  const keptAuditSessions = currentState.audit_sessions.filter(
    (s) => !sampleAuditSessionIds.has(s.id)
  );
  const keptAuditItems = currentState.audit_items.filter(
    (it) => !sampleAuditSessionIds.has(it.session_id)
  );
  const keptStudyPacks = currentState.study_packs.filter(
    (p) => !p.space_id || !sampleSpaceIds.has(p.space_id)
  );

  const removedCount =
    currentState.spaces.length -
    keptSpaces.length +
    (currentState.deliverables.length - keptDeliverables.length) +
    (currentState.notes.length - keptNotes.length) +
    (currentState.documents.length - keptDocuments.length) +
    (currentState.rules.length - keptRules.length) +
    (currentState.sop_templates.length - keptSops.length) +
    (currentState.stakeholders.length - keptStakeholders.length);

  // Persist flag FIRST so reloads can never re-seed
  await saveSampleDataClearedToSupabase(true);

  // Delete from Supabase in FK-safe order (never touches Vault tables)
  if (supabase) {
    await safeDeleteByIds('audit_items', 'session_id', Array.from(sampleAuditSessionIds));
    await safeDeleteByIds('audit_sessions', 'id', Array.from(sampleAuditSessionIds));
    await safeDeleteByIds('audit_sessions', 'deliverable_id', Array.from(sampleDeliverableIds));

    await safeDeleteByIds('deliverables', 'id', Array.from(sampleDeliverableIds));
    await safeDeleteWhereIsSample('deliverables');

    await safeDeleteByIds('rules', 'id', Array.from(sampleRuleIds));
    await safeDeleteWhereIsSample('rules');

    await safeDeleteByIds('notes', 'id', Array.from(sampleNoteIds));
    await safeDeleteWhereIsSample('notes');

    await safeDeleteByIds('document_chunks', 'document_id', Array.from(sampleDocIds));
    await safeDeleteByIds('documents', 'id', Array.from(sampleDocIds));
    await safeDeleteWhereIsSample('documents');

    await safeDeleteByIds('study_packs', 'space_id', Array.from(sampleSpaceIds));
    await safeDeleteByIds('kickoff_playbooks', 'space_id', Array.from(sampleSpaceIds));

    await safeDeleteByIds('spaces', 'id', Array.from(sampleSpaceIds));
    await safeDeleteWhereIsSample('spaces');

    await safeDeleteByIds('stakeholders', 'id', Array.from(sampleStakeholderIds));
    await safeDeleteWhereIsSample('stakeholders');

    await safeDeleteByIds('sop_templates', 'id', Array.from(sampleSopIds));
    await safeDeleteWhereIsSample('sop_templates');
  }

  const nextState: DatabaseState = {
    ...currentState,
    spaces: keptSpaces,
    stakeholders: keptStakeholders,
    documents: keptDocuments,
    document_chunks: keptChunks,
    study_packs: keptStudyPacks,
    sop_templates: keptSops,
    notes: keptNotes,
    rules: keptRules,
    deliverables: keptDeliverables,
    audit_sessions: keptAuditSessions,
    audit_items: keptAuditItems,
  };

  saveDatabase(nextState);
  return { nextState, removedCount };
}

/**
 * Wipes ALL working data (courses, projects, deliverables, documents, notes,
 * rules, SOPs, study packs, AI Audit history, playbooks, and DRL) across both
 * Supabase and localStorage while keeping the 2 empty Study/Work workspaces.
 * NEVER touches Personal Vault encrypted tables (vault_config, vault_domains,
 * vault_entries, vault_templates).
 */
export async function factoryResetWorkingData(
  currentState: DatabaseState
): Promise<DatabaseState> {
  await saveSampleDataClearedToSupabase(true);

  if (supabase) {
    const ownerId = await resolveCurrentOwnerId();
    const workspaceIds = currentState.workspaces.map((w) => w.id);
    const spaceIds = currentState.spaces.map((s) => s.id);
    const docIds = currentState.documents.map((d) => d.id);
    const delivIds = currentState.deliverables.map((d) => d.id);
    const sessionIds = currentState.audit_sessions.map((s) => s.id);

    // Helper to clear all accessible rows for a working table using parameterized filters
    const deleteAllRowsForTable = async (table: string) => {
      if (!supabase) return;
      try {
        await supabase.from(table).delete().not('id', 'is', null);
      } catch {
        // ignore if table absent or restricted
      }
    };

    // FK-safe deletion order across working tables ONLY (Vault tables untouched!)
    await safeDeleteByIds('audit_items', 'session_id', sessionIds);
    await deleteAllRowsForTable('audit_items');

    await safeDeleteByIds('audit_sessions', 'id', sessionIds);
    await safeDeleteByIds('audit_sessions', 'deliverable_id', delivIds);
    await deleteAllRowsForTable('audit_sessions');

    await safeDeleteByIds('deliverables', 'space_id', spaceIds);
    await deleteAllRowsForTable('deliverables');

    await safeDeleteByIds('rules', 'space_id', spaceIds);
    await deleteAllRowsForTable('rules');

    await safeDeleteByIds('notes', 'space_id', spaceIds);
    await deleteAllRowsForTable('notes');

    await safeDeleteByIds('document_chunks', 'document_id', docIds);
    await deleteAllRowsForTable('document_chunks');

    await safeDeleteByIds('documents', 'workspace_id', workspaceIds);
    await deleteAllRowsForTable('documents');

    await safeDeleteByIds('study_packs', 'workspace_id', workspaceIds);
    await deleteAllRowsForTable('study_packs');

    await deleteAllRowsForTable('raw_captures');
    await deleteAllRowsForTable('kickoff_playbooks');

    await safeDeleteByIds('spaces', 'workspace_id', workspaceIds);
    await deleteAllRowsForTable('spaces');

    await safeDeleteByIds('stakeholders', 'workspace_id', workspaceIds);
    await deleteAllRowsForTable('stakeholders');

    await deleteAllRowsForTable('sop_templates');

    // Wipe DRL working tables (owner-scoped + fallback)
    try {
      await supabase.from('drl_activities').delete().eq('owner_id', ownerId);
    } catch {
      // ignore
    }
    await deleteAllRowsForTable('drl_activities');
    try {
      await supabase.from('drl_semesters').delete().eq('owner_id', ownerId);
    } catch {
      // ignore
    }
    await deleteAllRowsForTable('drl_semesters');
  }

  const cleanState = createCleanEmptyDatabase(currentState.workspaces);
  saveDatabase(cleanState);

  try {
    window.localStorage.setItem(
      DRL_LOCAL_STORAGE_KEY,
      JSON.stringify({ semesters: [], activities: [] })
    );
    window.localStorage.setItem(PLAYBOOK_LOCAL_STORAGE_KEY, JSON.stringify([]));
  } catch {
    // ignore storage quota errors
  }

  return cleanState;
}
