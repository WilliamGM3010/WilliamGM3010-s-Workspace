import {
  createInitialSeedData,
  createSupabaseFirstRunSeed,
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
  AuditItem,
  AuditSession,
  DatabaseState,
  Deliverable,
  DocumentItem,
  NoteItem,
  RawCapture,
  Space,
  Stakeholder,
  Workspace,
} from '../types/schema';

const STORAGE_KEY = 'academic_work_os_mvp_v2';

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
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createInitialSeedData();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    if (!parsed || !Array.isArray(parsed.workspaces) || parsed.workspaces.length === 0) {
      const seed = createInitialSeedData();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const seedFallback = createInitialSeedData();
    return {
      workspaces: parsed.workspaces || seedFallback.workspaces,
      spaces: parsed.spaces || seedFallback.spaces,
      stakeholders: parsed.stakeholders || seedFallback.stakeholders,
      documents: parsed.documents || seedFallback.documents,
      notes: parsed.notes || seedFallback.notes,
      raw_captures: parsed.raw_captures || [],
      rules: parsed.rules || seedFallback.rules,
      deliverables: parsed.deliverables || seedFallback.deliverables,
      audit_sessions: parsed.audit_sessions || [],
      audit_items: parsed.audit_items || [],
    };
  } catch {
    return createInitialSeedData();
  }
}

export function saveDatabase(state: DatabaseState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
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
// SUPABASE ROW MAPPERS (11 PRD Tables)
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

function toNoteRow(note: NoteItem) {
  return {
    id: note.id,
    space_id: note.space_id,
    title: note.title,
    content_json: note.content_json,
    note_kind: note.note_kind,
    attached_document_id: note.attached_document_id,
  };
}

function toRawCaptureRow(capture: RawCapture, ownerId: string) {
  return {
    id: capture.id,
    user_id: capture.user_id || ownerId,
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

function toDeliverableRow(del: Deliverable) {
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

function toAuditSessionRow(session: AuditSession) {
  return {
    id: session.id,
    deliverable_id: session.deliverable_id,
    file_name: session.file_name,
    version_number: session.version_number,
    readiness_score: session.readiness_score,
  };
}

function toAuditItemRow(item: AuditItem) {
  return {
    id: item.id,
    session_id: item.session_id,
    rule_id: isUuid(item.rule_id) ? item.rule_id : null,
    status: item.status,
    location: item.location,
    evidence_quote: item.evidence_quote,
    fix_suggestion: item.fix_suggestion,
  };
}

function isUuid(val: string | null | undefined): boolean {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    val
  );
}

// ============================================================================
// ONE-TIME SUPABASE BOOTSTRAP & SEEDING (Protected against duplicates)
// ============================================================================

let bootstrapInFlight: Promise<DatabaseState | null> | null = null;

async function seedSupabaseOnce(): Promise<boolean> {
  if (!supabase) return false;
  const ownerId = await resolveCurrentOwnerId();
  const seed = createSupabaseFirstRunSeed(ownerId);

  // Double-check workspaces table is still empty right before seeding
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

  // Insert strictly in parent -> child FK order using upsert(ignoreDuplicates)
  const { error: wsErr } = await supabase
    .from('workspaces')
    .upsert(seed.workspaces, { onConflict: 'id', ignoreDuplicates: true });
  if (wsErr) {
    console.warn('[Supabase] Seed workspaces failed:', wsErr.message);
    return false;
  }

  const { error: stErr } = await supabase
    .from('stakeholders')
    .upsert(seed.stakeholders, { onConflict: 'id', ignoreDuplicates: true });
  if (stErr) console.warn('[Supabase] Seed stakeholders warning:', stErr.message);

  const { error: spErr } = await supabase
    .from('spaces')
    .upsert(seed.spaces.map(toSpaceRow), { onConflict: 'id', ignoreDuplicates: true });
  if (spErr) {
    console.warn('[Supabase] Seed spaces failed:', spErr.message);
    return false;
  }

  const { error: docErr } = await supabase
    .from('documents')
    .upsert(
      seed.documents.map((d) => toDocumentRow(d, ownerId)),
      { onConflict: 'id', ignoreDuplicates: true }
    );
  if (docErr) console.warn('[Supabase] Seed documents warning:', docErr.message);

  // Seed document_chunks (11th table) with extracted text snippets
  const chunks = seed.documents.map((d) => ({
    id: generateId(),
    document_id: d.id,
    page_number: 1,
    content_snippet: d.content_text || d.summary_text,
  }));
  const { error: chunkErr } = await supabase.from('document_chunks').insert(chunks);
  if (chunkErr) console.warn('[Supabase] Seed document_chunks warning:', chunkErr.message);

  const { error: noteErr } = await supabase
    .from('notes')
    .upsert(seed.notes.map(toNoteRow), { onConflict: 'id', ignoreDuplicates: true });
  if (noteErr) console.warn('[Supabase] Seed notes warning:', noteErr.message);

  const { error: ruleErr } = await supabase
    .from('rules')
    .upsert(seed.rules.map(toRuleRow), { onConflict: 'id', ignoreDuplicates: true });
  if (ruleErr) console.warn('[Supabase] Seed rules warning:', ruleErr.message);

  const { error: delErr } = await supabase
    .from('deliverables')
    .upsert(seed.deliverables.map(toDeliverableRow), {
      onConflict: 'id',
      ignoreDuplicates: true,
    });
  if (delErr) console.warn('[Supabase] Seed deliverables warning:', delErr.message);

  return true;
}

/**
 * Hydrates full DatabaseState from all 11 Supabase tables.
 * - If workspaces is empty on first open, automatically seeds 1 Study Mode + 1 sample Course
 *   and 1 My Work Mode + 1 sample Project (strictly once, deduplicated via promise lock).
 * - If Supabase env vars are missing or network/RLS fails, returns null so localStorage runs smoothly.
 */
export async function bootstrapDatabaseFromSupabase(): Promise<DatabaseState | null> {
  if (!isSupabaseEnabled() || !supabase) return null;

  if (bootstrapInFlight) {
    return bootstrapInFlight;
  }

  bootstrapInFlight = (async (): Promise<DatabaseState | null> => {
    try {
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
        const seeded = await seedSupabaseOnce();
        if (!seeded) return null;
      }

      const [
        wsRes,
        stRes,
        spRes,
        docRes,
        chunkRes,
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

      // Assemble document_chunks content snippets per document_id
      const chunksByDoc = new Map<string, string[]>();
      for (const ch of (chunkRes.data as Array<{
        document_id: string;
        page_number?: number;
        content_snippet?: string;
      }>) || []) {
        if (!ch.document_id || !ch.content_snippet) continue;
        const list = chunksByDoc.get(ch.document_id) || [];
        list.push(ch.content_snippet);
        chunksByDoc.set(ch.document_id, list);
      }

      const documents: DocumentItem[] = ((docRes.data as Record<string, unknown>[]) || []).map(
        (row) => {
          const id = String(row.id);
          const wsId = String(row.workspace_id);
          const cached = localDocsMap.get(id);
          const chunkText = chunksByDoc.get(id)?.join('\n\n') || '';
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

      const notes: NoteItem[] = ((noteRes.data as Record<string, unknown>[]) || []).map((row) => {
        const rawJson = row.content_json as { body?: string } | string | null;
        const body =
          typeof rawJson === 'string'
            ? rawJson
            : rawJson && typeof rawJson.body === 'string'
              ? rawJson.body
              : '';
        const nowIso = new Date().toISOString();
        return {
          id: String(row.id),
          space_id: String(row.space_id),
          title: String(row.title || ''),
          content_json: { body },
          note_kind: (row.note_kind as NoteItem['note_kind']) || 'lecture',
          attached_document_id: row.attached_document_id
            ? String(row.attached_document_id)
            : null,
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

      const deliverables: Deliverable[] = ((delRes.data as Record<string, unknown>[]) || []).map(
        (row) => {
          const id = String(row.id);
          const spaceId = String(row.space_id);
          const cached = localDelivMap.get(id);
          const sp = spaces.find((s) => s.id === spaceId);
          return {
            id,
            space_id: spaceId,
            title: String(row.title || ''),
            due_at: String(row.due_at || new Date().toISOString()),
            channel: String(row.channel || ''),
            submission_url: String(row.submission_url || ''),
            required_format: String(row.required_format || ''),
            naming_pattern: String(row.naming_pattern || ''),
            pipeline_stage:
              (row.pipeline_stage as Deliverable['pipeline_stage']) || 'Chưa bắt đầu',
            direction: row.direction === 'waiting_for' ? 'waiting_for' : 'mine',
            proof_url: String(row.proof_url || ''),
            proof_note: (row.proof_note as string) || cached?.proof_note || '',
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
        return {
          id,
          deliverable_id: delId,
          space_id: spaceId,
          file_name: String(row.file_name || ''),
          version_number: Number(row.version_number || 1),
          readiness_score: Number(row.readiness_score || 0),
          engine: cached?.engine || 'gemini',
          engine_note:
            cached?.engine_note || 'Báo cáo đã đồng bộ từ Supabase (Zero Retention cho bản nháp).',
          summary: cached?.summary || `Phiên kiểm duyệt v${row.version_number || 1}`,
          manual_rule_ids: cached?.manual_rule_ids || manualRuleIds,
          manual_checked_ids: cached?.manual_checked_ids || [],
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
        };
      });

      const hydrated: DatabaseState = {
        workspaces,
        stakeholders,
        spaces,
        documents,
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

export async function syncCreateSpace(space: Space): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('spaces').insert(toSpaceRow(space));
    if (error) console.warn('[Supabase] insert spaces:', error.message);
  } catch (err) {
    console.warn('[Supabase] insert spaces network error:', err);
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

export async function syncCreateDocument(doc: DocumentItem): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveCurrentOwnerId();
    const { error } = await supabase.from('documents').insert(toDocumentRow(doc, ownerId));
    if (error) {
      console.warn('[Supabase] insert documents:', error.message);
      return;
    }
    if (doc.content_text?.trim()) {
      const { error: chunkErr } = await supabase.from('document_chunks').insert({
        id: generateId(),
        document_id: doc.id,
        page_number: 1,
        content_snippet: doc.content_text.slice(0, 12000),
      });
      if (chunkErr) console.warn('[Supabase] insert document_chunks:', chunkErr.message);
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

export async function syncCreateNote(note: NoteItem): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('notes').insert(toNoteRow(note));
    if (error) console.warn('[Supabase] insert notes:', error.message);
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
        .update(toNoteRow(note))
        .eq('id', note.id);
      if (error) console.warn('[Supabase] update notes:', error.message);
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
    const ownerId = await resolveCurrentOwnerId();
    const { error } = await supabase
      .from('raw_captures')
      .insert(toRawCaptureRow(capture, ownerId));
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

export async function syncCreateDeliverable(del: Deliverable): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.from('deliverables').insert(toDeliverableRow(del));
    if (error) console.warn('[Supabase] insert deliverables:', error.message);
  } catch (err) {
    console.warn('[Supabase] insert deliverables network error:', err);
  }
}

export async function syncCreateDeliverablesBatch(items: Deliverable[]): Promise<void> {
  if (!supabase || items.length === 0) return;
  try {
    const { error } = await supabase
      .from('deliverables')
      .insert(items.map(toDeliverableRow));
    if (error) console.warn('[Supabase] batch insert deliverables:', error.message);
  } catch (err) {
    console.warn('[Supabase] batch insert deliverables network error:', err);
  }
}

export async function syncUpdateDeliverable(del: Deliverable): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase
      .from('deliverables')
      .update(toDeliverableRow(del))
      .eq('id', del.id);
    if (error) console.warn('[Supabase] update deliverables:', error.message);
  } catch (err) {
    console.warn('[Supabase] update deliverables network error:', err);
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
      .insert(toAuditSessionRow(session));
    if (sessErr) {
      console.warn('[Supabase] insert audit_sessions:', sessErr.message);
      return;
    }

    if (items.length > 0) {
      const { error: itemErr } = await supabase
        .from('audit_items')
        .insert(items.map(toAuditItemRow));
      if (itemErr) console.warn('[Supabase] insert audit_items:', itemErr.message);
    }
  } catch (err) {
    console.warn('[Supabase] insert audit_sessions network error:', err);
  }
}
