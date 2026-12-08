import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  Eye,
  FilePlus2,
  FileText,
  ListChecks,
  Loader2,
  MessageSquare,
  NotebookPen,
  Sparkles,
  Square,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentFileType,
  DocumentItem,
  NoteItem,
  NotebookChatMessage,
  NotebookCitation,
  NotebookStudioArtifact,
  NotebookStudioToolMode,
  Space,
  WorkspaceType,
} from '../types/schema';
import { generateUuid } from '../services/caseLibraryStorage';
import {
  askNotebookSources,
  formatStudioArtifactAsMarkdown,
  generateNotebookStudioArtifact,
  type NotebookSourceInput,
} from '../services/notebookStudioService';
import {
  extractOmniAttachment,
  mapAttachmentKindToDocFileType,
} from '../services/omniRouterService';

interface SpaceNotebookStudioProps {
  space: Space;
  workspaceType: WorkspaceType;
  privacyPiiMasking: boolean;
  documents: DocumentItem[];
  notes: NoteItem[];
  onQuickAddDocument: (payload: {
    title: string;
    fileType: DocumentFileType;
    contentText: string;
    summaryText: string;
  }) => void;
  onSaveArtifactAsNote: (title: string, markdownBody: string) => void;
}

const STUDIO_TOOLS: Array<{
  mode: NotebookStudioToolMode;
  label: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    mode: 'briefing',
    label: 'Tóm tắt tổng quan',
    desc: 'Luận điểm chính, mốc & kết luận cốt lõi',
    icon: FileText,
  },
  {
    mode: 'study_guide',
    label: 'Dàn ý ôn tập',
    desc: 'Cấu trúc trọng tâm & bẫy hay gặp',
    icon: BookOpen,
  },
  {
    mode: 'faq_quiz',
    label: 'Câu hỏi kiểm tra',
    desc: '6–8 câu hỏi & đáp án bám sát nguồn',
    icon: Sparkles,
  },
  {
    mode: 'concept_matrix',
    label: 'Bảng đối chiếu khái niệm',
    desc: 'So sánh tiêu chí & điểm khác biệt',
    icon: Table2,
  },
  {
    mode: 'action_checklist',
    label: 'Danh sách hành động',
    desc: 'Các bước thực thi & quy tắc bắt buộc',
    icon: ListChecks,
  },
];

export const SpaceNotebookStudio: React.FC<SpaceNotebookStudioProps> = ({
  space,
  workspaceType,
  privacyPiiMasking,
  documents,
  notes,
  onQuickAddDocument,
  onSaveArtifactAsNote,
}) => {
  // 100% React Hooks unconditionally at the top (Anti-React Error #310)
  const [sourceFilter, setSourceFilter] = useState<'all' | 'document' | 'note'>('all');
  const [mobileTab, setMobileTab] = useState<'sources' | 'qa' | 'studio'>('qa');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(() => [
    ...documents.map((d) => `document:${d.id}`),
    ...notes.map((n) => `note:${n.id}`),
  ]);
  const [messages, setMessages] = useState<NotebookChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [activeCitation, setActiveCitation] = useState<NotebookCitation | null>(null);

  const [artifacts, setArtifacts] = useState<NotebookStudioArtifact[]>([]);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [generatingMode, setGeneratingMode] = useState<NotebookStudioToolMode | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);

  const [viewingSource, setViewingSource] = useState<NotebookSourceInput | null>(null);
  const [showAddSourceModal, setShowAddSourceModal] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickText, setQuickText] = useState('');
  const [quickFileType, setQuickFileType] = useState<DocumentFileType>('txt');
  const [isReadingFile, setIsReadingFile] = useState(false);

  const quickFileRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const allSources = useMemo<Array<NotebookSourceInput & { key: string }>>(() => {
    const docSources = documents.map((d) => ({
      key: `document:${d.id}`,
      id: d.id,
      type: 'document' as const,
      title: d.title,
      content: (d.content_text || d.summary_text || '').trim(),
    }));
    const noteSources = notes.map((n) => ({
      key: `note:${n.id}`,
      id: n.id,
      type: 'note' as const,
      title: n.title,
      content: (n.content_json?.body || '').trim(),
    }));
    return [...docSources, ...noteSources];
  }, [documents, notes]);

  // Keep newly added sources automatically enabled when space or source list grows
  useEffect(() => {
    setSelectedSourceIds((prev) => {
      const allKeys = allSources.map((s) => s.key);
      if (prev.length === 0 && allKeys.length > 0) {
        return allKeys;
      }
      const validSet = new Set(allKeys);
      const retained = prev.filter((k) => validSet.has(k));
      return retained;
    });
  }, [allSources]);

  // Reset chat when switching spaces
  useEffect(() => {
    setMessages([]);
    setArtifacts([]);
    setActiveArtifactId(null);
    setActiveCitation(null);
    setSelectedSourceIds(allSources.map((s) => s.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [space.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isAsking]);

  const filteredSources = useMemo(() => {
    if (sourceFilter === 'all') return allSources;
    return allSources.filter((s) => s.type === sourceFilter);
  }, [allSources, sourceFilter]);

  const enabledSources = useMemo(() => {
    const set = new Set(selectedSourceIds);
    return allSources.filter((s) => set.has(s.key));
  }, [allSources, selectedSourceIds]);

  const allSelected =
    allSources.length > 0 && selectedSourceIds.length === allSources.length;

  const activeArtifact = useMemo(
    () => artifacts.find((a) => a.id === activeArtifactId) || artifacts[0] || null,
    [artifacts, activeArtifactId]
  );

  const toggleSource = (key: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedSourceIds([]);
    } else {
      setSelectedSourceIds(allSources.map((s) => s.key));
    }
  };

  const handleAsk = async () => {
    const q = question.trim();
    if (!q || isAsking || enabledSources.length === 0) return;

    const userMsg: NotebookChatMessage = {
      id: generateUuid(),
      role: 'user',
      content: q,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setIsAsking(true);

    try {
      const result = await askNotebookSources({
        question: q,
        spaceName: space.name,
        workspaceType,
        privacyPiiMasking,
        sources: enabledSources.map(({ id, type, title, content }) => ({
          id,
          type,
          title,
          content,
        })),
        history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      });

      const assistantMsg: NotebookChatMessage = {
        id: generateUuid(),
        role: 'assistant',
        content: result.answer_md,
        citations: result.citations,
        engine: result.engine,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } finally {
      setIsAsking(false);
    }
  };

  const handleRunStudioTool = async (mode: NotebookStudioToolMode) => {
    if (enabledSources.length === 0 || generatingMode) return;
    setGeneratingMode(mode);
    setMobileTab('studio');
    try {
      const artifact = await generateNotebookStudioArtifact({
        mode,
        spaceName: space.name,
        workspaceType,
        privacyPiiMasking,
        sources: enabledSources.map(({ id, type, title, content }) => ({
          id,
          type,
          title,
          content,
        })),
      });
      setArtifacts((prev) => [artifact, ...prev]);
      setActiveArtifactId(artifact.id);
    } finally {
      setGeneratingMode(null);
    }
  };

  const handleCopyArtifact = async (artifact: NotebookStudioArtifact) => {
    const md = formatStudioArtifactAsMarkdown(artifact);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedId(artifact.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleSaveToNotes = (artifact: NotebookStudioArtifact) => {
    const md = formatStudioArtifactAsMarkdown(artifact);
    onSaveArtifactAsNote(artifact.title, md);
    setSavedNoteId(artifact.id);
    setTimeout(() => setSavedNoteId(null), 2200);
  };

  const handleQuickFileUpload = async (file: File) => {
    setIsReadingFile(true);
    try {
      const att = await extractOmniAttachment(file);
      setQuickTitle((prev) => prev || file.name.replace(/\.[^.]+$/, ''));
      setQuickText(att.extractedText);
      setQuickFileType(mapAttachmentKindToDocFileType(att.kind));
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleConfirmQuickAdd = () => {
    if (!quickTitle.trim() || !quickText.trim()) return;
    const summary = quickText.replace(/\s+/g, ' ').trim().slice(0, 260);
    onQuickAddDocument({
      title: quickTitle.trim(),
      fileType: quickFileType,
      contentText: quickText.trim(),
      summaryText: summary,
    });
    setQuickTitle('');
    setQuickText('');
    setQuickFileType('txt');
    setShowAddSourceModal(false);
  };

  return (
    <div className="space-y-3">
      {/* Mobile / Tablet 3-Subtab Bar (<1024px) */}
      <div className="flex lg:hidden items-center gap-1 p-1 rounded-xl bg-[#121212] border border-white/[0.08]">
        {[
          { id: 'sources', label: `Nguồn (${enabledSources.length}/${allSources.length})` },
          { id: 'qa', label: 'Hỏi đáp bám nguồn' },
          { id: 'studio', label: 'Studio' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileTab(tab.id as 'sources' | 'qa' | 'studio')}
            className={`flex-1 py-2 text-xs font-medium rounded-lg transition-colors ${
              mobileTab === tab.id
                ? 'bg-[#0099FF] text-white'
                : 'text-[#888888] hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Framer Pro Studio 3-Column Frame */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-white/[0.1] bg-[#090909] overflow-hidden min-h-[640px] lg:h-[calc(100vh-15rem)]">
        {/* ================================================================
            COL 1 (25%): LAYERS / SOURCES PANEL (#0E0E0E)
           ================================================================ */}
        <aside
          className={`${
            mobileTab === 'sources' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-3 flex-col bg-[#0E0E0E] border-b lg:border-b-0 lg:border-r border-white/[0.08] min-h-0`}
        >
          {/* Segmented Filter */}
          <div className="p-3 border-b border-white/[0.07] space-y-2.5">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#161616] border border-white/[0.06]">
              {[
                { id: 'all', label: 'Nguồn' },
                { id: 'document', label: 'Tài liệu' },
                { id: 'note', label: 'Ghi chú' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSourceFilter(t.id as 'all' | 'document' | 'note')}
                  className={`py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                    sourceFilter === t.id
                      ? 'bg-[#262626] text-white'
                      : 'text-[#888888] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                {allSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[#0099FF]" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-[#666666]" />
                )}
                Chọn tất cả
              </button>
              <span className="font-mono text-[11px] text-[#888888] tabular-nums">
                {enabledSources.length}/{allSources.length} nguồn đang bật
              </span>
            </div>
          </div>

          {/* Sources List */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredSources.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#666666]">
                Chưa có nguồn nào trong mục này.
              </div>
            ) : (
              filteredSources.map((src) => {
                const checked = selectedSourceIds.includes(src.key);
                return (
                  <div
                    key={src.key}
                    className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 transition-colors ${
                      checked
                        ? 'bg-[#0099FF] text-white'
                        : 'bg-transparent hover:bg-white/[0.06] text-[#A1A1AA]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSource(src.key)}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                          checked
                            ? 'bg-white/20 border-white/50 text-white'
                            : 'bg-[#1C1C1C] border-white/[0.15] text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                      <span
                        className={`font-mono text-[9px] px-1.5 py-0.5 rounded shrink-0 ${
                          checked
                            ? 'bg-black/25 text-white'
                            : 'bg-white/[0.07] text-[#888888]'
                        }`}
                      >
                        {src.type === 'document' ? 'DOC' : 'NOTE'}
                      </span>
                      <span className="text-xs font-medium truncate">{src.title}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setViewingSource(src)}
                      title="Xem nguyên văn nguồn"
                      className={`p-1 rounded transition-colors shrink-0 cursor-pointer ${
                        checked
                          ? 'text-white/80 hover:text-white hover:bg-black/20'
                          : 'text-[#666666] hover:text-white hover:bg-white/[0.08]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Quick Add Source Button */}
          <div className="p-3 border-t border-white/[0.07]">
            <button
              type="button"
              onClick={() => setShowAddSourceModal(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.1] px-3 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#0099FF]" />
              + Thêm nguồn nhanh
            </button>
          </div>
        </aside>

        {/* ================================================================
            COL 2 (45%): CENTER GROUNDED Q&A CANVAS (#090909)
           ================================================================ */}
        <section
          className={`${
            mobileTab === 'qa' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-5 flex-col bg-[#090909] border-b lg:border-b-0 lg:border-r border-white/[0.08] min-h-0`}
        >
          {/* Canvas Header */}
          <div className="px-4 py-3 border-b border-white/[0.07] bg-[#0C0C0C] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquare className="w-4 h-4 text-[#0099FF] shrink-0" />
              <span className="text-xs font-semibold text-white truncate">
                Hỏi đáp bám nguồn · {space.code}
              </span>
            </div>
            <span className="font-mono text-[11px] text-[#777777] shrink-0">
              Grounded Only
            </span>
          </div>

          {/* Warning if 0 sources */}
          {enabledSources.length === 0 && (
            <div className="m-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Hãy tích chọn ít nhất 1 nguồn ở cột bên trái để bắt đầu hỏi đáp bám nguồn.</span>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10">
                <p className="text-sm font-semibold text-white">
                  Trợ lý chỉ trả lời dựa trên {enabledSources.length} nguồn đang bật
                </p>
                <p className="mt-1.5 text-xs text-[#888888] max-w-sm leading-relaxed">
                  Mọi câu trả lời đều kèm thẻ trích dẫn [1], [2] dẫn thẳng về đoạn nguyên văn trong
                  tài liệu hoặc ghi chú của không gian {space.name}.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {[
                    'Tóm tắt các yêu cầu bắt buộc trong tài liệu đã chọn',
                    'Liệt kê những khái niệm quan trọng nhất cần nhớ',
                    'Có mốc thời gian hoặc lỗi cần tránh nào không?',
                  ].map((sampleQ) => (
                    <button
                      key={sampleQ}
                      type="button"
                      disabled={enabledSources.length === 0}
                      onClick={() => setQuestion(sampleQ)}
                      className="rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] px-3 py-1.5 text-[11px] text-[#A1A1AA] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                    >
                      {sampleQ}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'space-y-2'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[88%] rounded-2xl bg-[#1C1C1C] border border-white/[0.1] px-3.5 py-2.5 text-[13px] text-white">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#111111] border border-white/[0.08] p-4 space-y-3">
                      <div className="text-[13px] leading-relaxed text-[#E4E4E7] whitespace-pre-wrap">
                        {msg.content}
                      </div>

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
                          <div className="flex flex-wrap gap-1.5">
                            {msg.citations.map((cit) => {
                              const isSelected =
                                activeCitation?.source_id === cit.source_id &&
                                activeCitation?.index === cit.index;
                              return (
                                <button
                                  key={`${cit.source_id}-${cit.index}`}
                                  type="button"
                                  onClick={() =>
                                    setActiveCitation(isSelected ? null : cit)
                                  }
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-mono transition-colors cursor-pointer border ${
                                    isSelected
                                      ? 'bg-[#0099FF] text-white border-[#0099FF]'
                                      : 'bg-[#0099FF]/15 text-[#38BDF8] border-[#0099FF]/30 hover:bg-[#0099FF]/25'
                                  }`}
                                >
                                  <span>[{cit.index}]</span>
                                  <span className="font-sans max-w-[140px] truncate">
                                    {cit.source_title}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {activeCitation &&
                            msg.citations.some(
                              (c) =>
                                c.source_id === activeCitation.source_id &&
                                c.index === activeCitation.index
                            ) && (
                              <div className="rounded-xl bg-[#161616] border border-[#0099FF]/35 p-3 text-xs space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-[#38BDF8]">
                                    Trích dẫn [{activeCitation.index}] · {activeCitation.source_title}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const found = allSources.find(
                                        (s) => s.id === activeCitation.source_id
                                      );
                                      if (found) setViewingSource(found);
                                    }}
                                    className="text-[11px] text-white hover:text-[#0099FF] underline cursor-pointer"
                                  >
                                    Mở nguyên văn
                                  </button>
                                </div>
                                <p className="text-[#D4D4D8] italic leading-relaxed">
                                  &ldquo;{activeCitation.quote}&rdquo;
                                </p>
                              </div>
                            )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {isAsking && (
              <div className="rounded-xl bg-[#111111] border border-white/[0.08] px-3.5 py-3 flex items-center gap-2 text-xs text-[#A1A1AA]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0099FF]" />
                Đang đối chiếu {enabledSources.length} nguồn đang bật...
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Q&A Composer */}
          <div className="p-3 border-t border-white/[0.08] bg-[#0C0C0C]">
            <div className="flex items-end gap-2 rounded-xl bg-[#161616] border border-white/[0.1] focus-within:border-[#0099FF]/60 p-2">
              <textarea
                rows={1}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleAsk();
                  }
                }}
                disabled={enabledSources.length === 0 || isAsking}
                placeholder={
                  enabledSources.length === 0
                    ? 'Hãy chọn ít nhất 1 nguồn ở Cột 1...'
                    : 'Đặt câu hỏi bám sát các nguồn đang chọn...'
                }
                className="flex-1 bg-transparent text-xs text-white placeholder-[#666666] focus:outline-none resize-none px-1.5 py-1 max-h-28"
              />
              <button
                type="button"
                onClick={() => void handleAsk()}
                disabled={!question.trim() || enabledSources.length === 0 || isAsking}
                className="w-8 h-8 rounded-full bg-white text-black hover:bg-neutral-200 flex items-center justify-center shrink-0 transition-colors disabled:opacity-35 cursor-pointer"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* ================================================================
            COL 3 (30%): FRAMER INSPECTOR / STUDIO PANEL (#111111)
           ================================================================ */}
        <aside
          className={`${
            mobileTab === 'studio' ? 'flex' : 'hidden lg:flex'
          } lg:col-span-4 flex-col bg-[#111111] min-h-0`}
        >
          <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#777777]">
              Studio Inspector
            </span>
            <span className="font-mono text-[11px] text-[#0099FF]">
              {enabledSources.length} nguồn
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {/* 5 One-Click Synthesis Controls (Framer Property Tiles) */}
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-wider text-[#777777] font-medium px-0.5">
                Tổng hợp 1 chạm
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {STUDIO_TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  const isBusy = generatingMode === tool.mode;
                  return (
                    <button
                      key={tool.mode}
                      type="button"
                      disabled={enabledSources.length === 0 || Boolean(generatingMode)}
                      onClick={() => void handleRunStudioTool(tool.mode)}
                      className="w-full text-left rounded-lg bg-[#1C1C1C] hover:bg-[#242424] border border-white/[0.07] hover:border-[#0099FF]/50 px-3 py-2 flex items-center gap-2.5 transition-colors disabled:opacity-40 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#0099FF] shrink-0" />
                      ) : (
                        <Icon className="w-4 h-4 text-[#0099FF] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">{tool.label}</p>
                        <p className="text-[11px] text-[#888888] truncate">{tool.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Studio Artifact Viewer */}
            {activeArtifact && (
              <div className="pt-3 border-t border-white/[0.08] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] uppercase tracking-wider text-[#777777] font-medium">
                    Sản phẩm vừa tạo
                  </p>
                  {artifacts.length > 1 && (
                    <select
                      value={activeArtifact.id}
                      onChange={(e) => setActiveArtifactId(e.target.value)}
                      className="rounded-md bg-[#1C1C1C] border border-white/[0.1] px-2 py-0.5 text-[11px] text-[#D4D4D8] max-w-[150px]"
                    >
                      {artifacts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="rounded-xl bg-[#161616] border border-white/[0.08] p-3.5 space-y-3">
                  <div>
                    <h4 className="text-xs font-semibold text-white">{activeArtifact.title}</h4>
                    <p className="mt-1 text-xs text-[#A1A1AA] leading-relaxed whitespace-pre-wrap">
                      {activeArtifact.summary_md}
                    </p>
                  </div>

                  {activeArtifact.key_takeaways.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-mono uppercase tracking-wider text-[#777777]">
                        Điểm cốt lõi
                      </p>
                      <ul className="space-y-1 text-xs text-[#E4E4E7]">
                        {activeArtifact.key_takeaways.map((kt, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="mt-1.5 w-1 h-1 rounded-full bg-[#0099FF] shrink-0" />
                            <span>{kt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeArtifact.structured_items.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                      {activeArtifact.structured_items.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg bg-[#111111] border border-white/[0.06] p-2.5 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-white">{item.heading}</span>
                            {item.meta && (
                              <span className="font-mono text-[10px] text-[#0099FF] shrink-0">
                                {item.meta}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#A1A1AA] leading-relaxed">
                            {item.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Save to Notes & Copy Markdown */}
                  <div className="pt-2 border-t border-white/[0.08] flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleSaveToNotes(activeArtifact)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0099FF] hover:bg-[#0088EE] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
                    >
                      <NotebookPen className="w-3.5 h-3.5" />
                      {savedNoteId === activeArtifact.id ? 'Đã lưu Ghi chú' : 'Lưu sang Ghi chú'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyArtifact(activeArtifact)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] px-3 py-1.5 text-xs text-white transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedId === activeArtifact.id ? 'Đã chép' : 'Markdown'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Original Source Text Modal */}
      {viewingSource && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setViewingSource(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-2xl bg-[#111111] border border-white/[0.12] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#0099FF]">
                  {viewingSource.type === 'document' ? 'NGUỒN TÀI LIỆU' : 'NGUỒN GHI CHÚ'}
                </span>
                <h3 className="text-sm font-semibold text-white truncate">{viewingSource.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingSource(null)}
                className="p-1.5 rounded-lg text-[#888888] hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto text-xs text-[#D4D4D8] leading-relaxed whitespace-pre-wrap font-sans">
              {viewingSource.content || 'Nguồn này chưa có nội dung văn bản trích xuất.'}
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Source Modal */}
      {showAddSourceModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowAddSourceModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#111111] border border-white/[0.12] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Thêm nguồn nhanh vào {space.code}</h3>
              <button
                type="button"
                onClick={() => setShowAddSourceModal(false)}
                className="p-1 rounded-lg text-[#888888] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <input
                ref={quickFileRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.pptx,.xlsx,.csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleQuickFileUpload(f);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => quickFileRef.current?.click()}
                className="w-full rounded-xl border border-dashed border-white/[0.18] hover:border-[#0099FF] bg-[#161616] px-4 py-3 text-xs text-[#A1A1AA] hover:text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {isReadingFile ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#0099FF]" />
                    Đang trích xuất văn bản...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 text-[#0099FF]" />
                    Tải tệp (.pdf, .docx, .pptx, .xlsx, .txt, .md) hoặc dán chữ bên dưới
                  </>
                )}
              </button>

              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Tiêu đề nguồn tài liệu..."
                className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-3 py-2 text-xs text-white placeholder-[#666666] focus:outline-none"
              />

              <textarea
                rows={6}
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Dán nội dung tài liệu, đề cương hoặc đoạn trích cần hỏi đáp..."
                className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-3 py-2 text-xs text-[#E4E4E7] placeholder-[#666666] focus:outline-none resize-y"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0D0D0D] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddSourceModal(false)}
                className="rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-4 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!quickTitle.trim() || !quickText.trim()}
                onClick={handleConfirmQuickAdd}
                className="rounded-full bg-[#0099FF] hover:bg-[#0088EE] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-40 cursor-pointer"
              >
                Lưu & Bật nguồn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
