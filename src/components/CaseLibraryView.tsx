import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  Edit3,
  Plus,
  Search,
  ShieldPlus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CaseLibraryCategory,
  CaseLibraryEntry,
  CaseLibrarySeverity,
  RuleSeverity,
  Space,
} from '../types/schema';
import { generateUuid } from '../services/caseLibraryStorage';

interface CaseLibraryViewProps {
  workspaceId: string;
  spaces: Space[];
  cases: CaseLibraryEntry[];
  highlightedCaseId?: string | null;
  onSaveCase: (entry: CaseLibraryEntry) => void;
  onDeleteCase: (caseId: string) => void;
  onConvertToRule: (payload: {
    space_id: string;
    content: string;
    severity: RuleSeverity;
  }) => void;
}

const CATEGORY_LABELS: Record<CaseLibraryCategory, string> = {
  academic: 'Học tập & NCKH',
  client_project: 'Dự án khách hàng',
  team_ops: 'Vận hành nhóm',
  technical: 'Kỹ thuật & Công cụ',
  event_org: 'Tổ chức sự kiện',
};

const SEVERITY_META: Record<
  CaseLibrarySeverity,
  { label: string; badgeClass: string }
> = {
  critical: {
    label: 'Sự cố nghiêm trọng',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/35',
  },
  warning: {
    label: 'Bài học cảnh báo',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  insight: {
    label: 'Kinh nghiệm tối ưu',
    badgeClass: 'bg-[#0099FF]/15 text-[#38BDF8] border-[#0099FF]/35',
  },
};

export const CaseLibraryView: React.FC<CaseLibraryViewProps> = ({
  workspaceId,
  spaces,
  cases,
  highlightedCaseId,
  onSaveCase,
  onDeleteCase,
  onConvertToRule,
}) => {
  // 100% Hooks unconditionally at top
  const [search, setSearch] = useState('');
  const [filterSpaceId, setFilterSpaceId] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterSeverity, setFilterSeverity] = useState<string>('all');

  const [editingEntry, setEditingEntry] = useState<CaseLibraryEntry | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [spaceId, setSpaceId] = useState<string>(spaces[0]?.id || '');
  const [category, setCategory] = useState<CaseLibraryCategory>('academic');
  const [severity, setSeverity] = useState<CaseLibrarySeverity>('warning');
  const [situation, setSituation] = useState('');
  const [rootCause, setRootCause] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [lessonLearned, setLessonLearned] = useState('');
  const [preventionRule, setPreventionRule] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [sourceRef, setSourceRef] = useState('');

  const [convertedIds, setConvertedIds] = useState<Record<string, boolean>>({});

  const spaceMap = useMemo(() => {
    const m = new Map<string, Space>();
    spaces.forEach((s) => m.set(s.id, s));
    return m;
  }, [spaces]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases
      .filter((c) => {
        if (filterSpaceId !== 'all' && (c.space_id || '') !== filterSpaceId) return false;
        if (filterCategory !== 'all' && c.category !== filterCategory) return false;
        if (filterSeverity !== 'all' && c.severity !== filterSeverity) return false;
        if (!q) return true;
        const blob = `${c.title} ${c.situation} ${c.root_cause} ${c.lesson_learned} ${c.prevention_rule} ${c.tags.join(' ')}`.toLowerCase();
        return blob.includes(q);
      })
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [cases, search, filterSpaceId, filterCategory, filterSeverity]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setTitle('');
    setSpaceId(spaces[0]?.id || '');
    setCategory('academic');
    setSeverity('warning');
    setSituation('');
    setRootCause('');
    setActionTaken('');
    setLessonLearned('');
    setPreventionRule('');
    setTagsText('');
    setSourceRef('');
    setIsModalOpen(true);
  };

  const openEditModal = (entry: CaseLibraryEntry) => {
    setEditingEntry(entry);
    setTitle(entry.title);
    setSpaceId(entry.space_id || '');
    setCategory(entry.category);
    setSeverity(entry.severity);
    setSituation(entry.situation);
    setRootCause(entry.root_cause);
    setActionTaken(entry.action_taken);
    setLessonLearned(entry.lesson_learned);
    setPreventionRule(entry.prevention_rule);
    setTagsText(entry.tags.join(', '));
    setSourceRef(entry.source_ref);
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const nowIso = new Date().toISOString();
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const entry: CaseLibraryEntry = {
      id: editingEntry?.id || generateUuid(),
      owner_id: editingEntry?.owner_id || '',
      workspace_id: editingEntry?.workspace_id || workspaceId,
      space_id: spaceId || null,
      title: title.trim(),
      category,
      severity,
      situation: situation.trim(),
      root_cause: rootCause.trim(),
      action_taken: actionTaken.trim(),
      lesson_learned: lessonLearned.trim(),
      prevention_rule: preventionRule.trim(),
      tags,
      source_ref: sourceRef.trim(),
      created_at: editingEntry?.created_at || nowIso,
      updated_at: nowIso,
    };

    onSaveCase(entry);
    setIsModalOpen(false);
  };

  const handlePromoteToRule = (entry: CaseLibraryEntry) => {
    const targetSpaceId = entry.space_id || spaces[0]?.id;
    if (!targetSpaceId) return;
    const ruleText =
      entry.prevention_rule.trim() ||
      entry.lesson_learned.trim() ||
      `Phòng ngừa: ${entry.title}`;
    const mappedSeverity: RuleSeverity =
      entry.severity === 'critical'
        ? 'forbidden'
        : entry.severity === 'warning'
          ? 'warning'
          : 'tip';
    onConvertToRule({
      space_id: targetSpaceId,
      content: ruleText,
      severity: mappedSeverity,
    });
    setConvertedIds((prev) => ({ ...prev, [entry.id]: true }));
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#0099FF]">
            Case Library · Kho tình huống &amp; bài học
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-white">
            Thư viện Tình huống &amp; Kinh nghiệm
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#888888]">
            Ghi lại sự cố, nguyên nhân gốc rễ và quy tắc phòng ngừa — liên thông trực tiếp với Trang chủ Omni-Command.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-full bg-white text-black font-medium px-4 py-2 text-xs hover:bg-neutral-200 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          Ghi nhận tình huống
        </button>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tình huống, bài học, quy tắc phòng ngừa, tag..."
            className="w-full rounded-xl bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 pl-9 pr-3 py-2 text-xs text-white placeholder-[#666666] focus:outline-none"
          />
        </div>

        <select
          value={filterSpaceId}
          onChange={(e) => setFilterSpaceId(e.target.value)}
          className="lg:col-span-3 rounded-xl bg-[#161616] border border-white/[0.08] px-3 py-2 text-xs text-[#D4D4D8] focus:outline-none"
        >
          <option value="all">Tất cả Môn học / Dự án</option>
          {spaces.map((sp) => (
            <option key={sp.id} value={sp.id}>
              [{sp.code}] {sp.name}
            </option>
          ))}
        </select>

        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="lg:col-span-2 rounded-xl bg-[#161616] border border-white/[0.08] px-3 py-2 text-xs text-[#D4D4D8] focus:outline-none"
        >
          <option value="all">Mọi phân loại</option>
          {(Object.keys(CATEGORY_LABELS) as CaseLibraryCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>

        <select
          value={filterSeverity}
          onChange={(e) => setFilterSeverity(e.target.value)}
          className="lg:col-span-2 rounded-xl bg-[#161616] border border-white/[0.08] px-3 py-2 text-xs text-[#D4D4D8] focus:outline-none"
        >
          <option value="all">Mọi mức độ</option>
          <option value="critical">Sự cố nghiêm trọng</option>
          <option value="warning">Bài học cảnh báo</option>
          <option value="insight">Kinh nghiệm tối ưu</option>
        </select>
      </div>

      {/* Case List */}
      {filteredCases.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0E0E0E] px-6 py-14 text-center space-y-3">
          <BookMarked className="w-8 h-8 text-[#555555] mx-auto" />
          <p className="text-sm font-medium text-white">Chưa có tình huống nào khớp bộ lọc</p>
          <p className="text-xs text-[#888888] max-w-md mx-auto">
            Bạn có thể ghi nhận thủ công tại đây hoặc mô tả trực tiếp một sự cố / kinh nghiệm trên
            Trang chủ Omni-Command để AI tự bóc tách vào Thư viện Tình huống.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0099FF] hover:bg-[#0088EE] px-4 py-2 text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Tạo tình huống đầu tiên
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredCases.map((entry) => {
            const sp = entry.space_id ? spaceMap.get(entry.space_id) : null;
            const sevMeta = SEVERITY_META[entry.severity];
            const isHighlighted = highlightedCaseId === entry.id;
            const isConverted = Boolean(convertedIds[entry.id]);

            return (
              <article
                key={entry.id}
                className={`rounded-2xl bg-[#121212] border p-5 space-y-4 transition-colors ${
                  isHighlighted
                    ? 'border-[#0099FF] shadow-[0_0_32px_rgba(0,153,255,0.18)]'
                    : 'border-white/[0.08] hover:border-white/[0.15]'
                }`}
              >
                {/* Top Meta & Actions */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className={`px-2 py-0.5 rounded border font-medium ${sevMeta.badgeClass}`}>
                        {sevMeta.label}
                      </span>
                      <span className="text-[#888888]">{CATEGORY_LABELS[entry.category]}</span>
                      {sp && (
                        <>
                          <span className="text-[#444444]">·</span>
                          <span className="font-mono text-[#A1A1AA]">
                            [{sp.code}] {sp.name}
                          </span>
                        </>
                      )}
                      <span className="text-[#444444]">·</span>
                      <span className="font-mono text-[#666666] tabular-nums">
                        {entry.updated_at.slice(0, 10)}
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-white">{entry.title}</h2>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {spaces.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePromoteToRule(entry)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer ${
                          isConverted
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            : 'bg-white/[0.06] hover:bg-[#0099FF]/20 border-white/[0.1] hover:border-[#0099FF]/50 text-[#E4E4E7] hover:text-white'
                        }`}
                      >
                        {isConverted ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Đã chuyển thành Quy tắc
                          </>
                        ) : (
                          <>
                            <ShieldPlus className="w-3.5 h-3.5 text-[#0099FF]" />
                            Chuyển thành Quy tắc
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(entry)}
                      title="Chỉnh sửa"
                      className="p-1.5 rounded-lg text-[#888888] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCase(entry.id)}
                      title="Xóa tình huống"
                      className="p-1.5 rounded-lg text-[#888888] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 3-Part Editorial Case Breakdown */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#161616] border border-white/[0.06] p-3.5 space-y-2">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#777777]">
                      1. Tình huống &amp; Nguyên nhân
                    </p>
                    <p className="text-xs text-[#E4E4E7] leading-relaxed">
                      {entry.situation || 'Chưa ghi nhận bối cảnh.'}
                    </p>
                    {entry.root_cause && (
                      <p className="text-xs text-[#A1A1AA] pt-2 border-t border-white/[0.06]">
                        <span className="text-[#888888] font-medium">Gốc rễ: </span>
                        {entry.root_cause}
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl bg-[#161616] border border-white/[0.06] p-3.5 space-y-2">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#777777]">
                      2. Cách đã xử lý
                    </p>
                    <p className="text-xs text-[#E4E4E7] leading-relaxed">
                      {entry.action_taken || 'Chưa ghi nhận hành động xử lý.'}
                    </p>
                    {entry.source_ref && (
                      <p className="font-mono text-[11px] text-[#777777] pt-2 border-t border-white/[0.06] truncate">
                        Tham chiếu: {entry.source_ref}
                      </p>
                    )}
                  </div>

                  {/* Highlighted Lesson & Prevention Panel (Framer Electric Blue tint) */}
                  <div className="rounded-xl bg-[#0099FF]/[0.08] border border-[#0099FF]/30 p-3.5 space-y-2">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#38BDF8]">
                      3. Bài học &amp; Phòng ngừa
                    </p>
                    <p className="text-xs text-white leading-relaxed font-medium">
                      {entry.lesson_learned || 'Chưa đúc kết bài học.'}
                    </p>
                    {entry.prevention_rule && (
                      <p className="text-xs text-sky-200 pt-2 border-t border-[#0099FF]/20">
                        <span className="text-[#38BDF8] font-medium">Quy tắc: </span>
                        {entry.prevention_rule}
                      </p>
                    )}
                  </div>
                </div>

                {entry.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#777777]">
                    {entry.tags.map((tag, i) => (
                      <span key={i}>#{tag}</span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#111111] border border-white/[0.12] overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {editingEntry ? 'Chỉnh sửa Tình huống & Bài học' : 'Ghi nhận Tình huống mới'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-[#888888] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] text-[#888888] mb-1">Tiêu đề tình huống *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Lệch định dạng trích dẫn APA khi xuất PDF bài nhóm"
                  className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Môn học / Dự án</label>
                  <select
                    value={spaceId}
                    onChange={(e) => setSpaceId(e.target.value)}
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-2 text-white focus:outline-none"
                  >
                    <option value="">Chung (không gắn space)</option>
                    {spaces.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        [{sp.code}] {sp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Phân loại</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CaseLibraryCategory)}
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-2 text-white focus:outline-none"
                  >
                    {(Object.keys(CATEGORY_LABELS) as CaseLibraryCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Mức độ</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as CaseLibrarySeverity)}
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-2 text-white focus:outline-none"
                  >
                    <option value="critical">Sự cố nghiêm trọng</option>
                    <option value="warning">Bài học cảnh báo</option>
                    <option value="insight">Kinh nghiệm tối ưu</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Bối cảnh / Tình huống</label>
                  <textarea
                    rows={3}
                    value={situation}
                    onChange={(e) => setSituation(e.target.value)}
                    placeholder="Chuyện gì đã xảy ra?"
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Nguyên nhân gốc rễ</label>
                  <textarea
                    rows={3}
                    value={rootCause}
                    onChange={(e) => setRootCause(e.target.value)}
                    placeholder="Vì sao phát sinh vấn đề này?"
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[#888888] mb-1">Hành động đã xử lý</label>
                <textarea
                  rows={2}
                  value={actionTaken}
                  onChange={(e) => setActionTaken(e.target.value)}
                  placeholder="Đã khắc phục bằng cách nào?"
                  className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#38BDF8] mb-1">Bài học rút ra</label>
                  <textarea
                    rows={3}
                    value={lessonLearned}
                    onChange={(e) => setLessonLearned(e.target.value)}
                    placeholder="Điều quan trọng nhất cần nhớ cho lần sau..."
                    className="w-full rounded-lg bg-[#1C1C1C] border border-[#0099FF]/35 focus:border-[#0099FF] px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#38BDF8] mb-1">Quy tắc phòng ngừa</label>
                  <textarea
                    rows={3}
                    value={preventionRule}
                    onChange={(e) => setPreventionRule(e.target.value)}
                    placeholder="Quy tắc cụ thể có thể chuyển thành Atomic Rule..."
                    className="w-full rounded-lg bg-[#1C1C1C] border border-[#0099FF]/35 focus:border-[#0099FF] px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Thẻ tag (cách nhau dấu phẩy)</label>
                  <input
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="apa, pdf, deadline, client"
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] px-3 py-2 font-mono text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#888888] mb-1">Nguồn / Đường dẫn tham chiếu</label>
                  <input
                    type="text"
                    value={sourceRef}
                    onChange={(e) => setSourceRef(e.target.value)}
                    placeholder="Tên tài liệu, link hoặc biên bản..."
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] px-3 py-2 text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0D0D0D] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-4 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#0099FF] hover:bg-[#0088EE] px-5 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                {editingEntry ? 'Lưu thay đổi' : 'Lưu vào Case Library'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
