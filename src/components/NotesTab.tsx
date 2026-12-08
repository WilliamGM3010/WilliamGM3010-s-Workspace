import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  FileText,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  Square,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  AudioBookmark,
  Deliverable,
  DocumentChunk,
  DocumentItem,
  NoteItem,
  NoteKind,
  RuleCheckMode,
  RuleSeverity,
  Space,
  WorkspaceType,
} from '../types/schema';
import {
  runSessionSummary,
  type SessionSummaryResponse,
} from '../services/ai';
import { generateId } from '../services/storage';
import {
  formatSecondsMmSs,
  formatVnDateTime,
  isDeliverableDone,
} from '../utils/format';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';

interface NotesTabProps {
  space: Space;
  workspaceType: WorkspaceType;
  notes: NoteItem[];
  documents: DocumentItem[];
  documentChunks: DocumentChunk[];
  deliverables: Deliverable[];
  rules: AtomicRule[];
  externalRuleInsert?: { id: number; text: string } | null;
  externalTimerTrigger?: number;
  onOpenCapture?: () => void;
  onCreateNote: (note: NoteItem) => void;
  onUpdateNote: (note: NoteItem) => void;
  onDeleteNote: (noteId: string) => void;
  onExtractRule: (rule: AtomicRule) => void;
  onExtractDeliverable: (deliverable: Deliverable) => void;
}

const NOTE_KIND_LABELS: Record<NoteKind, string> = {
  lecture: 'Bài giảng',
  meeting: 'Biên bản họp',
  brief: 'Brief / Dàn ý',
  sop: 'Quy trình (SOP)',
};

export function NotesTab({
  space,
  workspaceType,
  notes,
  documents,
  documentChunks,
  deliverables,
  rules,
  externalRuleInsert,
  externalTimerTrigger,
  onOpenCapture,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onExtractRule,
  onExtractDeliverable,
}: NotesTabProps) {
  // === 100% React Hooks unconditionally at top ===
  const { flags } = useFeatureFlags();
  const [activeNoteId, setActiveNoteId] = useState<string>(notes[0]?.id || '');
  const lastInsertedIdRef = useRef<number>(0);
  const lastTimerTriggerRef = useRef<number>(0);
  const [selectedText, setSelectedText] = useState('');
  const [extractDraft, setExtractDraft] = useState<{
    mode: 'rule' | 'deliverable';
    text: string;
    severity: RuleSeverity;
    checkMode: RuleCheckMode;
    dueDate: string;
  } | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // V2.2: 60s Recall Card collapsible state
  const [recallExpanded, setRecallExpanded] = useState(true);

  // V2.2: Split-Screen Reference Document viewer
  const [splitScreen, setSplitScreen] = useState(false);
  const [splitPageNumber, setSplitPageNumber] = useState(1);

  // V2.2: Audio Bookmark (MediaRecorder)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [bookmarkLabelInput, setBookmarkLabelInput] = useState('');
  const [recorderNote, setRecorderNote] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // V2.2: Agenda & Rehearsal Timer
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerMinutesInput, setTimerMinutesInput] = useState(10);
  const [timerRemainingSec, setTimerRemainingSec] = useState(10 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  // V2.2: One-Tap Session Summary (Zalo/Slack + Formal Email)
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryTab, setSummaryTab] = useState<'zalo' | 'email'>('zalo');
  const [summaryResult, setSummaryResult] = useState<SessionSummaryResponse | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const sortedNotes = useMemo(
    () =>
      [...notes].sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      ),
    [notes]
  );

  const activeNote = useMemo(() => {
    const found = sortedNotes.find((n) => n.id === activeNoteId);
    return found || sortedNotes[0] || null;
  }, [sortedNotes, activeNoteId]);

  const attachedDoc = useMemo(() => {
    if (!activeNote?.attached_document_id) return documents[0] || null;
    return documents.find((d) => d.id === activeNote.attached_document_id) || documents[0] || null;
  }, [activeNote, documents]);

  const attachedDocChunks = useMemo(() => {
    if (!attachedDoc) return [];
    return documentChunks
      .filter((c) => c.document_id === attachedDoc.id)
      .sort((a, b) => a.page_number - b.page_number);
  }, [documentChunks, attachedDoc]);

  // 60-Second Recall Card 3 core facts
  const recallData = useMemo(() => {
    const latestNote = sortedNotes[0] || null;
    const latestSnippet = latestNote
      ? latestNote.content_json.body
          .split(/\n+/)
          .map((l) => l.trim())
          .filter((l) => l.length >= 6 && !l.startsWith('#'))
          .slice(-2)
          .join(' · ')
          .slice(0, 150) || latestNote.title
      : 'Chưa có bài ghi nào trước đó trong không gian này.';

    const nearestDeliverable =
      [...deliverables]
        .filter((d) => !isDeliverableDone(d.pipeline_stage))
        .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())[0] ||
      null;

    const criticalRule =
      rules.find((r) => r.severity === 'forbidden') || rules[0] || null;

    return { latestNote, latestSnippet, nearestDeliverable, criticalRule };
  }, [sortedNotes, deliverables, rules]);

  // Detect any /luuy command line inside current note
  const slashCommandMatches = useMemo(() => {
    if (!activeNote) return [];
    const lines = activeNote.content_json.body.split('\n');
    const results: Array<{ lineIndex: number; text: string }> = [];
    lines.forEach((line, idx) => {
      const m = line.match(/^\s*\/luuy\s+(.+)/i);
      if (m && m[1].trim().length >= 4) {
        results.push({ lineIndex: idx, text: m[1].trim() });
      }
    });
    return results;
  }, [activeNote]);

  // Recording elapsed ticker
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  // Cleanup MediaStream on unmount
  useEffect(() => {
    return () => {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Rehearsal / Agenda Countdown Timer
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Listen to SmartSidecar "Insert Rule into Note" trigger
  useEffect(() => {
    if (!externalRuleInsert || externalRuleInsert.id === lastInsertedIdRef.current) return;
    lastInsertedIdRef.current = externalRuleInsert.id;
    if (!activeNote) return;
    const body = activeNote.content_json.body;
    const prefix = body.length > 0 && !body.endsWith('\n') ? '\n' : '';
    onUpdateNote({
      ...activeNote,
      content_json: { body: `${body}${prefix}- [Quy tắc] ${externalRuleInsert.text}` },
      updated_at: new Date().toISOString(),
    });
    setFeedbackBanner('Đã chèn quy tắc từ ngăn phụ vào bài ghi hiện tại.');
    window.setTimeout(() => setFeedbackBanner(null), 2400);
  }, [externalRuleInsert, activeNote, onUpdateNote]);

  // Listen to SmartSidecar "Open Rehearsal Timer" trigger
  useEffect(() => {
    if (!externalTimerTrigger || externalTimerTrigger === lastTimerTriggerRef.current) return;
    lastTimerTriggerRef.current = externalTimerTrigger;
    setTimerOpen(true);
  }, [externalTimerTrigger]);

  const showToast = (msg: string) => {
    setFeedbackBanner(msg);
    window.setTimeout(() => setFeedbackBanner(null), 2800);
  };

  const handleNewNote = (kind: NoteKind) => {
    const templates: Record<NoteKind, string> = {
      lecture:
        '# Ghi chép bài giảng\n\n- Trọng tâm lý thuyết:\n- Ví dụ / Bài tập mẫu:\n\n/luuy Ghi chú quy tắc chấm điểm tại đây để trích xuất nhanh.',
      meeting:
        '# Biên bản cuộc họp\n\nThành phần tham dự:\nNội dung đã thống nhất:\n- \nĐầu việc cần bàn giao:\n- ',
      brief:
        '# Tóm tắt Brief / Dàn ý\n\nMục tiêu cốt lõi:\nPhạm vi & Yêu cầu bắt buộc:\n- ',
      sop:
        '# Quy trình chuẩn (SOP)\n\nBước 1: Chuẩn bị đầu vào\nBước 2: Kiểm tra quy cách\nBước 3: Bàn giao & lưu biên nhận',
    };
    const now = new Date().toISOString();
    const created: NoteItem = {
      id: generateId('note'),
      space_id: space.id,
      title: `${NOTE_KIND_LABELS[kind]} mới — ${space.code}`,
      content_json: { body: templates[kind] },
      note_kind: kind,
      attached_document_id: documents[0]?.id || null,
      audio_bookmarks_json: [],
      created_at: now,
      updated_at: now,
    };
    onCreateNote(created);
    setActiveNoteId(created.id);
  };

  const handleSelectionCapture = () => {
    const el = textareaRef.current;
    if (!el) return;
    const sel = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    setSelectedText(sel.length >= 5 ? sel : '');
  };

  const openExtractModal = (mode: 'rule' | 'deliverable', text: string) => {
    const defaultDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dueLocal = `${defaultDate.getFullYear()}-${pad(defaultDate.getMonth() + 1)}-${pad(
      defaultDate.getDate()
    )}T23:59`;

    setExtractDraft({
      mode,
      text,
      severity: /cấm|không được|tuyệt đối|bắt buộc/i.test(text) ? 'forbidden' : 'warning',
      checkMode: /máy chiếu|usb|trang phục|email cc|phòng họp/i.test(text) ? 'manual' : 'auto',
      dueDate: dueLocal,
    });
  };

  const handleConfirmExtract = () => {
    if (!extractDraft || !extractDraft.text.trim()) return;

    if (extractDraft.mode === 'rule') {
      const rule: AtomicRule = {
        id: generateId('rule'),
        space_id: space.id,
        stakeholder_id: space.stakeholder_id,
        content: extractDraft.text.trim(),
        activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
        note_type: extractDraft.severity === 'forbidden' ? 'Lỗi trừ điểm' : 'Bảng kiểm tra',
        severity: extractDraft.severity,
        check_mode: extractDraft.checkMode,
        scope: 'space',
        visibility: 'private',
        created_at: new Date().toISOString(),
      };
      onExtractRule(rule);
      showToast('Đã trích xuất thành Quy tắc kiểm duyệt trong không gian này.');
    } else {
      const del: Deliverable = {
        id: generateId('del'),
        space_id: space.id,
        title: extractDraft.text.trim().slice(0, 110),
        due_at: `${extractDraft.dueDate}:00+07:00`,
        channel: workspaceType === 'work' ? 'Email / Slack' : 'LMS',
        submission_url: '',
        required_format: '.pdf',
        naming_pattern: '',
        pipeline_stage: workspaceType === 'work' ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
        direction: 'mine',
        proof_url: '',
        proof_note: '',
        deadline_history_json: [],
        is_sensitive: workspaceType === 'work',
        created_at: new Date().toISOString(),
      };
      onExtractDeliverable(del);
      showToast('Đã tạo Đầu việc nộp bài mới từ ghi chép.');
    }

    setExtractDraft(null);
    setSelectedText('');
  };

  const insertSnippetAtCursor = (snippet: string, inline = false) => {
    if (!activeNote) return;
    const el = textareaRef.current;
    const body = activeNote.content_json.body;
    const pos = el ? el.selectionStart : body.length;
    const prefix = inline
      ? pos > 0 && !/\s/.test(body[pos - 1])
        ? ' '
        : ''
      : pos > 0 && body[pos - 1] !== '\n'
        ? '\n'
        : '';
    const updatedBody = `${body.slice(0, pos)}${prefix}${snippet}${body.slice(pos)}`;
    onUpdateNote({
      ...activeNote,
      content_json: { body: updatedBody },
      updated_at: new Date().toISOString(),
    });
    window.setTimeout(() => {
      if (el) {
        el.focus();
        const nextPos = pos + prefix.length + snippet.length;
        el.setSelectionRange(nextPos, nextPos);
      }
    }, 30);
  };

  // Start / Stop MediaRecorder Audio Bookmarking (with graceful timer-only fallback if mic unavailable in iframe)
  const handleToggleRecording = async () => {
    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      setIsRecording(false);
      showToast('Đã dừng ghi âm. Bạn có thể bấm "Xuất tóm tắt" để AI tổng hợp các mốc đã đánh dấu.');
      return;
    }

    setRecordingSeconds(0);
    setRecorderNote(null);
    try {
      if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        recorder.start();
        setRecorderNote('Đang ghi âm qua micro trình duyệt');
      } else {
        setRecorderNote('Chế độ đánh dấu mốc thời gian (trình duyệt không cấp quyền micro)');
      }
    } catch {
      setRecorderNote('Chế độ đánh dấu mốc thời gian (không có quyền micro trong iframe)');
    }
    setIsRecording(true);
  };

  const handleAddAudioBookmark = () => {
    if (!activeNote) return;
    const bm: AudioBookmark = {
      id: generateId('abm'),
      timestamp_sec: recordingSeconds,
      label:
        bookmarkLabelInput.trim() ||
        `Điểm nhấn tại ${formatSecondsMmSs(recordingSeconds)}`,
      created_at: new Date().toISOString(),
    };
    const nextList = [...(activeNote.audio_bookmarks_json || []), bm];
    onUpdateNote({
      ...activeNote,
      audio_bookmarks_json: nextList,
      updated_at: new Date().toISOString(),
    });
    setBookmarkLabelInput('');
    showToast(`Đã lưu mốc âm thanh [${formatSecondsMmSs(bm.timestamp_sec)}].`);
  };

  const handleDeleteAudioBookmark = (bmId: string) => {
    if (!activeNote) return;
    onUpdateNote({
      ...activeNote,
      audio_bookmarks_json: (activeNote.audio_bookmarks_json || []).filter(
        (b) => b.id !== bmId
      ),
      updated_at: new Date().toISOString(),
    });
  };

  const handleGenerateSummary = async () => {
    if (!activeNote) return;
    setSummaryOpen(true);
    setSummaryLoading(true);
    try {
      const res = await runSessionSummary({
        noteTitle: activeNote.title,
        noteBody: activeNote.content_json.body,
        spaceName: space.name,
        spaceCode: space.code,
        workspaceType,
        audioBookmarks: activeNote.audio_bookmarks_json || [],
      });
      setSummaryResult(res);
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleCopySummary = () => {
    if (!summaryResult) return;
    const textToCopy =
      summaryTab === 'zalo'
        ? summaryResult.zalo_slack_message
        : `Tiêu đề: ${summaryResult.formal_email_subject}\n\n${summaryResult.formal_email_body}`;
    navigator.clipboard?.writeText(textToCopy);
    setCopiedSummary(true);
    window.setTimeout(() => setCopiedSummary(false), 1800);
  };

  const setTimerPreset = (minutes: number) => {
    setTimerRunning(false);
    setTimerMinutesInput(minutes);
    setTimerRemainingSec(minutes * 60);
  };

  const accentBtn =
    workspaceType === 'work'
      ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
      : 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  const activeBookmarks = activeNote?.audio_bookmarks_json || [];

  return (
    <div className="space-y-5">
      {/* V2.2: 60-Second Recall Card (Flat, collapsible paper surface) */}
      <div className="bg-[#111111] border border-white/[0.08] rounded-md overflow-hidden">
        <button
          type="button"
          onClick={() => setRecallExpanded((v) => !v)}
          className="w-full px-4 py-2.5 bg-[#161616] flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#FFFFFF]">
            <span>Thẻ hồi tưởng 60 giây</span>
            <span className="font-normal text-[#A1A1AA]">
              — Tóm lược ngữ cảnh trước phiên làm việc
            </span>
          </div>
          {recallExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
          )}
        </button>

        {recallExpanded && (
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/[0.06] text-xs">
            <div className="p-3.5 space-y-1">
              <div className="font-medium text-[#A1A1AA]">1. Dừng lại ở ghi chú gần nhất</div>
              <p className="text-[#FFFFFF] leading-relaxed line-clamp-2">
                {recallData.latestSnippet}
              </p>
            </div>
            <div className="p-3.5 space-y-1">
              <div className="font-medium text-[#A1A1AA]">2. Đầu việc gần nhất</div>
              {recallData.nearestDeliverable ? (
                <div className="space-y-0.5">
                  <div className="text-[#FFFFFF] font-medium line-clamp-1">
                    {recallData.nearestDeliverable.title}
                  </div>
                  <div className="font-mono tabular-nums text-[#A1A1AA]">
                    Hạn: {formatVnDateTime(recallData.nearestDeliverable.due_at)}
                  </div>
                </div>
              ) : (
                <p className="text-[#A1A1AA]">Không còn đầu việc mở.</p>
              )}
            </div>
            <div className="p-3.5 space-y-1">
              <div className="font-medium text-[#A1A1AA]">3. Quy tắc nghiêm trọng cần nhớ</div>
              {recallData.criticalRule ? (
                <p className="text-red-400 leading-relaxed line-clamp-2">
                  {recallData.criticalRule.content}
                </p>
              ) : (
                <p className="text-[#A1A1AA]">Chưa có quy tắc cấm kỵ.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Layout: Split-Screen (Reference Doc + Editor) OR Standard (Notes List + Editor) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Pane: Either Split-Screen Reference Viewer OR Notes List */}
        {splitScreen ? (
          <div className="lg:col-span-5 bg-[#111111] border border-white/[0.08] rounded-md overflow-hidden flex flex-col max-h-[680px]">
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#161616] flex items-center justify-between gap-2">
              <select
                value={attachedDoc?.id || ''}
                onChange={(e) => {
                  if (!activeNote) return;
                  onUpdateNote({
                    ...activeNote,
                    attached_document_id: e.target.value || null,
                    updated_at: new Date().toISOString(),
                  });
                  setSplitPageNumber(1);
                }}
                aria-label="Chọn tài liệu xem chia đôi màn hình"
                className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded text-[#FFFFFF]"
              >
                {documents.length === 0 ? (
                  <option value="">Chưa có tài liệu trong không gian</option>
                ) : (
                  documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))
                )}
              </select>

              <button
                type="button"
                onClick={() => setSplitScreen(false)}
                className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer"
                title="Đóng chế độ chia đôi"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            {attachedDoc ? (
              <>
                <div className="px-4 py-2 border-b border-white/[0.08] bg-[#111111] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#A1A1AA]">Trang:</span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={splitPageNumber}
                      onChange={(e) =>
                        setSplitPageNumber(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="w-14 px-2 py-0.5 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] rounded"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      insertSnippetAtCursor(`[Trang ${splitPageNumber}] `, true);
                      showToast(`Đã chèn mốc [Trang ${splitPageNumber}] vào vị trí con trỏ.`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#38BDF8] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Bookmark className="w-3 h-3" strokeWidth={1.5} />
                    Đánh dấu trang [Trang {splitPageNumber}]
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#161616]/60">
                  {attachedDoc.file_type === 'image' && attachedDoc.file_url ? (
                    <img
                      src={attachedDoc.file_url}
                      alt={attachedDoc.title}
                      className="w-full rounded border border-white/[0.08]"
                    />
                  ) : attachedDoc.file_type === 'pdf' &&
                    attachedDoc.file_url &&
                    attachedDoc.file_url.startsWith('http') &&
                    attachedDoc.file_url.toLowerCase().includes('.pdf') ? (
                    <iframe
                      src={attachedDoc.file_url}
                      title={attachedDoc.title}
                      className="w-full h-72 border border-white/[0.08] rounded bg-[#111111]"
                    />
                  ) : null}

                  {attachedDocChunks.length > 0 ? (
                    attachedDocChunks.map((ch) => (
                      <div
                        key={ch.id}
                        className="bg-[#111111] border border-white/[0.08] rounded p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-[#A1A1AA]">
                          <span>Trang {ch.page_number}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setSplitPageNumber(ch.page_number);
                              insertSnippetAtCursor(`[Trang ${ch.page_number}] `, true);
                            }}
                            className="font-sans text-[#38BDF8] hover:underline cursor-pointer"
                          >
                            + Chèn [Trang {ch.page_number}]
                          </button>
                        </div>
                        <p className="text-xs text-[#FFFFFF] leading-relaxed whitespace-pre-wrap">
                          {ch.content_snippet}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="bg-[#111111] border border-white/[0.08] rounded p-4 text-xs text-[#FFFFFF] leading-relaxed whitespace-pre-wrap">
                      {attachedDoc.content_text || attachedDoc.summary_text}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="p-6 text-xs text-[#A1A1AA] text-center">
                Chưa có tài liệu nào trong không gian này để mở chia đôi màn hình.
              </div>
            )}
          </div>
        ) : (
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#A1A1AA]">
                Danh sách ghi chép ({sortedNotes.length})
              </span>
              <button
                type="button"
                onClick={() => handleNewNote(workspaceType === 'work' ? 'meeting' : 'lecture')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${accentBtn}`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Ghi chép mới
              </button>
            </div>

            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {sortedNotes.length === 0 ? (
                <div className="p-5 text-xs text-[#A1A1AA] text-center">
                  Chưa có ghi chép nào trong không gian này.
                </div>
              ) : (
                sortedNotes.map((note) => {
                  const isActive = activeNote?.id === note.id;
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => {
                        setActiveNoteId(note.id);
                        setSelectedText('');
                        setExtractDraft(null);
                        setSummaryOpen(false);
                      }}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        isActive ? 'bg-[#1C1C1C]/90' : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-[#A1A1AA]">
                        <span>{NOTE_KIND_LABELS[note.note_kind]}</span>
                        <span className="font-mono tabular-nums">
                          {formatVnDateTime(note.updated_at).split(' ')[0]}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-medium text-[#FFFFFF] line-clamp-2">
                        {note.title}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Right Column: Paper Desk Editor + Tactical Tools */}
        <div className={splitScreen ? 'lg:col-span-7 space-y-3' : 'lg:col-span-8 space-y-3'}>
          {feedbackBanner && (
            <div className="px-4 py-2.5 text-xs font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/35 rounded-md">
              {feedbackBanner}
            </div>
          )}

          {!activeNote ? (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-10 text-center space-y-3">
              <FileText className="w-6 h-6 text-[#888888] mx-auto" strokeWidth={1.5} />
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#FFFFFF]">
                  Chưa có bài ghi chép nào trong {space.code}
                </p>
                <p className="text-xs text-[#A1A1AA] max-w-md mx-auto">
                  Tạo bài ghi mới để dùng Split-Screen, Audio Bookmark &amp; lệnh <span className="font-mono text-[#FFFFFF]">/luuy</span>, hoặc dán đề cương qua <span className="font-mono text-[#FFFFFF]">Ctrl + K</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleNewNote(workspaceType === 'work' ? 'meeting' : 'lecture')}
                  className={`px-4 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
                >
                  + Tạo ghi chép đầu tiên
                </button>
                {onOpenCapture && (
                  <button
                    type="button"
                    onClick={onOpenCapture}
                    className="px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded-md cursor-pointer"
                  >
                    Mở Ctrl + K
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md overflow-hidden">
              {/* Tactical Toolbar */}
              <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#161616] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={activeNote.note_kind}
                    onChange={(e) =>
                      onUpdateNote({
                        ...activeNote,
                        note_kind: e.target.value as NoteKind,
                        updated_at: new Date().toISOString(),
                      })
                    }
                    aria-label="Phân loại ghi chép"
                    className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded text-[#FFFFFF]"
                  >
                    {Object.entries(NOTE_KIND_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>

                  {flags.toolSplitScreen && (
                    <button
                      type="button"
                      onClick={() => setSplitScreen((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        splitScreen
                          ? 'bg-[#0099FF] text-white border-[#0099FF]/50'
                          : 'bg-[#111111] text-[#FFFFFF] border-white/[0.08] hover:bg-white/[0.06]'
                      }`}
                    >
                      <Columns2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Chia đôi
                    </button>
                  )}

                  {flags.toolAudioBookmark && (
                    <button
                      type="button"
                      onClick={() => void handleToggleRecording()}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        isRecording
                          ? 'bg-[#B42318] text-white border-red-500/50'
                          : 'bg-[#111111] text-[#FFFFFF] border-white/[0.08] hover:bg-white/[0.06]'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <Square className="w-3 h-3" strokeWidth={1.5} />
                          Dừng ({formatSecondsMmSs(recordingSeconds)})
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Ghi âm mốc
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setTimerOpen((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      timerOpen || timerRunning
                        ? 'bg-[#1C1C1C] text-[#FFFFFF] border-white/[0.14]'
                        : 'bg-[#111111] text-[#FFFFFF] border-white/[0.08] hover:bg-white/[0.06]'
                    }`}
                  >
                    <Timer className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span className="font-mono tabular-nums">
                      {timerRunning ? formatSecondsMmSs(timerRemainingSec) : 'Nhịp độ'}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => insertSnippetAtCursor('/luuy ')}
                    className="px-2 py-1 text-xs font-mono text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
                    title="Chèn lệnh /luuy để trích xuất quy tắc"
                  >
                    +/luuy
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGenerateSummary()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${accentBtn}`}
                  >
                    <Send className="w-3 h-3" strokeWidth={1.5} />
                    Xuất tóm tắt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteNote(activeNote.id);
                      setActiveNoteId('');
                    }}
                    aria-label="Xóa ghi chép này"
                    className="p-1.5 text-[#A1A1AA] hover:text-red-400 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {/* Active Audio Bookmark Recording Bar */}
              {(isRecording || activeBookmarks.length > 0) && (
                <div className="px-4 py-3 border-b border-white/[0.08] bg-[#161616]/90 space-y-2.5">
                  {isRecording && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <span className="font-mono text-xs font-semibold tabular-nums text-red-400 whitespace-nowrap">
                        REC {formatSecondsMmSs(recordingSeconds)}
                      </span>
                      <input
                        type="text"
                        value={bookmarkLabelInput}
                        onChange={(e) => setBookmarkLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddAudioBookmark();
                          }
                        }}
                        placeholder="Ghi chú ngắn cho mốc âm thanh này..."
                        className="flex-1 px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                      />
                      <button
                        type="button"
                        onClick={handleAddAudioBookmark}
                        className="px-3 py-1 text-xs font-medium text-white bg-[#0099FF] hover:bg-[#0088EE] rounded cursor-pointer whitespace-nowrap"
                      >
                        Đánh dấu mốc
                      </button>
                    </div>
                  )}
                  {recorderNote && isRecording && (
                    <div className="text-[11px] text-[#A1A1AA]">{recorderNote}</div>
                  )}

                  {activeBookmarks.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                        <span className="font-medium">
                          Mốc âm thanh đã lưu ({activeBookmarks.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleGenerateSummary()}
                          className="text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          AI tóm tắt các điểm nhấn
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {activeBookmarks.map((bm) => (
                          <span
                            key={bm.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                          >
                            <span className="font-mono tabular-nums text-[#38BDF8] font-medium">
                              {formatSecondsMmSs(bm.timestamp_sec)}
                            </span>
                            <span className="text-[#FFFFFF]">{bm.label}</span>
                            <button
                              type="button"
                              onClick={() => handleDeleteAudioBookmark(bm.id)}
                              aria-label="Xóa mốc âm thanh"
                              className="text-[#A1A1AA] hover:text-red-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" strokeWidth={1.5} />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* One-Tap Session Summary Drawer (Zalo/Slack + Formal Email) */}
              {summaryOpen && (
                <div className="px-5 py-4 border-b border-white/[0.08] bg-[#161616] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center p-0.5 bg-[#1C1C1C] border border-white/[0.08] rounded">
                      <button
                        type="button"
                        onClick={() => setSummaryTab('zalo')}
                        className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                          summaryTab === 'zalo'
                            ? 'bg-[#111111] text-[#FFFFFF]'
                            : 'text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        Tin nhắn Zalo / Slack
                      </button>
                      <button
                        type="button"
                        onClick={() => setSummaryTab('email')}
                        className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                          summaryTab === 'email'
                            ? 'bg-[#111111] text-[#FFFFFF]'
                            : 'text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        Email trang trọng
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {summaryResult && (
                        <button
                          type="button"
                          onClick={handleCopySummary}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
                        >
                          <Copy className="w-3 h-3" strokeWidth={1.5} />
                          {copiedSummary ? 'Đã sao chép' : 'Sao chép'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSummaryOpen(false)}
                        className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  {summaryLoading ? (
                    <div className="py-5 flex items-center justify-center gap-2 text-xs text-[#A1A1AA]">
                      <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      Đang chuẩn hóa bản tóm tắt phiên làm việc...
                    </div>
                  ) : summaryResult ? (
                    <div className="space-y-2.5">
                      {summaryTab === 'zalo' ? (
                        <pre className="bg-[#111111] border border-white/[0.08] rounded p-3.5 text-xs text-[#FFFFFF] whitespace-pre-wrap font-sans leading-relaxed">
                          {summaryResult.zalo_slack_message}
                        </pre>
                      ) : (
                        <div className="bg-[#111111] border border-white/[0.08] rounded p-3.5 space-y-2 text-xs">
                          <div className="pb-2 border-b border-white/[0.08]">
                            <span className="text-[#A1A1AA]">Tiêu đề: </span>
                            <span className="font-semibold text-[#FFFFFF]">
                              {summaryResult.formal_email_subject}
                            </span>
                          </div>
                          <pre className="text-[#FFFFFF] whitespace-pre-wrap font-sans leading-relaxed">
                            {summaryResult.formal_email_body}
                          </pre>
                        </div>
                      )}

                      {summaryResult.audio_highlights.length > 0 && (
                        <div className="bg-[#111111] border border-white/[0.08] rounded p-3 space-y-1 text-xs">
                          <div className="font-semibold text-[#A1A1AA]">
                            Tóm tắt điểm nhấn từ Audio Bookmark:
                          </div>
                          {summaryResult.audio_highlights.map((h, i) => (
                            <div key={i} className="text-[#FFFFFF]">
                              - {h}
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="text-[11px] text-[#A1A1AA]">{summaryResult.engine_note}</div>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Selection Action Bar */}
              {selectedText && !extractDraft && (
                <div className="px-5 py-2.5 border-b border-white/[0.08] bg-[#1C1C1C] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#FFFFFF] truncate max-w-md">
                    Đoạn đang chọn: &ldquo;{selectedText.slice(0, 70)}
                    {selectedText.length > 70 ? '...' : ''}&rdquo;
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openExtractModal('rule', selectedText)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Lưu thành Quy tắc
                    </button>
                    <button
                      type="button"
                      onClick={() => openExtractModal('deliverable', selectedText)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Tạo Đầu việc
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Extract Confirmation Form */}
              {extractDraft && (
                <div className="px-5 py-4 border-b border-white/[0.08] bg-[#161616] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#FFFFFF]">
                      {extractDraft.mode === 'rule'
                        ? 'Trích xuất thành Quy tắc kiểm duyệt (Atomic Rule)'
                        : 'Tạo Đầu việc nộp bài từ ghi chú'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setExtractDraft(null)}
                      className="text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={extractDraft.text}
                    onChange={(e) =>
                      setExtractDraft({ ...extractDraft, text: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-sm bg-[#111111] border border-white/[0.08] rounded focus:outline-none focus:border-[#0099FF]/60"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {extractDraft.mode === 'rule' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={extractDraft.severity}
                          onChange={(e) =>
                            setExtractDraft({
                              ...extractDraft,
                              severity: e.target.value as RuleSeverity,
                            })
                          }
                          className="px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                        >
                          <option value="forbidden">Cấm kỵ</option>
                          <option value="warning">Cảnh báo</option>
                          <option value="tip">Mẹo hay</option>
                        </select>
                        <select
                          value={extractDraft.checkMode}
                          onChange={(e) =>
                            setExtractDraft({
                              ...extractDraft,
                              checkMode: e.target.value as RuleCheckMode,
                            })
                          }
                          className="px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                        >
                          <option value="auto">Kiểm tự động (auto)</option>
                          <option value="manual">Kiểm thủ công (manual)</option>
                        </select>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                        <span>Hạn nộp:</span>
                        <input
                          type="datetime-local"
                          value={extractDraft.dueDate}
                          onChange={(e) =>
                            setExtractDraft({ ...extractDraft, dueDate: e.target.value })
                          }
                          className="px-2 py-1 text-xs font-mono bg-[#111111] border border-white/[0.08] rounded text-[#FFFFFF]"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleConfirmExtract}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
                    >
                      Xác nhận lưu
                    </button>
                  </div>
                </div>
              )}

              {/* Editor Surface */}
              <div className="p-6 space-y-4">
                <input
                  type="text"
                  value={activeNote.title}
                  onChange={(e) =>
                    onUpdateNote({
                      ...activeNote,
                      title: e.target.value,
                      updated_at: new Date().toISOString(),
                    })
                  }
                  placeholder="Tiêu đề ghi chép..."
                  className="w-full text-xl font-semibold text-[#FFFFFF] bg-transparent focus:outline-none border-b border-transparent focus:border-white/[0.16] pb-1"
                />

                <textarea
                  ref={textareaRef}
                  value={activeNote.content_json.body}
                  onChange={(e) =>
                    onUpdateNote({
                      ...activeNote,
                      content_json: { body: e.target.value },
                      updated_at: new Date().toISOString(),
                    })
                  }
                  onSelect={handleSelectionCapture}
                  onMouseUp={handleSelectionCapture}
                  onKeyUp={handleSelectionCapture}
                  rows={15}
                  placeholder="Bắt đầu ghi chép bài học hoặc biên bản họp... Gõ /luuy <nội dung> hoặc bôi đen văn bản để trích xuất ngay thành Quy tắc / Đầu việc."
                  className="w-full text-[15px] leading-7 text-[#FFFFFF] bg-transparent focus:outline-none resize-y placeholder:text-[#5C5A54]/60"
                />
              </div>

              {/* Detected /luuy lines footer */}
              {slashCommandMatches.length > 0 && (
                <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#161616] space-y-2">
                  <div className="text-xs font-semibold text-[#A1A1AA]">
                    Phát hiện lệnh <span className="font-mono text-[#FFFFFF]">/luuy</span> trong bài ghi ({slashCommandMatches.length})
                  </div>
                  {slashCommandMatches.map((m) => (
                    <div
                      key={`${m.lineIndex}-${m.text}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#111111] border border-white/[0.08] rounded px-3 py-2"
                    >
                      <span className="text-xs text-[#FFFFFF] line-clamp-2">{m.text}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openExtractModal('rule', m.text)}
                          className="px-2.5 py-1 text-xs font-medium text-[#38BDF8] hover:bg-white/[0.06] border border-white/[0.08] rounded cursor-pointer whitespace-nowrap"
                        >
                          + Lưu Quy tắc
                        </button>
                        <button
                          type="button"
                          onClick={() => openExtractModal('deliverable', m.text)}
                          className="px-2.5 py-1 text-xs font-medium text-[#FFFFFF] hover:bg-white/[0.06] border border-white/[0.08] rounded cursor-pointer whitespace-nowrap"
                        >
                          + Tạo Đầu việc
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* V2.2: Compact Floating Agenda & Rehearsal Timer (Solid Paper, zero blur) */}
      {timerOpen && (
        <div className="fixed bottom-5 right-5 z-40 w-64 bg-[#111111] border border-white/[0.08] rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
              <Timer className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
              Đồng hồ nhịp độ
            </span>
            <button
              type="button"
              onClick={() => setTimerOpen(false)}
              className="text-[#A1A1AA] hover:text-white cursor-pointer"
              aria-label="Thu gọn đồng hồ"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div
            className={`text-center font-mono text-3xl font-semibold tabular-nums py-1 ${
              timerRemainingSec === 0
                ? 'text-red-400'
                : timerRemainingSec <= 60
                  ? 'text-amber-400'
                  : 'text-[#FFFFFF]'
            }`}
          >
            {formatSecondsMmSs(timerRemainingSec)}
          </div>

          <div className="flex items-center justify-between gap-1 text-xs">
            {[5, 10, 15, 25].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setTimerPreset(mins)}
                className={`flex-1 py-1 font-mono tabular-nums rounded border cursor-pointer ${
                  timerMinutesInput === mins
                    ? 'bg-[#1C1C1C] border-white/[0.14] text-[#FFFFFF] font-semibold'
                    : 'bg-[#161616] border-white/[0.08] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {mins}p
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded cursor-pointer ${accentBtn}`}
            >
              {timerRunning ? (
                <>
                  <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Tạm dừng
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Bắt đầu
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerRemainingSec(timerMinutesInput * 60);
              }}
              aria-label="Đặt lại đồng hồ"
              className="p-1.5 text-[#A1A1AA] hover:text-white bg-[#161616] border border-white/[0.08] rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
