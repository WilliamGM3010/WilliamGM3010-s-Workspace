import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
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
  sectionMode?: 'runway' | 'contacts';
  onOpenCapture: () => void;
  onSelectSpace: (
    spaceId: string,
    tab?: 'notes' | 'documents' | 'rules' | 'deliverables'
  ) => void;
  onOpenAuditor: (deliverableId?: string) => void;
  onOpenRepository: () => void;
  onUpdateDeliverable: (deliverable: Deliverable) => void;
  onCreateStakeholder: (stakeholder: Stakeholder) => void;
  onUpdateStakeholder: (stakeholder: Stakeholder) => void;
  onDeleteStakeholder: (stakeholderId: string) => void;
  onUpdateSpace: (space: Space) => void;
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
  onOpenCapture,
  onSelectSpace,
  onOpenAuditor,
  onOpenRepository,
  onUpdateDeliverable,
  onCreateStakeholder,
  onUpdateStakeholder,
  onDeleteStakeholder,
  onUpdateSpace,
}: TodayViewProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const [activeReminderId, setActiveReminderId] = useState<string | null>(null);
  const [reminderDrafts, setReminderDrafts] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showLaterAndDone, setShowLaterAndDone] = useState(true);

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

  // 3 Swiss Editorial Action Runway Groups + Remaining Upcoming/Completed
  const runwayGroups = useMemo(() => {
    const now = Date.now();
    const overdueAndToday: Deliverable[] = [];
    const nextThreeDays: Deliverable[] = [];
    const waitingFor: Deliverable[] = [];
    const laterAndDone: Deliverable[] = [];

    for (const d of sortedDeliverables) {
      const done = isDeliverableDone(d.pipeline_stage);
      if (done) {
        laterAndDone.push(d);
        continue;
      }
      if (d.direction === 'waiting_for') {
        waitingFor.push(d);
        continue;
      }
      const diffHours = (new Date(d.due_at).getTime() - now) / (1000 * 60 * 60);
      if (diffHours <= 24) {
        overdueAndToday.push(d);
      } else if (diffHours <= 72) {
        nextThreeDays.push(d);
      } else {
        laterAndDone.push(d);
      }
    }

    return { overdueAndToday, nextThreeDays, waitingFor, laterAndDone };
  }, [sortedDeliverables]);

  const openCount = useMemo(
    () => deliverables.filter((d) => !isDeliverableDone(d.pipeline_stage)).length,
    [deliverables]
  );

  const urgentCount = useMemo(
    () =>
      runwayGroups.overdueAndToday.length + runwayGroups.nextThreeDays.length,
    [runwayGroups]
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
  const accentText = isWork ? 'text-[#1B4332]' : 'text-[#1E3A5F]';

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
      // Clipboard blocked in restricted context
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

  const renderDeliverableRow = (del: Deliverable) => {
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
            : 'text-[#57534E]';

    const reminderColor =
      reminder.tone === 'error'
        ? 'text-[#B42318]'
        : reminder.tone === 'warning'
          ? 'text-[#B54708]'
          : reminder.tone === 'pass'
            ? 'text-[#166534]'
            : 'text-[#8A857C]';

    return (
      <div
        key={del.id}
        className="px-4 sm:px-5 py-3.5 space-y-3 hover:bg-[#F7F6F2]/70 transition-colors"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className={`min-w-0 flex-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#57534E]">
              <span className="font-mono font-semibold text-[#18181B]">
                {space?.code || 'CHUNG'}
              </span>
              <span aria-hidden="true" className="text-[#8A857C]">
                ·
              </span>
              <span className="truncate">{space?.name || 'Không gian mặc định'}</span>
              {linkedStakeholder && (
                <>
                  <span aria-hidden="true" className="text-[#8A857C]">
                    ·
                  </span>
                  <span>{linkedStakeholder.name}</span>
                </>
              )}
              <span aria-hidden="true" className="text-[#8A857C]">
                ·
              </span>
              <span>{del.channel}</span>
              <span aria-hidden="true" className="text-[#8A857C]">
                ·
              </span>
              <span className="font-mono tabular-nums text-[#8A857C]">
                {linkedRuleCount} quy tắc
              </span>
            </div>

            <button
              type="button"
              onClick={() => onSelectSpace(del.space_id, 'deliverables')}
              className={`mt-1 text-left text-sm font-medium hover:underline cursor-pointer ${
                done ? 'line-through text-[#8A857C]' : 'text-[#18181B]'
              }`}
            >
              {del.title}
            </button>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#57534E]">
                <Clock className="w-3.5 h-3.5 text-[#8A857C]" strokeWidth={1.5} />
                {formatVnDateTime(del.due_at)}
              </span>
              <span aria-hidden="true" className="text-[#8A857C]">
                ·
              </span>
              <span className={`font-mono tabular-nums ${urgencyColor}`}>{urgency.label}</span>
              <span aria-hidden="true" className="text-[#8A857C]">
                ·
              </span>
              <span className={`font-mono text-[11px] ${reminderColor}`}>
                {reminder.label}
              </span>
            </div>
          </div>

          {/* Crisp 1px Action Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {del.direction === 'waiting_for' ? (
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
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuditor(del.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#18181B] bg-white hover:bg-[#F0EEE8] border border-[#E2DFD7] rounded transition-colors whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#57534E]" strokeWidth={1.5} />
                Kiểm duyệt AI
              </button>
            )}

            <button
              type="button"
              onClick={() => handleDownloadSingleIcs(del)}
              title="Tải tệp lịch (.ics) gồm 3 mốc nhắc: 3 ngày, 24h và 2h trước hạn"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#57534E] hover:text-[#18181B] bg-[#F7F6F2] hover:bg-[#F0EEE8] border border-[#E2DFD7] rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
              Tải lịch .ics
            </button>

            <button
              type="button"
              onClick={() => handleToggleDone(del)}
              title={done ? 'Mở lại đầu việc' : 'Đánh dấu hoàn thành'}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                done
                  ? 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
                  : 'bg-white text-[#57534E] hover:text-[#166534] hover:border-[#166534] border-[#E2DFD7]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              {done ? 'Đã xong' : 'Hoàn thành'}
            </button>
          </div>
        </div>

        {/* Polite Follow-up Message Drawer for Waiting-For items */}
        {del.direction === 'waiting_for' && isReminderOpen && (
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
              className="w-full px-3 py-2 text-xs leading-relaxed bg-white border border-[#E2DFD7] rounded text-[#18181B] focus:outline-none focus:border-[#1E3A5F]"
            />
          </div>
        )}
      </div>
    );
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
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-7 space-y-6">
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
    <div className="max-w-4xl mx-auto px-5 sm:px-8 py-7 space-y-8">
      {/* Header & Single Focal Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2DFD7]">
        <div>
          <p className="text-xs text-[#8A857C] font-mono tabular-nums">{todayFormatted}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#18181B]">
            Đường băng hôm nay
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
            <span>{workspace.name}</span>
            {isWork && (
              <>
                <span aria-hidden="true" className="text-[#8A857C]">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 text-[#1B4332] font-medium">
                  <Lock className="w-3 h-3" strokeWidth={1.5} />
                  Riêng tư tuyệt đối · Khóa chia sẻ
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sortedDeliverables.length > 0 && (
            <button
              type="button"
              onClick={handleDownloadAllIcs}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#18181B] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#F0EEE8] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5 text-[#57534E]" strokeWidth={1.5} />
              Xuất lịch (.ics)
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCapture}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${accentBtn}`}
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            Nạp nhanh (Ctrl + K)
          </button>
        </div>
      </div>

      {/* Compact Metric Strip — Flat hairline grid, zero nested cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-y-4 pb-5 border-b border-[#E2DFD7]">
        <div className="pr-4 md:border-r border-[#E2DFD7]">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            Đầu việc mở
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#18181B]">
            {openCount}
          </div>
          <div className="mt-0.5 text-xs text-[#57534E] tabular-nums">
            {urgentCount > 0 ? `${urgentCount} mục trong 3 ngày tới` : 'Đúng nhịp độ'}
          </div>
        </div>

        <div className="md:px-5 md:border-r border-[#E2DFD7]">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            {isWork ? 'Dự án' : 'Môn học'}
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#18181B]">
            {spaces.length}
          </div>
          <div className="mt-0.5 text-xs text-[#57534E] tabular-nums">
            {notes.length} ghi chép · {stakeholders.length} liên hệ
          </div>
        </div>

        <div className="pr-4 md:px-5 md:border-r border-[#E2DFD7]">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            Quy tắc
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#18181B]">
            {rules.length}
          </div>
          <div className="mt-0.5 text-xs text-[#57534E] tabular-nums">
            {rules.filter((r) => r.check_mode === 'auto').length} auto ·{' '}
            {rules.filter((r) => r.check_mode === 'manual').length} manual
          </div>
        </div>

        <div className="md:pl-5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            Kho tài liệu
          </div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#18181B]">
            {documents.length}
          </div>
          <button
            type="button"
            onClick={onOpenRepository}
            className={`mt-0.5 text-xs hover:underline inline-flex items-center gap-1 cursor-pointer ${accentText}`}
          >
            Tra cứu ngữ nghĩa
            <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* 3-Group Swiss Editorial Action Runway */}
      {sortedDeliverables.length === 0 ? (
        <div className="bg-white border border-[#E2DFD7] rounded-md p-9 text-center space-y-3">
          <p className="text-sm font-medium text-[#18181B]">
            Đường băng hôm nay đang trống
          </p>
          <p className="text-xs text-[#57534E] max-w-md mx-auto leading-relaxed">
            Dán tin nhắn Zalo, Email giao việc hoặc đề cương môn học qua{' '}
            <span className="font-mono text-[#18181B]">Ctrl + K</span> để tự động tạo lộ trình nộp bài và quy tắc kiểm duyệt.
          </p>
          <button
            type="button"
            onClick={onOpenCapture}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            Dán tin nhắn giao việc bằng Ctrl + K
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Group 1: QUÁ HẠN & HÔM NAY */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#B42318]">
                QUÁ HẠN &amp; HÔM NAY ({runwayGroups.overdueAndToday.length})
              </h2>
              <span className="text-[11px] font-mono text-[#8A857C]">≤ 24 giờ</span>
            </div>
            {runwayGroups.overdueAndToday.length === 0 ? (
              <div className="bg-white border border-[#E2DFD7] rounded-md px-5 py-3.5 text-xs text-[#8A857C]">
                Không có đầu việc nào quá hạn hoặc đến hạn trong hôm nay.
              </div>
            ) : (
              <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                {runwayGroups.overdueAndToday.map(renderDeliverableRow)}
              </div>
            )}
          </section>

          {/* Group 2: 3 NGÀY TỚI */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#B54708]">
                3 NGÀY TỚI ({runwayGroups.nextThreeDays.length})
              </h2>
              <span className="text-[11px] font-mono text-[#8A857C]">24h – 72h</span>
            </div>
            {runwayGroups.nextThreeDays.length === 0 ? (
              <div className="bg-white border border-[#E2DFD7] rounded-md px-5 py-3.5 text-xs text-[#8A857C]">
                Không có đầu việc cần nộp trong 3 ngày tới.
              </div>
            ) : (
              <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                {runwayGroups.nextThreeDays.map(renderDeliverableRow)}
              </div>
            )}
          </section>

          {/* Group 3: ĐANG CHỜ PHẢN HỒI - WAITING FOR */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                ĐANG CHỜ PHẢN HỒI — WAITING FOR ({runwayGroups.waitingFor.length})
              </h2>
              <span className="text-[11px] text-[#8A857C]">Phụ thuộc bên thứ ba</span>
            </div>
            {runwayGroups.waitingFor.length === 0 ? (
              <div className="bg-white border border-[#E2DFD7] rounded-md px-5 py-3.5 text-xs text-[#8A857C]">
                Không có hạng mục nào đang chờ phản hồi từ đối tác hoặc thành viên nhóm.
              </div>
            ) : (
              <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                {runwayGroups.waitingFor.map(renderDeliverableRow)}
              </div>
            )}
          </section>

          {/* Remaining Upcoming (> 3 days) & Completed */}
          {runwayGroups.laterAndDone.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowLaterAndDone((v) => !v)}
                  className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C] hover:text-[#18181B] cursor-pointer"
                >
                  LỊCH SẮP TỚI &amp; ĐÃ HOÀN THÀNH ({runwayGroups.laterAndDone.length}){' '}
                  {showLaterAndDone ? '▾' : '▸'}
                </button>
              </div>
              {showLaterAndDone && (
                <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                  {runwayGroups.laterAndDone.map(renderDeliverableRow)}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Stakeholder Mini-CRM */}
      <div className="pt-2">{renderStakeholderSection()}</div>

      {/* Quick Spaces & Recent Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
        <section className="space-y-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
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
                  <ArrowRight className="w-3.5 h-3.5 text-[#8A857C] shrink-0" strokeWidth={1.5} />
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            Ghi chép cập nhật gần đây
          </h2>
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
        </section>
      </div>
    </div>
  );
}
