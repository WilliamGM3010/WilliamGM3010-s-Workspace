import { SEED_OWNER_ID } from '../data/seed';
import { supabase } from '../lib/supabase';
import type {
  KickoffPlaybook,
  PlaybookQuizQuestion,
  PlaybookStep,
  PlaybookStudySection,
  PlaybookType,
  WorkspaceType,
} from '../types/schema';

const PLAYBOOK_STORAGE_KEY = 'os_kickoff_playbooks_v1';

const VALID_PLAYBOOK_TYPES = new Set<PlaybookType>([
  'event_activity',
  'study_mastery',
  'nckh',
  'essay',
  'report',
  'custom',
]);

function normalizePlaybook(raw: Partial<KickoffPlaybook>): KickoffPlaybook | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.space_id !== 'string') {
    return null;
  }
  const nowIso = new Date().toISOString();
  const pbType: PlaybookType =
    raw.playbook_type && VALID_PLAYBOOK_TYPES.has(raw.playbook_type)
      ? raw.playbook_type
      : 'event_activity';
  const wsType: WorkspaceType = raw.workspace_type === 'work' ? 'work' : 'study';

  return {
    id: raw.id,
    owner_id: typeof raw.owner_id === 'string' && raw.owner_id ? raw.owner_id : SEED_OWNER_ID,
    space_id: raw.space_id,
    workspace_type: wsType,
    playbook_type: pbType,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Lộ trình triển khai',
    goal: typeof raw.goal === 'string' ? raw.goal : '',
    target_deadline:
      typeof raw.target_deadline === 'string' && raw.target_deadline
        ? raw.target_deadline
        : nowIso.slice(0, 10),
    source_document_ids: Array.isArray(raw.source_document_ids) ? raw.source_document_ids : [],
    source_note_ids: Array.isArray(raw.source_note_ids) ? raw.source_note_ids : [],
    source_rule_ids: Array.isArray(raw.source_rule_ids) ? raw.source_rule_ids : [],
    steps_json: Array.isArray(raw.steps_json) ? (raw.steps_json as PlaybookStep[]) : [],
    study_sections_json: Array.isArray(raw.study_sections_json)
      ? (raw.study_sections_json as PlaybookStudySection[])
      : [],
    final_exam_json: Array.isArray(raw.final_exam_json)
      ? (raw.final_exam_json as PlaybookQuizQuestion[])
      : [],
    final_exam_score: typeof raw.final_exam_score === 'number' ? raw.final_exam_score : null,
    synced_to_masterplan: Boolean(raw.synced_to_masterplan),
    engine: raw.engine === 'gemini' ? 'gemini' : 'local_fallback',
    engine_note: typeof raw.engine_note === 'string' ? raw.engine_note : '',
    pii_masked_count: typeof raw.pii_masked_count === 'number' ? raw.pii_masked_count : 0,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : nowIso,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : nowIso,
  };
}

export function loadPlaybooksLocal(): KickoffPlaybook[] {
  try {
    const raw = window.localStorage.getItem(PLAYBOOK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizePlaybook(item as Partial<KickoffPlaybook>))
      .filter((item): item is KickoffPlaybook => Boolean(item));
  } catch {
    return [];
  }
}

export function savePlaybooksLocal(playbooks: KickoffPlaybook[]): void {
  try {
    window.localStorage.setItem(PLAYBOOK_STORAGE_KEY, JSON.stringify(playbooks));
  } catch (err) {
    console.warn('[Playbook] Failed to save localStorage:', err);
  }
}

async function resolveOwnerId(fallbackOwnerId?: string): Promise<string> {
  if (!supabase) return fallbackOwnerId || SEED_OWNER_ID;
  try {
    const { data } = await supabase.auth.getUser();
    if (data?.user?.id) return data.user.id;
  } catch {
    // Offline fallback
  }
  return fallbackOwnerId || SEED_OWNER_ID;
}

export async function bootstrapPlaybooksFromSupabase(): Promise<KickoffPlaybook[] | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('kickoff_playbooks')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error || !Array.isArray(data)) {
      return null;
    }

    const mapped = data
      .map((row) => normalizePlaybook(row as Partial<KickoffPlaybook>))
      .filter((item): item is KickoffPlaybook => Boolean(item));

    if (mapped.length > 0) {
      savePlaybooksLocal(mapped);
    }
    return mapped;
  } catch {
    return null;
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidPlaybookUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export async function syncUpsertPlaybook(playbook: KickoffPlaybook): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveOwnerId(playbook.owner_id);
    const hasValidId = isValidPlaybookUuid(playbook.id);
    const fields = {
      owner_id: ownerId,
      space_id: playbook.space_id,
      workspace_type: playbook.workspace_type,
      playbook_type: playbook.playbook_type,
      title: playbook.title,
      goal: playbook.goal,
      target_deadline: playbook.target_deadline,
      source_document_ids: playbook.source_document_ids,
      source_note_ids: playbook.source_note_ids,
      source_rule_ids: playbook.source_rule_ids,
      steps_json: playbook.steps_json,
      study_sections_json: playbook.study_sections_json,
      final_exam_json: playbook.final_exam_json,
      final_exam_score: playbook.final_exam_score,
      synced_to_masterplan: playbook.synced_to_masterplan,
      engine: playbook.engine,
      engine_note: playbook.engine_note,
      pii_masked_count: playbook.pii_masked_count,
      updated_at: playbook.updated_at || new Date().toISOString(),
    };

    if (hasValidId) {
      const { data: updatedRows, error: updateErr } = await supabase
        .from('kickoff_playbooks')
        .update(fields)
        .eq('id', playbook.id)
        .select('id');

      if (updateErr) {
        console.warn('[Playbook] Supabase update skipped/offline:', updateErr.message);
        return;
      }
      if (updatedRows && updatedRows.length > 0) {
        return;
      }
    }

    const insertPayload = {
      ...(hasValidId ? { id: playbook.id } : {}),
      ...fields,
      created_at: playbook.created_at || new Date().toISOString(),
    };
    const { error: insertErr } = await supabase.from('kickoff_playbooks').insert(insertPayload);
    if (insertErr) {
      console.warn('[Playbook] Supabase insert skipped/offline:', insertErr.message);
    }
  } catch (err) {
    console.warn('[Playbook] Supabase sync failed:', err);
  }
}

export async function syncDeletePlaybook(playbookId: string): Promise<void> {
  if (!supabase || !isValidPlaybookUuid(playbookId)) return;
  try {
    const { error } = await supabase.from('kickoff_playbooks').delete().eq('id', playbookId);
    if (error) {
      console.warn('[Playbook] Supabase delete skipped/offline:', error.message);
    }
  } catch (err) {
    console.warn('[Playbook] Supabase delete failed:', err);
  }
}
