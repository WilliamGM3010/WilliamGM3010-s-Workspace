import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Image as ImageIcon,
  KeyRound,
  LayoutList,
  Lock,
  Plus,
  ShieldCheck,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  STUDY_PIPELINE_STAGES,
  WORK_PIPELINE_STAGES,
  type AtomicRule,
  type AuditSession,
  type Deliverable,
  type DocumentItem,
  type NoteItem,
  type PipelineStage,
  type Space,
  type StudyPack,
  type WorkspaceType,
} from '../types/schema';
import { generateId, uploadProofFile } from '../services/storage';
import {
  buildDeliverableIcs,
  downloadIcsFile,
  formatVnDateTime,
  fromDatetimeLocalValue,
  getDeadlineUrgency,
  getMultiStageReminder,
  isDeliverableDone,
} from '../utils/format';
import { StudyStudio } from './StudyStudio';
import { MasterplanSheetView } from './MasterplanSheetView';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { useVault } from '../contexts/VaultContext';
import { toNoAccentCompact } from '../utils/vaultCrypto';

interface DeliverablesTabProps {
  workspaceId: string;
  space: Space;
  workspaceType: WorkspaceType;
  deliverables: Deliverable[];
  rules: AtomicRule[];
  auditSessions: AuditSession[];
  notes: NoteItem[];
  documents: DocumentItem[];
  studyPacks: StudyPack[];
  selectedAuditDeliverableId?: string | null;
  onSelectDeliverableForSidecar?: (deliverableId: string) => void;
  onOpenCapture?: () => void;
  onAddDeliverable: (d: Deliverable) => void;
  onUpdateDeliverable: (d: Deliverable) => void;
  onDeleteDeliverable: (id: string) => void;
  onOpenAuditor: (deliverableId: string) => void;
  onSaveStudyPack: (pack: StudyPack, isNew: boolean) => void;
  onDeleteStudyPack: (packId: string) => void;
  onOpenVault?: () => void;
  onShowToast?: (message: string) => void;
}

type DeliverablesSubTab = 'list' | 'study_studio';

export function DeliverablesTab({
  workspaceId,
  space,
  workspaceType,
  deliverables,
  rules,
  auditSessions,
  notes,
  documents,
  studyPacks,
  selectedAuditDeliverableId,
  onSelectDeliverableForSidecar,
  onOpenCapture,
  onAddDeliverable,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onOpenAuditor,
  onSaveStudyPack,
  onDeleteStudyPack,
  onOpenVault,
  onShowToast,
}: DeliverablesTabProps) {
  // 100% Hooks unconditionally at top
  const { flags } = useFeatureFlags();
  const vault = useVault();
  const [subTab, setSubTab] = useState<DeliverablesSubTab>('list');
  const [taskViewMode, setTaskViewMode] = useState<'list' | 'masterplan'>(
    workspaceType === 'work' ? 'masterplan' : 'list'
  );
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingProofId, setEditingProofId] = useState<string | null>(null);
  const [proofUrlInput, setProofUrlInput] = useState('');
  const [proofNoteInput, setProofNoteInput] = useState('');

  // New deliverable form
  const [title, setTitle] = useState('');
  const [dueLocal, setDueLocal] = useState(() => {
    const d = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59`;
  });
  const [channel, setChannel] = useState(workspaceType === 'work' ? 'Email đối tác' : 'LMS');
  const [submissionUrl, setSubmissionUrl] = useState('');
  const [requiredFormat, setRequiredFormat] = useState('.pdf');
  const [namingPattern, setNamingPattern] = useState('');
  const [direction, setDirection] = useState<'mine' | 'waiting_for'>('mine');

  const isWork = workspaceType === 'work';
  const stages: PipelineStage[] = isWork ? WORK_PIPELINE_STAGES : STUDY_PIPELINE_STAGES;

  const sortedDeliverables = useMemo(() => {
    return [...deliverables].sort(
      (a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
    );
  }, [deliverables]);

  const autoRuleCount = useMemo(
    () => rules.filter((r) => r.check_mode === 'auto').length,
    [rules]
  );
  const manualRuleCount = useMemo(
    () => rules.filter((r) => r.check_mode === 'manual').length,
    [rules]
  );

  const spacePackCount = useMemo(
    () => studyPacks.filter((p) => p.space_id === space.id || p.space_id === null).length,
    [studyPacks, space.id]
  );

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const item: Deliverable = {
      id: generateId('del'),
      space_id: space.id,
      title: title.trim(),
      due_at: fromDatetimeLocalValue(dueLocal),
      channel: channel.trim() || (isWork ? 'Email' : 'LMS'),
      submission_url: submissionUrl.trim(),
      required_format: requiredFormat.trim() || '.pdf',
      naming_pattern: namingPattern.trim(),
      pipeline_stage: stages[0],
      direction,
      proof_url: '',
      proof_note: '',
      deadline_history_json: [],
      is_sensitive: isWork,
      created_at: new Date().toISOString(),
    };
    onAddDeliverable(item);
    setTitle('');
    setSubmissionUrl('');
    setNamingPattern('');
    setShowAddForm(false);
  };

  const openProofEditor = (del: Deliverable) => {
    setEditingProofId(del.id);
    setProofUrlInput(del.proof_url || '');
    setProofNoteInput(del.proof_note || '');
  };

  const handleSaveProof = (del: Deliverable) => {
    onUpdateDeliverable({
      ...del,
      proof_url: proofUrlInput.trim(),
      proof_note: proofNoteInput.trim(),
    });
    setEditingProofId(null);
  };

  const handleProofImageUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    del: Deliverable
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const noteText = proofNoteInput || `Ảnh biên nhận: ${file.name}`;
    const publicUrl = await uploadProofFile(file, del.id);
    if (publicUrl) {
      setProofUrlInput(publicUrl);
      if (!proofNoteInput) {
        setProofNoteInput(noteText);
      }
      onUpdateDeliverable({
        ...del,
        proof_url: publicUrl,
        proof_note: noteText,
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (dataUrl) {
        setProofUrlInput(dataUrl);
        if (!proofNoteInput) {
          setProofNoteInput(noteText);
        }
        onUpdateDeliverable({
          ...del,
          proof_url: dataUrl,
          proof_note: noteText,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadIcs = (del: Deliverable) => {
    const ics = buildDeliverableIcs([
      {
        id: del.id,
        title: del.title,
        due_at: del.due_at,
        channel: del.channel,
        required_format: del.required_format,
        naming_pattern: del.naming_pattern,
        spaceCode: space.code,
        spaceName: space.name,
      },
    ]);
    downloadIcsFile(`${space.code}_${del.id}.ics`, ics);
  };

  const accentBtn = 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  const effectiveSubTab: DeliverablesSubTab =
    isWork || !flags.toolStudyStudio ? 'list' : subTab;
  const effectiveTaskViewMode: 'list' | 'masterplan' =
    flags.toolMasterplanSheet ? taskViewMode : 'list';

  return (
    <div className="space-y-5">
      {/* Top Bar: Sub-tabs (Study) + Danh sách | Bảng Masterplan Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`text-xs font-medium pb-1 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              effectiveSubTab === 'list'
                ? 'border-white/[0.18] text-[#FFFFFF] font-semibold'
                : 'border-transparent text-[#888888] hover:text-white'
            }`}
          >
            Quản lý Task{' '}
            <span className="font-mono tabular-nums text-[#888888]">
              ({sortedDeliverables.length})
            </span>
          </button>
          {!isWork && flags.toolStudyStudio && (
            <button
              type="button"
              onClick={() => setSubTab('study_studio')}
              className={`text-xs font-medium pb-1 border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                effectiveSubTab === 'study_studio'
                  ? 'border-white/[0.18] text-[#FFFFFF] font-semibold'
                  : 'border-transparent text-[#888888] hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
              Studio Ôn tập Chủ động
              <span className="font-mono tabular-nums text-[#888888]">({spacePackCount})</span>
            </button>
          )}
        </div>

        {/* View Mode Switcher: Danh sách | Bảng Masterplan */}
        {effectiveSubTab === 'list' && flags.toolMasterplanSheet && (
          <div className="inline-flex items-center p-0.5 bg-[#1C1C1C] border border-white/[0.08] rounded-md">
            <button
              type="button"
              onClick={() => setTaskViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                effectiveTaskViewMode === 'list'
                  ? 'bg-[#0099FF] text-white'
                  : 'text-[#888888] hover:text-white'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" strokeWidth={1.5} />
              Danh sách
            </button>
            <button
              type="button"
              onClick={() => setTaskViewMode('masterplan')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                effectiveTaskViewMode === 'masterplan'
                  ? 'bg-[#0099FF] text-white'
                  : 'text-[#888888] hover:text-white'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              Bảng Masterplan
            </button>
          </div>
        )}
      </div>

      {effectiveSubTab === 'study_studio' && !isWork && flags.toolStudyStudio ? (
        <StudyStudio
          workspaceId={workspaceId}
          space={space}
          documents={documents}
          notes={notes}
          rules={rules}
          studyPacks={studyPacks}
          onSaveStudyPack={onSaveStudyPack}
          onDeleteStudyPack={onDeleteStudyPack}
        />
      ) : effectiveTaskViewMode === 'masterplan' ? (
        <MasterplanSheetView
          space={space}
          workspaceType={workspaceType}
          deliverables={deliverables}
          onAddDeliverable={onAddDeliverable}
          onUpdateDeliverable={onUpdateDeliverable}
          onDeleteDeliverable={onDeleteDeliverable}
          onInspectDeliverable={onSelectDeliverableForSidecar}
          onOpenAuditor={onOpenAuditor}
        />
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#888888] tabular-nums">
              Mỗi đầu việc tự động liên kết với{' '}
              <span className="font-medium text-[#FFFFFF]">{rules.length} quy tắc</span> của không gian{' '}
              <span className="font-mono text-[#FFFFFF]">{space.code}</span> ({autoRuleCount} tự động ·{' '}
              {manualRuleCount} thủ công).
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${accentBtn}`}
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
              Thêm đầu việc nộp bài
            </button>
          </div>

          {/* Add Deliverable Form */}
          {showAddForm && (
            <form
              onSubmit={handleAdd}
              className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Tên đầu việc / Sản phẩm bàn giao *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Báo cáo Tiểu luận cuối kỳ — Bản hoàn chỉnh"
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Hạn chót (Asia/Ho_Chi_Minh)
                  </label>
                  <input
                    type="datetime-local"
                    value={dueLocal}
                    onChange={(e) => setDueLocal(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#111111] border border-white/[0.08] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Kênh nộp / Bàn giao
                  </label>
                  <input
                    type="text"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                    placeholder="LMS, Email, Slack..."
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Định dạng tệp bắt buộc
                  </label>
                  <input
                    type="text"
                    value={requiredFormat}
                    onChange={(e) => setRequiredFormat(e.target.value)}
                    placeholder=".pdf"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#111111] border border-white/[0.08] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Biểu thức Regex đặt tên tệp (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={namingPattern}
                    onChange={(e) => setNamingPattern(e.target.value)}
                    placeholder="VD: ^\d{8}_[A-Za-z]+_NCKH301\.pdf$"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#111111] border border-white/[0.08] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Đường dẫn cổng nộp bài trực tiếp
                  </label>
                  <input
                    type="url"
                    value={submissionUrl}
                    onChange={(e) => setSubmissionUrl(e.target.value)}
                    placeholder="https://lms..."
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Loại theo dõi
                  </label>
                  <select
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as 'mine' | 'waiting_for')}
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md"
                  >
                    <option value="mine">Đầu việc cá nhân cần nộp</option>
                    <option value="waiting_for">Chờ phản hồi bên thứ ba (Waiting-For)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={`px-4 py-1.5 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
                >
                  Lưu đầu việc
                </button>
              </div>
            </form>
          )}

          {/* Deliverables List */}
          {sortedDeliverables.length === 0 ? (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-9 text-center space-y-3">
              <p className="text-sm font-medium text-[#FFFFFF]">
                Chưa có đầu việc nộp bài nào cho {space.code}
              </p>
              <p className="text-xs text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
                Dán đề cương qua <span className="font-mono text-[#FFFFFF]">Ctrl + K</span> để tự động tạo lộ trình nộp bài và quy tắc kiểm duyệt cho không gian này.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {onOpenCapture && (
                  <button
                    type="button"
                    onClick={onOpenCapture}
                    className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
                  >
                    Dán đề cương qua Ctrl + K
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded-md cursor-pointer"
                >
                  + Thêm đầu việc thủ công
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {sortedDeliverables.map((del) => {
                const done = isDeliverableDone(del.pipeline_stage);
                const urgency = getDeadlineUrgency(del.due_at, done);
                const reminder = getMultiStageReminder(del.due_at, done);
                const sessionsForDel = auditSessions
                  .filter((s) => s.deliverable_id === del.id)
                  .sort((a, b) => b.version_number - a.version_number);
                const latestAudit = sessionsForDel[0] || null;
                const isEditingProof = editingProofId === del.id;
                const isDataImage =
                  del.proof_url.startsWith('data:image/') ||
                  /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(del.proof_url);
                const historyEntries = del.deadline_history_json || [];

                const urgencyClass =
                  urgency.tone === 'error'
                    ? 'text-red-400 font-medium'
                    : urgency.tone === 'warning'
                      ? 'text-amber-400 font-medium'
                      : urgency.tone === 'pass'
                        ? 'text-emerald-400 font-medium'
                        : 'text-[#A1A1AA]';

                const reminderClass =
                  reminder.tone === 'error'
                    ? 'text-red-400'
                    : reminder.tone === 'warning'
                      ? 'text-amber-400'
                      : reminder.tone === 'pass'
                        ? 'text-emerald-400'
                        : 'text-[#A1A1AA]';

                const isSelectedForSidecar = selectedAuditDeliverableId === del.id;
                return (
                  <div
                    key={del.id}
                    onClick={() => onSelectDeliverableForSidecar?.(del.id)}
                    className={`bg-[#111111] border rounded-md p-5 space-y-4 transition-colors ${
                      isSelectedForSidecar
                        ? isWork
                          ? 'border-[#0099FF]/50'
                          : 'border-[#0099FF]/50'
                        : 'border-white/[0.08] hover:border-white/[0.22]'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                          <span>
                            {del.direction === 'waiting_for' ? 'Chờ phản hồi' : del.channel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#FFFFFF]">
                            <Clock className="w-3.5 h-3.5 text-[#888888]" strokeWidth={1.5} />
                            {formatVnDateTime(del.due_at)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={urgencyClass}>{urgency.label}</span>
                          {latestAudit && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectDeliverableForSidecar?.(del.id);
                                }}
                                className="font-mono tabular-nums font-medium text-[#FFFFFF] underline underline-offset-2 cursor-pointer"
                              >
                                AI Audit v{latestAudit.version_number}: {latestAudit.readiness_score}%
                              </button>
                            </>
                          )}
                        </div>

                        <h3 className="text-base font-semibold text-[#FFFFFF]">{del.title}</h3>

                        <div className={`text-[11px] font-mono ${reminderClass}`}>
                          Nhắc việc đa chặng: {reminder.label}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A1AA]">
                          {del.required_format && (
                            <span>
                              Định dạng:{' '}
                              <span className="font-mono text-[#FFFFFF]">
                                {del.required_format}
                              </span>
                            </span>
                          )}
                          {del.naming_pattern && (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span>
                                Regex tên tệp:{' '}
                                <span className="font-mono text-[#FFFFFF]">
                                  {del.naming_pattern}
                                </span>
                              </span>
                              {flags.enable_personal_vault && flags.enable_vault_utilities && (
                                vault.isUnlocked ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const map = vault.fieldValuesMap;
                                      const mssv =
                                        map.mssv || map.student_id || map.ma_sinh_vien || 'MSSV';
                                      const fullName =
                                        map.ho_ten || map.full_name || map.ten || 'HoTen';
                                      const noAccentName =
                                        map.ho_ten_khong_dau || toNoAccentCompact(fullName) || 'HoTen';
                                      const courseCode = (space.code || 'MON').replace(/\s+/g, '');
                                      const taskSlug = toNoAccentCompact(del.title || 'BaiNop').slice(0, 28);
                                      const now = new Date();
                                      const yyyy = String(now.getFullYear());
                                      const mm = String(now.getMonth() + 1).padStart(2, '0');
                                      const dd = String(now.getDate()).padStart(2, '0');

                                      let result = del.naming_pattern
                                        .replace(/\{\{\s*mssv\s*\}\}/gi, mssv)
                                        .replace(/\{\{\s*ho_ten_khong_dau\s*\}\}/gi, noAccentName)
                                        .replace(/\{\{\s*ho_ten\s*\}\}/gi, noAccentName)
                                        .replace(/\[MSSV\]/gi, mssv)
                                        .replace(/\[HoTen\]|\[HoVaTen\]/gi, noAccentName)
                                        .replace(/\[MaMon\]|\[MaHP\]/gi, courseCode)
                                        .replace(/\[TenBai\]|\[Task\]/gi, taskSlug)
                                        .replace(/\[YYYYMMDD\]/gi, `${yyyy}${mm}${dd}`)
                                        .replace(/\[ddmmyyyy\]/gi, `${dd}${mm}${yyyy}`)
                                        .replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, k: string) => {
                                          const val = map[k.toLowerCase()];
                                          return val ? toNoAccentCompact(val) : `[${k}]`;
                                        });

                                      if (
                                        del.required_format &&
                                        del.required_format.startsWith('.') &&
                                        !result.toLowerCase().endsWith(del.required_format.toLowerCase())
                                      ) {
                                        result = `${result}${del.required_format}`;
                                      }
                                      void vault.copySecretWithAutoClear(result);
                                      onShowToast?.(`Đã tạo & sao chép tên file: ${result}`);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.12] hover:text-white border border-white/[0.16] rounded transition-colors cursor-pointer"
                                  >
                                    <KeyRound className="w-3 h-3" strokeWidth={1.5} />
                                    Tạo tên file từ Vault
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenVault?.();
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#888888] hover:text-white bg-[#161616] border border-white/[0.08] hover:border-white/[0.24] rounded transition-colors cursor-pointer"
                                  >
                                    <Lock className="w-3 h-3" strokeWidth={1.5} />
                                    Mở khóa Vault để tạo tên file
                                  </button>
                                )
                              )}
                            </span>
                          )}
                          {del.submission_url && (
                            <a
                              href={del.submission_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline"
                            >
                              Mở cổng nộp bài
                              <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                            </a>
                          )}
                        </div>

                        {/* Deadline extension audit log */}
                        {historyEntries.length > 0 && (
                          <div className="pt-1.5 text-[11px] text-[#A1A1AA] space-y-0.5">
                            {historyEntries.map((h, hIdx) => (
                              <div key={hIdx} className="flex items-start gap-1.5">
                                <History
                                  className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A1A1AA]"
                                  strokeWidth={1.5}
                                />
                                <span>
                                  Gia hạn ({hIdx + 1}):{' '}
                                  <span className="font-mono line-through">
                                    {formatVnDateTime(h.old_due_at)}
                                  </span>{' '}
                                  →{' '}
                                  <span className="font-mono text-[#FFFFFF]">
                                    {formatVnDateTime(h.new_due_at)}
                                  </span>
                                  {h.reason ? ` · ${h.reason}` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadIcs(del)}
                          title="Tải tệp lịch (.ics) kèm 3 mốc nhắc: 3 ngày, 24h và 2h"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Calendar className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                          Tải tệp lịch (.ics)
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAuditor(del.id)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${accentBtn}`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Kiểm duyệt bản nháp
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteDeliverable(del.id)}
                          aria-label="Xóa đầu việc"
                          className="p-2 text-[#A1A1AA] hover:text-red-400 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>

                    {/* Pipeline Stage Progression */}
                    <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {stages.map((stage, idx) => {
                          const isCurrent = del.pipeline_stage === stage;
                          const currentIdx = stages.indexOf(del.pipeline_stage);
                          const isPassed = idx < currentIdx;
                          return (
                            <button
                              key={stage}
                              type="button"
                              onClick={() =>
                                onUpdateDeliverable({ ...del, pipeline_stage: stage })
                              }
                              className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                                isCurrent
                                  ? isWork
                                    ? 'bg-[#0099FF] text-white font-medium'
                                    : 'bg-[#0099FF] text-white font-medium'
                                  : isPassed
                                    ? 'bg-[#1C1C1C] text-[#FFFFFF]'
                                    : 'bg-[#161616] text-[#A1A1AA] hover:bg-white/[0.06]'
                              }`}
                            >
                              {idx + 1}. {stage}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          isEditingProof ? setEditingProofId(null) : openProofEditor(del)
                        }
                        className="text-xs font-medium text-[#38BDF8] hover:underline whitespace-nowrap cursor-pointer self-start sm:self-center"
                      >
                        {del.proof_url || del.proof_note
                          ? 'Cập nhật biên nhận nộp bài'
                          : '+ Lưu biên nhận nộp bài'}
                      </button>
                    </div>

                    {/* Proof of submission display */}
                    {(del.proof_url || del.proof_note) && !isEditingProof && (
                      <div className="bg-[#161616] border border-white/[0.08] rounded-md px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <CheckCircle2
                            className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                            strokeWidth={1.5}
                          />
                          <div className="text-xs space-y-1 min-w-0">
                            <div className="font-medium text-[#FFFFFF]">
                              Minh chứng / Biên nhận đã lưu
                            </div>
                            {del.proof_note && (
                              <p className="text-[#A1A1AA]">{del.proof_note}</p>
                            )}
                            {del.proof_url && !isDataImage && (
                              <a
                                href={del.proof_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline break-all"
                              >
                                {del.proof_url}
                                <ExternalLink className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                              </a>
                            )}
                          </div>
                        </div>
                        {isDataImage && (
                          <img
                            src={del.proof_url}
                            alt="Ảnh biên nhận nộp bài"
                            className="w-28 h-18 object-cover rounded border border-white/[0.08] shrink-0"
                          />
                        )}
                      </div>
                    )}

                    {/* Proof Editor */}
                    {isEditingProof && (
                      <div className="bg-[#161616] border border-white/[0.08] rounded-md p-4 space-y-3">
                        <div className="text-xs font-semibold text-[#FFFFFF]">
                          Lưu link hoặc ảnh chụp biên nhận nộp bài
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={
                              proofUrlInput.startsWith('data:')
                                ? '(Đã đính kèm ảnh chụp cục bộ)'
                                : proofUrlInput
                            }
                            onChange={(e) => setProofUrlInput(e.target.value)}
                            placeholder="Link biên nhận LMS / Drive / Email..."
                            className="px-3 py-1.5 text-xs bg-[#111111] border border-white/[0.08] rounded"
                          />
                          <input
                            type="text"
                            value={proofNoteInput}
                            onChange={(e) => setProofNoteInput(e.target.value)}
                            placeholder="Ghi chú biên nhận (VD: Nộp lúc 21:10, mã #88412)"
                            className="px-3 py-1.5 text-xs bg-[#111111] border border-white/[0.08] rounded"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer">
                            <ImageIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                            Tải ảnh chụp biên nhận
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleProofImageUpload(e, del)}
                              className="hidden"
                            />
                          </label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingProofId(null)}
                              className="px-3 py-1.5 text-xs text-[#A1A1AA] cursor-pointer"
                            >
                              Đóng
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveProof(del)}
                              className={`px-3.5 py-1.5 text-xs font-medium rounded cursor-pointer ${accentBtn}`}
                            >
                              Lưu biên nhận
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
