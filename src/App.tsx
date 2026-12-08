import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CalendarClock,
  Clock,
  Eye,
  EyeOff,
  FolderKanban,
  FolderOpen,
  GraduationCap,
  Lock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditItem,
  AuditSession,
  DatabaseState,
  Deliverable,
  DocumentChunk,
  DocumentItem,
  ManualChecklistEntry,
  NoteItem,
  Space,
  Stakeholder,
  StudyPack,
  WorkspaceType,
} from './types/schema';
import {
  bootstrapDatabaseFromSupabase,
  generateId,
  loadDatabase,
  resetDatabaseToSeed,
  saveDatabase,
  syncCreateAuditSession,
  syncCreateDeliverable,
  syncCreateDeliverablesBatch,
  syncCreateDocument,
  syncCreateNote,
  syncCreateRawCapture,
  syncCreateRule,
  syncCreateRulesBatch,
  syncCreateSpace,
  syncCreateStakeholder,
  syncCreateStudyPack,
  syncDeleteDeliverable,
  syncDeleteDocument,
  syncDeleteNote,
  syncDeleteRule,
  syncDeleteStakeholder,
  syncDeleteStudyPack,
  syncUpdateAuditSessionChecklist,
  syncUpdateDeliverable,
  syncUpdateNoteDebounced,
  syncUpdateRule,
  syncUpdateSpace,
  syncUpdateStakeholder,
  syncUpdateStudyPack,
} from './services/storage';
import { getDeadlineUrgency, isDeliverableDone } from './utils/format';
import { TodayView } from './components/TodayView';
import { DocumentRepository } from './components/DocumentRepository';
import { SpaceWorkspace, type SpaceTabKey } from './components/SpaceWorkspace';
import { CaptureModal } from './components/CaptureModal';
import { AuditorView } from './components/AuditorView';
import { SmartSidecar, type SidecarMainView } from './components/SmartSidecar';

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

  // 3-Pane Spatial Desk toggles
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidecarOpen, setSidecarOpen] = useState(true);
  const [mobileSidecarOpen, setMobileSidecarOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals & Auditor launch states
  const [captureOpen, setCaptureOpen] = useState(false);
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

  // Cross-pane triggers from SmartSidecar -> NotesTab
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

  // Tick every 60s so 24h/48h deadline indicators remain accurate in real time
  const [clockTick, setClockTick] = useState(() => Date.now());

  useEffect(() => {
    saveDatabase(db);
  }, [db]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockTick(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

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
    }, 3000);
  }, []);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K, Ctrl+\, Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCaptureOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (e.key === 'Escape') {
        setCaptureOpen(false);
        setShowNewSpaceModal(false);
        setMobileSidecarOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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

  // 48h Deadline Indicator Map per Space (shows subtle dot ONLY when a space has deadline <= 48h)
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

  // Live Session Cockpit: Most urgent deliverable within 24h (or nearest open deliverable)
  const cockpitDeliverable = useMemo(() => {
    const open = [...workspaceDeliverables]
      .filter((d) => !isDeliverableDone(d.pipeline_stage))
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
    if (open.length === 0) return null;
    const nearest = open[0];
    const diffHours = (new Date(nearest.due_at).getTime() - clockTick) / (1000 * 60 * 60);
    const space = workspaceSpaces.find((s) => s.id === nearest.space_id) || null;
    return {
      deliverable: nearest,
      space,
      isWithin24h: diffHours <= 24,
      urgency: getDeadlineUrgency(nearest.due_at, false),
    };
  }, [workspaceDeliverables, workspaceSpaces, clockTick]);

  const selectedSidecarDoc = useMemo(
    () => (sidecarDocId ? db.documents.find((d) => d.id === sidecarDocId) || null : null),
    [db.documents, sidecarDocId]
  );

  const openDeliverableCount = useMemo(
    () => workspaceDeliverables.filter((d) => !isDeliverableDone(d.pipeline_stage)).length,
    [workspaceDeliverables]
  );

  const isWork = activeWorkspace.type === 'work';
  const accentActiveBtn = isWork
    ? 'bg-[#1B4332] text-white border-[#1B4332]'
    : 'bg-[#1E3A5F] text-white border-[#1E3A5F]';

  const breadcrumbText = useMemo(() => {
    const wsLabel = isWork ? 'My Work Mode' : 'Study Mode';
    if (activeView === 'today') return `${wsLabel} / Hôm nay`;
    if (activeView === 'repository') return `${wsLabel} / Kho tài liệu tổng`;
    if (activeView === 'auditor') return `${wsLabel} / AI Kiểm duyệt`;
    if (activeView === 'contacts') return `${wsLabel} / Danh bạ & Quy ước`;
    if (activeView === 'space' && currentSpace) {
      return `${wsLabel} / ${currentSpace.code}`;
    }
    return wsLabel;
  }, [isWork, activeView, currentSpace]);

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
    setMobileMenuOpen(false);
  };

  const handleSelectSpace = (spaceId: string, tab: SpaceTabKey = 'notes') => {
    const targetSpace = db.spaces.find((s) => s.id === spaceId);
    if (targetSpace && targetSpace.workspace_id !== activeWorkspace.id) {
      setActiveWorkspaceId(targetSpace.workspace_id);
    }
    setActiveSpaceId(spaceId);
    setActiveSpaceTab(tab);
    setActiveView('space');
    setMobileMenuOpen(false);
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
    setMobileMenuOpen(false);
  };

  const handleSelectPreviewDoc = useCallback(
    (docId: string | null, page: number | null, query: string) => {
      setSidecarDocId(docId);
      setSidecarDocPage(page);
      setSidecarDocQuery(query);
      if (docId) {
        if (!focusMode) setSidecarOpen(true);
        if (window.innerWidth < 1280) {
          setMobileSidecarOpen(true);
        }
      }
    },
    [focusMode]
  );

  const handleSelectDeliverableForSidecar = useCallback(
    (deliverableId: string) => {
      setSidecarAuditDeliverableId(deliverableId);
      if (!focusMode) setSidecarOpen(true);
      if (window.innerWidth < 1280) {
        setMobileSidecarOpen(true);
      }
    },
    [focusMode]
  );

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

  const handleUpdateDeliverable = (del: Deliverable) => {
    setDb((prev) => ({
      ...prev,
      deliverables: prev.deliverables.map((d) => (d.id === del.id ? del : d)),
    }));
    void syncUpdateDeliverable(del);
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
    updatedDeliverableRows.forEach((d) => {
      void syncUpdateDeliverable(d);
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
    const nextStage = isWork ? 'Đã qua AI QA' : 'Đã qua AI Audit';
    const existing = db.deliverables.find((d) => d.id === deliverableId);
    if (existing) {
      void syncUpdateDeliverable({ ...existing, pipeline_stage: nextStage });
    }
    setDb((prev) => ({
      ...prev,
      deliverables: prev.deliverables.map((d) =>
        d.id === deliverableId ? { ...d, pipeline_stage: nextStage } : d
      ),
    }));
    showToast(`Đã cập nhật trạng thái đầu việc sang "${nextStage}".`);
  };

  const desktopSidebarVisible = !sidebarCollapsed && !focusMode && !privacyMode;
  const desktopSidecarVisible = sidecarOpen && !focusMode;

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#F0EEE8] text-[#18181B]">
      {/* Brand Row (mobile drawer close + brand) */}
      <div className="h-12 px-3.5 border-b border-[#E2DFD7] flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveView('today');
            setMobileMenuOpen(false);
          }}
          className="text-xs font-semibold tracking-tight text-[#18181B] whitespace-nowrap cursor-pointer"
        >
          Academic &amp; Work OS
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Đóng thanh điều hướng"
          className="lg:hidden p-1 text-[#57534E] hover:text-[#18181B]"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Sharp Flat Segmented Control: Study Mode <-> My Work Mode */}
      <div className="p-2.5 border-b border-[#E2DFD7]">
        <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-[#E2DFD7]/70 rounded">
          <button
            type="button"
            onClick={() => handleSwitchWorkspace('study')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-semibold rounded-[3px] transition-colors cursor-pointer whitespace-nowrap ${
              !isWork
                ? 'bg-[#1E3A5F] text-white'
                : 'text-[#57534E] hover:text-[#18181B]'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            Study Mode
          </button>
          <button
            type="button"
            onClick={() => handleSwitchWorkspace('work')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-semibold rounded-[3px] transition-colors cursor-pointer whitespace-nowrap ${
              isWork
                ? 'bg-[#1B4332] text-white'
                : 'text-[#57534E] hover:text-[#18181B]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            My Work
          </button>
        </div>
      </div>

      {/* Primary Scrollable Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {/* Today Runway Link */}
        <div>
          <button
            type="button"
            onClick={() => {
              setActiveView('today');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              activeView === 'today'
                ? 'bg-white text-[#18181B] border border-[#E2DFD7]'
                : 'text-[#57534E] hover:text-[#18181B] hover:bg-[#E2DFD7]/45 border border-transparent'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <CalendarClock className="w-3.5 h-3.5" strokeWidth={1.5} />
              Hôm nay
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#8A857C]">
              {openDeliverableCount}
            </span>
          </button>
        </div>

        {/* Compact Spaces List with 48h Deadline Indicator Dot */}
        <div className="space-y-1">
          <div className="px-2.5 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
              {isWork ? 'Dự án / Khách hàng' : 'Học tập · Môn học'}
            </span>
            <button
              type="button"
              onClick={() => setShowNewSpaceModal(true)}
              title={isWork ? 'Thêm dự án mới' : 'Thêm môn học mới'}
              className="inline-flex items-center gap-0.5 text-[11px] text-[#57534E] hover:text-[#18181B] cursor-pointer"
            >
              <Plus className="w-3 h-3" strokeWidth={1.5} />
              <span>Thêm</span>
            </button>
          </div>

          <div className="space-y-0.5">
            {workspaceSpaces.map((sp) => {
              const isSelected = activeView === 'space' && currentSpace?.id === sp.id;
              const deadlineAlert = spaceDeadlineStatusMap.get(sp.id);
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => handleSelectSpace(sp.id, 'notes')}
                  className={`w-full text-left px-2.5 py-1.5 rounded transition-colors flex items-center gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-white text-[#18181B] border border-[#E2DFD7]'
                      : 'text-[#57534E] hover:text-[#18181B] hover:bg-[#E2DFD7]/45 border border-transparent'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#8A857C]" strokeWidth={1.5} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-medium truncate">{sp.name}</span>
                      {deadlineAlert && (
                        <span
                          title={
                            deadlineAlert === 'critical'
                              ? 'Có đầu việc đến hạn trong 24 giờ hoặc quá hạn'
                              : 'Có đầu việc đến hạn trong 48 giờ tới'
                          }
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            deadlineAlert === 'critical' ? 'bg-[#B42318]' : 'bg-[#B54708]'
                          }`}
                        />
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-[#8A857C]">{sp.code}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Bottom Utilities Group */}
      <div className="px-2.5 py-2.5 border-t border-[#E2DFD7] space-y-0.5 shrink-0">
        <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
          Tiện ích
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveView('repository');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
            activeView === 'repository'
              ? 'bg-white text-[#18181B] border border-[#E2DFD7]'
              : 'text-[#57534E] hover:text-[#18181B] hover:bg-[#E2DFD7]/45 border border-transparent'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <FolderKanban className="w-3.5 h-3.5" strokeWidth={1.5} />
            Kho tài liệu tổng
          </span>
          <span className="font-mono tabular-nums text-[11px] text-[#8A857C]">
            {workspaceDocuments.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenAuditor(workspaceDeliverables[0]?.id)}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
            activeView === 'auditor'
              ? 'bg-white text-[#18181B] border border-[#E2DFD7]'
              : 'text-[#57534E] hover:text-[#18181B] hover:bg-[#E2DFD7]/45 border border-transparent'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
            AI Kiểm duyệt
          </span>
          <span className="font-mono tabular-nums text-[11px] text-[#8A857C]">
            {workspaceAuditSessions.length}
          </span>
        </button>

        {isWork && (
          <button
            type="button"
            onClick={() => {
              setActiveView('contacts');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
              activeView === 'contacts'
                ? 'bg-white text-[#18181B] border border-[#E2DFD7]'
                : 'text-[#57534E] hover:text-[#18181B] hover:bg-[#E2DFD7]/45 border border-transparent'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Users className="w-3.5 h-3.5" strokeWidth={1.5} />
              Danh bạ &amp; Quy ước
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#8A857C]">
              {workspaceStakeholders.length}
            </span>
          </button>
        )}

        <div className="pt-1.5 mt-1.5 border-t border-[#E2DFD7]">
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
              showToast('Đã khôi phục toàn bộ dữ liệu mẫu ban đầu.');
            }}
            className="w-full inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-[#8A857C] hover:text-[#18181B] rounded transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
            Khôi phục dữ liệu mẫu
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#F7F6F2] text-[#18181B]">
      {/* Top Context Bar — Fixed h-12 (48px), 1px solid #E2DFD7 */}
      <header className="h-12 shrink-0 bg-[#F7F6F2] border-b border-[#E2DFD7] px-3 sm:px-4 flex items-center justify-between gap-3 z-30">
        {/* Left: Sidebar Toggle + Breadcrumb + Workspace Mode Marker */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Mở thanh điều hướng"
            className="lg:hidden p-1.5 text-[#57534E] hover:text-[#18181B] rounded cursor-pointer"
          >
            <Menu className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() => {
              if (focusMode) {
                setFocusMode(false);
                setSidebarCollapsed(false);
              } else {
                setSidebarCollapsed((v) => !v);
              }
            }}
            title={desktopSidebarVisible ? 'Thu gọn thanh điều hướng' : 'Mở thanh điều hướng'}
            className="hidden lg:inline-flex p-1.5 text-[#57534E] hover:text-[#18181B] hover:bg-[#F0EEE8] rounded cursor-pointer"
          >
            {desktopSidebarVisible ? (
              <PanelLeftClose className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <PanelLeftOpen className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <span className="text-xs font-medium text-[#57534E] truncate max-w-[160px] sm:max-w-[220px]">
            {breadcrumbText}
          </span>

          {isWork ? (
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold tracking-[0.04em] text-[#1B4332] bg-white border border-[#1B4332]/35 rounded-sm whitespace-nowrap">
              <Lock className="w-2.5 h-2.5" strokeWidth={1.75} />
              RIÊNG TƯ · KHÓA CHIA SẺ
            </span>
          ) : (
            <span className="hidden md:inline-block text-[10px] font-mono font-semibold tracking-[0.06em] text-[#1E3A5F] whitespace-nowrap">
              HỌC TẬP
            </span>
          )}
        </div>

        {/* Center: Subtle Omni-Bar (Ctrl+K trigger) */}
        <button
          type="button"
          onClick={() => setCaptureOpen(true)}
          className="flex-1 max-w-md h-8 px-3 bg-white border border-[#E2DFD7] hover:border-[#B8B3A8] rounded flex items-center justify-between gap-2 text-xs text-[#8A857C] hover:text-[#18181B] transition-colors cursor-pointer min-w-0"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Search className="w-3.5 h-3.5 shrink-0 text-[#8A857C]" strokeWidth={1.5} />
            <span className="truncate">
              Tìm tài liệu, quy tắc hoặc dán tin nhắn Zalo...
            </span>
          </span>
          <kbd className="hidden sm:inline-block font-mono text-[10px] text-[#57534E] bg-[#F7F6F2] border border-[#E2DFD7] px-1.5 py-0.5 rounded shrink-0">
            Ctrl K
          </kbd>
        </button>

        {/* Right: Live Session Cockpit (24h urgency) + 3 Hairline Toggle Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {cockpitDeliverable && !focusMode && (
            <button
              type="button"
              onClick={() => {
                handleSelectSpace(cockpitDeliverable.deliverable.space_id, 'deliverables');
                handleSelectDeliverableForSidecar(cockpitDeliverable.deliverable.id);
              }}
              title={`Mở nhanh: ${cockpitDeliverable.deliverable.title}`}
              className={`hidden 2xl:inline-flex items-center gap-1.5 h-8 px-2.5 text-[11px] bg-white border border-[#E2DFD7] hover:border-[#B8B3A8] rounded transition-colors cursor-pointer max-w-[240px] ${
                privacyMode && (cockpitDeliverable.deliverable.is_sensitive || isWork)
                  ? 'privacy-blur'
                  : ''
              }`}
            >
              <Clock
                className={`w-3 h-3 shrink-0 ${
                  cockpitDeliverable.isWithin24h ? 'text-[#B42318]' : 'text-[#8A857C]'
                }`}
                strokeWidth={1.5}
              />
              <span className="font-mono font-semibold text-[#18181B] shrink-0">
                {cockpitDeliverable.space?.code || 'TASK'}
              </span>
              <span className="truncate text-[#57534E]">
                {cockpitDeliverable.deliverable.title}
              </span>
              <span
                className={`font-mono tabular-nums shrink-0 ${
                  cockpitDeliverable.urgency.tone === 'error'
                    ? 'text-[#B42318] font-medium'
                    : cockpitDeliverable.urgency.tone === 'warning'
                      ? 'text-[#B54708] font-medium'
                      : 'text-[#8A857C]'
                }`}
              >
                {cockpitDeliverable.urgency.label}
              </span>
            </button>
          )}

          {/* Toggle 1: Focus Mode */}
          <button
            type="button"
            onClick={() => setFocusMode((v) => !v)}
            title="Focus Mode: Ẩn cả thanh điều hướng và ngăn phụ để tập trung tuyệt đối (Ctrl+\)"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              focusMode
                ? accentActiveBtn
                : 'bg-white text-[#57534E] hover:text-[#18181B] border-[#E2DFD7]'
            }`}
          >
            <PanelLeftClose className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="hidden lg:inline">Focus Mode</span>
          </button>

          {/* Toggle 2: Chống nhìn trộm (Privacy Mode) */}
          <button
            type="button"
            onClick={() => setPrivacyMode((v) => !v)}
            title="Chống nhìn trộm: Ẩn thanh điều hướng và làm mờ thông tin nhạy cảm / Work Mode"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              privacyMode
                ? accentActiveBtn
                : 'bg-white text-[#57534E] hover:text-[#18181B] border-[#E2DFD7]'
            }`}
          >
            {privacyMode ? (
              <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            <span className="hidden lg:inline">Chống nhìn trộm</span>
          </button>

          {/* Toggle 3: Ngăn phụ (Smart Right Sidecar) */}
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 1280) {
                setMobileSidecarOpen((v) => !v);
              } else {
                if (focusMode) setFocusMode(false);
                setSidecarOpen((v) => !v);
              }
            }}
            title="Bật / tắt Ngăn phụ ngữ cảnh"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
              desktopSidecarVisible || mobileSidecarOpen
                ? accentActiveBtn
                : 'bg-white text-[#57534E] hover:text-[#18181B] border-[#E2DFD7]'
            }`}
          >
            {desktopSidecarVisible ? (
              <PanelRightClose className="w-3.5 h-3.5" strokeWidth={1.5} />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            <span className="hidden sm:inline">Ngăn phụ</span>
          </button>
        </div>
      </header>

      {/* Quiet Privacy Mode Banner (only when active) */}
      {privacyMode && (
        <div className="shrink-0 px-4 py-1.5 bg-[#1B4332] text-white text-xs flex items-center justify-between gap-4">
          <span>
            Chế độ Chống nhìn trộm đang bật: Thanh điều hướng và dữ liệu nhạy cảm (Work Mode) đã được ẩn hoặc làm mờ.
          </span>
          <button
            type="button"
            onClick={() => setPrivacyMode(false)}
            className="underline whitespace-nowrap cursor-pointer"
          >
            Tắt
          </button>
        </div>
      )}

      {/* 3-Pane Spatial Desk Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Pane 1: Left Sidebar (w-[232px], #F0EEE8) */}
        {desktopSidebarVisible && (
          <aside className="hidden lg:block w-[232px] shrink-0 h-full border-r border-[#E2DFD7]">
            {sidebarContent}
          </aside>
        )}

        {/* Mobile Slide-In Left Sidebar Drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden bg-[#18181B]/25"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMobileMenuOpen(false);
            }}
          >
            <aside className="w-[248px] h-full border-r border-[#E2DFD7]">
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Pane 2: Center Workspace Canvas (#F7F6F2, independent scroll) */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto bg-[#F7F6F2]">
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
              onOpenCapture={() => setCaptureOpen(true)}
              onSelectSpace={handleSelectSpace}
              onOpenAuditor={(delId) => handleOpenAuditor(delId)}
              onOpenRepository={() => setActiveView('repository')}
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
            />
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
              onAddDeliverable={(del) => {
                setDb((prev) => ({
                  ...prev,
                  deliverables: [del, ...prev.deliverables],
                }));
                void syncCreateDeliverable(del);
                showToast(`Đã tạo đầu việc "${del.title}".`);
              }}
              onUpdateDeliverable={handleUpdateDeliverable}
              onDeleteDeliverable={(delId) => {
                setDb((prev) => ({
                  ...prev,
                  deliverables: prev.deliverables.filter((d) => d.id !== delId),
                }));
                void syncDeleteDeliverable(delId);
              }}
              onOpenAuditor={(delId, prefillDoc) => handleOpenAuditor(delId, prefillDoc)}
            />
          )}
        </main>

        {/* Pane 3: Smart Right Sidecar (Desktop w-[340px] + Mobile Bottom Sheet) */}
        <SmartSidecar
          desktopOpen={desktopSidecarVisible}
          mobileOpen={mobileSidecarOpen}
          onCloseMobile={() => setMobileSidecarOpen(false)}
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
          privacyMode={privacyMode}
          onSelectAuditDeliverableId={setSidecarAuditDeliverableId}
          onClearSelectedDoc={() => {
            setSidecarDocId(null);
            setSidecarDocPage(null);
            setSidecarDocQuery('');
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
          onSelectSpace={handleSelectSpace}
          onOpenCapture={() => setCaptureOpen(true)}
        />
      </div>

      {/* Transient Action Toast */}
      {toastMessage && (
        <div className="fixed bottom-4 right-4 z-50 bg-[#18181B] text-white text-xs px-3.5 py-2 rounded border border-[#18181B]">
          {toastMessage}
        </div>
      )}

      {/* Unified AI Inbox & Semantic Search Modal (Ctrl+K) */}
      <CaptureModal
        isOpen={captureOpen}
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

      {/* New Course / Project Modal */}
      {showNewSpaceModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-[#18181B]/25"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowNewSpaceModal(false);
          }}
        >
          <form
            onSubmit={handleCreateSpace}
            className="w-full max-w-md bg-white border border-[#E2DFD7] rounded-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-3">
              <h3 className="text-sm font-semibold text-[#18181B]">
                {isWork ? 'Tạo Dự án / Khách hàng mới' : 'Thêm Môn học mới'}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewSpaceModal(false)}
                className="text-[#57534E] hover:text-[#18181B] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#57534E] mb-1">
                  {isWork ? 'Mã dự án (viết tắt)' : 'Mã môn học'}
                </label>
                <input
                  type="text"
                  value={newSpaceCode}
                  onChange={(e) => setNewSpaceCode(e.target.value)}
                  placeholder={isWork ? 'VD: ACME-2026' : 'VD: MKT305'}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#F7F6F2] border border-[#E2DFD7] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#57534E] mb-1">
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
                  className="w-full px-3 py-2 text-sm bg-[#F7F6F2] border border-[#E2DFD7] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#57534E] mb-1">
                  {isWork ? 'Phòng ban / Đối tác' : 'Học kỳ / Số tín chỉ'}
                </label>
                <input
                  type="text"
                  value={newSpaceSubtitle}
                  onChange={(e) => setNewSpaceSubtitle(e.target.value)}
                  placeholder={
                    isWork ? 'VD: Khách hàng Acme · Nội bộ' : 'VD: HK1 2026–2027 · 3 Tín chỉ'
                  }
                  className="w-full px-3 py-2 text-sm bg-[#F7F6F2] border border-[#E2DFD7] rounded-md"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2DFD7]">
              <button
                type="button"
                onClick={() => setShowNewSpaceModal(false)}
                className="px-3.5 py-2 text-xs text-[#57534E] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className={`px-4 py-2 text-xs font-medium text-white rounded-md cursor-pointer ${
                  isWork
                    ? 'bg-[#1B4332] hover:bg-[#133124]'
                    : 'bg-[#1E3A5F] hover:bg-[#162C49]'
                }`}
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
