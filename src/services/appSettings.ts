import { supabase } from '../lib/supabase';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Cooldown to prevent repeated 400/401/403 console spam if app_settings schema or RLS rejects writes
let appSettingsWriteCooldownUntil = 0;
let lastAppSettingsWarnKey: string | null = null;

export function isValidUuidString(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

/**
 * Returns the authenticated Supabase user's UUID, or null when unauthenticated.
 * Never returns a fake/placeholder seed UUID.
 */
export async function getAuthenticatedUserId(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) return null;
    const uid = data?.user?.id;
    return isValidUuidString(uid) ? uid.trim() : null;
  } catch {
    return null;
  }
}

function warnOnce(key: string, message: string): void {
  if (lastAppSettingsWarnKey === key) return;
  lastAppSettingsWarnKey = key;
  console.warn(message);
}

/**
 * Safely reads the current user's row from `app_settings` without probing
 * nonexistent columns (`user_id`, etc.) that cause HTTP 400 errors.
 */
export async function readAppSettingsRow(): Promise<Record<string, unknown> | null> {
  if (!supabase) return null;
  try {
    const userId = await getAuthenticatedUserId();
    if (userId) {
      const { data, error } = await supabase
        .from('app_settings')
        .select('*')
        .eq('owner_id', userId)
        .limit(1)
        .maybeSingle();
      if (!error && data) {
        return data as Record<string, unknown>;
      }
      return null;
    }

    const { data, error } = await supabase
      .from('app_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    if (!error && data) {
      return data as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Safely persists a patch to `app_settings`:
 * - When `user?.id` is a valid UUID: uses `.upsert({ owner_id: userId, ... }, { onConflict: 'owner_id' })`,
 *   falling back cleanly to select->update/insert if `owner_id` has no unique constraint.
 * - When `user?.id` is absent: checks `.select('id').limit(1).maybeSingle()` first,
 *   then `.update(...).eq('id', existing.id)` or `.insert(...)` — NEVER calls `onConflict` on null/non-unique columns.
 */
export async function writeAppSettingsPatch(
  fields: Record<string, unknown>,
  fallbackFields?: Record<string, unknown>
): Promise<boolean> {
  if (!supabase) return false;
  if (Date.now() < appSettingsWriteCooldownUntil) return false;

  const client = supabase;
  const nowIso = new Date().toISOString();
  const userId = await getAuthenticatedUserId();

  const tryPersistPayload = async (
    payloadFields: Record<string, unknown>
  ): Promise<{ ok: boolean; errorMsg?: string; status?: number }> => {
    try {
      if (userId) {
        const { error, status } = await client
          .from('app_settings')
          .upsert(
            { owner_id: userId, ...payloadFields, updated_at: nowIso },
            { onConflict: 'owner_id' }
          );
        if (!error) return { ok: true };

        // If Postgres reports missing unique constraint for ON CONFLICT (42P10), fall back to select -> update/insert
        const isConflictConstraintError =
          error.code === '42P10' ||
          /no unique or exclusion constraint matching the ON CONFLICT/i.test(error.message || '');
        if (isConflictConstraintError) {
          const existing = await client
            .from('app_settings')
            .select('id')
            .eq('owner_id', userId)
            .limit(1)
            .maybeSingle();

          if (!existing.error && existing.data && existing.data.id) {
            const upd = await client
              .from('app_settings')
              .update({ ...payloadFields, updated_at: nowIso })
              .eq('id', existing.data.id);
            return upd.error
              ? { ok: false, errorMsg: upd.error.message, status: upd.status }
              : { ok: true };
          }

          const ins = await client
            .from('app_settings')
            .insert({ owner_id: userId, ...payloadFields, updated_at: nowIso });
          return ins.error
            ? { ok: false, errorMsg: ins.error.message, status: ins.status }
            : { ok: true };
        }

        return { ok: false, errorMsg: error.message, status };
      }

      // No authenticated user.id: NEVER use onConflict — check existing row first, then update or insert
      const existing = await client
        .from('app_settings')
        .select('id')
        .limit(1)
        .maybeSingle();

      if (!existing.error && existing.data && existing.data.id) {
        const upd = await client
          .from('app_settings')
          .update({ ...payloadFields, updated_at: nowIso })
          .eq('id', existing.data.id);
        return upd.error
          ? { ok: false, errorMsg: upd.error.message, status: upd.status }
          : { ok: true };
      }

      const ins = await client
        .from('app_settings')
        .insert({ ...payloadFields, updated_at: nowIso });
      return ins.error
        ? { ok: false, errorMsg: ins.error.message, status: ins.status }
        : { ok: true };
    } catch (err) {
      return {
        ok: false,
        errorMsg: err instanceof Error ? err.message : 'Network error',
      };
    }
  };

  const first = await tryPersistPayload(fields);
  if (first.ok) {
    lastAppSettingsWarnKey = null;
    return true;
  }

  if (fallbackFields) {
    const second = await tryPersistPayload(fallbackFields);
    if (second.ok) {
      lastAppSettingsWarnKey = null;
      return true;
    }
    appSettingsWriteCooldownUntil = Date.now() + 60_000;
    warnOnce(
      `app_settings:${second.status || ''}:${second.errorMsg || ''}`,
      `[Supabase] app_settings sync tạm dừng 60s (${second.errorMsg || '400/RLS'}). Dữ liệu cục bộ vẫn được lưu.`
    );
    return false;
  }

  appSettingsWriteCooldownUntil = Date.now() + 60_000;
  warnOnce(
    `app_settings:${first.status || ''}:${first.errorMsg || ''}`,
    `[Supabase] app_settings sync tạm dừng 60s (${first.errorMsg || '400/RLS'}). Dữ liệu cục bộ vẫn được lưu.`
  );
  return false;
}
