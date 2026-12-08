import { createInitialSeedData } from '../data/seed';
import type { DatabaseState } from '../types/schema';

const STORAGE_KEY = 'academic_work_os_mvp_v1';

export interface SupabaseAdapterConfig {
  url: string;
  anonKey: string;
  configured: boolean;
}

export function getSupabaseConfig(): SupabaseAdapterConfig {
  const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
  };
}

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

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
