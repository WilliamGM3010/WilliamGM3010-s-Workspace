import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type {
  CalendarSyncScope,
  CalendarSyncSettings,
  Deliverable,
  DeliverableItemType,
  GoogleCalendarListItem,
  Space,
  Workspace,
} from '../types/schema';
import { isDeliverableDone, normalizeVietnamese, toVnDateKey } from '../utils/format';
import { classifyCalendarColorTag } from '../utils/calendarColors';
import { readAppSettingsRow, writeAppSettingsPatch } from './appSettings';
import { fetchDeliverablesFromSupabase, generateId, syncCreateSpace } from './storage';

const CALENDAR_SYNC_STORAGE_KEY = 'os_calendar_sync_settings_v1';
const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_CALENDAR_SCOPE =
  'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly';
const ERROR_BACKOFF_MS = 60_000;

// RAM-ONLY Google OAuth access token (never stored in localStorage/sessionStorage)
let ramAccessToken: string | null = null;
let ramAccessTokenExpiresAt = 0;

// In-flight mutex + 60s error backoff to prevent overlapping or looping requests
let pullInFlight = false;
let calendarSyncBackoffUntil = 0;
let lastCalendarWarnMsg: string | null = null;

function recordCalendarSyncError(message: string): void {
  calendarSyncBackoffUntil = Date.now() + ERROR_BACKOFF_MS;
  if (lastCalendarWarnMsg !== message) {
    lastCalendarWarnMsg = message;
    console.warn(`[CalendarSync] ${message} (tạm dừng tự động đồng bộ 60s)`);
  }
}

function clearCalendarSyncError(): void {
  calendarSyncBackoffUntil = 0;
  lastCalendarWarnMsg = null;
}

export function getCalendarSyncBackoffUntil(): number {
  return calendarSyncBackoffUntil;
}

export function generateSecureSyncToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeCalendarIds(ids: unknown, primaryFallback = 'primary'): string[] {
  if (Array.isArray(ids)) {
    const clean = Array.from(
      new Set(
        ids
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      )
    );
    if (clean.length > 0) return clean;
  }
  return [primaryFallback || 'primary'];
}

export function createDefaultCalendarSyncSettings(): CalendarSyncSettings {
  return {
    two_way_enabled: false,
    auto_sync_enabled: true,
    include_completed: false,
    sync_scope: 'all',
    google_calendar_id: 'primary',
    google_calendar_ids: ['primary'],
    google_refresh_token: null,
    google_sync_token: null,
    calendar_sync_token: generateSecureSyncToken(),
    default_space_id: '',
    last_synced_at: null,
    connected_email: null,
  };
}

export function loadCalendarSyncSettingsLocal(): CalendarSyncSettings {
  try {
    const raw = window.localStorage.getItem(CALENDAR_SYNC_STORAGE_KEY);
    if (!raw) {
      const defaults = createDefaultCalendarSyncSettings();
      saveCalendarSyncSettingsLocal(defaults);
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<CalendarSyncSettings>;
    const defaults = createDefaultCalendarSyncSettings();
    const scope: CalendarSyncScope =
      parsed.sync_scope === 'study' || parsed.sync_scope === 'work' ? parsed.sync_scope : 'all';
    const primaryCalId =
      typeof parsed.google_calendar_id === 'string' && parsed.google_calendar_id.trim()
        ? parsed.google_calendar_id.trim()
        : 'primary';
    return {
      two_way_enabled: Boolean(parsed.two_way_enabled),
      auto_sync_enabled: parsed.auto_sync_enabled !== false,
      include_completed: Boolean(parsed.include_completed),
      sync_scope: scope,
      google_calendar_id: primaryCalId,
      google_calendar_ids: normalizeCalendarIds(parsed.google_calendar_ids, primaryCalId),
      google_refresh_token: null, // Refresh token stays in Supabase app_settings, not localStorage
      google_sync_token:
        typeof parsed.google_sync_token === 'string' ? parsed.google_sync_token : null,
      calendar_sync_token:
        typeof parsed.calendar_sync_token === 'string' &&
        /^[A-Za-z0-9_-]{16,128}$/.test(parsed.calendar_sync_token)
          ? parsed.calendar_sync_token
          : defaults.calendar_sync_token,
      default_space_id: typeof parsed.default_space_id === 'string' ? parsed.default_space_id : '',
      last_synced_at: typeof parsed.last_synced_at === 'string' ? parsed.last_synced_at : null,
      connected_email: typeof parsed.connected_email === 'string' ? parsed.connected_email : null,
    };
  } catch {
    return createDefaultCalendarSyncSettings();
  }
}

export function saveCalendarSyncSettingsLocal(settings: CalendarSyncSettings): void {
  try {
    // Strip google_refresh_token before persisting to browser localStorage
    const safeLocal: CalendarSyncSettings = {
      ...settings,
      google_refresh_token: null,
    };
    window.localStorage.setItem(CALENDAR_SYNC_STORAGE_KEY, JSON.stringify(safeLocal));
  } catch {
    // ignore quota errors
  }
}

export async function loadCalendarSyncSettingsFromSupabase(): Promise<CalendarSyncSettings> {
  const local = loadCalendarSyncSettingsLocal();
  if (!supabase) return local;

  try {
    const row = await readAppSettingsRow();
    if (!row) return local;

    const remoteConfig =
      row.calendar_sync_config_json && typeof row.calendar_sync_config_json === 'object'
        ? (row.calendar_sync_config_json as Partial<CalendarSyncSettings>)
        : {};

    const remoteRefresh =
      typeof row.google_refresh_token === 'string' && row.google_refresh_token.trim()
        ? row.google_refresh_token.trim()
        : null;
    const remoteSyncToken =
      typeof row.google_sync_token === 'string' && row.google_sync_token.trim()
        ? row.google_sync_token.trim()
        : local.google_sync_token;
    const remoteFeedToken =
      typeof row.calendar_sync_token === 'string' &&
      /^[A-Za-z0-9_-]{16,128}$/.test(row.calendar_sync_token.trim())
        ? row.calendar_sync_token.trim()
        : local.calendar_sync_token;

    const mergedPrimaryCal =
      typeof remoteConfig.google_calendar_id === 'string' && remoteConfig.google_calendar_id.trim()
        ? remoteConfig.google_calendar_id.trim()
        : local.google_calendar_id || 'primary';

    const merged: CalendarSyncSettings = {
      ...local,
      ...remoteConfig,
      two_way_enabled:
        typeof remoteConfig.two_way_enabled === 'boolean'
          ? remoteConfig.two_way_enabled
          : Boolean(remoteRefresh || local.two_way_enabled),
      auto_sync_enabled:
        typeof remoteConfig.auto_sync_enabled === 'boolean'
          ? remoteConfig.auto_sync_enabled
          : local.auto_sync_enabled,
      include_completed:
        typeof remoteConfig.include_completed === 'boolean'
          ? remoteConfig.include_completed
          : local.include_completed,
      sync_scope:
        remoteConfig.sync_scope === 'study' || remoteConfig.sync_scope === 'work'
          ? remoteConfig.sync_scope
          : local.sync_scope,
      google_calendar_id: mergedPrimaryCal,
      google_calendar_ids: normalizeCalendarIds(
        remoteConfig.google_calendar_ids ?? local.google_calendar_ids,
        mergedPrimaryCal
      ),
      google_refresh_token: remoteRefresh,
      google_sync_token: remoteSyncToken,
      calendar_sync_token: remoteFeedToken,
      default_space_id:
        typeof remoteConfig.default_space_id === 'string'
          ? remoteConfig.default_space_id
          : local.default_space_id,
      last_synced_at:
        typeof remoteConfig.last_synced_at === 'string'
          ? remoteConfig.last_synced_at
          : local.last_synced_at,
      connected_email:
        typeof remoteConfig.connected_email === 'string'
          ? remoteConfig.connected_email
          : local.connected_email,
    };

    saveCalendarSyncSettingsLocal(merged);
    return merged;
  } catch {
    return local;
  }
}

export async function saveCalendarSyncSettingsToSupabase(
  settings: CalendarSyncSettings
): Promise<void> {
  saveCalendarSyncSettingsLocal(settings);
  if (!supabase) return;

  try {
    const configJson = {
      two_way_enabled: settings.two_way_enabled,
      auto_sync_enabled: settings.auto_sync_enabled,
      include_completed: settings.include_completed,
      sync_scope: settings.sync_scope,
      google_calendar_id: settings.google_calendar_id || 'primary',
      google_calendar_ids: normalizeCalendarIds(
        settings.google_calendar_ids,
        settings.google_calendar_id || 'primary'
      ),
      default_space_id: settings.default_space_id || '',
      last_synced_at: settings.last_synced_at,
      connected_email: settings.connected_email,
    };

    const fullFields: Record<string, unknown> = {
      calendar_sync_token: settings.calendar_sync_token,
      google_sync_token: settings.google_sync_token,
      calendar_sync_config_json: configJson,
    };
    if (settings.google_refresh_token !== undefined) {
      fullFields.google_refresh_token = settings.google_refresh_token;
    }

    const coreFields: Record<string, unknown> = {
      calendar_sync_token: settings.calendar_sync_token,
      google_sync_token: settings.google_sync_token,
    };
    if (settings.google_refresh_token !== undefined) {
      coreFields.google_refresh_token = settings.google_refresh_token;
    }

    await writeAppSettingsPatch(fullFields, coreFields);
  } catch {
    // Graceful offline fallback — localStorage still retains preferences
  }
}

export function buildCalendarFeedUrls(
  token: string,
  scope: CalendarSyncScope
): { httpsUrl: string; webcalUrl: string } {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://academic-work-os.vercel.app';
  const query = `?token=${encodeURIComponent(token)}&scope=${encodeURIComponent(scope)}`;
  const httpsUrl = `${origin}/api/calendar-feed${query}`;
  const webcalUrl = httpsUrl.replace(/^https?:\/\//i, 'webcal://');
  return { httpsUrl, webcalUrl };
}

export function hasActiveGoogleCalendarConnection(settings: CalendarSyncSettings): boolean {
  return Boolean(
    settings.two_way_enabled &&
      (ramAccessToken || settings.google_refresh_token || settings.connected_email)
  );
}

/**
 * Initiates Google OAuth via Supabase with Calendar Events read/write scope
 * and offline access so a refresh_token is issued.
 */
export async function connectGoogleCalendarOAuth(): Promise<{ error?: string }> {
  if (!supabase) {
    return {
      error: 'Chưa cấu hình Supabase Auth. Vui lòng thiết lập Supabase trước khi kết nối Google Calendar.',
    };
  }
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        scopes: GOOGLE_CALENDAR_SCOPE,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
        redirectTo: window.location.origin,
      },
    });
    if (error) return { error: error.message };
    return {};
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Không thể mở cửa sổ cấp quyền Google Calendar.',
    };
  }
}

/**
 * Captures provider_token (RAM-only) and provider_refresh_token (Supabase app_settings)
 * whenever Supabase completes a Google OAuth callback.
 */
export async function captureProviderTokensFromSession(
  session: Session | null,
  currentSettings: CalendarSyncSettings
): Promise<CalendarSyncSettings | null> {
  if (!session) return null;

  const providerToken = session.provider_token || null;
  const providerRefresh = session.provider_refresh_token || null;

  if (!providerToken && !providerRefresh) return null;

  if (providerToken) {
    ramAccessToken = providerToken;
    // Proactively refresh after 50 minutes (50 * 60 * 1000 ms)
    ramAccessTokenExpiresAt = Date.now() + 50 * 60 * 1000;
  }

  const nextSettings: CalendarSyncSettings = {
    ...currentSettings,
    two_way_enabled: true,
    auto_sync_enabled: true,
    google_refresh_token: providerRefresh || currentSettings.google_refresh_token,
    connected_email: session.user?.email || currentSettings.connected_email,
  };

  await saveCalendarSyncSettingsToSupabase(nextSettings);
  return nextSettings;
}

export async function disconnectGoogleCalendar(
  currentSettings: CalendarSyncSettings
): Promise<CalendarSyncSettings> {
  ramAccessToken = null;
  ramAccessTokenExpiresAt = 0;

  const nextSettings: CalendarSyncSettings = {
    ...currentSettings,
    two_way_enabled: false,
    google_refresh_token: null,
    google_sync_token: null,
    connected_email: null,
  };
  await saveCalendarSyncSettingsToSupabase(nextSettings);
  return nextSettings;
}

/**
 * Ensures a valid Google Calendar access_token in RAM.
 * Automatically calls /api/google-token-refresh every ~50 minutes or on 401.
 */
export async function ensureGoogleCalendarAccessToken(
  settings: CalendarSyncSettings,
  forceRefresh = false
): Promise<{ token: string | null; error?: string; needsReconnect?: boolean }> {
  const now = Date.now();
  if (!forceRefresh && ramAccessToken && now < ramAccessTokenExpiresAt) {
    return { token: ramAccessToken };
  }

  let refreshToken = settings.google_refresh_token;
  if (!refreshToken && supabase) {
    const fresh = await loadCalendarSyncSettingsFromSupabase();
    refreshToken = fresh.google_refresh_token;
  }

  // Fallback to current Supabase session's provider_token if no refresh token stored
  if (!refreshToken && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.provider_token && !forceRefresh) {
        ramAccessToken = data.session.provider_token;
        ramAccessTokenExpiresAt = Date.now() + 50 * 60 * 1000;
        return { token: ramAccessToken };
      }
      if (data?.session?.provider_refresh_token) {
        refreshToken = data.session.provider_refresh_token;
      }
    } catch {
      // ignore
    }
  }

  if (!refreshToken) {
    return {
      token: null,
      error: 'Phiên Google Calendar đã hết hạn. Vui lòng bấm Kết nối Google Calendar (2 chiều) lại.',
      needsReconnect: true,
    };
  }

  try {
    const res = await fetch('/api/google-token-refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      needsReconnect?: boolean;
    };

    if (!res.ok || !data.access_token) {
      ramAccessToken = null;
      ramAccessTokenExpiresAt = 0;
      return {
        token: null,
        error: data.error || 'Không thể gia hạn phiên Google Calendar.',
        needsReconnect: Boolean(data.needsReconnect || res.status === 401),
      };
    }

    const expiresInSec = Number(data.expires_in) || 3600;
    // Refresh proactively 10 minutes before expiry (50 min for standard 60-min tokens)
    const ttlMs = Math.max(60, expiresInSec - 600) * 1000;
    ramAccessToken = data.access_token;
    ramAccessTokenExpiresAt = Date.now() + ttlMs;
    return { token: ramAccessToken };
  } catch {
    return {
      token: null,
      error: 'Không thể kết nối API gia hạn token Google Calendar.',
    };
  }
}

async function formatGoogleApiError(
  response: Response,
  fallbackPrefix: string
): Promise<{ message: string; needsReconnect: boolean }> {
  let detail = '';
  let reason = '';
  try {
    const body = (await response.json()) as {
      error?: {
        message?: string;
        errors?: Array<{ reason?: string; message?: string }>;
      };
    };
    detail = body?.error?.message || '';
    reason = body?.error?.errors?.[0]?.reason || '';
  } catch {
    // non-JSON response
  }

  if (response.status === 401) {
    return {
      message: 'Token hết hạn (401) — vui lòng bấm Kết nối lại',
      needsReconnect: true,
    };
  }
  if (response.status === 403) {
    if (
      reason === 'accessNotConfigured' ||
      /has not been used in project|not enabled/i.test(detail)
    ) {
      return {
        message: 'Chưa bật Google Calendar API (403) trong Google Cloud Console',
        needsReconnect: false,
      };
    }
    if (
      reason === 'insufficientPermissions' ||
      /insufficient|scope|permission/i.test(detail)
    ) {
      return {
        message: 'Thiếu quyền truy cập Google Calendar (403) — vui lòng bấm Kết nối lại để cấp quyền',
        needsReconnect: true,
      };
    }
    return {
      message: `Chưa bật Google Calendar API hoặc thiếu quyền (403)${detail ? `: ${detail}` : ''}`,
      needsReconnect: true,
    };
  }
  if (response.status === 404) {
    return {
      message: 'Không tìm thấy lịch Google được chọn (404)',
      needsReconnect: false,
    };
  }
  if (response.status === 429) {
    return {
      message: 'Vượt giới hạn gọi Google Calendar API (429) — vui lòng thử lại sau ít phút',
      needsReconnect: false,
    };
  }
  return {
    message: `${fallbackPrefix} (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
    needsReconnect: false,
  };
}

async function googleCalendarFetch(
  path: string,
  init: RequestInit,
  settings: CalendarSyncSettings
): Promise<{ response: Response | null; error?: string; needsReconnect?: boolean }> {
  try {
    const tokenRes = await ensureGoogleCalendarAccessToken(settings, false);
    if (!tokenRes.token) {
      return { response: null, error: tokenRes.error, needsReconnect: tokenRes.needsReconnect };
    }

    const makeReq = (bearer: string) =>
      fetch(`${GOOGLE_CALENDAR_API_BASE}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(init.headers || {}),
          Authorization: `Bearer ${bearer}`,
        },
      });

    let res = await makeReq(tokenRes.token);
    if (res.status === 401) {
      const refreshed = await ensureGoogleCalendarAccessToken(settings, true);
      if (!refreshed.token) {
        return {
          response: null,
          error: refreshed.error || 'Token hết hạn (401) — vui lòng bấm Kết nối lại',
          needsReconnect: true,
        };
      }
      res = await makeReq(refreshed.token);
    }
    return { response: res };
  } catch {
    return {
      response: null,
      error: 'Không thể kết nối mạng tới Google Calendar.',
    };
  }
}

/**
 * Fetches all calendars (primary + secondary) from Google Calendar API so the user
 * can choose which calendars to pull into Academic & Work OS.
 */
export async function fetchGoogleCalendarList(settings: CalendarSyncSettings): Promise<{
  calendars: GoogleCalendarListItem[];
  error?: string;
  needsReconnect?: boolean;
}> {
  if (!settings.two_way_enabled) {
    return { calendars: [] };
  }

  const { response, error, needsReconnect } = await googleCalendarFetch(
    '/users/me/calendarList?minAccessRole=reader',
    { method: 'GET' },
    settings
  );

  if (!response) {
    return {
      calendars: [],
      error: error || 'Không thể tải danh sách lịch Google.',
      needsReconnect,
    };
  }

  if (!response.ok) {
    const formatted = await formatGoogleApiError(response, 'Không thể đọc danh sách lịch Google');
    return {
      calendars: [],
      error: formatted.message,
      needsReconnect: formatted.needsReconnect,
    };
  }

  try {
    const body = (await response.json()) as {
      items?: Array<{
        id?: string;
        summary?: string;
        summaryOverride?: string;
        primary?: boolean;
        accessRole?: string;
        backgroundColor?: string;
        deleted?: boolean;
      }>;
    };

    const rawItems = Array.isArray(body.items) ? body.items : [];
    const calendars: GoogleCalendarListItem[] = rawItems
      .filter((item) => Boolean(item.id) && !item.deleted)
      .map((item) => ({
        id: item.primary ? 'primary' : String(item.id),
        summary: String(item.summaryOverride || item.summary || item.id || 'Lịch không tên'),
        primary: Boolean(item.primary),
        accessRole: item.accessRole,
        backgroundColor: item.backgroundColor,
      }))
      .sort((a, b) => {
        if (a.primary && !b.primary) return -1;
        if (!a.primary && b.primary) return 1;
        return a.summary.localeCompare(b.summary, 'vi');
      });

    return { calendars };
  } catch {
    return {
      calendars: [],
      error: 'Dữ liệu danh sách lịch từ Google Calendar không hợp lệ.',
    };
  }
}

export function isDeliverableInSyncScope(
  deliverable: Deliverable,
  spaces: Space[],
  workspaces: Workspace[],
  scope: CalendarSyncScope
): boolean {
  if (scope === 'all') return true;
  const sp = spaces.find((s) => s.id === deliverable.space_id);
  if (!sp) return true;
  const ws = workspaces.find((w) => w.id === sp.workspace_id);
  if (!ws) return true;
  return ws.type === scope;
}

function buildGoogleEventPayload(
  deliverable: Deliverable,
  space: Space | undefined,
  isDone: boolean
) {
  const due = new Date(deliverable.due_at);
  const validDue = Number.isNaN(due.getTime()) ? new Date(Date.now() + 86_400_000) : due;
  let start = new Date(validDue.getTime() - 30 * 60 * 1000);
  if (deliverable.start_at) {
    const parsedStart = new Date(deliverable.start_at);
    if (!Number.isNaN(parsedStart.getTime()) && parsedStart.getTime() < validDue.getTime()) {
      start = parsedStart;
    }
  }

  const codePrefix = space?.code ? `[${space.code}] ` : '';
  const donePrefix = isDone ? '[Xong] ' : '';
  const summary = `${donePrefix}${codePrefix}${deliverable.title}`.slice(0, 240);

  const descParts = [
    space?.name ? `Không gian: ${space.name}` : '',
    deliverable.channel ? `Kênh nộp: ${deliverable.channel}` : '',
    deliverable.required_format ? `Định dạng: ${deliverable.required_format}` : '',
    deliverable.naming_pattern ? `Tên tệp: ${deliverable.naming_pattern}` : '',
    deliverable.pipeline_stage ? `Trạng thái: ${deliverable.pipeline_stage}` : '',
    deliverable.note ? `Ghi chú: ${deliverable.note}` : '',
  ].filter(Boolean);

  return {
    summary,
    description: descParts.join('\n'),
    start: {
      dateTime: start.toISOString(),
      timeZone: 'Asia/Ho_Chi_Minh',
    },
    end: {
      dateTime: validDue.toISOString(),
      timeZone: 'Asia/Ho_Chi_Minh',
    },
    extendedProperties: {
      private: {
        os_deliverable_id: deliverable.id,
      },
    },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 4320 }, // -3 ngày
        { method: 'popup', minutes: 1440 }, // -24 giờ
        { method: 'popup', minutes: 120 }, // -2 giờ
      ],
    },
  };
}

// ============================================================================
// DIRECTION 1: WEB -> GOOGLE CALENDAR (Instant 1-2s push on CRUD)
// ============================================================================

export async function pushDeliverableToGoogleCalendar(params: {
  deliverable: Deliverable;
  settings: CalendarSyncSettings;
  spaces: Space[];
  workspaces: Workspace[];
  bypassBackoff?: boolean;
}): Promise<{
  google_event_id?: string | null;
  last_synced_at?: string;
  skipped?: boolean;
  error?: string;
}> {
  const { deliverable, settings, spaces, workspaces, bypassBackoff } = params;
  if (!settings.two_way_enabled || !settings.auto_sync_enabled) {
    return { skipped: true };
  }
  if (!bypassBackoff && Date.now() < calendarSyncBackoffUntil) {
    return { skipped: true };
  }
  if (!deliverable.due_at) {
    return { skipped: true };
  }
  if (!isDeliverableInSyncScope(deliverable, spaces, workspaces, settings.sync_scope)) {
    return { skipped: true };
  }

  try {
    const calId = encodeURIComponent(settings.google_calendar_id || 'primary');
    const isDone = isDeliverableDone(deliverable.pipeline_stage);

    // If completed and user opted not to keep completed items on calendar -> DELETE
    if (isDone && !settings.include_completed) {
      if (deliverable.google_event_id) {
        const eventId = encodeURIComponent(deliverable.google_event_id);
        await googleCalendarFetch(
          `/calendars/${calId}/events/${eventId}`,
          { method: 'DELETE' },
          settings
        );
        return {
          google_event_id: null,
          last_synced_at: new Date().toISOString(),
        };
      }
      return { skipped: true };
    }

    const space = spaces.find((s) => s.id === deliverable.space_id);
    const bodyPayload = buildGoogleEventPayload(deliverable, space, isDone);

    // PATCH existing Google Calendar event if already linked
    if (deliverable.google_event_id) {
      const eventId = encodeURIComponent(deliverable.google_event_id);
      const { response, error } = await googleCalendarFetch(
        `/calendars/${calId}/events/${eventId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(bodyPayload),
        },
        settings
      );
      if (!response) {
        const errMsg = error || 'Không thể kết nối Google Calendar.';
        recordCalendarSyncError(errMsg);
        return { error: errMsg };
      }
      if (response.ok) {
        clearCalendarSyncError();
        const evt = (await response.json().catch(() => ({}))) as {
          id?: string;
          updated?: string;
        };
        return {
          google_event_id: evt.id || deliverable.google_event_id,
          last_synced_at: evt.updated || new Date().toISOString(),
        };
      }
      // If 404/410 (event deleted externally), recreate via POST below
      if (response.status !== 404 && response.status !== 410) {
        const errMsg = `Google Calendar từ chối cập nhật (HTTP ${response.status}).`;
        recordCalendarSyncError(errMsg);
        return { error: errMsg };
      }
    }

    // POST new event on Google Calendar
    const { response, error } = await googleCalendarFetch(
      `/calendars/${calId}/events`,
      {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      },
      settings
    );
    if (!response) {
      const errMsg = error || 'Không thể kết nối Google Calendar.';
      recordCalendarSyncError(errMsg);
      return { error: errMsg };
    }
    if (!response.ok) {
      const errMsg = `Google Calendar không thể tạo sự kiện (HTTP ${response.status}).`;
      recordCalendarSyncError(errMsg);
      return { error: errMsg };
    }

    clearCalendarSyncError();
    const created = (await response.json().catch(() => ({}))) as {
      id?: string;
      updated?: string;
    };
    return {
      google_event_id: created.id || null,
      last_synced_at: created.updated || new Date().toISOString(),
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Lỗi đẩy sự kiện sang Google Calendar.';
    recordCalendarSyncError(errMsg);
    return { error: errMsg };
  }
}

export async function deleteDeliverableFromGoogleCalendar(
  deliverable: Deliverable | undefined,
  settings: CalendarSyncSettings
): Promise<void> {
  if (!deliverable || !deliverable.google_event_id) return;
  if (!settings.two_way_enabled || !settings.auto_sync_enabled) return;

  const calId = encodeURIComponent(settings.google_calendar_id || 'primary');
  const eventId = encodeURIComponent(deliverable.google_event_id);
  try {
    await googleCalendarFetch(
      `/calendars/${calId}/events/${eventId}`,
      { method: 'DELETE' },
      settings
    );
  } catch {
    // ignore deletion errors if already removed on Google Calendar
  }
}

// ============================================================================
// DIRECTION 2: GOOGLE / APPLE CALENDAR -> WEB (Pull with syncToken + 410 reset)
// ============================================================================

interface GoogleCalendarEventItem {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  updated?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: {
    private?: Record<string, string>;
  };
}

function parseGoogleEventDate(
  slot: { dateTime?: string; date?: string } | undefined,
  isEndAllDay: boolean
): string | null {
  if (!slot) return null;
  if (slot.dateTime) {
    const parsed = new Date(slot.dateTime);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (slot.date) {
    // All-day event YYYY-MM-DD in Asia/Ho_Chi_Minh (Google sets exclusive end date)
    const parts = slot.date.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
    if (isEndAllDay) {
      d.setUTCDate(d.getUTCDate() - 1);
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    const y = d.getUTCFullYear();
    const m = pad(d.getUTCMonth() + 1);
    const day = pad(d.getUTCDate());
    const vnIso = `${y}-${m}-${day}T${isEndAllDay ? '23:59:00' : '09:00:00'}+07:00`;
    const parsed = new Date(vnIso);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

function resolveGoogleEventBounds(evt: GoogleCalendarEventItem): {
  startIso: string | null;
  dueIso: string | null;
} {
  const startIso = parseGoogleEventDate(evt.start, false);
  let dueIso = parseGoogleEventDate(evt.end, true);

  // If Google returns all-day event where end.date === start.date or end is missing, clamp to same day 23:59 +07:00
  if (evt.start?.date) {
    const sameDayEnd = new Date(`${evt.start.date}T23:59:00+07:00`);
    const sameDayEndIso = Number.isNaN(sameDayEnd.getTime()) ? startIso : sameDayEnd.toISOString();
    if (!dueIso || (startIso && Date.parse(dueIso) < Date.parse(startIso))) {
      dueIso = sameDayEndIso;
    }
  }

  // Fallback when event.end is missing completely: use event.start as due_at
  if (!dueIso) {
    dueIso = startIso;
  }

  return { startIso, dueIso };
}

function stripSpacePrefix(summary: string, spaceCode?: string): string {
  let clean = (summary || '').trim();
  clean = clean.replace(/^\[Xong\]\s*/i, '');
  if (spaceCode) {
    const escaped = spaceCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    clean = clean.replace(new RegExp(`^\\[${escaped}\\]\\s*`, 'i'), '');
  }
  return clean.trim() || summary.trim();
}

const DEADLINE_KEYWORDS_RAW = [
  'deadline',
  'ddl',
  'hạn',
  'nộp',
  'biên bài',
  'viết bài',
  'thiết kế',
  'design',
  'chốt',
  'gửi',
  'hoàn thiện',
  'báo cáo',
  'tiểu luận',
  'slide',
  'script',
  'booklet',
  'viral',
  'output',
  'task',
];

const EVENT_KEYWORDS_RAW = [
  'họp',
  'meeting',
  'tập huấn',
  'sinh hoạt',
  'quay phim',
  'thi',
  'cgv',
  'xem phim',
  'đi chơi',
  'gặp',
  'working hour',
  'rehearsal',
  'workshop',
  'sự kiện',
  'ăn',
  'cafe',
  'over9',
];

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeywordPhrase(sourceLower: string, sourceNormalized: string, keyword: string): boolean {
  const kwLower = keyword.toLowerCase().trim();
  const kwNorm = normalizeVietnamese(kwLower);
  if (!kwLower) return false;

  // Match on whole-token boundaries (letters/digits, including Vietnamese diacritics)
  const boundaryRe = (term: string) =>
    new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegexLiteral(term)}(?:$|[^\\p{L}\\p{N}])`, 'iu');

  if (boundaryRe(kwLower).test(sourceLower)) return true;
  // Also allow unaccented match for multi-word or ASCII keywords (skip single short words like "an"/"thi"/"han" to avoid false positives)
  if ((kwNorm.includes(' ') || kwNorm.length >= 4) && boundaryRe(kwNorm).test(sourceNormalized)) {
    return true;
  }
  return false;
}

/**
 * Automatically classifies a Google Calendar item as 'deadline' or 'event':
 * - 'deadline' when title contains explicit task/submission keywords
 * - 'event' for all other Google Calendar items (meetings, workshops, multi-day trips, cinema, etc.)
 */
export function classifyCalendarItemType(
  title: string,
  options?: { isMultiDay?: boolean }
): DeliverableItemType {
  const lower = (title || '').toLowerCase();
  const norm = normalizeVietnamese(lower);

  // 1. Explicit deadline / deliverable keywords take priority
  for (const kw of DEADLINE_KEYWORDS_RAW) {
    if (matchesKeywordPhrase(lower, norm, kw)) {
      return 'deadline';
    }
  }

  // 2. Multi-day events or explicit event keywords -> 'event'
  if (options?.isMultiDay) return 'event';
  for (const kw of EVENT_KEYWORDS_RAW) {
    if (matchesKeywordPhrase(lower, norm, kw)) {
      return 'event';
    }
  }

  // 3. Remaining items pulled from Google Calendar default to 'event'
  return 'event';
}

/**
 * Bulk reclassifies previously synced Google Calendar deliverables using the latest keyword rules.
 */
export function reclassifySyncedDeliverables(deliverables: Deliverable[]): {
  updated: Deliverable[];
  scannedCount: number;
  deadlineCount: number;
  eventCount: number;
} {
  const updated: Deliverable[] = [];
  let scannedCount = 0;
  let deadlineCount = 0;
  let eventCount = 0;

  for (const del of deliverables) {
    const isSyncedFromCalendar =
      del.external_source === 'google_calendar' ||
      Boolean(del.google_event_id) ||
      del.channel === 'Google / Apple Calendar';
    if (!isSyncedFromCalendar) continue;

    scannedCount += 1;
    const startKey = del.start_at ? toVnDateKey(del.start_at) : '';
    const dueKey = toVnDateKey(del.due_at);
    const isMultiDay = Boolean(startKey && dueKey && startKey < dueKey);
    const nextType = classifyCalendarItemType(del.title, { isMultiDay });
    const nextColor = classifyCalendarColorTag(del.title, {
      itemType: nextType,
      quadrant: del.eisenhower_quadrant,
    });

    if (nextType === 'deadline') deadlineCount += 1;
    else eventCount += 1;

    if (del.item_type !== nextType || del.color_tag !== nextColor) {
      updated.push({
        ...del,
        item_type: nextType,
        color_tag: nextColor,
      });
    }
  }

  return { updated, scannedCount, deadlineCount, eventCount };
}

/**
 * Normalize a calendar event or deliverable title for 2-layer deduplication:
 * strips optional [Xong]/[DONE]/[SPACE] prefixes, diacritics, punctuation, and extra spaces.
 */
export function normalizeCalendarMatchTitle(raw: string): string {
  const cleaned = (raw || '')
    .replace(/^\s*\[(xong|done)\]\s*/gi, '')
    .replace(/^\s*\[[A-Za-z0-9_-]{2,16}\]\s*/, '')
    .trim();
  return normalizeVietnamese(cleaned)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCalendarTitleDateKey(title: string, dueIso?: string | null): string {
  const normTitle = normalizeCalendarMatchTitle(title);
  const dueKey = dueIso ? toVnDateKey(dueIso) : '';
  if (!normTitle || !dueKey) return '';
  return `${normTitle}|${dueKey}`;
}

/**
 * Deduplicate deliverables before rendering on 2-Week Calendar or persisting local cache.
 * Priority: unique `id` -> unique `google_event_id` -> unique synced `(normalizedTitle + YYYY-MM-DD)`.
 * When duplicates exist (e.g. 1 strikethrough + 1 normal), prefers the open/active record
 * and the record carrying a linked `google_event_id`.
 */
export function deduplicateDeliverablesList(items: Deliverable[]): Deliverable[] {
  const scoreDeliverable = (d: Deliverable): number => {
    let score = 0;
    if (!isDeliverableDone(d.pipeline_stage)) score += 100;
    if (d.google_event_id) score += 40;
    if (d.external_source === 'google_calendar') score += 10;
    if (d.last_synced_at) score += 5;
    return score;
  };

  // Pass 1: Deduplicate by primary `id`
  const byId = new Map<string, Deliverable>();
  for (const item of items) {
    if (!item?.id) continue;
    const prev = byId.get(item.id);
    if (!prev || scoreDeliverable(item) > scoreDeliverable(prev)) {
      byId.set(item.id, item);
    }
  }

  // Pass 2: Deduplicate by `google_event_id`
  const byGoogleId = new Map<string, Deliverable>();
  const withoutGoogleId: Deliverable[] = [];
  for (const item of byId.values()) {
    const gId = item.google_event_id?.trim();
    if (!gId) {
      withoutGoogleId.push(item);
      continue;
    }
    const prev = byGoogleId.get(gId);
    if (!prev || scoreDeliverable(item) > scoreDeliverable(prev)) {
      byGoogleId.set(gId, item);
    }
  }

  // Pass 3: Deduplicate calendar-synced items that share exact (normalizedTitle + YYYY-MM-DD)
  // so an orphaned strikethrough copy without google_event_id never doubles next to the live copy.
  const combined = [...byGoogleId.values(), ...withoutGoogleId];
  const syncedByTitleDate = new Map<string, Deliverable>();
  const finalResult: Deliverable[] = [];

  for (const item of combined) {
    const isCalendarItem = Boolean(
      item.google_event_id ||
        item.external_source === 'google_calendar' ||
        item.channel === 'Google / Apple Calendar'
    );
    const titleDateKey = buildCalendarTitleDateKey(item.title, item.due_at);
    if (!isCalendarItem || !titleDateKey) {
      finalResult.push(item);
      continue;
    }
    const prev = syncedByTitleDate.get(titleDateKey);
    if (!prev) {
      syncedByTitleDate.set(titleDateKey, item);
    } else if (scoreDeliverable(item) > scoreDeliverable(prev)) {
      syncedByTitleDate.set(titleDateKey, item);
    }
  }

  return [...finalResult, ...syncedByTitleDate.values()];
}

export interface CalendarPullResult {
  created: Deliverable[];
  updated: Deliverable[];
  createdSpace?: Space | null;
  nextSettings: CalendarSyncSettings;
  pushedInitialCount?: number;
  calendarsScanned: number;
  fetchedCount: number;
  skippedOrErrorCount: number;
  diagnosticErrors: string[];
  error?: string;
  needsReconnect?: boolean;
}

export async function pullFromGoogleCalendar(params: {
  settings: CalendarSyncSettings;
  deliverables: Deliverable[];
  spaces: Space[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  bypassBackoff?: boolean;
  forceFullPull?: boolean;
  calendarIdsOverride?: string[];
}): Promise<CalendarPullResult> {
  const {
    settings,
    deliverables,
    spaces,
    workspaces,
    activeWorkspaceId,
    bypassBackoff,
    forceFullPull,
    calendarIdsOverride,
  } = params;

  const emptyResult = (
    override?: Partial<CalendarPullResult>
  ): CalendarPullResult => ({
    created: [],
    updated: [],
    createdSpace: null,
    nextSettings: settings,
    calendarsScanned: 0,
    fetchedCount: 0,
    skippedOrErrorCount: 0,
    diagnosticErrors: [],
    ...override,
  });

  if (!settings.two_way_enabled) {
    return emptyResult();
  }
  if (!bypassBackoff && Date.now() < calendarSyncBackoffUntil) {
    return emptyResult();
  }
  if (pullInFlight) {
    return emptyResult();
  }

  pullInFlight = true;
  try {
    const selectedCalendarIds = normalizeCalendarIds(
      calendarIdsOverride && calendarIdsOverride.length > 0
        ? calendarIdsOverride
        : settings.google_calendar_ids,
      settings.google_calendar_id || 'primary'
    );

    const hasAnySyncedEvents = deliverables.some((d) => Boolean(d.google_event_id));
    // Force full time-window pull (-14d .. +60d) when requested, when pulling multiple calendars,
    // when no syncToken exists, or when web has zero calendar-linked events yet.
    const shouldUseFullWindow =
      Boolean(forceFullPull) ||
      selectedCalendarIds.length > 1 ||
      !settings.google_sync_token ||
      !hasAnySyncedEvents;

    let workingSyncToken = shouldUseFullWindow ? null : settings.google_sync_token;
    const collectedEntries: Array<{ calendarId: string; event: GoogleCalendarEventItem }> = [];
    const diagnosticErrors: string[] = [];
    let nextSyncToken: string | null = workingSyncToken;
    let calendarsScanned = 0;
    let fatalNeedsReconnect = false;

    const fetchCalendarEvents = async (
      calendarId: string,
      syncTokenToUse: string | null
    ): Promise<{
      status: number;
      events: GoogleCalendarEventItem[];
      newSyncToken: string | null;
      error?: string;
      needsReconnect?: boolean;
    }> => {
      const calPathId = encodeURIComponent(calendarId);
      const collected: GoogleCalendarEventItem[] = [];
      let pageToken: string | undefined = undefined;
      let finalSyncToken: string | null = null;

      const timeMinIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
      const timeMaxIso = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

      for (let page = 0; page < 5; page += 1) {
        const query = new URLSearchParams({
          singleEvents: 'true',
          maxResults: '100',
        });
        if (syncTokenToUse) {
          query.set('syncToken', syncTokenToUse);
        } else {
          query.set('orderBy', 'startTime');
          query.set('timeMin', timeMinIso);
          query.set('timeMax', timeMaxIso);
        }
        if (pageToken) {
          query.set('pageToken', pageToken);
        }

        const { response, error, needsReconnect } = await googleCalendarFetch(
          `/calendars/${calPathId}/events?${query.toString()}`,
          { method: 'GET' },
          settings
        );

        if (!response) {
          return { status: 0, events: [], newSyncToken: null, error, needsReconnect };
        }
        if (response.status === 410) {
          return { status: 410, events: [], newSyncToken: null };
        }
        if (!response.ok) {
          const formatted = await formatGoogleApiError(
            response,
            `Không thể kéo lịch (${calendarId})`
          );
          return {
            status: response.status,
            events: [],
            newSyncToken: null,
            error: formatted.message,
            needsReconnect: formatted.needsReconnect,
          };
        }

        const body = (await response.json().catch(() => ({}))) as {
          items?: GoogleCalendarEventItem[];
          nextPageToken?: string;
          nextSyncToken?: string;
        };
        if (Array.isArray(body.items)) {
          collected.push(...body.items);
        }
        if (body.nextSyncToken) {
          finalSyncToken = body.nextSyncToken;
        }
        if (!body.nextPageToken) break;
        pageToken = body.nextPageToken;
      }

      return { status: 200, events: collected, newSyncToken: finalSyncToken };
    };

    for (const calId of selectedCalendarIds) {
      const tokenForThisCal = selectedCalendarIds.length === 1 ? workingSyncToken : null;
      let fetchRes = await fetchCalendarEvents(calId, tokenForThisCal);

      // Handle 410 Gone: reset syncToken and automatically re-fetch full window (-14d..+60d)
      if (fetchRes.status === 410) {
        workingSyncToken = null;
        fetchRes = await fetchCalendarEvents(calId, null);
      }

      if (fetchRes.error || fetchRes.status !== 200) {
        const errMsg = fetchRes.error || `Đồng bộ lịch "${calId}" tạm gián đoạn.`;
        diagnosticErrors.push(errMsg);
        if (fetchRes.needsReconnect) fatalNeedsReconnect = true;
        // Stop immediately on 401/auth error to avoid hammering Google API
        if (fetchRes.status === 401 || fetchRes.needsReconnect) {
          break;
        }
        continue;
      }

      calendarsScanned += 1;
      for (const ev of fetchRes.events) {
        collectedEntries.push({ calendarId: calId, event: ev });
      }
      if (selectedCalendarIds.length === 1) {
        nextSyncToken = shouldUseFullWindow
          ? null
          : fetchRes.newSyncToken || workingSyncToken;
      }
    }

    if (calendarsScanned === 0 && diagnosticErrors.length > 0) {
      const primaryErr = diagnosticErrors[0];
      recordCalendarSyncError(primaryErr);
      return emptyResult({
        calendarsScanned: 0,
        fetchedCount: 0,
        skippedOrErrorCount: diagnosticErrors.length,
        diagnosticErrors,
        error: primaryErr,
        needsReconnect: fatalNeedsReconnect,
      });
    }

    clearCalendarSyncError();
    if (selectedCalendarIds.length > 1) {
      nextSyncToken = null;
    }

    // 1. Authoritative pre-sync fetch from Supabase (open + completed) to prevent duplicates
    const workingSpaces = [...spaces];
    const spaceMap = new Map(workingSpaces.map((s) => [s.id, s]));
    const workspaceMap = new Map(workspaces.map((w) => [w.id, w]));

    const remoteDeliverablesRes = await fetchDeliverablesFromSupabase(workingSpaces, deliverables);
    const authoritativeDeliverables = remoteDeliverablesRes.ok
      ? remoteDeliverablesRes.deliverables
      : deliverables;

    const byGoogleEventId = new Map<string, Deliverable>();
    const byDeliverableId = new Map<string, Deliverable>();
    const byTitleDateKey = new Map<string, Deliverable[]>();

    const indexTitleDate = (del: Deliverable) => {
      const sp = spaceMap.get(del.space_id);
      const keys = new Set<string>();
      const k1 = buildCalendarTitleDateKey(del.title, del.due_at);
      if (k1) keys.add(k1);
      if (sp?.code) {
        const k2 = buildCalendarTitleDateKey(stripSpacePrefix(del.title, sp.code), del.due_at);
        if (k2) keys.add(k2);
      }
      for (const key of keys) {
        const bucket = byTitleDateKey.get(key) || [];
        bucket.push(del);
        byTitleDateKey.set(key, bucket);
      }
    };

    for (const del of authoritativeDeliverables) {
      byDeliverableId.set(del.id, del);
      if (del.google_event_id) {
        const existingG = byGoogleEventId.get(del.google_event_id);
        // Prefer an open record if historical duplicates share google_event_id
        if (
          !existingG ||
          (isDeliverableDone(existingG.pipeline_stage) && !isDeliverableDone(del.pipeline_stage))
        ) {
          byGoogleEventId.set(del.google_event_id, del);
        }
      }
      indexTitleDate(del);
    }

    // Ensure a valid target space exists; auto-create "Lịch đồng bộ" ("CAL") in active workspace if empty
    const autoCreatedSpaceRef: { current: Space | null } = { current: null };
    const ensureTargetSpace = async (): Promise<Space | null> => {
      if (settings.default_space_id && spaceMap.has(settings.default_space_id)) {
        return spaceMap.get(settings.default_space_id) || null;
      }
      const inActiveWs =
        workingSpaces.find(
          (s) =>
            s.workspace_id === activeWorkspaceId &&
            (s.code.toUpperCase() === 'CAL' || s.name.trim().toLowerCase() === 'lịch đồng bộ')
        ) || workingSpaces.find((s) => s.workspace_id === activeWorkspaceId);
      if (inActiveWs) return inActiveWs;

      if (autoCreatedSpaceRef.current) return autoCreatedSpaceRef.current;

      const resolvedWorkspaceId =
        workspaceMap.has(activeWorkspaceId)
          ? activeWorkspaceId
          : workspaces[0]?.id || activeWorkspaceId;
      if (!resolvedWorkspaceId) return null;

      const newSpace: Space = {
        id: generateId('sp'),
        workspace_id: resolvedWorkspaceId,
        name: 'Lịch đồng bộ',
        code: 'CAL',
        stakeholder_id: null,
        pinned_links_json: [],
        calendar_keyword: 'CAL',
        semester_or_client: 'Google / Apple Calendar',
        is_sensitive: false,
      };

      const persistRes = await syncCreateSpace(newSpace);
      if (!persistRes.ok && persistRes.error) {
        diagnosticErrors.push(persistRes.error);
      }

      autoCreatedSpaceRef.current = newSpace;
      workingSpaces.push(newSpace);
      spaceMap.set(newSpace.id, newSpace);
      return newSpace;
    };

    const created: Deliverable[] = [];
    const updated: Deliverable[] = [];
    const seenEventIds = new Set<string>();
    const processedDeliverableIds = new Set<string>();
    const createdTitleDateKeys = new Set<string>();
    const nowIso = new Date().toISOString();
    let skippedOrErrorCount = 0;

    for (const entry of collectedEntries) {
      const evt = entry.event;
      if (!evt.id) {
        skippedOrErrorCount += 1;
        continue;
      }
      if (seenEventIds.has(evt.id)) continue;
      seenEventIds.add(evt.id);

      const privateDelId = evt.extendedProperties?.private?.os_deliverable_id;
      const { startIso: parsedStart, dueIso: parsedEnd } = resolveGoogleEventBounds(evt);
      const rawSummary = (evt.summary || '').trim();

      // Layer 1 Deduplication: match by google_event_id or private deliverable id
      let existing: Deliverable | undefined =
        byGoogleEventId.get(evt.id) ||
        (privateDelId ? byDeliverableId.get(privateDelId) : undefined);

      // Layer 2 Deduplication: fallback match by (normalized title + same due_at YYYY-MM-DD)
      if (!existing && evt.status !== 'cancelled' && rawSummary && parsedEnd) {
        const lookupKey = buildCalendarTitleDateKey(rawSummary, parsedEnd);
        const candidates = lookupKey ? byTitleDateKey.get(lookupKey) || [] : [];
        if (candidates.length > 0) {
          // Prefer: unprocessed & open & unlinked -> unprocessed & open -> unprocessed any
          const sortedCandidates = [...candidates]
            .filter((c) => !processedDeliverableIds.has(c.id))
            .sort((a, b) => {
              const aOpen = isDeliverableDone(a.pipeline_stage) ? 0 : 2;
              const bOpen = isDeliverableDone(b.pipeline_stage) ? 0 : 2;
              const aUnlinked = !a.google_event_id || a.google_event_id === evt.id ? 1 : 0;
              const bUnlinked = !b.google_event_id || b.google_event_id === evt.id ? 1 : 0;
              return bOpen + bUnlinked - (aOpen + aUnlinked);
            });
          existing = sortedCandidates[0];
        }
      }

      if (existing) {
        if (processedDeliverableIds.has(existing.id)) {
          continue;
        }
        processedDeliverableIds.add(existing.id);

        const sp = spaceMap.get(existing.space_id);
        const ws = sp ? workspaceMap.get(sp.workspace_id) : undefined;
        const isWork = ws?.type === 'work';

        // ONLY mark cancelled/completed when Google API explicitly returns event.status === 'cancelled'.
        // Keep google_event_id intact so the cancelled record stays linked and never spawns duplicates.
        if (evt.status === 'cancelled') {
          if (!isDeliverableDone(existing.pipeline_stage)) {
            const doneStage = isWork ? 'Đã nghiệm thu (Approved)' : 'Đã hoàn thành nộp bài';
            const nextDel: Deliverable = {
              ...existing,
              pipeline_stage: doneStage,
              google_event_id: evt.id,
              last_synced_at: evt.updated || nowIso,
            };
            updated.push(nextDel);
            byGoogleEventId.set(evt.id, nextDel);
            byDeliverableId.set(nextDel.id, nextDel);
          }
          continue;
        }

        // Loop prevention: only skip remote update if NOT forced full pull, already linked to evt.id,
        // and remoteUpdated <= localSynced + 2s
        if (!shouldUseFullWindow && existing.google_event_id === evt.id) {
          const remoteUpdatedMs = evt.updated ? Date.parse(evt.updated) : 0;
          const localSyncedMs = existing.last_synced_at ? Date.parse(existing.last_synced_at) : 0;
          if (localSyncedMs > 0 && remoteUpdatedMs > 0 && remoteUpdatedMs <= localSyncedMs + 2000) {
            continue;
          }
        }

        const nextTitle = rawSummary ? stripSpacePrefix(rawSummary, sp?.code) : existing.title;
        const nextDue = parsedEnd || existing.due_at;
        const startKeyExisting = parsedStart ? toVnDateKey(parsedStart) : '';
        const dueKeyExisting = nextDue ? toVnDateKey(nextDue) : '';
        const isMultiDayExisting = Boolean(
          startKeyExisting && dueKeyExisting && startKeyExisting < dueKeyExisting
        );
        const hasTimedStartExisting = Boolean(evt.start?.dateTime && parsedStart);
        const nextStart =
          isMultiDayExisting || hasTimedStartExisting
            ? parsedStart
            : existing.start_at ?? null;
        const nextNote =
          typeof evt.description === 'string' && evt.description.trim()
            ? evt.description.trim()
            : existing.note;

        const changed =
          nextTitle !== existing.title ||
          nextDue !== existing.due_at ||
          nextStart !== (existing.start_at ?? null) ||
          nextNote !== existing.note ||
          existing.google_event_id !== evt.id;

        if (changed) {
          const nextDel: Deliverable = {
            ...existing,
            title: nextTitle,
            due_at: nextDue,
            start_at: nextStart,
            note: nextNote,
            google_event_id: evt.id,
            last_synced_at: evt.updated || nowIso,
          };
          updated.push(nextDel);
          byGoogleEventId.set(evt.id, nextDel);
          byDeliverableId.set(nextDel.id, nextDel);
        }
        continue;
      }

      // New event created directly on iPhone / Mac Apple Calendar / Google Calendar
      if (evt.status === 'cancelled') continue;

      if (!parsedEnd) {
        skippedOrErrorCount += 1;
        continue;
      }

      const title = rawSummary || 'Sự kiện từ Google Calendar';
      const newTitleDateKey = buildCalendarTitleDateKey(title, parsedEnd);
      if (newTitleDateKey && createdTitleDateKeys.has(newTitleDateKey)) {
        continue;
      }

      const targetSpace = await ensureTargetSpace();
      if (!targetSpace) {
        skippedOrErrorCount += 1;
        diagnosticErrors.push('Không xác định được Workspace để tạo không gian "Lịch đồng bộ".');
        continue;
      }

      const startKey = parsedStart ? toVnDateKey(parsedStart) : '';
      const dueKey = toVnDateKey(parsedEnd);
      const isMultiDay = Boolean(startKey && dueKey && startKey < dueKey);
      const hasTimedStart = Boolean(evt.start?.dateTime && parsedStart);
      const startToSave = isMultiDay || hasTimedStart ? parsedStart : null;
      const classifiedType = classifyCalendarItemType(title, { isMultiDay });
      const classifiedColor = classifyCalendarColorTag(title, {
        itemType: classifiedType,
      });

      const newDeliverable: Deliverable = {
        id: generateId('del'),
        space_id: targetSpace.id,
        workspace_id: targetSpace.workspace_id,
        title,
        item_type: classifiedType,
        start_at: startToSave,
        due_at: parsedEnd,
        channel: 'Google / Apple Calendar',
        submission_url: '',
        required_format: '',
        naming_pattern: '',
        pipeline_stage: 'not_started',
        direction: 'mine',
        eisenhower_quadrant: classifiedColor === 'crimson' ? 'urgent_important' : 'important',
        color_tag: classifiedColor,
        note: typeof evt.description === 'string' ? evt.description.trim() : '',
        proof_url: '',
        proof_note: '',
        google_event_id: evt.id,
        last_synced_at: evt.updated || nowIso,
        external_source: 'google_calendar',
        created_at: nowIso,
      };
      created.push(newDeliverable);
      byGoogleEventId.set(evt.id, newDeliverable);
      byDeliverableId.set(newDeliverable.id, newDeliverable);
      processedDeliverableIds.add(newDeliverable.id);
      if (newTitleDateKey) createdTitleDateKeys.add(newTitleDateKey);
      indexTitleDate(newDeliverable);
    }

    const nextSettings: CalendarSyncSettings = {
      ...settings,
      google_calendar_ids: selectedCalendarIds,
      google_sync_token: nextSyncToken,
      default_space_id: settings.default_space_id || autoCreatedSpaceRef.current?.id || '',
      last_synced_at: nowIso,
    };
    await saveCalendarSyncSettingsToSupabase(nextSettings);

    return {
      created,
      updated,
      createdSpace: autoCreatedSpaceRef.current,
      nextSettings,
      calendarsScanned,
      fetchedCount: collectedEntries.length,
      skippedOrErrorCount,
      diagnosticErrors,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Đồng bộ Google Calendar gặp lỗi mạng.';
    recordCalendarSyncError(errMsg);
    return emptyResult({
      skippedOrErrorCount: 1,
      diagnosticErrors: [errMsg],
      error: errMsg,
    });
  } finally {
    pullInFlight = false;
  }
}

/**
 * Full manual sync ("Đồng bộ ngay"): pushes any open unlinked deliverables in scope
 * to Google Calendar, then pulls all external changes back to Web.
 */
export async function runFullTwoWaySync(params: {
  settings: CalendarSyncSettings;
  deliverables: Deliverable[];
  spaces: Space[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  forceFullPull?: boolean;
}): Promise<CalendarPullResult & { pushedUpdates: Deliverable[] }> {
  const { settings, deliverables, spaces, workspaces, activeWorkspaceId, forceFullPull } = params;
  const pushedUpdates: Deliverable[] = [];

  if (!settings.two_way_enabled) {
    return {
      created: [],
      updated: [],
      createdSpace: null,
      pushedUpdates: [],
      nextSettings: settings,
      calendarsScanned: 0,
      fetchedCount: 0,
      skippedOrErrorCount: 0,
      diagnosticErrors: ['Chưa kết nối Google Calendar 2 chiều.'],
      error: 'Chưa kết nối Google Calendar 2 chiều.',
    };
  }

  try {
    // Push unlinked open web-origin deliverables in scope (never re-push items imported from Google Calendar)
    const unlinkedOpen = deliverables
      .filter(
        (d) =>
          !d.google_event_id &&
          d.external_source !== 'google_calendar' &&
          d.channel !== 'Google / Apple Calendar' &&
          Boolean(d.due_at) &&
          (settings.include_completed || !isDeliverableDone(d.pipeline_stage)) &&
          isDeliverableInSyncScope(d, spaces, workspaces, settings.sync_scope)
      )
      .slice(0, 25);

    const workingDeliverables = [...deliverables];
    for (const del of unlinkedOpen) {
      const pushRes = await pushDeliverableToGoogleCalendar({
        deliverable: del,
        settings: { ...settings, auto_sync_enabled: true },
        spaces,
        workspaces,
        bypassBackoff: true,
      });
      if (pushRes.error) {
        return {
          created: [],
          updated: [],
          createdSpace: null,
          pushedUpdates,
          nextSettings: settings,
          calendarsScanned: 0,
          fetchedCount: 0,
          skippedOrErrorCount: 1,
          diagnosticErrors: [pushRes.error],
          error: pushRes.error,
          needsReconnect: /401|hết hạn|quyền/i.test(pushRes.error),
        };
      }
      if (pushRes.google_event_id) {
        const updatedDel: Deliverable = {
          ...del,
          google_event_id: pushRes.google_event_id,
          last_synced_at: pushRes.last_synced_at || new Date().toISOString(),
          external_source: del.external_source || 'web',
        };
        pushedUpdates.push(updatedDel);
        const idx = workingDeliverables.findIndex((x) => x.id === del.id);
        if (idx !== -1) workingDeliverables[idx] = updatedDel;
      }
    }

    const pullRes = await pullFromGoogleCalendar({
      settings,
      deliverables: workingDeliverables,
      spaces,
      workspaces,
      activeWorkspaceId,
      bypassBackoff: true,
      forceFullPull,
    });

    return {
      ...pullRes,
      pushedUpdates,
      pushedInitialCount: pushedUpdates.length,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Đồng bộ 2 chiều tạm gián đoạn.';
    recordCalendarSyncError(errMsg);
    return {
      created: [],
      updated: [],
      createdSpace: null,
      pushedUpdates,
      nextSettings: settings,
      calendarsScanned: 0,
      fetchedCount: 0,
      skippedOrErrorCount: 1,
      diagnosticErrors: [errMsg],
      error: errMsg,
    };
  }
}
