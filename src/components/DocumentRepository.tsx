import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  BookOpen,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Link2,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DocumentChunk,
  DocumentFileType,
  DocumentItem,
  NoteItem,
  Space,
  StudyPack,
  Workspace,
  WorkspaceType,
} from '../types/schema';
import { extractBrowserFilePayload } from '../services/ai';
import {
  buildIndexedChunksForDocument,
  generateId,
  runHybridSearch,
  uploadDocumentFile,
  type HybridDocumentHit,
  type HybridNoteHit,
} from '../services/storage';
import { SEED_OWNER_ID } from '../data/seed';
import {
  formatVnDateShort,
  highlightMatchedSegments,
} from '../utils/format';

interface DocumentRepositoryProps {
  workspaceId: string;
  workspaceType: WorkspaceType;
  spaces: Space[];
  documents: DocumentItem[];
  allWorkspaces?: Workspace[];
  allSpaces?: Space[];
  allDocuments?: DocumentItem[];
  documentChunks: DocumentChunk[];
  allNotes?: NoteItem[];
  studyPacks: StudyPack[];
  fixedSpaceId?: string;
  privacyMode: boolean;
  initialPreviewDocId?: string | null;
  initialHighlightPage?: number | null;
  onClearInitialPreview?: () => void;
  externalSidecarPreview?: boolean;
  selectedPreviewDocId?: string | null;
  onSelectPreviewDoc?: (docId: string | null, page: number | null, query: string) => void;
  onOpenCapture?: () => void;
  onAddDocument: (doc: DocumentItem, chunks?: DocumentChunk[]) => void;
  onDeleteDocument: (docId: string) => void;
  onCreateStudyPack: (pack: StudyPack) => void;
  onDeleteStudyPack: (packId: string) => void;
  onOpenNoteSpace?: (spaceId: string) => void;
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

function HighlightedText({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => highlightMatchedSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            className="bg-[#222222] text-[#FFFFFF] font-semibold px-0.5 rounded-[2px]"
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

export function DocumentRepository({
  workspaceId,
  workspaceType,
  spaces,
  documents,
  allWorkspaces,
  allSpaces,
  allDocuments,
  documentChunks,
  allNotes,
  studyPacks,
  fixedSpaceId,
  privacyMode,
  initialPreviewDocId,
  initialHighlightPage,
  onClearInitialPreview,
  externalSidecarPreview = false,
  selectedPreviewDocId,
  onSelectPreviewDoc,
  onOpenCapture,
  onAddDocument,
  onDeleteDocument,
  onCreateStudyPack,
  onDeleteStudyPack,
  onOpenNoteSpace,
  onSendToAuditor,
}: DocumentRepositoryProps) {
  // === 100% React Hooks declared unconditionally at the top ===
  const [query, setQuery] = useState('');
  const [scopeAllWorkspaces, setScopeAllWorkspaces] = useState(false);
  const [spaceFilter, setSpaceFilter] = useState<string>(fixedSpaceId || 'all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [activePackId, setActivePackId] = useState<string | null>(null);

  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [highlightPage, setHighlightPage] = useState<number | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Hybrid search live state
  const [searching, setSearching] = useState(false);
  const [hybridDocHits, setHybridDocHits] = useState<HybridDocumentHit[] | null>(null);
  const [hybridNoteHits, setHybridNoteHits] = useState<HybridNoteHit[]>([]);
  const [usedVectorRpc, setUsedVectorRpc] = useState(false);

  // Study Pack multi-select state
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [packTitle, setPackTitle] = useState('');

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
  const [indexingStatus, setIndexingStatus] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const matchedChunkRef = useRef<HTMLDivElement | null>(null);

  const effectiveAllSpaces = useMemo(
    () => (allSpaces && allSpaces.length > 0 ? allSpaces : spaces),
    [allSpaces, spaces]
  );
  const effectiveAllDocuments = useMemo(
    () => (allDocuments && allDocuments.length > 0 ? allDocuments : documents),
    [allDocuments, documents]
  );
  const effectiveAllNotes = useMemo(() => allNotes || [], [allNotes]);

  const spaceMap = useMemo(
    () => new Map(effectiveAllSpaces.map((s) => [s.id, s])),
    [effectiveAllSpaces]
  );
  const workspaceMap = useMemo(
    () => new Map((allWorkspaces || []).map((w) => [w.id, w])),
    [allWorkspaces]
  );

  const phaseOptions = workspaceType === 'work' ? PHASE_OPTIONS_WORK : PHASE_OPTIONS_STUDY;
  const effectiveSpaceFilter = fixedSpaceId || spaceFilter;

  // Handle jump-to-document from Ctrl+K
  useEffect(() => {
    if (initialPreviewDocId) {
      if (externalSidecarPreview && onSelectPreviewDoc) {
        onSelectPreviewDoc(initialPreviewDocId, initialHighlightPage ?? null, query);
      } else {
        setPreviewDocId(initialPreviewDocId);
        setHighlightPage(initialHighlightPage ?? null);
      }
      onClearInitialPreview?.();
    }
  }, [
    initialPreviewDocId,
    initialHighlightPage,
    onClearInitialPreview,
    externalSidecarPreview,
    onSelectPreviewDoc,
    query,
  ]);

  // Auto-scroll right preview drawer directly to the matched page chunk
  useEffect(() => {
    if (!previewDocId || highlightPage === null) return;
    const timer = window.setTimeout(() => {
      matchedChunkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [previewDocId, highlightPage]);

  // Reset newSpaceId when workspace/spaces change
  useEffect(() => {
    if (fixedSpaceId) {
      setNewSpaceId(fixedSpaceId);
    } else if (spaces.length > 0 && !spaces.some((s) => s.id === newSpaceId)) {
      setNewSpaceId(spaces[0].id);
    }
  }, [fixedSpaceId, spaces, newSpaceId]);

  // Execute Hybrid Search (Supabase pgvector RPC + Full-Text) whenever query or scope changes
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHybridDocHits(null);
      setHybridNoteHits([]);
      setUsedVectorRpc(false);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void runHybridSearch({
        query: trimmed,
        scopeAllWorkspaces: fixedSpaceId ? false : scopeAllWorkspaces,
        currentWorkspaceId: workspaceId,
        fixedSpaceId,
        documents: effectiveAllDocuments,
        documentChunks,
        notes: effectiveAllNotes,
        spaces: effectiveAllSpaces,
      })
        .then((res) => {
          if (cancelled) return;
          setHybridDocHits(res.documentHits);
          setHybridNoteHits(res.noteHits);
          setUsedVectorRpc(res.usedVectorRpc);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    query,
    scopeAllWorkspaces,
    workspaceId,
    fixedSpaceId,
    effectiveAllDocuments,
    documentChunks,
    effectiveAllNotes,
    effectiveAllSpaces,
  ]);

  const visibleStudyPacks = useMemo(() => {
    return studyPacks.filter((p) => {
      if (fixedSpaceId && p.space_id && p.space_id !== fixedSpaceId) return false;
      if (!scopeAllWorkspaces && p.workspace_id !== workspaceId) return false;
      return true;
    });
  }, [studyPacks, fixedSpaceId, scopeAllWorkspaces, workspaceId]);

  const activePack = useMemo(
    () => visibleStudyPacks.find((p) => p.id === activePackId) || null,
    [visibleStudyPacks, activePackId]
  );

  const availablePhases = useMemo(() => {
    const set = new Set<string>(phaseOptions);
    const pool = scopeAllWorkspaces && !fixedSpaceId ? effectiveAllDocuments : documents;
    pool.forEach((d) => {
      if (d.exam_or_phase_tag) set.add(d.exam_or_phase_tag);
    });
    return Array.from(set);
  }, [documents, effectiveAllDocuments, scopeAllWorkspaces, fixedSpaceId, phaseOptions]);

  const displayedHits: HybridDocumentHit[] = useMemo(() => {
    const trimmed = query.trim();
    const baseHits: HybridDocumentHit[] = trimmed
      ? hybridDocHits || []
      : (scopeAllWorkspaces && !fixedSpaceId ? effectiveAllDocuments : documents)
          .slice()
          .sort(
            (a, b) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )
          .map((doc) => ({
            document: doc,
            pageNumber: null,
            matchedSnippet: doc.summary_text,
            score: 0,
            matchSource: 'keyword' as const,
          }));

    return baseHits.filter((hit) => {
      const doc = hit.document;
      if (activePack && !activePack.source_document_ids.includes(doc.id)) {
        return false;
      }
      if (!scopeAllWorkspaces && effectiveSpaceFilter !== 'all' && doc.space_id !== effectiveSpaceFilter) {
        return false;
      }
      if (fixedSpaceId && doc.space_id !== fixedSpaceId) {
        return false;
      }
      if (phaseFilter !== 'all' && doc.exam_or_phase_tag !== phaseFilter) {
        return false;
      }
      if (typeFilter !== 'all' && doc.file_type !== typeFilter) {
        return false;
      }
      return true;
    });
  }, [
    query,
    hybridDocHits,
    scopeAllWorkspaces,
    fixedSpaceId,
    effectiveAllDocuments,
    documents,
    activePack,
    effectiveSpaceFilter,
    phaseFilter,
    typeFilter,
  ]);

  const previewDoc = useMemo(
    () => effectiveAllDocuments.find((d) => d.id === previewDocId) || null,
    [effectiveAllDocuments, previewDocId]
  );

  const previewDocChunks = useMemo(() => {
    if (!previewDoc) return [];
    return documentChunks
      .filter((c) => c.document_id === previewDoc.id)
      .sort((a, b) => a.page_number - b.page_number);
  }, [documentChunks, previewDoc]);

  const chunkCountByDoc = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of documentChunks) {
      map.set(c.document_id, (map.get(c.document_id) || 0) + 1);
    }
    return map;
  }, [documentChunks]);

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

    setUploading(true);
    setIndexingStatus('Đang tải tệp & tách đoạn lập chỉ mục ngữ nghĩa...');

    let resolvedUrl = newUrl.trim();
    try {
      if (selectedFile) {
        const publicUrl = await uploadDocumentFile(selectedFile, targetSpaceId);
        if (publicUrl) {
          resolvedUrl = publicUrl;
        }
      }

      const fullContent =
        newContent.trim() ||
        `Liên kết tài liệu: ${resolvedUrl || newTitle.trim()}. Giai đoạn: ${newPhase}.`;
      const summary =
        newContent.trim().slice(0, 160) ||
        `Tài liệu ${FILE_TYPE_LABELS[newFileType]} thuộc giai đoạn ${newPhase}.`;

      const docId = generateId('doc');
      const doc: DocumentItem = {
        id: docId,
        workspace_id: workspaceId,
        space_id: targetSpaceId,
        uploader_id: SEED_OWNER_ID,
        title: newTitle.trim(),
        file_url: resolvedUrl,
        file_type: newFileType,
        tags_array: parsedTags.length > 0 ? parsedTags : [newPhase.toLowerCase()],
        exam_or_phase_tag: newPhase,
        summary_text: summary,
        content_text: fullContent,
        is_sensitive: workspaceType === 'work' ? isSensitive : false,
        created_at: new Date().toISOString(),
      };

      const indexedChunks = await buildIndexedChunksForDocument(docId, fullContent);
      onAddDocument(doc, indexedChunks);

      setNewTitle('');
      setNewUrl('');
      setNewTags('');
      setNewContent('');
      setSelectedFile(null);
      setShowAddForm(false);
      if (externalSidecarPreview && onSelectPreviewDoc) {
        onSelectPreviewDoc(doc.id, indexedChunks[0]?.page_number ?? null, '');
      } else {
        setPreviewDocId(doc.id);
        setHighlightPage(indexedChunks[0]?.page_number ?? null);
      }
    } finally {
      setUploading(false);
      setIndexingStatus(null);
    }
  };

  const toggleSelectDoc = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleBundleStudyPack = (e: FormEvent) => {
    e.preventDefault();
    if (selectedDocIds.length === 0) return;
    const defaultTitle =
      workspaceType === 'work'
        ? `Bộ hồ sơ bàn giao (${selectedDocIds.length} tệp)`
        : query.trim()
          ? `Bộ ôn tập: ${query.trim()}`
          : `Bộ ôn tập (${selectedDocIds.length} tệp)`;

    const pack: StudyPack = {
      id: generateId('pack'),
      workspace_id: workspaceId,
      space_id: fixedSpaceId || (effectiveSpaceFilter !== 'all' ? effectiveSpaceFilter : null),
      title: packTitle.trim() || defaultTitle,
      source_document_ids: [...selectedDocIds],
      created_at: new Date().toISOString(),
    };
    onCreateStudyPack(pack);
    setSelectedDocIds([]);
    setPackTitle('');
    setActivePackId(pack.id);
  };

  const handleCopyContent = (doc: DocumentItem) => {
    navigator.clipboard?.writeText(doc.content_text || doc.file_url || doc.title);
    setCopiedId(doc.id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const accentBtn =
    workspaceType === 'work'
      ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
      : 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  const activeAccentBorder =
    workspaceType === 'work' ? 'border-[#0099FF]/50' : 'border-[#0099FF]/50';

  return (
    <div className="relative">
      <div className={fixedSpaceId ? 'space-y-5 pb-20' : 'max-w-5xl mx-auto px-6 py-8 space-y-6 pb-24'}>
        {/* Header (standalone global view) */}
        {!fixedSpaceId && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#FFFFFF]">
                Kho tài liệu & Truy xuất ngữ nghĩa
              </h1>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Tìm kiếm kết hợp theo ý định (Vector + Toàn văn) kèm định vị số trang — thử gõ &ldquo;tài liệu thi cuối kì&rdquo; hoặc &ldquo;trích dẫn APA&rdquo;.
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

        {/* Search Toolbar & Workspace Scope Toggle */}
        <div className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-lg">
              <Search
                className="w-4 h-4 text-[#A1A1AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Tìm theo ý định tự nhiên (VD: "tài liệu thi cuối kì", "trích dẫn APA")...'
                className="w-full pl-9 pr-14 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF] placeholder:text-[#5C5A54]/70 focus:outline-none focus:border-[#0099FF]/60"
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {searching && (
                  <Loader2 className="w-3.5 h-3.5 text-[#A1A1AA] animate-spin" strokeWidth={1.5} />
                )}
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="text-[#A1A1AA] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!fixedSpaceId && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF] cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={scopeAllWorkspaces}
                    onChange={(e) => {
                      setScopeAllWorkspaces(e.target.checked);
                      if (e.target.checked) setSpaceFilter('all');
                    }}
                    className="accent-[#0099FF]"
                  />
                  <Globe className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.5} />
                  Tìm toàn hệ thống
                </label>
              )}

              {!fixedSpaceId && !scopeAllWorkspaces && (
                <select
                  value={spaceFilter}
                  onChange={(e) => setSpaceFilter(e.target.value)}
                  aria-label="Lọc theo môn học hoặc dự án"
                  className="px-3 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:border-[#0099FF]/60"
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
                className="px-3 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:border-[#0099FF]/60"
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
                className="px-3 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF] focus:outline-none focus:border-[#0099FF]/60"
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

          {/* Search scope summary hairline */}
          {query.trim() && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A1A1AA]">
              <span className="tabular-nums">
                Tìm thấy <span className="font-medium text-[#FFFFFF]">{displayedHits.length} tài liệu</span>
                {hybridNoteHits.length > 0 && (
                  <>
                    {' '}và{' '}
                    <span className="font-medium text-[#FFFFFF]">{hybridNoteHits.length} ghi chép</span>
                  </>
                )}{' '}
                · Phạm vi:{' '}
                <span className="text-[#FFFFFF]">
                  {scopeAllWorkspaces && !fixedSpaceId
                    ? 'Toàn hệ thống (Study + My Work)'
                    : fixedSpaceId
                      ? spaceMap.get(fixedSpaceId)?.code || 'Không gian hiện tại'
                      : workspaceType === 'work'
                        ? 'My Work Mode'
                        : 'Study Mode'}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[#A1A1AA]">
                {usedVectorRpc ? 'Hybrid: Vector + Toàn văn' : 'Toàn văn & Phân đoạn trang'}
              </span>
            </div>
          )}

          {/* Saved Study Packs Strip */}
          {visibleStudyPacks.length > 0 && (
            <div className="bg-[#111111] border border-white/[0.08] rounded-md px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#A1A1AA] shrink-0">
                <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                {workspaceType === 'work' ? 'Bộ hồ sơ đã gom:' : 'Bộ ôn tập (Study Pack):'}
              </span>

              <button
                type="button"
                onClick={() => setActivePackId(null)}
                className={`cursor-pointer ${
                  activePackId === null
                    ? 'font-semibold text-[#FFFFFF] underline underline-offset-4'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                Tất cả tài liệu
              </button>

              {visibleStudyPacks.map((pack) => {
                const isActive = activePackId === pack.id;
                return (
                  <span key={pack.id} className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="text-white/20">
                      |
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePackId(isActive ? null : pack.id)}
                      className={`cursor-pointer ${
                        isActive
                          ? 'font-semibold text-[#38BDF8] underline underline-offset-4'
                          : 'text-[#FFFFFF] hover:underline'
                      }`}
                    >
                      {pack.title}{' '}
                      <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                        ({pack.source_document_ids.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activePackId === pack.id) setActivePackId(null);
                        onDeleteStudyPack(pack.id);
                      }}
                      aria-label={`Xóa ${pack.title}`}
                      className="text-[#888888] hover:text-red-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" strokeWidth={1.5} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Inline Add Document / Link Panel */}
        {showAddForm && (
          <form
            onSubmit={handleCreateDocument}
            className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h3 className="text-sm font-semibold text-[#FFFFFF]">
                Nạp tệp hoặc liên kết vào Kho tài liệu
              </h3>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 bg-[#161616] border border-dashed border-white/[0.10] rounded-md px-4 py-3">
                <div className="text-xs text-[#A1A1AA]">
                  Tải tệp cục bộ (<span className="font-mono">.pdf, .docx, .pptx, .txt, .md</span>) để tự động tách đoạn (~500–800 ký tự) &amp; lập chỉ mục vector.
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer whitespace-nowrap">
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
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Tên tài liệu *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="VD: Slide Ôn tập Chương 5 — Thi cuối kỳ.pdf"
                  className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Đường dẫn tham chiếu (Drive / LMS / Canva)
                </label>
                <input
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                />
              </div>

              {!fixedSpaceId && (
                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Không gian (Môn học / Dự án)
                  </label>
                  <select
                    value={newSpaceId}
                    onChange={(e) => setNewSpaceId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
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
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Giai đoạn
                  </label>
                  <select
                    value={newPhase}
                    onChange={(e) => setNewPhase(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                  >
                    {phaseOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                    Định dạng
                  </label>
                  <select
                    value={newFileType}
                    onChange={(e) => setNewFileType(e.target.value as DocumentFileType)}
                    className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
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
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Từ khóa tìm kiếm (phân tách bằng dấu phẩy)
                </label>
                <input
                  type="text"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="VD: thi cuối kì, đề cương, APA 7"
                  className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Nội dung trích xuất / Văn bản dán (tự tách theo Trang/Slide để nhúng Vector)
                </label>
                <textarea
                  rows={4}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Nội dung văn bản được trích từ tệp tải lên hoặc dán trực tiếp (có thể ngăn bằng Trang 1:, Trang 2: hoặc Slide 1:)..."
                  className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
              {workspaceType === 'work' ? (
                <label className="inline-flex items-center gap-2 text-xs text-[#A1A1AA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSensitive}
                    onChange={(e) => setIsSensitive(e.target.checked)}
                    className="accent-[#0099FF]"
                  />
                  Đánh dấu tài liệu nhạy cảm (tự làm mờ khi bật chế độ Trình chiếu riêng tư)
                </label>
              ) : (
                <span className="text-xs text-[#A1A1AA]">
                  {indexingStatus ||
                    'Tự động tách đoạn theo trang và tạo vector 768 chiều (fallback toàn văn khi ngoại tuyến).'}
                </span>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md transition-colors disabled:opacity-50 cursor-pointer ${accentBtn}`}
                >
                  {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />}
                  Lưu &amp; Lập chỉ mục
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Document List Table */}
        {displayedHits.length === 0 ? (
          <div className="bg-[#111111] border border-white/[0.08] rounded-md p-9 text-center space-y-3">
            <p className="text-sm font-medium text-[#FFFFFF]">
              {query || activePackId
                ? 'Không tìm thấy tài liệu nào khớp với truy vấn hiện tại'
                : 'Kho tài liệu đang trống'}
            </p>
            <p className="text-xs text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
              {query || activePackId
                ? 'Thử xóa bộ lọc hoặc mở rộng tìm kiếm sang toàn hệ thống.'
                : 'Tải lên slide, đề cương PDF/DOCX hoặc dán đề cương qua Ctrl + K để tự động lập chỉ mục tìm kiếm ngữ nghĩa.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {query || activePackId ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setPhaseFilter('all');
                    setTypeFilter('all');
                    setActivePackId(null);
                    if (!fixedSpaceId) setSpaceFilter('all');
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#1C1C1C] hover:bg-white/[0.08] rounded-md cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
                  >
                    + Tải tài liệu đầu tiên
                  </button>
                  {onOpenCapture && (
                    <button
                      type="button"
                      onClick={onOpenCapture}
                      className="px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded-md cursor-pointer"
                    >
                      Dán đề cương qua Ctrl + K
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
            {displayedHits.map((hit) => {
              const doc = hit.document;
              const space = spaceMap.get(doc.space_id);
              const ws = workspaceMap.get(doc.workspace_id);
              const isSelectedForPreview = externalSidecarPreview
                ? selectedPreviewDocId === doc.id
                : previewDocId === doc.id;
              const isChecked = selectedDocIds.includes(doc.id);
              const docIsWork = ws?.type === 'work' || workspaceType === 'work';
              const shouldBlur =
                privacyMode && (doc.is_sensitive || space?.is_sensitive || docIsWork);
              const chunkCount = chunkCountByDoc.get(doc.id) || 0;

              const openDoc = () => {
                if (externalSidecarPreview && onSelectPreviewDoc) {
                  onSelectPreviewDoc(doc.id, hit.pageNumber ?? null, query);
                } else {
                  setPreviewDocId(doc.id);
                  setHighlightPage(hit.pageNumber ?? null);
                }
              };

              return (
                <div
                  key={doc.id}
                  onClick={openDoc}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openDoc();
                    }
                  }}
                  className={`px-5 py-3.5 transition-colors cursor-pointer ${
                    isSelectedForPreview ? 'bg-[#1C1C1C]/90' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        aria-label={`Chọn tài liệu ${doc.title}`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelectDoc(doc.id)}
                        className="mt-1 accent-[#0099FF] shrink-0 cursor-pointer"
                      />

                      <div className={`min-w-0 flex-1 ${shouldBlur ? 'privacy-blur' : ''}`}>
                        <div className="flex items-center gap-2">
                          {doc.file_type === 'link' ? (
                            <Link2
                              className="w-4 h-4 text-[#A1A1AA] shrink-0"
                              strokeWidth={1.5}
                            />
                          ) : (
                            <FileText
                              className="w-4 h-4 text-[#A1A1AA] shrink-0"
                              strokeWidth={1.5}
                            />
                          )}
                          <span className="text-sm font-medium text-[#FFFFFF] truncate">
                            {query.trim() ? (
                              <HighlightedText text={doc.title} query={query} />
                            ) : (
                              doc.title
                            )}
                          </span>
                        </div>

                        <div className="mt-1 pl-6 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#A1A1AA]">
                          {scopeAllWorkspaces && ws && (
                            <>
                              <span className="font-medium text-[#FFFFFF]">
                                {ws.type === 'work' ? 'My Work' : 'Study'}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          {!fixedSpaceId && (
                            <>
                              <span className="font-mono text-[#FFFFFF]">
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
                          {chunkCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {chunkCount} đoạn chỉ mục
                              </span>
                            </>
                          )}
                        </div>

                        {query.trim() ? (
                          <div className="mt-2 ml-6 text-xs text-[#FFFFFF] bg-[#161616] border border-white/[0.08] rounded px-3 py-2 leading-relaxed space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#A1A1AA]">
                              {hit.pageNumber !== null && (
                                <span className="font-mono font-semibold text-[#38BDF8] tabular-nums">
                                  Trang {hit.pageNumber}
                                </span>
                              )}
                              {hit.pageNumber !== null && <span aria-hidden="true">·</span>}
                              <span>
                                {hit.matchSource === 'hybrid'
                                  ? 'Khớp ngữ nghĩa & từ khóa'
                                  : hit.matchSource === 'vector'
                                    ? 'Khớp ngữ nghĩa (Vector)'
                                    : 'Khớp nội dung'}
                              </span>
                            </div>
                            <p className="text-[#FFFFFF]">
                              <HighlightedText text={hit.matchedSnippet} query={query} />
                            </p>
                          </div>
                        ) : (
                          <p className="mt-1 ml-6 text-xs text-[#A1A1AA] line-clamp-1">
                            {doc.summary_text}
                          </p>
                        )}
                      </div>
                    </div>

                    <span className="text-xs text-[#A1A1AA] whitespace-nowrap shrink-0 pt-0.5">
                      {query.trim() && hit.pageNumber !== null
                        ? `Mở Trang ${hit.pageNumber}`
                        : 'Xem trước'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Matching Notes Section (when searching by intent) */}
        {query.trim() && hybridNoteHits.length > 0 && (
          <div className="space-y-2.5 pt-2">
            <h2 className="text-xs font-semibold text-[#A1A1AA] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
              Ghi chép liên quan ({hybridNoteHits.length})
            </h2>
            <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
              {hybridNoteHits.map((nh) => {
                const sp = spaceMap.get(nh.note.space_id);
                return (
                  <div
                    key={nh.note.id}
                    className="px-5 py-3 flex items-start justify-between gap-4 hover:bg-white/[0.06]"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                        <span className="font-mono text-[#FFFFFF]">{sp?.code || 'NOTE'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-sm font-medium text-[#FFFFFF] truncate">
                          <HighlightedText text={nh.note.title} query={query} />
                        </span>
                      </div>
                      <p className="text-xs text-[#A1A1AA] leading-relaxed">
                        <HighlightedText text={nh.matchedSnippet} query={query} />
                      </p>
                    </div>
                    {onOpenNoteSpace && (
                      <button
                        type="button"
                        onClick={() => onOpenNoteSpace(nh.note.space_id)}
                        className="text-xs font-medium text-[#38BDF8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Mở ghi chép
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Floating Bottom Study Pack Bundler Bar (Solid Paper, zero blur) */}
      {selectedDocIds.length > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-2xl bg-[#111111] border border-white/[0.08] rounded-md px-4 py-3">
          <form
            onSubmit={handleBundleStudyPack}
            className="flex flex-col sm:flex-row sm:items-center gap-2.5"
          >
            <div className="flex items-center gap-2 text-xs text-[#FFFFFF] whitespace-nowrap shrink-0">
              <Layers className="w-4 h-4 text-[#A1A1AA]" strokeWidth={1.5} />
              <span className="font-medium tabular-nums">
                Đã chọn {selectedDocIds.length} tệp
              </span>
            </div>

            <input
              type="text"
              value={packTitle}
              onChange={(e) => setPackTitle(e.target.value)}
              placeholder={
                workspaceType === 'work'
                  ? 'Tên Bộ hồ sơ bàn giao (tùy chọn)...'
                  : 'Tên Bộ ôn tập (VD: Gói ôn thi cuối kỳ NCKH301)...'
              }
              className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF] focus:outline-none focus:bg-[#1C1C1C] focus:border-[#0099FF]/60"
            />

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${accentBtn}`}
              >
                {workspaceType === 'work'
                  ? 'Gom thành Bộ hồ sơ'
                  : 'Gom thành Bộ ôn tập (Study Pack)'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDocIds([])}
                aria-label="Bỏ chọn tất cả"
                className="p-1.5 text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Right Slide-Over Preview Drawer (only when NOT using SmartSidecar) */}
      {!externalSidecarPreview && previewDoc && (
        <div className="fixed inset-y-0 right-0 z-40 w-full max-w-lg bg-[#111111] border-l border-white/[0.08] flex flex-col">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3 bg-[#161616]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#A1A1AA]">
                <span className="font-mono font-medium text-[#FFFFFF]">
                  {spaceMap.get(previewDoc.space_id)?.code || 'DOC'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{previewDoc.exam_or_phase_tag}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{FILE_TYPE_LABELS[previewDoc.file_type]}</span>
                {highlightPage !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-[#38BDF8] tabular-nums">
                      Định vị Trang {highlightPage}
                    </span>
                  </>
                )}
              </div>
              <h3 className="mt-1 text-base font-semibold text-[#FFFFFF] break-words">
                {previewDoc.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreviewDocId(null);
                setHighlightPage(null);
              }}
              aria-label="Đóng bảng xem trước"
              className="p-1.5 text-[#A1A1AA] hover:text-white hover:bg-white/[0.06] rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            <div className="text-xs text-[#A1A1AA] space-y-1 pb-4 border-b border-white/[0.08]">
              <div>
                Không gian:{' '}
                <span className="text-[#FFFFFF] font-medium">
                  {spaceMap.get(previewDoc.space_id)?.name || '—'}
                </span>
              </div>
              <div>
                Ngày tải lên:{' '}
                <span className="font-mono tabular-nums text-[#FFFFFF]">
                  {formatVnDateShort(previewDoc.created_at)}
                </span>
              </div>
              {previewDoc.tags_array.length > 0 && (
                <div>
                  Từ khóa:{' '}
                  <span className="text-[#FFFFFF]">{previewDoc.tags_array.join(' / ')}</span>
                </div>
              )}
            </div>

            {previewDocChunks.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-[#A1A1AA]">
                    Các đoạn nội dung đã lập chỉ mục ({previewDocChunks.length} trang/khối)
                  </h4>
                  {highlightPage !== null && (
                    <span className="text-[11px] font-mono text-[#38BDF8]">
                      Đã cuộn tới Trang {highlightPage}
                    </span>
                  )}
                </div>

                {previewDocChunks.map((chunk) => {
                  const isMatchedPage =
                    highlightPage !== null && chunk.page_number === highlightPage;
                  return (
                    <div
                      key={chunk.id}
                      ref={isMatchedPage ? matchedChunkRef : null}
                      className={`rounded-md p-4 text-sm leading-relaxed border transition-colors ${
                        isMatchedPage
                          ? `bg-[#1C1C1C]/85 ${activeAccentBorder}`
                          : 'bg-[#161616] border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#A1A1AA] mb-1.5">
                        <span className={isMatchedPage ? 'font-semibold text-[#FFFFFF]' : ''}>
                          Trang {chunk.page_number}
                        </span>
                        {isMatchedPage && (
                          <span className="text-[#38BDF8] font-sans font-medium">
                            Đoạn khớp truy vấn
                          </span>
                        )}
                      </div>
                      <div className="text-[#FFFFFF] whitespace-pre-wrap">
                        {query.trim() ? (
                          <HighlightedText text={chunk.content_snippet} query={query} />
                        ) : (
                          chunk.content_snippet
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div>
                <h4 className="text-xs font-semibold text-[#A1A1AA] mb-2">
                  Nội dung trích xuất (xem tại chỗ)
                </h4>
                <div className="bg-[#161616] border border-white/[0.08] rounded-md p-4 text-sm text-[#FFFFFF] whitespace-pre-wrap leading-relaxed font-normal">
                  {query.trim() ? (
                    <HighlightedText
                      text={previewDoc.content_text || previewDoc.summary_text}
                      query={query}
                    />
                  ) : (
                    previewDoc.content_text || previewDoc.summary_text
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#161616] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyContent(previewDoc)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                {copiedId === previewDoc.id ? 'Đã sao chép' : 'Chép nội dung'}
              </button>

              {previewDoc.file_url && (
                <a
                  href={previewDoc.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06]"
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
                    setHighlightPage(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#38BDF8] bg-[#111111] border border-white/[0.08] rounded-md hover:bg-white/[0.06] cursor-pointer"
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
                setHighlightPage(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/15 rounded-md cursor-pointer"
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
