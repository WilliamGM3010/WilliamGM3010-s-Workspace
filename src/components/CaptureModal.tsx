import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  FileText,
  FolderOpen,
  Inbox,
  Loader2,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DocumentItem,
  NoteItem,
  RuleCheckMode,
  RuleSeverity,
  Space,
  WorkspaceType,
} from '../types/schema';
import {
  runAiCapture,
  type CaptureDeadlineUpdateDraft,
  type CaptureDeliverableDraft,
  type CaptureRuleDraft,
} from '../services/ai';
import { generateId } from '../services/storage';
import {
  formatVnDateTime,
  fromDatetimeLocalValue,
  normalizeVietnamese,
  toDatetimeLocalValue,
} from '../utils/format';

interface CaptureModalProps {
  isOpen: boolean;
  workspaceType: WorkspaceType;
  spaces: Space[];
  deliverables: Deliverable[];
  documents: DocumentItem[];
  notes: NoteItem[];
  onClose: () => void;
  onCommitCapture: (payload: {
    rawText: string;
    rules: AtomicRule[];
    deliverables: Deliverable[];
    deadlineUpdates: Array<{ deliverableId: string; newDueAt: string }>;
    targetSpaceId?: string;
  }) => void;
  onQuickJump: (target: {
    view: 'space' | 'repository' | 'auditor';
    spaceId?: string;
    tab?: 'notes' | 'documents' | 'rules' | 'deliverables';
  }) => void;
}

const SAMPLE_STUDY_ZALO =
  'Cả lớp NCKH301 lưu ý: Bài Báo cáo Phân tích Dữ liệu SPSS nộp hạn cuối Thứ 6 tuần này lúc 23h59 trên LMS. Bắt buộc xuất file PDF và đặt tên đúng cú pháp 21520123_NguyenAn_NCKH301_SPSS.pdf. Cấm tuyệt đối chép bảng kết quả chụp màn hình mờ từ SPSS, phải kẻ lại bảng chuẩn APA và ghi rõ nguồn dưới bảng. Mẹo hay: nên tóm tắt hệ số Cronbach Alpha ngay đầu mục kết quả.';

const SAMPLE_STUDY_EXTENSION =
  'Thông báo môn NCKH301: Thầy Quân vừa đồng ý gia hạn nộp Tiểu luận Cuối kỳ sang Chủ nhật tuần này lúc 22h00 trên cổng LMS để các bạn có thêm thời gian chạy kiểm duyệt trích dẫn APA 7.';

const SAMPLE_WORK_FEEDBACK =
  'Chị Hà vừa nhắn phản hồi dự án Nova Retail (NOVA-Q4): Trước 16h30 ngày mai gửi lại bản Đề xuất Truyền thông Q4 bản v2 qua Email. Lưu ý bắt buộc: luôn ghi đúng tên đối tác "Nova Retail", không được ghi tắt NR; cấm để lộ cột đơn giá gốc trong phụ lục gửi khách hàng. Nhớ kiểm tra danh sách CC email có cả bộ phận Pháp chế trước khi bấm gửi.';

export function CaptureModal({
  isOpen,
  workspaceType,
  spaces,
  deliverables,
  documents,
  notes,
  onClose,
  onCommitCapture,
  onQuickJump,
}: CaptureModalProps) {
  const [mode, setMode] = useState<'capture' | 'search'>('capture');
  const [rawText, setRawText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);

  const [ruleDrafts, setRuleDrafts] = useState<CaptureRuleDraft[]>([]);
  const [deliverableDrafts, setDeliverableDrafts] = useState<CaptureDeliverableDraft[]>([]);
  const [updateDrafts, setUpdateDrafts] = useState<CaptureDeadlineUpdateDraft[]>([]);
  const [hasPreview, setHasPreview] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      if (mode === 'capture') inputRef.current?.focus();
      else searchInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen, mode]);

  const deliverableMap = useMemo(
    () => new Map(deliverables.map((d) => [d.id, d])),
    [deliverables]
  );

  const quickSearchResults = useMemo(() => {
    const q = normalizeVietnamese(searchQuery);
    if (!q) {
      return {
        spaces: spaces.slice(0, 4),
        documents: documents.slice(0, 4),
        notes: notes.slice(0, 3),
      };
    }
    return {
      spaces: spaces.filter((s) =>
        normalizeVietnamese(`${s.code} ${s.name} ${s.semester_or_client}`).includes(q)
      ),
      documents: documents
        .filter((d) =>
          normalizeVietnamese(
            `${d.title} ${d.exam_or_phase_tag} ${d.tags_array.join(' ')} ${d.content_text}`
          ).includes(q)
        )
        .slice(0, 6),
      notes: notes
        .filter((n) =>
          normalizeVietnamese(`${n.title} ${n.content_json.body}`).includes(q)
        )
        .slice(0, 5),
    };
  }, [searchQuery, spaces, documents, notes]);

  const totalSelectedCount = useMemo(() => {
    return (
      ruleDrafts.filter((r) => r.selected).length +
      deliverableDrafts.filter((d) => d.selected).length +
      updateDrafts.filter((u) => u.selected).length
    );
  }, [ruleDrafts, deliverableDrafts, updateDrafts]);

  if (!isOpen) {
    return null;
  }

  const handleAnalyze = async () => {
    if (!rawText.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    setEngineNote(null);

    try {
      const openDeliverables = deliverables.filter(
        (d) =>
          d.pipeline_stage !== 'Đã hoàn thành nộp bài' &&
          d.pipeline_stage !== 'Đã nghiệm thu (Approved)'
      );
      const res = await runAiCapture({
        rawText,
        spaces,
        openDeliverables,
        workspaceType,
      });

      setRuleDrafts(
        (res.extracted_rules || []).map((r) => ({
          ...r,
          id: generateId('draft-rule'),
          selected: true,
        }))
      );
      setDeliverableDrafts(
        (res.new_deliverables || []).map((d) => ({
          ...d,
          id: generateId('draft-del'),
          selected: true,
        }))
      );
      setUpdateDrafts(
        (res.deadline_updates || []).map((u) => ({
          ...u,
          id: generateId('draft-upd'),
          selected: true,
        }))
      );
      setEngineNote(res.engine_note);
      setHasPreview(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi bóc tách dữ liệu.');
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = () => {
    const isWork = workspaceType === 'work';
    const now = new Date().toISOString();

    const newRules: AtomicRule[] = ruleDrafts
      .filter((r) => r.selected && r.content.trim())
      .map((r) => ({
        id: generateId('rule'),
        space_id: r.space_id || spaces[0]?.id || '',
        stakeholder_id: null,
        content: r.content.trim(),
        activity_type: r.activity_type || (isWork ? 'Báo cáo công việc' : 'Tiểu luận'),
        note_type:
          r.severity === 'forbidden'
            ? 'Lỗi trừ điểm'
            : r.severity === 'tip'
              ? 'Mẹo thực thi'
              : 'Bảng kiểm tra',
        severity: r.severity,
        check_mode: r.check_mode,
        scope: r.scope || 'space',
        visibility: 'private',
        created_at: now,
      }));

    const newDeliverables: Deliverable[] = deliverableDrafts
      .filter((d) => d.selected && d.title.trim())
      .map((d) => ({
        id: generateId('del'),
        space_id: d.space_id || spaces[0]?.id || '',
        title: d.title.trim(),
        due_at: d.due_at,
        channel: d.channel || (isWork ? 'Email / Slack' : 'LMS'),
        submission_url: '',
        required_format: d.required_format || '.pdf',
        naming_pattern: d.naming_pattern || '',
        pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
        direction: d.direction || 'mine',
        proof_url: '',
        proof_note: '',
        is_sensitive: isWork,
        created_at: now,
      }));

    const deadlineUpdates = updateDrafts
      .filter((u) => u.selected && u.deliverable_id)
      .map((u) => ({
        deliverableId: u.deliverable_id,
        newDueAt: u.new_due_at,
      }));

    const targetSpaceId =
      newDeliverables[0]?.space_id || newRules[0]?.space_id || undefined;

    onCommitCapture({
      rawText,
      rules: newRules,
      deliverables: newDeliverables,
      deadlineUpdates,
      targetSpaceId,
    });

    setRawText('');
    setHasPreview(false);
    setRuleDrafts([]);
    setDeliverableDrafts([]);
    setUpdateDrafts([]);
    setEngineNote(null);
    onClose();
  };

  const isWork = workspaceType === 'work';
  const accentBtn = isWork
    ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
    : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-10 sm:pt-16 px-4 bg-[#1A1A1A]/25 backdrop-blur-md overflow-y-auto pb-12"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white/95 backdrop-blur-md border border-[#E2DFD7] rounded-lg overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-[#E2DFD7] bg-[#F7F6F2]/90 flex items-center justify-between gap-4">
          <div className="inline-flex items-center p-0.5 bg-[#EFECE6] rounded-md border border-[#E2DFD7]">
            <button
              type="button"
              onClick={() => setMode('capture')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'capture'
                  ? 'bg-white text-[#1A1A1A]'
                  : 'text-[#5C5A54] hover:text-[#1A1A1A]'
              }`}
            >
              <Inbox className="w-3.5 h-3.5" strokeWidth={1.5} />
              Bóc tách AI (Inbox)
            </button>
            <button
              type="button"
              onClick={() => setMode('search')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'search'
                  ? 'bg-white text-[#1A1A1A]'
                  : 'text-[#5C5A54] hover:text-[#1A1A1A]'
              }`}
            >
              <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
              Tìm kiếm nhanh
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs font-mono text-[#5C5A54]">
              Esc để đóng
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại Ctrl+K"
              className="p-1 text-[#5C5A54] hover:text-[#1A1A1A] rounded cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Mode 1: AI Dual Extraction Inbox */}
        {mode === 'capture' && (
          <div className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1A1A1A]">
                  Dán tin nhắn giao bài (Zalo / Slack / Email) hoặc nhận xét sửa bài
                </label>
                <span className="text-xs font-mono text-[#5C5A54]">
                  Múi giờ chuẩn: Asia/Ho_Chi_Minh
                </span>
              </div>

              <textarea
                ref={inputRef}
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Dán nguyên văn tin nhắn tại đây... Hệ thống sẽ tự động tách song song Quy tắc kiểm duyệt (Atomic Rules), Đầu việc kèm ngày giờ cụ thể và phát hiện gia hạn."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-[#1A1A1A] placeholder:text-[#5C5A54]/65 focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />

              {/* Sample One-Click Prompts for Immediate Testing */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#5C5A54]">Thử mẫu nhanh:</span>
                  {workspaceType === 'study' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRawText(SAMPLE_STUDY_ZALO);
                          setHasPreview(false);
                        }}
                        className="text-[#1E3A5F] hover:underline cursor-pointer"
                      >
                        Tin Zalo giao bài NCKH301
                      </button>
                      <span className="text-[#5C5A54]" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setRawText(SAMPLE_STUDY_EXTENSION);
                          setHasPreview(false);
                        }}
                        className="text-[#1E3A5F] hover:underline cursor-pointer"
                      >
                        Thông báo gia hạn hạn nộp
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText(SAMPLE_WORK_FEEDBACK);
                        setHasPreview(false);
                      }}
                      className="text-[#1B4332] hover:underline cursor-pointer"
                    >
                      Feedback khách hàng Nova Retail
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={loading || !rawText.trim()}
                  onClick={handleAnalyze}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap ${accentBtn}`}
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                      Đang bóc tách dữ liệu...
                    </>
                  ) : (
                    <>
                      Phân tích & Bóc tách
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </>
                  )}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="px-4 py-3 text-xs text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-md">
                {errorMsg}
              </div>
            )}

            {/* Preview Card for One-Click Confirmation */}
            {hasPreview && (
              <div className="border-t border-[#E2DFD7] pt-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#1A1A1A]">
                      Thẻ xem trước kết quả bóc tách (chỉnh sửa trực tiếp trước khi lưu)
                    </h3>
                    {engineNote && (
                      <p className="text-xs text-[#5C5A54] mt-0.5">{engineNote}</p>
                    )}
                  </div>
                </div>

                {/* Deadline Updates */}
                {updateDrafts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B54708]">
                      <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Phát hiện Gia hạn hạn chót ({updateDrafts.length})
                    </div>
                    {updateDrafts.map((upd) => {
                      const existing = deliverableMap.get(upd.deliverable_id);
                      return (
                        <div
                          key={upd.id}
                          className="bg-[#FFFAEB] border border-[#E2DFD7] rounded-md p-3.5 space-y-2"
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={upd.selected}
                              onChange={(e) =>
                                setUpdateDrafts((prev) =>
                                  prev.map((x) =>
                                    x.id === upd.id ? { ...x, selected: e.target.checked } : x
                                  )
                                )
                              }
                              className="mt-0.5 accent-[#1E3A5F]"
                            />
                            <div className="flex-1 text-xs space-y-1.5">
                              <div className="font-medium text-[#1A1A1A]">
                                Cập nhật hạn cho: {existing?.title || upd.deliverable_id}
                              </div>
                              <div className="text-[#5C5A54] font-mono tabular-nums">
                                Hạn cũ: {formatVnDateTime(existing?.due_at || upd.old_due_at)}
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[#5C5A54]">Hạn mới:</span>
                                <input
                                  type="datetime-local"
                                  value={toDatetimeLocalValue(upd.new_due_at)}
                                  onChange={(e) =>
                                    setUpdateDrafts((prev) =>
                                      prev.map((x) =>
                                        x.id === upd.id
                                          ? {
                                              ...x,
                                              new_due_at: fromDatetimeLocalValue(e.target.value),
                                            }
                                          : x
                                      )
                                    )
                                  }
                                  className="px-2 py-1 text-xs font-mono bg-white border border-[#E2DFD7] rounded"
                                />
                              </div>
                              {upd.reason && <p className="text-[#5C5A54]">{upd.reason}</p>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Extracted Deliverables */}
                {deliverableDrafts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1A1A1A]">
                      <Calendar className="w-3.5 h-3.5 text-[#5C5A54]" strokeWidth={1.5} />
                      Đầu việc nộp bài / Bàn giao ({deliverableDrafts.length})
                    </div>
                    {deliverableDrafts.map((del) => (
                      <div
                        key={del.id}
                        className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-md p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={del.selected}
                            onChange={(e) =>
                              setDeliverableDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === del.id ? { ...x, selected: e.target.checked } : x
                                )
                              )
                            }
                            className="mt-1 accent-[#1E3A5F]"
                          />
                          <div className="flex-1 space-y-2">
                            <input
                              type="text"
                              value={del.title}
                              onChange={(e) =>
                                setDeliverableDrafts((prev) =>
                                  prev.map((x) =>
                                    x.id === del.id ? { ...x, title: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-sm font-medium bg-white border border-[#E2DFD7] rounded"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <select
                                value={del.space_id}
                                onChange={(e) =>
                                  setDeliverableDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === del.id ? { ...x, space_id: e.target.value } : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs bg-white border border-[#E2DFD7] rounded"
                              >
                                {spaces.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.code} — {s.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="datetime-local"
                                value={toDatetimeLocalValue(del.due_at)}
                                onChange={(e) =>
                                  setDeliverableDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === del.id
                                        ? {
                                            ...x,
                                            due_at: fromDatetimeLocalValue(e.target.value),
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs font-mono bg-white border border-[#E2DFD7] rounded"
                              />
                              <input
                                type="text"
                                value={del.channel}
                                onChange={(e) =>
                                  setDeliverableDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === del.id ? { ...x, channel: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="Kênh nộp"
                                className="px-2 py-1 text-xs bg-white border border-[#E2DFD7] rounded"
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={del.required_format}
                                onChange={(e) =>
                                  setDeliverableDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === del.id
                                        ? { ...x, required_format: e.target.value }
                                        : x
                                    )
                                  )
                                }
                                placeholder="Định dạng (VD: .pdf)"
                                className="px-2 py-1 text-xs font-mono bg-white border border-[#E2DFD7] rounded"
                              />
                              <input
                                type="text"
                                value={del.naming_pattern}
                                onChange={(e) =>
                                  setDeliverableDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === del.id
                                        ? { ...x, naming_pattern: e.target.value }
                                        : x
                                    )
                                  )
                                }
                                placeholder="Regex tên tệp (nếu có)"
                                className="px-2 py-1 text-xs font-mono bg-white border border-[#E2DFD7] rounded"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Extracted Atomic Rules */}
                {ruleDrafts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1A1A1A]">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#5C5A54]" strokeWidth={1.5} />
                      Quy tắc kiểm duyệt nguyên tử ({ruleDrafts.length})
                    </div>
                    {ruleDrafts.map((rule) => (
                      <div
                        key={rule.id}
                        className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-md p-3.5 space-y-2"
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={rule.selected}
                            onChange={(e) =>
                              setRuleDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === rule.id ? { ...x, selected: e.target.checked } : x
                                )
                              )
                            }
                            className="mt-1 accent-[#1E3A5F]"
                          />
                          <div className="flex-1 space-y-2">
                            <input
                              type="text"
                              value={rule.content}
                              onChange={(e) =>
                                setRuleDrafts((prev) =>
                                  prev.map((x) =>
                                    x.id === rule.id ? { ...x, content: e.target.value } : x
                                  )
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-sm bg-white border border-[#E2DFD7] rounded"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <select
                                value={rule.space_id}
                                onChange={(e) =>
                                  setRuleDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === rule.id ? { ...x, space_id: e.target.value } : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs bg-white border border-[#E2DFD7] rounded"
                              >
                                {spaces.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.code} — {s.name}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={rule.severity}
                                onChange={(e) =>
                                  setRuleDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === rule.id
                                        ? { ...x, severity: e.target.value as RuleSeverity }
                                        : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs bg-white border border-[#E2DFD7] rounded"
                              >
                                <option value="forbidden">Cấm kỵ</option>
                                <option value="warning">Cảnh báo</option>
                                <option value="tip">Mẹo hay</option>
                              </select>
                              <select
                                value={rule.check_mode}
                                onChange={(e) =>
                                  setRuleDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === rule.id
                                        ? { ...x, check_mode: e.target.value as RuleCheckMode }
                                        : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs font-mono bg-white border border-[#E2DFD7] rounded"
                              >
                                <option value="auto">auto (kiểm tự động)</option>
                                <option value="manual">manual (kiểm thủ công)</option>
                              </select>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {ruleDrafts.length === 0 &&
                  deliverableDrafts.length === 0 &&
                  updateDrafts.length === 0 && (
                    <p className="text-xs text-[#5C5A54]">
                      Không trích xuất được mục nào từ đoạn văn bản này. Hãy thử bổ sung rõ thời hạn hoặc yêu cầu quy cách.
                    </p>
                  )}

                {/* Commit Footer */}
                <div className="pt-3 border-t border-[#E2DFD7] flex items-center justify-between gap-3">
                  <span className="text-xs text-[#5C5A54] tabular-nums">
                    Đã chọn {totalSelectedCount} mục để lưu vào cơ sở dữ liệu
                  </span>
                  <button
                    type="button"
                    disabled={totalSelectedCount === 0}
                    onClick={handleCommit}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap ${accentBtn}`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Xác nhận & Lưu 1 chạm ({totalSelectedCount})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mode 2: Quick Jump Search */}
        {mode === 'search' && (
          <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#5C5A54] absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh môn học, dự án, tài liệu hoặc ghi chép..."
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#F7F6F2] border border-[#E2DFD7] rounded-md focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />
            </div>

            <div className="space-y-4">
              {quickSearchResults.spaces.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#5C5A54] px-1">
                    {workspaceType === 'work' ? 'Dự án / Khách hàng' : 'Môn học'}
                  </div>
                  <div className="divide-y divide-[#E2DFD7] border border-[#E2DFD7] rounded-md bg-white">
                    {quickSearchResults.spaces.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => {
                          onQuickJump({ view: 'space', spaceId: sp.id, tab: 'notes' });
                          onClose();
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F7F6F2] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2 text-sm text-[#1A1A1A] min-w-0">
                          <FolderOpen className="w-4 h-4 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                          <span className="font-mono text-xs text-[#5C5A54]">{sp.code}</span>
                          <span className="truncate">{sp.name}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {quickSearchResults.documents.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#5C5A54] px-1">Tài liệu</div>
                  <div className="divide-y divide-[#E2DFD7] border border-[#E2DFD7] rounded-md bg-white">
                    {quickSearchResults.documents.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          onQuickJump({ view: 'space', spaceId: doc.space_id, tab: 'documents' });
                          onClose();
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F7F6F2] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2 text-sm text-[#1A1A1A] min-w-0">
                          <FileText className="w-4 h-4 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                          <span className="truncate">{doc.title}</span>
                        </span>
                        <span className="text-xs text-[#5C5A54] whitespace-nowrap">
                          {doc.exam_or_phase_tag}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {quickSearchResults.notes.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#5C5A54] px-1">Ghi chép</div>
                  <div className="divide-y divide-[#E2DFD7] border border-[#E2DFD7] rounded-md bg-white">
                    {quickSearchResults.notes.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          onQuickJump({ view: 'space', spaceId: n.space_id, tab: 'notes' });
                          onClose();
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F7F6F2] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="text-sm text-[#1A1A1A] truncate">{n.title}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
