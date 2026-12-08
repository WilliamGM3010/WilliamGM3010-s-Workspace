import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentFileType,
  DocumentItem,
  Space,
  WorkspaceType,
} from '../types/schema';
import { extractBrowserFilePayload } from '../services/ai';
import { generateId, uploadDocumentFile } from '../services/storage';
import { SEED_OWNER_ID } from '../data/seed';
import {
  extractMatchSnippet,
  formatVnDateShort,
  normalizeVietnamese,
} from '../utils/format';

interface DocumentRepositoryProps {
  workspaceId: string;
  workspaceType: WorkspaceType;
  spaces: Space[];
  documents: DocumentItem[];
  fixedSpaceId?: string;
  privacyMode: boolean;
  onAddDocument: (doc: DocumentItem) => void;
  onDeleteDocument: (docId: string) => void;
  onSendToAuditor?: (doc: DocumentItem) => void;
}

const FILE_TYPE_LABELS: Record<DocumentFileType, string> = {
  pdf: 'PDF',
  docx: 'DOCX',
  pptx: 'PPTX',
  image: 'Ảnh',
  link: 'Liên kết',
  txt: 'Văn bản',
};

const PHASE_OPTIONS_STUDY = ['Giữa kỳ', 'Cuối kỳ', 'NCKH', 'Bài giảng', 'Tham khảo'];
const PHASE_OPTIONS_WORK = ['Khởi động', 'Nội bộ', 'Bàn giao', 'Hợp đồng', 'SOP'];

export function DocumentRepository({
  workspaceId,
  workspaceType,
  spaces,
  documents,
  fixedSpaceId,
  privacyMode,
  onAddDocument,
  onDeleteDocument,
  onSendToAuditor,
}: DocumentRepositoryProps) {
  const [query, setQuery] = useState('');
  const [spaceFilter, setSpaceFilter] = useState<string>(fixedSpaceId || 'all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state
  const [newTitle, setNewTitle] = useState('');
  const [newSpaceId, setNewSpaceId] = useState(fixedSpaceId || spaces[0]?.id || '');
  const [newPhase, setNewPhase] = useState(
    workspaceType === 'work' ? 'Khởi động' : 'Cuối kỳ'
  );
  const [newFileType, setNewFileType] = useState<DocumentFileType>('pdf');
  const [newUrl, setNewUrl] = useState('');
  const [newTags, setNewTags] = useState('');
  const [newContent, setNewContent] = useState('');
  const [isSensitive, setIsSensitive] = useState(workspaceType === 'work');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const phaseOptions = workspaceType === 'work' ? PHASE_OPTIONS_WORK : PHASE_OPTIONS_STUDY;

  const effectiveSpaceFilter = fixedSpaceId || spaceFilter;

  const availablePhases = useMemo(() => {
    const set = new Set<string>(phaseOptions);
    documents.forEach((d) => {
      if (d.exam_or_phase_tag) set.add(d.exam_or_phase_tag);
    });
    return Array.from(set);
  }, [documents, phaseOptions]);

  const filteredDocs = useMemo(() => {
    const normQuery = normalizeVietnamese(query);
    const terms = normQuery.split(/\s+/).filter((t) => t.length >= 2);

    return documents
      .filter((doc) => {
        if (effectiveSpaceFilter !== 'all' && doc.space_id !== effectiveSpaceFilter) {
          return false;
        }
        if (phaseFilter !== 'all' && doc.exam_or_phase_tag !== phaseFilter) {
          return false;
        }
        if (typeFilter !== 'all' && doc.file_type !== typeFilter) {
          return false;
        }
        if (!normQuery) return true;

        const haystack = normalizeVietnamese(
          [
            doc.title,
            doc.exam_or_phase_tag,
            doc.summary_text,
            doc.content_text,
            doc.tags_array.join(' '),
            spaceMap.get(doc.space_id)?.name || '',
            spaceMap.get(doc.space_id)?.code || '',
          ].join(' ')
        );

        if (haystack.includes(normQuery)) return true;
        return terms.length > 0 && terms.every((t) => haystack.includes(t));
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [documents, effectiveSpaceFilter, phaseFilter, typeFilter, query, spaceMap]);

  const previewDoc = useMemo(
    () => documents.find((d) => d.id === previewDocId) || null,
    [documents, previewDocId]
  );

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setUploading(true);
    try {
      const extracted = await extractBrowserFilePayload(file);
      setNewTitle(extracted.fileName);
      setNewContent(extracted.text);
      const lower = extracted.fileName.toLowerCase();
      if (lower.endsWith('.pdf')) setNewFileType('pdf');
      else if (lower.endsWith('.docx')) setNewFileType('docx');
      else if (lower.endsWith('.pptx')) setNewFileType('pptx');
      else if (/\.(png|jpg|jpeg|webp)$/.test(lower)) setNewFileType('image');
      else setNewFileType('txt');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const targetSpaceId = fixedSpaceId || newSpaceId || spaces[0]?.id || '';
    const parsedTags = newTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    let resolvedUrl = newUrl.trim();
    if (selectedFile) {
      setUploading(true);
      try {
        const publicUrl = await uploadDocumentFile(selectedFile, targetSpaceId);
        if (publicUrl) {
          resolvedUrl = publicUrl;
        }
      } finally {
        setUploading(false);
      }
    }

    const summary =
      newContent.trim().slice(0, 160) ||
      `Tài liệu ${FILE_TYPE_LABELS[newFileType]} thuộc giai đoạn ${newPhase}.`;

    const doc: DocumentItem = {
      id: generateId('doc'),
      workspace_id: workspaceId,
      space_id: targetSpaceId,
      uploader_id: SEED_OWNER_ID,
      title: newTitle.trim(),
      file_url: resolvedUrl,
      file_type: newFileType,
      tags_array: parsedTags.length > 0 ? parsedTags : [newPhase.toLowerCase()],
      exam_or_phase_tag: newPhase,
      summary_text: summary,
      content_text:
        newContent.trim() ||
        `Liên kết tài liệu: ${resolvedUrl || newTitle.trim()}. Giai đoạn: ${newPhase}.`,
      is_sensitive: workspaceType === 'work' ? isSensitive : false,
      created_at: new Date().toISOString(),
    };

    onAddDocument(doc);
    setNewTitle('');
    setNewUrl('');
    setNewTags('');
    setNewContent('');
    setSelectedFile(null);
    setShowAddForm(false);
    setPreviewDocId(doc.id);
  };

  const handleCopyContent = (doc: DocumentItem) => {
    navigator.clipboard?.writeText(doc.content_text || doc.file_url || doc.title);
    setCopiedId(doc.id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const accentBtn =
    workspaceType === 'work'
      ? 'bg-[#1B4332] hover:bg-[#133124] text-white'
      : 'bg-[#1E3A5F] hover:bg-[#162C49] text-white';

  return (
    <div className="relative">
      <div className={fixedSpaceId ? 'space-y-5' : 'max-w-5xl mx-auto px-6 py-8 space-y-6'}>
        {/* Header (only when standalone global view) */}
        {!fixedSpaceId && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2DFD7]">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#1A1A1A]">
                Kho tài liệu & Truy xuất nhanh
              </h1>
              <p className="mt-1 text-xs text-[#5C5A54]">
                Tìm kiếm theo tên tệp, nhãn giai đoạn hoặc nội dung trích xuất bên trong (thử gõ "thi cuối kì" hoặc "APA").
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${accentBtn}`}
            >
              <Plus className="w-4 h-4" strokeWidth={1.5} />
              Thêm tài liệu / Liên kết
            </button>
          </div>
        )}

        {/* Toolbar & Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#5C5A54] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Tìm tài liệu theo ý định (VD: "thi cuối kì", "APA", "brief")...'
              className="w-full pl-9 pr-8 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md text-[#1A1A1A] placeholder:text-[#5C5A54]/70 focus:outline-none focus:border-[#1E3A5F]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!fixedSpaceId && (
              <select
                value={spaceFilter}
                onChange={(e) => setSpaceFilter(e.target.value)}
                aria-label="Lọc theo môn học hoặc dự án"
                className="px-3 py-2 text-xs bg-white border border-[#E2DFD7] rounded-md text-[#1A1A1A] focus:outline-none focus:border-[#1E3A5F]"
              >
                <option value="all">Tất cả không gian</option>
                {spaces.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.code} — {sp.name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value)}
              aria-label="Lọc theo giai đoạn"
              className="px-3 py-2 text-xs bg-white border border-[#E2DFD7] rounded-md text-[#1A1A1A] focus:outline-none focus:border-[#1E3A5F]"
            >
              <option value="all">Mọi giai đoạn</option>
              {availablePhases.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Lọc theo định dạng tệp"
              className="px-3 py-2 text-xs bg-white border border-[#E2DFD7] rounded-md text-[#1A1A1A] focus:outline-none focus:border-[#1E3A5F]"
            >
              <option value="all">Mọi định dạng</option>
              {Object.entries(FILE_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>

            {fixedSpaceId && (
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${accentBtn}`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Thêm tài liệu
              </button>
            )}
          </div>
        </div>

        {/* Inline Add Document / Link Panel */}
        {showAddForm && (
          <form
            onSubmit={handleCreateDocument}
            className="bg-white border border-[#E2DFD7] rounded-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E2DFD7] pb-3">
              <h3 className="text-sm font-semibold text-[#1A1A1A]">
                Nạp tệp hoặc liên kết vào Kho tài liệu
              </h3>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 bg-[#F7F6F2] border border-dashed border-[#D5D1C7] rounded-md px-4 py-3">
                <div className="text-xs text-[#5C5A54]">
                  Tải tệp cục bộ (<span className="font-mono">.pdf, .docx, .pptx, .txt, .md</span>) để tự động trích xuất văn bản lập chỉ mục.
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                  {uploading ? 'Đang bóc tách tệp...' : 'Chọn tệp từ máy'}
                  <input
                    type="file"
                    accept=".pdf,.docx,.pptx,.txt,.md,.csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                  Tên tài liệu *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="VD: Slide Ôn tập Chương 5 — Thi cuối kỳ.pdf"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                  Đường dẫn tham chiếu (Drive / LMS / Canva)
                </label>
                <input
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>

              {!fixedSpaceId && (
                <div>
                  <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                    Không gian (Môn học / Dự án)
                  </label>
                  <select
                    value={newSpaceId}
                    onChange={(e) => setNewSpaceId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                  >
                    {spaces.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.code} — {sp.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                    Giai đoạn
                  </label>
                  <select
                    value={newPhase}
                    onChange={(e) => setNewPhase(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                  >
                    {phaseOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                    Định dạng
                  </label>
                  <select
                    value={newFileType}
                    onChange={(e) => setNewFileType(e.target.value as DocumentFileType)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                  >
                    {Object.entries(FILE_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                  Từ khóa tìm kiếm (phân tách bằng dấu phẩy)
                </label>
                <input
                  type="text"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="VD: thi cuối kì, đề cương, APA 7"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#5C5A54] mb-1">
                  Nội dung trích xuất / Tóm tắt phục vụ tìm kiếm ngữ cảnh
                </label>
                <textarea
                  rows={3}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Nội dung văn bản được trích từ tệp tải lên hoặc tóm tắt ý chính..."
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2DFD7] rounded-md focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#E2DFD7]">
              {workspaceType === 'work' ? (
                <label className="inline-flex items-center gap-2 text-xs text-[#5C5A54] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSensitive}
                    onChange={(e) => setIsSensitive(e.target.checked)}
                    className="accent-[#1B4332]"
                  />
                  Đánh dấu tài liệu nhạy cảm (tự làm mờ khi bật chế độ Trình chiếu riêng tư)
                </label>
              ) : (
                <span className="text-xs text-[#5C5A54]">
                  Tài liệu sẽ tự động lập chỉ mục tìm kiếm tức thì.
                </span>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={`px-4 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${accentBtn}`}
                >
                  Lưu vào Kho tài liệu
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Document List Table */}
        {filteredDocs.length === 0 ? (
          <div className="bg-white border border-[#E2DFD7] rounded-md p-8 text-center">
            <p className="text-sm text-[#5C5A54]">
              Không tìm thấy tài liệu nào khớp với bộ lọc hiện tại.
            </p>
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setPhaseFilter('all');
                  setTypeFilter('all');
                  if (!fixedSpaceId) setSpaceFilter('all');
                }}
                className="mt-3 px-3.5 py-1.5 text-xs font-medium text-[#1A1A1A] bg-[#EFECE6] hover:bg-[#E2DFD7] rounded-md cursor-pointer"
              >
                Đặt lại bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white border border-[#E2DFD7] rounded-md divide-y divide-[#E2DFD7]">
            {filteredDocs.map((doc) => {
              const space = spaceMap.get(doc.space_id);
              const snippet = query ? extractMatchSnippet(doc.content_text, query) : null;
              const isSelected = previewDocId === doc.id;
              const shouldBlur = privacyMode && (doc.is_sensitive || space?.is_sensitive || workspaceType === 'work');

              return (
                <div
                  key={doc.id}
                  onClick={() => setPreviewDocId(doc.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPreviewDocId(doc.id);
                    }
                  }}
                  className={`px-5 py-3.5 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#EFECE6]/75' : 'hover:bg-[#F7F6F2]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className={`min-w-0 flex-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                      <div className="flex items-center gap-2">
                        {doc.file_type === 'link' ? (
                          <Link2 className="w-4 h-4 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                        ) : (
                          <FileText className="w-4 h-4 text-[#5C5A54] shrink-0" strokeWidth={1.5} />
                        )}
                        <span className="text-sm font-medium text-[#1A1A1A] truncate">
                          {doc.title}
                        </span>
                      </div>

                      <div className="mt-1 pl-6 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5C5A54]">
                        {!fixedSpaceId && (
                          <>
                            <span className="font-mono text-[#1A1A1A]">
                              {space?.code || 'CHUNG'}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{doc.exam_or_phase_tag}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{FILE_TYPE_LABELS[doc.file_type]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatVnDateShort(doc.created_at)}
                        </span>
                        {doc.tags_array.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{doc.tags_array.join(', ')}</span>
                          </>
                        )}
                      </div>

                      {snippet ? (
                        <p className="mt-2 ml-6 text-xs text-[#1A1A1A] bg-[#F7F6F2] border border-[#E2DFD7] rounded px-3 py-1.5 leading-relaxed">
                          Khớp nội dung: {snippet}
                        </p>
                      ) : (
                        <p className="mt-1 ml-6 text-xs text-[#5C5A54] line-clamp-1">
                          {doc.summary_text}
                        </p>
                      )}
                    </div>

                    <span className="text-xs text-[#5C5A54] whitespace-nowrap shrink-0 pt-0.5">
                      Xem trước
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Slide-Over Preview Drawer */}
      {previewDoc && (
        <div className="fixed inset-y-0 right-0 z-40 w-full max-w-lg bg-white border-l border-[#E2DFD7] flex flex-col">
          <div className="px-5 py-4 border-b border-[#E2DFD7] flex items-start justify-between gap-3 bg-[#F7F6F2]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#5C5A54]">
                <span className="font-mono font-medium text-[#1A1A1A]">
                  {spaceMap.get(previewDoc.space_id)?.code || 'DOC'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{previewDoc.exam_or_phase_tag}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{FILE_TYPE_LABELS[previewDoc.file_type]}</span>
              </div>
              <h3 className="mt-1 text-base font-semibold text-[#1A1A1A] break-words">
                {previewDoc.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setPreviewDocId(null)}
              aria-label="Đóng bảng xem trước"
              className="p-1.5 text-[#5C5A54] hover:text-[#1A1A1A] hover:bg-[#EFECE6] rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            <div className="text-xs text-[#5C5A54] space-y-1 pb-4 border-b border-[#E2DFD7]">
              <div>
                Không gian:{' '}
                <span className="text-[#1A1A1A] font-medium">
                  {spaceMap.get(previewDoc.space_id)?.name || '—'}
                </span>
              </div>
              <div>
                Ngày tải lên:{' '}
                <span className="font-mono tabular-nums text-[#1A1A1A]">
                  {formatVnDateShort(previewDoc.created_at)}
                </span>
              </div>
              {previewDoc.tags_array.length > 0 && (
                <div>
                  Từ khóa:{' '}
                  <span className="text-[#1A1A1A]">{previewDoc.tags_array.join(' / ')}</span>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#5C5A54] mb-2">
                Nội dung trích xuất (xem tại chỗ)
              </h4>
              <div className="bg-[#F7F6F2] border border-[#E2DFD7] rounded-md p-4 text-sm text-[#1A1A1A] whitespace-pre-wrap leading-relaxed font-normal">
                {previewDoc.content_text || previewDoc.summary_text}
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 border-t border-[#E2DFD7] bg-[#F7F6F2] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyContent(previewDoc)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                {copiedId === previewDoc.id ? 'Đã sao chép' : 'Chép nội dung'}
              </button>

              {previewDoc.file_url && (
                <a
                  href={previewDoc.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1A1A] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6]"
                >
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Mở nguồn
                </a>
              )}

              {onSendToAuditor && (
                <button
                  type="button"
                  onClick={() => {
                    onSendToAuditor(previewDoc);
                    setPreviewDocId(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white border border-[#E2DFD7] rounded-md hover:bg-[#EFECE6] cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Đưa sang Kiểm duyệt
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onDeleteDocument(previewDoc.id);
                setPreviewDocId(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#B42318] hover:bg-[#FEF3F2] rounded-md cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              Xóa
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
