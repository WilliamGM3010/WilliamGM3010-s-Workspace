import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  FileBarChart2,
  FileText,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Timer,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditItem,
  AuditSession,
  Deliverable,
  DeliverableColorTag,
  DeliverableItemType,
  DocumentChunk,
  DocumentFileType,
  DocumentItem,
  EisenhowerQuadrant,
  PipelineStage,
  Space,
  Stakeholder,
  StudyPack,
  WeeklyReviewReport,
  WorkspaceType,
} from '../types/schema';
import type { SpaceTabKey } from './SpaceWorkspace';
import { generateId } from '../services/storage';
import { deduplicateDeliverablesList } from '../services/calendarTwoWaySync';
import {
  formatVnDateShort,
  formatVnDateTime,
  formatVnDayMonth,
  formatVnTimeHm,
  getAuditStatusMeta,
  getDeadlineUrgency,
  getPipelineStages,
  getSeverityMeta,
  highlightMatchedSegments,
  isDeliverableDone,
  resolveDeliverableItemType,
  resolveDeliverableQuadrant,
  toVnDateKey,
} from '../utils/format';
import {
  CALENDAR_COLOR_ORDER,
  EDITORIAL_CALENDAR_COLORS,
  buildVnIsoFromDateAndTime,
  getExactVnTimeHm,
  resolveEditorialColorTag,
} from '../utils/calendarColors';

export type SidecarMainView =
  | 'today'
  | 'schedule'
  | 'spaces'
  | 'repository'
  | 'cases'
  | 'auditor'
  | 'space'
  | 'contacts'
  | 'sop'
  | 'drl'
  | 'vault';

interface SmartSidecarProps {
  desktopOpen: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  workspaceType: WorkspaceType;
  activeView: SidecarMainView;
  activeSpaceTab: SpaceTabKey;
  currentSpace: Space | null;
  currentStakeholder: Stakeholder | null;
  spaces: Space[];
  allSpaces: Space[];
  stakeholders: Stakeholder[];
  rules: AtomicRule[];
  spaceRules: AtomicRule[];
  deliverables: Deliverable[];
  spaceDeliverables: Deliverable[];
  auditSessions: AuditSession[];
  auditItems: AuditItem[];
  studyPacks: StudyPack[];
  selectedDoc: DocumentItem | null;
  selectedDocHighlightPage: number | null;
  selectedDocQuery: string;
  documentChunks: DocumentChunk[];
  selectedAuditDeliverableId: string | null;
  selectedCalendarDate: string | null;
  selectedDeliverableId: string | null;
  weeklyReviewOpen: boolean;
  weeklyReviewReport: WeeklyReviewReport | null;
  weeklyReviewLoading: boolean;
  privacyMode: boolean;
  onSelectAuditDeliverableId: (deliverableId: string) => void;
  onClearCalendarDate: () => void;
  onClearSelectedDeliverable: () => void;
  onCloseWeeklyReview: () => void;
  onRefreshWeeklyReview: () => void;
  onSelectDeliverable: (deliverableId: string) => void;
  onCreateDeliverable: (deliverable: Deliverable) => void;
  onUpdateDeliverable: (deliverable: Deliverable) => void;
  onDeleteDeliverable?: (deliverableId: string) => void;
  onClearSelectedDoc: () => void;
  onDeleteDocument: (docId: string) => void;
  onSendDocToAuditor: (doc: DocumentItem) => void;
  onInsertRuleToNote: (ruleText: string) => void;
  onOpenNotesTimer: () => void;
  onToggleManualCheck: (sessionId: string, ruleId: string) => void;
  onOpenAuditor: (deliverableId?: string, prefillDoc?: DocumentItem, recheckSessionId?: string | null) => void;
  onSelectSpace: (spaceId: string, tab?: SpaceTabKey) => void;
  onOpenCapture: () => void;
}

const FILE_TYPE_LABELS: Record<DocumentFileType, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  image: 'Ảnh',
  link: 'Liên kết',
  txt: 'Văn bản',
};

function HighlightSnippet({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => highlightMatchedSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="bg-[#222222] text-[#FFFFFF] font-semibold px-0.5 rounded-[2px]"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}

const QUADRANT_CHOICES: Array<{ value: EisenhowerQuadrant; label: string }> = [
  { value: 'urgent_important', label: 'Quan trọng & Gấp' },
  { value: 'important', label: 'Quan trọng' },
  { value: 'urgent', label: 'Gấp' },
  { value: 'later', label: 'Để sau' },
];

const COLOR_SWATCHES: Array<{ value: DeliverableColorTag; label: string; hex: string }> =
  CALENDAR_COLOR_ORDER.map((tag) => ({
    value: tag,
    label: `${EDITORIAL_CALENDAR_COLORS[tag].name} — ${EDITORIAL_CALENDAR_COLORS[tag].legendLabel}`,
    hex: EDITORIAL_CALENDAR_COLORS[tag].accentHex,
  }));

export function SmartSidecar({
  desktopOpen,
  mobileOpen,
  onCloseMobile,
  workspaceType,
  activeView,
  activeSpaceTab,
  currentSpace,
  currentStakeholder,
  spaces,
  allSpaces,
  stakeholders,
  rules,
  spaceRules,
  deliverables,
  spaceDeliverables,
  auditSessions,
  auditItems,
  studyPacks,
  selectedDoc,
  selectedDocHighlightPage,
  selectedDocQuery,
  documentChunks,
  selectedAuditDeliverableId,
  selectedCalendarDate,
  selectedDeliverableId,
  weeklyReviewOpen,
  weeklyReviewReport,
  weeklyReviewLoading,
  privacyMode,
  onSelectAuditDeliverableId,
  onClearCalendarDate,
  onClearSelectedDeliverable,
  onCloseWeeklyReview,
  onRefreshWeeklyReview,
  onSelectDeliverable,
  onCreateDeliverable,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onClearSelectedDoc,
  onDeleteDocument,
  onSendDocToAuditor,
  onInsertRuleToNote,
  onOpenNotesTimer,
  onToggleManualCheck,
  onOpenAuditor,
  onSelectSpace,
  onOpenCapture,
}: SmartSidecarProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);
  const [copiedReview, setCopiedReview] = useState(false);
  const [insertedRuleId, setInsertedRuleId] = useState<string | null>(null);
  const matchedChunkRef = useRef<HTMLDivElement | null>(null);

  // Quick-add form inside Selected Calendar Day panel
  const [dayNewTitle, setDayNewTitle] = useState('');
  const [dayNewSpaceId, setDayNewSpaceId] = useState('');
  const [dayNewItemType, setDayNewItemType] = useState<DeliverableItemType>('deadline');
  const [dayNewQuadrant, setDayNewQuadrant] = useState<EisenhowerQuadrant>('important');
  const [dayNewColor, setDayNewColor] = useState<DeliverableColorTag>('amber');
  const [dayNewStartDate, setDayNewStartDate] = useState('');

  // Editable state inside Selected Deliverable Inspector panel
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editItemType, setEditItemType] = useState<DeliverableItemType>('deadline');
  const [editStartDate, setEditStartDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDueTime, setEditDueTime] = useState('23:59');
  const [editQuadrant, setEditQuadrant] = useState<EisenhowerQuadrant>('important');
  const [editColor, setEditColor] = useState<DeliverableColorTag>('amber');
  const [editStage, setEditStage] = useState<PipelineStage>('Chưa bắt đầu');
  const [savedInspectorFlag, setSavedInspectorFlag] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const isWork = workspaceType === 'work';
  const accentBg = 'bg-[#0099FF] hover:bg-[#0088EE] text-white';
  const accentText = 'text-[#FFFFFF]';
  const accentBorder = 'border-white/[0.18]';

  const allSpaceMap = useMemo(() => new Map(allSpaces.map((s) => [s.id, s])), [allSpaces]);
  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);
  const pipelineStages = useMemo(() => getPipelineStages(workspaceType), [workspaceType]);

  // Selected Home deliverable for inspector
  const selectedHomeDeliverable = useMemo(() => {
    if (!selectedDeliverableId) return null;
    return deliverables.find((d) => d.id === selectedDeliverableId) || null;
  }, [deliverables, selectedDeliverableId]);

  // Deliverables spanning or due on selectedCalendarDate (deduplicated)
  const deliverablesOnSelectedDay = useMemo(() => {
    if (!selectedCalendarDate) return [];
    return deduplicateDeliverablesList(deliverables)
      .filter((d) => {
        const dueKey = toVnDateKey(d.due_at);
        const startKey = d.start_at ? toVnDateKey(d.start_at) : dueKey;
        const lo = startKey <= dueKey ? startKey : dueKey;
        return selectedCalendarDate >= lo && selectedCalendarDate <= dueKey;
      })
      .sort((a, b) => {
        const aDone = isDeliverableDone(a.pipeline_stage) ? 1 : 0;
        const bDone = isDeliverableDone(b.pipeline_stage) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
      });
  }, [deliverables, selectedCalendarDate]);

  // Sync inspector fields when selected deliverable changes
  useEffect(() => {
    if (!selectedHomeDeliverable) return;
    setEditTitle(selectedHomeDeliverable.title);
    setEditNote(selectedHomeDeliverable.note || '');
    setEditItemType(resolveDeliverableItemType(selectedHomeDeliverable));
    const dueKey = toVnDateKey(selectedHomeDeliverable.due_at);
    const startKey = selectedHomeDeliverable.start_at
      ? toVnDateKey(selectedHomeDeliverable.start_at)
      : dueKey;
    setEditStartDate(startKey);
    setEditStartTime(
      selectedHomeDeliverable.start_at ? getExactVnTimeHm(selectedHomeDeliverable.start_at) : ''
    );
    setEditDueDate(dueKey);
    setEditDueTime(getExactVnTimeHm(selectedHomeDeliverable.due_at) || '23:59');
    setEditQuadrant(resolveDeliverableQuadrant(selectedHomeDeliverable));
    setEditColor(resolveEditorialColorTag(selectedHomeDeliverable));
    setEditStage(selectedHomeDeliverable.pipeline_stage);
    setSavedInspectorFlag(false);
    setConfirmDeleteId(null);
  }, [selectedHomeDeliverable, isWork]);

  // Sync quick-add day defaults when selectedCalendarDate or spaces change
  useEffect(() => {
    if (selectedCalendarDate) {
      setDayNewStartDate(selectedCalendarDate);
    }
    if (spaces.length > 0 && !spaces.some((s) => s.id === dayNewSpaceId)) {
      setDayNewSpaceId(spaces[0].id);
    }
    setDayNewColor(isWork ? 'forest' : 'ink');
  }, [selectedCalendarDate, spaces, dayNewSpaceId, isWork]);

  // Document chunks for selected document preview
  const selectedDocChunks = useMemo(() => {
    if (!selectedDoc) return [];
    return documentChunks
      .filter((c) => c.document_id === selectedDoc.id)
      .sort((a, b) => a.page_number - b.page_number);
  }, [documentChunks, selectedDoc]);

  // Auto-scroll to matched page chunk when previewing document
  useEffect(() => {
    if (!selectedDoc || selectedDocHighlightPage === null) return;
    const timer = window.setTimeout(() => {
      matchedChunkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [selectedDoc, selectedDocHighlightPage]);

  // Sorted space rules for Notes sidecar (forbidden -> warning -> tip)
  const prioritizedSpaceRules = useMemo(() => {
    const order = { forbidden: 0, warning: 1, tip: 2 };
    return [...spaceRules].sort((a, b) => order[a.severity] - order[b.severity]);
  }, [spaceRules]);

  // Upcoming open deliverables for current space
  const upcomingSpaceDeliverables = useMemo(() => {
    return [...spaceDeliverables]
      .filter((d) => !isDeliverableDone(d.pipeline_stage))
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 4);
  }, [spaceDeliverables]);

  // Active deliverable for Audit Inspector in Deliverables tab
  const inspectedDeliverable = useMemo(() => {
    if (spaceDeliverables.length === 0) return null;
    if (selectedAuditDeliverableId) {
      const exact = spaceDeliverables.find((d) => d.id === selectedAuditDeliverableId);
      if (exact) return exact;
    }
    const withAudit = spaceDeliverables.find((d) =>
      auditSessions.some((s) => s.deliverable_id === d.id)
    );
    return withAudit || spaceDeliverables[0];
  }, [spaceDeliverables, selectedAuditDeliverableId, auditSessions]);

  const inspectedAuditSession = useMemo(() => {
    if (!inspectedDeliverable) return null;
    return (
      auditSessions
        .filter((s) => s.deliverable_id === inspectedDeliverable.id)
        .sort((a, b) => b.version_number - a.version_number)[0] || null
    );
  }, [inspectedDeliverable, auditSessions]);

  const inspectedAuditItems = useMemo(() => {
    if (!inspectedAuditSession) return [];
    const weight = { fail: 0, warning: 1, pass: 2 };
    return auditItems
      .filter((it) => it.session_id === inspectedAuditSession.id)
      .sort((a, b) => weight[a.status] - weight[b.status]);
  }, [inspectedAuditSession, auditItems]);

  const inspectedManualRules = useMemo(() => {
    if (!inspectedAuditSession) return [];
    return inspectedAuditSession.manual_rule_ids
      .map((id) => ruleMap.get(id))
      .filter((r): r is AtomicRule => Boolean(r));
  }, [inspectedAuditSession, ruleMap]);

  // Urgent deliverables in next 48h for Today / general sidecar
  const urgentWorkspaceDeliverables = useMemo(() => {
    const now = Date.now();
    return [...deliverables]
      .filter((d) => !isDeliverableDone(d.pipeline_stage))
      .filter((d) => (new Date(d.due_at).getTime() - now) / (1000 * 60 * 60) <= 48)
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 5);
  }, [deliverables]);

  const handleCopyDoc = (doc: DocumentItem) => {
    navigator.clipboard?.writeText(doc.content_text || doc.file_url || doc.title);
    setCopiedDocId(doc.id);
    window.setTimeout(() => setCopiedDocId(null), 1600);
  };

  const handleInsertRule = (rule: AtomicRule) => {
    onInsertRuleToNote(rule.content);
    setInsertedRuleId(rule.id);
    window.setTimeout(() => {
      setInsertedRuleId((curr) => (curr === rule.id ? null : curr));
    }, 1500);
  };

  const handleToggleHomeDeliverableDone = (del: Deliverable) => {
    const done = isDeliverableDone(del.pipeline_stage);
    const doneStage = isWork ? 'Đã nghiệm thu (Approved)' : 'Đã hoàn thành nộp bài';
    const openStage = isWork ? 'Dự thảo (Draft)' : 'Đang soạn thảo';
    onUpdateDeliverable({
      ...del,
      pipeline_stage: done ? openStage : doneStage,
    });
  };

  const handleQuickSwitchItemType = (del: Deliverable, nextType: DeliverableItemType) => {
    if (resolveDeliverableItemType(del) === nextType) return;
    setEditItemType(nextType);
    onUpdateDeliverable({
      ...del,
      item_type: nextType,
    });
  };

  const handleQuickSwitchColorTag = (del: Deliverable, nextColor: DeliverableColorTag) => {
    setEditColor(nextColor);
    onUpdateDeliverable({
      ...del,
      color_tag: nextColor,
    });
  };

  const handleSaveInspector = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedHomeDeliverable || !editTitle.trim() || !editDueDate) return;
    const dueIso = buildVnIsoFromDateAndTime(editDueDate, editDueTime || '23:59');
    let startIso: string | null = null;
    if (editStartDate && editStartDate < editDueDate) {
      startIso = buildVnIsoFromDateAndTime(editStartDate, editStartTime || '08:00');
    } else if (editStartTime && /^\d{2}:\d{2}$/.test(editStartTime)) {
      startIso = buildVnIsoFromDateAndTime(editStartDate || editDueDate, editStartTime);
    }

    onUpdateDeliverable({
      ...selectedHomeDeliverable,
      title: editTitle.trim(),
      note: editNote.trim(),
      item_type: editItemType,
      start_at: startIso,
      due_at: dueIso,
      eisenhower_quadrant: editQuadrant,
      color_tag: editColor,
      pipeline_stage: editStage || selectedHomeDeliverable.pipeline_stage,
    });
    setSavedInspectorFlag(true);
    window.setTimeout(() => setSavedInspectorFlag(false), 1600);
  };

  const handleQuickAddForSelectedDay = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCalendarDate || !dayNewTitle.trim()) return;
    const targetSpaceId = dayNewSpaceId || spaces[0]?.id;
    if (!targetSpaceId) return;
    const startKey =
      dayNewStartDate && dayNewStartDate < selectedCalendarDate ? dayNewStartDate : null;
    const created: Deliverable = {
      id: generateId('del'),
      space_id: targetSpaceId,
      title: dayNewTitle.trim(),
      item_type: dayNewItemType,
      start_at: startKey ? `${startKey}T08:00:00+07:00` : null,
      due_at: `${selectedCalendarDate}T23:59:00+07:00`,
      channel: isWork ? 'Email / Slack' : 'LMS',
      submission_url: '',
      required_format: '.pdf',
      naming_pattern: '',
      pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
      direction: 'mine',
      eisenhower_quadrant: dayNewQuadrant,
      color_tag: dayNewColor,
      is_sensitive: isWork,
      proof_url: '',
      proof_note: '',
      created_at: new Date().toISOString(),
    };
    onCreateDeliverable(created);
    setDayNewTitle('');
  };

  const handleCopyWeeklyReview = () => {
    if (!weeklyReviewReport) return;
    const lines = [
      `TỔNG KẾT TUẦN (${weeklyReviewReport.period_label})`,
      `Đã xong 7 ngày: ${weeklyReviewReport.stats.completedLast7Days} | Tồn Q1: ${weeklyReviewReport.stats.openUrgentImportant} | Waiting-For: ${weeklyReviewReport.stats.openWaitingFor}`,
      '',
      '1. Nhịp độ tuần qua:',
      weeklyReviewReport.pace_summary,
      '',
      '2. Điểm nghẽn cần gỡ:',
      ...weeklyReviewReport.bottlenecks.map((b) => `- ${b}`),
      '',
      '3. 3 ưu tiên sáng thứ Hai:',
      ...weeklyReviewReport.monday_priorities.map((p, i) => `${i + 1}. ${p}`),
    ];
    navigator.clipboard?.writeText(lines.join('\n'));
    setCopiedReview(true);
    window.setTimeout(() => setCopiedReview(false), 1600);
  };

  const isDocPreviewMode =
    Boolean(selectedDoc) &&
    (activeView === 'repository' ||
      (activeView === 'space' && activeSpaceTab === 'documents'));

  const headerTitle = useMemo(() => {
    if (isDocPreviewMode) return 'XEM TRƯỚC TÀI LIỆU';
    if (activeView === 'today' || activeView === 'schedule') {
      if (weeklyReviewOpen) return 'TỔNG KẾT TUẦN (AI)';
      if (selectedHomeDeliverable) return 'CHI TIẾT ĐẦU VIỆC';
      if (selectedCalendarDate) return `LỊCH NGÀY ${formatVnDayMonth(selectedCalendarDate).toUpperCase()}`;
      return 'INSPECTOR · LỊCH & VIỆC';
    }
    if (activeView === 'sop') return 'MẪU QUY TRÌNH (SOP)';
    if (activeView === 'space') {
      if (activeSpaceTab === 'notes') return 'QUY TẮC & TÁC CHIẾN';
      if (activeSpaceTab === 'documents') return 'XEM TRƯỚC & TRÍCH ĐOẠN';
      if (activeSpaceTab === 'rules') return 'PHÂN TẦNG QUY TẮC';
      if (activeSpaceTab === 'deliverables') return 'CHI TIẾT AI KIỂM DUYỆT';
    }
    if (activeView === 'repository') return 'BỘ ÔN TẬP & XEM TRƯỚC';
    if (activeView === 'auditor') return 'QUY TẮC ĐỐI CHIẾU';
    if (activeView === 'contacts') return 'QUY ƯỚC LIÊN HỆ';
    return 'NGỮ CẢNH HÔM NAY';
  }, [
    isDocPreviewMode,
    activeView,
    activeSpaceTab,
    weeklyReviewOpen,
    selectedHomeDeliverable,
    selectedCalendarDate,
  ]);

  const renderBody = () => {
    // 0A. Home/Schedule -> AI Weekly Review Panel
    if ((activeView === 'today' || activeView === 'schedule') && weeklyReviewOpen) {
      return (
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
              <FileBarChart2 className={`w-3.5 h-3.5 ${accentText}`} strokeWidth={1.5} />
              Tổng kết tuần
            </div>
            <button
              type="button"
              onClick={onCloseWeeklyReview}
              aria-label="Đóng tổng kết tuần"
              className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          {weeklyReviewLoading ? (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-[#FFFFFF] font-medium">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#A1A1AA]" strokeWidth={1.5} />
                Đang tổng hợp dữ liệu 7 ngày qua...
              </div>
              <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
                Hệ thống đang đối chiếu các đầu việc đã hoàn tất, việc tồn ở ô Quan trọng &amp; Gấp, hàng chờ Waiting-For và lỗi AI Kiểm duyệt lặp lại.
              </p>
              {isWork && (
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-400 pt-1 border-t border-white/[0.08]">
                  <Lock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                  Đang che dữ liệu nhạy cảm (PII Masking)
                </div>
              )}
            </div>
          ) : weeklyReviewReport ? (
            <>
              {/* Compact 4-KPI Strip */}
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-[#888888] tabular-nums">
                  <span>Chu kỳ {weeklyReviewReport.period_label}</span>
                  <span>{weeklyReviewReport.engine === 'gemini' ? 'Gemini AI' : 'Phân tích cục bộ'}</span>
                </div>
                <div className="grid grid-cols-4 gap-1 text-center border-t border-white/[0.08] pt-2.5 font-mono tabular-nums">
                  <div>
                    <div className="text-sm font-semibold text-emerald-400">
                      {weeklyReviewReport.stats.completedLast7Days}
                    </div>
                    <div className="text-[10px] font-sans text-[#888888]">Đã xong</div>
                  </div>
                  <div className="border-l border-white/[0.08]">
                    <div className="text-sm font-semibold text-red-400">
                      {weeklyReviewReport.stats.openUrgentImportant}
                    </div>
                    <div className="text-[10px] font-sans text-[#888888]">Tồn Q1</div>
                  </div>
                  <div className="border-l border-white/[0.08]">
                    <div className="text-sm font-semibold text-amber-400">
                      {weeklyReviewReport.stats.openWaitingFor}
                    </div>
                    <div className="text-[10px] font-sans text-[#888888]">Chờ phản hồi</div>
                  </div>
                  <div className="border-l border-white/[0.08]">
                    <div className="text-sm font-semibold text-[#FFFFFF]">
                      {weeklyReviewReport.stats.totalOpenDeliverables}
                    </div>
                    <div className="text-[10px] font-sans text-[#888888]">Đang mở</div>
                  </div>
                </div>
                {isWork && (
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 pt-2 border-t border-white/[0.08]">
                    <Lock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                    <span>
                      PII Masking đã kích hoạt
                      {weeklyReviewReport.pii_masked_count > 0
                        ? ` (${weeklyReviewReport.pii_masked_count} trường nhạy cảm được ẩn)`
                        : ' cho Work Mode'}
                    </span>
                  </div>
                )}
              </div>

              {/* Section 1: Pace */}
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-1.5 text-xs">
                <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                  1. Nhịp độ tuần qua
                </div>
                <p className="text-[#FFFFFF] leading-relaxed">
                  {weeklyReviewReport.pace_summary}
                </p>
              </div>

              {/* Section 2: Bottlenecks */}
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-2 text-xs">
                <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-red-400">
                  2. Điểm nghẽn cần gỡ
                </div>
                <ul className="space-y-2">
                  {weeklyReviewReport.bottlenecks.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-[#FFFFFF] leading-relaxed"
                    >
                      <span className="font-mono text-[11px] text-[#888888] mt-0.5 shrink-0">
                        —
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Section 3: Monday Top 3 */}
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-2 text-xs">
                <div className={`text-[10px] font-semibold uppercase tracking-[0.06em] ${accentText}`}>
                  3. 3 ưu tiên sáng thứ Hai
                </div>
                <ol className="space-y-2">
                  {weeklyReviewReport.monday_priorities.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-[#FFFFFF] leading-relaxed"
                    >
                      <span className="font-mono text-[11px] font-semibold text-[#A1A1AA] tabular-nums mt-0.5 shrink-0">
                        0{idx + 1}
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="text-[11px] text-[#888888] leading-relaxed px-0.5">
                {weeklyReviewReport.engine_note}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyWeeklyReview}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:bg-white/[0.06] rounded cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                  {copiedReview ? 'Đã chép' : 'Sao chép'}
                </button>
                <button
                  type="button"
                  onClick={onRefreshWeeklyReview}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${accentBg}`}
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Phân tích lại
                </button>
              </div>
            </>
          ) : (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 text-xs text-[#A1A1AA] space-y-2.5">
              <p>Nhấn nút bên dưới để AI rà soát dữ liệu 7 ngày qua và đề xuất ưu tiên đầu tuần.</p>
              <button
                type="button"
                onClick={onRefreshWeeklyReview}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded cursor-pointer ${accentBg}`}
              >
                <FileBarChart2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                Chạy Tổng kết tuần
              </button>
            </div>
          )}
        </div>
      );
    }

    // 0B. Home/Schedule -> Selected Deliverable Inspector & Editor
    if ((activeView === 'today' || activeView === 'schedule') && selectedHomeDeliverable) {
      const sp = allSpaceMap.get(selectedHomeDeliverable.space_id);
      const isDone = isDeliverableDone(selectedHomeDeliverable.pipeline_stage);
      const urgency = getDeadlineUrgency(selectedHomeDeliverable.due_at, isDone);
      const shouldBlur =
        privacyMode && (selectedHomeDeliverable.is_sensitive || sp?.is_sensitive || isWork);

      return (
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {selectedCalendarDate && (
                <button
                  type="button"
                  onClick={onClearSelectedDeliverable}
                  title="Quay lại lịch ngày đã chọn"
                  className="p-1 text-[#A1A1AA] hover:text-white rounded cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
              <span className="font-mono text-[11px] font-semibold text-[#FFFFFF] truncate">
                {sp?.code || 'TASK'}
              </span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  urgency.tone === 'error'
                    ? 'text-red-400 font-medium'
                    : urgency.tone === 'warning'
                      ? 'text-amber-400 font-medium'
                      : 'text-[#888888]'
                }`}
              >
                {urgency.label}
              </span>
            </div>
            <button
              type="button"
              onClick={onClearSelectedDeliverable}
              aria-label="Đóng chi tiết đầu việc"
              className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <form
            onSubmit={handleSaveInspector}
            className={`bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-3 text-xs ${
              shouldBlur ? 'privacy-blur' : ''
            }`}
          >
            {/* Completion toggle */}
            <label className="flex items-center gap-2 pb-2.5 border-b border-white/[0.08] cursor-pointer">
              <input
                type="checkbox"
                checked={isDone}
                onChange={() => handleToggleHomeDeliverableDone(selectedHomeDeliverable)}
                className="accent-[#0099FF]"
              />
              <span className={isDone ? 'text-emerald-400 font-medium' : 'text-[#A1A1AA]'}>
                {isDone ? 'Đã hoàn thành đầu việc' : 'Đánh dấu hoàn thành ngay'}
              </span>
            </label>

            {/* 1-Tap Instant Deadline <-> Event Switch */}
            <div className="space-y-1">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Phân loại (chuyển nhanh 1 chạm)
              </span>
              <div className="inline-flex w-full rounded-md border border-white/[0.08] bg-[#161616] p-0.5">
                {(
                  [
                    { key: 'deadline', label: 'Deadline' },
                    { key: 'event', label: 'Sự kiện' },
                  ] as const
                ).map((opt) => {
                  const active = editItemType === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleQuickSwitchItemType(selectedHomeDeliverable, opt.key)}
                      className={`flex-1 py-1 text-[11px] font-medium rounded-[4px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0099FF] text-[#FFFFFF]'
                          : 'text-[#888888] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1-Tap Instant 5 Editorial Pastel Color Dots */}
            <div className="space-y-1.5">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Màu sắc phân loại (1 chạm)
              </span>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((sw) => {
                  const active = editColor === sw.value;
                  return (
                    <button
                      key={sw.value}
                      type="button"
                      title={sw.label}
                      onClick={() => handleQuickSwitchColorTag(selectedHomeDeliverable, sw.value)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                        active ? 'ring-2 ring-offset-2 ring-[#0099FF] scale-105' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    >
                      {active && <Check className="w-3 h-3 text-white" strokeWidth={2.5} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                Tên đầu việc / Sự kiện
              </label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] focus:outline-none rounded text-[#FFFFFF]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                Ghi chú / Mô tả
              </label>
              <textarea
                rows={2}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Ghi chú địa điểm, link họp, yêu cầu chi tiết..."
                className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] focus:outline-none rounded text-[#FFFFFF] resize-y"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Ngày bắt đầu
                </label>
                <input
                  type="date"
                  value={editStartDate}
                  onChange={(e) => setEditStartDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-[11px] font-mono tabular-nums bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Giờ bắt đầu
                </label>
                <input
                  type="time"
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                  className="w-full px-2 py-1.5 text-[11px] font-mono tabular-nums bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Ngày kết thúc / Hạn
                </label>
                <input
                  type="date"
                  required
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full px-2 py-1.5 text-[11px] font-mono tabular-nums bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Giờ kết thúc / Hạn
                </label>
                <input
                  type="time"
                  value={editDueTime}
                  onChange={(e) => setEditDueTime(e.target.value)}
                  className="w-full px-2 py-1.5 text-[11px] font-mono tabular-nums bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                Ô Ma trận Eisenhower
              </label>
              <select
                value={editQuadrant}
                onChange={(e) => setEditQuadrant(e.target.value as EisenhowerQuadrant)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
              >
                {QUADRANT_CHOICES.map((q) => (
                  <option key={q.value} value={q.value}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                Tiến độ quy trình
              </label>
              <select
                value={editStage}
                onChange={(e) => setEditStage(e.target.value as PipelineStage)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
              >
                {pipelineStages.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${accentBg}`}
            >
              {savedInspectorFlag ? (
                <>
                  <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Đã lưu thay đổi
                </>
              ) : (
                'Lưu cập nhật & đồng bộ'
              )}
            </button>

            {onDeleteDeliverable && (
              <div className="pt-2 border-t border-white/[0.08]">
                {confirmDeleteId === selectedHomeDeliverable.id ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-red-400 font-medium">
                      Xóa hẳn (gồm Google Calendar)?
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-[11px] text-[#A1A1AA] bg-[#111111] border border-white/[0.08] rounded cursor-pointer"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = selectedHomeDeliverable.id;
                          setConfirmDeleteId(null);
                          onDeleteDeliverable(targetId);
                          onClearSelectedDeliverable();
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded cursor-pointer"
                      >
                        Xác nhận xóa
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedHomeDeliverable.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/35 rounded transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Xóa lịch này
                  </button>
                )}
              </div>
            )}
          </form>

          {/* Direct Jumps */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => {
                onSelectSpace(selectedHomeDeliverable.space_id, 'deliverables');
                onSelectAuditDeliverableId(selectedHomeDeliverable.id);
                onCloseMobile();
              }}
              className="w-full inline-flex items-center justify-between px-3 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:bg-white/[0.06] rounded cursor-pointer"
            >
              <span>Mở không gian {sp?.code || ''}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#888888]" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenAuditor(selectedHomeDeliverable.id);
                onCloseMobile();
              }}
              className="w-full inline-flex items-center justify-between px-3 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:bg-white/[0.06] rounded cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                Chạy AI Kiểm duyệt bản nháp
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[#888888]" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      );
    }

    // 0C. Home/Schedule -> Selected Calendar Day Panel (Task list + Quick Add)
    if ((activeView === 'today' || activeView === 'schedule') && selectedCalendarDate) {
      return (
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
              <Calendar className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
              <span>Ngày {formatVnDayMonth(selectedCalendarDate)}</span>
              <span className="font-mono text-[11px] font-normal text-[#888888] tabular-nums">
                ({deliverablesOnSelectedDay.length})
              </span>
            </div>
            <button
              type="button"
              onClick={onClearCalendarDate}
              aria-label="Đóng chi tiết ngày"
              className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          {deliverablesOnSelectedDay.length === 0 ? (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 text-xs text-[#A1A1AA]">
              Không có đầu việc nào rơi vào ngày {formatVnDayMonth(selectedCalendarDate)}.
            </div>
          ) : (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {deliverablesOnSelectedDay.map((del) => {
                const sp = allSpaceMap.get(del.space_id);
                const done = isDeliverableDone(del.pipeline_stage);
                const itemType = resolveDeliverableItemType(del);
                const isEvent = itemType === 'event';
                const timeHm = isEvent ? formatVnTimeHm(del.start_at || del.due_at) : '';
                const shouldBlur =
                  privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
                return (
                  <div
                    key={del.id}
                    className={`p-3 flex items-start gap-2.5 transition-colors ${
                      isEvent
                        ? 'bg-[#1C1C1C]/80 hover:bg-white/[0.06]'
                        : 'bg-[#111111] border-l-[3px] border-l-[#111111] hover:bg-white/[0.06]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() => handleToggleHomeDeliverableDone(del)}
                      aria-label={`Đánh dấu hoàn thành ${del.title}`}
                      className="mt-0.5 accent-[#0099FF] shrink-0 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => onSelectDeliverable(del.id)}
                      className={`flex-1 min-w-0 text-left space-y-0.5 cursor-pointer ${
                        shouldBlur ? 'privacy-blur' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono text-[#888888]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#A1A1AA]">
                          <span>{sp?.code || (isEvent ? 'CAL' : 'TASK')}</span>
                          {timeHm && <span className="font-normal text-[#888888]">{timeHm}</span>}
                        </span>
                        <span className="uppercase tracking-wider text-[9px] text-[#888888]">
                          {isEvent ? 'Sự kiện' : 'Deadline'}
                        </span>
                      </div>
                      <div
                        className={`text-xs leading-snug ${
                          done
                            ? 'line-through text-[#888888]'
                            : isEvent
                              ? 'font-normal text-[#D4D4D8]'
                              : 'font-medium text-[#FFFFFF]'
                        }`}
                      >
                        {del.title}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick Add Task onto Selected Day */}
          <form
            onSubmit={handleQuickAddForSelectedDay}
            className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Thêm nhanh vào ngày này
              </div>
              <div className="inline-flex items-center rounded border border-white/[0.08] bg-[#161616] p-0.5">
                {(
                  [
                    { key: 'deadline', label: 'Deadline' },
                    { key: 'event', label: 'Sự kiện' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDayNewItemType(opt.key)}
                    className={`px-2 py-0.5 text-[10px] font-medium rounded-[3px] transition-colors cursor-pointer ${
                      dayNewItemType === opt.key
                        ? 'bg-[#0099FF] text-[#FFFFFF]'
                        : 'text-[#888888] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              required
              value={dayNewTitle}
              onChange={(e) => setDayNewTitle(e.target.value)}
              placeholder={
                dayNewItemType === 'event'
                  ? 'Tên sự kiện, cuộc họp, lịch thi...'
                  : 'Tên bài nộp hoặc deadline...'
              }
              className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={dayNewSpaceId || spaces[0]?.id || ''}
                onChange={(e) => setDayNewSpaceId(e.target.value)}
                className="w-full px-2 py-1.5 text-[11px] bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
              >
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              <select
                value={dayNewQuadrant}
                onChange={(e) => setDayNewQuadrant(e.target.value as EisenhowerQuadrant)}
                className="w-full px-2 py-1.5 text-[11px] bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
              >
                {QUADRANT_CHOICES.map((q) => (
                  <option key={q.value} value={q.value}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    title={sw.label}
                    onClick={() => setDayNewColor(sw.value)}
                    className={`w-5 h-5 rounded border flex items-center justify-center cursor-pointer ${
                      dayNewColor === sw.value
                        ? 'border-white/[0.18] ring-1 ring-[#0099FF]'
                        : 'border-white/[0.08]'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  >
                    {dayNewColor === sw.value && (
                      <Check className="w-2.5 h-2.5 text-white" strokeWidth={2} />
                    )}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={spaces.length === 0}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded cursor-pointer disabled:opacity-50 ${accentBg}`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thêm việc
              </button>
            </div>
          </form>
        </div>
      );
    }

    // 0D. SOP Templates View Context Panel
    if (activeView === 'sop') {
      return (
        <div className="p-4 space-y-4">
          <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#FFFFFF]">
              <Layers className="w-4 h-4 text-[#A1A1AA]" strokeWidth={1.5} />
              Cơ chế lùi mốc T-N tự động
            </div>
            <p className="text-[#A1A1AA] leading-relaxed">
              Mỗi Mẫu quy trình định nghĩa sẵn các mốc công việc lùi từ ngày hạn chót{' '}
              <span className="font-mono text-[#FFFFFF]">T-0</span> (ví dụ{' '}
              <span className="font-mono text-[#FFFFFF]">T-10</span>,{' '}
              <span className="font-mono text-[#FFFFFF]">T-5</span>,{' '}
              <span className="font-mono text-[#FFFFFF]">T-2</span>) cùng bộ quy tắc AI Kiểm duyệt đi kèm.
            </p>
            <p className="text-[#A1A1AA] leading-relaxed">
              Khi áp dụng vào một Môn học hoặc Dự án, toàn bộ mốc việc sẽ đồng bộ tức thì lên{' '}
              <span className="font-medium text-[#FFFFFF]">Lịch 2 tuần</span> và{' '}
              <span className="font-medium text-[#FFFFFF]">Ma trận Eisenhower</span> ở trang Hôm nay.
            </p>
          </div>
          <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-1.5 text-xs">
            <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
              Không gian khả dụng ({spaces.length})
            </div>
            <div className="divide-y divide-white/[0.06]">
              {spaces.slice(0, 5).map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => {
                    onSelectSpace(sp.id, 'deliverables');
                    onCloseMobile();
                  }}
                  className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-white cursor-pointer"
                >
                  <span className="truncate text-[#FFFFFF]">{sp.name}</span>
                  <span className="font-mono text-[11px] text-[#888888] shrink-0">{sp.code}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    // 1. Live Document Preview & Matched Snippet Mode
    if (isDocPreviewMode && selectedDoc) {
      const docSpace = allSpaceMap.get(selectedDoc.space_id);
      const shouldBlur =
        privacyMode && (selectedDoc.is_sensitive || docSpace?.is_sensitive || isWork);

      return (
        <div className="flex flex-col h-full">
          <div className="px-4 py-3 border-b border-white/[0.08] bg-[#111111] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#888888]">
                <span className="font-semibold text-[#FFFFFF]">{docSpace?.code || 'DOC'}</span>
                <span aria-hidden="true">·</span>
                <span>{FILE_TYPE_LABELS[selectedDoc.file_type]}</span>
                {selectedDocHighlightPage !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${accentText} tabular-nums`}>
                      Trang {selectedDocHighlightPage}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={onClearSelectedDoc}
                aria-label="Đóng xem trước tài liệu"
                className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
            <h3 className={`text-sm font-semibold text-[#FFFFFF] leading-snug ${shouldBlur ? 'privacy-blur' : ''}`}>
              {selectedDoc.title}
            </h3>
            <div className="text-[11px] text-[#A1A1AA] font-mono tabular-nums">
              {selectedDoc.exam_or_phase_tag} · {formatVnDateShort(selectedDoc.created_at)}
            </div>
          </div>

          <div className={`flex-1 overflow-y-auto px-4 py-4 space-y-3 ${shouldBlur ? 'privacy-blur' : ''}`}>
            {selectedDoc.file_type === 'image' && selectedDoc.file_url && (
              <img
                src={selectedDoc.file_url}
                alt={selectedDoc.title}
                className="w-full rounded border border-white/[0.08] bg-[#111111]"
              />
            )}
            {selectedDoc.file_type === 'pdf' &&
              selectedDoc.file_url &&
              selectedDoc.file_url.startsWith('http') &&
              selectedDoc.file_url.toLowerCase().includes('.pdf') && (
                <iframe
                  src={selectedDoc.file_url}
                  title={selectedDoc.title}
                  className="w-full h-56 border border-white/[0.08] rounded bg-[#111111]"
                />
              )}

            {selectedDocChunks.length > 0 ? (
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                  Trích đoạn đã lập chỉ mục ({selectedDocChunks.length})
                </div>
                {selectedDocChunks.map((chunk) => {
                  const isMatched =
                    selectedDocHighlightPage !== null &&
                    chunk.page_number === selectedDocHighlightPage;
                  return (
                    <div
                      key={chunk.id}
                      ref={isMatched ? matchedChunkRef : null}
                      className={`rounded-md p-3 text-xs leading-relaxed border bg-[#111111] ${
                        isMatched ? accentBorder : 'border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#888888] mb-1">
                        <span className={isMatched ? 'font-semibold text-[#FFFFFF]' : ''}>
                          Trang {chunk.page_number}
                        </span>
                        {isMatched && (
                          <span className={`font-sans font-medium ${accentText}`}>
                            Khớp truy vấn
                          </span>
                        )}
                      </div>
                      <p className="text-[#FFFFFF] whitespace-pre-wrap">
                        {selectedDocQuery.trim() ? (
                          <HighlightSnippet
                            text={chunk.content_snippet}
                            query={selectedDocQuery}
                          />
                        ) : (
                          chunk.content_snippet
                        )}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 text-xs text-[#FFFFFF] leading-relaxed whitespace-pre-wrap">
                {selectedDocQuery.trim() ? (
                  <HighlightSnippet
                    text={selectedDoc.content_text || selectedDoc.summary_text}
                    query={selectedDocQuery}
                  />
                ) : (
                  selectedDoc.content_text || selectedDoc.summary_text
                )}
              </div>
            )}
          </div>

          <div className="px-4 py-3 border-t border-white/[0.08] bg-[#1C1C1C] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleCopyDoc(selectedDoc)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
              >
                <Copy className="w-3 h-3" strokeWidth={1.5} />
                {copiedDocId === selectedDoc.id ? 'Đã chép' : 'Chép'}
              </button>
              {selectedDoc.file_url && (
                <a
                  href={selectedDoc.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06]"
                >
                  <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                  Mở nguồn
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  onSendDocToAuditor(selectedDoc);
                  onCloseMobile();
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded cursor-pointer ${accentBg}`}
              >
                <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
                Kiểm duyệt
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onDeleteDocument(selectedDoc.id);
                onClearSelectedDoc();
              }}
              aria-label="Xóa tài liệu"
              className="p-1.5 text-[#888888] hover:text-red-400 rounded cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      );
    }

    // 2. Space -> Notes Tab: Critical Rules & Tips + Insert into Note + Timer Launch + Upcoming Deadlines
    if (activeView === 'space' && activeSpaceTab === 'notes' && currentSpace) {
      return (
        <div className="p-4 space-y-5">
          {/* Quick Tactical Launch */}
          <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Đồng hồ phiên tác chiến
              </div>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Kiểm soát nhịp họp hoặc tập dượt thuyết trình.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenNotesTimer();
                onCloseMobile();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.08] border border-white/[0.08] rounded whitespace-nowrap cursor-pointer shrink-0"
            >
              <Timer className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
              Mở Timer
            </button>
          </div>

          {/* Critical Rules & Tips with 1-click insert */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Quy tắc quan trọng ({prioritizedSpaceRules.length})
              </span>
              <button
                type="button"
                onClick={() => onSelectSpace(currentSpace.id, 'rules')}
                className={`text-[11px] font-medium hover:underline cursor-pointer ${accentText}`}
              >
                Xem toàn bộ
              </button>
            </div>

            {prioritizedSpaceRules.length === 0 ? (
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 text-xs text-[#A1A1AA] space-y-2">
                <p>Chưa có quy tắc nào cho {currentSpace.code}.</p>
                <button
                  type="button"
                  onClick={onOpenCapture}
                  className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                >
                  + Nạp qua Ctrl + K
                </button>
              </div>
            ) : (
              <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
                {prioritizedSpaceRules.slice(0, 6).map((rule) => {
                  const meta = getSeverityMeta(rule.severity);
                  const justInserted = insertedRuleId === rule.id;
                  return (
                    <div key={rule.id} className="p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={meta.textClass}>{meta.label}</span>
                        <span className="font-mono text-[#888888]">{rule.check_mode}</span>
                      </div>
                      <p className="text-xs text-[#FFFFFF] leading-relaxed">{rule.content}</p>
                      <button
                        type="button"
                        onClick={() => handleInsertRule(rule)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
                      >
                        <Plus className="w-3 h-3" strokeWidth={1.5} />
                        {justInserted ? 'Đã chèn vào bài ghi' : 'Chèn vào ghi chú'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Deadlines in Space */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Hạn nộp sắp tới ({upcomingSpaceDeliverables.length})
              </span>
            </div>
            {upcomingSpaceDeliverables.length === 0 ? (
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 text-xs text-[#A1A1AA]">
                Không còn hạn nộp mở trong không gian này.
              </div>
            ) : (
              <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
                {upcomingSpaceDeliverables.map((del) => {
                  const urgency = getDeadlineUrgency(del.due_at, false);
                  return (
                    <div key={del.id} className="p-3 space-y-1">
                      <div className="text-xs font-medium text-[#FFFFFF] line-clamp-2">
                        {del.title}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className="text-[#A1A1AA]">{formatVnDateTime(del.due_at)}</span>
                        <span
                          className={
                            urgency.tone === 'error'
                              ? 'text-red-400 font-medium'
                              : urgency.tone === 'warning'
                                ? 'text-amber-400 font-medium'
                                : 'text-[#888888]'
                          }
                        >
                          {urgency.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    // 3. Space -> Deliverables Tab: Detailed AI Audit Report Inspector + Checklist + Version Re-check
    if (activeView === 'space' && activeSpaceTab === 'deliverables' && currentSpace) {
      if (!inspectedDeliverable) {
        return (
          <div className="p-4">
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 text-xs text-[#A1A1AA] space-y-2.5">
              <p>Chưa có đầu việc nộp bài nào để hiển thị báo cáo AI Kiểm duyệt.</p>
              <button
                type="button"
                onClick={onOpenCapture}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${accentBg}`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Nạp đề cương bằng Ctrl + K
              </button>
            </div>
          </div>
        );
      }

      const failCount = inspectedAuditItems.filter((i) => i.status === 'fail').length;
      const warnCount = inspectedAuditItems.filter((i) => i.status === 'warning').length;
      const passCount = inspectedAuditItems.filter((i) => i.status === 'pass').length;

      return (
        <div className="p-4 space-y-4">
          {/* Deliverable selector inside sidecar */}
          {spaceDeliverables.length > 1 && (
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Đầu việc đang xem báo cáo
              </label>
              <select
                value={inspectedDeliverable.id}
                onChange={(e) => onSelectAuditDeliverableId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#111111] border border-white/[0.08] rounded text-[#FFFFFF]"
              >
                {spaceDeliverables.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {inspectedAuditSession ? (
            <>
              {/* Readiness Score Sheet */}
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[#888888] tabular-nums">
                      Phiên bản v{inspectedAuditSession.version_number} ·{' '}
                      {formatVnDateShort(inspectedAuditSession.created_at)}
                    </div>
                    <div className="text-xs font-semibold text-[#FFFFFF] mt-0.5 line-clamp-2">
                      {inspectedDeliverable.title}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-2xl font-semibold font-mono tabular-nums leading-none ${
                        inspectedAuditSession.readiness_score >= 80
                          ? 'text-emerald-400'
                          : inspectedAuditSession.readiness_score >= 55
                            ? 'text-amber-400'
                            : 'text-red-400'
                      }`}
                    >
                      {inspectedAuditSession.readiness_score}%
                    </div>
                    <div className="text-[10px] uppercase tracking-[0.06em] text-[#888888] mt-1">
                      Độ sẵn sàng
                    </div>
                  </div>
                </div>

                {/* Crisp 1px-track progress bar */}
                <div className="w-full h-1.5 bg-[#1C1C1C] rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      inspectedAuditSession.readiness_score >= 80
                        ? 'bg-[#166534]'
                        : inspectedAuditSession.readiness_score >= 55
                          ? 'bg-[#B54708]'
                          : 'bg-[#B42318]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, inspectedAuditSession.readiness_score))}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-white/[0.08]">
                  <span className="text-red-400">{failCount} vi phạm</span>
                  <span className="text-amber-400">{warnCount} cảnh báo</span>
                  <span className="text-emerald-400">{passCount} đạt</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onOpenAuditor(inspectedDeliverable.id, undefined, inspectedAuditSession.id);
                    onCloseMobile();
                  }}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${accentBg}`}
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Version Re-check (v{inspectedAuditSession.version_number + 1})
                </button>
              </div>

              {/* Evidence-based Findings */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                  Chi tiết rà soát theo chứng cứ ({inspectedAuditItems.length})
                </div>
                <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
                  {inspectedAuditItems.map((item) => {
                    const st = getAuditStatusMeta(item.status);
                    const StatusIcon =
                      item.status === 'fail'
                        ? XCircle
                        : item.status === 'warning'
                          ? AlertTriangle
                          : CheckCircle2;
                    return (
                      <div key={item.id} className="p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center gap-1 font-medium ${st.textClass}`}>
                            <StatusIcon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                            {st.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#888888] truncate">
                            {item.location}
                          </span>
                        </div>
                        <div className="font-medium text-[#FFFFFF] leading-snug">
                          {item.rule_content}
                        </div>
                        {item.evidence_quote && (
                          <div className="text-[11px] text-[#A1A1AA] bg-[#161616] border border-white/[0.08] rounded px-2.5 py-1.5 font-mono leading-relaxed">
                            &ldquo;{item.evidence_quote}&rdquo;
                          </div>
                        )}
                        {item.fix_suggestion && item.status !== 'pass' && (
                          <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
                            <span className="font-medium text-[#FFFFFF]">Khắc phục: </span>
                            {item.fix_suggestion}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Manual Quick Checklist */}
              {inspectedManualRules.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-[#888888]">
                      <ClipboardList className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Checklist thực địa
                    </span>
                    <span className="font-mono tabular-nums text-[#A1A1AA]">
                      {inspectedAuditSession.manual_checked_ids.length}/{inspectedManualRules.length}
                    </span>
                  </div>
                  <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
                    {inspectedManualRules.map((rule) => {
                      const checked = inspectedAuditSession.manual_checked_ids.includes(rule.id);
                      return (
                        <label
                          key={rule.id}
                          className="flex items-start gap-2.5 p-3 text-xs cursor-pointer hover:bg-white/[0.06]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              onToggleManualCheck(inspectedAuditSession.id, rule.id)
                            }
                            className="mt-0.5 accent-[#0099FF] shrink-0"
                          />
                          <span
                            className={
                              checked
                                ? 'line-through text-[#888888]'
                                : 'text-[#FFFFFF] leading-relaxed'
                            }
                          >
                            {rule.content}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-3 text-xs">
              <div className="font-semibold text-[#FFFFFF]">{inspectedDeliverable.title}</div>
              <p className="text-[#A1A1AA] leading-relaxed">
                Đầu việc này chưa có phiên AI Kiểm duyệt nào. Tải bản nháp hoặc ảnh slide để chấm tự động theo{' '}
                <span className="font-mono font-medium text-[#FFFFFF]">{spaceRules.length}</span> quy tắc của {currentSpace.code}.
              </p>
              <button
                type="button"
                onClick={() => {
                  onOpenAuditor(inspectedDeliverable.id);
                  onCloseMobile();
                }}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBg}`}
              >
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                Chạy AI Kiểm duyệt (v1)
              </button>
            </div>
          )}
        </div>
      );
    }

    // 4. Space -> Documents Tab (when no document selected yet) OR Repository View
    if (
      activeView === 'repository' ||
      (activeView === 'space' && activeSpaceTab === 'documents')
    ) {
      return (
        <div className="p-4 space-y-4">
          <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#FFFFFF]">
              <FileText className="w-4 h-4 text-[#A1A1AA]" strokeWidth={1.5} />
              Xem trước tại chỗ
            </div>
            <p className="text-[#A1A1AA] leading-relaxed">
              Nhấp vào bất kỳ tài liệu nào ở khung giữa để mở nội dung, ảnh chụp hoặc trích đoạn khớp số trang ngay tại ngăn này mà không cần tải về.
            </p>
          </div>

          {studyPacks.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                {isWork ? 'Bộ hồ sơ đã gom' : 'Bộ ôn tập (Study Packs)'} ({studyPacks.length})
              </div>
              <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
                {studyPacks.slice(0, 5).map((pack) => (
                  <div key={pack.id} className="p-3 space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[#FFFFFF]">
                      <Layers className="w-3.5 h-3.5 text-[#888888] shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{pack.title}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#888888] tabular-nums pl-5">
                      {pack.source_document_ids.length} tài liệu · {formatVnDateShort(pack.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    // 5. Space -> Rules Tab: Rule Hierarchy & Stakeholder Context
    if (activeView === 'space' && activeSpaceTab === 'rules' && currentSpace) {
      const forbiddenCount = spaceRules.filter((r) => r.severity === 'forbidden').length;
      const warningCount = spaceRules.filter((r) => r.severity === 'warning').length;
      const tipCount = spaceRules.filter((r) => r.severity === 'tip').length;
      return (
        <div className="p-4 space-y-4">
          <div className="bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-3 text-xs">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
              Cơ cấu quy tắc {currentSpace.code}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center border-y border-white/[0.08] py-2.5 font-mono tabular-nums">
              <div>
                <div className="text-base font-semibold text-red-400">{forbiddenCount}</div>
                <div className="text-[10px] font-sans text-[#888888]">Cấm kỵ</div>
              </div>
              <div className="border-x border-white/[0.08]">
                <div className="text-base font-semibold text-amber-400">{warningCount}</div>
                <div className="text-[10px] font-sans text-[#888888]">Cảnh báo</div>
              </div>
              <div>
                <div className="text-base font-semibold text-emerald-400">{tipCount}</div>
                <div className="text-[10px] font-sans text-[#888888]">Mẹo hay</div>
              </div>
            </div>
            <div className="space-y-1.5 text-[#A1A1AA] leading-relaxed">
              <div className="font-semibold text-[#FFFFFF]">Phân tầng ưu tiên khi xung đột:</div>
              <p>1. Quy tắc riêng bài nộp / Feedback trực tiếp</p>
              <p>2. Quy tắc cấp {isWork ? 'Dự án / Khách hàng' : 'Môn học'}</p>
              <p>3. Quy tắc chung theo loại hoạt động</p>
            </div>
          </div>

          {currentStakeholder && (
            <div
              className={`bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-1.5 text-xs ${
                privacyMode && isWork ? 'privacy-blur' : ''
              }`}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                <User className="w-3.5 h-3.5" strokeWidth={1.5} />
                Quy ước người phụ trách
              </div>
              <div className="font-semibold text-[#FFFFFF]">{currentStakeholder.name}</div>
              <div className="font-mono text-[11px] text-[#A1A1AA]">
                {currentStakeholder.contact_info}
              </div>
              {currentStakeholder.unspoken_rules_text && (
                <p className="text-[#FFFFFF] leading-relaxed pt-1.5 border-t border-white/[0.08]">
                  {currentStakeholder.unspoken_rules_text}
                </p>
              )}
            </div>
          )}
        </div>
      );
    }

    // 6. Default / Today / Contacts / Auditor contextual summary
    return (
      <div className="p-4 space-y-5">
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
            Tiêu điểm 48 giờ tới ({urgentWorkspaceDeliverables.length})
          </div>
          {urgentWorkspaceDeliverables.length === 0 ? (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 text-xs text-[#A1A1AA]">
              Không có đầu việc nào đến hạn trong 48 giờ tới.
            </div>
          ) : (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {urgentWorkspaceDeliverables.map((del) => {
                const sp = allSpaceMap.get(del.space_id);
                const urgency = getDeadlineUrgency(del.due_at, false);
                const shouldBlur = privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
                return (
                  <button
                    key={del.id}
                    type="button"
                    onClick={() => {
                      onSelectSpace(del.space_id, 'deliverables');
                      onSelectAuditDeliverableId(del.id);
                      onCloseMobile();
                    }}
                    className="w-full text-left p-3 hover:bg-white/[0.06] transition-colors space-y-1 cursor-pointer"
                  >
                    <div className={`space-y-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="text-[#A1A1AA] font-medium">{sp?.code || 'TASK'}</span>
                        <span
                          className={
                            urgency.tone === 'error'
                              ? 'text-red-400 font-medium'
                              : 'text-amber-400 font-medium'
                          }
                        >
                          {urgency.label}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-[#FFFFFF] line-clamp-2">
                        {del.title}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-mono text-[#888888] tabular-nums">
                        <Clock className="w-3 h-3" strokeWidth={1.5} />
                        {formatVnDateTime(del.due_at)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {stakeholders.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
              Quy ước liên hệ nhanh ({stakeholders.length})
            </div>
            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {stakeholders.slice(0, 3).map((st) => {
                const linked = spaces.filter((s) => s.stakeholder_id === st.id);
                return (
                  <div
                    key={st.id}
                    className={`p-3 space-y-1 text-xs ${privacyMode && isWork ? 'privacy-blur' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#FFFFFF] truncate">{st.name}</span>
                      {linked.length > 0 && (
                        <span className="font-mono text-[11px] text-[#888888] shrink-0">
                          {linked.map((s) => s.code).join(', ')}
                        </span>
                      )}
                    </div>
                    {st.unspoken_rules_text && (
                      <p className="text-[11px] text-[#A1A1AA] leading-relaxed line-clamp-3">
                        {st.unspoken_rules_text}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="bg-[#111111] border border-white/[0.08] rounded-md p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-[#FFFFFF]">Phím tắt điều phối</div>
          <div className="space-y-1 text-[11px] text-[#A1A1AA]">
            <div className="flex items-center justify-between">
              <span>Mở AI Inbox / Tìm kiếm</span>
              <span className="font-mono text-[#FFFFFF]">Ctrl + K</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Đổi Tìm kiếm / Bóc tách</span>
              <span className="font-mono text-[#FFFFFF]">Tab</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Bật / tắt Focus Mode</span>
              <span className="font-mono text-[#FFFFFF]">Ctrl + \</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenCapture();
              onCloseMobile();
            }}
            className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.08] border border-white/[0.08] rounded cursor-pointer"
          >
            Mở Omni-Bar ngay
            <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    );
  };

  const isOpen = desktopOpen || mobileOpen;
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseMobile();
      }}
    >
      <aside className="w-full max-w-md h-full bg-[#111111] border-l border-white/[0.12] flex flex-col">
        <div className="h-14 px-5 border-b border-white/[0.08] flex items-center justify-between shrink-0 bg-[#111111]">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#888888] font-mono">
            {headerTitle}
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Đóng ngăn phụ"
            className="p-1.5 text-[#888888] hover:text-white hover:bg-white/[0.06] rounded transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#161616]">{renderBody()}</div>
      </aside>
    </div>
  );
}
