import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Eye,
  EyeOff,
  FileBarChart2,
  FolderKanban,
  GraduationCap,
  Home,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditItem,
  AuditSession,
  CalendarSyncDiagnosticLog,
  CalendarSyncScope,
  CalendarSyncSettings,
  DatabaseState,
  Deliverable,
  DocumentChunk,
  DocumentItem,
  ManualChecklistEntry,
  NoteItem,
  SopTemplate,
  Space,
  Stakeholder,
  StudyPack,
  WeeklyReviewReport,
  WorkspaceType,
} from './types/schema';
import {
  bootstrapDatabaseFromSupabase,
  clearSampleDataAll,
  factoryResetWorkingData,
  generateId,
  loadDatabase,
  resetDatabaseToSeed,
  saveDatabase,
  syncCreateAuditSession,
  syncCreateDeliverable,
  fetchDeliverablesFromSupabase,
  syncCreateDeliverablesBatch,
  syncCreateDocument,
  syncCreateNote,
  syncCreateRawCapture,
  syncCreateRule,
  syncCreateRulesBatch,
  syncCreateSopTemplate,
  syncCreateSpace,
  syncCreateStakeholder,
  syncCreateStudyPack,
  syncDeleteDeliverable,
  syncDeleteDocument,
  syncDeleteNote,
  syncDeleteRule,
  syncDeleteSopTemplate,
  syncDeleteStakeholder,
  syncDeleteStudyPack,
  syncUpdateAuditSessionChecklist,
  syncUpdateDeliverable,
  syncUpdateNoteDebounced,
  syncUpdateRule,
  syncUpdateSopTemplate,
  syncUpdateSpace,
  syncUpdateStakeholder,
  syncUpdateStudyPack,
} from './services/storage';
import { runWeeklyReview } from './services/ai';
import {
  captureProviderTokensFromSession,
  connectGoogleCalendarOAuth,
  deduplicateDeliverablesList,
  deleteDeliverableFromGoogleCalendar,
  disconnectGoogleCalendar,
  fetchGoogleCalendarList,
  generateSecureSyncToken,
  hasActiveGoogleCalendarConnection,
  isDeliverableInSyncScope,
  loadCalendarSyncSettingsFromSupabase,
  loadCalendarSyncSettingsLocal,
  pullFromGoogleCalendar,
  pushDeliverableToGoogleCalendar,
  reclassifySyncedDeliverables,
  runFullTwoWaySync,
  saveCalendarSyncSettingsToSupabase,
} from './services/calendarTwoWaySync';
import { isSupabaseEnabled, supabase } from './lib/supabase';
import {
  buildDeliverableIcs,
  downloadIcsFile,
  isDeliverableDone,
  resolveDeliverableQuadrant,
} from './utils/format';
import { TodayView } from './components/TodayView';
import { DocumentRepository } from './components/DocumentRepository';
import { SpaceWorkspace, type SpaceTabKey } from './components/SpaceWorkspace';
import { CaptureModal, type CaptureModalLaunchRequest } from './components/CaptureModal';
import { AuditorView } from './components/AuditorView';
import { SopTemplatesView } from './components/SopTemplatesView';
import { DrlTrackerView } from './components/DrlTrackerView';
import { PersonalVaultView } from './components/PersonalVaultView';
import { SmartSidecar, type SidecarMainView } from './components/SmartSidecar';
import { AiLaunchpadBar } from './components/AiLaunchpadBar';
import { SettingsDrawer } from './components/SettingsDrawer';
import { CalendarSyncModal } from './components/CalendarSyncModal';
import { useFeatureFlags } from './contexts/FeatureFlagsContext';
import { useVault } from './contexts/VaultContext';

type MainView = SidecarMainView;

export default function App() {
  // === 100% React Hooks unconditionally declared at top ===
  const [db, setDb] = useState<DatabaseState>(() => loadDatabase());
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(
    () =>
      loadDatabase().workspaces.find((w) => w.type === 'study')?.id ||
      loadDatabase().workspaces[0]?.id ||
      ''
  );
  const [activeView, setActiveView] = useState<MainView>('today');
  const [activeSpaceId, setActiveSpaceId] = useState<string>(
    () => loadDatabase().spaces[0]?.id || ''
  );
  const [activeSpaceTab, setActiveSpaceTab] = useState<SpaceTabKey>('notes');

  // Slide-over Right Drawer (only visible when explicitly triggered)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(false);

  // Feature Flags & Settings Drawer
  const { flags, aiLaunchpadAlwaysVisible, setAiLaunchpadAlwaysVisible } = useFeatureFlags();
  const { isUnlocked: vaultIsUnlocked, lockVault } = useVault();
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [dataResetVersion, setDataResetVersion] = useState(0);

  // Two-Way Google / Apple Calendar Sync state
  const [calendarSyncModalOpen, setCalendarSyncModalOpen] = useState(false);
  const [calendarSyncSettings, setCalendarSyncSettings] = useState<CalendarSyncSettings>(() =>
    loadCalendarSyncSettingsLocal()
  );
  const [calendarSyncBusy, setCalendarSyncBusy] = useState(false);
  const [calendarSyncError, setCalendarSyncError] = useState<string | null>(null);
  const [calendarSyncLog, setCalendarSyncLog] = useState<CalendarSyncDiagnosticLog | null>(null);
  const dbRef = useRef(db);
  const calendarSyncSettingsRef = useRef(calendarSyncSettings);
  const activeWorkspaceIdRef = useRef(activeWorkspaceId);
  const lastFocusPullAtRef = useRef<number>(0);
  const isSyncingRef = useRef<boolean>(false);
  const syncBackoffUntilRef = useRef<number>(0);
  const lastSyncWarnRef = useRef<string | null>(null);

  // Account Popover & Auth session (optional Supabase Google Auth)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [authUserName, setAuthUserName] = useState<string | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  // Home Interactive Sidecar States (Calendar Day, Deliverable Inspector, AI Weekly Review)
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string | null>(null);
  const [selectedDeliverableId, setSelectedDeliverableId] = useState<string | null>(null);
  const [weeklyReviewOpen, setWeeklyReviewOpen] = useState(false);
  const [weeklyReviewReport, setWeeklyReviewReport] = useState<WeeklyReviewReport | null>(null);
  const [weeklyReviewLoading, setWeeklyReviewLoading] = useState(false);

  // Modals & Auditor launch states
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureLaunchRequest, setCaptureLaunchRequest] =
    useState<CaptureModalLaunchRequest | null>(null);
  const [auditorDeliverableId, setAuditorDeliverableId] = useState<string | undefined>(
    undefined
  );
  const [auditorRecheckSessionId, setAuditorRecheckSessionId] = useState<string | null>(null);
  const [auditorPrefillDoc, setAuditorPrefillDoc] = useState<DocumentItem | null>(null);

  // SmartSidecar shared preview & inspector states
  const [sidecarDocId, setSidecarDocId] = useState<string | null>(null);
  const [sidecarDocPage, setSidecarDocPage] = useState<number | null>(null);
  const [sidecarDocQuery, setSidecarDocQuery] = useState<string>('');
  const [sidecarAuditDeliverableId, setSidecarAuditDeliverableId] = useState<string | null>(
    null
  );

  // Cross-pane triggers from Slide-over Drawer -> NotesTab
  const [pendingRuleInsert, setPendingRuleInsert] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [timerTriggerCount, setTimerTriggerCount] = useState(0);

  // Document jump state from Ctrl+K
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [previewHighlightPage, setPreviewHighlightPage] = useState<number | null>(null);

  // Create new Space modal
  const [showNewSpaceModal, setShowNewSpaceModal] = useState(false);
  const [newSpaceCode, setNewSpaceCode] = useState('');
  const [newSpaceName, setNewSpaceName] = useState('');
  const [newSpaceSubtitle, setNewSpaceSubtitle] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Tick every 60s for 48h deadline dots
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    dbRef.current = db;
    saveDatabase(db);
  }, [db]);

  useEffect(() => {
    calendarSyncSettingsRef.current = calendarSyncSettings;
  }, [calendarSyncSettings]);

  useEffect(() => {
    activeWorkspaceIdRef.current = activeWorkspaceId;
  }, [activeWorkspaceId]);

  useEffect(() => {
    let active = true;
    void loadCalendarSyncSettingsFromSupabase().then((loaded) => {
      if (active) setCalendarSyncSettings(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockTick(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Optional Supabase Google Auth listener (graceful when Supabase not configured)
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active || !data?.session) return;
      const u = data.session.user;
      setAuthUserEmail(u?.email || null);
      setAuthUserName(
        (u?.user_metadata?.full_name as string | undefined) || u?.email?.split('@')[0] || null
      );
      if (data.session.provider_token || data.session.provider_refresh_token) {
        void captureProviderTokensFromSession(
          data.session,
          calendarSyncSettingsRef.current
        ).then((next) => {
          if (active && next) setCalendarSyncSettings(next);
        });
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const u = session?.user;
      setAuthUserEmail(u?.email || null);
      setAuthUserName(
        (u?.user_metadata?.full_name as string | undefined) || u?.email?.split('@')[0] || null
      );
      if (session && (session.provider_token || session.provider_refresh_token)) {
        void captureProviderTokensFromSession(session, calendarSyncSettingsRef.current).then(
          (next) => {
            if (active && next) setCalendarSyncSettings(next);
          }
        );
      }
      if (u && supabase) {
        void (async () => {
          try {
            await supabase.rpc('claim_unowned_workspaces');
          } catch {
            // RPC optional depending on user schema
          }
        })();
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Close Account popover on outside click
  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [accountMenuOpen]);

  // Hydrate from Supabase if configured (falls back to localStorage safely)
  useEffect(() => {
    let cancelled = false;
    void bootstrapDatabaseFromSupabase().then((remoteDb) => {
      if (cancelled || !remoteDb || remoteDb.workspaces.length === 0) return;
      setDb(remoteDb);
      setActiveWorkspaceId((prevWsId) => {
        if (remoteDb.workspaces.some((w) => w.id === prevWsId)) return prevWsId;
        return (
          remoteDb.workspaces.find((w) => w.type === 'study')?.id ||
          remoteDb.workspaces[0].id
        );
      });
      setActiveSpaceId((prevSpId) => {
        if (remoteDb.spaces.some((s) => s.id === prevSpId)) return prevSpId;
        return remoteDb.spaces[0]?.id || '';
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const handleClearSampleData = useCallback(async () => {
    const { nextState, removedCount } = await clearSampleDataAll(db);
    setDb(nextState);
    setSelectedCalendarDate(null);
    setSelectedDeliverableId(null);
    setWeeklyReviewReport(null);
    setSidecarDocId(null);
    setPreviewDocId(null);
    setActiveSpaceId((prevId) => {
      if (nextState.spaces.some((s) => s.id === prevId)) return prevId;
      return nextState.spaces[0]?.id || '';
    });
    setActiveView((prevView) => {
      if (prevView === 'space' && !nextState.spaces.some((s) => s.id === activeSpaceId)) {
        return 'today';
      }
      return prevView;
    });
    showToast(
      removedCount > 0
        ? `Đã xóa sạch ${removedCount} bản ghi dữ liệu mẫu. Không gian cá nhân đã sẵn sàng.`
        : 'Không còn dữ liệu mẫu. Hệ thống đã khóa tự tạo lại dữ liệu mẫu.'
    );
  }, [activeSpaceId, db, showToast]);

  const handleFactoryReset = useCallback(async () => {
    const cleanState = await factoryResetWorkingData(db);
    setDb(cleanState);
    setActiveSpaceId('');
    setActiveView('today');
    setSelectedCalendarDate(null);
    setSelectedDeliverableId(null);
    setWeeklyReviewReport(null);
    setWeeklyReviewOpen(false);
    setSidecarDocId(null);
    setSidecarAuditDeliverableId(null);
    setPreviewDocId(null);
    setDataResetVersion((v) => v + 1);
    showToast('Đã xóa trắng toàn bộ dữ liệu làm việc & ĐRL (Kho cá nhân Vault được giữ nguyên).');
  }, [db, showToast]);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K, Ctrl+\, Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!flags.aiCaptureModal) return;
        e.preventDefault();
        setCaptureOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCaptureOpen(false);
        setShowNewSpaceModal(false);
        setDrawerOpen(false);
        setAccountMenuOpen(false);
        setSettingsDrawerOpen(false);
        setCalendarSyncModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [flags.aiCaptureModal]);

  const calendarSyncConnected = useMemo(
    () => hasActiveGoogleCalendarConnection(calendarSyncSettings),
    [calendarSyncSettings]
  );

  // Direction 1 (Web -> Google Calendar): instant background push on deliverable create/update/complete
  const scheduleDeliverableCalendarPush = useCallback((deliverable: Deliverable) => {
    const settings = calendarSyncSettingsRef.current;
    if (!settings.two_way_enabled || !settings.auto_sync_enabled) return;
    const snapshot = dbRef.current;
    void pushDeliverableToGoogleCalendar({
      deliverable,
      settings,
      spaces: snapshot.spaces,
      workspaces: snapshot.workspaces,
    }).then((res) => {
      if (res.skipped || res.error) return;
      if (res.google_event_id === undefined && !res.last_synced_at) return;
      const nowIso = res.last_synced_at || new Date().toISOString();
      const nextEventId = res.google_event_id ?? null;
      setDb((prev) => {
        const idx = prev.deliverables.findIndex((item) => item.id === deliverable.id);
        if (idx === -1) return prev;
        const current = prev.deliverables[idx];
        const updatedDel: Deliverable = {
          ...current,
          google_event_id: nextEventId,
          last_synced_at: nowIso,
          external_source: current.external_source || 'web',
        };
        syncUpdateDeliverable(updatedDel);
        const nextList = [...prev.deliverables];
        nextList[idx] = updatedDel;
        return { ...prev, deliverables: nextList };
      });
    });
  }, []);

  // Direction 1 (Web -> Google Calendar): instant delete when a deliverable is removed
  const scheduleDeliverableCalendarDelete = useCallback((deliverable: Deliverable | undefined) => {
    if (!deliverable || !deliverable.google_event_id) return;
    const settings = calendarSyncSettingsRef.current;
    if (!settings.two_way_enabled || !settings.auto_sync_enabled) return;
    void deleteDeliverableFromGoogleCalendar(deliverable, settings);
  }, []);

  // Direction 2 (Google / Apple Calendar -> Web) + full two-way sync pass
  const runCalendarSyncPass = useCallback(
    async (options?: { manual?: boolean; forceFullPull?: boolean }) => {
      const manual = Boolean(options?.manual);
      const forceFullPull = Boolean(options?.forceFullPull);
      const mode: CalendarSyncDiagnosticLog['mode'] = forceFullPull
        ? 'full_pull'
        : manual
          ? 'manual'
          : 'auto';
      const settings = calendarSyncSettingsRef.current;
      if (!settings.two_way_enabled) {
        if (manual || forceFullPull) {
          const msg = 'Chưa kết nối Google Calendar 2 chiều.';
          setCalendarSyncError(msg);
          setCalendarSyncLog({
            timestamp: new Date().toISOString(),
            mode,
            calendarsScanned: 0,
            fetchedCount: 0,
            createdCount: 0,
            updatedCount: 0,
            pushedCount: 0,
            errorCount: 1,
            errors: [msg],
            needsReconnect: true,
          });
        }
        return;
      }
      if (!manual && !forceFullPull && !settings.auto_sync_enabled) return;

      // Prevent overlapping requests and enforce >= 60s backoff after errors on auto-sync
      if (isSyncingRef.current) return;
      if (!manual && !forceFullPull && Date.now() < syncBackoffUntilRef.current) return;

      isSyncingRef.current = true;
      setCalendarSyncBusy(true);
      if (manual || forceFullPull) setCalendarSyncError(null);
      try {
        const snapshot = dbRef.current;
        const params = {
          settings,
          deliverables: snapshot.deliverables,
          spaces: snapshot.spaces,
          workspaces: snapshot.workspaces,
          activeWorkspaceId: activeWorkspaceIdRef.current,
        };

        let pushedUpdates: Deliverable[] = [];
        let created: Deliverable[] = [];
        let updated: Deliverable[] = [];
        let createdSpace: Space | null = null;
        let nextSettings = settings;
        let error: string | undefined;
        let needsReconnect = false;
        let calendarsScanned = 0;
        let fetchedCount = 0;
        let skippedOrErrorCount = 0;
        const diagnosticErrors: string[] = [];

        if (forceFullPull) {
          const pullRes = await pullFromGoogleCalendar({
            ...params,
            bypassBackoff: true,
            forceFullPull: true,
          });
          created = pullRes.created;
          updated = pullRes.updated;
          createdSpace = pullRes.createdSpace || null;
          nextSettings = pullRes.nextSettings;
          error = pullRes.error;
          needsReconnect = Boolean(pullRes.needsReconnect);
          calendarsScanned = pullRes.calendarsScanned;
          fetchedCount = pullRes.fetchedCount;
          skippedOrErrorCount = pullRes.skippedOrErrorCount;
          diagnosticErrors.push(...pullRes.diagnosticErrors);
        } else if (manual) {
          const hasCalendarItems = snapshot.deliverables.some((d) => Boolean(d.google_event_id));
          const fullRes = await runFullTwoWaySync({
            ...params,
            forceFullPull: !hasCalendarItems,
          });
          pushedUpdates = fullRes.pushedUpdates;
          created = fullRes.created;
          updated = fullRes.updated;
          createdSpace = fullRes.createdSpace || null;
          nextSettings = fullRes.nextSettings;
          error = fullRes.error;
          needsReconnect = Boolean(fullRes.needsReconnect);
          calendarsScanned = fullRes.calendarsScanned;
          fetchedCount = fullRes.fetchedCount;
          skippedOrErrorCount = fullRes.skippedOrErrorCount;
          diagnosticErrors.push(...fullRes.diagnosticErrors);
        } else {
          const pullRes = await pullFromGoogleCalendar(params);
          created = pullRes.created;
          updated = pullRes.updated;
          createdSpace = pullRes.createdSpace || null;
          nextSettings = pullRes.nextSettings;
          error = pullRes.error;
          needsReconnect = Boolean(pullRes.needsReconnect);
          calendarsScanned = pullRes.calendarsScanned;
          fetchedCount = pullRes.fetchedCount;
          skippedOrErrorCount = pullRes.skippedOrErrorCount;
          diagnosticErrors.push(...pullRes.diagnosticErrors);
        }

        setCalendarSyncSettings(nextSettings);

        if (error) {
          syncBackoffUntilRef.current = Date.now() + 60_000;
          setCalendarSyncError(error);
          setCalendarSyncLog({
            timestamp: new Date().toISOString(),
            mode,
            calendarsScanned,
            fetchedCount,
            createdCount: created.length,
            updatedCount: updated.length,
            pushedCount: pushedUpdates.length,
            errorCount: Math.max(1, diagnosticErrors.length, skippedOrErrorCount),
            autoCreatedSpaceName: createdSpace
              ? `${createdSpace.name} (${createdSpace.code})`
              : null,
            errors: diagnosticErrors.length > 0 ? diagnosticErrors : [error],
            needsReconnect,
          });
          if (lastSyncWarnRef.current !== error) {
            lastSyncWarnRef.current = error;
            console.warn(`[CalendarSync] Tạm dừng tự động đồng bộ 60s: ${error}`);
          }
          if (manual || forceFullPull) showToast(error);
          return;
        }

        syncBackoffUntilRef.current = 0;
        lastSyncWarnRef.current = null;

        // 1. Persist updates (.update) and genuinely new items (.insert) to Supabase first
        const hasStateChanges =
          Boolean(createdSpace) ||
          pushedUpdates.length > 0 ||
          updated.length > 0 ||
          created.length > 0;

        let supabaseWriteErrors = 0;

        const updatesById = new Map<string, Deliverable>();
        for (const item of pushedUpdates) updatesById.set(item.id, item);
        for (const item of updated) updatesById.set(item.id, item);

        if (hasStateChanges) {
          const updateResults = await Promise.all(
            Array.from(updatesById.values()).map((item) => syncUpdateDeliverable(item))
          );
          for (const res of updateResults) {
            if (!res.ok && res.error) {
              supabaseWriteErrors += 1;
              diagnosticErrors.push(res.error);
            }
          }

          if (created.length > 0) {
            const batchRes = await syncCreateDeliverablesBatch(created);
            if (!batchRes.ok && batchRes.error) {
              supabaseWriteErrors += batchRes.failedCount || 1;
              diagnosticErrors.push(batchRes.error);
            }
          }
        }

        // 2. Clean replacement of deliverables state & localStorage directly from Supabase (no array concatenation)
        const latestSpaces =
          createdSpace && !dbRef.current.spaces.some((s) => s.id === createdSpace.id)
            ? [createdSpace, ...dbRef.current.spaces]
            : dbRef.current.spaces;

        const freshRemoteRes = await fetchDeliverablesFromSupabase(
          latestSpaces,
          dbRef.current.deliverables
        );

        if (freshRemoteRes.ok) {
          const cleanDeliverables = deduplicateDeliverablesList(freshRemoteRes.deliverables);
          setDb((prev) => {
            const nextSpaces =
              createdSpace && !prev.spaces.some((s) => s.id === createdSpace.id)
                ? [createdSpace, ...prev.spaces]
                : prev.spaces;
            const nextState: DatabaseState = {
              ...prev,
              spaces: nextSpaces,
              deliverables: cleanDeliverables,
            };
            saveDatabase(nextState);
            return nextState;
          });
        } else if (hasStateChanges) {
          // Offline fallback when Supabase is unreachable: cleanly deduplicate before replacing
          setDb((prev) => {
            const nextSpaces =
              createdSpace && !prev.spaces.some((s) => s.id === createdSpace.id)
                ? [createdSpace, ...prev.spaces]
                : prev.spaces;
            const replaced = prev.deliverables.map((d) => updatesById.get(d.id) || d);
            const cleanDeliverables = deduplicateDeliverablesList([...replaced, ...created]);
            const nextState: DatabaseState = {
              ...prev,
              spaces: nextSpaces,
              deliverables: cleanDeliverables,
            };
            saveDatabase(nextState);
            return nextState;
          });
        }

        if (createdSpace) {
          setActiveSpaceId((prev) => prev || createdSpace.id);
        }

        const totalErrors = Math.max(
          skippedOrErrorCount + supabaseWriteErrors,
          diagnosticErrors.length
        );
        const firstWriteErr = diagnosticErrors[0] || null;
        setCalendarSyncError(firstWriteErr);
        setCalendarSyncLog({
          timestamp: new Date().toISOString(),
          mode,
          calendarsScanned,
          fetchedCount,
          createdCount: created.length,
          updatedCount: updated.length,
          pushedCount: pushedUpdates.length,
          errorCount: totalErrors,
          autoCreatedSpaceName: createdSpace
            ? `${createdSpace.name} (${createdSpace.code})`
            : null,
          errors: diagnosticErrors,
          needsReconnect,
        });

        if (manual || forceFullPull) {
          const parts: string[] = [];
          if (pushedUpdates.length > 0) parts.push(`đẩy ${pushedUpdates.length} lịch`);
          if (created.length > 0) parts.push(`nhận ${created.length} lịch mới`);
          if (updated.length > 0) parts.push(`cập nhật ${updated.length} lịch`);
          if (firstWriteErr) {
            showToast(
              parts.length > 0
                ? `Đã nạp ${parts.join(', ')} lên lịch web (có cảnh báo lưu Supabase — xem nhật ký).`
                : firstWriteErr
            );
          } else {
            showToast(
              parts.length > 0
                ? `Đồng bộ hoàn tất: ${parts.join(', ')}.`
                : fetchedCount > 0
                  ? `Đã quét ${fetchedCount} sự kiện từ Google Calendar — mọi lịch đã khớp.`
                  : 'Không tìm thấy sự kiện mới nào trong khung -14 ngày → +60 ngày.'
            );
          }
        }
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Đồng bộ Lịch gặp lỗi mạng — tạm dừng 60s.';
        syncBackoffUntilRef.current = Date.now() + 60_000;
        setCalendarSyncError(errMsg);
        setCalendarSyncLog({
          timestamp: new Date().toISOString(),
          mode,
          calendarsScanned: 0,
          fetchedCount: 0,
          createdCount: 0,
          updatedCount: 0,
          pushedCount: 0,
          errorCount: 1,
          errors: [errMsg],
        });
        if (lastSyncWarnRef.current !== errMsg) {
          lastSyncWarnRef.current = errMsg;
          console.warn(`[CalendarSync] Tạm dừng tự động đồng bộ 60s: ${errMsg}`);
        }
        if (manual || forceFullPull) showToast(errMsg);
      } finally {
        isSyncingRef.current = false;
        setCalendarSyncBusy(false);
      }
    },
    [showToast]
  );

  const handleFetchGoogleCalendars = useCallback(async () => {
    return fetchGoogleCalendarList(calendarSyncSettingsRef.current);
  }, []);

  const handleReclassifySyncedCalendarItems = useCallback(async () => {
    const currentDeliverables = dbRef.current.deliverables;
    const { updated, scannedCount, deadlineCount, eventCount } =
      reclassifySyncedDeliverables(currentDeliverables);

    if (scannedCount === 0) {
      showToast('Chưa có sự kiện nào được đồng bộ từ Google Calendar để phân loại.');
      return;
    }

    if (updated.length > 0) {
      const updatedMap = new Map(updated.map((item) => [item.id, item]));
      setDb((prev) => {
        const nextDeliverables = prev.deliverables.map((d) => updatedMap.get(d.id) || d);
        const nextState: DatabaseState = { ...prev, deliverables: nextDeliverables };
        saveDatabase(nextState);
        return nextState;
      });
      await Promise.all(updated.map((item) => syncUpdateDeliverable(item)));
    }

    showToast(
      `Đã phân loại lại ${scannedCount} mục đồng bộ: ${deadlineCount} deadline · ${eventCount} sự kiện (cập nhật ${updated.length} mục).`
    );
  }, [showToast]);

  // Automatic background pull: on app load, every 60s when visible, and on tab focus/visibilitychange
  useEffect(() => {
    if (!flags.enable_calendar_sync) return;
    if (!calendarSyncSettings.two_way_enabled || !calendarSyncSettings.auto_sync_enabled) return;

    const initialTimer = window.setTimeout(() => {
      if (!isSyncingRef.current && Date.now() >= syncBackoffUntilRef.current) {
        void runCalendarSyncPass({ manual: false });
      }
    }, 1400);

    const intervalId = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !isSyncingRef.current &&
        Date.now() >= syncBackoffUntilRef.current
      ) {
        void runCalendarSyncPass({ manual: false });
      }
    }, 60_000);

    const handleResumePull = () => {
      if (document.visibilityState !== 'visible') return;
      if (isSyncingRef.current || Date.now() < syncBackoffUntilRef.current) return;
      const now = Date.now();
      if (now - lastFocusPullAtRef.current < 15_000) return;
      lastFocusPullAtRef.current = now;
      void runCalendarSyncPass({ manual: false });
    };

    window.addEventListener('focus', handleResumePull);
    document.addEventListener('visibilitychange', handleResumePull);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleResumePull);
      document.removeEventListener('visibilitychange', handleResumePull);
    };
  }, [
    flags.enable_calendar_sync,
    calendarSyncSettings.two_way_enabled,
    calendarSyncSettings.auto_sync_enabled,
    runCalendarSyncPass,
  ]);

  const handleConnectGoogleCalendar = useCallback(async () => {
    setCalendarSyncError(null);
    const { error } = await connectGoogleCalendarOAuth();
    if (error) {
      setCalendarSyncError(error);
      showToast(error);
    }
  }, [showToast]);

  const handleDisconnectGoogleCalendar = useCallback(async () => {
    const next = await disconnectGoogleCalendar(calendarSyncSettingsRef.current);
    setCalendarSyncSettings(next);
    setCalendarSyncError(null);
    showToast('Đã ngắt kết nối đồng bộ 2 chiều Google Calendar.');
  }, [showToast]);

  const handleUpdateCalendarSettings = useCallback(
    async (patch: Partial<CalendarSyncSettings>) => {
      const next: CalendarSyncSettings = {
        ...calendarSyncSettingsRef.current,
        ...patch,
      };
      setCalendarSyncSettings(next);
      await saveCalendarSyncSettingsToSupabase(next);
    },
    []
  );

  const handleRegenerateCalendarFeedToken = useCallback(async () => {
    const nextToken = generateSecureSyncToken();
    const next: CalendarSyncSettings = {
      ...calendarSyncSettingsRef.current,
      calendar_sync_token: nextToken,
    };
    setCalendarSyncSettings(next);
    await saveCalendarSyncSettingsToSupabase(next);
    showToast('Đã tạo lại mã bí mật cho link .ics. Link cũ đã ngừng hoạt động.');
  }, [showToast]);

  const handleDownloadScopedIcs = useCallback(
    (scope: CalendarSyncScope) => {
      const snapshot = dbRef.current;
      const settings = calendarSyncSettingsRef.current;
      const filtered = snapshot.deliverables.filter(
        (d) =>
          Boolean(d.due_at) &&
          (settings.include_completed || !isDeliverableDone(d.pipeline_stage)) &&
          isDeliverableInSyncScope(d, snapshot.spaces, snapshot.workspaces, scope)
      );
      if (filtered.length === 0) {
        showToast('Không có lịch hạn phù hợp trong phạm vi đang chọn để xuất file .ics.');
        return;
      }
      const spaceMap = new Map(snapshot.spaces.map((s) => [s.id, s]));
      const icsContent = buildDeliverableIcs(
        filtered.map((d) => {
          const sp = spaceMap.get(d.space_id);
          return {
            id: d.id,
            title: d.title,
            due_at: d.due_at,
            channel: d.channel,
            required_format: d.required_format,
            naming_pattern: d.naming_pattern,
            spaceCode: sp?.code,
            spaceName: sp?.name,
          };
        })
      );
      downloadIcsFile(`academic-work-os-${scope}.ics`, icsContent);
      showToast(`Đã tải xuống file .ics (${filtered.length} lịch hạn).`);
    },
    [showToast]
  );

  // Immediately lock Personal Vault and wipe decrypted RAM whenever Privacy Mode is enabled
  useEffect(() => {
    if (privacyMode && vaultIsUnlocked) {
      lockVault();
      showToast('Đã tự động khóa Kho cá nhân khi bật Chống nhìn trộm.');
    }
  }, [privacyMode, vaultIsUnlocked, lockVault, showToast]);

  // Fallback activeView safely when a feature flag hides the currently active view
  useEffect(() => {
    if (activeView === 'auditor' && !flags.aiPreflightAuditor) {
      setActiveView('today');
    } else if (activeView === 'sop' && !flags.toolSopTemplates) {
      setActiveView('today');
    } else if (activeView === 'drl' && !flags.enable_drl_tracker) {
      setActiveView('today');
    } else if (activeView === 'vault' && !flags.enable_personal_vault) {
      setActiveView('today');
    }
  }, [
    activeView,
    flags.aiPreflightAuditor,
    flags.toolSopTemplates,
    flags.enable_drl_tracker,
    flags.enable_personal_vault,
  ]);

  const handleLaunchOmniBar = useCallback(
    (options: { tab: 'search' | 'quick'; text?: string; autoAnalyze?: boolean }) => {
      if (!flags.aiCaptureModal) return;
      setCaptureLaunchRequest({
        id: Date.now(),
        tab: options.tab,
        text: options.text,
        autoAnalyze: options.autoAnalyze,
      });
      setCaptureOpen(true);
    },
    [flags.aiCaptureModal]
  );

  const activeWorkspace = useMemo(
    () => db.workspaces.find((w) => w.id === activeWorkspaceId) || db.workspaces[0],
    [db.workspaces, activeWorkspaceId]
  );

  const workspaceSpaces = useMemo(
    () => db.spaces.filter((s) => s.workspace_id === activeWorkspace.id),
    [db.spaces, activeWorkspace.id]
  );

  const workspaceSpaceIds = useMemo(
    () => new Set(workspaceSpaces.map((s) => s.id)),
    [workspaceSpaces]
  );

  const workspaceStakeholders = useMemo(
    () => db.stakeholders.filter((st) => st.workspace_id === activeWorkspace.id),
    [db.stakeholders, activeWorkspace.id]
  );

  const workspaceDocuments = useMemo(
    () => db.documents.filter((d) => d.workspace_id === activeWorkspace.id),
    [db.documents, activeWorkspace.id]
  );

  const workspaceStudyPacks = useMemo(
    () => db.study_packs.filter((p) => p.workspace_id === activeWorkspace.id),
    [db.study_packs, activeWorkspace.id]
  );

  const workspaceNotes = useMemo(
    () => db.notes.filter((n) => workspaceSpaceIds.has(n.space_id)),
    [db.notes, workspaceSpaceIds]
  );

  const workspaceRules = useMemo(
    () => db.rules.filter((r) => workspaceSpaceIds.has(r.space_id)),
    [db.rules, workspaceSpaceIds]
  );

  const workspaceDeliverables = useMemo(
    () => db.deliverables.filter((d) => workspaceSpaceIds.has(d.space_id)),
    [db.deliverables, workspaceSpaceIds]
  );

  const workspaceAuditSessions = useMemo(
    () => db.audit_sessions.filter((s) => workspaceSpaceIds.has(s.space_id)),
    [db.audit_sessions, workspaceSpaceIds]
  );

  const currentSpace = useMemo(() => {
    const found = workspaceSpaces.find((s) => s.id === activeSpaceId);
    return found || workspaceSpaces[0] || null;
  }, [workspaceSpaces, activeSpaceId]);

  const currentStakeholder = useMemo(() => {
    if (!currentSpace?.stakeholder_id) return null;
    return db.stakeholders.find((st) => st.id === currentSpace.stakeholder_id) || null;
  }, [db.stakeholders, currentSpace]);

  // 48h Deadline Indicator Map per Space
  const spaceDeadlineStatusMap = useMemo(() => {
    const map = new Map<string, 'critical' | 'soon'>();
    for (const del of workspaceDeliverables) {
      if (isDeliverableDone(del.pipeline_stage)) continue;
      const diffHours = (new Date(del.due_at).getTime() - clockTick) / (1000 * 60 * 60);
      if (diffHours <= 24) {
        map.set(del.space_id, 'critical');
      } else if (diffHours <= 48 && map.get(del.space_id) !== 'critical') {
        map.set(del.space_id, 'soon');
      }
    }
    return map;
  }, [workspaceDeliverables, clockTick]);

  const selectedSidecarDoc = useMemo(
    () => (sidecarDocId ? db.documents.find((d) => d.id === sidecarDocId) || null : null),
    [db.documents, sidecarDocId]
  );

  const isWork = activeWorkspace.type === 'work';

  // === Handlers ===
  const handleSwitchWorkspace = (type: WorkspaceType) => {
    const target = db.workspaces.find((w) => w.type === type);
    if (!target) return;
    setActiveWorkspaceId(target.id);
    const firstSpace = db.spaces.find((s) => s.workspace_id === target.id);
    if (firstSpace) setActiveSpaceId(firstSpace.id);
    setActiveView('today');
    setAuditorDeliverableId(undefined);
    setAuditorRecheckSessionId(null);
    setAuditorPrefillDoc(null);
    setSidecarDocId(null);
    setSidecarAuditDeliverableId(null);
    setSelectedCalendarDate(null);
    setSelectedDeliverableId(null);
    setWeeklyReviewOpen(false);
    setWeeklyReviewReport(null);
    setDrawerOpen(false);
    setAccountMenuOpen(false);
  };

  const handleSelectSpace = (spaceId: string, tab: SpaceTabKey = 'notes') => {
    const targetSpace = db.spaces.find((s) => s.id === spaceId);
    if (targetSpace && targetSpace.workspace_id !== activeWorkspace.id) {
      setActiveWorkspaceId(targetSpace.workspace_id);
    }
    setActiveSpaceId(spaceId);
    setActiveSpaceTab(tab);
    setActiveView('space');
  };

  const handleOpenAuditor = (
    deliverableId?: string,
    prefillDoc?: DocumentItem,
    recheckSessionId?: string | null
  ) => {
    setAuditorDeliverableId(deliverableId);
    setAuditorRecheckSessionId(recheckSessionId || null);
    setAuditorPrefillDoc(prefillDoc || null);
    setActiveView('auditor');
    setDrawerOpen(false);
  };

  const handleSelectPreviewDoc = useCallback(
    (docId: string | null, page: number | null, query: string) => {
      setSidecarDocId(docId);
      setSidecarDocPage(page);
      setSidecarDocQuery(query);
      if (docId) {
        setDrawerOpen(true);
      }
    },
    []
  );

  const handleSelectDeliverableForSidecar = useCallback((deliverableId: string) => {
    setSidecarAuditDeliverableId(deliverableId);
    setDrawerOpen(true);
  }, []);

  const handleSelectCalendarDate = useCallback((dateKey: string) => {
    setSelectedCalendarDate(dateKey);
    setSelectedDeliverableId(null);
    setWeeklyReviewOpen(false);
    setDrawerOpen(true);
  }, []);

  const handleSelectHomeDeliverable = useCallback((deliverableId: string) => {
    setSelectedDeliverableId(deliverableId);
    setWeeklyReviewOpen(false);
    setDrawerOpen(true);
  }, []);

  const handleTriggerWeeklyReview = useCallback(async () => {
    setActiveView('today');
    setWeeklyReviewOpen(true);
    setSelectedCalendarDate(null);
    setSelectedDeliverableId(null);
    setDrawerOpen(true);
    setAccountMenuOpen(false);
    setWeeklyReviewLoading(true);
    try {
      const sessionSpaceMap = new Map(
        workspaceAuditSessions.map((s) => [s.id, s.space_id])
      );
      const report = await runWeeklyReview({
        workspaceName: activeWorkspace.name,
        workspaceType: activeWorkspace.type,
        spaces: workspaceSpaces,
        deliverables: workspaceDeliverables,
        auditItems: db.audit_items,
        auditSessionSpaceMap: sessionSpaceMap,
        resolveQuadrant: resolveDeliverableQuadrant,
      });
      setWeeklyReviewReport(report);
    } finally {
      setWeeklyReviewLoading(false);
    }
  }, [
    activeWorkspace.name,
    activeWorkspace.type,
    db.audit_items,
    workspaceAuditSessions,
    workspaceDeliverables,
    workspaceSpaces,
  ]);

  const handleGoogleSignIn = async () => {
    if (!supabase) {
      showToast('Chế độ cục bộ đang hoạt động (chưa cấu hình Supabase Auth).');
      return;
    }
    setAccountMenuOpen(false);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      showToast(`Không thể mở đăng nhập Google: ${error.message}`);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) return;
    setAccountMenuOpen(false);
    await supabase.auth.signOut();
    setAuthUserEmail(null);
    setAuthUserName(null);
    showToast('Đã đăng xuất khỏi tài khoản.');
  };

  const handleCreateSpace = (e: FormEvent) => {
    e.preventDefault();
    if (!newSpaceName.trim()) return;
    const created: Space = {
      id: generateId('sp'),
      workspace_id: activeWorkspace.id,
      code:
        newSpaceCode.trim().toUpperCase() ||
        (isWork ? `PRJ-${workspaceSpaces.length + 1}` : `MH${100 + workspaceSpaces.length + 1}`),
      name: newSpaceName.trim(),
      stakeholder_id: null,
      pinned_links_json: [],
      calendar_keyword: newSpaceCode.trim() || newSpaceName.trim(),
      semester_or_client:
        newSpaceSubtitle.trim() ||
        (isWork ? 'Dự án cá nhân · Nội bộ' : 'HK1 2026–2027'),
      is_sensitive: isWork,
    };

    setDb((prev) => ({ ...prev, spaces: [...prev.spaces, created] }));
    void syncCreateSpace(created);
    setNewSpaceCode('');
    setNewSpaceName('');
    setNewSpaceSubtitle('');
    setShowNewSpaceModal(false);
    handleSelectSpace(created.id, 'notes');
    showToast(`Đã tạo không gian ${created.code} — ${created.name}.`);
  };

  const handleAddDocument = (doc: DocumentItem, chunks?: DocumentChunk[]) => {
    const cleanChunks = chunks || [];
    setDb((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents],
      document_chunks: [...cleanChunks, ...prev.document_chunks],
    }));
    void syncCreateDocument(doc, cleanChunks);
    showToast(
      cleanChunks.length > 0
        ? `Đã lập chỉ mục tài liệu "${doc.title}" (${cleanChunks.length} đoạn ngữ nghĩa).`
        : `Đã lưu tài liệu "${doc.title}".`
    );
  };

  const handleDeleteDocument = (docId: string) => {
    setDb((prev) => ({
      ...prev,
      documents: prev.documents.filter((d) => d.id !== docId),
      document_chunks: prev.document_chunks.filter((c) => c.document_id !== docId),
    }));
    if (sidecarDocId === docId) {
      setSidecarDocId(null);
      setSidecarDocPage(null);
    }
    void syncDeleteDocument(docId);
    showToast('Đã xóa tài liệu khỏi kho.');
  };

  const handleSaveStudyPack = (pack: StudyPack, isNew: boolean) => {
    setDb((prev) => ({
      ...prev,
      study_packs: isNew
        ? [pack, ...prev.study_packs]
        : prev.study_packs.map((p) => (p.id === pack.id ? pack : p)),
    }));
    if (isNew) {
      void syncCreateStudyPack(pack);
      showToast(`Đã tạo bộ ôn tập "${pack.title}".`);
    } else {
      void syncUpdateStudyPack(pack);
    }
  };

  const handleDeleteStudyPack = (packId: string) => {
    setDb((prev) => ({
      ...prev,
      study_packs: prev.study_packs.filter((p) => p.id !== packId),
    }));
    void syncDeleteStudyPack(packId);
    showToast('Đã xóa bộ ôn tập.');
  };

  const handleCreateStakeholder = (st: Stakeholder) => {
    setDb((prev) => ({ ...prev, stakeholders: [st, ...prev.stakeholders] }));
    void syncCreateStakeholder(st);
    showToast(`Đã thêm liên hệ "${st.name}".`);
  };

  const handleUpdateStakeholder = (st: Stakeholder) => {
    setDb((prev) => ({
      ...prev,
      stakeholders: prev.stakeholders.map((item) => (item.id === st.id ? st : item)),
    }));
    void syncUpdateStakeholder(st);
    showToast(`Đã cập nhật liên hệ "${st.name}".`);
  };

  const handleDeleteStakeholder = (stakeholderId: string) => {
    const affectedSpaces: Space[] = [];
    setDb((prev) => ({
      ...prev,
      stakeholders: prev.stakeholders.filter((st) => st.id !== stakeholderId),
      spaces: prev.spaces.map((sp) => {
        if (sp.stakeholder_id === stakeholderId) {
          const next = { ...sp, stakeholder_id: null };
          affectedSpaces.push(next);
          return next;
        }
        return sp;
      }),
    }));
    void syncDeleteStakeholder(stakeholderId);
    affectedSpaces.forEach((sp) => void syncUpdateSpace(sp));
    showToast('Đã xóa liên hệ khỏi danh bạ.');
  };

  const handleCreateDeliverable = (del: Deliverable) => {
    setDb((prev) => ({
      ...prev,
      deliverables: [del, ...prev.deliverables],
    }));
    void syncCreateDeliverable(del);
    scheduleDeliverableCalendarPush(del);
    showToast(`Đã thêm đầu việc "${del.title}".`);
  };

  const handleUpdateDeliverable = (del: Deliverable) => {
    setDb((prev) => ({
      ...prev,
      deliverables: prev.deliverables.map((d) => (d.id === del.id ? del : d)),
    }));
    void syncUpdateDeliverable(del);
    scheduleDeliverableCalendarPush(del);
  };

  const handleDeleteDeliverable = (delId: string) => {
    const targetDel = dbRef.current.deliverables.find((d) => d.id === delId);
    setDb((prev) => ({
      ...prev,
      deliverables: prev.deliverables.filter((d) => d.id !== delId),
    }));
    setSelectedDeliverableId((prev) => (prev === delId ? null : prev));
    void syncDeleteDeliverable(delId);
    scheduleDeliverableCalendarDelete(targetDel);
    if (targetDel) {
      showToast(`Đã xóa "${targetDel.title}".`);
    }
  };

  const handleCreateSopTemplate = (tpl: SopTemplate) => {
    setDb((prev) => ({
      ...prev,
      sop_templates: [tpl, ...prev.sop_templates],
    }));
    void syncCreateSopTemplate(tpl);
    showToast(`Đã tạo mẫu quy trình "${tpl.title}".`);
  };

  const handleUpdateSopTemplate = (tpl: SopTemplate) => {
    setDb((prev) => ({
      ...prev,
      sop_templates: prev.sop_templates.map((t) => (t.id === tpl.id ? tpl : t)),
    }));
    void syncUpdateSopTemplate(tpl);
    showToast(`Đã cập nhật mẫu "${tpl.title}".`);
  };

  const handleDeleteSopTemplate = (templateId: string) => {
    setDb((prev) => ({
      ...prev,
      sop_templates: prev.sop_templates.filter((t) => t.id !== templateId),
    }));
    void syncDeleteSopTemplate(templateId);
    showToast('Đã xóa mẫu quy trình.');
  };

  const handleApplySopTemplate = (payload: {
    templateTitle: string;
    spaceId: string;
    deliverables: Deliverable[];
    rules: AtomicRule[];
  }) => {
    setDb((prev) => ({
      ...prev,
      deliverables: [...payload.deliverables, ...prev.deliverables],
      rules: [...payload.rules, ...prev.rules],
    }));
    void syncCreateDeliverablesBatch(payload.deliverables);
    void syncCreateRulesBatch(payload.rules);
    payload.deliverables.forEach((d) => scheduleDeliverableCalendarPush(d));
    setActiveView('today');
    showToast(
      `Đã áp dụng "${payload.templateTitle}": tạo ${payload.deliverables.length} mốc việc & ${payload.rules.length} quy tắc.`
    );
  };

  const handleCommitCapture = (payload: {
    rawText: string;
    rules: AtomicRule[];
    deliverables: Deliverable[];
    deadlineUpdates: Array<{
      deliverableId: string;
      oldDueAt: string;
      newDueAt: string;
      reason: string;
    }>;
    targetSpaceId?: string;
  }) => {
    const nowIso = new Date().toISOString();
    const rawCaptureRecord = {
      id: generateId('cap'),
      user_id: activeWorkspace.owner_id,
      source_text: payload.rawText,
      created_at: nowIso,
    };

    const updatedDeliverableRows: Deliverable[] = [];

    setDb((prev) => {
      const updatedDeliverables = prev.deliverables.map((d) => {
        const upd = payload.deadlineUpdates.find((u) => u.deliverableId === d.id);
        if (upd) {
          const historyEntry = {
            old_due_at: upd.oldDueAt || d.due_at,
            new_due_at: upd.newDueAt,
            reason: upd.reason || 'Cập nhật từ Cổng AI Inbox (Ctrl + K)',
            changed_at: nowIso,
          };
          const next: Deliverable = {
            ...d,
            due_at: upd.newDueAt,
            deadline_history_json: [...(d.deadline_history_json || []), historyEntry],
          };
          updatedDeliverableRows.push(next);
          return next;
        }
        return d;
      });
      return {
        ...prev,
        raw_captures: [rawCaptureRecord, ...prev.raw_captures],
        rules: [...payload.rules, ...prev.rules],
        deliverables: [...payload.deliverables, ...updatedDeliverables],
      };
    });

    void syncCreateRawCapture(rawCaptureRecord);
    void syncCreateRulesBatch(payload.rules);
    void syncCreateDeliverablesBatch(payload.deliverables);
    payload.deliverables.forEach((d) => scheduleDeliverableCalendarPush(d));
    updatedDeliverableRows.forEach((d) => {
      void syncUpdateDeliverable(d);
      scheduleDeliverableCalendarPush(d);
    });

    const parts: string[] = [];
    if (payload.rules.length) parts.push(`${payload.rules.length} quy tắc`);
    if (payload.deliverables.length) parts.push(`${payload.deliverables.length} đầu việc`);
    if (payload.deadlineUpdates.length)
      parts.push(`${payload.deadlineUpdates.length} cập nhật hạn nộp`);
    showToast(`Đã lưu ${parts.join(', ')} thành công.`);

    if (payload.targetSpaceId) {
      handleSelectSpace(
        payload.targetSpaceId,
        payload.deliverables.length > 0 || payload.deadlineUpdates.length > 0
          ? 'deliverables'
          : 'rules'
      );
    }
  };

  const handleSaveAuditSession = (session: AuditSession, items: AuditItem[]) => {
    setDb((prev) => ({
      ...prev,
      audit_sessions: [session, ...prev.audit_sessions],
      audit_items: [...items, ...prev.audit_items],
    }));
    void syncCreateAuditSession(session, items);
    setSidecarAuditDeliverableId(session.deliverable_id);
    showToast(
      `Hoàn tất kiểm duyệt v${session.version_number} — Điểm sẵn sàng ${session.readiness_score}%.`
    );
  };

  const handleToggleManualCheck = (sessionId: string, ruleId: string) => {
    let nextChecklist: ManualChecklistEntry[] | null = null;
    setDb((prev) => ({
      ...prev,
      audit_sessions: prev.audit_sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const exists = s.manual_checked_ids.includes(ruleId);
        const nextCheckedIds = exists
          ? s.manual_checked_ids.filter((id) => id !== ruleId)
          : [...s.manual_checked_ids, ruleId];
        const ruleUniverse = Array.from(new Set([...s.manual_rule_ids, ...nextCheckedIds]));
        nextChecklist = ruleUniverse.map((rid) => ({
          rule_id: rid,
          checked: nextCheckedIds.includes(rid),
        }));
        return {
          ...s,
          manual_checked_ids: nextCheckedIds,
          manual_checklist_json: nextChecklist,
        };
      }),
    }));
    if (nextChecklist) {
      void syncUpdateAuditSessionChecklist(sessionId, nextChecklist);
    }
  };

  const handleMarkDeliverableAudited = (deliverableId: string) => {
    const nextStage: Deliverable['pipeline_stage'] = isWork ? 'Đã qua AI QA' : 'Đã qua AI Audit';
    const existing = db.deliverables.find((d) => d.id === deliverableId);
    if (existing) {
      const updated: Deliverable = { ...existing, pipeline_stage: nextStage };
      void syncUpdateDeliverable(updated);
      scheduleDeliverableCalendarPush(updated);
    }
    setDb((prev) => ({
      ...prev,
      deliverables: prev.deliverables.map((d) =>
        d.id === deliverableId ? { ...d, pipeline_stage: nextStage } : d
      ),
    }));
    showToast(`Đã cập nhật trạng thái đầu việc sang "${nextStage}".`);
  };

  // Primary Navigation Icons (Top-Nav Desktop + Bottom Bar Mobile)
  type NavItemEntry = {
    key: 'today' | 'spaces' | 'repository' | 'auditor' | 'sop' | 'drl' | 'vault';
    label: string;
    icon: typeof Home;
    isActive: boolean;
    onClick: () => void;
  };

  const allNavItems: NavItemEntry[] = [
    {
      key: 'today',
      label: 'Hôm nay',
      icon: Home,
      isActive: activeView === 'today' || activeView === 'contacts',
      onClick: () => setActiveView('today'),
    },
    {
      key: 'spaces',
      label: isWork ? 'Dự án & Khách hàng' : 'Môn học & Dự án',
      icon: FolderKanban,
      isActive: activeView === 'spaces' || activeView === 'space',
      onClick: () => setActiveView('spaces'),
    },
    {
      key: 'repository',
      label: 'Kho tài liệu',
      icon: BookOpen,
      isActive: activeView === 'repository',
      onClick: () => setActiveView('repository'),
    },
    {
      key: 'auditor',
      label: 'AI Kiểm duyệt',
      icon: ShieldCheck,
      isActive: activeView === 'auditor',
      onClick: () => handleOpenAuditor(workspaceDeliverables[0]?.id),
    },
    {
      key: 'sop',
      label: 'Mẫu quy trình (SOP)',
      icon: Layers,
      isActive: activeView === 'sop',
      onClick: () => setActiveView('sop'),
    },
    {
      key: 'drl',
      label: 'Điểm rèn luyện (ĐRL)',
      icon: Award,
      isActive: activeView === 'drl',
      onClick: () => setActiveView('drl'),
    },
    {
      key: 'vault',
      label: 'Kho cá nhân (Vault)',
      icon: KeyRound,
      isActive: activeView === 'vault',
      onClick: () => setActiveView('vault'),
    },
  ];

  const navItems = allNavItems.filter((item) => {
    if (item.key === 'auditor') return flags.aiPreflightAuditor;
    if (item.key === 'sop') return flags.toolSopTemplates;
    if (item.key === 'drl') return flags.enable_drl_tracker;
    if (item.key === 'vault') return flags.enable_personal_vault;
    return true;
  });

  const shouldShowAiLaunchpad =
    !focusMode &&
    flags.show_ai_launchpad &&
    (aiLaunchpadAlwaysVisible || activeView === 'today' || activeView === 'contacts');

  return (
    <div className="min-h-screen flex flex-col bg-[#F9F9F9] text-[#111111]">
      {/* Ultra-Minimalist Floating Top-Nav (Hidden in Focus Mode except subtle restore button) */}
      {!focusMode ? (
        <header className="sticky top-0 z-30 bg-[#F9F9F9]/95 backdrop-blur-sm border-b border-[#E4E4E7]">
          <div className="h-16 max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
            {/* Left: Geometric Mark + Academic OS + Study/Work quick pill */}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setActiveView('today')}
                className="inline-flex items-center gap-2 text-[#111111] hover:opacity-80 transition-opacity cursor-pointer"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <line x1="9" y1="3" x2="9" y2="21" />
                  <line x1="13" y1="9" x2="17" y2="9" />
                  <line x1="13" y1="14" x2="17" y2="14" />
                </svg>
                <span className="text-sm font-bold tracking-tight whitespace-nowrap">
                  Academic OS
                </span>
              </button>

              {/* Compact Study / Work Quick Pill */}
              <div className="inline-flex items-center p-0.5 bg-white border border-[#E4E4E7] rounded-full">
                <button
                  type="button"
                  onClick={() => handleSwitchWorkspace('study')}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    !isWork
                      ? 'bg-[#111111] text-white'
                      : 'text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  Study
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchWorkspace('work')}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    isWork
                      ? 'bg-[#111111] text-white'
                      : 'text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  {isWork && <Lock className="w-2.5 h-2.5" strokeWidth={2} />}
                  Work
                </button>
              </div>
            </div>

            {/* Center: 5 Minimal Thin-Black Icons with Active Dot */}
            <nav
              aria-label="Điều hướng chính"
              className="hidden md:flex items-center gap-7"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    title={item.label}
                    aria-label={item.label}
                    className={`relative p-2 transition-colors cursor-pointer group ${
                      item.isActive
                        ? 'text-[#111111]'
                        : 'text-[#71717A] hover:text-[#111111]'
                    }`}
                  >
                    <Icon className="w-5 h-5" strokeWidth={item.isActive ? 1.85 : 1.5} />
                    {item.isActive && (
                      <span
                        className="absolute left-1/2 -translate-x-1/2 -bottom-0.5 w-1 h-1 bg-[#111111] rounded-full"
                        aria-hidden="true"
                      />
                    )}
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-1/2 -translate-x-1/2 top-full mt-2 px-2 py-1 text-[10px] font-medium text-white bg-[#111111] rounded whitespace-nowrap z-40">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right: Crisp Black-Bordered Search Trigger (hidden on Today view to avoid duplication with Hero Omni-Bar) + Account Menu */}
            <div className="flex items-center gap-2.5 shrink-0">
              {flags.aiCaptureModal && activeView !== 'today' && (
                <button
                  type="button"
                  onClick={() => setCaptureOpen(true)}
                  className="border-[1.5px] border-[#111111] rounded-lg px-3 py-1.5 bg-transparent hover:bg-white transition-colors flex items-center justify-between gap-2 w-36 sm:w-56 md:w-64 text-xs text-[#71717A] hover:text-[#111111] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Search className="w-3.5 h-3.5 text-[#111111] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">Tìm kiếm hoặc dán...</span>
                  </span>
                  <kbd className="hidden sm:inline-block font-mono text-[10px] text-[#111111] shrink-0">
                    ⌘K
                  </kbd>
                </button>
              )}

              {/* Account Popover Trigger */}
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-label="Tài khoản và tùy chọn"
                  className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                    accountMenuOpen
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'text-[#111111] border-transparent hover:border-[#E4E4E7] hover:bg-white'
                  }`}
                >
                  <User className="w-5 h-5" strokeWidth={1.75} />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 bg-white border border-[#111111] rounded-xl p-2 z-50 space-y-1 text-xs">
                    {/* Auth Section */}
                    <div className="px-2.5 py-2 border-b border-[#E4E4E7] space-y-1">
                      <div className="font-semibold text-[#111111] truncate">
                        {authUserName || 'Không gian cá nhân'}
                      </div>
                      <div className="text-[11px] font-mono text-[#71717A] truncate">
                        {authUserEmail ||
                          (isSupabaseEnabled()
                            ? 'Chưa đăng nhập Google'
                            : 'Lưu cục bộ · Ngoại tuyến')}
                      </div>
                      {isSupabaseEnabled() && !authUserEmail && (
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          className="mt-1.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#111111] text-white rounded-md hover:bg-[#27272A] cursor-pointer"
                        >
                          <LogIn className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Đăng nhập Google
                        </button>
                      )}
                    </div>

                    {/* Workspace Switch */}
                    <button
                      type="button"
                      onClick={() => handleSwitchWorkspace(isWork ? 'study' : 'work')}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {isWork ? (
                          <GraduationCap className="w-3.5 h-3.5" strokeWidth={1.5} />
                        ) : (
                          <Briefcase className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                        Chuyển sang {isWork ? 'Study Mode' : 'My Work Mode'}
                      </span>
                    </button>

                    {/* Weekly Review */}
                    {flags.aiWeeklyReview && (
                      <button
                        type="button"
                        onClick={handleTriggerWeeklyReview}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <FileBarChart2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Tổng kết tuần (AI)
                        </span>
                      </button>
                    )}

                    {/* Settings & Feature Flags */}
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsDrawerOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Cài đặt &amp; Feature Flags
                      </span>
                    </button>

                    {/* Focus Mode */}
                    <button
                      type="button"
                      onClick={() => {
                        setFocusMode((v) => !v);
                        setAccountMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Focus Mode
                      </span>
                      <span className="font-mono text-[10px] text-[#71717A]">
                        {focusMode ? 'BẬT' : 'TẮT'}
                      </span>
                    </button>

                    {/* Privacy Mode */}
                    <button
                      type="button"
                      onClick={() => {
                        setPrivacyMode((v) => !v);
                        setAccountMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {privacyMode ? (
                          <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
                        ) : (
                          <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                        Chống nhìn trộm
                      </span>
                      <span className="font-mono text-[10px] text-[#71717A]">
                        {privacyMode ? 'BẬT' : 'TẮT'}
                      </span>
                    </button>

                    {/* Right Slide-over Drawer */}
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(true);
                        setAccountMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <PanelRightOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Mở ngăn phụ ngữ cảnh
                      </span>
                    </button>

                    {/* Contacts (Work Mode) */}
                    {isWork && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView('contacts');
                          setAccountMenuOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#111111] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Users className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Danh bạ &amp; Quy ước
                        </span>
                        <span className="font-mono text-[10px] text-[#71717A]">
                          {workspaceStakeholders.length}
                        </span>
                      </button>
                    )}

                    <div className="pt-1 mt-1 border-t border-[#E4E4E7] space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const fresh = resetDatabaseToSeed();
                          setDb(fresh);
                          setActiveWorkspaceId(
                            fresh.workspaces.find((w) => w.type === 'study')?.id ||
                              fresh.workspaces[0]?.id ||
                              ''
                          );
                          setActiveSpaceId(fresh.spaces[0]?.id || '');
                          setActiveView('today');
                          setSidecarDocId(null);
                          setSidecarAuditDeliverableId(null);
                          setSelectedCalendarDate(null);
                          setSelectedDeliverableId(null);
                          setWeeklyReviewOpen(false);
                          setWeeklyReviewReport(null);
                          setDrawerOpen(false);
                          setAccountMenuOpen(false);
                          showToast('Đã khôi phục toàn bộ dữ liệu mẫu ban đầu.');
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-[#F4F4F5] text-[#71717A] hover:text-[#111111] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Khôi phục dữ liệu mẫu
                      </button>

                      {authUserEmail && (
                        <button
                          type="button"
                          onClick={handleSignOut}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-[#FEF2F2] text-[#B91C1C] cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Đăng xuất
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
      ) : (
        <div className="fixed top-4 right-5 z-40">
          <button
            type="button"
            onClick={() => setFocusMode(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#111111] text-[#111111] rounded-full hover:bg-[#111111] hover:text-white transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            Thoát Focus Mode
          </button>
        </div>
      )}

      {/* Quiet Privacy Mode Banner (only when active) */}
      {privacyMode && (
        <div className="bg-[#111111] text-white text-xs py-2 px-6">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <span>
              Chế độ Chống nhìn trộm đang bật — dữ liệu nhạy cảm (Work Mode) đã được làm mờ.
            </span>
            <button
              type="button"
              onClick={() => setPrivacyMode(false)}
              className="underline whitespace-nowrap cursor-pointer"
            >
              Tắt
            </button>
          </div>
        </div>
      )}

      {/* AI Launchpad Quick Access Strip (Gemini · Claude · ChatGPT) */}
      {shouldShowAiLaunchpad && (
        <AiLaunchpadBar
          workspaceType={activeWorkspace.type}
          activeSpace={activeView === 'space' ? currentSpace : null}
          spaceRules={
            activeView === 'space' && currentSpace
              ? db.rules.filter((r) => r.space_id === currentSpace.id)
              : []
          }
          spaceDeliverables={
            activeView === 'space' && currentSpace
              ? db.deliverables.filter((d) => d.space_id === currentSpace.id)
              : []
          }
          alwaysVisible={aiLaunchpadAlwaysVisible}
          onToggleAlwaysVisible={() =>
            setAiLaunchpadAlwaysVisible(!aiLaunchpadAlwaysVisible)
          }
          onShowToast={showToast}
        />
      )}

      {/* Spacious Centered Main Content Canvas */}
      <main className="flex-1 w-full pb-20 md:pb-12">
        {(activeView === 'today' || activeView === 'contacts') && (
          <TodayView
            workspace={activeWorkspace}
            spaces={workspaceSpaces}
            stakeholders={workspaceStakeholders}
            deliverables={workspaceDeliverables}
            rules={workspaceRules}
            notes={workspaceNotes}
            documents={workspaceDocuments}
            privacyMode={privacyMode}
            sectionMode={activeView === 'contacts' ? 'contacts' : 'runway'}
            selectedCalendarDate={selectedCalendarDate}
            selectedDeliverableId={selectedDeliverableId}
            weeklyReviewLoading={weeklyReviewLoading}
            onSelectCalendarDate={handleSelectCalendarDate}
            onSelectDeliverable={handleSelectHomeDeliverable}
            onTriggerWeeklyReview={handleTriggerWeeklyReview}
            onOpenCapture={() => setCaptureOpen(true)}
            onLaunchOmniBar={handleLaunchOmniBar}
            onSelectSpace={handleSelectSpace}
            onOpenAuditor={(delId) => handleOpenAuditor(delId)}
            onOpenRepository={() => setActiveView('repository')}
            onCreateDeliverable={handleCreateDeliverable}
            onUpdateDeliverable={handleUpdateDeliverable}
            onCreateStakeholder={handleCreateStakeholder}
            onUpdateStakeholder={handleUpdateStakeholder}
            onDeleteStakeholder={handleDeleteStakeholder}
            onUpdateSpace={(updated) => {
              setDb((prev) => ({
                ...prev,
                spaces: prev.spaces.map((s) => (s.id === updated.id ? updated : s)),
              }));
              void syncUpdateSpace(updated);
            }}
            calendarSyncConnected={calendarSyncConnected}
            calendarSyncBusy={calendarSyncBusy}
            onOpenCalendarSync={() => setCalendarSyncModalOpen(true)}
          />
        )}

        {/* Ultra-Minimalist Spaces Directory Grid */}
        {activeView === 'spaces' && (
          <div className="max-w-5xl mx-auto px-6 py-10 space-y-10">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
              <div className="space-y-2.5">
                <h1 className="text-4xl md:text-5xl leading-[1.1] tracking-tight text-[#111111]">
                  <span className="font-bold">
                    {isWork ? 'Dự án' : 'Môn học'}
                  </span>{' '}
                  <span className="font-light">
                    {isWork ? '& Khách hàng' : '& Không gian học'}
                  </span>
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-xs text-[#111111]">
                    <span className="font-mono text-[#71717A]">*</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {workspaceSpaces.length}
                    </span>
                    <span className="text-[#71717A]">
                      {isWork ? 'dự án đang chạy' : 'môn học'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-xs text-[#111111]">
                    <span className="font-mono text-[#71717A]">*</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {workspaceDeliverables.filter((d) => !isDeliverableDone(d.pipeline_stage)).length}
                    </span>
                    <span className="text-[#71717A]">đầu việc mở</span>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowNewSpaceModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#111111] hover:bg-[#27272A] text-white rounded-lg transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                {isWork ? 'Tạo dự án mới' : 'Thêm môn học mới'}
              </button>
            </div>

            {workspaceSpaces.length === 0 ? (
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-10 text-center space-y-3">
                <p className="text-sm font-medium text-[#111111]">
                  Chưa có {isWork ? 'dự án' : 'môn học'} nào trong không gian này.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewSpaceModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#111111] text-white rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Tạo ngay
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {workspaceSpaces.map((sp) => {
                  const spDeliverables = db.deliverables.filter((d) => d.space_id === sp.id);
                  const openCount = spDeliverables.filter(
                    (d) => !isDeliverableDone(d.pipeline_stage)
                  ).length;
                  const doneCount = spDeliverables.length - openCount;
                  const spNotesCount = db.notes.filter((n) => n.space_id === sp.id).length;
                  const spRulesCount = db.rules.filter((r) => r.space_id === sp.id).length;
                  const alert = spaceDeadlineStatusMap.get(sp.id);
                  const shouldBlur = privacyMode && (sp.is_sensitive || isWork);

                  return (
                    <div
                      key={sp.id}
                      className="bg-white border border-[#E4E4E7] hover:border-[#111111] rounded-xl p-6 transition-colors flex flex-col justify-between gap-5"
                    >
                      <div className={`space-y-2 ${shouldBlur ? 'privacy-blur' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-[#111111]">
                            {sp.code}
                          </span>
                          <div className="flex items-center gap-2">
                            {alert && (
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  alert === 'critical' ? 'bg-[#B91C1C]' : 'bg-[#B45309]'
                                }`}
                                title={
                                  alert === 'critical'
                                    ? 'Có đầu việc đến hạn trong 24 giờ'
                                    : 'Có đầu việc đến hạn trong 48 giờ'
                                }
                              />
                            )}
                            <span className="font-mono text-[11px] tabular-nums text-[#71717A]">
                              {openCount} mở · {doneCount} xong
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectSpace(sp.id, 'notes')}
                          className="text-left text-lg font-bold tracking-tight text-[#111111] hover:underline cursor-pointer block"
                        >
                          {sp.name}
                        </button>
                        <p className="text-xs text-[#71717A]">{sp.semester_or_client}</p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#E4E4E7] text-xs">
                        <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#71717A]">
                          <span>{spNotesCount} ghi chú</span>
                          <span>·</span>
                          <span>{spRulesCount} quy tắc</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectSpace(sp.id, 'deliverables')}
                            className="px-2.5 py-1 text-[11px] font-medium text-[#111111] bg-[#F9F9F9] border border-[#E4E4E7] hover:border-[#111111] rounded-md cursor-pointer"
                          >
                            Task / Masterplan
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectSpace(sp.id, 'notes')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#111111] hover:bg-[#27272A] rounded-md cursor-pointer"
                          >
                            Mở
                            <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeView === 'repository' && (
          <DocumentRepository
            workspaceId={activeWorkspace.id}
            workspaceType={activeWorkspace.type}
            spaces={workspaceSpaces}
            documents={workspaceDocuments}
            allWorkspaces={db.workspaces}
            allSpaces={db.spaces}
            allDocuments={db.documents}
            documentChunks={db.document_chunks}
            allNotes={db.notes}
            studyPacks={workspaceStudyPacks}
            privacyMode={privacyMode}
            initialPreviewDocId={previewDocId}
            initialHighlightPage={previewHighlightPage}
            onClearInitialPreview={() => {
              setPreviewDocId(null);
              setPreviewHighlightPage(null);
            }}
            externalSidecarPreview
            selectedPreviewDocId={sidecarDocId}
            onSelectPreviewDoc={handleSelectPreviewDoc}
            onOpenCapture={() => setCaptureOpen(true)}
            onAddDocument={handleAddDocument}
            onDeleteDocument={handleDeleteDocument}
            onCreateStudyPack={(pack) => handleSaveStudyPack(pack, true)}
            onDeleteStudyPack={handleDeleteStudyPack}
            onOpenNoteSpace={(spaceId) => handleSelectSpace(spaceId, 'notes')}
            onSendToAuditor={(doc) => {
              const matchDel = workspaceDeliverables.find((d) => d.space_id === doc.space_id);
              handleOpenAuditor(matchDel?.id, doc);
            }}
          />
        )}

        {activeView === 'auditor' && (
          <AuditorView
            workspaceType={activeWorkspace.type}
            spaces={workspaceSpaces}
            deliverables={workspaceDeliverables}
            rules={workspaceRules}
            documents={workspaceDocuments}
            notes={workspaceNotes}
            auditSessions={workspaceAuditSessions}
            auditItems={db.audit_items}
            initialDeliverableId={auditorDeliverableId}
            initialRecheckSessionId={auditorRecheckSessionId}
            prefillDocument={auditorPrefillDoc}
            onSaveAuditSession={handleSaveAuditSession}
            onToggleManualCheck={handleToggleManualCheck}
            onMarkDeliverableAudited={handleMarkDeliverableAudited}
          />
        )}

        {activeView === 'sop' && (
          <SopTemplatesView
            ownerId={activeWorkspace.owner_id}
            workspaceType={activeWorkspace.type}
            spaces={workspaceSpaces}
            templates={db.sop_templates}
            onCreateTemplate={handleCreateSopTemplate}
            onUpdateTemplate={handleUpdateSopTemplate}
            onDeleteTemplate={handleDeleteSopTemplate}
            onApplyTemplate={handleApplySopTemplate}
          />
        )}

        {activeView === 'drl' && flags.enable_drl_tracker && (
          <DrlTrackerView
            key={dataResetVersion}
            ownerId={activeWorkspace.owner_id}
            onShowToast={showToast}
          />
        )}

        {activeView === 'vault' && flags.enable_personal_vault && (
          <PersonalVaultView
            onRequestGoogleSignIn={handleGoogleSignIn}
            onShowToast={showToast}
          />
        )}

        {activeView === 'space' && currentSpace && (
          <SpaceWorkspace
            workspaceId={activeWorkspace.id}
            workspaceType={activeWorkspace.type}
            space={currentSpace}
            stakeholder={currentStakeholder}
            stakeholders={workspaceStakeholders}
            allWorkspaces={db.workspaces}
            allSpaces={workspaceSpaces}
            allSpacesGlobal={db.spaces}
            allDocumentsGlobal={db.documents}
            allNotesGlobal={db.notes}
            notes={db.notes.filter((n) => n.space_id === currentSpace.id)}
            documents={db.documents.filter((d) => d.space_id === currentSpace.id)}
            documentChunks={db.document_chunks}
            studyPacks={workspaceStudyPacks}
            rules={db.rules.filter((r) => r.space_id === currentSpace.id)}
            deliverables={db.deliverables.filter((d) => d.space_id === currentSpace.id)}
            auditSessions={db.audit_sessions.filter((s) => s.space_id === currentSpace.id)}
            activeTab={activeSpaceTab}
            privacyMode={privacyMode}
            initialPreviewDocId={previewDocId}
            initialHighlightPage={previewHighlightPage}
            onClearInitialPreview={() => {
              setPreviewDocId(null);
              setPreviewHighlightPage(null);
            }}
            selectedPreviewDocId={sidecarDocId}
            onSelectPreviewDoc={handleSelectPreviewDoc}
            selectedAuditDeliverableId={sidecarAuditDeliverableId}
            onSelectDeliverableForSidecar={handleSelectDeliverableForSidecar}
            externalRuleInsert={pendingRuleInsert}
            externalTimerTrigger={timerTriggerCount}
            onBackToSpaces={() => setActiveView('spaces')}
            onOpenDrawer={() => setDrawerOpen(true)}
            onOpenCapture={() => setCaptureOpen(true)}
            onChangeTab={setActiveSpaceTab}
            onUpdateSpace={(updated) => {
              setDb((prev) => ({
                ...prev,
                spaces: prev.spaces.map((s) => (s.id === updated.id ? updated : s)),
              }));
              void syncUpdateSpace(updated);
            }}
            onCreateNote={(note) => {
              setDb((prev) => ({ ...prev, notes: [note, ...prev.notes] }));
              void syncCreateNote(note);
            }}
            onUpdateNote={(note) => {
              setDb((prev) => ({
                ...prev,
                notes: prev.notes.map((n) => (n.id === note.id ? note : n)),
              }));
              syncUpdateNoteDebounced(note);
            }}
            onDeleteNote={(noteId) => {
              setDb((prev) => ({
                ...prev,
                notes: prev.notes.filter((n) => n.id !== noteId),
              }));
              void syncDeleteNote(noteId);
            }}
            onAddDocument={handleAddDocument}
            onDeleteDocument={handleDeleteDocument}
            onSaveStudyPack={handleSaveStudyPack}
            onDeleteStudyPack={handleDeleteStudyPack}
            onOpenNoteSpace={(spaceId) => handleSelectSpace(spaceId, 'notes')}
            onAddRule={(rule) => {
              setDb((prev) => ({ ...prev, rules: [rule, ...prev.rules] }));
              void syncCreateRule(rule);
              showToast('Đã lưu quy tắc mới.');
            }}
            onUpdateRule={(rule) => {
              setDb((prev) => ({
                ...prev,
                rules: prev.rules.map((r) => (r.id === rule.id ? rule : r)),
              }));
              void syncUpdateRule(rule);
            }}
            onDeleteRule={(ruleId) => {
              setDb((prev) => ({
                ...prev,
                rules: prev.rules.filter((r) => r.id !== ruleId),
              }));
              void syncDeleteRule(ruleId);
            }}
            onAddDeliverable={handleCreateDeliverable}
            onUpdateDeliverable={handleUpdateDeliverable}
            onDeleteDeliverable={handleDeleteDeliverable}
            onOpenAuditor={(delId, prefillDoc) => handleOpenAuditor(delId, prefillDoc)}
            onOpenVault={() => setActiveView('vault')}
            onShowToast={showToast}
          />
        )}
      </main>

      {/* Mobile Bottom 5-Icon Navigation Bar */}
      {!focusMode && (
        <nav
          aria-label="Điều hướng di động"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#E4E4E7] h-14 px-2 flex items-center justify-around"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                aria-label={item.label}
                className={`relative flex flex-col items-center justify-center p-2 cursor-pointer ${
                  item.isActive ? 'text-[#111111]' : 'text-[#71717A]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={item.isActive ? 1.85 : 1.5} />
                {item.isActive && (
                  <span className="w-1 h-1 bg-[#111111] rounded-full mt-1" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Right Slide-over Drawer (On-Demand Contextual Inspector) */}
      <SmartSidecar
        desktopOpen={drawerOpen}
        mobileOpen={drawerOpen}
        onCloseMobile={() => setDrawerOpen(false)}
        workspaceType={activeWorkspace.type}
        activeView={activeView}
        activeSpaceTab={activeSpaceTab}
        currentSpace={currentSpace}
        currentStakeholder={currentStakeholder}
        spaces={workspaceSpaces}
        allSpaces={db.spaces}
        stakeholders={workspaceStakeholders}
        rules={workspaceRules}
        spaceRules={
          currentSpace ? db.rules.filter((r) => r.space_id === currentSpace.id) : []
        }
        deliverables={workspaceDeliverables}
        spaceDeliverables={
          currentSpace ? db.deliverables.filter((d) => d.space_id === currentSpace.id) : []
        }
        auditSessions={workspaceAuditSessions}
        auditItems={db.audit_items}
        studyPacks={workspaceStudyPacks}
        selectedDoc={selectedSidecarDoc}
        selectedDocHighlightPage={sidecarDocPage}
        selectedDocQuery={sidecarDocQuery}
        documentChunks={db.document_chunks}
        selectedAuditDeliverableId={sidecarAuditDeliverableId}
        selectedCalendarDate={selectedCalendarDate}
        selectedDeliverableId={selectedDeliverableId}
        weeklyReviewOpen={weeklyReviewOpen}
        weeklyReviewReport={weeklyReviewReport}
        weeklyReviewLoading={weeklyReviewLoading}
        privacyMode={privacyMode}
        onSelectAuditDeliverableId={setSidecarAuditDeliverableId}
        onClearCalendarDate={() => {
          setSelectedCalendarDate(null);
          setDrawerOpen(false);
        }}
        onClearSelectedDeliverable={() => {
          setSelectedDeliverableId(null);
          if (!selectedCalendarDate) setDrawerOpen(false);
        }}
        onCloseWeeklyReview={() => {
          setWeeklyReviewOpen(false);
          setDrawerOpen(false);
        }}
        onRefreshWeeklyReview={handleTriggerWeeklyReview}
        onSelectDeliverable={handleSelectHomeDeliverable}
        onCreateDeliverable={handleCreateDeliverable}
        onUpdateDeliverable={handleUpdateDeliverable}
        onDeleteDeliverable={handleDeleteDeliverable}
        onClearSelectedDoc={() => {
          setSidecarDocId(null);
          setSidecarDocPage(null);
          setSidecarDocQuery('');
          setDrawerOpen(false);
        }}
        onDeleteDocument={handleDeleteDocument}
        onSendDocToAuditor={(doc) => {
          const matchDel = workspaceDeliverables.find((d) => d.space_id === doc.space_id);
          handleOpenAuditor(matchDel?.id, doc);
        }}
        onInsertRuleToNote={(ruleText) =>
          setPendingRuleInsert({ id: Date.now(), text: ruleText })
        }
        onOpenNotesTimer={() => setTimerTriggerCount((c) => c + 1)}
        onToggleManualCheck={handleToggleManualCheck}
        onOpenAuditor={handleOpenAuditor}
        onSelectSpace={(spId, tab) => {
          handleSelectSpace(spId, tab);
          setDrawerOpen(false);
        }}
        onOpenCapture={() => {
          setDrawerOpen(false);
          setCaptureOpen(true);
        }}
      />

      {/* Transient Action Toast */}
      {toastMessage && (
        <div className="fixed bottom-16 md:bottom-5 right-5 z-50 bg-[#111111] text-white text-xs px-4 py-2.5 rounded-lg border border-[#111111]">
          {toastMessage}
        </div>
      )}

      {/* Unified AI Inbox & Semantic Search Modal (Ctrl+K) */}
      {flags.aiCaptureModal && (
        <CaptureModal
          isOpen={captureOpen}
          launchRequest={captureLaunchRequest}
          workspaceId={activeWorkspace.id}
          workspaceType={activeWorkspace.type}
          workspaces={db.workspaces}
          spaces={workspaceSpaces}
          allSpaces={db.spaces}
          stakeholders={workspaceStakeholders}
          deliverables={workspaceDeliverables}
          documents={workspaceDocuments}
          allDocuments={db.documents}
          documentChunks={db.document_chunks}
          notes={workspaceNotes}
          allNotes={db.notes}
          onClose={() => setCaptureOpen(false)}
          onCommitCapture={handleCommitCapture}
          onQuickJump={(target) => {
            if (target.workspaceId && target.workspaceId !== activeWorkspace.id) {
              setActiveWorkspaceId(target.workspaceId);
            }
            if (target.docId) {
              setPreviewDocId(target.docId);
              setPreviewHighlightPage(target.highlightPage ?? null);
              handleSelectPreviewDoc(target.docId, target.highlightPage ?? null, '');
            }
            if (target.view === 'space' && target.spaceId) {
              handleSelectSpace(target.spaceId, target.tab || 'notes');
            } else if (target.view === 'repository') {
              setActiveView('repository');
            } else if (target.view === 'auditor') {
              setActiveView('auditor');
            }
          }}
        />
      )}

      {/* Settings & Feature Flags Drawer */}
      <SettingsDrawer
        isOpen={settingsDrawerOpen}
        onClose={() => setSettingsDrawerOpen(false)}
        onShowToast={showToast}
        onClearSampleData={handleClearSampleData}
        onFactoryReset={handleFactoryReset}
        onOpenCalendarSync={() => setCalendarSyncModalOpen(true)}
        calendarSyncConnected={calendarSyncConnected}
      />

      {/* Two-Way Calendar Sync Modal */}
      {flags.enable_calendar_sync && (
        <CalendarSyncModal
          isOpen={calendarSyncModalOpen}
          settings={calendarSyncSettings}
          isConnected={calendarSyncConnected}
          isSyncing={calendarSyncBusy}
          syncError={calendarSyncError}
          diagnosticLog={calendarSyncLog}
          spaces={db.spaces}
          workspaces={db.workspaces}
          activeWorkspaceId={activeWorkspace.id}
          onClose={() => setCalendarSyncModalOpen(false)}
          onConnectGoogle={handleConnectGoogleCalendar}
          onDisconnectGoogle={handleDisconnectGoogleCalendar}
          onSyncNow={() => runCalendarSyncPass({ manual: true })}
          onForceFullPull={() => runCalendarSyncPass({ manual: true, forceFullPull: true })}
          onReclassifySynced={handleReclassifySyncedCalendarItems}
          onFetchCalendars={handleFetchGoogleCalendars}
          onUpdateSettings={handleUpdateCalendarSettings}
          onRegenerateFeedToken={handleRegenerateCalendarFeedToken}
          onDownloadLocalIcs={handleDownloadScopedIcs}
          onShowToast={showToast}
        />
      )}

      {/* New Course / Project Modal */}
      {showNewSpaceModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-[#111111]/25"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowNewSpaceModal(false);
          }}
        >
          <form
            onSubmit={handleCreateSpace}
            className="w-full max-w-md bg-white border border-[#111111] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h3 className="text-sm font-bold text-[#111111]">
                {isWork ? 'Tạo Dự án / Khách hàng mới' : 'Thêm Môn học mới'}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewSpaceModal(false)}
                className="text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#71717A] mb-1">
                  {isWork ? 'Mã dự án (viết tắt)' : 'Mã môn học'}
                </label>
                <input
                  type="text"
                  value={newSpaceCode}
                  onChange={(e) => setNewSpaceCode(e.target.value)}
                  placeholder={isWork ? 'VD: ACME-2026' : 'VD: MKT305'}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#F9F9F9] border border-[#E4E4E7] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#71717A] mb-1">
                  {isWork ? 'Tên dự án / Khách hàng *' : 'Tên môn học *'}
                </label>
                <input
                  type="text"
                  required
                  value={newSpaceName}
                  onChange={(e) => setNewSpaceName(e.target.value)}
                  placeholder={
                    isWork ? 'VD: Chiến dịch Thương hiệu Q1' : 'VD: Quản trị Marketing Số'
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F9F9F9] border border-[#E4E4E7] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#71717A] mb-1">
                  {isWork ? 'Phòng ban / Đối tác' : 'Học kỳ / Số tín chỉ'}
                </label>
                <input
                  type="text"
                  value={newSpaceSubtitle}
                  onChange={(e) => setNewSpaceSubtitle(e.target.value)}
                  placeholder={
                    isWork ? 'VD: Khách hàng Acme · Nội bộ' : 'VD: HK1 2026–2027 · 3 Tín chỉ'
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F9F9F9] border border-[#E4E4E7] rounded-md"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4E4E7]">
              <button
                type="button"
                onClick={() => setShowNewSpaceModal(false)}
                className="px-3.5 py-2 text-xs text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#111111] hover:bg-[#27272A] text-white rounded-md cursor-pointer"
              >
                Tạo không gian
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
