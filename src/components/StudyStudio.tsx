import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Printer,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type {
  AtomicRule,
  DocumentItem,
  FlashcardItem,
  NoteItem,
  Space,
  StudyPack,
} from '../types/schema';
import { runStudyPackGeneration } from '../services/ai';
import { generateId } from '../services/storage';
import { formatVnDateTime } from '../utils/format';

interface StudyStudioProps {
  workspaceId: string;
  space: Space;
  documents: DocumentItem[];
  notes: NoteItem[];
  rules: AtomicRule[];
  studyPacks: StudyPack[];
  onSaveStudyPack: (pack: StudyPack, isNew: boolean) => void;
  onDeleteStudyPack: (packId: string) => void;
}

type StudioSubTab = 'cheat_sheet' | 'flashcards' | 'questions';

export function StudyStudio({
  workspaceId,
  space,
  documents,
  notes,
  rules,
  studyPacks,
  onSaveStudyPack,
  onDeleteStudyPack,
}: StudyStudioProps) {
  // 100% Hooks declared unconditionally at top
  const spacePacks = useMemo(
    () =>
      studyPacks
        .filter((p) => p.space_id === space.id || p.space_id === null)
        .sort(
          (a, b) =>
            new Date(b.updated_at || b.created_at).getTime() -
            new Date(a.updated_at || a.created_at).getTime()
        ),
    [studyPacks, space.id]
  );

  const [selectedPackId, setSelectedPackId] = useState<string>(spacePacks[0]?.id || '__new__');
  const [packTitle, setPackTitle] = useState<string>(
    `Bộ ôn tập cuối kỳ — ${space.code}`
  );
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(() =>
    documents.slice(0, 3).map((d) => d.id)
  );
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>(() =>
    notes.slice(0, 2).map((n) => n.id)
  );
  const [showSources, setShowSources] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<StudioSubTab>('cheat_sheet');

  // Flashcard state
  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);

  // Practice questions state
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [copiedCheatSheet, setCopiedCheatSheet] = useState(false);

  const activePack = useMemo(() => {
    if (selectedPackId === '__new__') return null;
    return spacePacks.find((p) => p.id === selectedPackId) || null;
  }, [spacePacks, selectedPackId]);

  useEffect(() => {
    if (activePack) {
      setPackTitle(activePack.title);
      setSelectedDocIds(activePack.source_document_ids || []);
      setSelectedNoteIds(activePack.source_note_ids || []);
      setCardIndex(0);
      setCardFlipped(false);
    }
  }, [activePack?.id]);

  const cheatSheet = activePack?.cheat_sheet_json || [];
  const flashcards = activePack?.flashcards_json || [];
  const questions = activePack?.practice_questions_json || [];

  const masteryStats = useMemo(() => {
    let mastered = 0;
    let review = 0;
    for (const c of flashcards) {
      if (c.mastery === 'mastered') mastered += 1;
      else if (c.mastery === 'review') review += 1;
    }
    return {
      total: flashcards.length,
      mastered,
      review,
      remaining: Math.max(0, flashcards.length - mastered),
    };
  }, [flashcards]);

  const goToPrevCard = useCallback(() => {
    if (flashcards.length === 0) return;
    setCardFlipped(false);
    setCardIndex((prev) => (prev - 1 + flashcards.length) % flashcards.length);
  }, [flashcards.length]);

  const goToNextCard = useCallback(() => {
    if (flashcards.length === 0) return;
    setCardFlipped(false);
    setCardIndex((prev) => (prev + 1) % flashcards.length);
  }, [flashcards.length]);

  // Keyboard navigation for Flashcards: Space flip, ArrowLeft/ArrowRight navigate
  useEffect(() => {
    if (activeSubTab !== 'flashcards' || flashcards.length === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setCardFlipped((v) => !v);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPrevCard();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToNextCard();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeSubTab, flashcards.length, goToPrevCard, goToNextCard]);

  const toggleDoc = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const toggleNote = (noteId: string) => {
    setSelectedNoteIds((prev) =>
      prev.includes(noteId) ? prev.filter((id) => id !== noteId) : [...prev, noteId]
    );
  };

  const handleGenerateStudyPack = async () => {
    const pickedDocs = documents.filter((d) => selectedDocIds.includes(d.id));
    const pickedNotes = notes.filter((n) => selectedNoteIds.includes(n.id));
    if (pickedDocs.length === 0 && pickedNotes.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 tài liệu hoặc ghi chép để tổng hợp bộ ôn tập.');
      return;
    }

    setGenerating(true);
    setErrorMsg(null);
    setEngineNote(null);

    try {
      const title = packTitle.trim() || `Bộ ôn tập — ${space.code}`;
      const res = await runStudyPackGeneration({
        title,
        spaceName: space.name,
        spaceCode: space.code,
        sourceDocuments: pickedDocs.map((d) => ({
          title: d.title,
          content: d.content_text || d.summary_text || d.title,
        })),
        sourceNotes: pickedNotes.map((n) => ({
          title: n.title,
          content: n.content_json?.body || '',
        })),
        spaceRules: rules.map((r) => ({ content: r.content, severity: r.severity })),
      });

      const now = new Date().toISOString();
      const isNew = !activePack;
      const savedPack: StudyPack = {
        id: activePack ? activePack.id : generateId('pack'),
        workspace_id: workspaceId,
        space_id: space.id,
        title,
        source_document_ids: selectedDocIds,
        source_note_ids: selectedNoteIds,
        cheat_sheet_json: res.cheat_sheet,
        flashcards_json: res.flashcards,
        practice_questions_json: res.practice_questions,
        updated_at: now,
        created_at: activePack ? activePack.created_at : now,
      };

      onSaveStudyPack(savedPack, isNew);
      setSelectedPackId(savedPack.id);
      setEngineNote(res.engine_note);
      setShowSources(false);
      setCardIndex(0);
      setCardFlipped(false);
      setActiveSubTab('cheat_sheet');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi tổng hợp bộ ôn tập.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSetCardMastery = (cardId: string, mastery: FlashcardItem['mastery']) => {
    if (!activePack || !activePack.flashcards_json) return;
    const updatedCards = activePack.flashcards_json.map((c) =>
      c.id === cardId ? { ...c, mastery } : c
    );
    onSaveStudyPack(
      {
        ...activePack,
        flashcards_json: updatedCards,
        updated_at: new Date().toISOString(),
      },
      false
    );
    if (flashcards.length > 1) {
      goToNextCard();
    }
  };

  const handleCopyCheatSheet = async () => {
    if (cheatSheet.length === 0) return;
    const text = [
      `CHEAT SHEET — ${activePack?.title || space.name} (${space.code})`,
      '',
      ...cheatSheet.map((item, idx) =>
        [
          `${idx + 1}. ${item.topic}`,
          `   Trọng tâm / Công thức: ${item.formula_or_definition}`,
          ...item.core_points.map((pt) => `   - ${pt}`),
          `   Lỗi thường gặp: ${item.common_mistake}`,
        ].join('\n')
      ),
    ].join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCheatSheet(true);
      window.setTimeout(() => setCopiedCheatSheet(false), 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const currentCard = flashcards[Math.min(cardIndex, Math.max(0, flashcards.length - 1))] || null;

  return (
    <div className="space-y-6">
      {/* Studio Top Bar: Pick existing pack or create new */}
      <div className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#FFFFFF]">
              Studio Ôn tập Chủ động (Study Pack Studio)
            </h2>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              Chọn gói tài liệu đã gom từ Kho tài liệu hoặc chọn trực tiếp ghi chép và tệp của môn{' '}
              <span className="font-mono text-[#FFFFFF]">{space.code}</span> để sinh Cheat Sheet, Flashcard và Câu hỏi phản biện.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={selectedPackId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedPackId(val);
                if (val === '__new__') {
                  setPackTitle(`Bộ ôn tập — ${space.code}`);
                  setSelectedDocIds(documents.slice(0, 3).map((d) => d.id));
                  setSelectedNoteIds(notes.slice(0, 2).map((n) => n.id));
                  setShowSources(true);
                }
              }}
              className="px-3 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] max-w-[260px]"
            >
              <option value="__new__">+ Tạo bộ ôn tập mới</option>
              {spacePacks.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.source_document_ids.length} tệp)
                </option>
              ))}
            </select>

            {activePack && (
              <button
                type="button"
                onClick={() => {
                  onDeleteStudyPack(activePack.id);
                  setSelectedPackId('__new__');
                  setShowSources(true);
                }}
                aria-label="Xóa bộ ôn tập"
                className="p-1.5 text-[#A1A1AA] hover:text-red-400 border border-white/[0.08] rounded-md cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        {/* Toggle Source Selector */}
        <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[#A1A1AA] tabular-nums">
            Nguồn đã chọn:{' '}
            <span className="font-medium text-[#FFFFFF]">{selectedDocIds.length} tài liệu</span> ·{' '}
            <span className="font-medium text-[#FFFFFF]">{selectedNoteIds.length} ghi chép</span>
            {activePack?.updated_at && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono">
                  Cập nhật {formatVnDateTime(activePack.updated_at)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSources((v) => !v)}
              className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
            >
              {showSources ? 'Thu gọn danh sách nguồn' : 'Chọn lại tài liệu & ghi chép'}
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateStudyPack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0099FF] hover:bg-[#0088EE] rounded-md transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {generating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  Đang tổng hợp...
                </>
              ) : (
                <>
                  <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Tổng hợp bộ ôn tập bằng AI
                </>
              )}
            </button>
          </div>
        </div>

        {showSources && (
          <div className="pt-3 border-t border-white/[0.08] space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Tên bộ ôn tập
              </label>
              <input
                type="text"
                value={packTitle}
                onChange={(e) => setPackTitle(e.target.value)}
                placeholder={`VD: Bộ ôn thi cuối kỳ — ${space.code}`}
                className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Source Documents */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#FFFFFF]">
                  Tài liệu trong môn ({documents.length})
                </div>
                {documents.length === 0 ? (
                  <p className="text-xs text-[#A1A1AA]">Chưa có tài liệu trong môn học này.</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto border border-white/[0.08] rounded-md divide-y divide-white/[0.06] bg-[#161616]">
                    {documents.map((doc) => {
                      const checked = selectedDocIds.includes(doc.id);
                      return (
                        <label
                          key={doc.id}
                          className="flex items-start gap-2.5 px-3 py-2 text-xs hover:bg-white/[0.06] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDoc(doc.id)}
                            className="mt-0.5 accent-[#0099FF]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[#FFFFFF] truncate">{doc.title}</div>
                            <div className="text-[11px] text-[#A1A1AA] font-mono">
                              {doc.file_type.toUpperCase()} · {doc.exam_or_phase_tag}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Source Notes */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#FFFFFF]">
                  Ghi chép bài giảng ({notes.length})
                </div>
                {notes.length === 0 ? (
                  <p className="text-xs text-[#A1A1AA]">Chưa có ghi chép nào trong môn học này.</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto border border-white/[0.08] rounded-md divide-y divide-white/[0.06] bg-[#161616]">
                    {notes.map((note) => {
                      const checked = selectedNoteIds.includes(note.id);
                      return (
                        <label
                          key={note.id}
                          className="flex items-start gap-2.5 px-3 py-2 text-xs hover:bg-white/[0.06] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleNote(note.id)}
                            className="mt-0.5 accent-[#0099FF]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[#FFFFFF] truncate">{note.title}</div>
                            <div className="text-[11px] text-[#A1A1AA] font-mono">
                              {formatVnDateTime(note.updated_at)}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="px-3.5 py-2 text-xs text-red-400 bg-red-500/10 border border-red-500/35 rounded">
            {errorMsg}
          </div>
        )}

        {engineNote && (
          <div className="text-[11px] text-[#A1A1AA]">{engineNote}</div>
        )}
      </div>

      {/* Generated Study Content: 3 Sub-Tabs */}
      {activePack && (cheatSheet.length > 0 || flashcards.length > 0 || questions.length > 0) ? (
        <div className="space-y-5">
          {/* Sub-tab bar */}
          <div className="border-b border-white/[0.08] flex items-center gap-6 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveSubTab('cheat_sheet')}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'cheat_sheet'
                  ? 'border-[#0099FF]/50 text-[#FFFFFF] font-semibold'
                  : 'border-transparent text-[#A1A1AA] hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
              Cheat Sheet ({cheatSheet.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('flashcards')}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'flashcards'
                  ? 'border-[#0099FF]/50 text-[#FFFFFF] font-semibold'
                  : 'border-transparent text-[#A1A1AA] hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
              Flashcard ({masteryStats.mastered}/{masteryStats.total})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('questions')}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                activeSubTab === 'questions'
                  ? 'border-[#0099FF]/50 text-[#FFFFFF] font-semibold'
                  : 'border-transparent text-[#A1A1AA] hover:text-white'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
              Câu hỏi tự luyện &amp; Phản biện ({questions.length})
            </button>
          </div>

          {/* 1. CHEAT SHEET TAB */}
          {activeSubTab === 'cheat_sheet' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#A1A1AA]">
                  Bảng tổng hợp kiến thức trọng tâm, công thức và lỗi dễ mất điểm từ nguồn đã chọn.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCheatSheet}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
                  >
                    {copiedCheatSheet ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />
                        Đã sao chép
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Sao chép toàn bộ
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" strokeWidth={1.5} />
                    In bảng tóm tắt
                  </button>
                </div>
              </div>

              <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
                {cheatSheet.map((item, idx) => (
                  <div key={`${item.topic}-${idx}`} className="p-5 space-y-2.5">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-xs text-[#A1A1AA] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      <h3 className="text-sm font-semibold text-[#FFFFFF]">{item.topic}</h3>
                    </div>

                    <div className="bg-[#161616] border border-white/[0.08] rounded px-3.5 py-2 text-xs text-[#FFFFFF] leading-relaxed">
                      <span className="font-medium text-[#A1A1AA]">Định nghĩa / Công thức: </span>
                      {item.formula_or_definition}
                    </div>

                    {item.core_points.length > 0 && (
                      <ul className="list-disc pl-5 space-y-1 text-xs text-[#FFFFFF] leading-relaxed">
                        {item.core_points.map((pt, pIdx) => (
                          <li key={pIdx}>{pt}</li>
                        ))}
                      </ul>
                    )}

                    {item.common_mistake && (
                      <div className="text-xs text-amber-400 pt-1">
                        <span className="font-semibold">Lỗi dễ mất điểm: </span>
                        {item.common_mistake}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. FLASHCARDS TAB */}
          {activeSubTab === 'flashcards' && (
            <div className="space-y-4">
              {currentCard ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#A1A1AA]">
                    <div className="font-mono tabular-nums">
                      Thẻ {cardIndex + 1} / {flashcards.length} · Đã thuộc {masteryStats.mastered} ·
                      Cần ôn lại {masteryStats.review}
                    </div>
                    <div className="font-mono text-[11px]">
                      Phím tắt: Space (Lật thẻ) · ← / → (Chuyển thẻ)
                    </div>
                  </div>

                  {/* Minimalist Flat Flashcard */}
                  <button
                    type="button"
                    onClick={() => setCardFlipped((v) => !v)}
                    className="w-full text-left bg-[#111111] border border-white/[0.08] rounded-md p-8 min-h-[230px] flex flex-col justify-between hover:border-white/[0.22] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
                      <span className="font-mono font-medium uppercase">
                        {cardFlipped ? 'Mặt sau · Giải thích / Đáp án' : 'Mặt trước · Khái niệm / Câu hỏi'}
                      </span>
                      <span
                        className={`font-mono ${
                          currentCard.mastery === 'mastered'
                            ? 'text-emerald-400 font-medium'
                            : currentCard.mastery === 'review'
                              ? 'text-amber-400 font-medium'
                              : 'text-[#A1A1AA]'
                        }`}
                      >
                        {currentCard.mastery === 'mastered'
                          ? 'Đã thuộc'
                          : currentCard.mastery === 'review'
                            ? 'Cần ôn lại'
                            : 'Chưa đánh dấu'}
                      </span>
                    </div>

                    <div className="my-6 text-base font-medium text-[#FFFFFF] leading-relaxed whitespace-pre-wrap">
                      {cardFlipped ? currentCard.back : currentCard.front}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-[#A1A1AA]">
                      <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>Nhấn vào thẻ hoặc phím Space để lật</span>
                    </div>
                  </button>

                  {/* Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={goToPrevCard}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Thẻ trước
                      </button>
                      <button
                        type="button"
                        onClick={goToNextCard}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer"
                      >
                        Thẻ tiếp
                        <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSetCardMastery(currentCard.id, 'review')}
                        className="px-3.5 py-1.5 text-xs font-medium text-amber-400 bg-amber-500/10 border border-amber-500/35 rounded-md hover:bg-amber-500/20 cursor-pointer"
                      >
                        Cần ôn lại
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetCardMastery(currentCard.id, 'mastered')}
                        className="px-3.5 py-1.5 text-xs font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/35 rounded-md hover:bg-emerald-500/20 cursor-pointer"
                      >
                        Đã thuộc
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="bg-[#111111] border border-white/[0.08] rounded-md p-6 text-center text-xs text-[#A1A1AA]">
                  Chưa có thẻ ghi nhớ trong bộ ôn tập này.
                </div>
              )}
            </div>
          )}

          {/* 3. PRACTICE QUESTIONS & COUNTER-ARGUMENTS TAB */}
          {activeSubTab === 'questions' && (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {questions.map((q, idx) => {
                const isRevealed = Boolean(revealedIds[q.id]);
                const pickedOpt = selectedOptions[q.id] || '';
                return (
                  <div key={q.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                      <span className="font-mono font-semibold text-[#FFFFFF]">
                        Câu {idx + 1}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {q.kind === 'mcq' ? 'Trắc nghiệm tự luyện' : 'Câu hỏi tự luận / Bảo vệ phản biện'}
                      </span>
                    </div>

                    <div className="text-sm font-medium text-[#FFFFFF] leading-relaxed">
                      {q.question}
                    </div>

                    {q.kind === 'mcq' && q.options && q.options.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {q.options.map((opt) => {
                          const isSelected = pickedOpt === opt;
                          return (
                            <label
                              key={opt}
                              className={`flex items-start gap-2.5 px-3 py-2 text-xs rounded border cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#1C1C1C] border-[#0099FF]/50 text-[#FFFFFF] font-medium'
                                  : 'bg-[#161616] border-white/[0.08] text-[#FFFFFF] hover:bg-white/[0.06]'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`mcq-${q.id}`}
                                checked={isSelected}
                                onChange={() =>
                                  setSelectedOptions((prev) => ({ ...prev, [q.id]: opt }))
                                }
                                className="mt-0.5 accent-[#0099FF]"
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                        }
                        className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        {isRevealed
                          ? 'Ẩn gợi ý trả lời & hướng phản biện'
                          : 'Xem gợi ý trả lời & hướng phản biện'}
                      </button>
                    </div>

                    {isRevealed && (
                      <div className="bg-[#161616] border border-white/[0.08] rounded-md p-4 space-y-2.5 text-xs leading-relaxed">
                        <div>
                          <div className="font-semibold text-[#FFFFFF]">Gợi ý trả lời chuẩn:</div>
                          <p className="mt-0.5 text-[#FFFFFF]">{q.suggested_answer}</p>
                        </div>
                        <div className="pt-2 border-t border-white/[0.08]">
                          <div className="font-semibold text-[#38BDF8]">
                            Hướng phản biện &amp; Câu hỏi đào sâu của giảng viên:
                          </div>
                          <p className="mt-0.5 text-[#FFFFFF]">{q.counter_argument}</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-[#111111] border border-white/[0.08] rounded-md p-8 text-center space-y-2">
          <p className="text-sm font-medium text-[#FFFFFF]">
            {activePack
              ? `Gói "${activePack.title}" đã sẵn sàng ${activePack.source_document_ids.length} tài liệu nguồn.`
              : 'Chưa có bộ ôn tập nào được tổng hợp cho môn học này.'}
          </p>
          <p className="text-xs text-[#A1A1AA]">
            Bấm &ldquo;Tổng hợp bộ ôn tập bằng AI&rdquo; ở trên để tạo Cheat Sheet, Flashcard và Câu hỏi tự luyện &amp; Phản biện.
          </p>
        </div>
      )}
    </div>
  );
}
