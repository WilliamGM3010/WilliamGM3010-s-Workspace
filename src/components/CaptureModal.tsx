import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Inbox,
  Loader2,
  MessageSquareText,
  Search,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DocumentChunk,
  DocumentItem,
  NoteItem,
  RuleCheckMode,
  RuleSeverity,
  Space,
  Stakeholder,
  Workspace,
  WorkspaceType,
} from '../types/schema';
import {
  extractBrowserFilePayload,
  fallbackExtractInbox,
  runAiCapture,
  type CaptureDeadlineUpdateDraft,
  type CaptureDeliverableDraft,
  type CaptureMode,
  type CaptureRuleDraft,
} from '../services/ai';
import {
  generateId,
  runHybridSearch,
  type HybridDocumentHit,
  type HybridNoteHit,
} from '../services/storage';
import {
  formatVnDateTime,
  fromDatetimeLocalValue,
  highlightMatchedSegments,
  normalizeVietnamese,
  toDatetimeLocalValue,
} from '../utils/format';

export type CaptureModalTab = CaptureMode | 'search';
type ModalTab = CaptureModalTab;

export interface CaptureModalLaunchRequest {
  id: number;
  tab: CaptureModalTab;
  text?: string;
  autoAnalyze?: boolean;
}

interface CaptureModalProps {
  isOpen: boolean;
  launchRequest?: CaptureModalLaunchRequest | null;
  workspaceId: string;
  workspaceType: WorkspaceType;
  workspaces: Workspace[];
  spaces: Space[];
  allSpaces: Space[];
  stakeholders: Stakeholder[];
  deliverables: Deliverable[];
  documents: DocumentItem[];
  allDocuments: DocumentItem[];
  documentChunks: DocumentChunk[];
  notes: NoteItem[];
  allNotes: NoteItem[];
  onClose: () => void;
  onCommitCapture: (payload: {
    rawText: string;
    rules: AtomicRule[];
    deliverables: Deliverable[];
    deadlineUpdates: Array<{
      deliverableId: string;
      oldDueAt: string;
      newDueAt: string;
      reason: string;
    }>;
    targetSpaceId?: string;
  }) => void;
  onQuickJump: (target: {
    view: 'space' | 'repository' | 'auditor';
    workspaceId?: string;
    spaceId?: string;
    tab?: 'notes' | 'documents' | 'rules' | 'deliverables';
    docId?: string;
    highlightPage?: number | null;
  }) => void;
}

const SAMPLE_STUDY_ZALO =
  'Cả lớp NCKH301 lưu ý: Bài Báo cáo Phân tích Dữ liệu SPSS nộp hạn cuối Thứ 6 tuần này lúc 23h59 trên LMS. Bắt buộc xuất file PDF và đặt tên đúng cú pháp 21520123_NguyenAn_NCKH301_SPSS.pdf. Cấm tuyệt đối chép bảng kết quả chụp màn hình mờ từ SPSS, phải kẻ lại bảng chuẩn APA và ghi rõ nguồn dưới bảng. Mẹo hay: nên tóm tắt hệ số Cronbach Alpha ngay đầu mục kết quả.';

const SAMPLE_STUDY_EXTENSION =
  'Thông báo môn NCKH301: Thầy Quân vừa đồng ý dời hạn nộp Tiểu luận Cuối kỳ sang Thứ 6 tuần sau lúc 22h00 trên cổng LMS để các bạn có thêm thời gian chạy kiểm duyệt trích dẫn APA 7.';

const SAMPLE_STUDY_SYLLABUS = [
  'ĐỀ CƯƠNG CHI TIẾT HỌC PHẦN NCKH301 — PHƯƠNG PHÁP NGHIÊN CỨU KHOA HỌC',
  '- Tuần 4 (18/12): Nộp Đề cương sơ bộ (Research Proposal) dạng .pdf trên LMS (15% điểm).',
  '- Tuần 7 (08/01): Thuyết trình giữa kỳ — Tổng quan tài liệu & Bảng hỏi khảo sát (.pptx) trên lớp (25% điểm).',
  '- Tuần 10 (29/01): Nộp Báo cáo kết quả phân tích dữ liệu SPSS (.pdf) trên LMS (20% điểm).',
  '- Tuần 13 (19/02): Nộp Tiểu luận Cuối kỳ hoàn chỉnh (.pdf) và bảo vệ trực tiếp (40% điểm).',
  'Quy định bắt buộc: Mọi bài nộp phải trích dẫn chuẩn APA 7, tỷ lệ đạo văn Turnitin dưới 20%, cấm dùng nguồn Wikipedia hoặc blog không kiểm chứng.',
  'Tiêu chí trình bày: Bảng biểu phải có tiêu đề phía trên và ghi rõ "Nguồn:" phía dưới.',
].join('\n');

const SAMPLE_WORK_BRIEF = [
  'PROJECT BRIEF — CHIẾN DỊCH RA MẮT QUÝ 4 (NOVA-Q4)',
  '- Mốc 1 (15/12): Bàn giao Khung chiến lược & Phân bổ ngân sách sơ bộ (.pdf) qua Email khách hàng.',
  '- Mốc 2 (22/12): Chờ phản hồi & phê duyệt nội dung từ khách hàng Nova Retail.',
  '- Mốc 3 (29/12): Bàn giao Bộ ấn phẩm & Kế hoạch triển khai chi tiết vFinal (.pdf) qua Email.',
  'Quy định bắt buộc: Luôn viết đúng thương hiệu "Nova Retail", tuyệt đối không viết tắt "NR".',
  'Cấm để lộ đơn giá vốn nội bộ hoặc biên lợi nhuận (margin) trong bất kỳ tài liệu gửi khách hàng nào.',
].join('\n');

const SAMPLE_WORK_FEEDBACK = [
  'Phản hồi của Chị Minh Hà (Nova Retail) sau buổi review Proposal v1:',
  '- Slide 4 và trang 2 đang ghi tắt "NR", bắt buộc sửa đồng nhất thành "Nova Retail".',
  '- Tuyệt đối không để lộ cột chi phí giá vốn nội bộ hoặc % margin trong phụ lục dự toán gửi khách hàng.',
  '- Mọi bảng số liệu KPI cần ghi rõ kỳ so sánh (VD: Q4/2026 so với Q3/2026) ngay dưới bảng.',
  '- Khi gửi email bàn giao bản chính thức phải CC phòng Pháp chế và gửi trước 16h30.',
].join('\n');

function HighlightText({ text, query }: { text: string; query: string }) {
  const segs = useMemo(() => highlightMatchedSegments(text, query), [text, query]);
  return (
    <>
      {segs.map((seg, i) =>
        seg.matched ? (
          <mark
            key={i}
            className="bg-[#222222] text-[#FFFFFF] font-semibold px-0.5 rounded-[2px]"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  );
}

export function CaptureModal({
  isOpen,
  launchRequest,
  workspaceId,
  workspaceType,
  workspaces,
  spaces,
  allSpaces,
  stakeholders,
  deliverables,
  documents,
  allDocuments,
  documentChunks,
  notes,
  allNotes,
  onClose,
  onCommitCapture,
  onQuickJump,
}: CaptureModalProps) {
  // === 100% React Hooks unconditionally at the top BEFORE `if (!isOpen)` ===
  const [activeTab, setActiveTab] = useState<ModalTab>('quick');
  const [lastAiTab, setLastAiTab] = useState<CaptureMode>('quick');
  const [rawText, setRawText] = useState('');
  const [preferredSpaceId, setPreferredSpaceId] = useState<string>('');
  const [preferredStakeholderId, setPreferredStakeholderId] = useState<string>('');
  const [extractingFile, setExtractingFile] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [engineType, setEngineType] = useState<'gemini' | 'local_fallback' | null>(null);

  const [ruleDrafts, setRuleDrafts] = useState<CaptureRuleDraft[]>([]);
  const [deliverableDrafts, setDeliverableDrafts] = useState<CaptureDeliverableDraft[]>([]);
  const [updateDrafts, setUpdateDrafts] = useState<CaptureDeadlineUpdateDraft[]>([]);
  const [hasPreview, setHasPreview] = useState(false);

  // Hybrid search tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeAllWorkspaces, setScopeAllWorkspaces] = useState(false);
  const [searching, setSearching] = useState(false);
  const [hybridDocHits, setHybridDocHits] = useState<HybridDocumentHit[]>([]);
  const [hybridNoteHits, setHybridNoteHits] = useState<HybridNoteHit[]>([]);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const workspaceStakeholders = useMemo(
    () => stakeholders.filter((st) => st.workspace_id === workspaceId),
    [stakeholders, workspaceId]
  );

  const spaceMap = useMemo(() => new Map(allSpaces.map((s) => [s.id, s])), [allSpaces]);
  const workspaceMap = useMemo(() => new Map(workspaces.map((w) => [w.id, w])), [workspaces]);

  const deliverableMap = useMemo(
    () => new Map(deliverables.map((d) => [d.id, d])),
    [deliverables]
  );

  const lastHandledLaunchIdRef = useRef<number | null>(null);

  const executeAnalysis = useCallback(
    async (textToAnalyze: string, mode: CaptureMode) => {
      if (!textToAnalyze.trim()) return;
      setLoading(true);
      setErrorMsg(null);
      setEngineNote(null);
      setEngineType(null);

      const openDeliverables = deliverables.filter(
        (d) =>
          d.pipeline_stage !== 'Đã hoàn thành nộp bài' &&
          d.pipeline_stage !== 'Đã nghiệm thu (Approved)'
      );

      const applyResult = (res: Awaited<ReturnType<typeof runAiCapture>>) => {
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
            item_type: d.item_type || 'deadline',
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
        setEngineType(res.engine);
        setHasPreview(true);
      };

      try {
        const res = await runAiCapture({
          rawText: textToAnalyze,
          spaces,
          stakeholders: workspaceStakeholders,
          openDeliverables,
          workspaceType,
          captureMode: mode,
          preferredSpaceId: preferredSpaceId || undefined,
          preferredStakeholderId: preferredStakeholderId || undefined,
        });
        applyResult(res);
      } catch (err) {
        console.error('[AI Inbox Error]', err);
        const shortErr = err instanceof Error ? err.message.slice(0, 70) : 'Lỗi kết nối';
        const fallbackRes = fallbackExtractInbox(textToAnalyze, spaces, openDeliverables, {
          workspaceType,
          captureMode: mode,
          stakeholders: workspaceStakeholders,
          preferredSpaceId: preferredSpaceId || undefined,
          preferredStakeholderId: preferredStakeholderId || undefined,
          reasonNote: `Không gọi được AI (${shortErr}) — đang dùng bộ bóc tách nhanh cục bộ.`,
        });
        applyResult(fallbackRes);
      } finally {
        setLoading(false);
      }
    },
    [
      deliverables,
      preferredSpaceId,
      preferredStakeholderId,
      spaces,
      workspaceStakeholders,
      workspaceType,
    ]
  );

  // Handle external launch requests (e.g., Hero Omni-Bar on TodayView)
  useEffect(() => {
    if (!isOpen || !launchRequest) return;
    if (lastHandledLaunchIdRef.current === launchRequest.id) return;
    lastHandledLaunchIdRef.current = launchRequest.id;

    const incomingText = launchRequest.text ?? '';
    setActiveTab(launchRequest.tab);
    setErrorMsg(null);

    if (launchRequest.tab === 'search') {
      if (incomingText) {
        setSearchQuery(incomingText);
      }
    } else {
      setLastAiTab(launchRequest.tab);
      setHasPreview(false);
      setRuleDrafts([]);
      setDeliverableDrafts([]);
      setUpdateDrafts([]);
      setEngineNote(null);
      setEngineType(null);
      if (incomingText) {
        setRawText(incomingText);
        if (launchRequest.autoAnalyze) {
          void executeAnalysis(incomingText, launchRequest.tab);
        }
      }
    }
  }, [isOpen, launchRequest, executeAnalysis]);

  // Focus appropriate input when opened / tab switches
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      if (activeTab === 'search') searchInputRef.current?.focus();
      else inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen, activeTab]);

  // Tab shortcut: quick-toggle between Tìm kiếm thông minh & Bóc tách AI Inbox
  useEffect(() => {
    if (!isOpen) return;
    const handleTabSwitch = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      // Do not hijack Tab when user is editing preview card draft fields
      if (hasPreview && activeTab !== 'search') return;
      e.preventDefault();
      if (activeTab === 'search') {
        setActiveTab(lastAiTab);
      } else {
        setLastAiTab(activeTab);
        setActiveTab('search');
      }
      setErrorMsg(null);
    };
    window.addEventListener('keydown', handleTabSwitch);
    return () => window.removeEventListener('keydown', handleTabSwitch);
  }, [isOpen, activeTab, lastAiTab, hasPreview]);

  // Run Hybrid Search in Search tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'search') return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setHybridDocHits(
        (scopeAllWorkspaces ? allDocuments : documents).slice(0, 5).map((d) => ({
          document: d,
          pageNumber: null,
          matchedSnippet: d.summary_text,
          score: 0,
          matchSource: 'keyword',
        }))
      );
      setHybridNoteHits(
        (scopeAllWorkspaces ? allNotes : notes).slice(0, 3).map((n) => ({
          note: n,
          matchedSnippet: n.content_json.body.slice(0, 120),
          score: 0,
        }))
      );
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void runHybridSearch({
        query: trimmed,
        scopeAllWorkspaces,
        currentWorkspaceId: workspaceId,
        documents: allDocuments,
        documentChunks,
        notes: allNotes,
        spaces: allSpaces,
      })
        .then((res) => {
          if (cancelled) return;
          setHybridDocHits(res.documentHits.slice(0, 8));
          setHybridNoteHits(res.noteHits.slice(0, 5));
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    activeTab,
    searchQuery,
    scopeAllWorkspaces,
    workspaceId,
    documents,
    allDocuments,
    documentChunks,
    notes,
    allNotes,
    allSpaces,
  ]);

  const matchingSpaces = useMemo(() => {
    const pool = scopeAllWorkspaces ? allSpaces : spaces;
    const q = normalizeVietnamese(searchQuery);
    if (!q) return pool.slice(0, 4);
    return pool
      .filter((s) =>
        normalizeVietnamese(`${s.code} ${s.name} ${s.semester_or_client}`).includes(q)
      )
      .slice(0, 5);
  }, [scopeAllWorkspaces, allSpaces, spaces, searchQuery]);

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

  const switchTab = (next: ModalTab) => {
    setActiveTab(next);
    if (next !== 'search') {
      setLastAiTab(next);
    }
    setErrorMsg(null);
    if (next !== 'search') {
      setHasPreview(false);
      setRuleDrafts([]);
      setDeliverableDrafts([]);
      setUpdateDrafts([]);
      setEngineNote(null);
      setEngineType(null);
    }
  };

  const handleBulkFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractingFile(true);
    setErrorMsg(null);
    try {
      const payload = await extractBrowserFilePayload(file);
      setUploadedFileName(payload.fileName);
      setRawText(payload.text);
      setHasPreview(false);
    } catch {
      setErrorMsg('Không thể đọc tệp đề cương/brief đã chọn.');
    } finally {
      setExtractingFile(false);
    }
  };

  const handleAnalyze = async () => {
    if (!rawText.trim() || activeTab === 'search') return;
    await executeAnalysis(rawText, activeTab);
  };

  const handleCommit = () => {
    const isWork = workspaceType === 'work';
    const now = new Date().toISOString();

    const newRules: AtomicRule[] = ruleDrafts
      .filter((r) => r.selected && r.content.trim())
      .map((r) => ({
        id: generateId('rule'),
        space_id: r.space_id || spaces[0]?.id || '',
        stakeholder_id:
          r.stakeholder_id ??
          (preferredStakeholderId ||
            spaces.find((s) => s.id === (r.space_id || spaces[0]?.id))?.stakeholder_id ||
            null),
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
        item_type: d.item_type || 'deadline',
        due_at: d.due_at,
        channel: d.channel || (isWork ? 'Email / Slack' : 'LMS'),
        submission_url: '',
        required_format: d.required_format || '.pdf',
        naming_pattern: d.naming_pattern || '',
        pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
        direction: d.direction || 'mine',
        proof_url: '',
        proof_note: '',
        deadline_history_json: [],
        is_sensitive: isWork,
        created_at: now,
      }));

    const deadlineUpdates = updateDrafts
      .filter((u) => u.selected && u.deliverable_id)
      .map((u) => {
        const existing = deliverableMap.get(u.deliverable_id);
        return {
          deliverableId: u.deliverable_id,
          oldDueAt: existing?.due_at || u.old_due_at,
          newDueAt: u.new_due_at,
          reason: u.reason || 'Cập nhật gia hạn từ Cổng nhập liệu AI (Ctrl+K)',
        };
      });

    const targetSpaceId =
      newDeliverables[0]?.space_id ||
      newRules[0]?.space_id ||
      deliverableMap.get(deadlineUpdates[0]?.deliverableId || '')?.space_id ||
      undefined;

    onCommitCapture({
      rawText,
      rules: newRules,
      deliverables: newDeliverables,
      deadlineUpdates,
      targetSpaceId,
    });

    setRawText('');
    setUploadedFileName(null);
    setHasPreview(false);
    setRuleDrafts([]);
    setDeliverableDrafts([]);
    setUpdateDrafts([]);
    setEngineNote(null);
    onClose();
  };

  const isWork = workspaceType === 'work';
  const accentBtn = isWork
    ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
    : 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  const modeTabs: Array<{ key: ModalTab; label: string; icon: typeof Inbox }> = [
    { key: 'quick', label: 'Bóc tách & Gia hạn', icon: Inbox },
    { key: 'bulk_import', label: 'Quét Đề cương / Brief', icon: FileSpreadsheet },
    { key: 'feedback_to_rule', label: 'Feedback → Quy tắc', icon: MessageSquareText },
    { key: 'search', label: 'Tìm kiếm ngữ nghĩa', icon: Search },
  ];

  const allDeliverablesSelected =
    deliverableDrafts.length > 0 && deliverableDrafts.every((d) => d.selected);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-8 sm:pt-14 px-4 bg-black/75 backdrop-blur-sm backdrop-blur-sm overflow-y-auto pb-12"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white/95 backdrop-blur-sm border border-white/[0.08] rounded-lg overflow-hidden">
        {/* Top Modal Header with Tab-switchable Search & AI Inbox Modes */}
        <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#1C1C1C] flex items-center justify-between gap-3">
          <div className="flex items-center gap-0.5 p-0.5 bg-white/[0.08] rounded-md overflow-x-auto">
            {modeTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => switchTab(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#111111] text-[#FFFFFF]'
                      : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              title="Nhấn phím Tab để chuyển nhanh giữa Tìm kiếm và Bóc tách AI"
              className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#888888] whitespace-nowrap"
            >
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded">
                Tab
              </kbd>
              <span>đổi chế độ</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại Ctrl+K"
              className="p-1 text-[#A1A1AA] hover:text-white rounded cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* AI Inbox Modes 1, 2, 3 */}
        {activeTab !== 'search' && (
          <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#FFFFFF]">
                  {activeTab === 'quick' &&
                    'Dán tin nhắn Zalo / Slack / Email (tự bóc quy tắc, đầu việc & phát hiện dời hạn)'}
                  {activeTab === 'bulk_import' &&
                    'Tải tệp hoặc dán toàn bộ Đề cương môn học / Brief dự án để quét lộ trình hàng loạt'}
                  {activeTab === 'feedback_to_rule' &&
                    'Dán nhận xét sửa bài từ Quản lý / Khách hàng / Giảng viên để chuẩn hóa thành Quy tắc lâu dài'}
                </label>
                <span className="text-xs font-mono text-[#A1A1AA]">Asia/Ho_Chi_Minh</span>
              </div>

              {/* Bulk Import File Upload Strip */}
              {activeTab === 'bulk_import' && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#161616] border border-dashed border-white/[0.10] rounded-md px-4 py-2.5">
                  <div className="text-xs text-[#A1A1AA]">
                    {uploadedFileName ? (
                      <span>
                        Đã nạp tệp:{' '}
                        <span className="font-mono text-[#FFFFFF] font-medium">
                          {uploadedFileName}
                        </span>
                      </span>
                    ) : (
                      <span>
                        Tải tệp Đề cương / Brief (<span className="font-mono">.pdf, .docx, .pptx, .txt</span>) hoặc dán văn bản bên dưới.
                      </span>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {extractingFile ? 'Đang bóc tệp...' : 'Chọn tệp từ máy'}
                    <input
                      type="file"
                      accept=".pdf,.docx,.pptx,.txt,.md"
                      onChange={handleBulkFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {/* Optional Space + Stakeholder Pre-binding for Bulk Import & Feedback-to-Rule */}
              {(activeTab === 'bulk_import' || activeTab === 'feedback_to_rule') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#A1A1AA] mb-1">
                      Gắn vào Không gian ({isWork ? 'Dự án / Khách hàng' : 'Môn học'})
                    </label>
                    <select
                      value={preferredSpaceId}
                      onChange={(e) => setPreferredSpaceId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-[#111111] border border-white/[0.08] rounded text-[#FFFFFF]"
                    >
                      <option value="">Tự nhận diện theo nội dung</option>
                      {spaces.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.code} — {sp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {activeTab === 'feedback_to_rule' && (
                    <div>
                      <label className="block text-[11px] font-medium text-[#A1A1AA] mb-1">
                        Bên liên quan đưa ra nhận xét (Stakeholder)
                      </label>
                      <select
                        value={preferredStakeholderId}
                        onChange={(e) => setPreferredStakeholderId(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#111111] border border-white/[0.08] rounded text-[#FFFFFF]"
                      >
                        <option value="">Tự nhận diện theo không gian</option>
                        {workspaceStakeholders.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name} · {st.role}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <textarea
                ref={inputRef}
                rows={activeTab === 'bulk_import' ? 6 : 4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={
                  activeTab === 'quick'
                    ? 'Dán tin nhắn giao việc hoặc thông báo dời hạn (VD: "thầy dời hạn tiểu luận sang thứ 6 tuần sau")...'
                    : activeTab === 'bulk_import'
                      ? 'Dán toàn bộ bảng tiến độ đề cương môn học hoặc project brief...'
                      : 'Dán các góp ý sửa bài từ khách hàng, quản lý hoặc giảng viên để lưu thành Atomic Rules kiểm duyệt cho các lần sau...'
                }
                className="w-full px-3.5 py-2.5 text-sm bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] placeholder:text-[#5C5A54]/65 focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
              />

              {/* One-click Sample Prompts + Analyze Button */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#A1A1AA]">Thử mẫu:</span>
                  {activeTab === 'quick' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRawText(
                            workspaceType === 'work' ? SAMPLE_WORK_FEEDBACK : SAMPLE_STUDY_ZALO
                          );
                          setHasPreview(false);
                        }}
                        className="text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        {workspaceType === 'work' ? 'Tin giao việc Nova Retail' : 'Tin Zalo NCKH301'}
                      </button>
                      <span className="text-[#A1A1AA]" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setRawText(SAMPLE_STUDY_EXTENSION);
                          setHasPreview(false);
                        }}
                        className="text-[#38BDF8] hover:underline cursor-pointer"
                      >
                        Thông báo dời hạn (Gia hạn)
                      </button>
                    </>
                  )}
                  {activeTab === 'bulk_import' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText(isWork ? SAMPLE_WORK_BRIEF : SAMPLE_STUDY_SYLLABUS);
                        setUploadedFileName(null);
                        setHasPreview(false);
                      }}
                      className="text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      {isWork ? 'Brief dự án Nova Retail Q4' : 'Đề cương môn NCKH301 (4 mốc)'}
                    </button>
                  )}
                  {activeTab === 'feedback_to_rule' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText(SAMPLE_WORK_FEEDBACK);
                        setHasPreview(false);
                      }}
                      className="text-emerald-400 hover:underline cursor-pointer"
                    >
                      Nhận xét sửa bài từ Chị Minh Hà (Nova Retail)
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
                      Đang phân tích...
                    </>
                  ) : (
                    <>
                      {activeTab === 'bulk_import'
                        ? 'Quét lộ trình & Quy định'
                        : activeTab === 'feedback_to_rule'
                          ? 'Chuẩn hóa thành Quy tắc'
                          : 'Phân tích & Bóc tách'}
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </>
                  )}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="px-4 py-3 text-xs text-red-400 bg-red-500/10 border border-red-500/35 rounded-md">
                {errorMsg}
              </div>
            )}

            {/* Preview Card for One-Touch Confirmation */}
            {hasPreview && (
              <div className="border-t border-white/[0.08] pt-5 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-[#FFFFFF]">
                    Thẻ xem trước kết quả (chỉnh sửa hoặc bỏ chọn trước khi lưu)
                  </h3>
                  {engineNote &&
                    (engineType === 'local_fallback' ? (
                      <div className="mt-2 px-3 py-2 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/35 rounded-md">
                        {engineNote}
                      </div>
                    ) : (
                      <p className="text-xs text-[#A1A1AA] mt-0.5">{engineNote}</p>
                    ))}
                </div>

                {/* Deadline Extension Comparison Card */}
                {updateDrafts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                      <Calendar className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Đề xuất cập nhật hạn chót ({updateDrafts.length})
                    </div>
                    {updateDrafts.map((upd) => {
                      const existing = deliverableMap.get(upd.deliverable_id);
                      const oldDate = existing?.due_at || upd.old_due_at;
                      return (
                        <div
                          key={upd.id}
                          className="bg-amber-500/10 border border-white/[0.08] rounded-md p-4 space-y-2.5"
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
                              className="mt-0.5 accent-[#0099FF]"
                            />
                            <div className="flex-1 text-xs space-y-2">
                              <div className="font-semibold text-[#FFFFFF]">
                                {existing?.title || upd.deliverable_id}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 bg-[#111111] border border-white/[0.08] rounded px-3 py-2">
                                <span className="font-mono tabular-nums text-[#A1A1AA] line-through">
                                  Hạn cũ: {formatVnDateTime(oldDate)}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.5} />
                                <span className="text-[#FFFFFF] font-medium">Hạn mới:</span>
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
                                  className="px-2 py-1 text-xs font-mono bg-[#161616] border border-white/[0.08] rounded"
                                />
                              </div>
                              <p className="text-[#A1A1AA]">
                                {upd.reason || 'Sẽ ghi tự động vào nhật ký gia hạn (deadline_history_json).'}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Extracted Deliverables (Table for Bulk Import, Cards for Quick Mode) */}
                {deliverableDrafts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
                        <Calendar className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                        Đầu việc nộp bài / Lộ trình ({deliverableDrafts.length})
                      </div>
                      {deliverableDrafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeliverableDrafts((prev) =>
                              prev.map((x) => ({ ...x, selected: !allDeliverablesSelected }))
                            )
                          }
                          className="text-xs text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          {allDeliverablesSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                        </button>
                      )}
                    </div>

                    {activeTab === 'bulk_import' ? (
                      <div className="border border-white/[0.08] rounded-md overflow-x-auto bg-[#111111]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-white/[0.08] bg-[#161616] text-[#A1A1AA]">
                              <th className="py-2 px-3 w-8">Chọn</th>
                              <th className="py-2 px-3">Mốc / Đầu việc</th>
                              <th className="py-2 px-3">Không gian</th>
                              <th className="py-2 px-3">Hạn chót</th>
                              <th className="py-2 px-3">Kênh / Định dạng</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {deliverableDrafts.map((del) => (
                              <tr key={del.id} className="hover:bg-white/[0.05]">
                                <td className="py-2 px-3 align-top">
                                  <input
                                    type="checkbox"
                                    checked={del.selected}
                                    onChange={(e) =>
                                      setDeliverableDrafts((prev) =>
                                        prev.map((x) =>
                                          x.id === del.id
                                            ? { ...x, selected: e.target.checked }
                                            : x
                                        )
                                      )
                                    }
                                    className="mt-1 accent-[#0099FF]"
                                  />
                                </td>
                                <td className="py-2 px-3 min-w-[200px] space-y-1.5">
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
                                    className="w-full px-2 py-1 text-xs font-medium bg-[#111111] border border-white/[0.08] rounded"
                                  />
                                  <div className="inline-flex items-center rounded border border-white/[0.08] bg-[#161616] p-0.5">
                                    {(
                                      [
                                        { key: 'deadline', label: 'Deadline' },
                                        { key: 'event', label: 'Sự kiện' },
                                      ] as const
                                    ).map((opt) => (
                                      <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() =>
                                          setDeliverableDrafts((prev) =>
                                            prev.map((x) =>
                                              x.id === del.id ? { ...x, item_type: opt.key } : x
                                            )
                                          )
                                        }
                                        className={`px-2 py-0.5 text-[10px] font-medium rounded-[3px] transition-colors cursor-pointer ${
                                          (del.item_type || 'deadline') === opt.key
                                            ? 'bg-[#0099FF] text-[#FFFFFF]'
                                            : 'text-[#888888] hover:text-white'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                                <td className="py-2 px-3">
                                  <select
                                    value={del.space_id}
                                    onChange={(e) =>
                                      setDeliverableDrafts((prev) =>
                                        prev.map((x) =>
                                          x.id === del.id ? { ...x, space_id: e.target.value } : x
                                        )
                                      )
                                    }
                                    className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                                  >
                                    {spaces.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        {s.code}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="py-2 px-3">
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
                                    className="px-2 py-1 text-xs font-mono bg-[#111111] border border-white/[0.08] rounded"
                                  />
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap font-mono text-[#A1A1AA]">
                                  {del.channel} · {del.required_format || '.pdf'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      deliverableDrafts.map((del) => (
                        <div
                          key={del.id}
                          className="bg-[#161616] border border-white/[0.08] rounded-md p-3.5 space-y-2.5"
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
                              className="mt-1 accent-[#0099FF]"
                            />
                            <div className="flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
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
                                  className="flex-1 min-w-[180px] px-2.5 py-1.5 text-sm font-medium bg-[#111111] border border-white/[0.08] rounded"
                                />
                                <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#161616] p-0.5 shrink-0">
                                  {(
                                    [
                                      { key: 'deadline', label: 'Deadline' },
                                      { key: 'event', label: 'Sự kiện' },
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      onClick={() =>
                                        setDeliverableDrafts((prev) =>
                                          prev.map((x) =>
                                            x.id === del.id ? { ...x, item_type: opt.key } : x
                                          )
                                        )
                                      }
                                      className={`px-2.5 py-1 text-[11px] font-medium rounded-[4px] transition-colors cursor-pointer ${
                                        (del.item_type || 'deadline') === opt.key
                                          ? 'bg-[#0099FF] text-[#FFFFFF]'
                                          : 'text-[#888888] hover:text-white'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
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
                                  className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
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
                                  className="px-2 py-1 text-xs font-mono bg-[#111111] border border-white/[0.08] rounded"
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
                                  className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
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
                                  className="px-2 py-1 text-xs font-mono bg-[#111111] border border-white/[0.08] rounded"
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
                                  className="px-2 py-1 text-xs font-mono bg-[#111111] border border-white/[0.08] rounded"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Extracted Atomic Rules (with Stakeholder linking) */}
                {ruleDrafts.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FFFFFF]">
                      <ShieldAlert className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                      Quy tắc kiểm duyệt nguyên tử ({ruleDrafts.length})
                    </div>
                    {ruleDrafts.map((rule) => (
                      <div
                        key={rule.id}
                        className="bg-[#161616] border border-white/[0.08] rounded-md p-3.5 space-y-2"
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
                            className="mt-1 accent-[#0099FF]"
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
                              className="w-full px-2.5 py-1.5 text-sm bg-[#111111] border border-white/[0.08] rounded"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <select
                                value={rule.space_id}
                                onChange={(e) =>
                                  setRuleDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === rule.id ? { ...x, space_id: e.target.value } : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                              >
                                {spaces.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.code} — {s.name}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={rule.stakeholder_id || ''}
                                onChange={(e) =>
                                  setRuleDrafts((prev) =>
                                    prev.map((x) =>
                                      x.id === rule.id
                                        ? { ...x, stakeholder_id: e.target.value || null }
                                        : x
                                    )
                                  )
                                }
                                className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
                              >
                                <option value="">Không gắn liên hệ</option>
                                {workspaceStakeholders.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.name}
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
                                className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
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
                                className="px-2 py-1 text-xs font-mono bg-[#111111] border border-white/[0.08] rounded"
                              >
                                <option value="auto">auto</option>
                                <option value="manual">manual</option>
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
                    <p className="text-xs text-[#A1A1AA]">
                      Không trích xuất được mục nào từ nội dung này. Hãy bổ sung thêm ngữ cảnh về mốc thời gian hoặc yêu cầu quy cách.
                    </p>
                  )}

                {/* Commit Footer */}
                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
                  <span className="text-xs text-[#A1A1AA] tabular-nums">
                    Đã chọn {totalSelectedCount} mục để lưu vào cơ sở dữ liệu
                  </span>
                  <button
                    type="button"
                    disabled={totalSelectedCount === 0}
                    onClick={handleCommit}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap ${accentBtn}`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Xác nhận &amp; Lưu 1 chạm ({totalSelectedCount})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mode 4: Intent-Based Hybrid Search */}
        {activeTab === 'search' && (
          <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2"
                  strokeWidth={1.5}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder='Tìm theo ý định (VD: "tài liệu thi cuối kì", "trích dẫn APA")...'
                  className="w-full pl-9 pr-8 py-2.5 text-sm bg-[#161616] border border-white/[0.08] rounded-md focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
                />
                {searching && (
                  <Loader2
                    className="w-3.5 h-3.5 text-[#A1A1AA] animate-spin absolute right-3 top-1/2 -translate-y-1/2"
                    strokeWidth={1.5}
                  />
                )}
              </div>

              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF] cursor-pointer whitespace-nowrap select-none">
                <input
                  type="checkbox"
                  checked={scopeAllWorkspaces}
                  onChange={(e) => setScopeAllWorkspaces(e.target.checked)}
                  className="accent-[#0099FF]"
                />
                <Globe className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                Tìm toàn hệ thống
              </label>
            </div>

            <div className="space-y-4">
              {matchingSpaces.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#A1A1AA] px-1">
                    Không gian ({scopeAllWorkspaces ? 'Toàn hệ thống' : isWork ? 'My Work' : 'Study'})
                  </div>
                  <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-md bg-[#111111]">
                    {matchingSpaces.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => {
                          onQuickJump({
                            view: 'space',
                            workspaceId: sp.workspace_id,
                            spaceId: sp.id,
                            tab: 'notes',
                          });
                          onClose();
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-white/[0.06] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2 text-sm text-[#FFFFFF] min-w-0">
                          <FolderOpen className="w-4 h-4 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
                          <span className="font-mono text-xs text-[#A1A1AA]">{sp.code}</span>
                          <span className="truncate">{sp.name}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {hybridDocHits.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#A1A1AA] px-1">
                    Tài liệu &amp; Trích đoạn khớp nội dung ({hybridDocHits.length})
                  </div>
                  <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-md bg-[#111111]">
                    {hybridDocHits.map((hit) => {
                      const doc = hit.document;
                      const sp = spaceMap.get(doc.space_id);
                      const ws = workspaceMap.get(doc.workspace_id);
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            onQuickJump({
                              view: 'space',
                              workspaceId: doc.workspace_id,
                              spaceId: doc.space_id,
                              tab: 'documents',
                              docId: doc.id,
                              highlightPage: hit.pageNumber,
                            });
                            onClose();
                          }}
                          className="w-full text-left px-3.5 py-3 hover:bg-white/[0.06] space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-sm font-medium text-[#FFFFFF] min-w-0">
                              <FileText className="w-4 h-4 text-[#A1A1AA] shrink-0" strokeWidth={1.5} />
                              <span className="truncate">
                                {searchQuery.trim() ? (
                                  <HighlightText text={doc.title} query={searchQuery} />
                                ) : (
                                  doc.title
                                )}
                              </span>
                            </span>
                            <span className="text-xs font-mono text-[#A1A1AA] whitespace-nowrap shrink-0">
                              {hit.pageNumber !== null ? `Trang ${hit.pageNumber}` : doc.exam_or_phase_tag}
                            </span>
                          </div>
                          <div className="pl-6 text-[11px] text-[#A1A1AA] flex items-center gap-1.5">
                            {scopeAllWorkspaces && ws && (
                              <>
                                <span>{ws.type === 'work' ? 'My Work' : 'Study'}</span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span className="font-mono text-[#FFFFFF]">{sp?.code || 'DOC'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{doc.exam_or_phase_tag}</span>
                          </div>
                          {searchQuery.trim() && hit.matchedSnippet && (
                            <p className="ml-6 text-xs text-[#FFFFFF] bg-[#161616] border border-white/[0.08] rounded px-2.5 py-1.5 leading-relaxed">
                              <HighlightText text={hit.matchedSnippet} query={searchQuery} />
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {hybridNoteHits.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#A1A1AA] px-1">
                    Ghi chép ({hybridNoteHits.length})
                  </div>
                  <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-md bg-[#111111]">
                    {hybridNoteHits.map((nh) => {
                      const sp = spaceMap.get(nh.note.space_id);
                      return (
                        <button
                          key={nh.note.id}
                          type="button"
                          onClick={() => {
                            onQuickJump({
                              view: 'space',
                              workspaceId: sp?.workspace_id,
                              spaceId: nh.note.space_id,
                              tab: 'notes',
                            });
                            onClose();
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-white/[0.06] space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-[#FFFFFF] truncate">
                              {searchQuery.trim() ? (
                                <HighlightText text={nh.note.title} query={searchQuery} />
                              ) : (
                                nh.note.title
                              )}
                            </span>
                            <span className="font-mono text-xs text-[#A1A1AA] shrink-0">
                              {sp?.code || 'NOTE'}
                            </span>
                          </div>
                          {searchQuery.trim() && nh.matchedSnippet && (
                            <p className="text-xs text-[#A1A1AA] line-clamp-2">
                              <HighlightText text={nh.matchedSnippet} query={searchQuery} />
                            </p>
                          )}
                        </button>
                      );
                    })}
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
