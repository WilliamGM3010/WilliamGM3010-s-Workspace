import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CalendarClock,
  Eye,
  EyeOff,
  FolderKanban,
  FolderOpen,
  GraduationCap,
  Lock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditItem,
  AuditSession,
  DatabaseState,
  Deliverable,
  DocumentItem,
  NoteItem,
  Space,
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
  syncDeleteDeliverable,
  syncDeleteDocument,
  syncDeleteNote,
  syncDeleteRule,
  syncUpdateDeliverable,
  syncUpdateNoteDebounced,
  syncUpdateRule,
  syncUpdateSpace,
} from './services/storage';
import { TodayView } from './components/TodayView';
import { DocumentRepository } from './components/DocumentRepository';
import { SpaceWorkspace, type SpaceTabKey } from './components/SpaceWorkspace';
import { CaptureModal } from './components/CaptureModal';
import { AuditorView } from './components/AuditorView';

type MainView = 'today' | 'repository' | 'auditor' | 'space';

export default function App() {
  const [db, setDb] = useState<DatabaseState>(() => loadDatabase());
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(
    () => loadDatabase().workspaces.find((w) => w.type === 'study')?.id || loadDatabase().workspaces[0]?.id || ''
  );
  const [activeView, setActiveView] = useState<MainView>('today');
  const [activeSpaceId, setActiveSpaceId] = useState<string>(
    () => loadDatabase().spaces[0]?.id || ''
  );
  const [activeSpaceTab, setActiveSpaceTab] = useState<SpaceTabKey>('notes');

  const [focusMode, setFocusMode] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [auditorDeliverableId, setAuditorDeliverableId] = useState<string | undefined>(
    undefined
  );
  const [auditorPrefillDoc, setAuditorPrefillDoc] = useState<DocumentItem | null>(null);

  // Create new Space modal
  const [showNewSpaceModal, setShowNewSpaceModal] = useState(false);
  const [newSpaceCode, setNewSpaceCode] = useState('');
  const [newSpaceName, setNewSpaceName] = useState('');
  const [newSpaceSubtitle, setNewSpaceSubtitle] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    saveDatabase(db);
  }, [db]);

  // Hydrate from Supabase if configured (automatically seeds once when workspaces is empty; falls back to localStorage on error)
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

  // Global keyboard shortcuts: Ctrl+K / Cmd+K, Escape, Ctrl+\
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
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const activeWorkspace = useMemo(
    () =>
      db.workspaces.find((w) => w.id === activeWorkspaceId) || db.workspaces[0],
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

  const workspaceDocuments = useMemo(
    () => db.documents.filter((d) => d.workspace_id === activeWorkspace.id),
    [db.documents, activeWorkspace.id]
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

  const handleSwitchWorkspace = (type: WorkspaceType) => {
    const target = db.workspaces.find((w) => w.type === type);
    if (!target) return;
    setActiveWorkspaceId(target.id);
    const firstSpace = db.spaces.find((s) => s.workspace_id === target.id);
    if (firstSpace) setActiveSpaceId(firstSpace.id);
    setActiveView('today');
    setAuditorDeliverableId(undefined);
    setAuditorPrefillDoc(null);
    setMobileMenuOpen(false);
  };

  const handleSelectSpace = (spaceId: string, tab: SpaceTabKey = 'notes') => {
    setActiveSpaceId(spaceId);
    setActiveSpaceTab(tab);
    setActiveView('space');
    setMobileMenuOpen(false);
  };

  const handleOpenAuditor = (deliverableId?: string, prefillDoc?: DocumentItem) => {
    setAuditorDeliverableId(deliverableId);
    setAuditorPrefillDoc(prefillDoc || null);
    setActiveView('auditor');
    setMobileMenuOpen(false);
  };

  const handleCreateSpace = (e: FormEvent) => {
    e.preventDefault();
    if (!newSpaceName.trim()) return;
    const isWork = activeWorkspace.type === 'work';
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

  const handleCommitCapture = (payload: {
    rawText: string;
    rules: AtomicRule[];
    deliverables: Deliverable[];
    deadlineUpdates: Array<{ deliverableId: string; newDueAt: string }>;
    targetSpaceId?: string;
  }) => {
    const rawCaptureRecord = {
      id: generateId('cap'),
      user_id: activeWorkspace.owner_id,
      source_text: payload.rawText,
      created_at: new Date().toISOString(),
    };

    const updatedDeliverableRows: Deliverable[] = [];

    setDb((prev) => {
      const updatedDeliverables = prev.deliverables.map((d) => {
        const upd = payload.deadlineUpdates.find((u) => u.deliverableId === d.id);
        if (upd) {
          const next = { ...d, due_at: upd.newDueAt };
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
        payload.deliverables.length > 0 ? 'deliverables' : 'rules'
      );
    }
  };

  const handleSaveAuditSession = (session: AuditSession, items: AuditItem[]) => {
    setDb((prev) => ({
      ...prev,
      audit_sessions: [session, ...prev.audit_sessions],
      audit_items: [...items, ...prev.audit_items],
    }));
    // Zero Retention: only structured audit_sessions & audit_items are persisted to Supabase
    void syncCreateAuditSession(session, items);
    showToast(`Hoàn tất kiểm duyệt v${session.version_number} — Điểm sẵn sàng ${session.readiness_score}%.`);
  };

  const handleToggleManualCheck = (sessionId: string, ruleId: string) => {
    setDb((prev) => ({
      ...prev,
      audit_sessions: prev.audit_sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const exists = s.manual_checked_ids.includes(ruleId);
        return {
          ...s,
          manual_checked_ids: exists
            ? s.manual_checked_ids.filter((id) => id !== ruleId)
            : [...s.manual_checked_ids, ruleId],
        };
      }),
    }));
  };

  const handleMarkDeliverableAudited = (deliverableId: string) => {
    const nextStage =
      activeWorkspace.type === 'work' ? 'Đã qua AI QA' : 'Đã qua AI Audit';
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

  const isWork = activeWorkspace.type === 'work';
  const sidebarHidden = focusMode || privacyMode;

  const breadcrumbText = useMemo(() => {
    const wsLabel = isWork ? 'My Work Mode' : 'Study Mode';
    if (activeView === 'today') return `${wsLabel} / Hôm nay`;
    if (activeView === 'repository') return `${wsLabel} / Kho tài liệu`;
    if (activeView === 'auditor') return `${wsLabel} / AI Kiểm duyệt`;
    if (activeView === 'space' && currentSpace) {
      return `${wsLabel} / ${currentSpace.code} · ${currentSpace.name}`;
    }
    return wsLabel;
  }, [isWork, activeView, currentSpace]);

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#EFECE6]/70 border-r border-[#E2DFD7]">
      {/* Brand Header */}
      <div className="px-4 h-14 border-b border-[#E2DFD7] flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveView('today');
            setMobileMenuOpen(false);
          }}
          className="text-sm font-semibold tracking-tight text-[#1A1A1A] whitespace-nowrap cursor-pointer"
        >
          Academic &amp; Work OS
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Đóng thanh điều hướng"
          className="lg:hidden p-1 text-[#5C5A54] hover:text-[#1A1A1A]"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Workspace Switcher: Study Mode <-> My Work Mode */}
      <div className="p-3 border-b border-[#E2DFD7] space-y-2">
        <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#E2DFD7]/60 rounded-md">
          <button
            type="button"
            onClick={() => handleSwitchWorkspace('study')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              !isWork
                ? 'bg-white text-[#1E3A5F]'
                : 'text-[#5C5A54] hover:text-[#1A1A1A]'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            Study Mode
          </button>
          <button
            type="button"
            onClick={() => handleSwitchWorkspace('work')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              isWork
                ? 'bg-white text-[#1B4332]'
                : 'text-[#5C5A54] hover:text-[#1A1A1A]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            My Work
          </button>
        </div>

        {isWork && (
          <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-[#1B4332]">
            <Lock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
            <span className="truncate">Riêng tư tuyệt đối · Khóa chia sẻ</span>
          </div>
        )}
      </div>

      {/* Core Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-6">
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => {
              setActiveView('today');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              activeView === 'today'
                ? 'bg-white text-[#1A1A1A] border border-[#E2DFD7]'
                : 'text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <CalendarClock className="w-4 h-4" strokeWidth={1.5} />
              Hôm nay
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#5C5A54]">
              {
                workspaceDeliverables.filter(
                  (d) =>
                    d.pipeline_stage !== 'Đã hoàn thành nộp bài' &&
                    d.pipeline_stage !== 'Đã nghiệm thu (Approved)'
                ).length
              }
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('repository');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              activeView === 'repository'
                ? 'bg-white text-[#1A1A1A] border border-[#E2DFD7]'
                : 'text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <FolderKanban className="w-4 h-4" strokeWidth={1.5} />
              Kho tài liệu
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#5C5A54]">
              {workspaceDocuments.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenAuditor(workspaceDeliverables[0]?.id)}
            className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              activeView === 'auditor'
                ? 'bg-white text-[#1A1A1A] border border-[#E2DFD7]'
                : 'text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
              AI Kiểm duyệt
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#5C5A54]">
              {workspaceAuditSessions.length}
            </span>
          </button>
        </div>

        {/* Spaces Tree (Courses or Projects) */}
        <div className="space-y-1.5">
          <div className="px-2.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#5C5A54]">
              {isWork ? 'Dự án / Khách hàng' : 'Môn học'}
            </span>
            <button
              type="button"
              onClick={() => setShowNewSpaceModal(true)}
              aria-label={isWork ? 'Thêm dự án mới' : 'Thêm môn học mới'}
              className="p-0.5 text-[#5C5A54] hover:text-[#1A1A1A] rounded cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="space-y-0.5">
            {workspaceSpaces.map((sp) => {
              const isSelected = activeView === 'space' && currentSpace?.id === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => handleSelectSpace(sp.id, 'notes')}
                  className={`w-full text-left px-2.5 py-2 rounded-md transition-colors flex items-center gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-white text-[#1A1A1A] border border-[#E2DFD7]'
                      : 'text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6]'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">{sp.name}</div>
                    <div className="text-[11px] font-mono text-[#5C5A54]">{sp.code}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Quiet Footer Action */}
      <div className="p-3 border-t border-[#E2DFD7]">
        <button
          type="button"
          onClick={() => {
            const fresh = resetDatabaseToSeed();
            setDb(fresh);
            setActiveWorkspaceId(
              fresh.workspaces.find((w) => w.type === 'study')?.id || fresh.workspaces[0]?.id || ''
            );
            setActiveSpaceId(fresh.spaces[0]?.id || '');
            setActiveView('today');
            showToast('Đã khôi phục toàn bộ dữ liệu mẫu ban đầu.');
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6] rounded transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
          Khôi phục dữ liệu mẫu
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F6F2] text-[#1A1A1A]">
      {/* Desktop Left Sidebar */}
      {!sidebarHidden && (
        <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#1A1A1A]/30"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-64 h-full bg-[#F7F6F2]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Viewport Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Context Bar */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#F7F6F2]/95 border-b border-[#E2DFD7] flex items-center justify-between gap-4">
          {/* Left: Menu / Uncollapse + Breadcrumb */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở thanh điều hướng"
              className="lg:hidden p-1.5 text-[#5C5A54] hover:text-[#1A1A1A] rounded-md cursor-pointer"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>

            {sidebarHidden && (
              <button
                type="button"
                onClick={() => {
                  setFocusMode(false);
                  setPrivacyMode(false);
                }}
                title="Hiện lại thanh điều hướng"
                className="hidden lg:inline-flex p-1.5 text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6] rounded-md cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}

            <span className="text-xs font-medium text-[#5C5A54] truncate">
              {breadcrumbText}
            </span>
          </div>

          {/* Right: Ctrl+K Trigger + Focus Mode + Privacy Mode */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCaptureOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs bg-white border border-[#E2DFD7] rounded-md text-[#5C5A54] hover:text-[#1A1A1A] hover:border-[#B8B3A8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Nạp nhanh / Tìm kiếm...</span>
              <span className="font-mono text-[11px] text-[#1A1A1A] pl-1">Ctrl+K</span>
            </button>

            <button
              type="button"
              onClick={() => setFocusMode((v) => !v)}
              title="Thu gọn thanh điều hướng để tập trung (Ctrl+\)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                focusMode
                  ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                  : 'bg-white text-[#5C5A54] hover:text-[#1A1A1A] border-[#E2DFD7]'
              }`}
            >
              {focusMode ? (
                <PanelLeftOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
              ) : (
                <PanelLeftClose className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              <span className="hidden md:inline">Focus</span>
            </button>

            <button
              type="button"
              onClick={() => setPrivacyMode((v) => !v)}
              title="Screen-Share Privacy Mode: Ẩn sidebar và làm mờ dữ liệu nhạy cảm khi trình chiếu"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                privacyMode
                  ? 'bg-[#1B4332] text-white border-[#1B4332]'
                  : 'bg-white text-[#5C5A54] hover:text-[#1A1A1A] border-[#E2DFD7]'
              }`}
            >
              {privacyMode ? (
                <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
              ) : (
                <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              <span className="hidden md:inline">Riêng tư</span>
            </button>
          </div>
        </header>

        {/* Privacy Mode Notice Strip */}
        {privacyMode && (
          <div className="px-6 py-2 bg-[#1B4332] text-white text-xs flex items-center justify-between gap-4">
            <span>
              Chế độ Trình chiếu riêng tư đang bật: Thanh điều hướng và các mục nhạy cảm (Work Mode / tài liệu mật) đã được ẩn hoặc làm mờ.
            </span>
            <button
              type="button"
              onClick={() => setPrivacyMode(false)}
              className="underline whitespace-nowrap cursor-pointer"
            >
              Tắt chế độ riêng tư
            </button>
          </div>
        )}

        {/* Transient Action Toast */}
        {toastMessage && (
          <div className="fixed bottom-5 right-5 z-50 bg-[#1A1A1A] text-white text-xs px-4 py-2.5 rounded-md border border-[#1A1A1A]">
            {toastMessage}
          </div>
        )}

        {/* Main Active View */}
        <main className="flex-1">
          {activeView === 'today' && (
            <TodayView
              workspace={activeWorkspace}
              spaces={workspaceSpaces}
              deliverables={workspaceDeliverables}
              rules={workspaceRules}
              notes={workspaceNotes}
              documents={workspaceDocuments}
              privacyMode={privacyMode}
              onOpenCapture={() => setCaptureOpen(true)}
              onSelectSpace={handleSelectSpace}
              onOpenAuditor={(delId) => handleOpenAuditor(delId)}
              onOpenRepository={() => setActiveView('repository')}
            />
          )}

          {activeView === 'repository' && (
            <DocumentRepository
              workspaceId={activeWorkspace.id}
              workspaceType={activeWorkspace.type}
              spaces={workspaceSpaces}
              documents={workspaceDocuments}
              privacyMode={privacyMode}
              onAddDocument={(doc) => {
                setDb((prev) => ({ ...prev, documents: [doc, ...prev.documents] }));
                void syncCreateDocument(doc);
                showToast(`Đã lập chỉ mục tài liệu "${doc.title}".`);
              }}
              onDeleteDocument={(docId) => {
                setDb((prev) => ({
                  ...prev,
                  documents: prev.documents.filter((d) => d.id !== docId),
                }));
                void syncDeleteDocument(docId);
                showToast('Đã xóa tài liệu khỏi kho.');
              }}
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
              auditSessions={workspaceAuditSessions}
              auditItems={db.audit_items}
              initialDeliverableId={auditorDeliverableId}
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
              allSpaces={workspaceSpaces}
              notes={db.notes.filter((n) => n.space_id === currentSpace.id)}
              documents={db.documents.filter((d) => d.space_id === currentSpace.id)}
              rules={db.rules.filter((r) => r.space_id === currentSpace.id)}
              deliverables={db.deliverables.filter((d) => d.space_id === currentSpace.id)}
              auditSessions={db.audit_sessions.filter((s) => s.space_id === currentSpace.id)}
              activeTab={activeSpaceTab}
              privacyMode={privacyMode}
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
              onAddDocument={(doc) => {
                setDb((prev) => ({ ...prev, documents: [doc, ...prev.documents] }));
                void syncCreateDocument(doc);
                showToast(`Đã thêm tài liệu "${doc.title}".`);
              }}
              onDeleteDocument={(docId) => {
                setDb((prev) => ({
                  ...prev,
                  documents: prev.documents.filter((d) => d.id !== docId),
                }));
                void syncDeleteDocument(docId);
              }}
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
              onUpdateDeliverable={(del) => {
                setDb((prev) => ({
                  ...prev,
                  deliverables: prev.deliverables.map((d) => (d.id === del.id ? del : d)),
                }));
                void syncUpdateDeliverable(del);
              }}
              onDeleteDeliverable={(delId) => {
                setDb((prev) => ({
                  ...prev,
                  deliverables: prev.deliverables.filter((d) => d.id !== delId),
                }));
                void syncDeleteDeliverable(delId);
              }}
              onOpenAuditor={handleOpenAuditor}
            />
          )}
        </main>
      </div>

      {/* Unified AI Inbox Modal (Ctrl+K) */}
      <CaptureModal
        isOpen={captureOpen}
        workspaceType={activeWorkspace.type}
        spaces={workspaceSpaces}
        deliverables={workspaceDeliverables}
        documents={workspaceDocuments}
        notes={workspaceNotes}
        onClose={() => setCaptureOpen(false)}
        onCommitCapture={handleCommitCapture}
        onQuickJump={(target) => {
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
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-[#1A1A1A]/25"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowNewSpaceModal(false);
          }}
        >
          <form
            onSubmit={handleCreateSpace}
            className="w-full max-w-md bg-white border border-[#E2DFD7] rounded-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-3">
              <h3 className="text-sm font-semibold text-[#1A1A1A]">
                {isWork ? 'Tạo Dự án / Khách hàng mới' : 'Thêm Môn học mới'}
              </h3>
              <button
                type="button"
                onClick={() => setShowNewSpaceModal(false)}
                className="text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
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
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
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
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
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
                className="px-3.5 py-2 text-xs text-[#5C5A54] cursor-pointer"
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
