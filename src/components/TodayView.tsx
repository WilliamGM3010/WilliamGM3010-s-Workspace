import { useMemo, useState, type FormEvent } from 'react';
import {
  AlignLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  FileBarChart2,
  FileText,
  Flame,
  FolderOpen,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DeliverableColorTag,
  DocumentItem,
  EisenhowerQuadrant,
  NoteItem,
  Space,
  Stakeholder,
  Workspace,
} from '../types/schema';
import { generateId } from '../services/storage';
import { deduplicateDeliverablesList } from '../services/calendarTwoWaySync';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { CalendarWorkspace } from './CalendarWorkspace';
import {
  addDaysToDateKey,
  buildDeliverableIcs,
  downloadIcsFile,
  formatVnDateTime,
  formatVnDayMonth,
  getDeadlineUrgency,
  getMultiStageReminder,
  getVietnamYearProgress,
  isDeliverableDone,
  resolveDeliverableItemType,
  resolveDeliverableQuadrant,
  toVnDateKey,
} from '../utils/format';

interface TodayViewProps {
  workspace: Workspace;
  spaces: Space[];
  stakeholders: Stakeholder[];
  deliverables: Deliverable[];
  rules: AtomicRule[];
  notes: NoteItem[];
  documents: DocumentItem[];
  privacyMode: boolean;
  sectionMode?: 'runway' | 'contacts';
  selectedCalendarDate: string | null;
  selectedDeliverableId: string | null;
  weeklyReviewLoading: boolean;
  onSelectCalendarDate: (dateKey: string) => void;
  onSelectDeliverable: (deliverableId: string) => void;
  onTriggerWeeklyReview: () => void;
  onOpenCapture: () => void;
  onLaunchOmniBar?: (options: {
    tab: 'search' | 'quick';
    text?: string;
    autoAnalyze?: boolean;
  }) => void;
  onSelectSpace: (
    spaceId: string,
    tab?: 'notes' | 'documents' | 'rules' | 'deliverables'
  ) => void;
  onOpenAuditor: (deliverableId?: string) => void;
  onOpenRepository: () => void;
  onCreateDeliverable: (deliverable: Deliverable) => void;
  onUpdateDeliverable: (deliverable: Deliverable) => void;
  onCreateStakeholder: (stakeholder: Stakeholder) => void;
  onUpdateStakeholder: (stakeholder: Stakeholder) => void;
  onDeleteStakeholder: (stakeholderId: string) => void;
  onUpdateSpace: (space: Space) => void;
  calendarSyncConnected?: boolean;
  calendarSyncBusy?: boolean;
  onOpenCalendarSync?: () => void;
}

const COLOR_TAG_META: Record<
  DeliverableColorTag,
  { barHex: string; label: string }
> = {
  crimson: {
    barHex: '#EF4444',
    label: 'Đỏ trầm (Gấp / Thi cử)',
  },
  amber: {
    barHex: '#F59E0B',
    label: 'Vàng hổ phách (Deadline)',
  },
  forest: {
    barHex: '#10B981',
    label: 'Xanh lá (Dự án / Sự kiện)',
  },
  slate: {
    barHex: '#0099FF',
    label: 'Xanh Framer (Họp / Học tập)',
  },
  ink: {
    barHex: '#A1A1AA',
    label: 'Xám bạc (Cá nhân)',
  },
};

const QUADRANT_CONFIG: Array<{
  key: EisenhowerQuadrant;
  title: string;
  shortLabel: string;
  accentHex: string;
  defaultColorTag: DeliverableColorTag;
  icon: 'flame' | 'calendar' | 'zap' | 'align';
}> = [
  {
    key: 'urgent_important',
    title: 'Quan trọng & Gấp',
    shortLabel: 'Q1 · Quan trọng & Gấp',
    accentHex: '#F87171',
    defaultColorTag: 'crimson',
    icon: 'flame',
  },
  {
    key: 'important',
    title: 'Quan trọng',
    shortLabel: 'Q2 · Quan trọng',
    accentHex: '#38BDF8',
    defaultColorTag: 'slate',
    icon: 'calendar',
  },
  {
    key: 'urgent',
    title: 'Gấp',
    shortLabel: 'Q3 · Gấp',
    accentHex: '#FBBF24',
    defaultColorTag: 'amber',
    icon: 'zap',
  },
  {
    key: 'later',
    title: 'Để sau',
    shortLabel: 'Q4 · Để sau',
    accentHex: '#A1A1AA',
    defaultColorTag: 'ink',
    icon: 'align',
  },
];

function buildPoliteReminderMessage(params: {
  deliverable: Deliverable;
  space?: Space;
  stakeholder?: Stakeholder | null;
  isWork: boolean;
}): string {
  const { deliverable, space, stakeholder, isWork } = params;
  const recipient = stakeholder?.name
    ? `${stakeholder.name}`
    : isWork
      ? 'Anh/Chị phụ trách'
      : 'Thầy/Cô hoặc thành viên phụ trách';
  const spaceLabel = space ? `[${space.code}] ${space.name}` : 'dự án';
  const dueText = formatVnDateTime(deliverable.due_at);
  const rulesNote = stakeholder?.unspoken_rules_text
    ? `\n(Lưu ý quy ước liên hệ: ${stakeholder.unspoken_rules_text})`
    : '';

  if (isWork) {
    return [
      `Kính gửi ${recipient},`,
      '',
      `Em xin phép cập nhật và hỏi thăm tiến độ phản hồi đối với hạng mục "${deliverable.title}" thuộc ${spaceLabel} (mốc dự kiến: ${dueText} qua ${deliverable.channel}).`,
      `Nếu cần bên em bổ sung thêm tài liệu hoặc điều chỉnh số liệu nào để thuận tiện rà soát, Anh/Chị vui lòng phản hồi giúp em ạ.`,
      '',
      `Trân trọng cảm ơn Anh/Chị.${rulesNote}`,
    ].join('\n');
  }

  return [
    `Chào ${recipient},`,
    '',
    `Mình xin phép nhắc nhẹ tiến độ hạng mục "${deliverable.title}" trong môn ${spaceLabel} (hạn dự kiến: ${dueText} qua ${deliverable.channel}).`,
    `Khi nào hoàn tất hoặc cần mình hỗ trợ ghép phần tài liệu thì nhắn lại giúp mình nhé.`,
    '',
    `Cảm ơn bạn nhiều.${rulesNote}`,
  ].join('\n');
}

export function TodayView({
  workspace,
  spaces,
  stakeholders,
  deliverables,
  rules,
  notes,
  documents,
  privacyMode,
  sectionMode = 'runway',
  selectedCalendarDate,
  selectedDeliverableId,
  weeklyReviewLoading,
  onSelectCalendarDate,
  onSelectDeliverable,
  onTriggerWeeklyReview,
  onOpenCapture,
  onLaunchOmniBar,
  onSelectSpace,
  onOpenAuditor,
  onOpenRepository,
  onCreateDeliverable,
  onUpdateDeliverable,
  onCreateStakeholder,
  onUpdateStakeholder,
  onDeleteStakeholder,
  onUpdateSpace,
  calendarSyncConnected = false,
  calendarSyncBusy = false,
  onOpenCalendarSync,
}: TodayViewProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const { flags } = useFeatureFlags();
  const [omniInput, setOmniInput] = useState('');
  const [quickAddQuadrant, setQuickAddQuadrant] = useState<EisenhowerQuadrant | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickSpaceId, setQuickSpaceId] = useState<string>('');
  const [quickDueDate, setQuickDueDate] = useState<string>('');
  const [quickColorTag, setQuickColorTag] = useState<DeliverableColorTag>('amber');

  const [showWaitingFor, setShowWaitingFor] = useState(true);
  const [showCompletedInMatrix, setShowCompletedInMatrix] = useState(false);
  const [includeEventsInMatrix, setIncludeEventsInMatrix] = useState(false);
  const [showDeskSummary, setShowDeskSummary] = useState(false);

  const [activeReminderId, setActiveReminderId] = useState<string | null>(null);
  const [reminderDrafts, setReminderDrafts] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Stakeholder Mini-CRM state
  const [showStakeholderForm, setShowStakeholderForm] = useState(false);
  const [editingStakeholderId, setEditingStakeholderId] = useState<string | null>(null);
  const [stName, setStName] = useState('');
  const [stRole, setStRole] = useState('');
  const [stContact, setStContact] = useState('');
  const [stUnspokenRules, setStUnspokenRules] = useState('');
  const [stLinkedSpaceIds, setStLinkedSpaceIds] = useState<string[]>([]);

  const isWork = workspace.type === 'work';

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const stakeholderMap = useMemo(
    () => new Map(stakeholders.map((st) => [st.id, st])),
    [stakeholders]
  );

  // Khối A: Dynamic Year Progress (Asia/Ho_Chi_Minh, leap-year accurate)
  const yearProgress = useMemo(() => getVietnamYearProgress(new Date()), []);

  const todayEditorialDate = useMemo(() => {
    const now = new Date();
    const weekday = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'long',
    }).format(now);
    const dayMonth = formatVnDayMonth(yearProgress.todayKey);
    return `${weekday.charAt(0).toLowerCase()}${weekday.slice(1)}, ${dayMonth}`;
  }, [yearProgress.todayKey]);

  const uniqueDeliverables = useMemo(
    () => deduplicateDeliverablesList(deliverables),
    [deliverables]
  );

  const urgentOpenCount = useMemo(() => {
    return uniqueDeliverables.filter(
      (d) =>
        resolveDeliverableItemType(d) === 'deadline' &&
        !isDeliverableDone(d.pipeline_stage) &&
        resolveDeliverableQuadrant(d) === 'urgent_important'
    ).length;
  }, [uniqueDeliverables]);

  const totalOpenCount = useMemo(() => {
    return uniqueDeliverables.filter((d) => !isDeliverableDone(d.pipeline_stage)).length;
  }, [uniqueDeliverables]);

  const isMacPlatform = useMemo(() => {
    if (typeof navigator === 'undefined') return true;
    return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  }, []);

  // Khối C: Eisenhower 4-Quadrant buckets
  const eisenhowerBuckets = useMemo(() => {
    const buckets: Record<
      EisenhowerQuadrant,
      { open: Deliverable[]; done: Deliverable[] }
    > = {
      urgent_important: { open: [], done: [] },
      important: { open: [], done: [] },
      urgent: { open: [], done: [] },
      later: { open: [], done: [] },
    };

    const sorted = [...uniqueDeliverables].sort(
      (a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
    );

    for (const del of sorted) {
      if (!includeEventsInMatrix && resolveDeliverableItemType(del) === 'event') {
        continue;
      }
      const quad = resolveDeliverableQuadrant(del);
      if (isDeliverableDone(del.pipeline_stage)) {
        buckets[quad].done.push(del);
      } else {
        buckets[quad].open.push(del);
      }
    }

    return buckets;
  }, [uniqueDeliverables, includeEventsInMatrix]);

  const waitingForDeliverables = useMemo(() => {
    return [...deliverables]
      .filter((d) => d.direction === 'waiting_for' && !isDeliverableDone(d.pipeline_stage))
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
  }, [deliverables]);

  const recentNotes = useMemo(() => {
    return [...notes]
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 4);
  }, [notes]);

  // === Handlers ===
  const triggerOmniBar = (tab: 'search' | 'quick', autoAnalyze = false) => {
    const trimmed = omniInput.trim();
    if (onLaunchOmniBar) {
      onLaunchOmniBar({
        tab,
        text: trimmed || undefined,
        autoAnalyze: autoAnalyze && Boolean(trimmed),
      });
    } else {
      onOpenCapture();
    }
    if (trimmed) {
      setOmniInput('');
    }
  };

  const handleOmniSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = omniInput.trim();
    if (!trimmed) {
      triggerOmniBar('search', false);
      return;
    }
    const looksLikeAiPayload =
      trimmed.length > 65 ||
      trimmed.includes('\n') ||
      /(hạn|deadline|nộp bài|dời hạn|gia hạn|bắt buộc|tuyệt đối|cấm |lưu ý:|phản hồi|feedback|thứ [2-7]|chủ nhật|\d{1,2}h\d{0,2})/i.test(
        trimmed
      );
    if (looksLikeAiPayload) {
      triggerOmniBar('quick', true);
    } else {
      triggerOmniBar('search', false);
    }
  };

  const handleToggleDone = (del: Deliverable) => {
    const currentlyDone = isDeliverableDone(del.pipeline_stage);
    const nextStage = currentlyDone
      ? isWork
        ? 'Dự thảo (Draft)'
        : 'Đang soạn thảo'
      : isWork
        ? 'Đã nghiệm thu (Approved)'
        : 'Đã hoàn thành nộp bài';
    onUpdateDeliverable({ ...del, pipeline_stage: nextStage });
  };

  const handleMoveQuadrant = (del: Deliverable, nextQuad: EisenhowerQuadrant) => {
    const nextColor =
      del.color_tag ||
      QUADRANT_CONFIG.find((q) => q.key === nextQuad)?.defaultColorTag ||
      'slate';
    onUpdateDeliverable({
      ...del,
      eisenhower_quadrant: nextQuad,
      color_tag: nextColor,
    });
  };

  const openQuickAdd = (quad: EisenhowerQuadrant) => {
    const cfg = QUADRANT_CONFIG.find((q) => q.key === quad);
    setQuickAddQuadrant(quad);
    setQuickTitle('');
    setQuickSpaceId(spaces[0]?.id || '');
    setQuickDueDate(
      quad === 'urgent_important'
        ? yearProgress.todayKey
        : quad === 'urgent'
          ? addDaysToDateKey(yearProgress.todayKey, 2)
          : addDaysToDateKey(yearProgress.todayKey, 5)
    );
    setQuickColorTag(cfg?.defaultColorTag || 'slate');
  };

  const handleSubmitQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!quickAddQuadrant || !quickTitle.trim()) return;
    const targetSpaceId = quickSpaceId || spaces[0]?.id || '';
    if (!targetSpaceId) return;

    const dueDateKey = quickDueDate || yearProgress.todayKey;
    const dueIso = `${dueDateKey}T23:59:00+07:00`;

    const created: Deliverable = {
      id: generateId('del'),
      space_id: targetSpaceId,
      title: quickTitle.trim(),
      item_type: 'deadline',
      start_at: null,
      due_at: dueIso,
      channel: isWork ? 'Email / Slack' : 'LMS',
      submission_url: '',
      required_format: '.pdf',
      naming_pattern: '',
      pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
      direction: 'mine',
      eisenhower_quadrant: quickAddQuadrant,
      color_tag: quickColorTag,
      proof_url: '',
      proof_note: '',
      is_sensitive: isWork,
      created_at: new Date().toISOString(),
    };

    onCreateDeliverable(created);
    setQuickTitle('');
    setQuickAddQuadrant(null);
  };

  const handleDownloadSingleIcs = (del: Deliverable) => {
    const sp = spaceMap.get(del.space_id);
    const ics = buildDeliverableIcs([
      {
        id: del.id,
        title: del.title,
        due_at: del.due_at,
        channel: del.channel,
        required_format: del.required_format,
        naming_pattern: del.naming_pattern,
        spaceCode: sp?.code,
        spaceName: sp?.name,
      },
    ]);
    const safeSlug = (sp?.code || 'deadline').replace(/[^A-Za-z0-9_-]/g, '');
    downloadIcsFile(`${safeSlug}_${del.id}.ics`, ics);
  };

  const handleDownloadAllIcs = () => {
    const openItems = deliverables.filter((d) => !isDeliverableDone(d.pipeline_stage));
    const target = openItems.length > 0 ? openItems : deliverables;
    if (target.length === 0) return;
    const ics = buildDeliverableIcs(
      target.map((del) => {
        const sp = spaceMap.get(del.space_id);
        return {
          id: del.id,
          title: del.title,
          due_at: del.due_at,
          channel: del.channel,
          required_format: del.required_format,
          naming_pattern: del.naming_pattern,
          spaceCode: sp?.code,
          spaceName: sp?.name,
        };
      })
    );
    downloadIcsFile(`AcademicWorkOS_${workspace.type}_schedule.ics`, ics);
  };

  const handleToggleReminder = (del: Deliverable) => {
    if (activeReminderId === del.id) {
      setActiveReminderId(null);
      return;
    }
    const sp = spaceMap.get(del.space_id);
    const st = sp?.stakeholder_id ? stakeholderMap.get(sp.stakeholder_id) || null : null;
    if (!reminderDrafts[del.id]) {
      setReminderDrafts((prev) => ({
        ...prev,
        [del.id]: buildPoliteReminderMessage({
          deliverable: del,
          space: sp,
          stakeholder: st,
          isWork,
        }),
      }));
    }
    setActiveReminderId(del.id);
  };

  const handleCopyReminder = async (delId: string) => {
    const text = reminderDrafts[delId] || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(delId);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === delId ? null : curr));
      }, 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  // Stakeholder Mini-CRM handlers
  const openCreateStakeholder = () => {
    setEditingStakeholderId(null);
    setStName('');
    setStRole('');
    setStContact('');
    setStUnspokenRules('');
    setStLinkedSpaceIds([]);
    setShowStakeholderForm(true);
  };

  const openEditStakeholder = (st: Stakeholder) => {
    setEditingStakeholderId(st.id);
    setStName(st.name);
    setStRole(st.role);
    setStContact(st.contact_info);
    setStUnspokenRules(st.unspoken_rules_text);
    setStLinkedSpaceIds(spaces.filter((sp) => sp.stakeholder_id === st.id).map((sp) => sp.id));
    setShowStakeholderForm(true);
  };

  const handleSaveStakeholder = (e: FormEvent) => {
    e.preventDefault();
    if (!stName.trim()) return;

    const stakeholderId = editingStakeholderId || generateId('st');
    const payload: Stakeholder = {
      id: stakeholderId,
      workspace_id: workspace.id,
      name: stName.trim(),
      role: stRole.trim() || (isWork ? 'Khách hàng / Quản lý' : 'Giảng viên phụ trách'),
      contact_info: stContact.trim(),
      unspoken_rules_text: stUnspokenRules.trim(),
    };

    if (editingStakeholderId) {
      onUpdateStakeholder(payload);
    } else {
      onCreateStakeholder(payload);
    }

    for (const sp of spaces) {
      const shouldBeLinked = stLinkedSpaceIds.includes(sp.id);
      if (shouldBeLinked && sp.stakeholder_id !== stakeholderId) {
        onUpdateSpace({ ...sp, stakeholder_id: stakeholderId });
      } else if (!shouldBeLinked && sp.stakeholder_id === stakeholderId) {
        onUpdateSpace({ ...sp, stakeholder_id: null });
      }
    }

    setShowStakeholderForm(false);
    setEditingStakeholderId(null);
  };

  const toggleLinkedSpace = (spaceId: string) => {
    setStLinkedSpaceIds((prev) =>
      prev.includes(spaceId) ? prev.filter((id) => id !== spaceId) : [...prev, spaceId]
    );
  };

  const renderQuadrantIcon = (
    kind: 'flame' | 'calendar' | 'zap' | 'align',
    colorHex: string
  ) => {
    const props = { className: 'w-4 h-4 shrink-0', strokeWidth: 1.6, style: { color: colorHex } };
    if (kind === 'flame') return <Flame {...props} />;
    if (kind === 'calendar') return <Calendar {...props} />;
    if (kind === 'zap') return <Zap {...props} />;
    return <AlignLeft {...props} />;
  };

  const renderStakeholderSection = () => (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0099FF]" strokeWidth={1.6} />
            <h2 className="text-base font-semibold tracking-tight text-white">
              Danh bạ &amp; Quy ước làm việc (Stakeholder Mini-CRM)
            </h2>
          </div>
          <p className="text-xs text-[#888888] mt-0.5">
            Lưu thông tin liên hệ và quy ước phi chính thức của{' '}
            {isWork ? 'Khách hàng, Quản lý & Đối tác' : 'Giảng viên & Trợ giảng'}, gắn trực tiếp với từng không gian.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateStakeholder}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-white/[0.08] border border-white/[0.12] rounded-full hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.6} />
          Thêm liên hệ mới
        </button>
      </div>

      {showStakeholderForm && (
        <form
          onSubmit={handleSaveStakeholder}
          className="bg-[#111111] border border-white/[0.10] rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
            <span className="text-xs font-semibold text-white">
              {editingStakeholderId
                ? 'Cập nhật thông tin liên hệ'
                : 'Thêm người phụ trách / đối tác mới'}
            </span>
            <button
              type="button"
              onClick={() => setShowStakeholderForm(false)}
              className="text-[#888888] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Họ và tên *
              </label>
              <input
                type="text"
                required
                value={stName}
                onChange={(e) => setStName(e.target.value)}
                placeholder={
                  isWork ? 'VD: Chị Lan Anh (Client Director)' : 'VD: TS. Nguyễn Minh Quân'
                }
                className="w-full px-3 py-2 text-xs bg-[#161616] text-white border border-white/[0.10] rounded-lg placeholder:text-[#666666] focus:outline-none focus:border-[#0099FF]/60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Vai trò / Chức vụ
              </label>
              <input
                type="text"
                value={stRole}
                onChange={(e) => setStRole(e.target.value)}
                placeholder={
                  isWork ? 'Account Director · NovaRetail' : 'Giảng viên phụ trách học phần'
                }
                className="w-full px-3 py-2 text-xs bg-[#161616] text-white border border-white/[0.10] rounded-lg placeholder:text-[#666666] focus:outline-none focus:border-[#0099FF]/60"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Phương thức liên lạc (Email, Zalo, Slack, Khung giờ tiếp nhận)
              </label>
              <input
                type="text"
                value={stContact}
                onChange={(e) => setStContact(e.target.value)}
                placeholder="VD: email@company.vn · Slack #client-q4 (phản hồi 9h–17h)"
                className="w-full px-3 py-2 text-xs font-mono bg-[#161616] text-white border border-white/[0.10] rounded-lg placeholder:text-[#666666] focus:outline-none focus:border-[#0099FF]/60"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Quy ước làm việc phi chính thức (Unspoken Rules)
              </label>
              <textarea
                rows={2}
                value={stUnspokenRules}
                onChange={(e) => setStUnspokenRules(e.target.value)}
                placeholder="VD: Tiêu đề email bắt buộc có [Mã dự án], luôn xuất file PDF, không gửi tin sau 20h..."
                className="w-full px-3 py-2 text-xs bg-[#161616] text-white border border-white/[0.10] rounded-lg placeholder:text-[#666666] focus:outline-none focus:border-[#0099FF]/60"
              />
            </div>

            {spaces.length > 0 && (
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                  Gắn với {isWork ? 'Dự án / Khách hàng' : 'Môn học'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {spaces.map((sp) => {
                    const checked = stLinkedSpaceIds.includes(sp.id);
                    return (
                      <label
                        key={sp.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#0099FF]/15 border-[#0099FF]/45 text-white font-medium'
                            : 'bg-[#161616] border-white/[0.08] text-[#A1A1AA]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLinkedSpace(sp.id)}
                          className="accent-[#0099FF]"
                        />
                        <span className="font-mono">{sp.code}</span>
                        <span>{sp.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => setShowStakeholderForm(false)}
              className="px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium rounded-full bg-white text-black hover:bg-neutral-200 transition-colors cursor-pointer"
            >
              {editingStakeholderId ? 'Lưu thay đổi' : 'Lưu liên hệ'}
            </button>
          </div>
        </form>
      )}

      {stakeholders.length === 0 ? (
        <div className="bg-[#111111] border border-white/[0.08] rounded-2xl p-8 text-center space-y-3">
          <p className="text-xs text-[#888888]">
            Chưa có danh bạ bên liên quan nào trong không gian này.
          </p>
          <button
            type="button"
            onClick={openCreateStakeholder}
            className="px-4 py-1.5 text-xs font-medium rounded-full bg-white text-black hover:bg-neutral-200 cursor-pointer"
          >
            + Thêm liên hệ đầu tiên
          </button>
        </div>
      ) : (
        <div className="bg-[#111111] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06]">
          {stakeholders.map((st) => {
            const linkedSpaces = spaces.filter((sp) => sp.stakeholder_id === st.id);
            const shouldBlur = privacyMode && isWork;
            return (
              <div
                key={st.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className={`min-w-0 flex-1 space-y-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-white text-sm">{st.name}</span>
                    <span aria-hidden="true" className="text-[#52525B]">·</span>
                    <span className="text-[#A1A1AA]">{st.role}</span>
                    {linkedSpaces.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#52525B]">·</span>
                        <span className="font-mono text-[#0099FF]">
                          {linkedSpaces.map((sp) => sp.code).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  {st.contact_info && (
                    <div className="text-xs font-mono text-[#888888]">{st.contact_info}</div>
                  )}
                  {st.unspoken_rules_text && (
                    <p className="text-xs text-[#E4E4E7] leading-relaxed pt-1">
                      <span className="text-[#888888] font-medium">Quy ước: </span>
                      {st.unspoken_rules_text}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditStakeholder(st)}
                    aria-label={`Chỉnh sửa ${st.name}`}
                    className="p-1.5 text-[#888888] hover:text-white hover:bg-white/[0.06] rounded-lg cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteStakeholder(st.id)}
                    aria-label={`Xóa ${st.name}`}
                    className="p-1.5 text-[#888888] hover:text-red-400 hover:bg-red-500/10 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  // Dedicated Contacts / Unspoken Rules view
  if (sectionMode === 'contacts') {
    return (
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-6">
        <div className="pb-5 border-b border-white/[0.08]">
          <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#0099FF]">
            {workspace.name}
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-white">
            Danh bạ &amp; Quy ước đối tác
          </h1>
        </div>
        {renderStakeholderSection()}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* Framer Dark Studio Header */}
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl leading-[1.08] tracking-[-0.04em] text-white">
              <span className="font-semibold">Lịch &amp; Việc</span>{' '}
              <span className="font-light text-[#888888]">{todayEditorialDate}</span>
            </h1>

            {/* Compact Telemetry Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#111111] border border-white/[0.08] text-xs text-white">
                <span className="font-mono font-semibold tabular-nums">{totalOpenCount}</span>
                <span className="text-[#888888]">việc đang mở</span>
              </span>
              {urgentOpenCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-400" aria-hidden="true" />
                  <span className="font-mono font-semibold tabular-nums">{urgentOpenCount}</span>
                  <span>việc gấp</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#111111] border border-white/[0.08] text-xs text-white">
                <span className="font-mono font-semibold tabular-nums text-[#0099FF]">
                  {yearProgress.percent}%
                </span>
                <span className="text-[#888888]">năm {yearProgress.year}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#111111] border border-white/[0.08] text-xs text-[#E4E4E7]">
                {isWork ? (
                  <Lock className="w-3 h-3 text-[#0099FF]" strokeWidth={1.75} />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0099FF]" aria-hidden="true" />
                )}
                <span className="font-medium">{isWork ? 'My Work Mode' : 'Study Mode'}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {flags.aiWeeklyReview && (
              <button
                type="button"
                onClick={onTriggerWeeklyReview}
                disabled={weeklyReviewLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-white/[0.08] border border-white/[0.12] rounded-full hover:bg-white/[0.14] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <FileBarChart2 className="w-3.5 h-3.5 text-[#0099FF]" strokeWidth={1.6} />
                {weeklyReviewLoading ? 'Đang tổng kết...' : 'Tổng kết tuần (AI)'}
              </button>
            )}

            {flags.enable_calendar_sync && (
              <button
                type="button"
                onClick={onOpenCalendarSync || handleDownloadAllIcs}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#E4E4E7] bg-[#111111] border border-white/[0.10] hover:border-white/[0.22] rounded-full transition-colors whitespace-nowrap cursor-pointer"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    calendarSyncConnected ? 'bg-emerald-400' : 'bg-[#71717A]'
                  }`}
                  aria-hidden="true"
                />
                <Calendar className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.6} />
                {calendarSyncBusy ? 'Đang đồng bộ...' : 'Đồng bộ Lịch'}
              </button>
            )}

            {flags.aiCaptureModal && (
              <button
                type="button"
                onClick={onOpenCapture}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-full bg-white text-black hover:bg-neutral-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                Nạp nhanh
              </button>
            )}
          </div>
        </div>

        {/* Quick Command Search Bar */}
        {flags.aiCaptureModal && (
          <form onSubmit={handleOmniSubmit} className="w-full pt-1">
            <div className="w-full min-h-[52px] py-2 px-4 bg-[#111111] border border-white/[0.10] focus-within:border-[#0099FF]/60 rounded-2xl flex items-center gap-3 transition-colors">
              <Search
                className="w-4 h-4 text-[#888888] shrink-0"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <input
                type="text"
                value={omniInput}
                onChange={(e) => setOmniInput(e.target.value)}
                placeholder="Tìm nhanh đầu việc, tài liệu hoặc dán tin nhắn giao bài..."
                aria-label="Tìm kiếm hoặc dán tin nhắn giao bài"
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-[#666666] focus:outline-none"
              />
              <div className="flex items-center gap-2 shrink-0">
                <div className="hidden sm:inline-flex items-center gap-1 text-xs">
                  <button
                    type="button"
                    onClick={() => triggerOmniBar('search', false)}
                    className="px-2.5 py-1 rounded-full text-[#A1A1AA] hover:text-white hover:bg-white/[0.06] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Tìm kiếm
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerOmniBar('quick', true)}
                    className="px-2.5 py-1 rounded-full text-[#38BDF8] hover:bg-[#0099FF]/15 font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Bóc tách AI
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => triggerOmniBar('search', false)}
                  title="Mở hộp thoại tìm kiếm & AI Inbox đầy đủ"
                  className="font-mono text-[11px] border border-white/[0.10] bg-[#161616] hover:border-white/[0.22] px-2 py-0.5 rounded-md text-[#888888] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isMacPlatform ? '⌘K' : 'Ctrl K'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* KHỐI A — THANH TIẾN ĐỘ NĂM (Year Progress Bar) */}
      {flags.homeYearProgress && (
        <section className="bg-[#111111] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <div className="text-xl font-semibold tracking-[-0.03em] text-white">
              {yearProgress.year}
            </div>
            <div className="text-base font-semibold font-mono tabular-nums text-[#0099FF]">
              {yearProgress.percent}%
            </div>
          </div>

          <div
            className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={yearProgress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Tiến độ năm ${yearProgress.year}`}
          >
            <div
              className="h-full bg-[#0099FF] rounded-full transition-all duration-300"
              style={{ width: `${yearProgress.percent}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-4 text-xs text-[#888888] font-mono tabular-nums">
            <span>
              {yearProgress.percent}% năm đã trôi qua ({yearProgress.dayOfYear}/
              {yearProgress.totalDays})
            </span>
            <span>còn {yearProgress.remainingDays} ngày</span>
          </div>
        </section>
      )}

      {/* KHỐI B — HỆ THỐNG LỊCH (CALENDAR WORKSPACE: 2 TUẦN · THÁNG · TUẦN GIỜ) */}
      {flags.homeTwoWeekCalendar && (
        <CalendarWorkspace
          deliverables={uniqueDeliverables}
          spaces={spaces}
          isWork={isWork}
          privacyMode={privacyMode}
          todayKey={yearProgress.todayKey}
          selectedCalendarDate={selectedCalendarDate}
          selectedDeliverableId={selectedDeliverableId}
          onSelectCalendarDate={onSelectCalendarDate}
          onSelectDeliverable={onSelectDeliverable}
          onCreateDeliverable={onCreateDeliverable}
          onUpdateDeliverable={onUpdateDeliverable}
        />
      )}

      {/* KHỐI C — MA TRẬN EISENHOWER 4 Ô (2×2 Grid) */}
      {flags.homeEisenhowerMatrix && (
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white tracking-[-0.02em]">
                Ma trận Eisenhower
              </h2>
              <p className="text-xs text-[#888888]">
                Phân loại 4 mức ưu tiên — tích hoàn thành tại chỗ hoặc chuyển nhanh ô, đồng bộ hai chiều với lịch.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showCompletedInMatrix}
                  onChange={(e) => setShowCompletedInMatrix(e.target.checked)}
                  className="accent-[#0099FF]"
                />
                Hiện việc đã xong
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeEventsInMatrix}
                  onChange={(e) => setIncludeEventsInMatrix(e.target.checked)}
                  className="accent-[#0099FF]"
                />
                Gồm cả sự kiện
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {QUADRANT_CONFIG.map((quad) => {
              const bucket = eisenhowerBuckets[quad.key];
              const visibleList = showCompletedInMatrix
                ? [...bucket.open, ...bucket.done]
                : bucket.open;
              const isAddingHere = quickAddQuadrant === quad.key;

              return (
                <div
                  key={quad.key}
                  className="bg-[#111111] border border-white/[0.08] rounded-2xl flex flex-col overflow-hidden"
                >
                  {/* Quadrant Header */}
                  <div className="px-4 py-3 border-b border-white/[0.06] bg-[#141414] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {renderQuadrantIcon(quad.icon, quad.accentHex)}
                      <h3
                        className="text-xs font-semibold tracking-tight truncate"
                        style={{ color: quad.accentHex }}
                      >
                        {quad.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-xs font-semibold text-[#888888]">
                        {bucket.open.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          isAddingHere ? setQuickAddQuadrant(null) : openQuickAdd(quad.key)
                        }
                        aria-label={`Thêm việc nhanh vào ô ${quad.title}`}
                        title={`Thêm việc vào "${quad.title}"`}
                        className="p-1 text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] border border-white/[0.10] rounded-lg transition-colors cursor-pointer"
                      >
                        {isAddingHere ? (
                          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                        ) : (
                          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Inline Quick-Add Form */}
                  {isAddingHere && (
                    <form
                      onSubmit={handleSubmitQuickAdd}
                      className="px-4 py-3 bg-[#161616] border-b border-white/[0.08] space-y-2.5"
                    >
                      <input
                        type="text"
                        required
                        autoFocus
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder={`Tên đầu việc mới cho "${quad.title}"...`}
                        className="w-full px-3 py-1.5 text-xs bg-[#0D0D0D] border border-white/[0.10] rounded-lg text-white placeholder:text-[#666666] focus:outline-none focus:border-[#0099FF]/60"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={quickSpaceId}
                          onChange={(e) => setQuickSpaceId(e.target.value)}
                          className="px-2.5 py-1.5 text-[11px] bg-[#0D0D0D] border border-white/[0.10] rounded-lg text-[#E4E4E7]"
                        >
                          {spaces.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.code} — {sp.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={quickDueDate}
                          onChange={(e) => setQuickDueDate(e.target.value)}
                          className="px-2.5 py-1.5 text-[11px] font-mono bg-[#0D0D0D] border border-white/[0.10] rounded-lg text-[#E4E4E7]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {(Object.keys(COLOR_TAG_META) as DeliverableColorTag[]).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => setQuickColorTag(tag)}
                              title={COLOR_TAG_META[tag].label}
                              style={{ backgroundColor: COLOR_TAG_META[tag].barHex }}
                              className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                                quickColorTag === tag
                                  ? 'ring-2 ring-offset-2 ring-offset-[#161616] ring-white scale-110'
                                  : 'opacity-60 hover:opacity-100'
                              }`}
                            />
                          ))}
                        </div>
                        <button
                          type="submit"
                          className="px-3.5 py-1 text-[11px] font-medium rounded-full bg-white text-black hover:bg-neutral-200 cursor-pointer"
                        >
                          Thêm việc
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Task Rows or Calm Empty State */}
                  {visibleList.length === 0 ? (
                    <div className="flex-1 px-4 py-8 flex items-center justify-center gap-1.5 text-xs text-[#666666]">
                      <Check className="w-3.5 h-3.5 text-[#666666]" strokeWidth={1.5} />
                      <span>Sạch việc</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06]">
                      {visibleList.map((del) => {
                        const sp = spaceMap.get(del.space_id);
                        const done = isDeliverableDone(del.pipeline_stage);
                        const dueKey = toVnDateKey(del.due_at);
                        const isOverdue = !done && Boolean(dueKey && dueKey < yearProgress.todayKey);
                        const isDueToday = !done && dueKey === yearProgress.todayKey;
                        const shouldBlur =
                          privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
                        const isSelected = selectedDeliverableId === del.id;

                        return (
                          <div
                            key={del.id}
                            className={`px-4 py-2.5 flex items-center gap-2.5 transition-colors ${
                              isSelected ? 'bg-[#0099FF]/[0.10]' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            {/* Instant Complete Checkbox */}
                            <button
                              type="button"
                              onClick={() => handleToggleDone(del)}
                              aria-label={done ? 'Mở lại đầu việc' : 'Đánh dấu hoàn thành'}
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                done
                                  ? 'bg-emerald-500 border-emerald-500 text-black'
                                  : 'bg-[#161616] border-white/[0.20] hover:border-[#0099FF]'
                              }`}
                            >
                              {done && <Check className="w-3 h-3" strokeWidth={2.5} />}
                            </button>

                            {/* Title + Space Code */}
                            <button
                              type="button"
                              onClick={() => onSelectDeliverable(del.id)}
                              className={`min-w-0 flex-1 text-left cursor-pointer ${
                                shouldBlur ? 'privacy-blur' : ''
                              }`}
                            >
                              <div
                                className={`text-xs font-medium truncate ${
                                  done ? 'line-through text-[#666666]' : 'text-[#F4F4F5]'
                                }`}
                              >
                                {del.title}
                              </div>
                              <div className="flex items-center gap-1.5 text-[10px] text-[#888888] mt-0.5">
                                <span className="font-mono font-medium text-[#A1A1AA]">
                                  {sp?.code || 'CHUNG'}
                                </span>
                                {resolveDeliverableItemType(del) === 'event' && (
                                  <span className="font-mono text-[9px] uppercase tracking-wider px-1.5 py-0.2 bg-white/[0.06] border border-white/[0.10] rounded text-[#A1A1AA]">
                                    Sự kiện
                                  </span>
                                )}
                                {del.direction === 'waiting_for' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-amber-400">Chờ phản hồi</span>
                                  </>
                                )}
                              </div>
                            </button>

                            {/* Compact Due Date */}
                            <span
                              className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                                isOverdue
                                  ? 'text-red-400 font-semibold'
                                  : isDueToday
                                    ? 'text-amber-400 font-semibold'
                                    : 'text-[#888888]'
                              }`}
                            >
                              {formatVnDayMonth(del.due_at)}
                            </span>

                            {/* Quick Quadrant Switcher */}
                            <select
                              aria-label={`Đổi ô Eisenhower cho ${del.title}`}
                              value={quad.key}
                              onChange={(e) =>
                                handleMoveQuadrant(del, e.target.value as EisenhowerQuadrant)
                              }
                              className="w-[26px] h-6 text-[10px] bg-[#161616] hover:bg-[#222222] border border-white/[0.10] rounded text-[#A1A1AA] cursor-pointer shrink-0 px-0.5"
                              title="Chuyển nhanh ô Eisenhower"
                            >
                              {QUADRANT_CONFIG.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                  {opt.shortLabel}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* COLLAPSIBLE WAITING-FOR TRACKER */}
      {flags.homeWaitingFor && (
        <section className="bg-[#111111] border border-white/[0.08] rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowWaitingFor((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <ChevronDown
                className={`w-4 h-4 text-[#888888] transition-transform ${
                  showWaitingFor ? '' : '-rotate-90'
                }`}
                strokeWidth={1.5}
              />
              <span className="text-xs font-semibold text-white">
                Hàng chờ phản hồi (Waiting-For Tracker)
              </span>
              <span className="font-mono tabular-nums text-[11px] text-[#888888]">
                ({waitingForDeliverables.length})
              </span>
            </div>
            <span className="text-[11px] text-[#888888]">Phụ thuộc bên thứ ba</span>
          </button>

          {showWaitingFor && (
            <div className="border-t border-white/[0.06]">
              {waitingForDeliverables.length === 0 ? (
                <div className="px-5 py-4 text-xs text-[#666666]">
                  Không có hạng mục nào đang chờ phản hồi từ đối tác hoặc thành viên nhóm.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {waitingForDeliverables.map((del) => {
                    const space = spaceMap.get(del.space_id);
                    const linkedStakeholder = space?.stakeholder_id
                      ? stakeholderMap.get(space.stakeholder_id) || null
                      : null;
                    const urgency = getDeadlineUrgency(del.due_at, false);
                    const reminder = getMultiStageReminder(del.due_at, false);
                    const shouldBlur =
                      privacyMode && (del.is_sensitive || space?.is_sensitive || isWork);
                    const isReminderOpen = activeReminderId === del.id;

                    return (
                      <div key={del.id} className="px-5 py-3.5 space-y-3">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className={`min-w-0 flex-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                            <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#888888]">
                              <span className="font-mono font-semibold text-[#0099FF]">
                                {space?.code || 'CHUNG'}
                              </span>
                              <span aria-hidden="true" className="text-[#52525B]">·</span>
                              <span>{del.channel}</span>
                              {linkedStakeholder && (
                                <>
                                  <span aria-hidden="true" className="text-[#52525B]">·</span>
                                  <span className="text-[#A1A1AA]">{linkedStakeholder.name}</span>
                                </>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onSelectDeliverable(del.id)}
                              className="mt-0.5 text-left text-sm font-medium text-white hover:text-[#38BDF8] transition-colors cursor-pointer"
                            >
                              {del.title}
                            </button>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-[#888888]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-[#71717A]" strokeWidth={1.5} />
                                {formatVnDateTime(del.due_at)}
                              </span>
                              <span aria-hidden="true" className="text-[#52525B]">·</span>
                              <span
                                className={
                                  urgency.tone === 'error'
                                    ? 'text-red-400 font-medium'
                                    : urgency.tone === 'warning'
                                      ? 'text-amber-400 font-medium'
                                      : 'text-[#A1A1AA]'
                                }
                              >
                                {urgency.label}
                              </span>
                              <span aria-hidden="true" className="text-[#52525B]">·</span>
                              <span className="text-[11px] text-[#71717A]">{reminder.label}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleReminder(del)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                                isReminderOpen
                                  ? 'bg-[#0099FF] text-white border-[#0099FF]'
                                  : 'text-[#E4E4E7] bg-[#161616] hover:bg-white/[0.08] border-white/[0.10]'
                              }`}
                            >
                              <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                              {isReminderOpen ? 'Đóng mẫu nhắc' : 'Nhắc lịch sự'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadSingleIcs(del)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white bg-[#161616] hover:bg-white/[0.08] border border-white/[0.10] rounded-full whitespace-nowrap cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                              .ics
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleDone(del)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#161616] text-[#A1A1AA] hover:text-emerald-400 hover:border-emerald-500/40 border border-white/[0.10] rounded-full whitespace-nowrap cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              Đã chốt
                            </button>
                          </div>
                        </div>

                        {isReminderOpen && (
                          <div className="bg-[#161616] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white">
                                Mẫu tin nhắn nhắc tiến độ lịch sự
                                {linkedStakeholder ? ` — gửi ${linkedStakeholder.name}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyReminder(del.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-white/[0.08] border border-white/[0.12] rounded-full hover:bg-white/[0.14] cursor-pointer"
                              >
                                {copiedId === del.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
                                    Đã sao chép
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    Sao chép
                                  </>
                                )}
                              </button>
                            </div>
                            <textarea
                              rows={4}
                              value={reminderDrafts[del.id] || ''}
                              onChange={(e) =>
                                setReminderDrafts((prev) => ({
                                  ...prev,
                                  [del.id]: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-2 text-xs leading-relaxed bg-[#0D0D0D] border border-white/[0.10] rounded-lg text-[#E4E4E7] focus:outline-none focus:border-[#0099FF]/60"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Collapsible Secondary Desk Reference */}
      <section className="pt-1">
        <button
          type="button"
          onClick={() => setShowDeskSummary((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#888888] hover:text-white transition-colors cursor-pointer"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${showDeskSummary ? '' : '-rotate-90'}`}
            strokeWidth={1.5}
          />
          {showDeskSummary
            ? 'Thu gọn Danh bạ, Không gian & Ghi chép gần đây'
            : `Mở rộng Danh bạ (${stakeholders.length}), ${isWork ? 'Dự án' : 'Môn học'} (${spaces.length}) & Ghi chép gần đây`}
        </button>

        {showDeskSummary && (
          <div className="mt-4 space-y-6">
            {renderStakeholderSection()}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#888888]">
                    {isWork ? 'Dự án đang vận hành' : 'Môn học trong học kỳ'}
                  </h3>
                  <button
                    type="button"
                    onClick={onOpenRepository}
                    className="text-xs text-[#0099FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    Kho tài liệu
                    <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                </div>
                <div className="bg-[#111111] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06]">
                  {spaces.map((sp) => {
                    const spDocs = documents.filter((d) => d.space_id === sp.id).length;
                    const spRules = rules.filter((r) => r.space_id === sp.id).length;
                    const shouldBlur = privacyMode && (sp.is_sensitive || isWork);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => onSelectSpace(sp.id, 'notes')}
                        className="w-full text-left px-4 py-3 hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className={`min-w-0 ${shouldBlur ? 'privacy-blur' : ''}`}>
                          <div className="flex items-center gap-2">
                            <FolderOpen
                              className="w-3.5 h-3.5 text-[#0099FF] shrink-0"
                              strokeWidth={1.5}
                            />
                            <span className="font-mono text-xs font-medium text-[#A1A1AA]">
                              {sp.code}
                            </span>
                            <span className="text-sm font-medium text-white truncate">
                              {sp.name}
                            </span>
                          </div>
                          <div className="mt-0.5 pl-5.5 text-xs text-[#888888] tabular-nums">
                            {sp.semester_or_client} · {spDocs} tài liệu · {spRules} quy tắc
                          </div>
                        </div>
                        <ArrowRight
                          className="w-3.5 h-3.5 text-[#71717A] shrink-0"
                          strokeWidth={1.5}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#888888]">
                    Ghi chép cập nhật gần đây
                  </h3>
                  <button
                    type="button"
                    onClick={() => onOpenAuditor(deliverables[0]?.id)}
                    className="text-xs text-[#0099FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
                    AI Kiểm duyệt
                  </button>
                </div>
                <div className="bg-[#111111] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06]">
                  {recentNotes.length === 0 ? (
                    <div className="p-5 text-xs text-[#666666]">Chưa có ghi chép nào.</div>
                  ) : (
                    recentNotes.map((note) => {
                      const space = spaceMap.get(note.space_id);
                      const shouldBlur = privacyMode && (space?.is_sensitive || isWork);
                      return (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() => onSelectSpace(note.space_id, 'notes')}
                          className="w-full text-left px-4 py-3 hover:bg-white/[0.03] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                        >
                          <div className={`min-w-0 ${shouldBlur ? 'privacy-blur' : ''}`}>
                            <div className="flex items-center gap-2 text-xs text-[#888888]">
                              <FileText className="w-3.5 h-3.5 shrink-0 text-[#A1A1AA]" strokeWidth={1.5} />
                              <span className="font-mono">{space?.code || 'NOTE'}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatVnDateTime(note.updated_at)}
                              </span>
                            </div>
                            <div className="mt-0.5 text-sm font-medium text-white truncate">
                              {note.title}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
