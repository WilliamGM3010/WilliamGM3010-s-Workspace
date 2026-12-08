import { Fragment, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Link2,
  Palette,
  PanelRightOpen,
  Pencil,
  Plus,
  Presentation,
  Trash2,
  X,
} from 'lucide-react';
import {
  STUDY_PIPELINE_STAGES,
  WORK_PIPELINE_STAGES,
  type Deliverable,
  type DeliverableOutputType,
  type PipelineStage,
  type Space,
  type WorkspaceType,
} from '../types/schema';
import { generateId } from '../services/storage';
import { isDeliverableDone, toVnDateKey } from '../utils/format';

interface MasterplanSheetViewProps {
  space: Space;
  workspaceType: WorkspaceType;
  deliverables: Deliverable[];
  onAddDeliverable: (d: Deliverable) => void;
  onUpdateDeliverable: (d: Deliverable) => void;
  onDeleteDeliverable: (id: string) => void;
  onInspectDeliverable?: (deliverableId: string) => void;
  onOpenAuditor?: (deliverableId: string) => void;
}

type StatusBucket = 'all' | 'done' | 'in_progress' | 'review' | 'not_started';

const PRESET_PHASES_WORK = ['PRE-EVENT', 'IN-EVENT', 'POST-EVENT'];
const PRESET_PHASES_STUDY = ['KHỞI ĐỘNG', 'GIỮA KỲ', 'CUỐI KỲ'];

const OUTPUT_TYPE_OPTIONS: Array<{ value: DeliverableOutputType; label: string }> = [
  { value: 'sheet', label: 'Google Sheets / Excel' },
  { value: 'doc', label: 'Docs / Văn bản' },
  { value: 'slides', label: 'Slides / Deck' },
  { value: 'design', label: 'Design / Canva' },
  { value: 'link', label: 'Liên kết khác' },
];

const PIC_PALETTE = [
  { bg: '#F4F4F5', text: '#27272A', border: '#E4E4E7' },
  { bg: '#EEF2FF', text: '#3730A3', border: '#C7D2FE' },
  { bg: '#ECFDF5', text: '#065F46', border: '#A7F3D0' },
  { bg: '#FFF7ED', text: '#9A3412', border: '#FED7AA' },
  { bg: '#FDF2F8', text: '#9D174D', border: '#FBCFE8' },
  { bg: '#F0F9FF', text: '#075985', border: '#BAE6FD' },
  { bg: '#FEFCE8', text: '#854D0E', border: '#FEF08A' },
];

function getPicStyle(name: string) {
  const normalized = name.trim().toLowerCase();
  if (normalized === 'cả team' || normalized === 'ca team' || normalized === 'all team') {
    return { bg: '#111111', text: '#FFFFFF', border: '#111111' };
  }
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return PIC_PALETTE[hash % PIC_PALETTE.length];
}

function classifyStageBucket(stage: PipelineStage): Exclude<StatusBucket, 'all'> {
  if (isDeliverableDone(stage)) return 'done';
  if (stage === 'Chưa bắt đầu' || stage === 'not_started') return 'not_started';
  if (
    stage === 'Đã qua AI Audit' ||
    stage === 'Đã qua AI QA' ||
    stage === 'Kiểm duyệt nội bộ' ||
    stage === 'Đã gửi đối tác'
  ) {
    return 'review';
  }
  return 'in_progress';
}

function getStageCellStyle(stage: PipelineStage): {
  bg: string;
  text: string;
  shortLabel: string;
} {
  const bucket = classifyStageBucket(stage);
  if (bucket === 'done') {
    return { bg: '#ECFDF5', text: '#15803D', shortLabel: 'Đã xong' };
  }
  if (bucket === 'review') {
    return { bg: '#EFF6FF', text: '#1E3A5F', shortLabel: 'Chờ duyệt / QA' };
  }
  if (bucket === 'not_started') {
    return { bg: '#F4F4F5', text: '#57534E', shortLabel: 'Chưa bắt đầu' };
  }
  return { bg: '#FFFBEB', text: '#B45309', shortLabel: 'Đang làm' };
}

function formatDdMm(iso: string): string {
  const key = toVnDateKey(iso);
  const parts = key.split('-');
  if (parts.length !== 3) return '--/--';
  return `${parts[2]}/${parts[1]}`;
}

function isOverdueOpen(del: Deliverable): boolean {
  if (isDeliverableDone(del.pipeline_stage)) return false;
  const dueTs = new Date(del.due_at).getTime();
  return !Number.isNaN(dueTs) && dueTs < Date.now();
}

function renderOutputIcon(type?: DeliverableOutputType) {
  switch (type) {
    case 'sheet':
      return <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.6} />;
    case 'doc':
      return <FileText className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" strokeWidth={1.6} />;
    case 'slides':
      return <Presentation className="w-3.5 h-3.5 text-amber-400 shrink-0" strokeWidth={1.6} />;
    case 'design':
      return <Palette className="w-3.5 h-3.5 text-purple-400 shrink-0" strokeWidth={1.6} />;
    default:
      return <Link2 className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" strokeWidth={1.6} />;
  }
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, ' | ');
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function MasterplanSheetView({
  space,
  workspaceType,
  deliverables,
  onAddDeliverable,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onInspectDeliverable,
  onOpenAuditor,
}: MasterplanSheetViewProps) {
  // === 100% React Hooks unconditionally at top ===
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [picFilter, setPicFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusBucket>('all');

  // Inline title editor
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleVal, setEditingTitleVal] = useState('');

  // Inline deadline editor
  const [editingDateId, setEditingDateId] = useState<string | null>(null);

  // PIC popover
  const [picPopoverId, setPicPopoverId] = useState<string | null>(null);
  const [picDraftInput, setPicDraftInput] = useState('');

  // Output editor popover
  const [outputPopoverId, setOutputPopoverId] = useState<string | null>(null);
  const [outputTitleDraft, setOutputTitleDraft] = useState('');
  const [outputUrlDraft, setOutputUrlDraft] = useState('');
  const [outputTypeDraft, setOutputTypeDraft] = useState<DeliverableOutputType>('doc');

  // Inline note drafts (only active cell tracked)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteVal, setEditingNoteVal] = useState('');

  // Inline group quick-add row
  const [quickAddGroupKey, setQuickAddGroupKey] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [quickAddDue, setQuickAddDue] = useState(() => toVnDateKey(new Date(Date.now() + 3 * 86400_000).toISOString()));

  // Full Add Task modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPhase, setNewPhase] = useState(
    workspaceType === 'work' ? 'PRE-EVENT' : 'CUỐI KỲ'
  );
  const [newGroup, setNewGroup] = useState(
    workspaceType === 'work' ? 'KICK-OFF' : 'TRIỂN KHAI'
  );
  const [newTitle, setNewTitle] = useState('');
  const [newDueDate, setNewDueDate] = useState(() =>
    toVnDateKey(new Date(Date.now() + 4 * 86400_000).toISOString())
  );
  const [newPicsText, setNewPicsText] = useState('');
  const [newOutputTitle, setNewOutputTitle] = useState('');
  const [newOutputUrl, setNewOutputUrl] = useState('');
  const [newOutputType, setNewOutputType] = useState<DeliverableOutputType>('doc');
  const [newNote, setNewNote] = useState('');

  const isWork = workspaceType === 'work';
  const stages: PipelineStage[] = isWork ? WORK_PIPELINE_STAGES : STUDY_PIPELINE_STAGES;
  const phasePresets = isWork ? PRESET_PHASES_WORK : PRESET_PHASES_STUDY;

  // Completion progress across ALL deliverables in this space
  const completionStats = useMemo(() => {
    const total = deliverables.length;
    const done = deliverables.filter((d) => isDeliverableDone(d.pipeline_stage)).length;
    const percent = total > 0 ? (done / total) * 100 : 0;
    const formatted = percent.toLocaleString('vi-VN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return { total, done, percent, formatted };
  }, [deliverables]);

  // Distinct phases & PICs for filter dropdowns & quick-pick popovers
  const allPhases = useMemo(() => {
    const set = new Set<string>();
    deliverables.forEach((d) => {
      set.add((d.phase || 'CHUNG').trim().toUpperCase());
    });
    return Array.from(set);
  }, [deliverables]);

  const allPics = useMemo(() => {
    const set = new Set<string>(['cả team']);
    deliverables.forEach((d) => {
      (d.pics || []).forEach((p) => {
        if (p.trim()) set.add(p.trim());
      });
    });
    return Array.from(set);
  }, [deliverables]);

  // Apply filters
  const filteredDeliverables = useMemo(() => {
    return deliverables.filter((d) => {
      const p = (d.phase || 'CHUNG').trim().toUpperCase();
      if (phaseFilter !== 'all' && p !== phaseFilter) return false;
      if (picFilter !== 'all') {
        const pics = d.pics || [];
        if (!pics.includes(picFilter)) return false;
      }
      if (statusFilter !== 'all') {
        if (classifyStageBucket(d.pipeline_stage) !== statusFilter) return false;
      }
      return true;
    });
  }, [deliverables, phaseFilter, picFilter, statusFilter]);

  // Group hierarchically: Phase -> task_group -> sorted rows (by sort_order, then due_at)
  const groupedPhases = useMemo(() => {
    const phaseOrder = new Map<string, number>();
    phasePresets.forEach((p, idx) => phaseOrder.set(p, idx));

    const phaseMap = new Map<string, Map<string, Deliverable[]>>();
    const sorted = [...filteredDeliverables].sort((a, b) => {
      const ao = typeof a.sort_order === 'number' ? a.sort_order : 9999;
      const bo = typeof b.sort_order === 'number' ? b.sort_order : 9999;
      if (ao !== bo) return ao - bo;
      return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
    });

    for (const del of sorted) {
      const ph = (del.phase || 'CHUNG').trim().toUpperCase();
      const grp = (del.task_group || 'CÔNG VIỆC CHUNG').trim().toUpperCase();
      if (!phaseMap.has(ph)) phaseMap.set(ph, new Map());
      const grpMap = phaseMap.get(ph)!;
      if (!grpMap.has(grp)) grpMap.set(grp, []);
      grpMap.get(grp)!.push(del);
    }

    const entries = Array.from(phaseMap.entries()).sort(([pa], [pb]) => {
      const ia = phaseOrder.has(pa) ? phaseOrder.get(pa)! : 100;
      const ib = phaseOrder.has(pb) ? phaseOrder.get(pb)! : 100;
      if (ia !== ib) return ia - ib;
      return pa.localeCompare(pb, 'vi');
    });

    return entries.map(([phase, groupMap]) => {
      const groups = Array.from(groupMap.entries()).map(([taskGroup, items]) => ({
        taskGroup,
        groupKey: `${phase}::${taskGroup}`,
        items,
        // +1 row for inline "+ Thêm đầu việc vào nhóm này"
        rowSpan: items.length + 1,
      }));
      const totalPhaseRows = groups.reduce((acc, g) => acc + g.rowSpan, 0);
      return {
        phase,
        groups,
        rowSpan: totalPhaseRows,
      };
    });
  }, [filteredDeliverables, phasePresets]);

  // === Handlers ===
  const commitTitleEdit = (del: Deliverable) => {
    const trimmed = editingTitleVal.trim();
    if (trimmed && trimmed !== del.title) {
      onUpdateDeliverable({ ...del, title: trimmed });
    }
    setEditingTitleId(null);
  };

  const commitDateEdit = (del: Deliverable, dateKey: string) => {
    if (dateKey) {
      onUpdateDeliverable({
        ...del,
        due_at: `${dateKey}T23:59:00+07:00`,
      });
    }
    setEditingDateId(null);
  };

  const togglePicOnDeliverable = (del: Deliverable, picName: string) => {
    const current = del.pics || [];
    const next = current.includes(picName)
      ? current.filter((p) => p !== picName)
      : [...current, picName];
    onUpdateDeliverable({ ...del, pics: next });
  };

  const addCustomPic = (del: Deliverable) => {
    const clean = picDraftInput.trim();
    if (!clean) return;
    const current = del.pics || [];
    if (!current.includes(clean)) {
      onUpdateDeliverable({ ...del, pics: [...current, clean] });
    }
    setPicDraftInput('');
  };

  const openOutputEditor = (del: Deliverable) => {
    setOutputPopoverId(del.id);
    setOutputTitleDraft(del.output_title || '');
    setOutputUrlDraft(del.output_url || del.submission_url || '');
    setOutputTypeDraft(del.output_type || 'doc');
  };

  const saveOutputEditor = (e: FormEvent, del: Deliverable) => {
    e.preventDefault();
    onUpdateDeliverable({
      ...del,
      output_title: outputTitleDraft.trim(),
      output_url: outputUrlDraft.trim(),
      output_type: outputTypeDraft,
    });
    setOutputPopoverId(null);
  };

  const commitNoteEdit = (del: Deliverable) => {
    const trimmed = editingNoteVal.trim();
    if (trimmed !== (del.note || '')) {
      onUpdateDeliverable({ ...del, note: trimmed });
    }
    setEditingNoteId(null);
  };

  const handleGroupQuickAdd = (e: FormEvent, phase: string, taskGroup: string) => {
    e.preventDefault();
    if (!quickAddTitle.trim()) return;
    const maxSort = deliverables.reduce(
      (max, d) => (typeof d.sort_order === 'number' && d.sort_order > max ? d.sort_order : max),
      deliverables.length
    );
    const created: Deliverable = {
      id: generateId('del'),
      space_id: space.id,
      title: quickAddTitle.trim(),
      due_at: `${quickAddDue || toVnDateKey(new Date().toISOString())}T23:59:00+07:00`,
      channel: isWork ? 'Slack / Email' : 'LMS',
      submission_url: '',
      required_format: '.pdf',
      naming_pattern: '',
      pipeline_stage: stages[0],
      direction: 'mine',
      eisenhower_quadrant: 'important',
      color_tag: isWork ? 'forest' : 'ink',
      phase,
      task_group: taskGroup,
      sort_order: maxSort + 1,
      pics: [],
      output_title: '',
      output_url: '',
      output_type: 'doc',
      note: '',
      proof_url: '',
      proof_note: '',
      deadline_history_json: [],
      is_sensitive: isWork,
      created_at: new Date().toISOString(),
    };
    onAddDeliverable(created);
    setQuickAddTitle('');
    setQuickAddGroupKey(null);
  };

  const handleAddModalSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const maxSort = deliverables.reduce(
      (max, d) => (typeof d.sort_order === 'number' && d.sort_order > max ? d.sort_order : max),
      deliverables.length
    );
    const parsedPics = newPicsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const created: Deliverable = {
      id: generateId('del'),
      space_id: space.id,
      title: newTitle.trim(),
      due_at: `${newDueDate}T23:59:00+07:00`,
      channel: isWork ? 'Slack / Email' : 'LMS',
      submission_url: newOutputUrl.trim(),
      required_format: '.pdf',
      naming_pattern: '',
      pipeline_stage: stages[0],
      direction: 'mine',
      eisenhower_quadrant: 'important',
      color_tag: isWork ? 'forest' : 'ink',
      phase: newPhase.trim().toUpperCase() || 'CHUNG',
      task_group: newGroup.trim().toUpperCase() || 'CÔNG VIỆC CHUNG',
      sort_order: maxSort + 1,
      pics: parsedPics,
      output_title: newOutputTitle.trim(),
      output_url: newOutputUrl.trim(),
      output_type: newOutputType,
      note: newNote.trim(),
      proof_url: '',
      proof_note: '',
      deadline_history_json: [],
      is_sensitive: isWork,
      created_at: new Date().toISOString(),
    };
    onAddDeliverable(created);
    setNewTitle('');
    setNewPicsText('');
    setNewOutputTitle('');
    setNewOutputUrl('');
    setNewNote('');
    setShowAddModal(false);
  };

  const handleExportCsv = () => {
    const header = [
      'PHASE',
      'NỘI DUNG',
      'CÔNG VIỆC',
      'DEADLINE',
      'PIC',
      'TRẠNG THÁI',
      'OUTPUT',
      'NOTE',
    ];
    const rows: string[][] = [];
    groupedPhases.forEach((ph) => {
      ph.groups.forEach((grp) => {
        grp.items.forEach((del) => {
          const outputStr = del.output_url
            ? `${del.output_title || del.output_url} (${del.output_url})`
            : del.output_title || '';
          rows.push([
            ph.phase,
            grp.taskGroup,
            del.title,
            formatDdMm(del.due_at),
            (del.pics || []).join(', '),
            del.pipeline_stage,
            outputStr,
            del.note || '',
          ]);
        });
      });
    });

    const csvLines = [header, ...rows].map((row) => row.map(escapeCsvCell).join(','));
    const bom = '\uFEFF';
    const blob = new Blob([bom + csvLines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Masterplan_${space.code.replace(/[^A-Za-z0-9_-]/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 1. Header Progress Bar Card */}
      <div className="bg-[#111111] border border-white/[0.08] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#888888]">
              WORKING SPACE · MASTERPLAN
            </div>
            <h2 className="text-lg font-bold tracking-tight text-[#FFFFFF]">
              {space.name}
            </h2>
          </div>

          <div className="flex items-baseline gap-2.5 sm:text-right">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#FFFFFF]">
              {completionStats.formatted}%
            </span>
            <span className="text-xs font-mono tabular-nums text-[#888888]">
              ({completionStats.done}/{completionStats.total} đầu việc)
            </span>
          </div>
        </div>

        {/* Monochrome Crisp Progress Track */}
        <div className="w-full h-2 bg-white/[0.08] rounded-sm overflow-hidden">
          <div
            className="h-full bg-[#0099FF] transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, completionStats.percent))}%` }}
          />
        </div>

        {/* Filter Bar + CSV Export + Add Task */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value)}
              aria-label="Lọc theo Phase"
              className="px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
            >
              <option value="all">Tất cả Phase ({allPhases.length})</option>
              {allPhases.map((ph) => (
                <option key={ph} value={ph}>
                  {ph}
                </option>
              ))}
            </select>

            <select
              value={picFilter}
              onChange={(e) => setPicFilter(e.target.value)}
              aria-label="Lọc theo PIC"
              className="px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
            >
              <option value="all">Tất cả PIC</option>
              {allPics.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusBucket)}
              aria-label="Lọc theo Trạng thái"
              className="px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="done">Đã xong</option>
              <option value="in_progress">Đang làm</option>
              <option value="review">Chờ duyệt / QA</option>
              <option value="not_started">Chưa bắt đầu</option>
            </select>

            {(phaseFilter !== 'all' || picFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setPhaseFilter('all');
                  setPicFilter('all');
                  setStatusFilter('all');
                }}
                className="text-xs text-[#888888] hover:text-white underline cursor-pointer px-1"
              >
                Xóa lọc
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
              Xuất bảng Masterplan (.CSV UTF-8)
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0099FF] hover:bg-[#0088EE] rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              Thêm công việc
            </button>
          </div>
        </div>
      </div>

      {/* 2. 8-Column Masterplan Sheet Table with Hierarchical Row-Span Grouping */}
      <div className="bg-[#111111] border border-white/[0.08] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs min-w-[960px]">
            <thead>
              <tr className="bg-[#161616] border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-[0.08em] text-[#888888]">
                <th className="w-11 px-2 py-3 text-center border-r border-white/[0.08]">PHASE</th>
                <th className="w-36 px-3 py-3 text-left border-r border-white/[0.08]">NỘI DUNG</th>
                <th className="min-w-[230px] px-3 py-3 text-left border-r border-white/[0.08]">
                  CÔNG VIỆC
                </th>
                <th className="w-24 px-2.5 py-3 text-center border-r border-white/[0.08]">
                  DEADLINE
                </th>
                <th className="w-40 px-3 py-3 text-left border-r border-white/[0.08]">PIC</th>
                <th className="w-40 px-2.5 py-3 text-left border-r border-white/[0.08]">
                  TRẠNG THÁI
                </th>
                <th className="w-48 px-3 py-3 text-left border-r border-white/[0.08]">OUTPUT</th>
                <th className="min-w-[200px] px-3 py-3 text-left">NOTE</th>
              </tr>
            </thead>
            <tbody>
              {groupedPhases.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-6 text-center text-[#888888]">
                    <p className="text-sm text-[#FFFFFF] font-medium">
                      Chưa có đầu việc nào khớp bộ lọc hiện tại.
                    </p>
                    <p className="text-xs mt-1">
                      Bấm &ldquo;+ Thêm công việc&rdquo; để khởi tạo hàng Masterplan đầu tiên cho{' '}
                      <span className="font-mono">{space.code}</span>.
                    </p>
                  </td>
                </tr>
              ) : (
                groupedPhases.map((phaseBlock) =>
                  phaseBlock.groups.map((grp, grpIdx) => (
                    <Fragment key={grp.groupKey}>
                      {grp.items.map((del, itemIdx) => {
                        const isFirstOfPhase = grpIdx === 0 && itemIdx === 0;
                        const isFirstOfGroup = itemIdx === 0;
                        const overdue = isOverdueOpen(del);
                        const stageStyle = getStageCellStyle(del.pipeline_stage);
                        const pics = del.pics || [];

                        return (
                          <tr
                            key={del.id}
                            className="border-b border-white/[0.08] hover:bg-white/[0.06] align-top"
                          >
                            {/* Col 1: PHASE (rowSpan across entire phase, rotated vertical text, monochrome #111111) */}
                            {isFirstOfPhase && (
                              <td
                                rowSpan={phaseBlock.rowSpan}
                                className="bg-[#0099FF] text-white border-r border-white/[0.08] text-center align-middle p-1 select-none"
                              >
                                <div
                                  className="inline-block font-mono text-[11px] font-semibold tracking-[0.14em] uppercase whitespace-nowrap"
                                  style={{
                                    writingMode: 'vertical-rl',
                                    transform: 'rotate(180deg)',
                                  }}
                                >
                                  {phaseBlock.phase}
                                </div>
                              </td>
                            )}

                            {/* Col 2: NỘI DUNG (rowSpan across task_group) */}
                            {isFirstOfGroup && (
                              <td
                                rowSpan={grp.rowSpan}
                                className="bg-[#161616] border-r border-white/[0.08] px-3 py-3 align-middle"
                              >
                                <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[#FFFFFF] leading-snug">
                                  {grp.taskGroup}
                                </div>
                                <div className="text-[10px] font-mono text-[#888888] tabular-nums mt-1">
                                  {grp.items.length} việc
                                </div>
                              </td>
                            )}

                            {/* Col 3: CÔNG VIỆC (inline click-to-edit + sidecar inspect button) */}
                            <td className="px-3 py-2.5 border-r border-white/[0.08] group">
                              {editingTitleId === del.id ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingTitleVal}
                                  onChange={(e) => setEditingTitleVal(e.target.value)}
                                  onBlur={() => commitTitleEdit(del)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitTitleEdit(del);
                                    if (e.key === 'Escape') setEditingTitleId(null);
                                  }}
                                  className="w-full px-2 py-1 text-xs bg-[#111111] border border-white/[0.18] rounded text-[#FFFFFF] focus:outline-none"
                                />
                              ) : (
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTitleId(del.id);
                                      setEditingTitleVal(del.title);
                                    }}
                                    title="Nhấp để sửa nhanh tên công việc"
                                    className={`text-left leading-relaxed cursor-text flex-1 ${
                                      isDeliverableDone(del.pipeline_stage)
                                        ? 'text-[#888888] line-through'
                                        : 'text-[#FFFFFF] font-medium'
                                    }`}
                                  >
                                    {del.title}
                                  </button>
                                  <div className="flex items-center gap-0.5 shrink-0 opacity-60 group-hover:opacity-100 transition-opacity">
                                    {onInspectDeliverable && (
                                      <button
                                        type="button"
                                        onClick={() => onInspectDeliverable(del.id)}
                                        title="Mở chi tiết & AI Audit ở ngăn phụ"
                                        className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
                                      >
                                        <PanelRightOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onDeleteDeliverable(del.id)}
                                      title="Xóa công việc"
                                      className="p-1 text-[#888888] hover:text-red-400 rounded cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </td>

                            {/* Col 4: DEADLINE (dd/mm mono, click to pick date, crimson if overdue) */}
                            <td className="px-2 py-2.5 border-r border-white/[0.08] text-center align-middle">
                              {editingDateId === del.id ? (
                                <input
                                  type="date"
                                  autoFocus
                                  defaultValue={toVnDateKey(del.due_at)}
                                  onBlur={(e) => commitDateEdit(del, e.target.value)}
                                  onChange={(e) => commitDateEdit(del, e.target.value)}
                                  className="w-full px-1 py-0.5 text-[11px] font-mono bg-[#111111] border border-white/[0.18] rounded"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setEditingDateId(del.id)}
                                  title="Nhấp để đổi hạn chót"
                                  className={`font-mono text-xs tabular-nums px-1.5 py-0.5 rounded hover:bg-white/[0.06] cursor-pointer ${
                                    overdue
                                      ? 'text-red-400 font-semibold'
                                      : 'text-[#FFFFFF]'
                                  }`}
                                >
                                  {formatDdMm(del.due_at)}
                                </button>
                              )}
                            </td>

                            {/* Col 5: PIC (multi-pill pastel tags + inline popover) */}
                            <td className="px-2.5 py-2 border-r border-white/[0.08] relative">
                              <button
                                type="button"
                                onClick={() => {
                                  setPicPopoverId(picPopoverId === del.id ? null : del.id);
                                  setPicDraftInput('');
                                }}
                                className="w-full text-left flex flex-wrap gap-1 min-h-[24px] items-center cursor-pointer"
                                title="Nhấp để gán hoặc chỉnh sửa người phụ trách"
                              >
                                {pics.length === 0 ? (
                                  <span className="text-[11px] text-[#A1A1AA] hover:text-white">
                                    + Gán PIC
                                  </span>
                                ) : (
                                  pics.map((name) => {
                                    const st = getPicStyle(name);
                                    return (
                                      <span
                                        key={name}
                                        className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap"
                                        style={{
                                          backgroundColor: st.bg,
                                          color: st.text,
                                          borderColor: st.border,
                                        }}
                                      >
                                        {name}
                                      </span>
                                    );
                                  })
                                )}
                              </button>

                              {picPopoverId === del.id && (
                                <div className="absolute left-2 top-full mt-1 z-30 w-56 bg-[#111111] border border-white/[0.18] rounded-md p-2.5 space-y-2">
                                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                                    <span>Chọn PIC</span>
                                    <button
                                      type="button"
                                      onClick={() => setPicPopoverId(null)}
                                      className="text-[#888888] hover:text-white cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    </button>
                                  </div>
                                  <div className="max-h-36 overflow-y-auto space-y-1">
                                    {allPics.map((member) => {
                                      const selected = pics.includes(member);
                                      return (
                                        <button
                                          key={member}
                                          type="button"
                                          onClick={() => togglePicOnDeliverable(del, member)}
                                          className={`w-full flex items-center justify-between px-2 py-1 text-xs rounded cursor-pointer ${
                                            selected
                                              ? 'bg-[#1C1C1C] font-medium text-[#FFFFFF]'
                                              : 'hover:bg-white/[0.06] text-[#A1A1AA]'
                                          }`}
                                        >
                                          <span className="truncate">{member}</span>
                                          {selected && (
                                            <Check className="w-3.5 h-3.5 text-[#FFFFFF] shrink-0" strokeWidth={1.75} />
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="pt-1.5 border-t border-white/[0.08] flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={picDraftInput}
                                      onChange={(e) => setPicDraftInput(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          addCustomPic(del);
                                        }
                                      }}
                                      placeholder="Thêm tên + Enter..."
                                      className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#161616] border border-white/[0.08] rounded"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => addCustomPic(del)}
                                      className="px-2 py-1 text-[11px] font-medium bg-[#0099FF] text-white rounded cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              )}
                            </td>

                            {/* Col 6: TRẠNG THÁI (full-cell soft tint dropdown synced to Supabase) */}
                            <td
                              className="p-0 border-r border-white/[0.08] align-middle"
                              style={{ backgroundColor: stageStyle.bg }}
                            >
                              <select
                                value={del.pipeline_stage}
                                onChange={(e) =>
                                  onUpdateDeliverable({
                                    ...del,
                                    pipeline_stage: e.target.value as PipelineStage,
                                  })
                                }
                                aria-label={`Trạng thái ${del.title}`}
                                className="w-full h-full px-2.5 py-2.5 text-xs font-medium bg-transparent focus:outline-none cursor-pointer"
                                style={{ color: stageStyle.text }}
                              >
                                {stages.map((st) => (
                                  <option key={st} value={st} className="bg-[#111111] text-[#FFFFFF]">
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* Col 7: OUTPUT (Smart Chip + Edit Popover) */}
                            <td className="px-2.5 py-2 border-r border-white/[0.08] relative">
                              <div className="flex items-center justify-between gap-1.5">
                                {del.output_title || del.output_url ? (
                                  del.output_url ? (
                                    <a
                                      href={del.output_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#161616] border border-white/[0.08] hover:border-white/[0.24] text-[11px] font-medium text-[#FFFFFF] max-w-[155px] transition-colors"
                                    >
                                      {renderOutputIcon(del.output_type)}
                                      <span className="truncate">
                                        {del.output_title || 'Mở liên kết'}
                                      </span>
                                      <ExternalLink
                                        className="w-2.5 h-2.5 text-[#888888] shrink-0"
                                        strokeWidth={1.5}
                                      />
                                    </a>
                                  ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#161616] border border-white/[0.08] text-[11px] font-medium text-[#FFFFFF] max-w-[155px]">
                                      {renderOutputIcon(del.output_type)}
                                      <span className="truncate">{del.output_title}</span>
                                    </span>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openOutputEditor(del)}
                                    className="text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer"
                                  >
                                    + Gắn output
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    outputPopoverId === del.id
                                      ? setOutputPopoverId(null)
                                      : openOutputEditor(del)
                                  }
                                  title="Chỉnh sửa tệp Output"
                                  className="p-1 text-[#888888] hover:text-white rounded cursor-pointer shrink-0"
                                >
                                  <Pencil className="w-3 h-3" strokeWidth={1.5} />
                                </button>
                              </div>

                              {outputPopoverId === del.id && (
                                <form
                                  onSubmit={(e) => saveOutputEditor(e, del)}
                                  className="absolute right-2 top-full mt-1 z-30 w-64 bg-[#111111] border border-white/[0.18] rounded-md p-3 space-y-2"
                                >
                                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.06em] text-[#888888]">
                                    <span>Đính kèm Output</span>
                                    <button
                                      type="button"
                                      onClick={() => setOutputPopoverId(null)}
                                      className="text-[#888888] hover:text-white cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    </button>
                                  </div>
                                  <input
                                    type="text"
                                    value={outputTitleDraft}
                                    onChange={(e) => setOutputTitleDraft(e.target.value)}
                                    placeholder="Tên hiển thị (VD: KPI Sheet v2)"
                                    className="w-full px-2 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded"
                                  />
                                  <input
                                    type="url"
                                    value={outputUrlDraft}
                                    onChange={(e) => setOutputUrlDraft(e.target.value)}
                                    placeholder="https://docs.google.com/..."
                                    className="w-full px-2 py-1.5 text-xs font-mono bg-[#161616] border border-white/[0.08] rounded"
                                  />
                                  <select
                                    value={outputTypeDraft}
                                    onChange={(e) =>
                                      setOutputTypeDraft(e.target.value as DeliverableOutputType)
                                    }
                                    className="w-full px-2 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded"
                                  >
                                    {OUTPUT_TYPE_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                  <div className="flex items-center justify-between gap-2 pt-1">
                                    {onOpenAuditor && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOutputPopoverId(null);
                                          onOpenAuditor(del.id);
                                        }}
                                        className="text-[11px] text-[#888888] hover:text-white underline cursor-pointer"
                                      >
                                        AI Audit
                                      </button>
                                    )}
                                    <button
                                      type="submit"
                                      className="ml-auto px-3 py-1 text-xs font-medium bg-[#0099FF] text-white rounded cursor-pointer"
                                    >
                                      Lưu
                                    </button>
                                  </div>
                                </form>
                              )}
                            </td>

                            {/* Col 8: NOTE (inline editable multi-line, auto-save onBlur) */}
                            <td className="px-3 py-2 align-top">
                              {editingNoteId === del.id ? (
                                <textarea
                                  rows={2}
                                  autoFocus
                                  value={editingNoteVal}
                                  onChange={(e) => setEditingNoteVal(e.target.value)}
                                  onBlur={() => commitNoteEdit(del)}
                                  className="w-full px-2 py-1 text-xs bg-[#111111] border border-white/[0.18] rounded text-[#FFFFFF] leading-relaxed focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingNoteId(del.id);
                                    setEditingNoteVal(del.note || '');
                                  }}
                                  className="w-full text-left text-[11px] leading-relaxed whitespace-pre-wrap cursor-text min-h-[24px]"
                                >
                                  {del.note ? (
                                    <span className="text-[#A1A1AA]">{del.note}</span>
                                  ) : (
                                    <span className="text-[#A1A1AA] hover:text-white">
                                      Thêm ghi chú...
                                    </span>
                                  )}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}

                      {/* Inline Quick-Add Row at bottom of each task_group */}
                      <tr
                        key={`add-${grp.groupKey}`}
                        className="border-b border-white/[0.08] bg-[#161616]"
                      >
                        <td colSpan={6} className="px-3 py-1.5">
                          {quickAddGroupKey === grp.groupKey ? (
                            <form
                              onSubmit={(e) =>
                                handleGroupQuickAdd(e, phaseBlock.phase, grp.taskGroup)
                              }
                              className="flex flex-wrap items-center gap-2"
                            >
                              <input
                                type="text"
                                autoFocus
                                required
                                value={quickAddTitle}
                                onChange={(e) => setQuickAddTitle(e.target.value)}
                                placeholder={`Tên đầu việc mới trong ${grp.taskGroup}...`}
                                className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.18] rounded text-[#FFFFFF]"
                              />
                              <input
                                type="date"
                                value={quickAddDue}
                                onChange={(e) => setQuickAddDue(e.target.value)}
                                className="px-2 py-1 text-[11px] font-mono bg-[#111111] border border-white/[0.08] rounded"
                              />
                              <button
                                type="submit"
                                className="px-3 py-1 text-xs font-medium bg-[#0099FF] text-white rounded cursor-pointer"
                              >
                                Thêm
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickAddGroupKey(null);
                                  setQuickAddTitle('');
                                }}
                                className="px-2 py-1 text-xs text-[#888888] hover:text-white cursor-pointer"
                              >
                                Hủy
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setQuickAddGroupKey(grp.groupKey);
                                setQuickAddTitle('');
                              }}
                              className="inline-flex items-center gap-1.5 text-[11px] text-[#888888] hover:text-white cursor-pointer py-0.5"
                            >
                              <Plus className="w-3 h-3" strokeWidth={1.5} />
                              Thêm đầu việc vào nhóm này
                            </button>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  ))
                )
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Task to Masterplan Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/75 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowAddModal(false);
          }}
        >
          <form
            onSubmit={handleAddModalSubmit}
            className="w-full max-w-lg bg-[#111111] border border-white/[0.18] rounded-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#FFFFFF]">
                  Thêm công việc vào Masterplan
                </h3>
                <p className="text-[11px] text-[#888888] mt-0.5">
                  Tự động đồng bộ sang Lịch 2 tuần và Ma trận Eisenhower.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-[#888888] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Phase *
                </label>
                <input
                  type="text"
                  required
                  value={newPhase}
                  onChange={(e) => setNewPhase(e.target.value)}
                  list="masterplan-phase-presets"
                  placeholder="PRE-EVENT, IN-EVENT..."
                  className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-[#161616] border border-white/[0.08] rounded"
                />
                <datalist id="masterplan-phase-presets">
                  {Array.from(new Set([...phasePresets, ...allPhases])).map((ph) => (
                    <option key={ph} value={ph} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Nhóm nội dung *
                </label>
                <input
                  type="text"
                  required
                  value={newGroup}
                  onChange={(e) => setNewGroup(e.target.value)}
                  placeholder="KICK-OFF, BRAINSTORM..."
                  className="w-full px-3 py-1.5 text-xs uppercase bg-[#161616] border border-white/[0.08] rounded"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                Tên công việc *
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="VD: Chốt kịch bản MC & Run-of-Show sự kiện"
                className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  Deadline *
                </label>
                <input
                  type="date"
                  required
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-[#161616] border border-white/[0.08] rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                  PIC (cách nhau bằng dấu phẩy)
                </label>
                <input
                  type="text"
                  value={newPicsText}
                  onChange={(e) => setNewPicsText(e.target.value)}
                  placeholder="Minh Gia, Khánh Linh hoặc cả team"
                  className="w-full px-3 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={newOutputTitle}
                onChange={(e) => setNewOutputTitle(e.target.value)}
                placeholder="Tên Output (VD: Brief v1)"
                className="px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded"
              />
              <input
                type="url"
                value={newOutputUrl}
                onChange={(e) => setNewOutputUrl(e.target.value)}
                placeholder="https://..."
                className="px-2.5 py-1.5 text-xs font-mono bg-[#161616] border border-white/[0.08] rounded"
              />
              <select
                value={newOutputType}
                onChange={(e) => setNewOutputType(e.target.value as DeliverableOutputType)}
                className="px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded"
              >
                {OUTPUT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#888888] mb-1">
                Ghi chú (Note)
              </label>
              <textarea
                rows={2}
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Lưu ý brief, quy cách xuất file hoặc phụ thuộc..."
                className="w-full px-3 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-3.5 py-1.5 text-xs text-[#888888] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded cursor-pointer"
              >
                Lưu công việc
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
