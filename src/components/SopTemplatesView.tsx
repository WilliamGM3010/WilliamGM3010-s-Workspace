import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Layers,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DeliverableColorTag,
  EisenhowerQuadrant,
  RuleCheckMode,
  RuleSeverity,
  SopMilestoneTemplate,
  SopRuleTemplate,
  SopTemplate,
  Space,
  WorkspaceType,
} from '../types/schema';
import { generateId } from '../services/storage';
import { addDaysToDateKey, formatVnDayMonth, toVnDateKey } from '../utils/format';

interface SopTemplatesViewProps {
  ownerId: string;
  workspaceType: WorkspaceType;
  spaces: Space[];
  templates: SopTemplate[];
  onCreateTemplate: (tpl: SopTemplate) => void;
  onUpdateTemplate: (tpl: SopTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
  onApplyTemplate: (payload: {
    templateTitle: string;
    spaceId: string;
    deliverables: Deliverable[];
    rules: AtomicRule[];
  }) => void;
}

const QUADRANT_OPTIONS: Array<{ value: EisenhowerQuadrant; label: string }> = [
  { value: 'urgent_important', label: 'Quan trọng & Gấp' },
  { value: 'important', label: 'Quan trọng' },
  { value: 'urgent', label: 'Gấp' },
  { value: 'later', label: 'Để sau' },
];

const COLOR_OPTIONS: Array<{ value: DeliverableColorTag; label: string; hex: string }> = [
  { value: 'ink', label: 'Xanh mực', hex: '#1E3A5F' },
  { value: 'crimson', label: 'Đỏ trầm', hex: '#B91C1C' },
  { value: 'amber', label: 'Hổ phách', hex: '#B45309' },
  { value: 'forest', label: 'Xanh rừng', hex: '#1B4332' },
  { value: 'slate', label: 'Xám đá', hex: '#57534E' },
];

const SEVERITY_LABEL: Record<RuleSeverity, { label: string; cls: string }> = {
  forbidden: { label: 'Cấm kỵ', cls: 'text-red-400 font-semibold' },
  warning: { label: 'Cảnh báo', cls: 'text-amber-400 font-medium' },
  tip: { label: 'Mẹo hay', cls: 'text-emerald-400 font-medium' },
};

function formatOffsetBadge(offsetDays: number): string {
  if (offsetDays === 0) return 'T-0';
  if (offsetDays < 0) return `T${offsetDays}`;
  return `T+${offsetDays}`;
}

export function SopTemplatesView({
  ownerId,
  workspaceType,
  spaces,
  templates,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onApplyTemplate,
}: SopTemplatesViewProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const [filterScope, setFilterScope] = useState<'current' | 'all'>('current');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Editor form state
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formWsType, setFormWsType] = useState<WorkspaceType>(workspaceType);
  const [formMilestones, setFormMilestones] = useState<SopMilestoneTemplate[]>([]);
  const [formRules, setFormRules] = useState<SopRuleTemplate[]>([]);

  // Apply modal state
  const [applyingTemplate, setApplyingTemplate] = useState<SopTemplate | null>(null);
  const [applySpaceId, setApplySpaceId] = useState<string>('');
  const [applyTargetDate, setApplyTargetDate] = useState<string>(() =>
    addDaysToDateKey(toVnDateKey(new Date()), 10)
  );
  const [applyTargetTime, setApplyTargetTime] = useState<string>('23:59');
  const [applyPrefix, setApplyPrefix] = useState<string>('');
  const [applyIncludeRules, setApplyIncludeRules] = useState<boolean>(true);

  const isWork = workspaceType === 'work';
  const accentBtn = isWork
    ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
    : 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  const visibleTemplates = useMemo(() => {
    if (filterScope === 'all') return templates;
    return templates.filter((t) => t.workspace_type === workspaceType);
  }, [templates, filterScope, workspaceType]);

  const applyPreviewMilestones = useMemo(() => {
    if (!applyingTemplate || !applyTargetDate) return [];
    const sorted = [...applyingTemplate.milestones_json].sort(
      (a, b) => a.offset_days - b.offset_days
    );
    return sorted.map((ms) => {
      const dueDateKey = addDaysToDateKey(applyTargetDate, ms.offset_days);
      const startDateKey =
        ms.duration_days && ms.duration_days > 1
          ? addDaysToDateKey(dueDateKey, -(ms.duration_days - 1))
          : null;
      return {
        milestone: ms,
        dueDateKey,
        startDateKey,
        finalTitle: applyPrefix.trim() ? `${applyPrefix.trim()} — ${ms.title}` : ms.title,
      };
    });
  }, [applyingTemplate, applyTargetDate, applyPrefix]);

  // === Editor Handlers ===
  const openCreateEditor = () => {
    setEditingId(null);
    setFormTitle('');
    setFormDesc('');
    setFormWsType(workspaceType);
    setFormMilestones([
      {
        id: generateId('ms'),
        offset_days: -7,
        title: 'T-7 · Chốt khung nội dung & kế hoạch',
        channel: isWork ? 'Email / Slack' : 'LMS',
        required_format: '.docx',
        eisenhower_quadrant: 'important',
        color_tag: isWork ? 'forest' : 'ink',
        duration_days: 2,
      },
      {
        id: generateId('ms'),
        offset_days: -2,
        title: 'T-2 · Chạy AI Kiểm duyệt & rà soát lỗi',
        channel: 'AI Kiểm duyệt',
        required_format: '.pdf',
        eisenhower_quadrant: 'urgent_important',
        color_tag: 'crimson',
      },
      {
        id: generateId('ms'),
        offset_days: 0,
        title: 'T-0 · Nộp / Bàn giao chính thức',
        channel: isWork ? 'Email đối tác' : 'LMS',
        required_format: '.pdf',
        eisenhower_quadrant: 'urgent_important',
        color_tag: 'amber',
      },
    ]);
    setFormRules([
      {
        id: generateId('sr'),
        content: 'Kiểm tra đúng định dạng tệp PDF và cú pháp đặt tên trước khi gửi.',
        severity: 'warning',
        check_mode: 'auto',
        activity_type: isWork ? 'Báo cáo công việc' : 'Tiểu luận',
        note_type: 'Bảng kiểm tra',
      },
    ]);
    setEditorOpen(true);
  };

  const openEditEditor = (tpl: SopTemplate) => {
    setEditingId(tpl.id);
    setFormTitle(tpl.title);
    setFormDesc(tpl.description);
    setFormWsType(tpl.workspace_type);
    setFormMilestones(tpl.milestones_json.map((m) => ({ ...m })));
    setFormRules(tpl.rules_json.map((r) => ({ ...r })));
    setEditorOpen(true);
  };

  const handleSaveTemplate = (e: FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;
    const nowIso = new Date().toISOString();
    const cleanedMilestones = formMilestones
      .filter((m) => m.title.trim())
      .sort((a, b) => a.offset_days - b.offset_days);
    const cleanedRules = formRules.filter((r) => r.content.trim());

    const payload: SopTemplate = {
      id: editingId || generateId('sop'),
      owner_id: ownerId,
      workspace_type: formWsType,
      title: formTitle.trim(),
      description: formDesc.trim(),
      milestones_json: cleanedMilestones,
      rules_json: cleanedRules,
      created_at:
        editingId
          ? templates.find((t) => t.id === editingId)?.created_at || nowIso
          : nowIso,
      updated_at: nowIso,
    };

    if (editingId) {
      onUpdateTemplate(payload);
    } else {
      onCreateTemplate(payload);
    }
    setEditorOpen(false);
    setEditingId(null);
  };

  const openApplyModal = (tpl: SopTemplate) => {
    setApplyingTemplate(tpl);
    setApplySpaceId(spaces[0]?.id || '');
    setApplyTargetDate(addDaysToDateKey(toVnDateKey(new Date()), 10));
    setApplyTargetTime(tpl.workspace_type === 'work' ? '17:00' : '23:59');
    setApplyPrefix('');
    setApplyIncludeRules(true);
  };

  const handleConfirmApply = (e: FormEvent) => {
    e.preventDefault();
    if (!applyingTemplate || !applySpaceId || !applyTargetDate) return;
    const targetSpace = spaces.find((s) => s.id === applySpaceId);
    const nowIso = new Date().toISOString();
    const timeStr = applyTargetTime || '23:59';

    const generatedDeliverables: Deliverable[] = applyPreviewMilestones.map((item) => ({
      id: generateId('del'),
      space_id: applySpaceId,
      title: item.finalTitle,
      start_at: item.startDateKey ? `${item.startDateKey}T09:00:00+07:00` : null,
      due_at: `${item.dueDateKey}T${timeStr}:00+07:00`,
      channel: item.milestone.channel || (isWork ? 'Email / Slack' : 'LMS'),
      submission_url: '',
      required_format: item.milestone.required_format || '.pdf',
      naming_pattern: '',
      pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
      direction: 'mine',
      eisenhower_quadrant: item.milestone.eisenhower_quadrant,
      color_tag: item.milestone.color_tag,
      proof_url: '',
      proof_note: '',
      is_sensitive: targetSpace?.is_sensitive ?? isWork,
      created_at: nowIso,
    }));

    const generatedRules: AtomicRule[] = applyIncludeRules
      ? applyingTemplate.rules_json.map((r) => ({
          id: generateId('rule'),
          space_id: applySpaceId,
          stakeholder_id: targetSpace?.stakeholder_id || null,
          content: r.content,
          activity_type: r.activity_type || (isWork ? 'Báo cáo công việc' : 'Tiểu luận'),
          note_type: r.note_type || 'Bảng kiểm tra',
          severity: r.severity,
          check_mode: r.check_mode,
          scope: 'space',
          visibility: 'private',
          created_at: nowIso,
        }))
      : [];

    onApplyTemplate({
      templateTitle: applyingTemplate.title,
      spaceId: applySpaceId,
      deliverables: generatedDeliverables,
      rules: generatedRules,
    });
    setApplyingTemplate(null);
  };

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-7 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
            Kho Mẫu Quy trình tái sử dụng
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#FFFFFF]">
            Mẫu quy trình (SOP &amp; Project Templates)
          </h1>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Chọn ngày đích T-0 để tự động tính lùi hàng loạt mốc đầu việc lên Lịch 2 tuần, Ma trận Eisenhower và nạp sẵn bộ quy tắc kiểm duyệt.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex p-0.5 bg-[#1C1C1C] border border-white/[0.08] rounded">
            <button
              type="button"
              onClick={() => setFilterScope('current')}
              className={`px-2.5 py-1 text-xs font-medium rounded-[3px] cursor-pointer whitespace-nowrap ${
                filterScope === 'current'
                  ? 'bg-[#111111] text-[#FFFFFF]'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {isWork ? 'Work Mode' : 'Study Mode'}
            </button>
            <button
              type="button"
              onClick={() => setFilterScope('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-[3px] cursor-pointer whitespace-nowrap ${
                filterScope === 'all'
                  ? 'bg-[#111111] text-[#FFFFFF]'
                  : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              Tất cả ({templates.length})
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateEditor}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${accentBtn}`}
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            Tạo mẫu SOP mới
          </button>
        </div>
      </div>

      {/* Create / Edit Template Form */}
      {editorOpen && (
        <form
          onSubmit={handleSaveTemplate}
          className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
            <h2 className="text-sm font-semibold text-[#FFFFFF]">
              {editingId ? 'Chỉnh sửa mẫu quy trình (SOP)' : 'Tạo mẫu quy trình (SOP) mới'}
            </h2>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Tên mẫu quy trình *
              </label>
              <input
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="VD: Quy trình Tiểu luận / NCKH chuẩn"
                className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Môi trường áp dụng
              </label>
              <select
                value={formWsType}
                onChange={(e) => setFormWsType(e.target.value as WorkspaceType)}
                className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded"
              >
                <option value="study">Study Mode (Học tập)</option>
                <option value="work">My Work Mode (Công việc)</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Mô tả ngắn
              </label>
              <input
                type="text"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="Mục đích sử dụng và tiêu chuẩn đầu ra của mẫu quy trình..."
                className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
              />
            </div>
          </div>

          {/* Milestones Builder */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#FFFFFF]">
                Các mốc lùi thời gian (tính từ Deadline T-0)
              </span>
              <button
                type="button"
                onClick={() =>
                  setFormMilestones((prev) => [
                    ...prev,
                    {
                      id: generateId('ms'),
                      offset_days: -3,
                      title: 'T-3 · Mốc kiểm tra mới',
                      channel: formWsType === 'work' ? 'Email / Slack' : 'LMS',
                      required_format: '.pdf',
                      eisenhower_quadrant: 'important',
                      color_tag: 'ink',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thêm mốc
              </button>
            </div>

            <div className="space-y-2">
              {formMilestones.map((ms, idx) => (
                <div
                  key={ms.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2.5 bg-[#161616] border border-white/[0.08] rounded items-center"
                >
                  <div className="md:col-span-2 flex items-center gap-1">
                    <span className="text-[11px] font-mono text-[#A1A1AA]">T</span>
                    <input
                      type="number"
                      max={0}
                      min={-60}
                      value={ms.offset_days}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setFormMilestones((prev) =>
                          prev.map((m, i) =>
                            i === idx ? { ...m, offset_days: Number.isNaN(val) ? 0 : val } : m
                          )
                        );
                      }}
                      className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-[#111111] border border-white/[0.08] rounded"
                    />
                  </div>
                  <input
                    type="text"
                    value={ms.title}
                    onChange={(e) =>
                      setFormMilestones((prev) =>
                        prev.map((m, i) => (i === idx ? { ...m, title: e.target.value } : m))
                      )
                    }
                    placeholder="Tên mốc công việc..."
                    className="md:col-span-4 px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                  />
                  <select
                    value={ms.eisenhower_quadrant}
                    onChange={(e) =>
                      setFormMilestones((prev) =>
                        prev.map((m, i) =>
                          i === idx
                            ? {
                                ...m,
                                eisenhower_quadrant: e.target.value as EisenhowerQuadrant,
                              }
                            : m
                        )
                      )
                    }
                    className="md:col-span-3 px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                  >
                    {QUADRANT_OPTIONS.map((q) => (
                      <option key={q.value} value={q.value}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ms.color_tag}
                    onChange={(e) =>
                      setFormMilestones((prev) =>
                        prev.map((m, i) =>
                          i === idx
                            ? { ...m, color_tag: e.target.value as DeliverableColorTag }
                            : m
                        )
                      )
                    }
                    className="md:col-span-2 px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                  >
                    {COLOR_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <div className="md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setFormMilestones((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Xóa mốc"
                      className="p-1 text-[#888888] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Rules Builder */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#FFFFFF]">
                Bộ quy tắc kiểm duyệt đi kèm ({formRules.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setFormRules((prev) => [
                    ...prev,
                    {
                      id: generateId('sr'),
                      content: '',
                      severity: 'warning',
                      check_mode: 'auto',
                      activity_type: formWsType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
                      note_type: 'Bảng kiểm tra',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thêm quy tắc
              </button>
            </div>

            <div className="space-y-2">
              {formRules.map((rule, idx) => (
                <div
                  key={rule.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 p-2.5 bg-[#161616] border border-white/[0.08] rounded items-center"
                >
                  <input
                    type="text"
                    value={rule.content}
                    onChange={(e) =>
                      setFormRules((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, content: e.target.value } : r))
                      )
                    }
                    placeholder="Nội dung quy tắc kiểm duyệt..."
                    className="md:col-span-7 px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                  />
                  <select
                    value={rule.severity}
                    onChange={(e) =>
                      setFormRules((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, severity: e.target.value as RuleSeverity } : r
                        )
                      )
                    }
                    className="md:col-span-2 px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                  >
                    <option value="forbidden">Cấm kỵ</option>
                    <option value="warning">Cảnh báo</option>
                    <option value="tip">Mẹo hay</option>
                  </select>
                  <select
                    value={rule.check_mode}
                    onChange={(e) =>
                      setFormRules((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, check_mode: e.target.value as RuleCheckMode }
                            : r
                        )
                      )
                    }
                    className="md:col-span-2 px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                  >
                    <option value="auto">Auto (AI)</option>
                    <option value="manual">Manual</option>
                  </select>
                  <div className="md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setFormRules((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Xóa quy tắc"
                      className="p-1 text-[#888888] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-3.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className={`px-4 py-1.5 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
            >
              {editingId ? 'Lưu cập nhật mẫu' : 'Lưu mẫu SOP'}
            </button>
          </div>
        </form>
      )}

      {/* Templates Grid */}
      {visibleTemplates.length === 0 ? (
        <div className="bg-[#111111] border border-white/[0.08] rounded-md p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[#FFFFFF]">
            Chưa có mẫu quy trình nào cho bộ lọc này
          </p>
          <button
            type="button"
            onClick={openCreateEditor}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            Tạo mẫu quy trình đầu tiên
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {visibleTemplates.map((tpl) => {
            const sortedMilestones = [...tpl.milestones_json].sort(
              (a, b) => a.offset_days - b.offset_days
            );
            return (
              <article
                key={tpl.id}
                className="bg-[#111111] border border-white/[0.08] rounded-md flex flex-col"
              >
                <div className="p-5 border-b border-white/[0.08] space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-mono text-[#888888]">
                        <span
                          className={
                            tpl.workspace_type === 'work'
                              ? 'text-emerald-400 font-semibold'
                              : 'text-[#38BDF8] font-semibold'
                          }
                        >
                          {tpl.workspace_type === 'work' ? 'WORK MODE' : 'STUDY MODE'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {sortedMilestones.length} mốc · {tpl.rules_json.length} quy tắc
                        </span>
                      </div>
                      <h2 className="mt-1 text-base font-semibold text-[#FFFFFF] leading-snug">
                        {tpl.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditEditor(tpl)}
                        aria-label={`Chỉnh sửa ${tpl.title}`}
                        className="p-1.5 text-[#A1A1AA] hover:text-white hover:bg-white/[0.06] rounded cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTemplate(tpl.id)}
                        aria-label={`Xóa ${tpl.title}`}
                        className="p-1.5 text-[#A1A1AA] hover:text-red-400 hover:bg-red-500/15 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  {tpl.description && (
                    <p className="text-xs text-[#A1A1AA] leading-relaxed">{tpl.description}</p>
                  )}
                </div>

                {/* Reverse Timeline Milestones Preview */}
                <div className="p-5 space-y-4 flex-1">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                      <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Lộ trình lùi từ hạn đích (T-0)
                    </div>
                    <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded bg-[#161616]">
                      {sortedMilestones.map((ms) => {
                        const colorHex =
                          COLOR_OPTIONS.find((c) => c.value === ms.color_tag)?.hex || '#57534E';
                        return (
                          <div
                            key={ms.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-1.5 h-4 rounded-[1px] shrink-0"
                                style={{ backgroundColor: colorHex }}
                              />
                              <span className="font-mono font-semibold text-[#FFFFFF] w-9 shrink-0 tabular-nums">
                                {formatOffsetBadge(ms.offset_days)}
                              </span>
                              <span className="text-[#FFFFFF] truncate">{ms.title}</span>
                            </div>
                            <span className="text-[10px] font-mono text-[#888888] shrink-0">
                              {
                                QUADRANT_OPTIONS.find((q) => q.value === ms.eisenhower_quadrant)
                                  ?.label
                              }
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Embedded Rules Preview */}
                  {tpl.rules_json.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                        <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Quy tắc kiểm duyệt kèm theo
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#A1A1AA]">
                        {tpl.rules_json.map((r) => (
                          <li key={r.id} className="flex items-start gap-2 leading-relaxed">
                            <span
                              className={`text-[10px] font-mono shrink-0 mt-0.5 ${
                                SEVERITY_LABEL[r.severity].cls
                              }`}
                            >
                              [{SEVERITY_LABEL[r.severity].label}]
                            </span>
                            <span className="text-[#FFFFFF]">{r.content}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Footer Action */}
                <div className="px-5 py-3.5 bg-[#161616] border-t border-white/[0.08] flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[#888888] inline-flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Tự động đổ vào Lịch 2 tuần &amp; Eisenhower
                  </span>
                  <button
                    type="button"
                    onClick={() => openApplyModal(tpl)}
                    disabled={spaces.length === 0}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50 ${accentBtn}`}
                  >
                    <Play className="w-3 h-3" strokeWidth={1.75} />
                    Áp dụng mẫu
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* APPLY TEMPLATE MODAL */}
      {applyingTemplate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/75 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setApplyingTemplate(null);
          }}
        >
          <form
            onSubmit={handleConfirmApply}
            className="w-full max-w-xl max-h-[88vh] overflow-y-auto bg-[#111111] border border-white/[0.08] rounded-md p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                  Áp dụng mẫu quy trình (SOP)
                </div>
                <h3 className="mt-0.5 text-base font-semibold text-[#FFFFFF]">
                  {applyingTemplate.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setApplyingTemplate(null)}
                className="text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Chọn {isWork ? 'Dự án / Khách hàng' : 'Môn học'} đích *
                </label>
                <select
                  required
                  value={applySpaceId}
                  onChange={(e) => setApplySpaceId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded-md"
                >
                  {spaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.code} — {sp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Ngày đích (Deadline T-0) *
                </label>
                <input
                  type="date"
                  required
                  value={applyTargetDate}
                  onChange={(e) => setApplyTargetDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#161616] border border-white/[0.08] rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Giờ chốt hạn
                </label>
                <input
                  type="time"
                  value={applyTargetTime}
                  onChange={(e) => setApplyTargetTime(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#161616] border border-white/[0.08] rounded-md"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Tiền tố tên đợt bài / chiến dịch (tùy chọn)
                </label>
                <input
                  type="text"
                  value={applyPrefix}
                  onChange={(e) => setApplyPrefix(e.target.value)}
                  placeholder={
                    isWork
                      ? 'VD: Chiến dịch Tết 2027'
                      : 'VD: Tiểu luận Cuối kỳ NCKH'
                  }
                  className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded-md"
                />
              </div>
            </div>

            {/* Live Reverse-Calculated Schedule Preview */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                Xem trước {applyPreviewMilestones.length} đầu việc sẽ được tạo tự động
              </div>
              <div className="border border-white/[0.08] rounded divide-y divide-white/[0.06] bg-[#161616]">
                {applyPreviewMilestones.map((item) => (
                  <div
                    key={item.milestone.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#FFFFFF] truncate">
                        {item.finalTitle}
                      </div>
                      <div className="text-[11px] text-[#888888] font-mono tabular-nums mt-0.5">
                        {formatOffsetBadge(item.milestone.offset_days)}
                        {item.startDateKey
                          ? ` · ${formatVnDayMonth(item.startDateKey)} → ${formatVnDayMonth(
                              item.dueDateKey
                            )}`
                          : ` · Hạn ${formatVnDayMonth(item.dueDateKey)}`}{' '}
                        ·{' '}
                        {
                          QUADRANT_OPTIONS.find(
                            (q) => q.value === item.milestone.eisenhower_quadrant
                          )?.label
                        }
                      </div>
                    </div>
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} />
                  </div>
                ))}
              </div>
            </div>

            {applyingTemplate.rules_json.length > 0 && (
              <label className="flex items-start gap-2 text-xs text-[#FFFFFF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyIncludeRules}
                  onChange={(e) => setApplyIncludeRules(e.target.checked)}
                  className="mt-0.5 accent-[#0099FF]"
                />
                <span>
                  Nạp kèm <strong className="font-mono">{applyingTemplate.rules_json.length}</strong>{' '}
                  quy tắc kiểm duyệt chuẩn vào không gian đích.
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setApplyingTemplate(null)}
                className="px-3.5 py-2 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
              >
                Tạo lộ trình ngay
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
