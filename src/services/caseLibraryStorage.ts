import { SEED_OWNER_ID } from '../data/seed';
import { supabase } from '../lib/supabase';
import type {
  CaseLibraryCategory,
  CaseLibraryEntry,
  CaseLibrarySeverity,
  OmniMessageRecord,
} from '../types/schema';

const CASE_STORAGE_KEY = 'os_case_library_v1';
const OMNI_MESSAGES_STORAGE_KEY = 'os_omni_messages_v1';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function resolveOwnerId(fallbackOwnerId?: string): Promise<string> {
  if (supabase) {
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user?.id && isValidUuid(data.user.id)) {
        return data.user.id;
      }
    } catch {
      // ignore auth error
    }
  }
  return isValidUuid(fallbackOwnerId) ? fallbackOwnerId : SEED_OWNER_ID;
}

function normalizeCategory(val: unknown): CaseLibraryCategory {
  if (
    val === 'academic' ||
    val === 'client_project' ||
    val === 'team_ops' ||
    val === 'technical' ||
    val === 'event_org'
  ) {
    return val;
  }
  return 'academic';
}

function normalizeSeverity(val: unknown): CaseLibrarySeverity {
  if (val === 'critical' || val === 'warning' || val === 'insight') {
    return val;
  }
  return 'warning';
}

function mapCaseFromRow(row: Record<string, unknown>): CaseLibraryEntry {
  const nowIso = new Date().toISOString();
  const rawTags = Array.isArray(row.tags)
    ? row.tags.map((t) => String(t).trim()).filter(Boolean)
    : typeof row.tags === 'string'
      ? row.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

  return {
    id: isValidUuid(row.id) ? row.id.trim() : generateUuid(),
    owner_id: isValidUuid(row.owner_id) ? row.owner_id.trim() : SEED_OWNER_ID,
    workspace_id: typeof row.workspace_id === 'string' ? row.workspace_id : '',
    space_id: typeof row.space_id === 'string' && row.space_id.trim() ? row.space_id.trim() : null,
    title: typeof row.title === 'string' ? row.title.trim() : 'Tình huống chưa đặt tên',
    category: normalizeCategory(row.category),
    severity: normalizeSeverity(row.severity),
    situation: typeof row.situation === 'string' ? row.situation : '',
    root_cause: typeof row.root_cause === 'string' ? row.root_cause : '',
    action_taken: typeof row.action_taken === 'string' ? row.action_taken : '',
    lesson_learned: typeof row.lesson_learned === 'string' ? row.lesson_learned : '',
    prevention_rule: typeof row.prevention_rule === 'string' ? row.prevention_rule : '',
    tags: rawTags,
    source_ref: typeof row.source_ref === 'string' ? row.source_ref : '',
    created_at: typeof row.created_at === 'string' && row.created_at ? row.created_at : nowIso,
    updated_at: typeof row.updated_at === 'string' && row.updated_at ? row.updated_at : nowIso,
  };
}

export function loadCasesLocal(): CaseLibraryEntry[] {
  try {
    const raw = window.localStorage.getItem(CASE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(mapCaseFromRow);
  } catch {
    return [];
  }
}

export function saveCasesLocal(cases: CaseLibraryEntry[]): void {
  try {
    window.localStorage.setItem(CASE_STORAGE_KEY, JSON.stringify(cases));
  } catch (err) {
    console.warn('[CaseLibrary] Failed to persist localStorage:', err);
  }
}

export async function bootstrapCasesFromSupabase(): Promise<CaseLibraryEntry[] | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('case_library')
      .select(
        'id, owner_id, workspace_id, space_id, title, category, severity, situation, root_cause, action_taken, lesson_learned, prevention_rule, tags, source_ref, created_at, updated_at'
      )
      .order('updated_at', { ascending: false });

    if (error) {
      console.warn('[Supabase] case_library fetch skipped:', error.message);
      return null;
    }

    const mapped = (data || []).map((row) => mapCaseFromRow(row as unknown as Record<string, unknown>));
    saveCasesLocal(mapped);
    return mapped;
  } catch (err) {
    console.warn('[Supabase] bootstrapCasesFromSupabase error:', err);
    return null;
  }
}

export async function syncSaveCaseEntry(entry: CaseLibraryEntry): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveOwnerId(entry.owner_id);
    const safeId = isValidUuid(entry.id) ? entry.id : generateUuid();
    const nowIso = new Date().toISOString();

    const fields = {
      owner_id: ownerId,
      workspace_id: isValidUuid(entry.workspace_id) ? entry.workspace_id : null,
      space_id: entry.space_id && isValidUuid(entry.space_id) ? entry.space_id : null,
      title: entry.title.trim() || 'Tình huống rút kinh nghiệm',
      category: normalizeCategory(entry.category),
      severity: normalizeSeverity(entry.severity),
      situation: entry.situation || '',
      root_cause: entry.root_cause || '',
      action_taken: entry.action_taken || '',
      lesson_learned: entry.lesson_learned || '',
      prevention_rule: entry.prevention_rule || '',
      tags: Array.isArray(entry.tags) ? entry.tags : [],
      source_ref: entry.source_ref || '',
      updated_at: nowIso,
    };

    const { data: updatedRows, error: updateErr } = await supabase
      .from('case_library')
      .update(fields)
      .eq('id', safeId)
      .select('id');

    if (updateErr) {
      console.warn('[Supabase] case_library update skipped:', updateErr.message);
      return;
    }

    if (!updatedRows || updatedRows.length === 0) {
      const { error: insertErr } = await supabase.from('case_library').insert({
        id: safeId,
        ...fields,
        created_at: entry.created_at || nowIso,
      });
      if (insertErr) {
        console.warn('[Supabase] case_library insert skipped:', insertErr.message);
      }
    }
  } catch (err) {
    console.warn('[Supabase] syncSaveCaseEntry network error:', err);
  }
}

export async function syncDeleteCaseEntry(caseId: string): Promise<void> {
  if (!supabase || !isValidUuid(caseId)) return;
  try {
    await supabase.from('case_library').delete().eq('id', caseId);
  } catch (err) {
    console.warn('[Supabase] syncDeleteCaseEntry error:', err);
  }
}

// ============================================================================
// OMNI-COMMAND ASSISTANT MESSAGES (Supabase `assistant_messages` + localStorage)
// ============================================================================

export function loadOmniMessagesLocal(): OmniMessageRecord[] {
  try {
    const raw = window.localStorage.getItem(OMNI_MESSAGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as OmniMessageRecord[];
  } catch {
    return [];
  }
}

export function saveOmniMessagesLocal(messages: OmniMessageRecord[]): void {
  try {
    window.localStorage.setItem(OMNI_MESSAGES_STORAGE_KEY, JSON.stringify(messages.slice(-120)));
  } catch (err) {
    console.warn('[OmniMessages] Failed to persist localStorage:', err);
  }
}

export async function bootstrapOmniMessagesFromSupabase(): Promise<OmniMessageRecord[] | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('assistant_messages')
      .select('id, session_id, role, content, metadata_json, created_at')
      .order('created_at', { ascending: true })
      .limit(100);

    if (error) {
      console.warn('[Supabase] assistant_messages fetch skipped:', error.message);
      return null;
    }

    const mapped: OmniMessageRecord[] = (data || [])
      .map((row) => {
        const meta =
          row.metadata_json && typeof row.metadata_json === 'object'
            ? (row.metadata_json as Partial<OmniMessageRecord>)
            : {};
        return {
          id: typeof row.id === 'string' ? row.id : generateUuid(),
          session_id: typeof row.session_id === 'string' && row.session_id ? row.session_id : 'default',
          role: row.role === 'user' ? 'user' : 'assistant',
          content: typeof row.content === 'string' ? row.content : '',
          attachments: meta.attachments,
          branch: meta.branch,
          citations: meta.citations,
          routing_reason: meta.routing_reason,
          proposed_items: meta.proposed_items,
          proposal_status: meta.proposal_status,
          saved_targets: meta.saved_targets,
          clarify_options: meta.clarify_options,
          engine: meta.engine,
          pii_masked_count: meta.pii_masked_count,
          created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        };
      });

    if (mapped.length > 0) {
      saveOmniMessagesLocal(mapped);
    }
    return mapped;
  } catch (err) {
    console.warn('[Supabase] bootstrapOmniMessagesFromSupabase error:', err);
    return null;
  }
}

export async function syncSaveOmniMessage(
  message: OmniMessageRecord,
  workspaceId?: string
): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveOwnerId();
    const safeId = isValidUuid(message.id) ? message.id : generateUuid();
    const metadata_json = {
      attachments: message.attachments,
      branch: message.branch,
      citations: message.citations,
      routing_reason: message.routing_reason,
      proposed_items: message.proposed_items,
      proposal_status: message.proposal_status,
      saved_targets: message.saved_targets,
      clarify_options: message.clarify_options,
      engine: message.engine,
      pii_masked_count: message.pii_masked_count,
    };

    const fields = {
      owner_id: ownerId,
      workspace_id: workspaceId && isValidUuid(workspaceId) ? workspaceId : null,
      session_id: message.session_id || 'default',
      role: message.role,
      content: message.content || '',
      metadata_json,
    };

    const { data: updatedRows, error: updateErr } = await supabase
      .from('assistant_messages')
      .update(fields)
      .eq('id', safeId)
      .select('id');

    if (updateErr) {
      // Schema mismatch or optional table not created yet — silent graceful fallback
      return;
    }

    if (!updatedRows || updatedRows.length === 0) {
      await supabase.from('assistant_messages').insert({
        id: safeId,
        ...fields,
        created_at: message.created_at || new Date().toISOString(),
      });
    }
  } catch {
    // Graceful offline / optional table fallback
  }
}
