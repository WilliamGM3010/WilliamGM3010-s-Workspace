import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditCluster,
  AuditItem,
  AuditSession,
  AuditStatus,
  Deliverable,
  DocumentItem,
  NoteItem,
  Space,
  WorkspaceType,
} from '../types/schema';
import {
  extractBrowserFilePayload,
  extractImageBase64,
  runAiAudit,
  type SlideImagePayload,
} from '../services/ai';
import { generateId } from '../services/storage';
import { formatVnDateTime, getAuditStatusMeta } from '../utils/format';

interface AuditorViewProps {
  workspaceType: WorkspaceType;
  spaces: Space[];
  deliverables: Deliverable[];
  rules: AtomicRule[];
  documents: DocumentItem[];
  notes: NoteItem[];
  auditSessions: AuditSession[];
  auditItems: AuditItem[];
  initialDeliverableId?: string;
  initialRecheckSessionId?: string | null;
  prefillDocument?: DocumentItem | null;
  onSaveAuditSession: (session: AuditSession, items: AuditItem[]) => void;
  onToggleManualCheck: (sessionId: string, ruleId: string) => void;
  onMarkDeliverableAudited: (deliverableId: string) => void;
}

const SAMPLE_STUDY_DRAFT = {
  fileName: 'BaiTieuLuan_NCKH301_nhap.docx',
  text: [
    'TIỂU LUẬN CUỐI KỲ: ẢNH HƯỞNG CỦA TRÍ TUỆ NHÂN TẠO ĐẾN HIỆU QUẢ HỌC TẬP',
    '',
    '1. Đặt vấn đề',
    'Trong quá trình thực hiện đề tài này, nhóm em nhận thấy sinh viên hiện nay sử dụng các công cụ AI rất phổ biến. Em xin trình bày tổng quan tài liệu và kết quả khảo sát sơ bộ của nhóm.',
    '',
    '2. Cơ sở lý thuyết',
    'Theo bài viết tổng hợp từ Wikipedia (2025) và một số blog chia sẻ kinh nghiệm học đại học, công cụ trợ lý AI giúp rút ngắn 40% thời gian tóm tắt tài liệu.',
    '',
    '3. Kết quả khảo sát sơ bộ',
    'Bảng 1.1: Mức độ sử dụng AI của sinh viên theo năm học',
    'Năm nhất: 62% | Năm hai: 74% | Năm ba: 85% | Năm tư: 91%',
    '(Chưa bổ sung dòng nguồn dữ liệu phía dưới bảng)',
    '',
    '4. Kết luận',
    'Tôi cho rằng nhà trường cần ban hành hướng dẫn sử dụng AI minh bạch hơn trong các học phần nghiên cứu khoa học.',
  ].join('\n'),
};

const SAMPLE_STUDY_V2_DRAFT = {
  fileName: '21520123_NguyenAn_NCKH301_CuoiKy.pdf',
  text: [
    'TIỂU LUẬN CUỐI KỲ: ẢNH HƯỞNG CỦA TRÍ TUỆ NHÂN TẠO ĐẾN HIỆU QUẢ HỌC TẬP',
    '',
    '1. Đặt vấn đề',
    'Nghiên cứu này phân tích tác động của các công cụ trí tuệ nhân tạo hỗ trợ đọc hiểu đối với hiệu suất học tập của sinh viên đại học năm 2025–2026.',
    '',
    '2. Cơ sở lý thuyết',
    'Theo nghiên cứu thực nghiệm của Trần & Lê (2024) đăng trên Tạp chí Khoa học Giáo dục (tr. 45–58) và báo cáo của UNESCO (2024), phương pháp tóm tắt chủ động giúp cải thiện 38% khả năng ghi nhớ có hệ thống.',
    '',
    '3. Kết quả khảo sát',
    'Bảng 1.1: Mức độ sử dụng công cụ AI của sinh viên theo năm học (n = 320)',
    'Năm nhất: 62% | Năm hai: 74% | Năm ba: 85% | Năm tư: 91%',
    'Nguồn: Tổng hợp kết quả khảo sát của nhóm nghiên cứu, 11/2026.',
    '',
    '4. Kết luận và Khuyến nghị',
    'Kết quả cho thấy nhà trường cần ban hành quy chuẩn trích dẫn minh bạch theo chuẩn APA 7 trong các học phần nghiên cứu khoa học.',
  ].join('\n'),
};

const SAMPLE_WORK_DRAFT = {
  fileName: 'Proposal_Q4_Draft.docx',
  text: [
    'ĐỀ XUẤT KẾ HOẠCH TRUYỀN THÔNG QUÝ 4 CHO NOVARETAIL',
    '',
    '1. Bối cảnh chiến dịch',
    'Trong giai đoạn cao điểm cuối năm, NR cần đẩy mạnh độ phủ thương hiệu tại khu vực TP.HCM và Hà Nội nhằm đạt 45.000 lượt đăng ký thành viên mới.',
    '',
    '2. Dự toán ngân sách & Hiệu quả',
    'Tổng ngân sách đề xuất cho khách hàng là 680.000.000 VNĐ. Trong đó giá vốn booking media thực tế khoảng 475.000.000 VNĐ, đảm bảo biên lợi nhuận (margin) nội bộ đạt 30.1% cho agency.',
    '',
    '3. Liên hệ triển khai',
    'Mọi trao đổi khẩn liên hệ phụ trách dự án qua số 0912345678 hoặc email cá nhân minh.bui@gmail.com.',
  ].join('\n'),
};

const AUDIT_STAGES = [
  '1. Kiểm tra định dạng & Regex tên file',
  '2. Chấm song song 3 cụm (Hình thức · Nội dung · Tính nhất quán)',
  '3. Tổng hợp báo cáo',
];

const CLUSTER_LABELS: Record<AuditCluster, string> = {
  technical: 'Kỹ thuật tệp',
  format: 'Cụm Hình thức',
  content: 'Cụm Nội dung',
  consistency: 'Cụm Tính nhất quán',
};

export function AuditorView({
  workspaceType,
  spaces,
  deliverables,
  rules,
  documents,
  notes,
  auditSessions,
  auditItems,
  initialDeliverableId,
  initialRecheckSessionId,
  prefillDocument,
  onSaveAuditSession,
  onToggleManualCheck,
  onMarkDeliverableAudited,
}: AuditorViewProps) {
  // 100% Hooks unconditionally declared at top
  const formTopRef = useRef<HTMLDivElement | null>(null);
  const [selectedDeliverableId, setSelectedDeliverableId] = useState<string>(
    initialDeliverableId || deliverables[0]?.id || ''
  );
  const [fileName, setFileName] = useState('');
  const [draftText, setDraftText] = useState('');
  const [fileBase64, setFileBase64] = useState<string | undefined>(undefined);
  const [fileMimeType, setFileMimeType] = useState<string | undefined>(undefined);
  const [slideImages, setSlideImages] = useState<SlideImagePayload[]>([]);
  const [selectedBriefRef, setSelectedBriefRef] = useState<string>('');
  const [recheckFromSessionId, setRecheckFromSessionId] = useState<string | null>(
    initialRecheckSessionId || null
  );
  const [extractingFile, setExtractingFile] = useState(false);

  const [auditing, setAuditing] = useState(false);
  const [auditStepIndex, setAuditStepIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | AuditStatus>('all');

  useEffect(() => {
    if (initialDeliverableId) {
      setSelectedDeliverableId(initialDeliverableId);
      setRecheckFromSessionId(initialRecheckSessionId || null);
    } else if (
      deliverables.length > 0 &&
      !deliverables.some((d) => d.id === selectedDeliverableId)
    ) {
      setSelectedDeliverableId(deliverables[0].id);
    }
  }, [initialDeliverableId, initialRecheckSessionId, deliverables, selectedDeliverableId]);

  useEffect(() => {
    if (prefillDocument) {
      setFileName(prefillDocument.title);
      setDraftText(prefillDocument.content_text || prefillDocument.summary_text);
      setFileBase64(undefined);
      setFileMimeType(undefined);
    }
  }, [prefillDocument]);

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.id, r])), [rules]);

  const selectedDeliverable = useMemo(
    () => deliverables.find((d) => d.id === selectedDeliverableId) || deliverables[0] || null,
    [deliverables, selectedDeliverableId]
  );

  const linkedRules = useMemo(() => {
    if (!selectedDeliverable) return [];
    return rules.filter((r) => r.space_id === selectedDeliverable.space_id);
  }, [rules, selectedDeliverable]);

  const autoRules = useMemo(
    () => linkedRules.filter((r) => r.check_mode === 'auto'),
    [linkedRules]
  );

  const manualRules = useMemo(
    () => linkedRules.filter((r) => r.check_mode === 'manual'),
    [linkedRules]
  );

  // Brief reference candidates for Work Mode (docs & notes from the deliverable's space first)
  const briefCandidates = useMemo(() => {
    const spaceId = selectedDeliverable?.space_id;
    const spaceDocs = documents
      .filter((d) => !spaceId || d.space_id === spaceId)
      .map((d) => ({
        key: `doc:${d.id}`,
        title: `[Tài liệu] ${d.title}`,
        rawTitle: d.title,
        text: d.content_text || d.summary_text || d.title,
      }));
    const spaceNotes = notes
      .filter((n) => !spaceId || n.space_id === spaceId)
      .map((n) => ({
        key: `note:${n.id}`,
        title: `[Ghi chú] ${n.title}`,
        rawTitle: n.title,
        text: n.content_json?.body || n.title,
      }));
    return [...spaceDocs, ...spaceNotes];
  }, [documents, notes, selectedDeliverable?.space_id]);

  const selectedBrief = useMemo(
    () => briefCandidates.find((b) => b.key === selectedBriefRef) || null,
    [briefCandidates, selectedBriefRef]
  );

  const sessionsForDeliverable = useMemo(() => {
    if (!selectedDeliverable) return [];
    return auditSessions
      .filter((s) => s.deliverable_id === selectedDeliverable.id)
      .sort((a, b) => b.version_number - a.version_number);
  }, [auditSessions, selectedDeliverable]);

  const latestSession = sessionsForDeliverable[0] || null;

  const recheckSourceSession = useMemo(() => {
    if (!recheckFromSessionId) return null;
    return sessionsForDeliverable.find((s) => s.id === recheckFromSessionId) || null;
  }, [recheckFromSessionId, sessionsForDeliverable]);

  const previousIssuesForRecheck = useMemo(() => {
    if (!recheckSourceSession) return [];
    return auditItems
      .filter(
        (it) =>
          it.session_id === recheckSourceSession.id &&
          (it.status === 'fail' || it.status === 'warning')
      )
      .map((it) => ({
        rule_id: it.rule_id,
        rule_content: it.rule_content,
        status: it.status,
        location: it.location,
        evidence_quote: it.evidence_quote,
      }));
  }, [recheckSourceSession, auditItems]);

  const displayedSession = useMemo(() => {
    if (activeSessionId) {
      const found = sessionsForDeliverable.find((s) => s.id === activeSessionId);
      if (found) return found;
    }
    return sessionsForDeliverable[0] || null;
  }, [sessionsForDeliverable, activeSessionId]);

  const allSessionItems = useMemo(() => {
    if (!displayedSession) return [];
    return auditItems.filter((it) => it.session_id === displayedSession.id);
  }, [displayedSession, auditItems]);

  const displayedItems = useMemo(() => {
    if (!displayedSession) return [];
    const order: Record<AuditStatus, number> = { fail: 0, warning: 1, pass: 2 };
    return allSessionItems
      .filter((it) => statusFilter === 'all' || it.status === statusFilter)
      .sort((a, b) => {
        if (Boolean(a.is_technical) !== Boolean(b.is_technical)) {
          return a.is_technical ? -1 : 1;
        }
        return order[a.status] - order[b.status];
      });
  }, [displayedSession, allSessionItems, statusFilter]);

  const counts = useMemo(() => {
    return {
      fail: allSessionItems.filter((i) => i.status === 'fail').length,
      warning: allSessionItems.filter((i) => i.status === 'warning').length,
      pass: allSessionItems.filter((i) => i.status === 'pass').length,
      resolved: allSessionItems.filter((i) => i.is_resolved).length,
    };
  }, [allSessionItems]);

  const sessionManualRules = useMemo(() => {
    if (!displayedSession) return manualRules;
    const mapped = displayedSession.manual_rule_ids
      .map((id) => ruleMap.get(id))
      .filter((r): r is AtomicRule => Boolean(r));
    return mapped.length > 0 ? mapped : manualRules;
  }, [displayedSession, ruleMap, manualRules]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractingFile(true);
    setErrorMsg(null);
    try {
      const payload = await extractBrowserFilePayload(file);
      setFileName(payload.fileName);
      setDraftText(payload.text);
      setFileBase64(payload.base64);
      setFileMimeType(payload.mimeType);
    } catch {
      setErrorMsg('Không thể đọc tệp đã chọn. Hãy thử tệp .pdf, .docx, .pptx hoặc .txt.');
    } finally {
      setExtractingFile(false);
    }
  };

  const handleSlideImagesChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setErrorMsg(null);
    try {
      const encoded = await Promise.all(files.slice(0, 6).map((f) => extractImageBase64(f)));
      setSlideImages((prev) => [...prev, ...encoded].slice(0, 6));
    } catch {
      setErrorMsg('Không thể đọc ảnh chụp slide đã chọn. Hãy thử định dạng .png hoặc .jpg.');
    }
    e.target.value = '';
  };

  const handleRemoveSlideImage = (idx: number) => {
    setSlideImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleStartVersionRecheck = (baseSession: AuditSession) => {
    setRecheckFromSessionId(baseSession.id);
    setFileName('');
    setDraftText('');
    setFileBase64(undefined);
    setFileMimeType(undefined);
    setSlideImages([]);
    setErrorMsg(null);
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleLoadSample = () => {
    if (recheckSourceSession && workspaceType === 'study') {
      setFileName(SAMPLE_STUDY_V2_DRAFT.fileName);
      setDraftText(SAMPLE_STUDY_V2_DRAFT.text);
      setFileBase64(undefined);
      setFileMimeType(undefined);
      setErrorMsg(null);
      return;
    }
    const sample = workspaceType === 'work' ? SAMPLE_WORK_DRAFT : SAMPLE_STUDY_DRAFT;
    setFileName(sample.fileName);
    setDraftText(sample.text);
    setFileBase64(undefined);
    setFileMimeType(undefined);
    setErrorMsg(null);
  };

  const handleRunAudit = async () => {
    if (!selectedDeliverable) return;
    if (!draftText.trim() && !fileBase64 && slideImages.length === 0) {
      setErrorMsg(
        'Vui lòng tải tệp, đính kèm ảnh chụp slide hoặc dán nội dung bản nháp trước khi chạy kiểm duyệt.'
      );
      return;
    }

    setAuditing(true);
    setAuditStepIndex(0);
    setErrorMsg(null);

    const stepInterval = window.setInterval(() => {
      setAuditStepIndex((prev) => (prev < AUDIT_STAGES.length - 1 ? prev + 1 : prev));
    }, 650);

    try {
      const res = await runAiAudit({
        deliverable: selectedDeliverable,
        rules: linkedRules,
        fileName: fileName.trim(),
        fileText: draftText,
        fileBase64,
        fileMimeType,
        slideImages: slideImages.map((img) => ({
          name: img.name,
          base64: img.base64,
          mimeType: img.mimeType,
        })),
        briefText: workspaceType === 'work' ? selectedBrief?.text || '' : '',
        briefTitle: workspaceType === 'work' ? selectedBrief?.rawTitle || '' : '',
        previousIssues: previousIssuesForRecheck,
        workspaceType,
      });

      const nextVersion = (latestSession?.version_number || 0) + 1;
      const sessionId = generateId('audit');
      const resolvedManualIds = (res.manual_rules || manualRules).map((r) => r.id);

      const newSession: AuditSession = {
        id: sessionId,
        deliverable_id: selectedDeliverable.id,
        space_id: selectedDeliverable.space_id,
        file_name:
          fileName.trim() ||
          (slideImages.length > 0 ? `${slideImages.length} ảnh chụp slide` : '(Bản dán trực tiếp)'),
        version_number: nextVersion,
        readiness_score: res.readiness_score,
        previous_session_id: recheckSourceSession?.id || null,
        previous_readiness_score: recheckSourceSession?.readiness_score ?? null,
        brief_reference_title: workspaceType === 'work' ? selectedBrief?.rawTitle || '' : '',
        slide_image_count: slideImages.length,
        engine: res.engine,
        engine_note: res.engine_note,
        summary: res.summary,
        manual_rule_ids: resolvedManualIds,
        manual_checked_ids: [],
        manual_checklist_json: resolvedManualIds.map((rule_id) => ({
          rule_id,
          checked: false,
        })),
        pii_masked_count: res.pii_masked_count || 0,
        created_at: new Date().toISOString(),
      };

      const newItems: AuditItem[] = (res.items || []).map((it) => ({
        id: generateId('aitem'),
        session_id: sessionId,
        rule_id: it.rule_id,
        rule_content: it.rule_content,
        status: it.status,
        location: it.location,
        evidence_quote: it.evidence_quote,
        fix_suggestion: it.fix_suggestion,
        is_technical: it.is_technical,
        cluster: it.cluster,
        is_resolved: Boolean(it.is_resolved),
      }));

      onSaveAuditSession(newSession, newItems);
      setActiveSessionId(sessionId);
      setRecheckFromSessionId(null);
      setStatusFilter('all');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi chạy kiểm duyệt.');
    } finally {
      window.clearInterval(stepInterval);
      setAuditing(false);
    }
  };

  const isWork = workspaceType === 'work';
  const accentBtn = isWork
    ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
    : 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  const nextVersionNumber = (latestSession?.version_number || 0) + 1;

  return (
    <div ref={formTopRef} className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      {/* Header */}
      <div className="pb-5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#FFFFFF]">
            AI Kiểm duyệt Đa phương thức (Pre-flight &amp; QA Auditor)
          </h1>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Kiểm tra định dạng &amp; Regex tên tệp, chấm song song 3 cụm (Hình thức · Nội dung · Tính nhất quán), đối chiếu Brief gốc và xác minh khắc phục theo phiên bản (v1 → v2).
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoadSample}
          className="px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {recheckSourceSession && !isWork
            ? 'Nạp bản nháp mẫu v2 (đã sửa lỗi)'
            : 'Nạp bản nháp mẫu (có cài sẵn lỗi)'}
        </button>
      </div>

      {/* Version Re-check Active Banner */}
      {recheckSourceSession && (
        <div className="bg-[#161616] border border-[#0099FF]/50 rounded-md px-5 py-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#FFFFFF] flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-[#38BDF8]" strokeWidth={1.5} />
              <span>
                Đang ở chế độ Kiểm tra lại theo phiên bản: v{recheckSourceSession.version_number} (
                {recheckSourceSession.readiness_score}%) → v{nextVersionNumber}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRecheckFromSessionId(null)}
              className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              Hủy chế độ Re-check
            </button>
          </div>
          <p className="text-xs text-[#A1A1AA]">
            Hệ thống sẽ gửi kèm{' '}
            <span className="font-mono font-semibold text-[#FFFFFF]">
              {previousIssuesForRecheck.length} lỗi / cảnh báo
            </span>{' '}
            của phiên v{recheckSourceSession.version_number} để xác minh từng điểm đã khắc phục hay chưa và đánh dấu{' '}
            <span className="font-mono text-emerald-400">Đã khắc phục</span>.
          </p>
        </div>
      )}

      {/* Input Card: Deliverable, Draft, Slide Screenshots & Work Mode Brief */}
      <div className="bg-[#111111] border border-white/[0.08] rounded-md p-6 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-semibold text-[#FFFFFF] mb-1.5">
              1. Chọn đầu việc cần kiểm duyệt
            </label>
            <select
              value={selectedDeliverable?.id || ''}
              onChange={(e) => {
                setSelectedDeliverableId(e.target.value);
                setActiveSessionId(null);
                setRecheckFromSessionId(null);
                setSelectedBriefRef('');
              }}
              className="w-full px-3 py-2 text-sm bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
            >
              {deliverables.map((d) => {
                const sp = spaceMap.get(d.space_id);
                return (
                  <option key={d.id} value={d.id}>
                    [{sp?.code || 'CHUNG'}] {d.title}
                  </option>
                );
              })}
            </select>

            {selectedDeliverable && (
              <div className="mt-2.5 text-xs text-[#A1A1AA] space-y-1">
                <div className="tabular-nums">
                  Quy tắc liên kết:{' '}
                  <span className="text-[#FFFFFF] font-medium">
                    {autoRules.length} tự động (auto)
                  </span>{' '}
                  ·{' '}
                  <span className="text-[#FFFFFF] font-medium">
                    {manualRules.length} kiểm thủ công (manual)
                  </span>
                </div>
                {selectedDeliverable.required_format && (
                  <div>
                    Định dạng yêu cầu:{' '}
                    <span className="font-mono text-[#FFFFFF]">
                      {selectedDeliverable.required_format}
                    </span>
                  </div>
                )}
                {selectedDeliverable.naming_pattern && (
                  <div className="break-all">
                    Regex đặt tên:{' '}
                    <span className="font-mono text-[#FFFFFF]">
                      {selectedDeliverable.naming_pattern}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#FFFFFF] mb-1.5">
              2. Tên tệp nộp &amp; tải tệp văn bản (Zero Retention)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder={
                  isWork
                    ? 'VD: NovaRetail_Proposal_Q4_v1.pdf'
                    : 'VD: 21520123_NguyenAn_NCKH301_CuoiKy.pdf'
                }
                className="flex-1 px-3 py-2 text-sm font-mono bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
              />
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer whitespace-nowrap shrink-0">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                {extractingFile ? 'Đang đọc...' : 'Tải tệp'}
                <input
                  type="file"
                  accept=".pdf,.docx,.pptx,.txt,.md"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-[#A1A1AA]">
              Hỗ trợ <span className="font-mono">.pdf, .docx, .pptx, .txt</span> đọc trực tiếp trên trình duyệt; bản nháp không lưu vào Supabase Storage.
            </p>
          </div>
        </div>

        {/* Multimodal Slide Screenshot Uploader + Work Mode Brief Selector */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-white/[0.08]">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#FFFFFF]">
                3. Đính kèm ảnh chụp Slide / Trang tài liệu (Đa phương thức)
              </label>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#FFFFFF] bg-[#161616] border border-white/[0.08] rounded hover:bg-white/[0.06] cursor-pointer whitespace-nowrap">
                <ImageIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thêm ảnh (.png/.jpg)
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  onChange={handleSlideImagesChange}
                  className="hidden"
                />
              </label>
            </div>
            <p className="text-[11px] text-[#A1A1AA]">
              Tối đa 6 ảnh để AI chấm bố cục, mật độ chữ và bảng biểu trực quan. Ảnh chỉ mã hóa tạm thời trên trình duyệt (Zero Retention).
            </p>

            {slideImages.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {slideImages.map((img, idx) => (
                  <div
                    key={`${img.name}-${idx}`}
                    className="relative w-24 border border-white/[0.08] rounded bg-[#161616] p-1"
                  >
                    {img.previewUrl && (
                      <img
                        src={img.previewUrl}
                        alt={img.name}
                        className="w-full h-14 object-cover rounded-sm"
                      />
                    )}
                    <div className="mt-1 text-[10px] font-mono text-[#A1A1AA] truncate">
                      {img.name}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSlideImage(idx)}
                      aria-label={`Gỡ ảnh ${img.name}`}
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#0099FF] text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" strokeWidth={2} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Work Mode Brief Cross-Check Selector */}
          {isWork ? (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#FFFFFF]">
                4. Đối chiếu chéo với Brief gốc (My Work Mode)
              </label>
              <select
                value={selectedBriefRef}
                onChange={(e) => setSelectedBriefRef(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
              >
                <option value="">-- Không đối chiếu Brief gốc --</option>
                {briefCandidates.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.title}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#A1A1AA]">
                AI sẽ đối chiếu chéo yêu cầu của Brief gốc với tên đối tác, KPI và số liệu trong bản nháp bàn giao.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#FFFFFF]">
                4. Kiểm tra lại theo phiên bản (Version Re-check)
              </div>
              {latestSession ? (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#161616] border border-white/[0.08] rounded-md px-3.5 py-2.5">
                  <span className="text-xs text-[#A1A1AA]">
                    Phiên gần nhất:{' '}
                    <span className="font-mono font-semibold text-[#FFFFFF]">
                      v{latestSession.version_number} ({latestSession.readiness_score}%)
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStartVersionRecheck(latestSession)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    Tải lên phiên bản tiếp theo (v{nextVersionNumber})
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-[#A1A1AA]">
                  Sau khi hoàn tất phiên kiểm duyệt v1, bạn có thể nạp bản sửa v2 để hệ thống tự động đối soát điểm đã khắc phục.
                </p>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#FFFFFF] mb-1.5">
            Nội dung văn bản bản nháp
          </label>
          <textarea
            rows={7}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Dán nội dung bài tiểu luận, báo cáo hoặc tải tệp từ máy để hệ thống tự bóc tách..."
            className="w-full px-3.5 py-2.5 text-sm leading-relaxed bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF] placeholder:text-[#5C5A54]/65 focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
          />
        </div>

        {errorMsg && (
          <div className="px-4 py-2.5 text-xs text-red-400 bg-red-500/10 border border-red-500/35 rounded-md">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
          <div className="text-xs text-[#A1A1AA] flex flex-wrap items-center gap-x-3 gap-y-1">
            {fileBase64 ? (
              <span className="font-mono text-[#FFFFFF]">
                Đã đính kèm PDF nhị phân ({fileName})
              </span>
            ) : (
              <span className="tabular-nums">
                Độ dài văn bản: {draftText.trim() ? draftText.trim().split(/\s+/).length : 0} từ
              </span>
            )}
            {slideImages.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#FFFFFF]">
                  {slideImages.length} ảnh slide đính kèm
                </span>
              </>
            )}
            {selectedBrief && isWork && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400 font-medium">
                  Đối chiếu Brief: {selectedBrief.rawTitle}
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={auditing || !selectedDeliverable}
            onClick={handleRunAudit}
            className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-md transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap ${accentBtn}`}
          >
            {auditing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                Đang chạy kiểm duyệt...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
                {recheckSourceSession
                  ? `Chạy kiểm duyệt lại (v${nextVersionNumber})`
                  : 'Chạy kiểm duyệt trước khi nộp'}
              </>
            )}
          </button>
        </div>

        {/* 3-Stage Live Progress Bar */}
        {auditing && (
          <div className="bg-[#161616] border border-white/[0.08] rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#FFFFFF]">
                Tiến trình đường ống AI Kiểm duyệt song song
              </span>
              <span className="font-mono tabular-nums text-[#A1A1AA]">
                Chặng {auditStepIndex + 1}/{AUDIT_STAGES.length}
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  isWork ? 'bg-[#0099FF]' : 'bg-[#0099FF]'
                }`}
                style={{ width: `${Math.round(((auditStepIndex + 1) / AUDIT_STAGES.length) * 100)}%` }}
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {AUDIT_STAGES.map((stage, idx) => (
                <div
                  key={stage}
                  className={`text-xs px-2.5 py-2 rounded border ${
                    idx < auditStepIndex
                      ? 'bg-[#111111] border-emerald-500/35 text-emerald-400'
                      : idx === auditStepIndex
                        ? 'bg-[#111111] border-white/[0.18] text-[#FFFFFF] font-medium'
                        : 'bg-[#161616] border-white/[0.08] text-[#888888]'
                  }`}
                >
                  {stage}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Audit Report & Separate Manual Quick Checklist */}
      {displayedSession && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Evidence-Based Audit Report */}
          <div className="lg:col-span-8 space-y-4">
            {/* Readiness Score Header Block */}
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                    <span className="font-mono font-semibold text-[#FFFFFF]">
                      Phiên kiểm v{displayedSession.version_number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono truncate">{displayedSession.file_name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatVnDateTime(displayedSession.created_at)}
                    </span>
                  </div>

                  {/* Score Comparison Delta when Version Re-check */}
                  {displayedSession.previous_readiness_score != null && (
                    <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 bg-[#161616] border border-white/[0.08] rounded text-xs font-mono tabular-nums">
                      <span className="text-[#A1A1AA]">
                        v{Math.max(1, displayedSession.version_number - 1)}:{' '}
                        {displayedSession.previous_readiness_score}%
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                      <span className="font-semibold text-[#FFFFFF]">
                        v{displayedSession.version_number}: {displayedSession.readiness_score}%
                      </span>
                      {(() => {
                        const delta =
                          displayedSession.readiness_score -
                          displayedSession.previous_readiness_score;
                        const deltaStr = delta >= 0 ? `+${delta}%` : `${delta}%`;
                        return (
                          <span
                            className={
                              delta >= 0
                                ? 'text-emerald-400 font-semibold'
                                : 'text-red-400 font-semibold'
                            }
                          >
                            ({deltaStr})
                          </span>
                        );
                      })()}
                      {counts.resolved > 0 && (
                        <>
                          <span aria-hidden="true" className="text-[#A1A1AA]">
                            ·
                          </span>
                          <span className="text-emerald-400">
                            Đã khắc phục {counts.resolved} lỗi
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  <p className="mt-2 text-sm text-[#FFFFFF] leading-relaxed">
                    {displayedSession.summary}
                  </p>
                  <p className="mt-1 text-xs text-[#A1A1AA]">
                    {displayedSession.engine_note}
                    {displayedSession.slide_image_count
                      ? ` Đã thẩm định trực quan ${displayedSession.slide_image_count} ảnh slide.`
                      : ''}
                    {displayedSession.brief_reference_title
                      ? ` Đã đối chiếu chéo với Brief "${displayedSession.brief_reference_title}".`
                      : ''}
                    {displayedSession.pii_masked_count
                      ? ` Đã tự động che ${displayedSession.pii_masked_count} thông tin nhạy cảm (PII).`
                      : ''}
                  </p>
                </div>

                <div className="sm:text-right shrink-0 sm:pl-5 sm:border-l border-white/[0.08]">
                  <div className="text-xs text-[#A1A1AA]">Điểm sẵn sàng</div>
                  <div
                    className={`mt-0.5 text-3xl font-semibold font-mono tabular-nums ${
                      displayedSession.readiness_score >= 85
                        ? 'text-emerald-400'
                        : displayedSession.readiness_score >= 60
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }`}
                  >
                    {displayedSession.readiness_score}%
                  </div>
                </div>
              </div>

              {/* Filter & Version Re-check Row */}
              <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center p-0.5 bg-[#1C1C1C] rounded-md border border-white/[0.08]">
                  {(
                    [
                      ['all', `Tất cả (${allSessionItems.length})`],
                      ['fail', `Đỏ · Vi phạm (${counts.fail})`],
                      ['warning', `Vàng · Cảnh báo (${counts.warning})`],
                      ['pass', `Xanh · Đạt (${counts.pass})`],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        statusFilter === val
                          ? 'bg-[#111111] text-[#FFFFFF]'
                          : 'text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleStartVersionRecheck(displayedSession)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                    Tải lên phiên bản tiếp theo (v{nextVersionNumber})
                  </button>

                  {selectedDeliverable && (
                    <button
                      type="button"
                      onClick={() => onMarkDeliverableAudited(selectedDeliverable.id)}
                      className="text-xs font-medium text-[#38BDF8] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Chuyển sang &ldquo;{isWork ? 'Đã qua AI QA' : 'Đã qua AI Audit'}&rdquo;
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Findings List */}
            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {displayedItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#A1A1AA]">
                  Không có mục nào thuộc nhóm trạng thái này.
                </div>
              ) : (
                displayedItems.map((item) => {
                  const meta = getAuditStatusMeta(item.status);
                  const Icon =
                    item.status === 'fail'
                      ? XCircle
                      : item.status === 'warning'
                        ? AlertTriangle
                        : CheckCircle2;
                  const clusterLabel = item.cluster
                    ? CLUSTER_LABELS[item.cluster]
                    : item.is_technical
                      ? 'Kỹ thuật tệp'
                      : 'Đối soát nội dung';

                  return (
                    <div key={item.id} className="p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
                            <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                            {meta.label}
                          </span>
                          {item.is_resolved && (
                            <>
                              <span aria-hidden="true" className="text-[#A1A1AA]">
                                ·
                              </span>
                              <span className="font-mono text-emerald-400 font-semibold">
                                Đã khắc phục từ phiên trước
                              </span>
                            </>
                          )}
                        </div>
                        <span className="text-[#A1A1AA]">
                          {clusterLabel} ·{' '}
                          <span className="font-mono text-[#FFFFFF]">{item.location}</span>
                        </span>
                      </div>

                      <div className="text-sm font-medium text-[#FFFFFF]">
                        {item.rule_content}
                      </div>

                      <div className="bg-[#161616] border border-white/[0.08] rounded px-3.5 py-2.5 text-xs text-[#A1A1AA] space-y-1">
                        <div className="font-medium text-[#FFFFFF]">Bằng chứng trích dẫn:</div>
                        <div className="font-mono text-[12px] text-[#FFFFFF] break-words">
                          {item.evidence_quote}
                        </div>
                      </div>

                      <div className="text-xs text-[#FFFFFF] leading-relaxed">
                        <span className="font-semibold text-[#A1A1AA]">Hướng dẫn khắc phục: </span>
                        {item.fix_suggestion}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right 4 cols: Separate Quick Checklist (Manual Rules) + Version History */}
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-3.5">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#A1A1AA]" strokeWidth={1.5} />
                  <h3 className="text-sm font-semibold text-[#FFFFFF]">
                    Quick Checklist (Thủ công)
                  </h3>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#A1A1AA]">
                  {displayedSession.manual_checked_ids.length}/{sessionManualRules.length}
                </span>
              </div>

              <p className="text-xs text-[#A1A1AA]">
                Các quy tắc thuộc chế độ <span className="font-mono">manual</span> (hành vi, thiết bị, gửi email) được lưu trạng thái vào phiên kiểm duyệt.
              </p>

              {sessionManualRules.length === 0 ? (
                <p className="text-xs text-[#A1A1AA] py-2">
                  Không gian này chưa có quy tắc thủ công (manual) nào.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {sessionManualRules.map((rule) => {
                    const checked = displayedSession.manual_checked_ids.includes(rule.id);
                    return (
                      <label
                        key={rule.id}
                        className="flex items-start gap-2.5 p-2.5 rounded border border-white/[0.08] bg-[#161616] hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleManualCheck(displayedSession.id, rule.id)}
                          className="mt-0.5 accent-[#0099FF]"
                        />
                        <span
                          className={`text-xs leading-relaxed ${
                            checked ? 'line-through text-[#A1A1AA]' : 'text-[#FFFFFF]'
                          }`}
                        >
                          {rule.content}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Audit Session Version History */}
            {sessionsForDeliverable.length > 0 && (
              <div className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-3">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2.5">
                  <FileText className="w-4 h-4 text-[#A1A1AA]" strokeWidth={1.5} />
                  <h3 className="text-sm font-semibold text-[#FFFFFF]">
                    Lịch sử phiên kiểm duyệt
                  </h3>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {sessionsForDeliverable.map((sess) => {
                    const isCurr = displayedSession.id === sess.id;
                    return (
                      <button
                        key={sess.id}
                        type="button"
                        onClick={() => setActiveSessionId(sess.id)}
                        className={`w-full text-left py-2.5 px-2 rounded transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          isCurr ? 'bg-[#1C1C1C]/90' : 'hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#FFFFFF] font-mono truncate">
                            v{sess.version_number} · {sess.file_name}
                          </div>
                          <div className="text-[11px] text-[#A1A1AA] font-mono tabular-nums mt-0.5">
                            {formatVnDateTime(sess.created_at)}
                            {sess.previous_readiness_score != null
                              ? ` · từ ${sess.previous_readiness_score}%`
                              : ''}
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#FFFFFF] shrink-0">
                          {sess.readiness_score}%
                        </span>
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
  );
}
