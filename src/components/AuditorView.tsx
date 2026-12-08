import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FileText,
  Loader2,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditItem,
  AuditSession,
  AuditStatus,
  Deliverable,
  DocumentItem,
  Space,
  WorkspaceType,
} from '../types/schema';
import { extractBrowserFilePayload, runAiAudit } from '../services/ai';
import { generateId } from '../services/storage';
import { formatVnDateTime, getAuditStatusMeta } from '../utils/format';

interface AuditorViewProps {
  workspaceType: WorkspaceType;
  spaces: Space[];
  deliverables: Deliverable[];
  rules: AtomicRule[];
  auditSessions: AuditSession[];
  auditItems: AuditItem[];
  initialDeliverableId?: string;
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

const AUDIT_STEPS = [
  'Kiểm tra định dạng tệp và biểu thức chính quy (Regex) tên tệp',
  'Phân tách quy tắc tự động (auto) và danh mục kiểm tra thực địa (manual)',
  'Thẩm định nội dung bản nháp theo từng quy tắc có chứng cứ',
  'Tổng hợp điểm sẵn sàng và xóa bản nháp tạm thời (Zero Retention)',
];

export function AuditorView({
  workspaceType,
  spaces,
  deliverables,
  rules,
  auditSessions,
  auditItems,
  initialDeliverableId,
  prefillDocument,
  onSaveAuditSession,
  onToggleManualCheck,
  onMarkDeliverableAudited,
}: AuditorViewProps) {
  const [selectedDeliverableId, setSelectedDeliverableId] = useState<string>(
    initialDeliverableId || deliverables[0]?.id || ''
  );
  const [fileName, setFileName] = useState('');
  const [draftText, setDraftText] = useState('');
  const [fileBase64, setFileBase64] = useState<string | undefined>(undefined);
  const [fileMimeType, setFileMimeType] = useState<string | undefined>(undefined);
  const [extractingFile, setExtractingFile] = useState(false);

  const [auditing, setAuditing] = useState(false);
  const [auditStepIndex, setAuditStepIndex] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | AuditStatus>('all');

  useEffect(() => {
    if (initialDeliverableId) {
      setSelectedDeliverableId(initialDeliverableId);
    } else if (
      deliverables.length > 0 &&
      !deliverables.some((d) => d.id === selectedDeliverableId)
    ) {
      setSelectedDeliverableId(deliverables[0].id);
    }
  }, [initialDeliverableId, deliverables, selectedDeliverableId]);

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

  const sessionsForDeliverable = useMemo(() => {
    if (!selectedDeliverable) return [];
    return auditSessions
      .filter((s) => s.deliverable_id === selectedDeliverable.id)
      .sort((a, b) => b.version_number - a.version_number);
  }, [auditSessions, selectedDeliverable]);

  const displayedSession = useMemo(() => {
    if (activeSessionId) {
      const found = sessionsForDeliverable.find((s) => s.id === activeSessionId);
      if (found) return found;
    }
    return sessionsForDeliverable[0] || null;
  }, [sessionsForDeliverable, activeSessionId]);

  const displayedItems = useMemo(() => {
    if (!displayedSession) return [];
    const raw = auditItems.filter((it) => it.session_id === displayedSession.id);
    const order: Record<AuditStatus, number> = { fail: 0, warning: 1, pass: 2 };
    return raw
      .filter((it) => statusFilter === 'all' || it.status === statusFilter)
      .sort((a, b) => {
        if (Boolean(a.is_technical) !== Boolean(b.is_technical)) {
          return a.is_technical ? -1 : 1;
        }
        return order[a.status] - order[b.status];
      });
  }, [displayedSession, auditItems, statusFilter]);

  const allSessionItems = useMemo(() => {
    if (!displayedSession) return [];
    return auditItems.filter((it) => it.session_id === displayedSession.id);
  }, [displayedSession, auditItems]);

  const counts = useMemo(() => {
    return {
      fail: allSessionItems.filter((i) => i.status === 'fail').length,
      warning: allSessionItems.filter((i) => i.status === 'warning').length,
      pass: allSessionItems.filter((i) => i.status === 'pass').length,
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

  const handleLoadSample = () => {
    const sample = workspaceType === 'work' ? SAMPLE_WORK_DRAFT : SAMPLE_STUDY_DRAFT;
    setFileName(sample.fileName);
    setDraftText(sample.text);
    setFileBase64(undefined);
    setFileMimeType(undefined);
    setErrorMsg(null);
  };

  const handleRunAudit = async () => {
    if (!selectedDeliverable) return;
    if (!draftText.trim() && !fileBase64) {
      setErrorMsg('Vui lòng tải tệp hoặc dán nội dung bản nháp trước khi chạy kiểm duyệt.');
      return;
    }

    setAuditing(true);
    setAuditStepIndex(0);
    setErrorMsg(null);

    const stepInterval = window.setInterval(() => {
      setAuditStepIndex((prev) => (prev < AUDIT_STEPS.length - 1 ? prev + 1 : prev));
    }, 650);

    try {
      const res = await runAiAudit({
        deliverable: selectedDeliverable,
        rules: linkedRules,
        fileName: fileName.trim(),
        fileText: draftText,
        fileBase64,
        fileMimeType,
        workspaceType,
      });

      const nextVersion = (sessionsForDeliverable[0]?.version_number || 0) + 1;
      const sessionId = generateId('audit');
      const newSession: AuditSession = {
        id: sessionId,
        deliverable_id: selectedDeliverable.id,
        space_id: selectedDeliverable.space_id,
        file_name: fileName.trim() || '(Bản dán trực tiếp)',
        version_number: nextVersion,
        readiness_score: res.readiness_score,
        engine: res.engine,
        engine_note: res.engine_note,
        summary: res.summary,
        manual_rule_ids: (res.manual_rules || manualRules).map((r) => r.id),
        manual_checked_ids: [],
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
      }));

      onSaveAuditSession(newSession, newItems);
      setActiveSessionId(sessionId);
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
    ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
    : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      {/* Header */}
      <div className="pb-5 border-b border-[#E2DFD7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#1A1A1A]">
            AI Kiểm duyệt trước khi nộp (Pre-flight Auditor)
          </h1>
          <p className="mt-1 text-xs text-[#5C5A54]">
            Kiểm tra định dạng & Regex tên tệp trước, sau đó rà soát nội dung có trích dẫn bằng chứng theo tập quy tắc tích lũy và tách riêng bảng kiểm thủ công.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoadSample}
          className="px-3.5 py-2 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Nạp bản nháp mẫu (có cài sẵn lỗi)
        </button>
      </div>

      {/* Step 1 & 2: Target Deliverable + Draft Upload/Paste */}
      <div className="bg-white border border-[#E2DFD7] rounded-md p-6 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-semibold text-[#1A1A1A] mb-1.5">
              1. Chọn đầu việc cần kiểm duyệt
            </label>
            <select
              value={selectedDeliverable?.id || ''}
              onChange={(e) => {
                setSelectedDeliverableId(e.target.value);
                setActiveSessionId(null);
              }}
              className="w-full px-3 py-2 text-sm bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-[#1A1A1A] focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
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
              <div className="mt-2.5 text-xs text-[#5C5A54] space-y-1">
                <div className="tabular-nums">
                  Quy tắc liên kết:{' '}
                  <span className="text-[#1A1A1A] font-medium">
                    {autoRules.length} tự động (auto)
                  </span>{' '}
                  ·{' '}
                  <span className="text-[#1A1A1A] font-medium">
                    {manualRules.length} kiểm thủ công (manual)
                  </span>
                </div>
                {selectedDeliverable.required_format && (
                  <div>
                    Định dạng yêu cầu:{' '}
                    <span className="font-mono text-[#1A1A1A]">
                      {selectedDeliverable.required_format}
                    </span>
                  </div>
                )}
                {selectedDeliverable.naming_pattern && (
                  <div className="break-all">
                    Regex đặt tên:{' '}
                    <span className="font-mono text-[#1A1A1A]">
                      {selectedDeliverable.naming_pattern}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1A1A1A] mb-1.5">
              2. Tên tệp nộp (dùng để kiểm tra định dạng & Regex)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder={
                  workspaceType === 'work'
                    ? 'VD: NovaRetail_Proposal_Q4_v1.pdf'
                    : 'VD: 21520123_NguyenAn_NCKH301_CuoiKy.pdf'
                }
                className="flex-1 px-3 py-2 text-sm font-mono bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-[#1A1A1A] focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
              />
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] cursor-pointer whitespace-nowrap shrink-0">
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
            <p className="mt-2 text-xs text-[#5C5A54]">
              Hỗ trợ <span className="font-mono">.pdf, .docx, .pptx, .txt</span> hoặc dán trực tiếp văn bản bên dưới. Chính sách Zero Retention: bản nháp không lưu trên máy chủ.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#1A1A1A] mb-1.5">
            3. Nội dung văn bản bản nháp
          </label>
          <textarea
            rows={7}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Dán nội dung bài tiểu luận, báo cáo hoặc tải tệp từ máy để hệ thống tự bóc tách..."
            className="w-full px-3.5 py-2.5 text-sm leading-relaxed bg-[#F7F6F2] border border-[#E2DFD7] rounded-md text-[#1A1A1A] placeholder:text-[#5C5A54]/65 focus:outline-none focus:bg-white focus:border-[#1E3A5F]"
          />
        </div>

        {errorMsg && (
          <div className="px-4 py-2.5 text-xs text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-md">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2DFD7]">
          <div className="text-xs text-[#5C5A54]">
            {fileBase64 ? (
              <span className="font-mono text-[#1A1A1A]">
                Đã đính kèm tệp PDF nhị phân ({fileName}) cho đường ống thẩm định.
              </span>
            ) : (
              <span className="tabular-nums">
                Độ dài văn bản hiện tại:{' '}
                {draftText.trim() ? draftText.trim().split(/\s+/).length : 0} từ
              </span>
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
                Chạy kiểm duyệt trước khi nộp
              </>
            )}
          </button>
        </div>

        {/* Live Step Progress */}
        {auditing && (
          <div className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-md p-4 space-y-2">
            <div className="text-xs font-semibold text-[#1A1A1A]">
              Tiến trình đường ống AI Kiểm duyệt
            </div>
            {AUDIT_STEPS.map((step, idx) => (
              <div
                key={step}
                className={`text-xs flex items-center gap-2 ${
                  idx < auditStepIndex
                    ? 'text-[#166534]'
                    : idx === auditStepIndex
                      ? 'text-[#1A1A1A] font-medium'
                      : 'text-[#5C5A54]/60'
                }`}
              >
                <span className="font-mono tabular-nums">0{idx + 1}.</span>
                <span>{step}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit Report & Separate Manual Quick Checklist */}
      {displayedSession && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Evidence-Based Audit Report */}
          <div className="lg:col-span-8 space-y-4">
            {/* Readiness Score Header Block */}
            <div className="bg-white border border-[#E2DFD7] rounded-md p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5A54]">
                    <span className="font-mono font-semibold text-[#1A1A1A]">
                      Phiên kiểm v{displayedSession.version_number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{displayedSession.file_name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatVnDateTime(displayedSession.created_at)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-[#1A1A1A] leading-relaxed">
                    {displayedSession.summary}
                  </p>
                  <p className="mt-1 text-xs text-[#5C5A54]">
                    {displayedSession.engine_note}
                    {displayedSession.pii_masked_count
                      ? ` Đã tự động che ${displayedSession.pii_masked_count} thông tin nhạy cảm (PII) trước khi gửi phân tích.`
                      : ''}
                  </p>
                </div>

                <div className="sm:text-right shrink-0 sm:pl-5 sm:border-l border-[#E2DFD7]">
                  <div className="text-xs text-[#5C5A54]">Điểm sẵn sàng</div>
                  <div
                    className={`mt-0.5 text-3xl font-semibold font-mono tabular-nums ${
                      displayedSession.readiness_score >= 85
                        ? 'text-[#166534]'
                        : displayedSession.readiness_score >= 60
                          ? 'text-[#B54708]'
                          : 'text-[#B42318]'
                    }`}
                  >
                    {displayedSession.readiness_score}%
                  </div>
                </div>
              </div>

              {/* Filter & Summary Row */}
              <div className="pt-4 border-t border-[#E2DFD7] flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center p-0.5 bg-[#EFECE6] rounded-md border border-[#E2DFD7]">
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
                          ? 'bg-white text-[#1A1A1A]'
                          : 'text-[#5C5A54] hover:text-[#1A1A1A]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {selectedDeliverable && (
                  <button
                    type="button"
                    onClick={() => onMarkDeliverableAudited(selectedDeliverable.id)}
                    className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Chuyển đầu việc sang &ldquo;{isWork ? 'Đã qua AI QA' : 'Đã qua AI Audit'}&rdquo;
                  </button>
                )}
              </div>
            </div>

            {/* Findings List */}
            <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
              {displayedItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5C5A54]">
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

                  return (
                    <div key={item.id} className="p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
                          <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                          {meta.label}
                        </span>
                        <span className="text-[#5C5A54]">
                          {item.is_technical ? 'Kiểm tra kỹ thuật tệp' : 'Đối soát nội dung'} ·{' '}
                          <span className="font-mono text-[#1A1A1A]">{item.location}</span>
                        </span>
                      </div>

                      <div className="text-sm font-medium text-[#1A1A1A]">
                        {item.rule_content}
                      </div>

                      <div className="bg-[#F7F6F2] border border-[#E2DFD7] rounded px-3.5 py-2.5 text-xs text-[#5C5A54] space-y-1">
                        <div className="font-medium text-[#1A1A1A]">Bằng chứng trích dẫn:</div>
                        <div className="font-mono text-[12px] text-[#1A1A1A] break-words">
                          {item.evidence_quote}
                        </div>
                      </div>

                      <div className="text-xs text-[#1A1A1A] leading-relaxed">
                        <span className="font-semibold text-[#5C5A54]">Hướng dẫn khắc phục: </span>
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
            <div className="bg-white border border-[#E2DFD7] rounded-md p-5 space-y-3.5">
              <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-3">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#5C5A54]" strokeWidth={1.5} />
                  <h3 className="text-sm font-semibold text-[#1A1A1A]">
                    Quick Checklist (Thủ công)
                  </h3>
                </div>
                <span className="text-xs font-mono tabular-nums text-[#5C5A54]">
                  {displayedSession.manual_checked_ids.length}/{sessionManualRules.length}
                </span>
              </div>

              <p className="text-xs text-[#5C5A54]">
                Các quy tắc thuộc chế độ <span className="font-mono">manual</span> (hành vi, thiết bị, gửi email) được tách riêng để tự tích chọn trước giờ nộp.
              </p>

              {sessionManualRules.length === 0 ? (
                <p className="text-xs text-[#5C5A54] py-2">
                  Không gian này chưa có quy tắc thủ công (manual) nào.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {sessionManualRules.map((rule) => {
                    const checked = displayedSession.manual_checked_ids.includes(rule.id);
                    return (
                      <label
                        key={rule.id}
                        className="flex items-start gap-2.5 p-2.5 rounded border border-[#E2DFD7] bg-[#F7F6F2] hover:bg-[#EFECE6]/70 transition-colors cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleManualCheck(displayedSession.id, rule.id)}
                          className="mt-0.5 accent-[#1E3A5F]"
                        />
                        <span
                          className={`text-xs leading-relaxed ${
                            checked ? 'line-through text-[#5C5A54]' : 'text-[#1A1A1A]'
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
              <div className="bg-white border border-[#E2DFD7] rounded-md p-5 space-y-3">
                <div className="flex items-center gap-2 border-b border-[#E2DFD7] pb-2.5">
                  <FileText className="w-4 h-4 text-[#5C5A54]" strokeWidth={1.5} />
                  <h3 className="text-sm font-semibold text-[#1A1A1A]">
                    Lịch sử phiên kiểm duyệt
                  </h3>
                </div>
                <div className="divide-y divide-[#E2DFD7]">
                  {sessionsForDeliverable.map((sess) => {
                    const isCurr = displayedSession.id === sess.id;
                    return (
                      <button
                        key={sess.id}
                        type="button"
                        onClick={() => setActiveSessionId(sess.id)}
                        className={`w-full text-left py-2.5 px-2 rounded transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          isCurr ? 'bg-[#EFECE6]/80' : 'hover:bg-[#F7F6F2]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#1A1A1A] font-mono">
                            v{sess.version_number} · {sess.file_name}
                          </div>
                          <div className="text-[11px] text-[#5C5A54] font-mono tabular-nums mt-0.5">
                            {formatVnDateTime(sess.created_at)}
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#1A1A1A]">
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
