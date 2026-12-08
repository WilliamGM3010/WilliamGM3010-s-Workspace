import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Award,
  BookMarked,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  CaseLibraryEntry,
  Deliverable,
  DocumentItem,
  NoteItem,
  OmniAttachmentMeta,
  OmniCitation,
  OmniMessageRecord,
  OmniProposedItem,
  OmniSavedTarget,
  Space,
  WorkspaceType,
} from '../types/schema';
import {
  bootstrapOmniMessagesFromSupabase,
  generateUuid,
  loadOmniMessagesLocal,
  saveOmniMessagesLocal,
  syncSaveOmniMessage,
} from '../services/caseLibraryStorage';
import { loadDrlLocal } from '../services/drlStorage';
import { calculateDrl, formatDrlScore } from '../utils/drlCalculator';
import { extractOmniAttachment, runOmniCommand } from '../services/omniRouterService';
import { RoutingConfirmationCard } from './RoutingConfirmationCard';

interface OmniCommandHomeProps {
  workspaceId: string;
  workspaceType: WorkspaceType;
  privacyPiiMasking: boolean;
  calendarSyncConnected: boolean;
  spaces: Space[];
  deliverables: Deliverable[];
  documents: DocumentItem[];
  notes: NoteItem[];
  rules: AtomicRule[];
  cases: CaseLibraryEntry[];
  onCommitProposedItems: (
    items: OmniProposedItem[],
    attachmentsByName: Map<string, OmniAttachmentMeta>
  ) => Promise<OmniSavedTarget[]>;
  onNavigateTarget: (target: {
    entity_type: 'document' | 'note' | 'deliverable' | 'rule' | 'drl' | 'case_library' | 'space';
    entity_id: string;
    space_id?: string | null;
  }) => void;
  onOpenScheduleTab: () => void;
  onOpenSpacesTab: () => void;
  onOpenDrlTab: () => void;
  onOpenCasesTab: () => void;
}

const SUGGESTION_CHIPS = [
  'Tuần này tôi có hạn nào gấp?',
  'Kiểm tra điểm rèn luyện hiện tại',
  'Dán thông báo để tự tách lịch & quy tắc',
  'Tải slide / đề cương lên để lưu & tóm tắt',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = (text || '').split('\n');
  return (
    <div className="space-y-1.5 text-[14px] leading-relaxed text-[#E4E4E7]">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-1" />;
        const isBullet = /^\s*[-•*]\s+/.test(line);
        const cleanLine = isBullet ? line.replace(/^\s*[-•*]\s+/, '') : line;
        const parts = cleanLine.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        const rendered = parts.map((part, pIdx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={pIdx} className="font-semibold text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return (
              <code
                key={pIdx}
                className="font-mono text-[12px] px-1.5 py-0.5 rounded bg-white/[0.08] text-sky-300"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={pIdx}>{part}</React.Fragment>;
        });

        if (isBullet) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-2 w-1 h-1 rounded-full bg-[#0099FF] shrink-0" />
              <div className="flex-1">{rendered}</div>
            </div>
          );
        }
        return <p key={i}>{rendered}</p>;
      })}
    </div>
  );
}

export const OmniCommandHome: React.FC<OmniCommandHomeProps> = ({
  workspaceId,
  workspaceType,
  privacyPiiMasking,
  calendarSyncConnected,
  spaces,
  deliverables,
  documents,
  notes,
  rules,
  cases,
  onCommitProposedItems,
  onNavigateTarget,
  onOpenScheduleTab,
  onOpenSpacesTab,
  onOpenDrlTab,
  onOpenCasesTab,
}) => {
  // 100% Hooks unconditionally at the top (Anti-React Error #310)
  const [allMessages, setAllMessages] = useState<OmniMessageRecord[]>(() => loadOmniMessagesLocal());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => generateUuid());
  const [inputText, setInputText] = useState('');
  const [attachments, setAttachments] = useState<OmniAttachmentMeta[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExtractingFiles, setIsExtractingFiles] = useState(false);
  const [previewCollapsed, setPreviewCollapsed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const attachmentCacheRef = useRef<Map<string, OmniAttachmentMeta>>(new Map());

  // Hydrate conversation history from Supabase once
  useEffect(() => {
    let mounted = true;
    bootstrapOmniMessagesFromSupabase().then((remote) => {
      if (!mounted || !remote || remote.length === 0) return;
      setAllMessages((prev) => {
        const map = new Map<string, OmniMessageRecord>();
        for (const m of prev) map.set(m.id, m);
        for (const m of remote) map.set(m.id, m);
        const merged = Array.from(map.values()).sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
        saveOmniMessagesLocal(merged);
        return merged;
      });
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [inputText]);

  const sessionMessages = useMemo(
    () => allMessages.filter((m) => m.session_id === activeSessionId),
    [allMessages, activeSessionId]
  );

  const recentSessions = useMemo(() => {
    const map = new Map<string, { id: string; title: string; updatedAt: string; count: number }>();
    for (const m of allMessages) {
      const existing = map.get(m.session_id);
      if (!existing) {
        map.set(m.session_id, {
          id: m.session_id,
          title: m.role === 'user' ? m.content.slice(0, 48) || 'Phiên tệp đính kèm' : 'Phiên hội thoại',
          updatedAt: m.created_at,
          count: 1,
        });
      } else {
        existing.updatedAt = m.created_at;
        existing.count += 1;
      }
    }
    return Array.from(map.values())
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 6);
  }, [allMessages]);

  // Live DRL summary (read-only from local store, zero Vault access)
  const drlMeta = useMemo(() => {
    try {
      const state = loadDrlLocal();
      const latestSem = state.semesters[0];
      if (!latestSem) {
        return { scoreText: 'Chưa có', summary: 'Chưa có dữ liệu học kỳ ĐRL.' };
      }
      const semActs = state.activities.filter((a) => a.semester_id === latestSem.id);
      const calc = calculateDrl(latestSem, semActs);
      return {
        scoreText: `${formatDrlScore(calc.finalTotal)}đ`,
        summary: `Học kỳ ${latestSem.semester_name}: ${formatDrlScore(calc.finalTotal)}/100đ (Xếp loại: ${calc.rank}, GPA ${latestSem.gpa_4.toFixed(2)}, ${semActs.length} hoạt động đã kê khai). Mục 1: ${formatDrlScore(calc.section1)}/20, Mục 2: ${formatDrlScore(calc.section2)}/25, Mục 3: ${formatDrlScore(calc.section3)}/20, Mục 4: ${formatDrlScore(calc.section4)}/25, Mục 5: ${formatDrlScore(calc.section5)}/10.`,
      };
    } catch {
      return { scoreText: '—', summary: 'Không thể đọc tóm tắt ĐRL.' };
    }
  }, []);

  // Upcoming open deliverables (next 7 days & nearest 4 items)
  const upcomingDeliverables = useMemo(() => {
    const now = Date.now();
    return deliverables
      .filter(
        (d) =>
          d.pipeline_stage !== 'Đã hoàn thành nộp bài' &&
          d.pipeline_stage !== 'Đã nghiệm thu (Approved)'
      )
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .filter((d) => new Date(d.due_at).getTime() >= now - 2 * 24 * 60 * 60 * 1000);
  }, [deliverables]);

  const dueThisWeekCount = useMemo(() => {
    const weekAhead = Date.now() + 7 * 24 * 60 * 60 * 1000;
    return upcomingDeliverables.filter((d) => new Date(d.due_at).getTime() <= weekAhead).length;
  }, [upcomingDeliverables]);

  const spaceNameMap = useMemo(() => {
    const m = new Map<string, Space>();
    spaces.forEach((s) => m.set(s.id, s));
    return m;
  }, [spaces]);

  useEffect(() => {
    if (sessionMessages.length > 0) {
      streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [sessionMessages.length, isProcessing]);

  const handleFilesSelected = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 6);
    if (list.length === 0) return;
    setIsExtractingFiles(true);
    try {
      const extracted = await Promise.all(list.map((f) => extractOmniAttachment(f)));
      extracted.forEach((att) => attachmentCacheRef.current.set(att.name, att));
      setAttachments((prev) => [...prev, ...extracted].slice(0, 6));
    } finally {
      setIsExtractingFiles(false);
    }
  }, []);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const f = items[i].getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void handleFilesSelected(pastedFiles);
      }
    },
    [handleFilesSelected]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        void handleFilesSelected(e.dataTransfer.files);
      }
    },
    [handleFilesSelected]
  );

  const persistMessage = useCallback(
    (msg: OmniMessageRecord) => {
      setAllMessages((prev) => {
        const exists = prev.some((m) => m.id === msg.id);
        const next = exists ? prev.map((m) => (m.id === msg.id ? msg : m)) : [...prev, msg];
        saveOmniMessagesLocal(next);
        return next;
      });
      void syncSaveOmniMessage(msg, workspaceId);
    },
    [workspaceId]
  );

  const handleSend = useCallback(
    async (overrideText?: string) => {
      const textToSend = (overrideText ?? inputText).trim();
      const currentAttachments = overrideText ? [] : attachments;
      if ((!textToSend && currentAttachments.length === 0) || isProcessing) return;

      const userMsg: OmniMessageRecord = {
        id: generateUuid(),
        session_id: activeSessionId,
        role: 'user',
        content:
          textToSend ||
          `Đính kèm ${currentAttachments.length} tệp: ${currentAttachments.map((a) => a.name).join(', ')}`,
        attachments: currentAttachments.map((a) => ({
          name: a.name,
          size: a.size,
          kind: a.kind,
        })),
        created_at: new Date().toISOString(),
      };

      persistMessage(userMsg);
      if (!overrideText) {
        setInputText('');
        setAttachments([]);
      }
      setIsProcessing(true);

      try {
        const result = await runOmniCommand({
          userText: textToSend,
          attachments: currentAttachments,
          workspaceType,
          privacyPiiMasking,
          spaces,
          deliverables,
          documents,
          notes,
          rules,
          cases,
          drlSummary: drlMeta.summary,
        });

        const assistantMsg: OmniMessageRecord = {
          id: generateUuid(),
          session_id: activeSessionId,
          role: 'assistant',
          content: result.answer_md,
          branch: result.branch,
          citations: result.citations,
          routing_reason: result.routing_reason,
          proposed_items: result.proposed_items,
          proposal_status: result.proposed_items.length > 0 ? 'pending' : undefined,
          clarify_options: result.clarify_options,
          engine: result.engine,
          pii_masked_count: result.pii_masked_count,
          created_at: new Date().toISOString(),
        };

        persistMessage(assistantMsg);
      } finally {
        setIsProcessing(false);
      }
    },
    [
      inputText,
      attachments,
      isProcessing,
      activeSessionId,
      persistMessage,
      workspaceType,
      privacyPiiMasking,
      spaces,
      deliverables,
      documents,
      notes,
      rules,
      cases,
      drlMeta.summary,
    ]
  );

  const handleConfirmProposal = useCallback(
    async (messageId: string, selectedItems: OmniProposedItem[]) => {
      const savedTargets = await onCommitProposedItems(selectedItems, attachmentCacheRef.current);
      setAllMessages((prev) => {
        const next = prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                proposed_items: selectedItems,
                proposal_status: 'saved' as const,
                saved_targets: savedTargets,
              }
            : m
        );
        saveOmniMessagesLocal(next);
        const updated = next.find((m) => m.id === messageId);
        if (updated) void syncSaveOmniMessage(updated, workspaceId);
        return next;
      });
      return savedTargets;
    },
    [onCommitProposedItems, workspaceId]
  );

  const handleCancelProposal = useCallback(
    (messageId: string) => {
      setAllMessages((prev) => {
        const next = prev.map((m) =>
          m.id === messageId ? { ...m, proposal_status: 'cancelled' as const } : m
        );
        saveOmniMessagesLocal(next);
        const updated = next.find((m) => m.id === messageId);
        if (updated) void syncSaveOmniMessage(updated, workspaceId);
        return next;
      });
    },
    [workspaceId]
  );

  const handleJumpToCitation = (cit: OmniCitation) => {
    onNavigateTarget({
      entity_type: cit.entity_type,
      entity_id: cit.entity_id,
      space_id: cit.space_id,
    });
  };

  const handleJumpToSavedTarget = (target: OmniSavedTarget) => {
    const mappedType:
      | 'document'
      | 'note'
      | 'deliverable'
      | 'rule'
      | 'drl'
      | 'case_library' =
      target.destination === 'document'
        ? 'document'
        : target.destination === 'note'
          ? 'note'
          : target.destination === 'rule'
            ? 'rule'
            : target.destination === 'drl_activity'
              ? 'drl'
              : target.destination === 'case_library'
                ? 'case_library'
                : 'deliverable';

    onNavigateTarget({
      entity_type: mappedType,
      entity_id: target.entity_id,
      space_id: target.space_id,
    });
  };

  const handleNewSession = () => {
    setActiveSessionId(generateUuid());
    setInputText('');
    setAttachments([]);
  };

  const isActiveChat = sessionMessages.length > 0;

  // Shared Omni-Composer renderer (single action button, Drag & Drop, multi-file)
  const renderOmniComposer = (compact = false) => (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`relative rounded-2xl bg-[#111111]/92 backdrop-blur-2xl border transition-all ${
        isDragging
          ? 'border-[#0099FF] shadow-[0_0_50px_rgba(0,153,255,0.32)]'
          : 'border-white/[0.12] focus-within:border-[#0099FF]/60 shadow-[0_0_60px_rgba(0,153,255,0.14)]'
      }`}
    >
      {isDragging && (
        <div className="absolute inset-0 z-20 rounded-2xl bg-[#0099FF]/15 backdrop-blur-sm border border-[#0099FF] flex items-center justify-center gap-2 text-sm font-medium text-white pointer-events-none">
          <Upload className="w-4 h-4 text-[#0099FF]" />
          Thả tệp PDF, Word, Excel, CSV, Slide hoặc Ảnh vào đây
        </div>
      )}

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.pptx,image/png,image/jpeg,image/webp"
        onChange={(e) => {
          if (e.target.files) void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Attachment Chips */}
      {(attachments.length > 0 || isExtractingFiles) && (
        <div className="px-4 pt-3.5 pb-1 flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-1.5 text-xs text-white"
            >
              {att.kind === 'image' && att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="w-5 h-5 rounded object-cover"
                />
              ) : att.kind === 'xlsx' || att.kind === 'csv' ? (
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : att.kind === 'image' ? (
                <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-[#0099FF] shrink-0" />
              )}
              <span className="max-w-[160px] truncate font-medium">{att.name}</span>
              <span className="font-mono text-[10px] text-[#888888]">{formatBytes(att.size)}</span>
              <button
                type="button"
                onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                aria-label="Gỡ tệp đính kèm"
                className="text-[#888888] hover:text-white transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {isExtractingFiles && (
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1C1C] border border-white/[0.08] px-3 py-1.5 text-xs text-[#A1A1AA]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0099FF]" />
              Đang đọc nội dung tệp...
            </div>
          )}
        </div>
      )}

      {/* Textarea */}
      <div className={compact ? 'px-4 pt-3 pb-1' : 'px-5 pt-4 pb-2'}>
        <textarea
          ref={textareaRef}
          rows={compact ? 1 : 2}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
          placeholder="Hỏi bất cứ điều gì, dán thông báo, hoặc thả tệp PDF / DOCX / XLSX / Ảnh vào đây..."
          className="w-full bg-transparent text-[14px] md:text-[15px] text-white placeholder-[#71717A] focus:outline-none resize-none leading-relaxed max-h-[220px]"
        />
      </div>

      {/* Bottom Controls: Left `+` Multi-File Upload | Right Single White Pill Send Button */}
      <div className="px-3.5 pb-3 pt-1 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Đính kèm tệp (PDF, DOCX, XLSX, CSV, PPTX, TXT, Ảnh)"
            className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] flex items-center justify-center text-[#D4D4D8] hover:text-white transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <span className="hidden sm:inline text-[11px] font-mono text-[#666666]">
            PDF · DOCX · XLSX · Ảnh · Ctrl+V
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={isProcessing || (!inputText.trim() && attachments.length === 0)}
          aria-label="Gửi lệnh"
          className="inline-flex items-center gap-1.5 rounded-full bg-white text-black font-medium px-4 py-1.5 text-xs hover:bg-neutral-200 transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          {isProcessing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Đang phân tích</span>
            </>
          ) : (
            <>
              <span>Thực thi</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>
    </div>
  );

  // ============================================================================
  // ACTIVE CONVERSATION MODE
  // ============================================================================
  if (isActiveChat) {
    return (
      <div className="min-h-[calc(100vh-7rem)] flex flex-col bg-[#000000]">
        {/* Top Session Strip */}
        <div className="max-w-3xl w-full mx-auto px-4 pt-5 pb-3 flex items-center justify-between gap-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-mono uppercase tracking-wider text-[#0099FF]">
              Omni Command
            </span>
            <span className="text-[#444444]">/</span>
            <span className="text-xs text-[#A1A1AA] truncate">
              {sessionMessages[0]?.content.slice(0, 52) || 'Phiên làm việc hiện tại'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {recentSessions.length > 1 && (
              <select
                value={activeSessionId}
                onChange={(e) => setActiveSessionId(e.target.value)}
                className="rounded-full bg-[#161616] border border-white/[0.1] px-3 py-1 text-xs text-[#A1A1AA] focus:outline-none max-w-[160px]"
              >
                {recentSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleNewSession}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Phiên mới
            </button>
          </div>
        </div>

        {/* Scrollable Message Stream */}
        <div className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 space-y-6">
          {sessionMessages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl bg-[#1C1C1C] border border-white/[0.1] px-4 py-3 text-[14px] text-white space-y-2">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {msg.attachments.map((att, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 rounded-md bg-white/[0.08] px-2 py-0.5 text-[11px] font-mono text-sky-300"
                          >
                            <FileText className="w-3 h-3" />
                            {att.name}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="space-y-3">
                <div className="rounded-2xl bg-[#0E0E0E] border border-white/[0.08] p-5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="font-mono text-[11px] text-[#888888] tracking-wide">
                      Academic & Work OS ·{' '}
                      {msg.branch === 'ingest_plan'
                        ? 'Phân loại nạp dữ liệu'
                        : msg.branch === 'hybrid'
                          ? 'Giải đáp & Phân loại'
                          : msg.branch === 'clarify'
                            ? 'Cần làm rõ'
                            : 'Tra cứu tri thức'}
                    </span>
                    {msg.pii_masked_count && msg.pii_masked_count > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Đã ẩn {msg.pii_masked_count} PII
                      </span>
                    ) : null}
                  </div>

                  {renderFormattedText(msg.content)}

                  {/* Clickable Citations */}
                  {msg.citations && msg.citations.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-white/[0.07] space-y-2">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-[#777777]">
                        Nguồn tham chiếu ({msg.citations.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {msg.citations.map((cit) => (
                          <button
                            key={`${cit.entity_id}-${cit.index}`}
                            type="button"
                            onClick={() => handleJumpToCitation(cit)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0099FF]/12 hover:bg-[#0099FF]/22 border border-[#0099FF]/30 px-2.5 py-1.5 text-xs text-[#38BDF8] transition-colors cursor-pointer text-left"
                          >
                            <span className="font-mono font-semibold">[{cit.index}]</span>
                            <span className="max-w-[200px] truncate text-white">{cit.title}</span>
                            <ArrowUpRight className="w-3 h-3 shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Clarify Quick-Reply Options */}
                  {msg.clarify_options && msg.clarify_options.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {msg.clarify_options.map((opt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void handleSend(opt)}
                          className="rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] px-3.5 py-1.5 text-xs text-white transition-colors cursor-pointer"
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Human-in-the-loop Routing Confirmation Card */}
                {msg.proposed_items && msg.proposed_items.length > 0 && (
                  <RoutingConfirmationCard
                    messageId={msg.id}
                    routingReason={msg.routing_reason}
                    initialItems={msg.proposed_items}
                    status={msg.proposal_status || 'pending'}
                    savedTargets={msg.saved_targets}
                    spaces={spaces}
                    onConfirmSave={handleConfirmProposal}
                    onCancel={handleCancelProposal}
                    onJumpToTarget={handleJumpToSavedTarget}
                  />
                )}
              </div>
            );
          })}

          {isProcessing && (
            <div className="rounded-2xl bg-[#0E0E0E] border border-white/[0.08] p-4 flex items-center gap-3 text-sm text-[#A1A1AA]">
              <Loader2 className="w-4 h-4 animate-spin text-[#0099FF]" />
              <span>Đang đọc ngữ cảnh & phân loại yêu cầu...</span>
            </div>
          )}

          <div ref={streamEndRef} />
        </div>

        {/* Pinned Bottom Composer */}
        <div className="sticky bottom-0 z-20 bg-gradient-to-t from-[#000000] via-[#000000]/95 to-transparent pt-4 pb-6 px-4">
          <div className="max-w-3xl mx-auto">{renderOmniComposer(true)}</div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // INITIAL HERO STATE — FRAMER DARK STUDIO HERO + COMMAND STAGE + STUDIO WINDOW
  // ============================================================================
  return (
    <div className="relative min-h-[calc(100vh-7rem)] bg-[#000000] overflow-x-clip">
      {/* Framer Atmospheric Blue-Indigo Arc Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[180px] left-1/2 -translate-x-1/2 w-[920px] max-w-[115vw] h-[420px] rounded-full opacity-40 blur-[95px]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, rgba(0, 153, 255, 0.72) 0%, rgba(79, 70, 229, 0.45) 48%, rgba(0, 0, 0, 0) 78%)',
        }}
      />

      <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-12 md:pt-16 pb-16">
        {/* Hero Header */}
        <div className="text-center max-w-3xl mx-auto">
          {/* Live Monospace Telemetry Pill (Framer "+ Jul 15 Code File APIs" style) */}
          <div className="inline-flex items-center gap-2 rounded-full bg-white/[0.05] border border-white/[0.1] px-3.5 py-1 text-[11px] font-mono text-[#D4D4D8] mb-6">
            <span className="text-[#0099FF] font-semibold">●</span>
            <span>{dueThisWeekCount} hạn tuần này</span>
            <span className="text-[#555555]">·</span>
            <span>ĐRL {drlMeta.scoreText}</span>
            <span className="text-[#555555]">·</span>
            <span className={calendarSyncConnected ? 'text-emerald-400' : 'text-[#888888]'}>
              {calendarSyncConnected ? 'Đã đồng bộ Lịch' : 'Lịch cục bộ'}
            </span>
          </div>

          <h1 className="text-4xl sm:text-5xl md:text-[60px] font-bold tracking-[-0.04em] leading-[1.06] text-white">
            Học tập &amp; Vận hành
            <br />
            trong một khung lệnh.
          </h1>

          <p className="mt-4 text-sm sm:text-base text-[#888888] max-w-xl mx-auto leading-relaxed">
            Hỏi nhanh dữ liệu cá nhân, hoặc kéo thả tệp PDF, Word, Excel, ảnh chụp — hệ thống tự
            phân loại vào Lịch, Tài liệu, ĐRL hay Case Library để bạn duyệt trước khi lưu.
          </p>
        </div>

        {/* Central Omni-Composer */}
        <div className="max-w-3xl mx-auto mt-9">
          {renderOmniComposer(false)}

          {/* 4 Compact Suggestion Chips */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {SUGGESTION_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  if (chip.startsWith('Tải slide')) {
                    fileInputRef.current?.click();
                  } else if (chip.startsWith('Dán thông báo')) {
                    textareaRef.current?.focus();
                  } else {
                    void handleSend(chip);
                  }
                }}
                className="rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] px-3.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Resume Previous Session Shortcut */}
          {recentSessions.length > 0 && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setActiveSessionId(recentSessions[0].id)}
                className="inline-flex items-center gap-1.5 text-xs text-[#888888] hover:text-[#0099FF] transition-colors cursor-pointer"
              >
                <span>Mở lại phiên gần nhất: &ldquo;{recentSessions[0].title}&rdquo;</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Framer-style Floating Studio Preview Window Frame */}
        <div className="mt-12 rounded-2xl bg-[#0E0E0E] border border-white/[0.1] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
          {/* Studio Window Chrome Header */}
          <div className="px-4 py-2.5 bg-[#121212] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#888888]">
                Studio Overview · {workspaceType === 'work' ? 'My Work Mode' : 'Study Mode'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenScheduleTab}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] px-3 py-1 text-[11px] font-medium text-[#E4E4E7] hover:text-white transition-colors cursor-pointer"
              >
                <CalendarDays className="w-3 h-3 text-[#0099FF]" />
                Lịch &amp; Việc
              </button>
              <button
                type="button"
                onClick={onOpenSpacesTab}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] px-3 py-1 text-[11px] font-medium text-[#E4E4E7] hover:text-white transition-colors cursor-pointer"
              >
                <FolderKanban className="w-3 h-3 text-[#0099FF]" />
                Không gian
              </button>
              <button
                type="button"
                onClick={onOpenDrlTab}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] px-3 py-1 text-[11px] font-medium text-[#E4E4E7] hover:text-white transition-colors cursor-pointer"
              >
                <Award className="w-3 h-3 text-[#0099FF]" />
                ĐRL
              </button>
              <button
                type="button"
                onClick={onOpenCasesTab}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] px-3 py-1 text-[11px] font-medium text-[#E4E4E7] hover:text-white transition-colors cursor-pointer"
              >
                <BookMarked className="w-3 h-3 text-[#0099FF]" />
                Case Library
              </button>
              <button
                type="button"
                onClick={() => setPreviewCollapsed((v) => !v)}
                aria-label={previewCollapsed ? 'Mở rộng bảng tóm tắt' : 'Thu gọn bảng tóm tắt'}
                className="p-1 rounded-md text-[#888888] hover:text-white transition-colors cursor-pointer"
              >
                {previewCollapsed ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {!previewCollapsed && (
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07]">
              {/* Left: Nearest Upcoming Deadlines & Events */}
              <div className="lg:col-span-7 p-4 sm:p-5">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-medium text-white">Hạn nộp &amp; Sự kiện sắp tới</span>
                  <button
                    type="button"
                    onClick={onOpenScheduleTab}
                    className="text-[11px] text-[#0099FF] hover:text-[#38BDF8] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    Mở Lịch lớn
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>

                {upcomingDeliverables.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#131313] px-4 py-6 text-center text-xs text-[#777777]">
                    Chưa có hạn nộp nào sắp tới. Nhập yêu cầu hoặc thả đề cương vào khung lệnh phía trên để tạo lịch tự động.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {upcomingDeliverables.slice(0, 4).map((d) => {
                      const sp = spaceNameMap.get(d.space_id);
                      const isEvent = d.item_type === 'event';
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() =>
                            onNavigateTarget({
                              entity_type: 'deliverable',
                              entity_id: d.id,
                              space_id: d.space_id,
                            })
                          }
                          className="w-full text-left rounded-xl bg-[#141414] hover:bg-[#1A1A1A] border border-white/[0.07] hover:border-white/[0.15] px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                                  isEvent
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-red-500/15 text-red-300'
                                }`}
                              >
                                {isEvent ? 'SỰ KIỆN' : 'DEADLINE'}
                              </span>
                              {sp && (
                                <span className="font-mono text-[11px] text-[#888888]">
                                  {sp.code}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[13px] font-medium text-white truncate">
                              {d.title}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-xs text-[#D4D4D8] tabular-nums">
                              {d.due_at ? d.due_at.slice(0, 10) : '—'}
                            </p>
                            <p className="text-[11px] text-[#777777]">{d.pipeline_stage}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Active Spaces Quick Inspector */}
              <div className="lg:col-span-5 p-4 sm:p-5 bg-[#0B0B0B]">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-medium text-white">
                    {workspaceType === 'work' ? 'Dự án đang hoạt động' : 'Môn học đang theo dõi'}
                  </span>
                  <span className="font-mono text-[11px] text-[#777777]">
                    {spaces.length} không gian
                  </span>
                </div>

                {spaces.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.08] bg-[#121212] px-4 py-6 text-center text-xs text-[#777777]">
                    Chưa có không gian nào.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {spaces.slice(0, 5).map((sp) => {
                      const docCount = documents.filter((doc) => doc.space_id === sp.id).length;
                      const taskCount = deliverables.filter((dl) => dl.space_id === sp.id).length;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() =>
                            onNavigateTarget({
                              entity_type: 'space',
                              entity_id: sp.id,
                              space_id: sp.id,
                            })
                          }
                          className="w-full text-left rounded-lg bg-[#141414] hover:bg-[#0099FF]/15 border border-white/[0.06] hover:border-[#0099FF]/40 px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="font-mono text-[11px] text-[#0099FF] shrink-0">
                              {sp.code}
                            </span>
                            <span className="text-xs font-medium text-[#E4E4E7] group-hover:text-white truncate">
                              {sp.name}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-[#777777] shrink-0 tabular-nums">
                            {docCount} tài liệu · {taskCount} việc
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
