import { useMemo } from 'react';
import {
  ArrowRight,
  Clock,
  FileText,
  FolderOpen,
  Lock,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DocumentItem,
  NoteItem,
  Space,
  Workspace,
} from '../types/schema';
import {
  formatVnDateTime,
  getDeadlineUrgency,
  isDeliverableDone,
} from '../utils/format';

interface TodayViewProps {
  workspace: Workspace;
  spaces: Space[];
  deliverables: Deliverable[];
  rules: AtomicRule[];
  notes: NoteItem[];
  documents: DocumentItem[];
  privacyMode: boolean;
  onOpenCapture: () => void;
  onSelectSpace: (spaceId: string, tab?: 'notes' | 'documents' | 'rules' | 'deliverables') => void;
  onOpenAuditor: (deliverableId?: string) => void;
  onOpenRepository: () => void;
}

export function TodayView({
  workspace,
  spaces,
  deliverables,
  rules,
  notes,
  documents,
  privacyMode,
  onOpenCapture,
  onSelectSpace,
  onOpenAuditor,
  onOpenRepository,
}: TodayViewProps) {
  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);

  const sortedDeliverables = useMemo(() => {
    return [...deliverables].sort((a, b) => {
      const aDone = isDeliverableDone(a.pipeline_stage) ? 1 : 0;
      const bDone = isDeliverableDone(b.pipeline_stage) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
    });
  }, [deliverables]);

  const openCount = useMemo(
    () => deliverables.filter((d) => !isDeliverableDone(d.pipeline_stage)).length,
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

  const isWork = workspace.type === 'work';
  const accentBtn = isWork
    ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
    : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

  const todayFormatted = useMemo(() => {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
  }, []);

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
            {urgentCount > 0 ? `${urgentCount} mục sắp đến hạn (≤ 3 ngày)` : 'Không có mục quá gấp'}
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
            {notes.length} ghi chép đã lưu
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

      {/* Main Runway: Deadlines & Deliverables */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1A1A1A]">
              Đường băng Hạn nộp & Bàn giao
            </h2>
            <p className="text-xs text-[#5C5A54] mt-0.5">
              Tự động sắp xếp theo độ gấp và liên kết trực tiếp với tập quy tắc kiểm duyệt của từng không gian.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuditor()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
            Mở AI Kiểm duyệt
          </button>
        </div>

        {sortedDeliverables.length === 0 ? (
          <div className="bg-white border border-[#E2DFD7] rounded-md p-8 text-center">
            <p className="text-sm text-[#5C5A54]">
              Chưa có đầu việc nộp bài hoặc bàn giao nào trong không gian này.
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
            {sortedDeliverables.map((del) => {
              const space = spaceMap.get(del.space_id);
              const done = isDeliverableDone(del.pipeline_stage);
              const urgency = getDeadlineUrgency(del.due_at, done);
              const linkedRuleCount = rules.filter((r) => r.space_id === del.space_id).length;
              const shouldBlur = privacyMode && (del.is_sensitive || space?.is_sensitive || isWork);

              const urgencyColor =
                urgency.tone === 'error'
                  ? 'text-[#B42318] font-medium'
                  : urgency.tone === 'warning'
                    ? 'text-[#B54708] font-medium'
                    : urgency.tone === 'pass'
                      ? 'text-[#166534] font-medium'
                      : 'text-[#5C5A54]';

              return (
                <div
                  key={del.id}
                  className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F7F6F2]/60 transition-colors"
                >
                  <div className={`min-w-0 flex-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5A54]">
                      <span className="font-mono font-medium text-[#1A1A1A]">
                        {space?.code || 'CHUNG'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{space?.name || 'Không gian mặc định'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {del.direction === 'waiting_for' ? 'Chờ phản hồi đối tác' : del.channel}
                      </span>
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
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectSpace(del.space_id, 'deliverables')}
                      className="px-3 py-1.5 text-xs font-medium text-[#5C5A54] hover:text-[#1A1A1A] bg-[#F7F6F2] hover:bg-[#EFECE6] border border-[#E2DFD7] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Chi tiết
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAuditor(del.id)}
                      className="px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white hover:bg-[#EFECE6] border border-[#E2DFD7] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Kiểm duyệt bản nháp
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
