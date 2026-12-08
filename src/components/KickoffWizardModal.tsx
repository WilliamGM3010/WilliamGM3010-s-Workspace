import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  FileText,
  Layers,
  Loader2,
  Lock,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  DocumentItem,
  KickoffPlaybook,
  NoteItem,
  PlaybookType,
  Space,
  WorkspaceType,
} from '../types/schema';
import {
  generateKickoffPlaybook,
  PLAYBOOK_TYPE_CATALOG,
} from '../services/playbookGenerator';
import { addDaysToDateKey, toVnDateKey } from '../utils/format';

interface KickoffWizardModalProps {
  isOpen: boolean;
  ownerId: string;
  space: Space;
  workspaceType: WorkspaceType;
  allSpaces: Space[];
  spaceDocuments: DocumentItem[];
  allDocuments: DocumentItem[];
  spaceNotes: NoteItem[];
  allNotes: NoteItem[];
  spaceRules: AtomicRule[];
  allRules: AtomicRule[];
  applyPiiMasking: boolean;
  editingPlaybook?: KickoffPlaybook | null;
  onClose: () => void;
  onGenerated: (playbook: KickoffPlaybook) => void;
}

export function KickoffWizardModal({
  isOpen,
  ownerId,
  space,
  workspaceType,
  allSpaces,
  spaceDocuments,
  allDocuments,
  spaceNotes,
  allNotes,
  spaceRules,
  allRules,
  applyPiiMasking,
  editingPlaybook,
  onClose,
  onGenerated,
}: KickoffWizardModalProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const defaultType: PlaybookType =
    workspaceType === 'work' ? 'event_activity' : 'study_mastery';
  const defaultDeadline = useMemo(
    () => addDaysToDateKey(toVnDateKey(new Date().toISOString()), 14),
    []
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [playbookType, setPlaybookType] = useState<PlaybookType>(defaultType);
  const [customTypeLabel, setCustomTypeLabel] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [selectedRuleIds, setSelectedRuleIds] = useState<string[]>([]);
  const [showOtherSpaces, setShowOtherSpaces] = useState(false);
  const [goal, setGoal] = useState('');
  const [targetDeadline, setTargetDeadline] = useState(defaultDeadline);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const allSpacesMap = useMemo(
    () => new Map(allSpaces.map((s) => [s.id, s])),
    [allSpaces]
  );

  const otherSpaceDocs = useMemo(
    () => allDocuments.filter((d) => d.space_id !== space.id).slice(0, 12),
    [allDocuments, space.id]
  );

  const otherSpaceNotes = useMemo(
    () => allNotes.filter((n) => n.space_id !== space.id).slice(0, 10),
    [allNotes, space.id]
  );

  const otherSpaceRules = useMemo(
    () => allRules.filter((r) => r.space_id !== space.id).slice(0, 12),
    [allRules, space.id]
  );

  // Sync wizard defaults when opened
  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrorMsg(null);
    setShowOtherSpaces(false);
    if (editingPlaybook) {
      setPlaybookType(editingPlaybook.playbook_type);
      setGoal(editingPlaybook.goal);
      setTargetDeadline(editingPlaybook.target_deadline || defaultDeadline);
      setSelectedDocIds(
        editingPlaybook.source_document_ids.length > 0
          ? editingPlaybook.source_document_ids
          : spaceDocuments.slice(0, 5).map((d) => d.id)
      );
      setSelectedNoteIds(
        editingPlaybook.source_note_ids.length > 0
          ? editingPlaybook.source_note_ids
          : spaceNotes.slice(0, 4).map((n) => n.id)
      );
      setSelectedRuleIds(
        editingPlaybook.source_rule_ids.length > 0
          ? editingPlaybook.source_rule_ids
          : spaceRules.slice(0, 5).map((r) => r.id)
      );
    } else {
      setPlaybookType(workspaceType === 'work' ? 'event_activity' : 'study_mastery');
      setCustomTypeLabel('');
      setGoal('');
      setTargetDeadline(defaultDeadline);
      setSelectedDocIds(spaceDocuments.slice(0, 5).map((d) => d.id));
      setSelectedNoteIds(spaceNotes.slice(0, 4).map((n) => n.id));
      setSelectedRuleIds(spaceRules.slice(0, 5).map((r) => r.id));
    }
  }, [
    isOpen,
    editingPlaybook,
    workspaceType,
    defaultDeadline,
    spaceDocuments,
    spaceNotes,
    spaceRules,
  ]);

  const selectedOption = useMemo(
    () => PLAYBOOK_TYPE_CATALOG.find((c) => c.type === playbookType) || PLAYBOOK_TYPE_CATALOG[0],
    [playbookType]
  );

  const totalSelectedContext =
    selectedDocIds.length + selectedNoteIds.length + selectedRuleIds.length;

  if (!isOpen) return null;

  const toggleId = (id: string, list: string[], setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!targetDeadline) {
      setErrorMsg('Vui lòng chọn ngày đích (Target Deadline).');
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    try {
      const docMap = new Map(allDocuments.map((d) => [d.id, d]));
      const noteMap = new Map(allNotes.map((n) => [n.id, n]));
      const ruleMap = new Map(allRules.map((r) => [r.id, r]));

      const selectedDocuments = selectedDocIds
        .map((id) => docMap.get(id))
        .filter((d): d is DocumentItem => Boolean(d));
      const selectedNotes = selectedNoteIds
        .map((id) => noteMap.get(id))
        .filter((n): n is NoteItem => Boolean(n));
      const selectedRules = selectedRuleIds
        .map((id) => ruleMap.get(id))
        .filter((r): r is AtomicRule => Boolean(r));

      const playbook = await generateKickoffPlaybook({
        existingPlaybookId: editingPlaybook?.id,
        ownerId,
        space,
        workspaceType,
        playbookType,
        customTypeLabel,
        goal: goal.trim(),
        targetDeadline,
        selectedDocuments,
        selectedNotes,
        selectedRules,
        allSpacesMap,
        applyPiiMasking,
      });

      onGenerated(playbook);
      onClose();
    } catch {
      setErrorMsg('Không thể khởi tạo lộ trình lúc này. Vui lòng thử lại.');
    } finally {
      setGenerating(false);
    }
  };

  const stepLabels: Array<{ num: 1 | 2 | 3; label: string }> = [
    { num: 1, label: '01 · Loại hình' },
    { num: 2, label: '02 · Ngữ cảnh dữ liệu' },
    { num: 3, label: '03 · Mục tiêu & Hạn đích' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !generating) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-[#111111] border-[1.5px] border-white/[0.18] rounded-xl flex flex-col overflow-hidden text-[#FFFFFF]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-widest text-[#888888]">
              SMART KICKOFF PLAYBOOK · {space.code}
            </div>
            <h2 className="text-base font-bold tracking-tight text-[#FFFFFF] truncate mt-0.5">
              {editingPlaybook
                ? 'Tái tạo & Điều chỉnh Lộ trình (AI)'
                : 'Khởi tạo Lộ trình Triển khai (AI)'}
            </h2>
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            aria-label="Đóng trình khởi tạo lộ trình"
            className="p-1.5 rounded-md text-[#888888] hover:text-white hover:bg-white/[0.06] cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* 3-Step Indicator Bar */}
        <div className="px-6 py-2.5 bg-[#161616] border-b border-white/[0.08] flex items-center gap-2 overflow-x-auto shrink-0">
          {stepLabels.map((item) => {
            const active = step === item.num;
            const passed = step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                disabled={generating}
                onClick={() => setStep(item.num)}
                className={`px-3 py-1 rounded-md font-mono text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0099FF] text-white font-medium'
                    : passed
                      ? 'bg-[#111111] border border-white/[0.18] text-[#FFFFFF]'
                      : 'text-[#888888] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <form onSubmit={handleGenerate} className="flex-1 overflow-y-auto flex flex-col">
          <div className="p-6 space-y-5 flex-1">
            {/* STEP 1: PLAYBOOK TYPE */}
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-[#FFFFFF]">
                    Bước 1: Chọn Loại hình triển khai
                  </h3>
                  <p className="text-xs text-[#888888] mt-0.5">
                    Chọn khung quy trình chuẩn — AI sẽ bám đúng thứ tự chặng và cá nhân hóa chi tiết theo tài liệu của bạn.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PLAYBOOK_TYPE_CATALOG.map((opt) => {
                    const isSelected = playbookType === opt.type;
                    const isRecommended =
                      (workspaceType === 'work' && opt.type === 'event_activity') ||
                      (workspaceType === 'study' && opt.type === 'study_mastery');
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        onClick={() => setPlaybookType(opt.type)}
                        className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                          isSelected
                            ? 'bg-[#161616] border-[1.5px] border-white/[0.18]'
                            : 'bg-[#111111] border-white/[0.08] hover:border-white/[0.24]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold text-[#FFFFFF] leading-snug">
                            {opt.label}
                          </div>
                          <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-white/[0.08] bg-[#111111] text-[#888888] shrink-0">
                            {opt.stageCountLabel}
                          </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-[#888888]">
                          {opt.description}
                        </p>
                        {isRecommended && (
                          <div className="font-mono text-[10px] uppercase tracking-wider text-[#FFFFFF]">
                            Mặc định cho {workspaceType === 'work' ? 'Work Mode' : 'Study Mode'}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {playbookType === 'custom' && (
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-medium text-[#FFFFFF]">
                      Tên loại hình triển khai tùy chỉnh
                    </label>
                    <input
                      type="text"
                      value={customTypeLabel}
                      onChange={(e) => setCustomTypeLabel(e.target.value)}
                      placeholder="VD: Ra mắt chiến dịch truyền thông, Xây dựng sản phẩm MVP..."
                      className="w-full px-3.5 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-lg focus:outline-none"
                    />
                  </div>
                )}

                {selectedOption.stageTitles.length > 0 && (
                  <div className="bg-[#161616] border border-white/[0.08] rounded-xl p-4 space-y-2">
                    <div className="font-mono text-[10px] uppercase tracking-widest text-[#888888]">
                      CẤU TRÚC CHẶNG SẼ ĐƯỢC TẠO ({selectedOption.stageTitles.length} BƯỚC)
                    </div>
                    <ol className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                      {selectedOption.stageTitles.map((st, idx) => (
                        <li key={st} className="flex items-start gap-2 text-[#FFFFFF]">
                          <span className="font-mono text-[11px] tabular-nums text-[#888888] shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="leading-snug">{st}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: REFERENCE CONTEXT FROM EXISTING WEB DATA */}
            {step === 2 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#FFFFFF]">
                      Bước 2: Chọn Ngữ cảnh tham chiếu từ dữ liệu đã có trên web
                    </h3>
                    <p className="text-xs text-[#888888] mt-0.5">
                      AI đọc tài liệu, ghi chú và quy tắc bạn tích chọn để cá nhân hóa từng bước, soạn Agenda hoặc chia Outline &amp; Mini-Quiz.
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums px-2.5 py-1 bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF]">
                    Đã chọn {totalSelectedContext} nguồn
                  </span>
                </div>

                {/* Current Space Documents */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
                    <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Tài liệu trong {space.code} ({spaceDocuments.length})
                  </div>
                  {spaceDocuments.length === 0 ? (
                    <div className="px-3.5 py-2.5 text-xs text-[#888888] bg-[#161616] border border-white/[0.08] rounded-lg">
                      Chưa có tài liệu trong không gian này. Bạn vẫn có thể tạo lộ trình ngay hoặc nạp tài liệu sau rồi tái tạo.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg bg-[#111111] max-h-40 overflow-y-auto">
                      {spaceDocuments.map((doc) => {
                        const checked = selectedDocIds.includes(doc.id);
                        return (
                          <label
                            key={doc.id}
                            className="flex items-start gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.06] cursor-pointer text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleId(doc.id, selectedDocIds, setSelectedDocIds)
                              }
                              className="mt-0.5 accent-[#0099FF]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-[#FFFFFF] truncate">{doc.title}</div>
                              {doc.summary_text && (
                                <div className="text-[11px] text-[#888888] truncate">
                                  {doc.summary_text}
                                </div>
                              )}
                            </div>
                            <span className="font-mono text-[10px] uppercase text-[#888888] shrink-0">
                              {doc.file_type}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Current Space Notes */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
                    <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Ghi chú trong {space.code} ({spaceNotes.length})
                  </div>
                  {spaceNotes.length === 0 ? (
                    <div className="px-3.5 py-2 text-xs text-[#888888] bg-[#161616] border border-white/[0.08] rounded-lg">
                      Chưa có ghi chú trong không gian này.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg bg-[#111111] max-h-36 overflow-y-auto">
                      {spaceNotes.map((note) => {
                        const checked = selectedNoteIds.includes(note.id);
                        return (
                          <label
                            key={note.id}
                            className="flex items-start gap-2.5 px-3.5 py-2 hover:bg-white/[0.06] cursor-pointer text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleId(note.id, selectedNoteIds, setSelectedNoteIds)
                              }
                              className="mt-0.5 accent-[#0099FF]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-[#FFFFFF] truncate">{note.title}</div>
                              <div className="text-[11px] text-[#888888] truncate">
                                {note.content_json.body.slice(0, 120)}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Current Space Rules */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
                    <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Lưu ý &amp; Quy tắc kiểm duyệt trong {space.code} ({spaceRules.length})
                  </div>
                  {spaceRules.length === 0 ? (
                    <div className="px-3.5 py-2 text-xs text-[#888888] bg-[#161616] border border-white/[0.08] rounded-lg">
                      Chưa có quy tắc nào trong không gian này.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg bg-[#111111] max-h-36 overflow-y-auto">
                      {spaceRules.map((rule) => {
                        const checked = selectedRuleIds.includes(rule.id);
                        return (
                          <label
                            key={rule.id}
                            className="flex items-start gap-2.5 px-3.5 py-2 hover:bg-white/[0.06] cursor-pointer text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                toggleId(rule.id, selectedRuleIds, setSelectedRuleIds)
                              }
                              className="mt-0.5 accent-[#0099FF]"
                            />
                            <span className="flex-1 text-[#FFFFFF] leading-snug">{rule.content}</span>
                            <span className="font-mono text-[10px] uppercase text-[#888888] shrink-0">
                              {rule.severity}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Cross-space Historical Reference Selector */}
                {(otherSpaceDocs.length > 0 ||
                  otherSpaceNotes.length > 0 ||
                  otherSpaceRules.length > 0) && (
                  <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowOtherSpaces((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FFFFFF] hover:underline cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                      {showOtherSpaces
                        ? 'Ẩn tài liệu & quy tắc từ các không gian cũ'
                        : '+ Học thêm cấu trúc & tránh lỗi cũ từ các môn học / dự án trước'}
                    </button>

                    {showOtherSpaces && (
                      <div className="space-y-3 bg-[#161616] border border-white/[0.08] rounded-xl p-3.5">
                        {otherSpaceDocs.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-[#888888]">
                              Tài liệu từ không gian khác
                            </div>
                            <div className="space-y-1 max-h-32 overflow-y-auto">
                              {otherSpaceDocs.map((doc) => {
                                const sp = allSpacesMap.get(doc.space_id);
                                return (
                                  <label
                                    key={doc.id}
                                    className="flex items-center gap-2 text-xs px-2 py-1 rounded hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selectedDocIds.includes(doc.id)}
                                      onChange={() =>
                                        toggleId(doc.id, selectedDocIds, setSelectedDocIds)
                                      }
                                      className="accent-[#0099FF]"
                                    />
                                    <span className="font-mono text-[10px] text-[#888888] shrink-0">
                                      {sp?.code || 'KHÁC'}
                                    </span>
                                    <span className="truncate text-[#FFFFFF]">{doc.title}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {otherSpaceRules.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-[#888888]">
                              Quy tắc rút kinh nghiệm từ dự án / môn học trước
                            </div>
                            <div className="space-y-1 max-h-32 overflow-y-auto">
                              {otherSpaceRules.map((rule) => {
                                const sp = allSpacesMap.get(rule.space_id);
                                return (
                                  <label
                                    key={rule.id}
                                    className="flex items-start gap-2 text-xs px-2 py-1 rounded hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selectedRuleIds.includes(rule.id)}
                                      onChange={() =>
                                        toggleId(rule.id, selectedRuleIds, setSelectedRuleIds)
                                      }
                                      className="mt-0.5 accent-[#0099FF]"
                                    />
                                    <span className="font-mono text-[10px] text-[#888888] shrink-0 mt-0.5">
                                      {sp?.code || 'KHÁC'}
                                    </span>
                                    <span className="text-[#FFFFFF] leading-snug">{rule.content}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* STEP 3: GOAL & TARGET DEADLINE */}
            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-[#FFFFFF]">
                    Bước 3: Mục tiêu &amp; Ngày đích (Target Deadline)
                  </h3>
                  <p className="text-xs text-[#888888] mt-0.5">
                    AI sẽ tính ngược mốc ngày gợi ý cho từng bước và tự chuẩn bị sẵn checklist, Agenda họp hoặc bộ Outline &amp; câu hỏi kiểm tra.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#FFFFFF]">
                      Ngày đích hoàn thành (Target Deadline) *
                    </label>
                    <div className="relative">
                      <Calendar
                        className="w-4 h-4 text-[#888888] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        strokeWidth={1.5}
                      />
                      <input
                        type="date"
                        required
                        value={targetDeadline}
                        onChange={(e) => setTargetDeadline(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-lg focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="bg-[#161616] border border-white/[0.08] rounded-lg px-3.5 py-2.5 flex flex-col justify-center">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#888888]">
                      Cấu hình đã chọn
                    </div>
                    <div className="text-xs font-semibold text-[#FFFFFF] mt-0.5">
                      {playbookType === 'custom' && customTypeLabel.trim()
                        ? customTypeLabel.trim()
                        : selectedOption.label}
                    </div>
                    <div className="font-mono text-[11px] text-[#888888] tabular-nums">
                      {totalSelectedContext} nguồn ngữ cảnh tham chiếu
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#FFFFFF]">
                    Mục tiêu / Mô tả ngắn &amp; Yêu cầu đặc biệt
                  </label>
                  <textarea
                    rows={4}
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    placeholder={
                      playbookType === 'study_mastery'
                        ? 'VD: Đạt tối thiểu 8.5 điểm cuối kỳ, tập trung sâu phần phân tích hồi quy và làm chắc các dạng bài tập case study...'
                        : 'VD: Tổ chức thành công workshop quy mô 200 sinh viên, chốt kịch bản & ấn phẩm trước T-3 và không phát sinh lỗi kỹ thuật...'
                    }
                    className="w-full px-3.5 py-2.5 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-lg focus:outline-none leading-relaxed"
                  />
                </div>

                {workspaceType === 'work' && applyPiiMasking && (
                  <div className="flex items-start gap-2 px-3.5 py-2.5 bg-[#161616] border border-white/[0.08] rounded-lg text-xs text-[#FFFFFF]">
                    <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>
                      <strong className="font-semibold">PII Masking đang bật cho Work Mode:</strong>{' '}
                      Email, số điện thoại, số định danh và giá trị tài chính sẽ tự động được che ẩn trước khi gửi sang Gemini AI.
                    </span>
                  </div>
                )}

                {errorMsg && (
                  <div className="px-3.5 py-2.5 text-xs text-red-400 bg-red-500/10 border border-red-500/35 rounded-lg">
                    {errorMsg}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="px-6 py-4 bg-[#161616] border-t border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
            <div>
              {step > 1 ? (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Quay lại
                </button>
              ) : (
                <button
                  type="button"
                  disabled={generating}
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-[#888888] hover:text-white cursor-pointer"
                >
                  Hủy
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer"
                >
                  Tiếp tục
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={generating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                >
                  {generating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                      Đang khởi tạo lộ trình...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                      {editingPlaybook ? 'Cập nhật lộ trình bằng AI' : 'Khởi tạo lộ trình (AI)'}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
