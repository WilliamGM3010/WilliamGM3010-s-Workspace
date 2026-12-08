import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  AlignLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
import {
  addDaysToDateKey,
  buildDeliverableIcs,
  downloadIcsFile,
  formatVnDateTime,
  formatVnDayMonth,
  formatVnTimeHm,
  getDeadlineUrgency,
  getMultiStageReminder,
  getVietnamYearProgress,
  isDeliverableDone,
  parseDateKeyToUtcNoon,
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

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const COLOR_TAG_META: Record<
  DeliverableColorTag,
  { barHex: string; bgClass: string; textClass: string; label: string }
> = {
  ink: {
    barHex: '#1E3A5F',
    bgClass: 'bg-[#EEF2F6]',
    textClass: 'text-[#1E3A5F]',
    label: 'Xanh mực',
  },
  amber: {
    barHex: '#B45309',
    bgClass: 'bg-[#FEF7EC]',
    textClass: 'text-[#92400E]',
    label: 'Hổ phách',
  },
  crimson: {
    barHex: '#B91C1C',
    bgClass: 'bg-[#FDF2F2]',
    textClass: 'text-[#991B1B]',
    label: 'Đỏ trầm',
  },
  forest: {
    barHex: '#1B4332',
    bgClass: 'bg-[#EEF5F0]',
    textClass: 'text-[#1B4332]',
    label: 'Xanh rừng',
  },
  slate: {
    barHex: '#57534E',
    bgClass: 'bg-[#F3F2EE]',
    textClass: 'text-[#44403C]',
    label: 'Xám đá',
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
    accentHex: '#B91C1C',
    defaultColorTag: 'crimson',
    icon: 'flame',
  },
  {
    key: 'important',
    title: 'Quan trọng',
    shortLabel: 'Q2 · Quan trọng',
    accentHex: '#1E3A5F',
    defaultColorTag: 'ink',
    icon: 'calendar',
  },
  {
    key: 'urgent',
    title: 'Gấp',
    shortLabel: 'Q3 · Gấp',
    accentHex: '#B45309',
    defaultColorTag: 'amber',
    icon: 'zap',
  },
  {
    key: 'later',
    title: 'Để sau',
    shortLabel: 'Q4 · Để sau',
    accentHex: '#57534E',
    defaultColorTag: 'slate',
    icon: 'align',
  },
];

function getMondayOfDateKey(dateKey: string): string {
  const utc = parseDateKeyToUtcNoon(dateKey);
  const dow = utc.getUTCDay(); // 0=Sun..6=Sat
  const deltaToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysToDateKey(dateKey, deltaToMonday);
}

function getEffectiveColorTag(del: Deliverable): DeliverableColorTag {
  if (del.color_tag && COLOR_TAG_META[del.color_tag]) return del.color_tag;
  const quad = resolveDeliverableQuadrant(del);
  if (quad === 'urgent_important') return 'crimson';
  if (quad === 'important') return 'ink';
  if (quad === 'urgent') return 'amber';
  return 'slate';
}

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
  const [weekOffset, setWeekOffset] = useState(0);
  const [quickAddQuadrant, setQuickAddQuadrant] = useState<EisenhowerQuadrant | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickSpaceId, setQuickSpaceId] = useState<string>('');
  const [quickDueDate, setQuickDueDate] = useState<string>('');
  const [quickColorTag, setQuickColorTag] = useState<DeliverableColorTag>('ink');

  const [showWaitingFor, setShowWaitingFor] = useState(true);
  const [showCompletedInMatrix, setShowCompletedInMatrix] = useState(false);
  const [includeEventsInMatrix, setIncludeEventsInMatrix] = useState(false);
  const [calendarTypeFilter, setCalendarTypeFilter] = useState<'all' | 'deadline' | 'event'>('all');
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
  const accentHex = '#111111';
  const accentBtn = 'bg-[#111111] hover:bg-[#27272A] text-white';
  const accentText = 'text-[#111111]';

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

  // Khối B: 2-Week Calendar Grid starting on Monday of current week + weekOffset
  const calendarWindow = useMemo(() => {
    const baseMonday = getMondayOfDateKey(yearProgress.todayKey);
    const startKey = addDaysToDateKey(baseMonday, weekOffset * 7);
    const days: Array<{
      dateKey: string;
      dayNum: number;
      monthNum: number;
      isToday: boolean;
      isWeekend: boolean;
      weekIndex: number;
      colIndex: number;
    }> = [];

    for (let i = 0; i < 14; i++) {
      const dateKey = addDaysToDateKey(startKey, i);
      const [, m, d] = dateKey.split('-').map(Number);
      days.push({
        dateKey,
        dayNum: d,
        monthNum: m,
        isToday: dateKey === yearProgress.todayKey,
        isWeekend: i % 7 >= 5,
        weekIndex: Math.floor(i / 7),
        colIndex: i % 7,
      });
    }

    const endKey = days[13].dateKey;
    const rangeLabel = `${formatVnDayMonth(startKey)} – ${formatVnDayMonth(endKey)}`;

    return {
      startKey,
      endKey,
      rangeLabel,
      days,
      weeks: [days.slice(0, 7), days.slice(7, 14)],
    };
  }, [yearProgress.todayKey, weekOffset]);

  // Compute multi-day spanning bars + single-day items + deadline congestion radar
  const calendarData = useMemo(() => {
    const { startKey, endKey, weeks } = calendarWindow;

    type MultiDaySegment = {
      deliverable: Deliverable;
      startCol: number;
      spanCols: number;
      continuesLeft: boolean;
      continuesRight: boolean;
      colorTag: DeliverableColorTag;
    };

    const weekSpanningBars: [MultiDaySegment[], MultiDaySegment[]] = [[], []];
    const singleDayMap = new Map<string, Deliverable[]>();
    const dueCountByDay = new Map<string, number>();
    const inWindowIds = new Set<string>();
    let deadlineCountInWindow = 0;
    let eventCountInWindow = 0;

    const sorted = [...uniqueDeliverables].sort(
      (a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
    );

    for (const del of sorted) {
      const dueKey = toVnDateKey(del.due_at);
      if (!dueKey) continue;
      const startKeyDel = del.start_at ? toVnDateKey(del.start_at) : '';
      const hasValidRange = Boolean(startKeyDel && startKeyDel < dueKey);
      const effectiveStart = hasValidRange ? startKeyDel : dueKey;

      // Check overlap with 2-week window
      if (dueKey < startKey || effectiveStart > endKey) continue;
      inWindowIds.add(del.id);

      const itemType = resolveDeliverableItemType(del);
      if (itemType === 'event') {
        eventCountInWindow += 1;
      } else {
        deadlineCountInWindow += 1;
      }

      // Count ONLY open deadlines landing on each due day for congestion radar
      if (
        itemType === 'deadline' &&
        !isDeliverableDone(del.pipeline_stage) &&
        dueKey >= startKey &&
        dueKey <= endKey
      ) {
        dueCountByDay.set(dueKey, (dueCountByDay.get(dueKey) || 0) + 1);
      }

      // Apply user calendar filter for visible bars/cells
      if (calendarTypeFilter !== 'all' && itemType !== calendarTypeFilter) {
        continue;
      }

      if (hasValidRange) {
        weeks.forEach((weekDays, wIdx) => {
          const wStart = weekDays[0].dateKey;
          const wEnd = weekDays[6].dateKey;
          if (dueKey < wStart || effectiveStart > wEnd) return;

          const clampedStart = effectiveStart < wStart ? wStart : effectiveStart;
          const clampedEnd = dueKey > wEnd ? wEnd : dueKey;
          const startCol = weekDays.findIndex((d) => d.dateKey === clampedStart);
          const endCol = weekDays.findIndex((d) => d.dateKey === clampedEnd);
          if (startCol === -1 || endCol === -1) return;

          weekSpanningBars[wIdx].push({
            deliverable: del,
            startCol,
            spanCols: endCol - startCol + 1,
            continuesLeft: effectiveStart < wStart,
            continuesRight: dueKey > wEnd,
            colorTag: getEffectiveColorTag(del),
          });
        });
      } else {
        const list = singleDayMap.get(dueKey) || [];
        list.push(del);
        singleDayMap.set(dueKey, list);
      }
    }

    const congestedDays = Array.from(dueCountByDay.entries())
      .filter(([, count]) => count >= 3)
      .sort((a, b) => a[0].localeCompare(b[0]));

    return {
      weekSpanningBars,
      singleDayMap,
      dueCountByDay,
      totalInWindow: inWindowIds.size,
      deadlineCountInWindow,
      eventCountInWindow,
      congestedDays,
    };
  }, [calendarWindow, uniqueDeliverables, calendarTypeFilter]);

  // Khối C: Eisenhower 4-Quadrant buckets (default: Deadline only; optional includeEventsInMatrix)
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
    setQuickColorTag(cfg?.defaultColorTag || 'ink');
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
    const props = { className: 'w-4 h-4 shrink-0', strokeWidth: 1.5, style: { color: colorHex } };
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
            <Users className="w-4 h-4 text-[#57534E]" strokeWidth={1.5} />
            <h2 className="text-base font-semibold tracking-tight text-[#18181B]">
              Danh bạ &amp; Quy ước làm việc (Stakeholder Mini-CRM)
            </h2>
          </div>
          <p className="text-xs text-[#57534E] mt-0.5">
            Lưu thông tin liên hệ và quy ước phi chính thức của{' '}
            {isWork ? 'Khách hàng, Quản lý & Đối tác' : 'Giảng viên & Trợ giảng'}, gắn trực tiếp với từng không gian.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateStakeholder}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#18181B] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#F0EEE8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5 text-[#57534E]" strokeWidth={1.5} />
          Thêm liên hệ mới
        </button>
      </div>

      {showStakeholderForm && (
        <form
          onSubmit={handleSaveStakeholder}
          className="bg-white border border-[#E2DFD7] rounded-md p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-2.5">
            <span className="text-xs font-semibold text-[#18181B]">
              {editingStakeholderId
                ? 'Cập nhật thông tin liên hệ'
                : 'Thêm người phụ trách / đối tác mới'}
            </span>
            <button
              type="button"
              onClick={() => setShowStakeholderForm(false)}
              className="text-[#57534E] hover:text-[#18181B] cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1">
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
                className="w-full px-3 py-2 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                Vai trò / Chức vụ
              </label>
              <input
                type="text"
                value={stRole}
                onChange={(e) => setStRole(e.target.value)}
                placeholder={
                  isWork ? 'Account Director · NovaRetail' : 'Giảng viên phụ trách học phần'
                }
                className="w-full px-3 py-2 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                Phương thức liên lạc (Email, Zalo, Slack, Khung giờ tiếp nhận)
              </label>
              <input
                type="text"
                value={stContact}
                onChange={(e) => setStContact(e.target.value)}
                placeholder="VD: email@company.vn · Slack #client-q4 (phản hồi 9h–17h)"
                className="w-full px-3 py-2 text-xs font-mono bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                Quy ước làm việc phi chính thức (Unspoken Rules)
              </label>
              <textarea
                rows={2}
                value={stUnspokenRules}
                onChange={(e) => setStUnspokenRules(e.target.value)}
                placeholder="VD: Tiêu đề email bắt buộc có [Mã dự án], luôn xuất file PDF, không gửi tin sau 20h..."
                className="w-full px-3 py-2 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />
            </div>

            {spaces.length > 0 && (
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#57534E] mb-1.5">
                  Gắn với {isWork ? 'Dự án / Khách hàng' : 'Môn học'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {spaces.map((sp) => {
                    const checked = stLinkedSpaceIds.includes(sp.id);
                    return (
                      <label
                        key={sp.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border cursor-pointer ${
                          checked
                            ? 'bg-[#F0EEE8] border-[#18181B] text-[#18181B] font-medium'
                            : 'bg-[#F7F6F2] border-[#E2DFD7] text-[#57534E]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLinkedSpace(sp.id)}
                          className="accent-[#1E3A5F]"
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

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2DFD7]">
            <button
              type="button"
              onClick={() => setShowStakeholderForm(false)}
              className="px-3 py-1.5 text-xs text-[#57534E] hover:text-[#18181B] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className={`px-4 py-1.5 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
            >
              {editingStakeholderId ? 'Lưu thay đổi' : 'Lưu liên hệ'}
            </button>
          </div>
        </form>
      )}

      {stakeholders.length === 0 ? (
        <div className="bg-white border border-[#E2DFD7] rounded-md p-8 text-center space-y-2.5">
          <p className="text-xs text-[#57534E]">
            Chưa có danh bạ bên liên quan nào trong không gian này.
          </p>
          <button
            type="button"
            onClick={openCreateStakeholder}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
          >
            + Thêm liên hệ đầu tiên
          </button>
        </div>
      ) : (
        <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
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
                    <span className="font-semibold text-[#18181B] text-sm">{st.name}</span>
                    <span aria-hidden="true" className="text-[#8A857C]">
                      ·
                    </span>
                    <span className="text-[#57534E]">{st.role}</span>
                    {linkedSpaces.length > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#8A857C]">
                          ·
                        </span>
                        <span className="font-mono text-[#18181B]">
                          {linkedSpaces.map((sp) => sp.code).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  {st.contact_info && (
                    <div className="text-xs font-mono text-[#57534E]">{st.contact_info}</div>
                  )}
                  {st.unspoken_rules_text && (
                    <p className="text-xs text-[#18181B] leading-relaxed pt-1">
                      <span className="text-[#57534E] font-medium">Quy ước: </span>
                      {st.unspoken_rules_text}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditStakeholder(st)}
                    aria-label={`Chỉnh sửa ${st.name}`}
                    className="p-1.5 text-[#57534E] hover:text-[#18181B] hover:bg-[#F0EEE8] rounded cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteStakeholder(st.id)}
                    aria-label={`Xóa ${st.name}`}
                    className="p-1.5 text-[#57534E] hover:text-[#B42318] hover:bg-[#FEF3F2] rounded cursor-pointer"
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

  // Dedicated Contacts / Unspoken Rules view (accessible from Work Mode sidebar)
  if (sectionMode === 'contacts') {
    return (
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-7 space-y-6">
        <div className="pb-5 border-b border-[#E2DFD7]">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            {workspace.name}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#18181B]">
            Danh bạ &amp; Quy ước đối tác
          </h1>
        </div>
        {renderStakeholderSection()}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-10 space-y-10">
      {/* Editorial Hero Header: Bold × Light + Minimal * Pills */}
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="space-y-3">
            <h1 className="text-4xl md:text-5xl leading-[1.1] tracking-tight text-[#111111]">
              <span className="font-bold">Hôm nay</span>{' '}
              <span className="font-light">{todayEditorialDate}</span>
            </h1>

            {/* Minimal * Metric Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-xs text-[#111111]">
                <span className="font-mono text-[#71717A]" aria-hidden="true">*</span>
                <span className="font-mono font-semibold tabular-nums">{totalOpenCount}</span>
                <span className="text-[#71717A]">việc đang mở</span>
              </span>
              {urgentOpenCount > 0 && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-xs text-[#111111]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#B91C1C]" aria-hidden="true" />
                  <span className="font-mono font-semibold tabular-nums">{urgentOpenCount}</span>
                  <span className="text-[#71717A]">việc gấp</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-xs text-[#111111]">
                <span className="font-mono text-[#71717A]" aria-hidden="true">*</span>
                <span className="font-mono font-semibold tabular-nums">{yearProgress.percent}%</span>
                <span className="text-[#71717A]">năm {yearProgress.year}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-xs text-[#111111]">
                {isWork ? (
                  <Lock className="w-3 h-3 text-[#111111]" strokeWidth={1.75} />
                ) : (
                  <span className="font-mono text-[#71717A]" aria-hidden="true">*</span>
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#111111] bg-white border-[1.5px] border-[#111111] rounded-lg hover:bg-[#111111] hover:text-white transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <FileBarChart2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                {weeklyReviewLoading ? 'Đang tổng kết...' : 'Tổng kết tuần (AI)'}
              </button>
            )}

            {flags.enable_calendar_sync && (
              <button
                type="button"
                onClick={onOpenCalendarSync || handleDownloadAllIcs}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#111111] bg-white border border-[#E4E4E7] hover:border-[#111111] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    calendarSyncConnected ? 'bg-[#15803D]' : 'bg-[#A1A1AA]'
                  }`}
                  aria-hidden="true"
                />
                <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                {calendarSyncBusy ? 'Đang đồng bộ...' : 'Đồng bộ Lịch'}
              </button>
            )}

            {flags.aiCaptureModal && (
              <button
                type="button"
                onClick={onOpenCapture}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${accentBtn}`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                Nạp nhanh
              </button>
            )}
          </div>
        </div>

        {/* HERO OMNI-BAR (Large Monochrome Search & AI Capture Bar) */}
        {flags.aiCaptureModal && (
          <form onSubmit={handleOmniSubmit} className="w-full pt-1">
            <div className="w-full min-h-[56px] py-2.5 px-5 bg-white border-[1.5px] border-[#111111] rounded-xl flex items-center gap-3.5 transition-shadow focus-within:ring-2 focus-within:ring-[#111111]/10">
              <Search
                className="w-5 h-5 text-[#111111] shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <input
                type="text"
                value={omniInput}
                onChange={(e) => setOmniInput(e.target.value)}
                placeholder="Tìm tài liệu, quy tắc, đầu việc hoặc dán tin nhắn giao bài..."
                aria-label="Tìm kiếm hoặc dán tin nhắn giao bài"
                className="flex-1 min-w-0 bg-transparent text-base text-[#111111] placeholder:text-[#71717A] focus:outline-none"
              />
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="hidden sm:inline-flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => triggerOmniBar('search', false)}
                    className="px-2 py-1 rounded-md text-[#71717A] hover:text-[#111111] hover:bg-[#F4F4F5] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Tìm kiếm
                  </button>
                  <span className="h-3.5 w-px bg-[#E4E4E7]" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => triggerOmniBar('quick', true)}
                    className="px-2 py-1 rounded-md text-[#71717A] hover:text-[#111111] hover:bg-[#F4F4F5] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Bóc tách AI
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => triggerOmniBar('search', false)}
                  title="Mở hộp thoại tìm kiếm & AI Inbox đầy đủ"
                  className="font-mono text-xs border border-[#E4E4E7] bg-[#F9F9F9] hover:border-[#111111] hover:text-[#111111] px-2 py-1 rounded-md text-[#71717A] transition-colors cursor-pointer whitespace-nowrap"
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
      <section className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-3.5">
        <div className="flex items-baseline justify-between gap-4">
          <div className="text-2xl font-bold tracking-tight text-[#111111]">
            {yearProgress.year}
          </div>
          <div className="text-lg font-semibold font-mono tabular-nums text-[#111111]">
            {yearProgress.percent}%
          </div>
        </div>

        <div
          className="w-full h-2 bg-[#EFEFEF] rounded-[2px] overflow-hidden"
          role="progressbar"
          aria-valuenow={yearProgress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Tiến độ năm ${yearProgress.year}`}
        >
          <div
            className="h-full transition-all duration-300"
            style={{
              width: `${yearProgress.percent}%`,
              backgroundColor: accentHex,
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-4 text-xs text-[#71717A] font-mono tabular-nums">
          <span>
            {yearProgress.percent}% năm đã trôi qua ({yearProgress.dayOfYear}/
            {yearProgress.totalDays})
          </span>
          <span>còn {yearProgress.remainingDays} ngày</span>
        </div>
      </section>
      )}

      {/* KHỐI B — LỊCH 2 TUẦN & RADAR TRÙNG DEADLINE (2-Week Calendar Grid) */}
      {flags.homeTwoWeekCalendar && (
      <section className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-4">
        {/* Calendar Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-bold text-[#111111] tracking-tight">
              Lịch 2 tuần
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#71717A]">
              {calendarWindow.rangeLabel}
            </span>
            <div className="inline-flex items-center border border-[#E4E4E7] rounded-md bg-[#F9F9F9]">
              <button
                type="button"
                onClick={() => setWeekOffset((w) => w - 1)}
                aria-label="Tuần trước"
                className="p-1 text-[#71717A] hover:text-[#111111] hover:bg-[#EFEFEF] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => setWeekOffset(0)}
                className="px-2.5 py-0.5 text-[11px] font-medium text-[#111111] hover:bg-[#EFEFEF] border-x border-[#E4E4E7] transition-colors cursor-pointer whitespace-nowrap"
              >
                Hôm nay
              </button>
              <button
                type="button"
                onClick={() => setWeekOffset((w) => w + 1)}
                aria-label="Tuần sau"
                className="p-1 text-[#71717A] hover:text-[#111111] hover:bg-[#EFEFEF] transition-colors cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            {/* Segmented Filter: Tất cả | Deadline | Sự kiện */}
            <div
              role="group"
              aria-label="Lọc loại mục trên lịch 2 tuần"
              className="inline-flex items-center border border-[#E4E4E7] rounded-md bg-[#F9F9F9] p-0.5"
            >
              {(
                [
                  { key: 'all', label: 'Tất cả' },
                  { key: 'deadline', label: 'Deadline' },
                  { key: 'event', label: 'Sự kiện' },
                ] as const
              ).map((opt) => {
                const active = calendarTypeFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCalendarTypeFilter(opt.key)}
                    className={`px-2.5 py-0.5 text-[11px] font-medium rounded-[4px] transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#111111] text-[#FFFFFF]'
                        : 'text-[#71717A] hover:text-[#111111]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {calendarData.congestedDays.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectCalendarDate(calendarData.congestedDays[0][0])}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#B91C1C] bg-[#FFFFFF] border border-[#B91C1C]/40 rounded cursor-pointer whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                Cảnh báo dồn lịch ({formatVnDayMonth(calendarData.congestedDays[0][0])}:{' '}
                <span className="font-mono tabular-nums">
                  {calendarData.congestedDays[0][1]}
                </span>{' '}
                hạn)
              </button>
            )}
            <span className="font-mono tabular-nums text-[11px] text-[#52525B] bg-[#F9F9F9] border border-[#E4E4E7] px-2.5 py-1 rounded">
              <strong className="font-semibold text-[#111111]">
                {calendarData.deadlineCountInWindow}
              </strong>{' '}
              hạn ·{' '}
              <strong className="font-semibold text-[#111111]">
                {calendarData.eventCountInWindow}
              </strong>{' '}
              sự kiện
            </span>
          </div>
        </div>

        {/* 7-Column Weekday Header + 2-Week Rows */}
        <div className="overflow-x-auto">
          <div className="min-w-[640px] border border-[#E2DFD7] rounded overflow-hidden">
            {/* Weekday Labels */}
            <div className="grid grid-cols-7 bg-[#F7F6F2] border-b border-[#E2DFD7]">
              {WEEKDAY_LABELS.map((label, idx) => (
                <div
                  key={label}
                  className={`px-2.5 py-1.5 text-[11px] font-mono font-semibold text-center ${
                    idx >= 5 ? 'text-[#8A857C]' : 'text-[#57534E]'
                  } ${idx > 0 ? 'border-l border-[#E2DFD7]' : ''}`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* 2 Week Rows */}
            {calendarWindow.weeks.map((weekDays, wIdx) => {
              const spanningBars = calendarData.weekSpanningBars[wIdx];
              return (
                <div
                  key={weekDays[0].dateKey}
                  className={wIdx > 0 ? 'border-t border-[#E2DFD7]' : ''}
                >
                  {/* Multi-day Spanning Bars Track (when deliverables have start_at < due_at) */}
                  {spanningBars.length > 0 && (
                    <div className="bg-[#F9F9F9] border-b border-[#E4E4E7] px-0 py-1.5 space-y-1">
                      {spanningBars.map((seg) => {
                        const sp = spaceMap.get(seg.deliverable.space_id);
                        const done = isDeliverableDone(seg.deliverable.pipeline_stage);
                        const itemType = resolveDeliverableItemType(seg.deliverable);
                        const isEvent = itemType === 'event';
                        const dueKeySeg = toVnDateKey(seg.deliverable.due_at);
                        const isOverdueDeadline =
                          !isEvent && !done && Boolean(dueKeySeg && dueKeySeg < yearProgress.todayKey);
                        const shouldBlur =
                          privacyMode &&
                          (seg.deliverable.is_sensitive || sp?.is_sensitive || isWork);
                        const isSelected = selectedDeliverableId === seg.deliverable.id;

                        return (
                          <div key={`${wIdx}-${seg.deliverable.id}`} className="grid grid-cols-7 px-1">
                            <button
                              type="button"
                              onClick={() => onSelectDeliverable(seg.deliverable.id)}
                              style={{
                                gridColumn: `${seg.startCol + 1} / span ${seg.spanCols}`,
                              }}
                              title={`${isEvent ? 'Sự kiện' : 'Deadline'} · ${sp?.code || ''} · ${seg.deliverable.title}`}
                              className={`flex items-center gap-1.5 text-left px-2 py-0.5 text-[11px] truncate border transition-colors cursor-pointer ${
                                isEvent
                                  ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#3F3F46] font-normal hover:border-[#A1A1AA]'
                                  : `bg-[#FFFFFF] border-[#E4E4E7] border-l-[3px] ${
                                      isOverdueDeadline ? 'border-l-[#B91C1C]' : 'border-l-[#111111]'
                                    } text-[#111111] font-medium hover:border-[#111111]`
                              } ${
                                seg.continuesLeft ? 'rounded-l-none' : 'rounded-l-[3px]'
                              } ${seg.continuesRight ? 'rounded-r-none' : 'rounded-r-[3px]'} ${
                                isSelected ? 'ring-1 ring-[#111111]' : ''
                              } ${done ? 'opacity-55 line-through' : ''} ${
                                shouldBlur ? 'privacy-blur' : ''
                              }`}
                            >
                              {isEvent && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full border border-[#71717A] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="font-mono text-[10px] text-[#71717A] shrink-0">
                                {sp?.code || (isEvent ? 'CAL' : 'TASK')}
                              </span>
                              <span className="truncate">{seg.deliverable.title}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 7 Day Cells */}
                  <div className="grid grid-cols-7">
                    {weekDays.map((day, colIdx) => {
                      const dayItems = calendarData.singleDayMap.get(day.dateKey) || [];
                      const openDueHere = calendarData.dueCountByDay.get(day.dateKey) || 0;
                      const isCongested = openDueHere >= 3;
                      const isSelectedDay = selectedCalendarDate === day.dateKey;
                      const visibleItems = dayItems.slice(0, 2);
                      const overflowCount = Math.max(0, dayItems.length - 2);

                      return (
                        <div
                          key={day.dateKey}
                          onClick={() => onSelectCalendarDate(day.dateKey)}
                          className={`min-h-[96px] p-2 flex flex-col justify-between transition-colors cursor-pointer ${
                            colIdx > 0 ? 'border-l border-[#E2DFD7]' : ''
                          } ${
                            isSelectedDay
                              ? 'bg-[#F0EEE8]'
                              : day.isWeekend
                                ? 'bg-[#FAF9F6] hover:bg-[#F5F3EE]'
                                : 'bg-white hover:bg-[#FAF9F6]'
                          }`}
                        >
                          <div className="space-y-1.5">
                            {/* Day Number Row */}
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`inline-flex items-center justify-center font-mono tabular-nums text-[11px] leading-none ${
                                  day.isToday
                                    ? 'bg-[#18181B] text-white font-semibold px-1.5 py-1 rounded-[3px]'
                                    : 'text-[#57534E] font-medium'
                                }`}
                              >
                                {day.dayNum === 1 || (wIdx === 0 && colIdx === 0)
                                  ? `${day.dayNum}/${day.monthNum}`
                                  : day.dayNum}
                              </span>

                              {isCongested && (
                                <span
                                  title={`Ngày có ${openDueHere} hạn nộp`}
                                  className="text-[10px] font-mono tabular-nums font-semibold text-[#B42318]"
                                >
                                  {openDueHere} hạn
                                </span>
                              )}
                            </div>

                            {/* Single-Day Task / Event Bars (Max 2 visible + "+N") */}
                            <div className="space-y-1">
                              {visibleItems.map((del) => {
                                const sp = spaceMap.get(del.space_id);
                                const done = isDeliverableDone(del.pipeline_stage);
                                const itemType = resolveDeliverableItemType(del);
                                const isEvent = itemType === 'event';
                                const dueKeyDel = toVnDateKey(del.due_at);
                                const isOverdueDeadline =
                                  !isEvent &&
                                  !done &&
                                  Boolean(dueKeyDel && dueKeyDel < yearProgress.todayKey);
                                const eventTimeHm = isEvent
                                  ? formatVnTimeHm(del.start_at || del.due_at)
                                  : '';
                                const shouldBlur =
                                  privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
                                const isSel = selectedDeliverableId === del.id;

                                return (
                                  <button
                                    key={del.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelectDeliverable(del.id);
                                    }}
                                    title={`${isEvent ? 'Sự kiện' : 'Deadline'}${eventTimeHm ? ` (${eventTimeHm})` : ''} · ${sp?.code || ''} · ${del.title}`}
                                    className={`w-full flex items-center gap-1 text-left px-1.5 py-0.5 text-[11px] leading-tight rounded-[2px] border transition-colors cursor-pointer ${
                                      isEvent
                                        ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#3F3F46] font-normal hover:border-[#A1A1AA]'
                                        : `bg-[#FFFFFF] border-[#E4E4E7] border-l-[3px] ${
                                            isOverdueDeadline
                                              ? 'border-l-[#B91C1C]'
                                              : 'border-l-[#111111]'
                                          } text-[#111111] font-medium hover:border-[#111111]`
                                    } ${isSel ? 'ring-1 ring-[#111111]' : ''} ${
                                      done ? 'opacity-55 line-through' : ''
                                    } ${shouldBlur ? 'privacy-blur' : ''}`}
                                  >
                                    {isEvent &&
                                      (eventTimeHm ? (
                                        <span className="font-mono text-[10px] tabular-nums text-[#71717A] shrink-0">
                                          {eventTimeHm}
                                        </span>
                                      ) : (
                                        <span
                                          className="w-1.5 h-1.5 rounded-full border border-[#71717A] shrink-0"
                                          aria-hidden="true"
                                        />
                                      ))}
                                    <span className="truncate">{del.title}</span>
                                  </button>
                                );
                              })}

                              {overflowCount > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectCalendarDate(day.dateKey);
                                  }}
                                  className="w-full text-left px-1 text-[10px] font-mono tabular-nums font-semibold text-[#57534E] hover:text-[#18181B] cursor-pointer"
                                >
                                  +{overflowCount} việc khác
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      )}

      {/* KHỐI C — MA TRẬN EISENHOWER 4 Ô (2×2 Grid) */}
      {flags.homeEisenhowerMatrix && (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#18181B] tracking-tight">
              Ma trận Eisenhower
            </h2>
            <p className="text-xs text-[#57534E]">
              Phân loại 4 mức ưu tiên — tích hoàn thành tại chỗ hoặc chuyển nhanh ô, đồng bộ hai chiều với lịch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#52525B] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showCompletedInMatrix}
                onChange={(e) => setShowCompletedInMatrix(e.target.checked)}
                className="accent-[#111111]"
              />
              Hiện việc đã xong
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-[#52525B] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeEventsInMatrix}
                onChange={(e) => setIncludeEventsInMatrix(e.target.checked)}
                className="accent-[#111111]"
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
                className="bg-white border border-[#E2DFD7] rounded-md flex flex-col"
              >
                {/* Quadrant Header */}
                <div className="px-4 py-3 border-b border-[#E2DFD7] flex items-center justify-between gap-2">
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
                    <span className="font-mono tabular-nums text-xs font-semibold text-[#57534E]">
                      {bucket.open.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        isAddingHere ? setQuickAddQuadrant(null) : openQuickAdd(quad.key)
                      }
                      aria-label={`Thêm việc nhanh vào ô ${quad.title}`}
                      title={`Thêm việc vào "${quad.title}"`}
                      className="p-1 text-[#57534E] hover:text-[#18181B] hover:bg-[#F0EEE8] border border-[#E2DFD7] rounded transition-colors cursor-pointer"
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
                    className="px-4 py-3 bg-[#F7F6F2] border-b border-[#E2DFD7] space-y-2.5"
                  >
                    <input
                      type="text"
                      required
                      autoFocus
                      value={quickTitle}
                      onChange={(e) => setQuickTitle(e.target.value)}
                      placeholder={`Tên đầu việc mới cho "${quad.title}"...`}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2DFD7] rounded text-[#18181B] focus:outline-none focus:border-[#18181B]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={quickSpaceId}
                        onChange={(e) => setQuickSpaceId(e.target.value)}
                        className="px-2 py-1.5 text-[11px] bg-white border border-[#E2DFD7] rounded text-[#18181B]"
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
                        className="px-2 py-1.5 text-[11px] font-mono bg-white border border-[#E2DFD7] rounded text-[#18181B]"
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
                            className={`w-4 h-4 rounded-sm cursor-pointer ${
                              quickColorTag === tag
                                ? 'ring-2 ring-offset-1 ring-[#18181B]'
                                : 'opacity-65 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        type="submit"
                        className={`px-3 py-1 text-[11px] font-medium rounded cursor-pointer ${accentBtn}`}
                      >
                        Thêm việc
                      </button>
                    </div>
                  </form>
                )}

                {/* Task Rows or Calm Empty State */}
                {visibleList.length === 0 ? (
                  <div className="flex-1 px-4 py-8 flex items-center justify-center gap-1.5 text-xs text-[#8A857C]">
                    <Check className="w-3.5 h-3.5 text-[#8A857C]" strokeWidth={1.5} />
                    <span>Sạch việc</span>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E2DFD7]">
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
                          className={`px-3.5 py-2.5 flex items-center gap-2.5 transition-colors ${
                            isSelected ? 'bg-[#F0EEE8]' : 'hover:bg-[#FAF9F6]'
                          }`}
                        >
                          {/* Instant Complete Checkbox */}
                          <button
                            type="button"
                            onClick={() => handleToggleDone(del)}
                            aria-label={done ? 'Mở lại đầu việc' : 'Đánh dấu hoàn thành'}
                            className={`w-4 h-4 rounded-[3px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              done
                                ? 'bg-[#166534] border-[#166534] text-white'
                                : 'bg-white border-[#C8C3B8] hover:border-[#18181B]'
                            }`}
                          >
                            {done && <Check className="w-3 h-3" strokeWidth={2} />}
                          </button>

                          {/* Title + Space Code (Click opens Sidecar Inspector) */}
                          <button
                            type="button"
                            onClick={() => onSelectDeliverable(del.id)}
                            className={`min-w-0 flex-1 text-left cursor-pointer ${
                              shouldBlur ? 'privacy-blur' : ''
                            }`}
                          >
                            <div
                              className={`text-xs font-medium truncate ${
                                done ? 'line-through text-[#8A857C]' : 'text-[#18181B]'
                              }`}
                            >
                              {del.title}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-[#71717A] mt-0.5">
                              <span className="font-mono font-medium text-[#52525B]">
                                {sp?.code || 'CHUNG'}
                              </span>
                              {resolveDeliverableItemType(del) === 'event' && (
                                <span className="font-mono text-[9px] uppercase tracking-wider px-1 py-0.2 bg-[#F4F4F5] border border-[#E4E4E7] rounded text-[#52525B]">
                                  Sự kiện
                                </span>
                              )}
                              {del.direction === 'waiting_for' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#B45309]">Chờ phản hồi</span>
                                </>
                              )}
                            </div>
                          </button>

                          {/* Compact Due Date */}
                          <span
                            className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                              isOverdue
                                ? 'text-[#B91C1C] font-semibold'
                                : isDueToday
                                  ? 'text-[#B45309] font-semibold'
                                  : 'text-[#8A857C]'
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
                            className="w-[26px] h-6 text-[10px] bg-[#F7F6F2] hover:bg-[#EFECE6] border border-[#E2DFD7] rounded text-[#57534E] cursor-pointer shrink-0 px-0.5"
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

      {/* COLLAPSIBLE WAITING-FOR TRACKER (Preserved below Matrix) */}
      {flags.homeWaitingFor && (
      <section className="bg-white border border-[#E2DFD7] rounded-md overflow-hidden">
        <button
          type="button"
          onClick={() => setShowWaitingFor((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF9F6] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <ChevronDown
              className={`w-4 h-4 text-[#8A857C] transition-transform ${
                showWaitingFor ? '' : '-rotate-90'
              }`}
              strokeWidth={1.5}
            />
            <span className="text-xs font-semibold text-[#18181B]">
              Hàng chờ phản hồi (Waiting-For Tracker)
            </span>
            <span className="font-mono tabular-nums text-[11px] text-[#8A857C]">
              ({waitingForDeliverables.length})
            </span>
          </div>
          <span className="text-[11px] text-[#8A857C]">Phụ thuộc bên thứ ba</span>
        </button>

        {showWaitingFor && (
          <div className="border-t border-[#E2DFD7]">
            {waitingForDeliverables.length === 0 ? (
              <div className="px-5 py-4 text-xs text-[#8A857C]">
                Không có hạng mục nào đang chờ phản hồi từ đối tác hoặc thành viên nhóm.
              </div>
            ) : (
              <div className="divide-y divide-[#E2DFD7]">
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
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#57534E]">
                            <span className="font-mono font-semibold text-[#18181B]">
                              {space?.code || 'CHUNG'}
                            </span>
                            <span aria-hidden="true" className="text-[#8A857C]">
                              ·
                            </span>
                            <span>{del.channel}</span>
                            {linkedStakeholder && (
                              <>
                                <span aria-hidden="true" className="text-[#8A857C]">
                                  ·
                                </span>
                                <span>{linkedStakeholder.name}</span>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectDeliverable(del.id)}
                            className="mt-0.5 text-left text-sm font-medium text-[#18181B] hover:underline cursor-pointer"
                          >
                            {del.title}
                          </button>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-[#57534E]">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-[#8A857C]" strokeWidth={1.5} />
                              {formatVnDateTime(del.due_at)}
                            </span>
                            <span aria-hidden="true" className="text-[#8A857C]">
                              ·
                            </span>
                            <span
                              className={
                                urgency.tone === 'error'
                                  ? 'text-[#B42318] font-medium'
                                  : urgency.tone === 'warning'
                                    ? 'text-[#B54708] font-medium'
                                    : 'text-[#57534E]'
                              }
                            >
                              {urgency.label}
                            </span>
                            <span aria-hidden="true" className="text-[#8A857C]">
                              ·
                            </span>
                            <span className="text-[11px] text-[#8A857C]">{reminder.label}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleReminder(del)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                              isReminderOpen
                                ? `${accentBtn} border-transparent`
                                : 'text-[#18181B] bg-white hover:bg-[#F0EEE8] border-[#E2DFD7]'
                            }`}
                          >
                            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                            {isReminderOpen ? 'Đóng mẫu nhắc' : 'Nhắc lịch sự'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSingleIcs(del)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#57534E] hover:text-[#18181B] bg-[#F7F6F2] hover:bg-[#F0EEE8] border border-[#E2DFD7] rounded whitespace-nowrap cursor-pointer"
                          >
                            <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                            .ics
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleDone(del)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white text-[#57534E] hover:text-[#166534] hover:border-[#166534] border border-[#E2DFD7] rounded whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            Đã chốt
                          </button>
                        </div>
                      </div>

                      {isReminderOpen && (
                        <div className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-md p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#18181B]">
                              Mẫu tin nhắn nhắc tiến độ lịch sự
                              {linkedStakeholder ? ` — gửi ${linkedStakeholder.name}` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyReminder(del.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#18181B] bg-white border border-[#E2DFD7] rounded hover:bg-[#F0EEE8] cursor-pointer"
                            >
                              {copiedId === del.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#166534]" strokeWidth={1.5} />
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
                            className="w-full px-3 py-2 text-xs leading-relaxed bg-white border border-[#E2DFD7] rounded text-[#18181B] focus:outline-none focus:border-[#1E3A5F]"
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

      {/* Collapsible Secondary Desk Reference (Spaces, Recent Notes & Stakeholders) */}
      <section className="pt-1">
        <button
          type="button"
          onClick={() => setShowDeskSummary((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E] hover:text-[#18181B] cursor-pointer"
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
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                    {isWork ? 'Dự án đang vận hành' : 'Môn học trong học kỳ'}
                  </h3>
                  <button
                    type="button"
                    onClick={onOpenRepository}
                    className={`text-xs hover:underline inline-flex items-center gap-1 cursor-pointer ${accentText}`}
                  >
                    Kho tài liệu
                    <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                </div>
                <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                  {spaces.map((sp) => {
                    const spDocs = documents.filter((d) => d.space_id === sp.id).length;
                    const spRules = rules.filter((r) => r.space_id === sp.id).length;
                    const shouldBlur = privacyMode && (sp.is_sensitive || isWork);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => onSelectSpace(sp.id, 'notes')}
                        className="w-full text-left px-4 py-3 hover:bg-[#F7F6F2] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className={`min-w-0 ${shouldBlur ? 'privacy-blur' : ''}`}>
                          <div className="flex items-center gap-2">
                            <FolderOpen
                              className="w-3.5 h-3.5 text-[#8A857C] shrink-0"
                              strokeWidth={1.5}
                            />
                            <span className="font-mono text-xs font-medium text-[#57534E]">
                              {sp.code}
                            </span>
                            <span className="text-sm font-medium text-[#18181B] truncate">
                              {sp.name}
                            </span>
                          </div>
                          <div className="mt-0.5 pl-5.5 text-xs text-[#8A857C] tabular-nums">
                            {sp.semester_or_client} · {spDocs} tài liệu · {spRules} quy tắc
                          </div>
                        </div>
                        <ArrowRight
                          className="w-3.5 h-3.5 text-[#8A857C] shrink-0"
                          strokeWidth={1.5}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                    Ghi chép cập nhật gần đây
                  </h3>
                  <button
                    type="button"
                    onClick={() => onOpenAuditor(deliverables[0]?.id)}
                    className={`text-xs hover:underline inline-flex items-center gap-1 cursor-pointer ${accentText}`}
                  >
                    <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
                    AI Kiểm duyệt
                  </button>
                </div>
                <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                  {recentNotes.length === 0 ? (
                    <div className="p-5 text-xs text-[#57534E]">Chưa có ghi chép nào.</div>
                  ) : (
                    recentNotes.map((note) => {
                      const space = spaceMap.get(note.space_id);
                      const shouldBlur = privacyMode && (space?.is_sensitive || isWork);
                      return (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() => onSelectSpace(note.space_id, 'notes')}
                          className="w-full text-left px-4 py-3 hover:bg-[#F7F6F2] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                        >
                          <div className={`min-w-0 ${shouldBlur ? 'privacy-blur' : ''}`}>
                            <div className="flex items-center gap-2 text-xs text-[#8A857C]">
                              <FileText className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                              <span className="font-mono">{space?.code || 'NOTE'}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatVnDateTime(note.updated_at)}
                              </span>
                            </div>
                            <div className="mt-0.5 text-sm font-medium text-[#18181B] truncate">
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
