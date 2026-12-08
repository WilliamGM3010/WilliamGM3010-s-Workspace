import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Copy,
  FileText,
  FolderOpen,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DocumentItem,
  NoteItem,
  Space,
  Stakeholder,
  Workspace,
} from '../types/schema';
import { generateId } from '../services/storage';
import {
  buildDeliverableIcs,
  downloadIcsFile,
  formatVnDateTime,
  getDeadlineUrgency,
  getMultiStageReminder,
  isDeliverableDone,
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
  onOpenCapture: () => void;
  onSelectSpace: (spaceId: string, tab?: 'notes' | 'documents' | 'rules' | 'deliverables') => void;
  onOpenAuditor: (deliverableId?: string) => void;
  onOpenRepository: () => void;
  onCreateStakeholder: (stakeholder: Stakeholder) => void;
  onUpdateStakeholder: (stakeholder: Stakeholder) => void;
  onDeleteStakeholder: (stakeholderId: string) => void;
  onUpdateSpace: (space: Space) => void;
}

type RunwayTab = 'mine' | 'waiting_for';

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
  onOpenCapture,
  onSelectSpace,
  onOpenAuditor,
  onOpenRepository,
  onCreateStakeholder,
  onUpdateStakeholder,
  onDeleteStakeholder,
  onUpdateSpace,
}: TodayViewProps) {
  // 100% Hooks declared unconditionally at top
  const [runwayTab, setRunwayTab] = useState<RunwayTab>('mine');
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

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const stakeholderMap = useMemo(
    () => new Map(stakeholders.map((st) => [st.id, st])),
    [stakeholders]
  );

  const sortedDeliverables = useMemo(() => {
    return [...deliverables].sort((a, b) => {
      const aDone = isDeliverableDone(a.pipeline_stage) ? 1 : 0;
      const bDone = isDeliverableDone(b.pipeline_stage) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
    });
  }, [deliverables]);

  const mineDeliverables = useMemo(
    () => sortedDeliverables.filter((d) => d.direction !== 'waiting_for'),
    [sortedDeliverables]
  );

  const waitingDeliverables = useMemo(
    () => sortedDeliverables.filter((d) => d.direction === 'waiting_for'),
    [sortedDeliverables]
  );

  const displayedDeliverables = runwayTab === 'mine' ? mineDeliverables : waitingDeliverables;

  const openCount = useMemo(
    () => deliverables.filter((d) => !isDeliverableDone(d.pipeline_stage)).length,
    [deliverables]
  );

  const waitingOpenCount = useMemo(
    () =>
      deliverables.filter(
        (d) => d.direction === 'waiting_for' && !isDeliverableDone(d.pipeline_stage)
      ).length,
    [deliverables]
  );

  const urgentCount = useMemo(
    () =>
      deliverables.filter((d) => {
        if (isDeliverableDone(d.pipeline_stage)) return false;
        const diffDays = (new Date(d.due_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
        return diffDays <= 3;
      }).length,
    [deliverables]
  );

  const recentNotes = useMemo(() => {
    return [...notes]
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 4);
  }, [notes]);

  const todayFormatted = useMemo(() => {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
  }, []);

  const isWork = workspace.type === 'work';
  const accentBtn = isWork
    ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
    : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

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
    const openItems = sortedDeliverables.filter((d) => !isDeliverableDone(d.pipeline_stage));
    const target = openItems.length > 0 ? openItems : sortedDeliverables;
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
      // Clipboard blocked in restricted context — ignore safely
    }
  };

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

    // Sync Space links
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

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-10">
      {/* Header & Single Focal Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E2DFD7]">
        <div>
          <p className="text-xs text-[#5C5A54] font-mono tabular-nums">{todayFormatted}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#1A1A1A]">
            Đường băng hôm nay
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#5C5A54]">
            <span>{workspace.name}</span>
            {isWork && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#1B4332] font-medium">
                  <Lock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Chế độ riêng tư tuyệt đối (khóa chia sẻ công khai)
                </span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenCapture}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${accentBtn}`}
        >
          <Plus className="w-4 h-4" strokeWidth={1.5} />
          Nạp tin nhắn / Giao việc (Ctrl + K)
        </button>
      </div>

      {/* Compact Numeric Strip — No card sandwiches, hairline dividers */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-y-4 border-b border-[#E2DFD7] pb-6">
        <div className="pr-4 md:border-r border-[#E2DFD7]">
          <div className="text-xs text-[#5C5A54]">Đầu việc đang mở</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#1A1A1A]">
            {openCount}
          </div>
          <div className="mt-0.5 text-xs text-[#5C5A54] tabular-nums">
            {urgentCount > 0
              ? `${urgentCount} mục sắp đến hạn (≤ 3 ngày)`
              : waitingOpenCount > 0
                ? `${waitingOpenCount} mục chờ phản hồi`
                : 'Không có mục quá gấp'}
          </div>
        </div>

        <div className="md:px-5 md:border-r border-[#E2DFD7]">
          <div className="text-xs text-[#5C5A54]">
            {isWork ? 'Dự án / Khách hàng' : 'Môn học hiện hành'}
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#1A1A1A]">
            {spaces.length}
          </div>
          <div className="mt-0.5 text-xs text-[#5C5A54] tabular-nums">
            {notes.length} ghi chép · {stakeholders.length} liên hệ
          </div>
        </div>

        <div className="pr-4 md:px-5 md:border-r border-[#E2DFD7]">
          <div className="text-xs text-[#5C5A54]">Quy tắc kiểm duyệt</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#1A1A1A]">
            {rules.length}
          </div>
          <div className="mt-0.5 text-xs text-[#5C5A54] tabular-nums">
            {rules.filter((r) => r.check_mode === 'auto').length} tự động ·{' '}
            {rules.filter((r) => r.check_mode === 'manual').length} thủ công
          </div>
        </div>

        <div className="md:pl-5">
          <div className="text-xs text-[#5C5A54]">Tài liệu đã lập chỉ mục</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#1A1A1A]">
            {documents.length}
          </div>
          <button
            type="button"
            onClick={onOpenRepository}
            className="mt-0.5 text-xs text-[#1E3A5F] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            Mở Kho tài liệu
            <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Main Runway: My Deliverables vs Waiting-For Tracker */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1A1A1A]">
              Đường băng Hạn nộp &amp; Hàng chờ bàn giao
            </h2>
            <p className="text-xs text-[#5C5A54] mt-0.5">
              Lời nhắc đa chặng (3 ngày · 24h · 2h), đồng bộ lịch .ics và theo dõi phản hồi bên thứ ba.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sortedDeliverables.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadAllIcs}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-[#5C5A54]" strokeWidth={1.5} />
                Tải lịch (.ics)
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAuditor()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#5C5A54]" strokeWidth={1.5} />
              Mở AI Kiểm duyệt
            </button>
          </div>
        </div>

        {/* 2-Tab Runway Switcher */}
        <div className="flex items-center gap-6 border-b border-[#E2DFD7]">
          <button
            type="button"
            onClick={() => setRunwayTab('mine')}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              runwayTab === 'mine'
                ? isWork
                  ? 'border-[#1B4332] text-[#1A1A1A] font-semibold'
                  : 'border-[#1E3A5F] text-[#1A1A1A] font-semibold'
                : 'border-transparent text-[#5C5A54] hover:text-[#1A1A1A]'
            }`}
          >
            Việc của tôi{' '}
            <span className="font-mono tabular-nums text-[#5C5A54]">
              ({mineDeliverables.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setRunwayTab('waiting_for')}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              runwayTab === 'waiting_for'
                ? isWork
                  ? 'border-[#1B4332] text-[#1A1A1A] font-semibold'
                  : 'border-[#1E3A5F] text-[#1A1A1A] font-semibold'
                : 'border-transparent text-[#5C5A54] hover:text-[#1A1A1A]'
            }`}
          >
            Đang chờ phản hồi{' '}
            <span className="font-mono tabular-nums text-[#5C5A54]">
              ({waitingDeliverables.length})
            </span>
          </button>
        </div>

        {displayedDeliverables.length === 0 ? (
          <div className="bg-white border border-[#E2DFD7] rounded-md p-8 text-center">
            <p className="text-sm text-[#5C5A54]">
              {runwayTab === 'waiting_for'
                ? 'Hiện chưa có hạng mục nào đang chờ phản hồi từ đối tác hoặc thành viên khác.'
                : 'Chưa có đầu việc nộp bài hoặc bàn giao nào trong không gian này.'}
            </p>
            <button
              type="button"
              onClick={onOpenCapture}
              className="mt-3 px-4 py-2 text-xs font-medium text-[#1A1A1A] bg-[#EFECE6] hover:bg-[#E2DFD7] rounded-md transition-colors cursor-pointer"
            >
              Dán tin nhắn giao việc bằng Ctrl + K
            </button>
          </div>
        ) : (
          <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
            {displayedDeliverables.map((del) => {
              const space = spaceMap.get(del.space_id);
              const linkedStakeholder = space?.stakeholder_id
                ? stakeholderMap.get(space.stakeholder_id) || null
                : null;
              const done = isDeliverableDone(del.pipeline_stage);
              const urgency = getDeadlineUrgency(del.due_at, done);
              const reminder = getMultiStageReminder(del.due_at, done);
              const linkedRuleCount = rules.filter((r) => r.space_id === del.space_id).length;
              const shouldBlur = privacyMode && (del.is_sensitive || space?.is_sensitive || isWork);
              const isReminderOpen = activeReminderId === del.id;

              const urgencyColor =
                urgency.tone === 'error'
                  ? 'text-[#B42318] font-medium'
                  : urgency.tone === 'warning'
                    ? 'text-[#B54708] font-medium'
                    : urgency.tone === 'pass'
                      ? 'text-[#166534] font-medium'
                      : 'text-[#5C5A54]';

              const reminderColor =
                reminder.tone === 'error'
                  ? 'text-[#B42318]'
                  : reminder.tone === 'warning'
                    ? 'text-[#B54708]'
                    : reminder.tone === 'pass'
                      ? 'text-[#166534]'
                      : 'text-[#5C5A54]';

              return (
                <div key={del.id} className="px-5 py-4 space-y-3 hover:bg-[#F7F6F2]/60 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className={`min-w-0 flex-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5A54]">
                        <span className="font-mono font-medium text-[#1A1A1A]">
                          {space?.code || 'CHUNG'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{space?.name || 'Không gian mặc định'}</span>
                        {linkedStakeholder && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{linkedStakeholder.name}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{del.channel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{linkedRuleCount} quy tắc</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectSpace(del.space_id, 'deliverables')}
                        className={`mt-1 text-left text-sm font-medium hover:underline cursor-pointer ${
                          done ? 'line-through text-[#5C5A54]' : 'text-[#1A1A1A]'
                        }`}
                      >
                        {del.title}
                      </button>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C5A54]">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                          {formatVnDateTime(del.due_at)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={urgencyColor}>{urgency.label}</span>
                        <span aria-hidden="true">·</span>
                        <span>Trạng thái: {del.pipeline_stage}</span>
                      </div>

                      <div className={`mt-1 text-[11px] font-mono ${reminderColor}`}>
                        Nhắc việc: {reminder.label}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadSingleIcs(del)}
                        title="Tải tệp lịch (.ics) gồm 3 mốc nhắc: 3 ngày, 24h và 2h trước hạn"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#5C5A54] hover:text-[#1A1A1A] bg-[#F7F6F2] hover:bg-[#EFECE6] border border-[#E2DFD7] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                        .ics
                      </button>

                      {del.direction === 'waiting_for' ? (
                        <button
                          type="button"
                          onClick={() => handleToggleReminder(del)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            isReminderOpen
                              ? accentBtn
                              : 'text-[#1A1A1A] bg-white hover:bg-[#EFECE6] border border-[#E2DFD7]'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                          {isReminderOpen ? 'Đóng mẫu nhắc' : 'Tạo tin nhắn nhắc lịch sự'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenAuditor(del.id)}
                          className="px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white hover:bg-[#EFECE6] border border-[#E2DFD7] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Kiểm duyệt bản nháp
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectSpace(del.space_id, 'deliverables')}
                        className="px-3 py-1.5 text-xs font-medium text-[#5C5A54] hover:text-[#1A1A1A] bg-[#F7F6F2] hover:bg-[#EFECE6] border border-[#E2DFD7] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Chi tiết
                      </button>
                    </div>
                  </div>

                  {/* Polite Follow-up Message Drawer for Waiting-For items */}
                  {del.direction === 'waiting_for' && isReminderOpen && (
                    <div className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-md p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#1A1A1A]">
                          Mẫu tin nhắn nhắc tiến độ lịch sự
                          {linkedStakeholder ? ` — gửi ${linkedStakeholder.name}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyReminder(del.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded hover:bg-[#EFECE6] cursor-pointer"
                        >
                          {copiedId === del.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#166534]" strokeWidth={1.5} />
                              Đã sao chép
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                              Sao chép tin nhắn
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        rows={5}
                        value={reminderDrafts[del.id] || ''}
                        onChange={(e) =>
                          setReminderDrafts((prev) => ({
                            ...prev,
                            [del.id]: e.target.value,
                          }))
                        }
                        className="w-full px-3 py-2 text-xs leading-relaxed bg-white border border-[#E2DFD7] rounded text-[#1A1A1A] focus:outline-none focus:border-[#1E3A5F]"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Stakeholder Mini-CRM (FR-06.4) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#5C5A54]" strokeWidth={1.5} />
              <h2 className="text-base font-semibold text-[#1A1A1A]">
                Danh bạ bên liên quan (Stakeholder Mini-CRM)
              </h2>
            </div>
            <p className="text-xs text-[#5C5A54] mt-0.5">
              Lưu thông tin liên hệ và quy ước làm việc phi chính thức của{' '}
              {isWork ? 'Khách hàng, Quản lý & Đối tác' : 'Giảng viên & Trợ giảng'}, gắn trực tiếp với từng không gian.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateStakeholder}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#5C5A54]" strokeWidth={1.5} />
            Thêm liên hệ mới
          </button>
        </div>

        {showStakeholderForm && (
          <form
            onSubmit={handleSaveStakeholder}
            className="bg-white border border-[#E2DFD7] rounded-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-2.5">
              <span className="text-xs font-semibold text-[#1A1A1A]">
                {editingStakeholderId ? 'Cập nhật thông tin liên hệ' : 'Thêm người phụ trách / đối tác mới'}
              </span>
              <button
                type="button"
                onClick={() => setShowStakeholderForm(false)}
                className="text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                  Họ và tên *
                </label>
                <input
                  type="text"
                  required
                  value={stName}
                  onChange={(e) => setStName(e.target.value)}
                  placeholder={isWork ? 'VD: Chị Lan Anh (Client Director)' : 'VD: TS. Nguyễn Minh Quân'}
                  className="w-full px-3 py-2 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                  Vai trò / Chức vụ
                </label>
                <input
                  type="text"
                  value={stRole}
                  onChange={(e) => setStRole(e.target.value)}
                  placeholder={isWork ? 'Account Director · NovaRetail' : 'Giảng viên phụ trách học phần'}
                  className="w-full px-3 py-2 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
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
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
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
                  <label className="block text-xs font-medium text-[#5C5A54] mb-1.5">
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
                              ? 'bg-[#EFECE6] border-[#1A1A1A] text-[#1A1A1A] font-medium'
                              : 'bg-[#F7F6F2] border-[#E2DFD7] text-[#5C5A54]'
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
                className="px-3 py-1.5 text-xs text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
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
          <div className="bg-white border border-[#E2DFD7] rounded-md p-6 text-center text-xs text-[#5C5A54]">
            Chưa có danh bạ bên liên quan nào trong không gian này.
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
                      <span className="font-semibold text-[#1A1A1A] text-sm">{st.name}</span>
                      <span aria-hidden="true" className="text-[#5C5A54]">
                        ·
                      </span>
                      <span className="text-[#5C5A54]">{st.role}</span>
                      {linkedSpaces.length > 0 && (
                        <>
                          <span aria-hidden="true" className="text-[#5C5A54]">
                            ·
                          </span>
                          <span className="font-mono text-[#1A1A1A]">
                            {linkedSpaces.map((sp) => sp.code).join(', ')}
                          </span>
                        </>
                      )}
                    </div>
                    {st.contact_info && (
                      <div className="text-xs font-mono text-[#5C5A54]">{st.contact_info}</div>
                    )}
                    {st.unspoken_rules_text && (
                      <p className="text-xs text-[#1A1A1A] leading-relaxed pt-1">
                        <span className="text-[#5C5A54] font-medium">Quy ước: </span>
                        {st.unspoken_rules_text}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditStakeholder(st)}
                      aria-label={`Chỉnh sửa ${st.name}`}
                      className="p-1.5 text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6] rounded cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteStakeholder(st.id)}
                      aria-label={`Xóa ${st.name}`}
                      className="p-1.5 text-[#5C5A54] hover:text-[#B42318] hover:bg-[#FEF3F2] rounded cursor-pointer"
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

      {/* Secondary Row: Spaces Quick Access + Recent Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-2">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#1A1A1A]">
            {isWork ? 'Dự án đang vận hành' : 'Môn học trong học kỳ'}
          </h2>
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
                  className="w-full text-left px-4 py-3.5 hover:bg-[#F7F6F2] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className={`min-w-0 ${shouldBlur ? 'privacy-blur' : ''}`}>
                    <div className="flex items-center gap-2">
                      <FolderOpen className="w-4 h-4 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                      <span className="font-mono text-xs font-medium text-[#5C5A54]">
                        {sp.code}
                      </span>
                      <span className="text-sm font-medium text-[#1A1A1A] truncate">
                        {sp.name}
                      </span>
                    </div>
                    <div className="mt-1 pl-6 text-xs text-[#5C5A54] tabular-nums">
                      {sp.semester_or_client} · {spDocs} tài liệu · {spRules} quy tắc
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-[#1A1A1A]">Ghi chép cập nhật gần đây</h2>
          <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
            {recentNotes.length === 0 ? (
              <div className="p-5 text-xs text-[#5C5A54]">Chưa có ghi chép nào.</div>
            ) : (
              recentNotes.map((note) => {
                const space = spaceMap.get(note.space_id);
                const shouldBlur = privacyMode && (space?.is_sensitive || isWork);
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onSelectSpace(note.space_id, 'notes')}
                    className="w-full text-left px-4 py-3.5 hover:bg-[#F7F6F2] transition-colors flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className={`min-w-0 ${shouldBlur ? 'privacy-blur' : ''}`}>
                      <div className="flex items-center gap-2 text-xs text-[#5C5A54]">
                        <FileText className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                        <span className="font-mono">{space?.code || 'NOTE'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatVnDateTime(note.updated_at)}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-medium text-[#1A1A1A] truncate">
                        {note.title}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
