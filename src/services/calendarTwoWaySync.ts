import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type {
  CalendarSyncScope,
  CalendarSyncSettings,
  Deliverable,
  Space,
  Workspace,
} from '../types/schema';
import { isDeliverableDone } from '../utils/format';
import { readAppSettingsRow, writeAppSettingsPatch } from './appSettings';
import { generateId } from './storage';

const CALENDAR_SYNC_STORAGE_KEY = 'os_calendar_sync_settings_v1';
const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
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

export function createDefaultCalendarSyncSettings(): CalendarSyncSettings {
  return {
    two_way_enabled: false,
    auto_sync_enabled: true,
    include_completed: false,
    sync_scope: 'all',
    google_calendar_id: 'primary',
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
    return {
      two_way_enabled: Boolean(parsed.two_way_enabled),
      auto_sync_enabled: parsed.auto_sync_enabled !== false,
      include_completed: Boolean(parsed.include_completed),
      sync_scope: scope,
      google_calendar_id:
        typeof parsed.google_calendar_id === 'string' && parsed.google_calendar_id.trim()
          ? parsed.google_calendar_id.trim()
          : 'primary',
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
          error: refreshed.error || 'Phiên Google Calendar hết hạn.',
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
    // All-day event YYYY-MM-DD (Google sets exclusive end date)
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
    return `${y}-${m}-${day}T${isEndAllDay ? '23:59' : '09:00'}:00+07:00`;
  }
  return null;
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

export interface CalendarPullResult {
  created: Deliverable[];
  updated: Deliverable[];
  nextSettings: CalendarSyncSettings;
  pushedInitialCount?: number;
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
}): Promise<CalendarPullResult> {
  const { settings, deliverables, spaces, workspaces, activeWorkspaceId, bypassBackoff } = params;

  if (!settings.two_way_enabled) {
    return { created: [], updated: [], nextSettings: settings };
  }
  if (!bypassBackoff && Date.now() < calendarSyncBackoffUntil) {
    return { created: [], updated: [], nextSettings: settings };
  }
  if (pullInFlight) {
    return { created: [], updated: [], nextSettings: settings };
  }

  pullInFlight = true;
  try {
    const calId = encodeURIComponent(settings.google_calendar_id || 'primary');
    let workingSyncToken = settings.google_sync_token;
    let items: GoogleCalendarEventItem[] = [];
    let nextSyncToken: string | null = workingSyncToken;

    const fetchAllPages = async (
      syncTokenToUse: string | null
    ): Promise<{
      status: number;
      events: GoogleCalendarEventItem[];
      newSyncToken: string | null;
      error?: string;
      needsReconnect?: boolean;
    }> => {
      const collected: GoogleCalendarEventItem[] = [];
      let pageToken: string | undefined = undefined;
      let finalSyncToken: string | null = null;

      for (let page = 0; page < 10; page += 1) {
        const query = new URLSearchParams({
          singleEvents: 'true',
          maxResults: '250',
        });
        if (syncTokenToUse) {
          query.set('syncToken', syncTokenToUse);
        } else {
          const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
          query.set('timeMin', thirtyDaysAgo);
        }
        if (pageToken) {
          query.set('pageToken', pageToken);
        }

        const { response, error, needsReconnect } = await googleCalendarFetch(
          `/calendars/${calId}/events?${query.toString()}`,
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
          return {
            status: response.status,
            events: [],
            newSyncToken: null,
            error: `Không thể kéo lịch từ Google Calendar (HTTP ${response.status}).`,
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

    let fetchRes = await fetchAllPages(workingSyncToken);

    // Handle 410 Gone: reset syncToken and re-fetch last 30 days automatically
    if (fetchRes.status === 410) {
      workingSyncToken = null;
      fetchRes = await fetchAllPages(null);
    }

    if (fetchRes.error || fetchRes.status !== 200) {
      const errMsg = fetchRes.error || 'Đồng bộ Google Calendar tạm gián đoạn.';
      recordCalendarSyncError(errMsg);
      return {
        created: [],
        updated: [],
        nextSettings: settings,
        error: errMsg,
        needsReconnect: fetchRes.needsReconnect,
      };
    }

    clearCalendarSyncError();
    items = fetchRes.events;
    nextSyncToken = fetchRes.newSyncToken || workingSyncToken;

    const byGoogleEventId = new Map<string, Deliverable>();
    const byDeliverableId = new Map<string, Deliverable>();
    for (const del of deliverables) {
      if (del.google_event_id) byGoogleEventId.set(del.google_event_id, del);
      byDeliverableId.set(del.id, del);
    }

    const spaceMap = new Map(spaces.map((s) => [s.id, s]));
    const workspaceMap = new Map(workspaces.map((w) => [w.id, w]));

    const resolveTargetSpace = (): Space | undefined => {
      if (settings.default_space_id && spaceMap.has(settings.default_space_id)) {
        return spaceMap.get(settings.default_space_id);
      }
      const inActiveWs = spaces.find((s) => s.workspace_id === activeWorkspaceId);
      if (inActiveWs) return inActiveWs;
      return spaces[0];
    };

    const created: Deliverable[] = [];
    const updated: Deliverable[] = [];
    const nowIso = new Date().toISOString();

    for (const evt of items) {
      if (!evt.id) continue;
      const privateDelId = evt.extendedProperties?.private?.os_deliverable_id;
      const existing =
        byGoogleEventId.get(evt.id) || (privateDelId ? byDeliverableId.get(privateDelId) : undefined);

      if (existing) {
        const sp = spaceMap.get(existing.space_id);
        const ws = sp ? workspaceMap.get(sp.workspace_id) : undefined;
        const isWork = ws?.type === 'work';

        // Cancelled / deleted on Google or Apple Calendar
        if (evt.status === 'cancelled') {
          if (!isDeliverableDone(existing.pipeline_stage)) {
            const doneStage = isWork ? 'Đã nghiệm thu (Approved)' : 'Đã hoàn thành nộp bài';
            const nextDel: Deliverable = {
              ...existing,
              pipeline_stage: doneStage,
              google_event_id: null,
              last_synced_at: evt.updated || nowIso,
            };
            updated.push(nextDel);
          }
          continue;
        }

        // Loop prevention: only apply remote update if event.updated > last_synced_at + 2s
        const remoteUpdatedMs = evt.updated ? Date.parse(evt.updated) : 0;
        const localSyncedMs = existing.last_synced_at ? Date.parse(existing.last_synced_at) : 0;
        if (localSyncedMs > 0 && remoteUpdatedMs > 0 && remoteUpdatedMs <= localSyncedMs + 2000) {
          continue;
        }

        const parsedEnd = parseGoogleEventDate(evt.end, true) || parseGoogleEventDate(evt.start, false);
        const parsedStart = parseGoogleEventDate(evt.start, false);
        const nextTitle = evt.summary ? stripSpacePrefix(evt.summary, sp?.code) : existing.title;
        const nextDue = parsedEnd || existing.due_at;
        const nextStart =
          parsedStart && nextDue && Date.parse(parsedStart) < Date.parse(nextDue) - 45 * 60 * 1000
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
          updated.push({
            ...existing,
            title: nextTitle,
            due_at: nextDue,
            start_at: nextStart,
            note: nextNote,
            google_event_id: evt.id,
            last_synced_at: evt.updated || nowIso,
          });
        }
        continue;
      }

      // New event created directly on iPhone / Mac Apple Calendar / Google Calendar
      if (evt.status === 'cancelled') continue;
      const targetSpace = resolveTargetSpace();
      if (!targetSpace) continue;

      const parsedEnd = parseGoogleEventDate(evt.end, true) || parseGoogleEventDate(evt.start, false);
      if (!parsedEnd) continue;

      const parsedStart = parseGoogleEventDate(evt.start, false);
      const startIfSpan =
        parsedStart && Date.parse(parsedStart) < Date.parse(parsedEnd) - 45 * 60 * 1000
          ? parsedStart
          : null;

      const targetWs = workspaceMap.get(targetSpace.workspace_id);
      const isWork = targetWs?.type === 'work';
      const title = (evt.summary || '').trim() || 'Sự kiện từ Lịch điện thoại';

      const newDeliverable: Deliverable = {
        id: generateId('del'),
        space_id: targetSpace.id,
        title,
        start_at: startIfSpan,
        due_at: parsedEnd,
        channel: 'Google / Apple Calendar',
        submission_url: '',
        required_format: '',
        naming_pattern: '',
        pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
        direction: 'mine',
        eisenhower_quadrant: 'important',
        color_tag: 'ink',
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
    }

    const nextSettings: CalendarSyncSettings = {
      ...settings,
      google_sync_token: nextSyncToken,
      last_synced_at: nowIso,
    };
    await saveCalendarSyncSettingsToSupabase(nextSettings);

    return { created, updated, nextSettings };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Đồng bộ Google Calendar gặp lỗi mạng.';
    recordCalendarSyncError(errMsg);
    return { created: [], updated: [], nextSettings: settings, error: errMsg };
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
}): Promise<CalendarPullResult & { pushedUpdates: Deliverable[] }> {
  const { settings, deliverables, spaces, workspaces, activeWorkspaceId } = params;
  const pushedUpdates: Deliverable[] = [];

  if (!settings.two_way_enabled) {
    return {
      created: [],
      updated: [],
      pushedUpdates: [],
      nextSettings: settings,
      error: 'Chưa kết nối Google Calendar 2 chiều.',
    };
  }

  try {
    // Push unlinked open deliverables in scope (capped to 25 per manual pass for responsiveness)
    const unlinkedOpen = deliverables
      .filter(
        (d) =>
          !d.google_event_id &&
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
          pushedUpdates,
          nextSettings: settings,
          error: pushRes.error,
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
      pushedUpdates,
      nextSettings: settings,
      error: errMsg,
    };
  }
}
