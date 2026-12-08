import { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CalendarPlus,
  FileText,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DocumentItem,
  NoteItem,
  NoteKind,
  RuleCheckMode,
  RuleSeverity,
  Space,
  WorkspaceType,
} from '../types/schema';
import { generateId } from '../services/storage';
import { formatVnDateTime } from '../utils/format';

interface NotesTabProps {
  space: Space;
  workspaceType: WorkspaceType;
  notes: NoteItem[];
  documents: DocumentItem[];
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
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onExtractRule,
  onExtractDeliverable,
}: NotesTabProps) {
  const [activeNoteId, setActiveNoteId] = useState<string>(notes[0]?.id || '');
  const [selectedText, setSelectedText] = useState('');
  const [extractDraft, setExtractDraft] = useState<{
    mode: 'rule' | 'deliverable';
    text: string;
    severity: RuleSeverity;
    checkMode: RuleCheckMode;
    dueDate: string;
  } | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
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
      attached_document_id: null,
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
    if (sel.length >= 5) {
      setSelectedText(sel);
    } else {
      setSelectedText('');
    }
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
        pipeline_stage:
          workspaceType === 'work' ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
        direction: 'mine',
        proof_url: '',
        proof_note: '',
        is_sensitive: workspaceType === 'work',
        created_at: new Date().toISOString(),
      };
      onExtractDeliverable(del);
      showToast('Đã tạo Đầu việc nộp bài mới từ ghi chép.');
    }

    setExtractDraft(null);
    setSelectedText('');
  };

  const insertSnippetAtCursor = (snippet: string) => {
    if (!activeNote) return;
    const el = textareaRef.current;
    const body = activeNote.content_json.body;
    const pos = el ? el.selectionStart : body.length;
    const updatedBody = `${body.slice(0, pos)}${pos > 0 && body[pos - 1] !== '\n' ? '\n' : ''}${snippet}${body.slice(pos)}`;
    onUpdateNote({
      ...activeNote,
      content_json: { body: updatedBody },
      updated_at: new Date().toISOString(),
    });
    window.setTimeout(() => {
      if (el) {
        el.focus();
      }
    }, 30);
  };

  const accentBtn =
    workspaceType === 'work'
      ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
      : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Notes List */}
      <div className="lg:col-span-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#5C5A54]">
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

        <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
          {sortedNotes.length === 0 ? (
            <div className="p-5 text-xs text-[#5C5A54] text-center">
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
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    isActive ? 'bg-[#EFECE6]/85' : 'hover:bg-[#F7F6F2]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5C5A54]">
                    <span>{NOTE_KIND_LABELS[note.note_kind]}</span>
                    <span className="font-mono tabular-nums">
                      {formatVnDateTime(note.updated_at).split(' ')[0]}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-[#1A1A1A] line-clamp-2">
                    {note.title}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: Paper Desk Editor */}
      <div className="lg:col-span-8 space-y-3">
        {feedbackBanner && (
          <div className="px-4 py-2.5 text-xs font-medium text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] rounded-md">
            {feedbackBanner}
          </div>
        )}

        {!activeNote ? (
          <div className="bg-white border border-[#E2DFD7] rounded-md p-10 text-center space-y-3">
            <FileText className="w-6 h-6 text-[#5C5A54] mx-auto" strokeWidth={1.5} />
            <p className="text-sm text-[#5C5A54]">
              Tạo bài ghi chép đầu tiên để bắt đầu viết và trích xuất quy tắc nội dòng.
            </p>
            <button
              type="button"
              onClick={() => handleNewNote(workspaceType === 'work' ? 'meeting' : 'lecture')}
              className={`px-4 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
            >
              Tạo ghi chép mới
            </button>
          </div>
        ) : (
          <div className="bg-white border border-[#E2DFD7] rounded-md overflow-hidden">
            {/* Note Meta Toolbar */}
            <div className="px-5 py-3 border-b border-[#E2DFD7] bg-[#F7F6F2] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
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
                  className="px-2.5 py-1 text-xs bg-white border border-[#E2DFD7] rounded text-[#1A1A1A] focus:outline-none"
                >
                  {Object.entries(NOTE_KIND_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  value={activeNote.attached_document_id || ''}
                  onChange={(e) =>
                    onUpdateNote({
                      ...activeNote,
                      attached_document_id: e.target.value || null,
                      updated_at: new Date().toISOString(),
                    })
                  }
                  aria-label="Tài liệu tham khảo đính kèm"
                  className="px-2.5 py-1 text-xs bg-white border border-[#E2DFD7] rounded text-[#1A1A1A] max-w-[220px] focus:outline-none"
                >
                  <option value="">Không gắn tài liệu tham khảo</option>
                  {documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      Tài liệu: {d.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => insertSnippetAtCursor('/luuy ')}
                  className="px-2.5 py-1 text-xs font-mono text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded hover:bg-[#EFECE6] cursor-pointer"
                  title="Chèn lệnh /luuy để trích xuất quy tắc"
                >
                  + /luuy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteNote(activeNote.id);
                    setActiveNoteId('');
                  }}
                  aria-label="Xóa ghi chép này"
                  className="p-1.5 text-[#5C5A54] hover:text-[#B42318] rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            {/* Selection Action Bar */}
            {selectedText && !extractDraft && (
              <div className="px-5 py-2.5 border-b border-[#E2DFD7] bg-[#EFECE6] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#1A1A1A] truncate max-w-md">
                  Đoạn đang chọn: &ldquo;{selectedText.slice(0, 70)}
                  {selectedText.length > 70 ? '...' : ''}&rdquo;
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openExtractModal('rule', selectedText)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded hover:bg-[#F7F6F2] cursor-pointer"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Lưu thành Quy tắc
                  </button>
                  <button
                    type="button"
                    onClick={() => openExtractModal('deliverable', selectedText)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded hover:bg-[#F7F6F2] cursor-pointer"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Tạo Đầu việc
                  </button>
                </div>
              </div>
            )}

            {/* Inline Extract Confirmation Form */}
            {extractDraft && (
              <div className="px-5 py-4 border-b border-[#E2DFD7] bg-[#F7F6F2] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#1A1A1A]">
                    {extractDraft.mode === 'rule'
                      ? 'Trích xuất thành Quy tắc kiểm duyệt (Atomic Rule)'
                      : 'Tạo Đầu việc nộp bài từ ghi chú'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setExtractDraft(null)}
                    className="text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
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
                  className="w-full px-3 py-1.5 text-sm bg-white border border-[#E2DFD7] rounded focus:outline-none focus:border-[#1E3A5F]"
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
                        className="px-2.5 py-1 text-xs bg-white border border-[#E2DFD7] rounded"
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
                        className="px-2.5 py-1 text-xs bg-white border border-[#E2DFD7] rounded"
                      >
                        <option value="auto">Kiểm tự động (auto)</option>
                        <option value="manual">Kiểm thủ công (manual)</option>
                      </select>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-[#5C5A54]">
                      <span>Hạn nộp:</span>
                      <input
                        type="datetime-local"
                        value={extractDraft.dueDate}
                        onChange={(e) =>
                          setExtractDraft({ ...extractDraft, dueDate: e.target.value })
                        }
                        className="px-2 py-1 text-xs font-mono bg-white border border-[#E2DFD7] rounded text-[#1A1A1A]"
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
                className="w-full text-xl font-semibold text-[#1A1A1A] bg-transparent focus:outline-none border-b border-transparent focus:border-[#E2DFD7] pb-1"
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
                className="w-full text-[15px] leading-7 text-[#1A1A1A] bg-transparent focus:outline-none resize-y placeholder:text-[#5C5A54]/60"
              />
            </div>

            {/* Detected /luuy lines footer */}
            {slashCommandMatches.length > 0 && (
              <div className="px-5 py-3.5 border-t border-[#E2DFD7] bg-[#F7F6F2] space-y-2">
                <div className="text-xs font-semibold text-[#5C5A54]">
                  Phát hiện lệnh <span className="font-mono text-[#1A1A1A]">/luuy</span> trong bài ghi ({slashCommandMatches.length})
                </div>
                {slashCommandMatches.map((m) => (
                  <div
                    key={`${m.lineIndex}-${m.text}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-[#E2DFD7] rounded px-3 py-2"
                  >
                    <span className="text-xs text-[#1A1A1A] line-clamp-2">{m.text}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openExtractModal('rule', m.text)}
                        className="px-2.5 py-1 text-xs font-medium text-[#1E3A5F] hover:bg-[#EFECE6] border border-[#E2DFD7] rounded cursor-pointer whitespace-nowrap"
                      >
                        + Lưu Quy tắc
                      </button>
                      <button
                        type="button"
                        onClick={() => openExtractModal('deliverable', m.text)}
                        className="px-2.5 py-1 text-xs font-medium text-[#1A1A1A] hover:bg-[#EFECE6] border border-[#E2DFD7] rounded cursor-pointer whitespace-nowrap"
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
  );
}
