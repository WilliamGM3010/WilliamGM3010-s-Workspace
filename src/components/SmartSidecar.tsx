import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  Timer,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditItem,
  AuditSession,
  Deliverable,
  DocumentChunk,
  DocumentFileType,
  DocumentItem,
  Space,
  Stakeholder,
  StudyPack,
  WorkspaceType,
} from '../types/schema';
import type { SpaceTabKey } from './SpaceWorkspace';
import {
  formatVnDateShort,
  formatVnDateTime,
  getAuditStatusMeta,
  getDeadlineUrgency,
  getSeverityMeta,
  highlightMatchedSegments,
  isDeliverableDone,
} from '../utils/format';

export type SidecarMainView = 'today' | 'repository' | 'auditor' | 'space' | 'contacts';

interface SmartSidecarProps {
  desktopOpen: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  workspaceType: WorkspaceType;
  activeView: SidecarMainView;
  activeSpaceTab: SpaceTabKey;
  currentSpace: Space | null;
  currentStakeholder: Stakeholder | null;
  spaces: Space[];
  allSpaces: Space[];
  stakeholders: Stakeholder[];
  rules: AtomicRule[];
  spaceRules: AtomicRule[];
  deliverables: Deliverable[];
  spaceDeliverables: Deliverable[];
  auditSessions: AuditSession[];
  auditItems: AuditItem[];
  studyPacks: StudyPack[];
  selectedDoc: DocumentItem | null;
  selectedDocHighlightPage: number | null;
  selectedDocQuery: string;
  documentChunks: DocumentChunk[];
  selectedAuditDeliverableId: string | null;
  privacyMode: boolean;
  onSelectAuditDeliverableId: (deliverableId: string) => void;
  onClearSelectedDoc: () => void;
  onDeleteDocument: (docId: string) => void;
  onSendDocToAuditor: (doc: DocumentItem) => void;
  onInsertRuleToNote: (ruleText: string) => void;
  onOpenNotesTimer: () => void;
  onToggleManualCheck: (sessionId: string, ruleId: string) => void;
  onOpenAuditor: (deliverableId?: string, prefillDoc?: DocumentItem, recheckSessionId?: string | null) => void;
  onSelectSpace: (spaceId: string, tab?: SpaceTabKey) => void;
  onOpenCapture: () => void;
}

const FILE_TYPE_LABELS: Record<DocumentFileType, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  image: 'Ảnh',
  link: 'Liên kết',
  txt: 'Văn bản',
};

function HighlightSnippet({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => highlightMatchedSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="bg-[#E8E2D2] text-[#18181B] font-semibold px-0.5 rounded-[2px]"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </>
  );
}

export function SmartSidecar({
  desktopOpen,
  mobileOpen,
  onCloseMobile,
  workspaceType,
  activeView,
  activeSpaceTab,
  currentSpace,
  currentStakeholder,
  spaces,
  allSpaces,
  stakeholders,
  rules,
  spaceRules,
  deliverables,
  spaceDeliverables,
  auditSessions,
  auditItems,
  studyPacks,
  selectedDoc,
  selectedDocHighlightPage,
  selectedDocQuery,
  documentChunks,
  selectedAuditDeliverableId,
  privacyMode,
  onSelectAuditDeliverableId,
  onClearSelectedDoc,
  onDeleteDocument,
  onSendDocToAuditor,
  onInsertRuleToNote,
  onOpenNotesTimer,
  onToggleManualCheck,
  onOpenAuditor,
  onSelectSpace,
  onOpenCapture,
}: SmartSidecarProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);
  const [insertedRuleId, setInsertedRuleId] = useState<string | null>(null);
  const matchedChunkRef = useRef<HTMLDivElement | null>(null);

  const isWork = workspaceType === 'work';
  const accentBg = isWork
    ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
    : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';
  const accentText = isWork ? 'text-[#1B4332]' : 'text-[#1E3A5F]';
  const accentBorder = isWork ? 'border-[#1B4332]' : 'border-[#1E3A5F]';

  const allSpaceMap = useMemo(() => new Map(allSpaces.map((s) => [s.id, s])), [allSpaces]);
  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);

  // Document chunks for selected document preview
  const selectedDocChunks = useMemo(() => {
    if (!selectedDoc) return [];
    return documentChunks
      .filter((c) => c.document_id === selectedDoc.id)
      .sort((a, b) => a.page_number - b.page_number);
  }, [documentChunks, selectedDoc]);

  // Auto-scroll to matched page chunk when previewing document
  useEffect(() => {
    if (!selectedDoc || selectedDocHighlightPage === null) return;
    const timer = window.setTimeout(() => {
      matchedChunkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [selectedDoc, selectedDocHighlightPage]);

  // Sorted space rules for Notes sidecar (forbidden -> warning -> tip)
  const prioritizedSpaceRules = useMemo(() => {
    const order = { forbidden: 0, warning: 1, tip: 2 };
    return [...spaceRules].sort((a, b) => order[a.severity] - order[b.severity]);
  }, [spaceRules]);

  // Upcoming open deliverables for current space
  const upcomingSpaceDeliverables = useMemo(() => {
    return [...spaceDeliverables]
      .filter((d) => !isDeliverableDone(d.pipeline_stage))
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 4);
  }, [spaceDeliverables]);

  // Active deliverable for Audit Inspector in Deliverables tab
  const inspectedDeliverable = useMemo(() => {
    if (spaceDeliverables.length === 0) return null;
    if (selectedAuditDeliverableId) {
      const exact = spaceDeliverables.find((d) => d.id === selectedAuditDeliverableId);
      if (exact) return exact;
    }
    const withAudit = spaceDeliverables.find((d) =>
      auditSessions.some((s) => s.deliverable_id === d.id)
    );
    return withAudit || spaceDeliverables[0];
  }, [spaceDeliverables, selectedAuditDeliverableId, auditSessions]);

  const inspectedAuditSession = useMemo(() => {
    if (!inspectedDeliverable) return null;
    return (
      auditSessions
        .filter((s) => s.deliverable_id === inspectedDeliverable.id)
        .sort((a, b) => b.version_number - a.version_number)[0] || null
    );
  }, [inspectedDeliverable, auditSessions]);

  const inspectedAuditItems = useMemo(() => {
    if (!inspectedAuditSession) return [];
    const weight = { fail: 0, warning: 1, pass: 2 };
    return auditItems
      .filter((it) => it.session_id === inspectedAuditSession.id)
      .sort((a, b) => weight[a.status] - weight[b.status]);
  }, [inspectedAuditSession, auditItems]);

  const inspectedManualRules = useMemo(() => {
    if (!inspectedAuditSession) return [];
    return inspectedAuditSession.manual_rule_ids
      .map((id) => ruleMap.get(id))
      .filter((r): r is AtomicRule => Boolean(r));
  }, [inspectedAuditSession, ruleMap]);

  // Urgent deliverables in next 48h for Today / general sidecar
  const urgentWorkspaceDeliverables = useMemo(() => {
    const now = Date.now();
    return [...deliverables]
      .filter((d) => !isDeliverableDone(d.pipeline_stage))
      .filter((d) => (new Date(d.due_at).getTime() - now) / (1000 * 60 * 60) <= 48)
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 5);
  }, [deliverables]);

  const handleCopyDoc = (doc: DocumentItem) => {
    navigator.clipboard?.writeText(doc.content_text || doc.file_url || doc.title);
    setCopiedDocId(doc.id);
    window.setTimeout(() => setCopiedDocId(null), 1600);
  };

  const handleInsertRule = (rule: AtomicRule) => {
    onInsertRuleToNote(rule.content);
    setInsertedRuleId(rule.id);
    window.setTimeout(() => {
      setInsertedRuleId((curr) => (curr === rule.id ? null : curr));
    }, 1500);
  };

  const isDocPreviewMode =
    Boolean(selectedDoc) &&
    (activeView === 'repository' ||
      (activeView === 'space' && activeSpaceTab === 'documents'));

  const headerTitle = useMemo(() => {
    if (isDocPreviewMode) return 'XEM TRƯỚC TÀI LIỆU';
    if (activeView === 'space') {
      if (activeSpaceTab === 'notes') return 'QUY TẮC & TÁC CHIẾN';
      if (activeSpaceTab === 'documents') return 'XEM TRƯỚC & TRÍCH ĐOẠN';
      if (activeSpaceTab === 'rules') return 'PHÂN TẦNG QUY TẮC';
      if (activeSpaceTab === 'deliverables') return 'CHI TIẾT AI KIỂM DUYỆT';
    }
    if (activeView === 'repository') return 'BỘ ÔN TẬP & XEM TRƯỚC';
    if (activeView === 'auditor') return 'QUY TẮC ĐỐI CHIẾU';
    if (activeView === 'contacts') return 'QUY ƯỚC LIÊN HỆ';
    return 'NGỮ CẢNH HÔM NAY';
  }, [isDocPreviewMode, activeView, activeSpaceTab]);

  const renderBody = () => {
    // 1. Live Document Preview & Matched Snippet Mode
    if (isDocPreviewMode && selectedDoc) {
      const docSpace = allSpaceMap.get(selectedDoc.space_id);
      const shouldBlur =
        privacyMode && (selectedDoc.is_sensitive || docSpace?.is_sensitive || isWork);

      return (
        <div className="flex flex-col h-full">
          <div className="px-4 py-3 border-b border-[#E2DFD7] bg-white space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#8A857C]">
                <span className="font-semibold text-[#18181B]">{docSpace?.code || 'DOC'}</span>
                <span aria-hidden="true">·</span>
                <span>{FILE_TYPE_LABELS[selectedDoc.file_type]}</span>
                {selectedDocHighlightPage !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${accentText} tabular-nums`}>
                      Trang {selectedDocHighlightPage}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={onClearSelectedDoc}
                aria-label="Đóng xem trước tài liệu"
                className="p-1 text-[#8A857C] hover:text-[#18181B] rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
            <h3 className={`text-sm font-semibold text-[#18181B] leading-snug ${shouldBlur ? 'privacy-blur' : ''}`}>
              {selectedDoc.title}
            </h3>
            <div className="text-[11px] text-[#57534E] font-mono tabular-nums">
              {selectedDoc.exam_or_phase_tag} · {formatVnDateShort(selectedDoc.created_at)}
            </div>
          </div>

          <div className={`flex-1 overflow-y-auto px-4 py-4 space-y-3 ${shouldBlur ? 'privacy-blur' : ''}`}>
            {selectedDoc.file_type === 'image' && selectedDoc.file_url && (
              <img
                src={selectedDoc.file_url}
                alt={selectedDoc.title}
                className="w-full rounded border border-[#E2DFD7] bg-white"
              />
            )}
            {selectedDoc.file_type === 'pdf' &&
              selectedDoc.file_url &&
              selectedDoc.file_url.startsWith('http') &&
              selectedDoc.file_url.toLowerCase().includes('.pdf') && (
                <iframe
                  src={selectedDoc.file_url}
                  title={selectedDoc.title}
                  className="w-full h-56 border border-[#E2DFD7] rounded bg-white"
                />
              )}

            {selectedDocChunks.length > 0 ? (
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                  Trích đoạn đã lập chỉ mục ({selectedDocChunks.length})
                </div>
                {selectedDocChunks.map((chunk) => {
                  const isMatched =
                    selectedDocHighlightPage !== null &&
                    chunk.page_number === selectedDocHighlightPage;
                  return (
                    <div
                      key={chunk.id}
                      ref={isMatched ? matchedChunkRef : null}
                      className={`rounded-md p-3 text-xs leading-relaxed border bg-white ${
                        isMatched ? accentBorder : 'border-[#E2DFD7]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#8A857C] mb-1">
                        <span className={isMatched ? 'font-semibold text-[#18181B]' : ''}>
                          Trang {chunk.page_number}
                        </span>
                        {isMatched && (
                          <span className={`font-sans font-medium ${accentText}`}>
                            Khớp truy vấn
                          </span>
                        )}
                      </div>
                      <p className="text-[#18181B] whitespace-pre-wrap">
                        {selectedDocQuery.trim() ? (
                          <HighlightSnippet
                            text={chunk.content_snippet}
                            query={selectedDocQuery}
                          />
                        ) : (
                          chunk.content_snippet
                        )}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-[#E2DFD7] rounded-md p-3.5 text-xs text-[#18181B] leading-relaxed whitespace-pre-wrap">
                {selectedDocQuery.trim() ? (
                  <HighlightSnippet
                    text={selectedDoc.content_text || selectedDoc.summary_text}
                    query={selectedDocQuery}
                  />
                ) : (
                  selectedDoc.content_text || selectedDoc.summary_text
                )}
              </div>
            )}
          </div>

          <div className="px-4 py-3 border-t border-[#E2DFD7] bg-[#F0EEE8] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleCopyDoc(selectedDoc)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#18181B] bg-white border border-[#E2DFD7] rounded hover:bg-[#F7F6F2] cursor-pointer"
              >
                <Copy className="w-3 h-3" strokeWidth={1.5} />
                {copiedDocId === selectedDoc.id ? 'Đã chép' : 'Chép'}
              </button>
              {selectedDoc.file_url && (
                <a
                  href={selectedDoc.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#18181B] bg-white border border-[#E2DFD7] rounded hover:bg-[#F7F6F2]"
                >
                  <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                  Mở nguồn
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  onSendDocToAuditor(selectedDoc);
                  onCloseMobile();
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded cursor-pointer ${accentBg}`}
              >
                <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
                Kiểm duyệt
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onDeleteDocument(selectedDoc.id);
                onClearSelectedDoc();
              }}
              aria-label="Xóa tài liệu"
              className="p-1.5 text-[#8A857C] hover:text-[#B42318] rounded cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      );
    }

    // 2. Space -> Notes Tab: Critical Rules & Tips + Insert into Note + Timer Launch + Upcoming Deadlines
    if (activeView === 'space' && activeSpaceTab === 'notes' && currentSpace) {
      return (
        <div className="p-4 space-y-5">
          {/* Quick Tactical Launch */}
          <div className="bg-white border border-[#E2DFD7] rounded-md p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                Đồng hồ phiên tác chiến
              </div>
              <p className="text-xs text-[#57534E] mt-0.5">
                Kiểm soát nhịp họp hoặc tập dượt thuyết trình.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenNotesTimer();
                onCloseMobile();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#18181B] bg-[#F7F6F2] hover:bg-[#E2DFD7]/60 border border-[#E2DFD7] rounded whitespace-nowrap cursor-pointer shrink-0"
            >
              <Timer className="w-3.5 h-3.5 text-[#57534E]" strokeWidth={1.5} />
              Mở Timer
            </button>
          </div>

          {/* Critical Rules & Tips with 1-click insert */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                Quy tắc quan trọng ({prioritizedSpaceRules.length})
              </span>
              <button
                type="button"
                onClick={() => onSelectSpace(currentSpace.id, 'rules')}
                className={`text-[11px] font-medium hover:underline cursor-pointer ${accentText}`}
              >
                Xem toàn bộ
              </button>
            </div>

            {prioritizedSpaceRules.length === 0 ? (
              <div className="bg-white border border-[#E2DFD7] rounded-md p-3.5 text-xs text-[#57534E] space-y-2">
                <p>Chưa có quy tắc nào cho {currentSpace.code}.</p>
                <button
                  type="button"
                  onClick={onOpenCapture}
                  className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                >
                  + Nạp qua Ctrl + K
                </button>
              </div>
            ) : (
              <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                {prioritizedSpaceRules.slice(0, 6).map((rule) => {
                  const meta = getSeverityMeta(rule.severity);
                  const justInserted = insertedRuleId === rule.id;
                  return (
                    <div key={rule.id} className="p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={meta.textClass}>{meta.label}</span>
                        <span className="font-mono text-[#8A857C]">{rule.check_mode}</span>
                      </div>
                      <p className="text-xs text-[#18181B] leading-relaxed">{rule.content}</p>
                      <button
                        type="button"
                        onClick={() => handleInsertRule(rule)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#57534E] hover:text-[#18181B] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" strokeWidth={1.5} />
                        {justInserted ? 'Đã chèn vào bài ghi' : 'Chèn vào ghi chú'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Deadlines in Space */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                Hạn nộp sắp tới ({upcomingSpaceDeliverables.length})
              </span>
            </div>
            {upcomingSpaceDeliverables.length === 0 ? (
              <div className="bg-white border border-[#E2DFD7] rounded-md p-3.5 text-xs text-[#57534E]">
                Không còn hạn nộp mở trong không gian này.
              </div>
            ) : (
              <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                {upcomingSpaceDeliverables.map((del) => {
                  const urgency = getDeadlineUrgency(del.due_at, false);
                  return (
                    <div key={del.id} className="p-3 space-y-1">
                      <div className="text-xs font-medium text-[#18181B] line-clamp-2">
                        {del.title}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className="text-[#57534E]">{formatVnDateTime(del.due_at)}</span>
                        <span
                          className={
                            urgency.tone === 'error'
                              ? 'text-[#B42318] font-medium'
                              : urgency.tone === 'warning'
                                ? 'text-[#B54708] font-medium'
                                : 'text-[#8A857C]'
                          }
                        >
                          {urgency.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    // 3. Space -> Deliverables Tab: Detailed AI Audit Report Inspector + Checklist + Version Re-check
    if (activeView === 'space' && activeSpaceTab === 'deliverables' && currentSpace) {
      if (!inspectedDeliverable) {
        return (
          <div className="p-4">
            <div className="bg-white border border-[#E2DFD7] rounded-md p-4 text-xs text-[#57534E] space-y-2.5">
              <p>Chưa có đầu việc nộp bài nào để hiển thị báo cáo AI Kiểm duyệt.</p>
              <button
                type="button"
                onClick={onOpenCapture}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${accentBg}`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Nạp đề cương bằng Ctrl + K
              </button>
            </div>
          </div>
        );
      }

      const failCount = inspectedAuditItems.filter((i) => i.status === 'fail').length;
      const warnCount = inspectedAuditItems.filter((i) => i.status === 'warning').length;
      const passCount = inspectedAuditItems.filter((i) => i.status === 'pass').length;

      return (
        <div className="p-4 space-y-4">
          {/* Deliverable selector inside sidecar */}
          {spaceDeliverables.length > 1 && (
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                Đầu việc đang xem báo cáo
              </label>
              <select
                value={inspectedDeliverable.id}
                onChange={(e) => onSelectAuditDeliverableId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2DFD7] rounded text-[#18181B]"
              >
                {spaceDeliverables.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {inspectedAuditSession ? (
            <>
              {/* Readiness Score Sheet */}
              <div className="bg-white border border-[#E2DFD7] rounded-md p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[#8A857C] tabular-nums">
                      Phiên bản v{inspectedAuditSession.version_number} ·{' '}
                      {formatVnDateShort(inspectedAuditSession.created_at)}
                    </div>
                    <div className="text-xs font-semibold text-[#18181B] mt-0.5 line-clamp-2">
                      {inspectedDeliverable.title}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-2xl font-semibold font-mono tabular-nums leading-none ${
                        inspectedAuditSession.readiness_score >= 80
                          ? 'text-[#166534]'
                          : inspectedAuditSession.readiness_score >= 55
                            ? 'text-[#B54708]'
                            : 'text-[#B42318]'
                      }`}
                    >
                      {inspectedAuditSession.readiness_score}%
                    </div>
                    <div className="text-[10px] uppercase tracking-[0.06em] text-[#8A857C] mt-1">
                      Độ sẵn sàng
                    </div>
                  </div>
                </div>

                {/* Crisp 1px-track progress bar */}
                <div className="w-full h-1.5 bg-[#F0EEE8] rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      inspectedAuditSession.readiness_score >= 80
                        ? 'bg-[#166534]'
                        : inspectedAuditSession.readiness_score >= 55
                          ? 'bg-[#B54708]'
                          : 'bg-[#B42318]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, inspectedAuditSession.readiness_score))}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[#E2DFD7]">
                  <span className="text-[#B42318]">{failCount} vi phạm</span>
                  <span className="text-[#B54708]">{warnCount} cảnh báo</span>
                  <span className="text-[#166534]">{passCount} đạt</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onOpenAuditor(inspectedDeliverable.id, undefined, inspectedAuditSession.id);
                    onCloseMobile();
                  }}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${accentBg}`}
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Version Re-check (v{inspectedAuditSession.version_number + 1})
                </button>
              </div>

              {/* Evidence-based Findings */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                  Chi tiết rà soát theo chứng cứ ({inspectedAuditItems.length})
                </div>
                <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                  {inspectedAuditItems.map((item) => {
                    const st = getAuditStatusMeta(item.status);
                    const StatusIcon =
                      item.status === 'fail'
                        ? XCircle
                        : item.status === 'warning'
                          ? AlertTriangle
                          : CheckCircle2;
                    return (
                      <div key={item.id} className="p-3 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center gap-1 font-medium ${st.textClass}`}>
                            <StatusIcon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                            {st.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#8A857C] truncate">
                            {item.location}
                          </span>
                        </div>
                        <div className="font-medium text-[#18181B] leading-snug">
                          {item.rule_content}
                        </div>
                        {item.evidence_quote && (
                          <div className="text-[11px] text-[#57534E] bg-[#F7F6F2] border border-[#E2DFD7] rounded px-2.5 py-1.5 font-mono leading-relaxed">
                            &ldquo;{item.evidence_quote}&rdquo;
                          </div>
                        )}
                        {item.fix_suggestion && item.status !== 'pass' && (
                          <p className="text-[11px] text-[#57534E] leading-relaxed">
                            <span className="font-medium text-[#18181B]">Khắc phục: </span>
                            {item.fix_suggestion}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Manual Quick Checklist */}
              {inspectedManualRules.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                      <ClipboardList className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Checklist thực địa
                    </span>
                    <span className="font-mono tabular-nums text-[#57534E]">
                      {inspectedAuditSession.manual_checked_ids.length}/{inspectedManualRules.length}
                    </span>
                  </div>
                  <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                    {inspectedManualRules.map((rule) => {
                      const checked = inspectedAuditSession.manual_checked_ids.includes(rule.id);
                      return (
                        <label
                          key={rule.id}
                          className="flex items-start gap-2.5 p-3 text-xs cursor-pointer hover:bg-[#F7F6F2]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              onToggleManualCheck(inspectedAuditSession.id, rule.id)
                            }
                            className="mt-0.5 accent-[#1E3A5F] shrink-0"
                          />
                          <span
                            className={
                              checked
                                ? 'line-through text-[#8A857C]'
                                : 'text-[#18181B] leading-relaxed'
                            }
                          >
                            {rule.content}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="bg-white border border-[#E2DFD7] rounded-md p-4 space-y-3 text-xs">
              <div className="font-semibold text-[#18181B]">{inspectedDeliverable.title}</div>
              <p className="text-[#57534E] leading-relaxed">
                Đầu việc này chưa có phiên AI Kiểm duyệt nào. Tải bản nháp hoặc ảnh slide để chấm tự động theo{' '}
                <span className="font-mono font-medium text-[#18181B]">{spaceRules.length}</span> quy tắc của {currentSpace.code}.
              </p>
              <button
                type="button"
                onClick={() => {
                  onOpenAuditor(inspectedDeliverable.id);
                  onCloseMobile();
                }}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBg}`}
              >
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                Chạy AI Kiểm duyệt (v1)
              </button>
            </div>
          )}
        </div>
      );
    }

    // 4. Space -> Documents Tab (when no document selected yet) OR Repository View
    if (
      activeView === 'repository' ||
      (activeView === 'space' && activeSpaceTab === 'documents')
    ) {
      return (
        <div className="p-4 space-y-4">
          <div className="bg-white border border-[#E2DFD7] rounded-md p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#18181B]">
              <FileText className="w-4 h-4 text-[#57534E]" strokeWidth={1.5} />
              Xem trước tại chỗ
            </div>
            <p className="text-[#57534E] leading-relaxed">
              Nhấp vào bất kỳ tài liệu nào ở khung giữa để mở nội dung, ảnh chụp hoặc trích đoạn khớp số trang ngay tại ngăn này mà không cần tải về.
            </p>
          </div>

          {studyPacks.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                {isWork ? 'Bộ hồ sơ đã gom' : 'Bộ ôn tập (Study Packs)'} ({studyPacks.length})
              </div>
              <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
                {studyPacks.slice(0, 5).map((pack) => (
                  <div key={pack.id} className="p-3 space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[#18181B]">
                      <Layers className="w-3.5 h-3.5 text-[#8A857C] shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{pack.title}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#8A857C] tabular-nums pl-5">
                      {pack.source_document_ids.length} tài liệu · {formatVnDateShort(pack.created_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    // 5. Space -> Rules Tab: Rule Hierarchy & Stakeholder Context
    if (activeView === 'space' && activeSpaceTab === 'rules' && currentSpace) {
      const forbiddenCount = spaceRules.filter((r) => r.severity === 'forbidden').length;
      const warningCount = spaceRules.filter((r) => r.severity === 'warning').length;
      const tipCount = spaceRules.filter((r) => r.severity === 'tip').length;
      return (
        <div className="p-4 space-y-4">
          <div className="bg-white border border-[#E2DFD7] rounded-md p-4 space-y-3 text-xs">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
              Cơ cấu quy tắc {currentSpace.code}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center border-y border-[#E2DFD7] py-2.5 font-mono tabular-nums">
              <div>
                <div className="text-base font-semibold text-[#B42318]">{forbiddenCount}</div>
                <div className="text-[10px] font-sans text-[#8A857C]">Cấm kỵ</div>
              </div>
              <div className="border-x border-[#E2DFD7]">
                <div className="text-base font-semibold text-[#B54708]">{warningCount}</div>
                <div className="text-[10px] font-sans text-[#8A857C]">Cảnh báo</div>
              </div>
              <div>
                <div className="text-base font-semibold text-[#166534]">{tipCount}</div>
                <div className="text-[10px] font-sans text-[#8A857C]">Mẹo hay</div>
              </div>
            </div>
            <div className="space-y-1.5 text-[#57534E] leading-relaxed">
              <div className="font-semibold text-[#18181B]">Phân tầng ưu tiên khi xung đột:</div>
              <p>1. Quy tắc riêng bài nộp / Feedback trực tiếp</p>
              <p>2. Quy tắc cấp {isWork ? 'Dự án / Khách hàng' : 'Môn học'}</p>
              <p>3. Quy tắc chung theo loại hoạt động</p>
            </div>
          </div>

          {currentStakeholder && (
            <div
              className={`bg-white border border-[#E2DFD7] rounded-md p-4 space-y-1.5 text-xs ${
                privacyMode && isWork ? 'privacy-blur' : ''
              }`}
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
                <User className="w-3.5 h-3.5" strokeWidth={1.5} />
                Quy ước người phụ trách
              </div>
              <div className="font-semibold text-[#18181B]">{currentStakeholder.name}</div>
              <div className="font-mono text-[11px] text-[#57534E]">
                {currentStakeholder.contact_info}
              </div>
              {currentStakeholder.unspoken_rules_text && (
                <p className="text-[#18181B] leading-relaxed pt-1.5 border-t border-[#E2DFD7]">
                  {currentStakeholder.unspoken_rules_text}
                </p>
              )}
            </div>
          )}
        </div>
      );
    }

    // 6. Default / Today / Contacts / Auditor contextual summary
    return (
      <div className="p-4 space-y-5">
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
            Tiêu điểm 48 giờ tới ({urgentWorkspaceDeliverables.length})
          </div>
          {urgentWorkspaceDeliverables.length === 0 ? (
            <div className="bg-white border border-[#E2DFD7] rounded-md p-3.5 text-xs text-[#57534E]">
              Không có đầu việc nào đến hạn trong 48 giờ tới.
            </div>
          ) : (
            <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
              {urgentWorkspaceDeliverables.map((del) => {
                const sp = allSpaceMap.get(del.space_id);
                const urgency = getDeadlineUrgency(del.due_at, false);
                const shouldBlur = privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
                return (
                  <button
                    key={del.id}
                    type="button"
                    onClick={() => {
                      onSelectSpace(del.space_id, 'deliverables');
                      onSelectAuditDeliverableId(del.id);
                      onCloseMobile();
                    }}
                    className="w-full text-left p-3 hover:bg-[#F7F6F2] transition-colors space-y-1 cursor-pointer"
                  >
                    <div className={`space-y-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className="text-[#57534E] font-medium">{sp?.code || 'TASK'}</span>
                        <span
                          className={
                            urgency.tone === 'error'
                              ? 'text-[#B42318] font-medium'
                              : 'text-[#B54708] font-medium'
                          }
                        >
                          {urgency.label}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-[#18181B] line-clamp-2">
                        {del.title}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-mono text-[#8A857C] tabular-nums">
                        <Clock className="w-3 h-3" strokeWidth={1.5} />
                        {formatVnDateTime(del.due_at)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {stakeholders.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
              Quy ước liên hệ nhanh ({stakeholders.length})
            </div>
            <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
              {stakeholders.slice(0, 3).map((st) => {
                const linked = spaces.filter((s) => s.stakeholder_id === st.id);
                return (
                  <div
                    key={st.id}
                    className={`p-3 space-y-1 text-xs ${privacyMode && isWork ? 'privacy-blur' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#18181B] truncate">{st.name}</span>
                      {linked.length > 0 && (
                        <span className="font-mono text-[11px] text-[#8A857C] shrink-0">
                          {linked.map((s) => s.code).join(', ')}
                        </span>
                      )}
                    </div>
                    {st.unspoken_rules_text && (
                      <p className="text-[11px] text-[#57534E] leading-relaxed line-clamp-3">
                        {st.unspoken_rules_text}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="bg-white border border-[#E2DFD7] rounded-md p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-[#18181B]">Phím tắt điều phối</div>
          <div className="space-y-1 text-[11px] text-[#57534E]">
            <div className="flex items-center justify-between">
              <span>Mở AI Inbox / Tìm kiếm</span>
              <span className="font-mono text-[#18181B]">Ctrl + K</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Đổi Tìm kiếm / Bóc tách</span>
              <span className="font-mono text-[#18181B]">Tab</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Bật / tắt Focus Mode</span>
              <span className="font-mono text-[#18181B]">Ctrl + \</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenCapture();
              onCloseMobile();
            }}
            className="w-full mt-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#18181B] bg-[#F7F6F2] hover:bg-[#E2DFD7]/60 border border-[#E2DFD7] rounded cursor-pointer"
          >
            Mở Omni-Bar ngay
            <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    );
  };

  const panelFrame = (isMobileSheet: boolean) => (
    <div className="h-full flex flex-col bg-[#F0EEE8]">
      <div className="h-11 px-4 border-b border-[#E2DFD7] flex items-center justify-between shrink-0">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8A857C]">
          {headerTitle}
        </span>
        {isMobileSheet && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Đóng ngăn phụ"
            className="p-1 text-[#57534E] hover:text-[#18181B] rounded cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">{renderBody()}</div>
    </div>
  );

  return (
    <>
      {/* Desktop Smart Right Sidecar (w-[340px], Layer 1 #F0EEE8) */}
      {desktopOpen && (
        <aside className="hidden xl:flex flex-col w-[340px] shrink-0 h-full border-l border-[#E2DFD7] bg-[#F0EEE8]">
          {panelFrame(false)}
        </aside>
      )}

      {/* Mobile / Tablet Bottom Sheet */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 xl:hidden bg-[#18181B]/25 flex items-end"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <div className="w-full max-h-[82vh] h-[75vh] bg-[#F0EEE8] border-t border-[#E2DFD7] rounded-t-lg overflow-hidden flex flex-col">
            <div className="w-10 h-1 bg-[#D5D1C7] rounded-full mx-auto mt-2 shrink-0" />
            <div className="flex-1 min-h-0">{panelFrame(true)}</div>
          </div>
        </div>
      )}
    </>
  );
}
