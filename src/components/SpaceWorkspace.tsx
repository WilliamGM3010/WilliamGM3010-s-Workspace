import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  FolderOpen,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Plus,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditSession,
  Deliverable,
  DocumentChunk,
  DocumentFileType,
  DocumentItem,
  NoteItem,
  Space,
  Stakeholder,
  StudyPack,
  Workspace,
  WorkspaceType,
} from '../types/schema';
import { buildIndexedChunksForDocument, generateId } from '../services/storage';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { DocumentRepository } from './DocumentRepository';
import { SpaceNotebookStudio } from './SpaceNotebookStudio';
import { NotesTab } from './NotesTab';
import { RulesTab } from './RulesTab';
import { DeliverablesTab } from './DeliverablesTab';

export type SpaceTabKey = 'notes' | 'documents' | 'rules' | 'deliverables';

interface SpaceWorkspaceProps {
  workspaceId: string;
  workspaceType: WorkspaceType;
  space: Space;
  stakeholder: Stakeholder | null;
  stakeholders: Stakeholder[];
  allWorkspaces: Workspace[];
  allSpaces: Space[];
  allSpacesGlobal: Space[];
  allDocumentsGlobal: DocumentItem[];
  allNotesGlobal: NoteItem[];
  notes: NoteItem[];
  documents: DocumentItem[];
  documentChunks: DocumentChunk[];
  studyPacks: StudyPack[];
  rules: AtomicRule[];
  deliverables: Deliverable[];
  auditSessions: AuditSession[];
  activeTab: SpaceTabKey;
  privacyMode: boolean;
  initialPreviewDocId?: string | null;
  initialHighlightPage?: number | null;
  onClearInitialPreview?: () => void;
  selectedPreviewDocId?: string | null;
  onSelectPreviewDoc?: (docId: string | null, page: number | null, query: string) => void;
  selectedAuditDeliverableId?: string | null;
  onSelectDeliverableForSidecar?: (deliverableId: string) => void;
  externalRuleInsert?: { id: number; text: string } | null;
  externalTimerTrigger?: number;
  onOpenCapture?: () => void;
  onChangeTab: (tab: SpaceTabKey) => void;
  onUpdateSpace: (space: Space) => void;
  onCreateNote: (note: NoteItem) => void;
  onUpdateNote: (note: NoteItem) => void;
  onDeleteNote: (noteId: string) => void;
  onAddDocument: (doc: DocumentItem, chunks?: DocumentChunk[]) => void;
  onDeleteDocument: (docId: string) => void;
  onSaveStudyPack: (pack: StudyPack, isNew: boolean) => void;
  onDeleteStudyPack: (packId: string) => void;
  onOpenNoteSpace: (spaceId: string) => void;
  onAddRule: (rule: AtomicRule) => void;
  onUpdateRule: (rule: AtomicRule) => void;
  onDeleteRule: (ruleId: string) => void;
  onAddDeliverable: (del: Deliverable) => void;
  onUpdateDeliverable: (del: Deliverable) => void;
  onDeleteDeliverable: (delId: string) => void;
  onOpenAuditor: (deliverableId?: string, prefillDoc?: DocumentItem) => void;
  onBackToSpaces?: () => void;
  onOpenDrawer?: () => void;
  onOpenVault?: () => void;
  onShowToast?: (message: string) => void;
}

export function SpaceWorkspace({
  workspaceId,
  workspaceType,
  space,
  stakeholder,
  stakeholders,
  allWorkspaces,
  allSpaces,
  allSpacesGlobal,
  allDocumentsGlobal,
  allNotesGlobal,
  notes,
  documents,
  documentChunks,
  studyPacks,
  rules,
  deliverables,
  auditSessions,
  activeTab,
  privacyMode,
  initialPreviewDocId,
  initialHighlightPage,
  onClearInitialPreview,
  selectedPreviewDocId,
  onSelectPreviewDoc,
  selectedAuditDeliverableId,
  onSelectDeliverableForSidecar,
  externalRuleInsert,
  externalTimerTrigger,
  onOpenCapture,
  onChangeTab,
  onUpdateSpace,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onAddDocument,
  onDeleteDocument,
  onSaveStudyPack,
  onDeleteStudyPack,
  onOpenNoteSpace,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
  onAddDeliverable,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onOpenAuditor,
  onBackToSpaces,
  onOpenDrawer,
  onOpenVault,
  onShowToast,
}: SpaceWorkspaceProps) {
  // === 100% Hooks unconditionally declared at top ===
  const { flags } = useFeatureFlags();
  const [showStakeholder, setShowStakeholder] = useState(false);
  const [showPinForm, setShowPinForm] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinUrl, setPinUrl] = useState('');
  const [docViewMode, setDocViewMode] = useState<'files' | 'notebook'>('files');
  const [notebookWide, setNotebookWide] = useState(false);

  const isWork = workspaceType === 'work';
  const shouldBlurHeader = privacyMode && (space.is_sensitive || isWork);
  const isNotebookActive =
    activeTab === 'documents' && flags.enable_notebook_studio && docViewMode === 'notebook';

  const handleAddPinnedLink = (e: FormEvent) => {
    e.preventDefault();
    if (!pinLabel.trim() || !pinUrl.trim()) return;
    onUpdateSpace({
      ...space,
      pinned_links_json: [
        ...space.pinned_links_json,
        { id: generateId('lnk'), label: pinLabel.trim(), url: pinUrl.trim() },
      ],
    });
    setPinLabel('');
    setPinUrl('');
    setShowPinForm(false);
  };

  const handleRemovePinnedLink = (linkId: string) => {
    onUpdateSpace({
      ...space,
      pinned_links_json: space.pinned_links_json.filter((l) => l.id !== linkId),
    });
  };

  const handleQuickAddNotebookDoc = (payload: {
    title: string;
    fileType: DocumentFileType;
    contentText: string;
    summaryText: string;
  }) => {
    const docId = generateId('doc');
    const doc: DocumentItem = {
      id: docId,
      workspace_id: workspaceId,
      space_id: space.id,
      uploader_id: allWorkspaces.find((w) => w.id === workspaceId)?.owner_id || '',
      title: payload.title.trim() || 'Nguồn tài liệu mới',
      file_url: '',
      file_type: payload.fileType,
      tags_array: [isWork ? 'work' : 'study', 'notebook-studio'],
      exam_or_phase_tag: isWork ? 'Tài liệu dự án' : 'Tài liệu môn học',
      content_text: payload.contentText,
      summary_text: payload.summaryText || payload.contentText.slice(0, 260),
      is_sensitive: isWork,
      created_at: new Date().toISOString(),
    };
    void buildIndexedChunksForDocument(docId, payload.contentText).then((chunks) => {
      onAddDocument(doc, chunks);
    });
  };

  const handleSaveStudioArtifactAsNote = (title: string, markdownBody: string) => {
    const nowIso = new Date().toISOString();
    const newNote: NoteItem = {
      id: generateId('note'),
      space_id: space.id,
      title: title.trim() || 'Tổng hợp Notebook Studio',
      content_json: {
        body: markdownBody,
      },
      note_kind: isWork ? 'brief' : 'lecture',
      attached_document_id: null,
      updated_at: nowIso,
      created_at: nowIso,
    };
    onCreateNote(newNote);
    onShowToast?.(`Đã lưu "${newNote.title}" vào tab Ghi chép & Họp.`);
  };

  const tabs: Array<{ key: SpaceTabKey; label: string; count: number }> = [
    { key: 'notes', label: 'Ghi chép & Họp', count: notes.length },
    { key: 'documents', label: 'Tài liệu', count: documents.length },
    { key: 'rules', label: 'Lưu ý & Quy tắc', count: rules.length },
    { key: 'deliverables', label: 'Quản lý Task / Masterplan', count: deliverables.length },
  ];

  return (
    <div
      className={`${
        isNotebookActive && notebookWide ? 'max-w-[1440px]' : 'max-w-6xl'
      } mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7 transition-all`}
    >
      {/* Space Dark Studio Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-[#888888]">
            {onBackToSpaces && (
              <button
                type="button"
                onClick={onBackToSpaces}
                className="inline-flex items-center gap-1.5 text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
                {isWork ? 'Tất cả dự án' : 'Tất cả môn học'}
              </button>
            )}
            <span aria-hidden="true" className="text-[#52525B]">·</span>
            <span>{space.semester_or_client}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenDrawer && (
              <button
                type="button"
                onClick={onOpenDrawer}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-white/[0.08] border border-white/[0.12] rounded-full hover:bg-white/[0.14] transition-colors whitespace-nowrap cursor-pointer"
              >
                <PanelRightOpen className="w-3.5 h-3.5 text-[#0099FF]" strokeWidth={1.6} />
                {activeTab === 'notes' ? 'Quy tắc môn' : 'Inspector'}
              </button>
            )}

            {stakeholders.length > 0 && (
              <select
                value={space.stakeholder_id || ''}
                onChange={(e) =>
                  onUpdateSpace({
                    ...space,
                    stakeholder_id: e.target.value || null,
                  })
                }
                aria-label="Chọn người phụ trách"
                className="px-3 py-1.5 text-xs bg-[#161616] border border-white/[0.10] rounded-full text-[#E4E4E7] hover:border-white/[0.20] focus:outline-none focus:border-[#0099FF]/60"
              >
                <option value="">-- Chưa gắn người phụ trách --</option>
                {stakeholders.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            )}

            {stakeholder && (
              <button
                type="button"
                onClick={() => setShowStakeholder((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E4E4E7] bg-[#161616] border border-white/[0.10] hover:border-white/[0.22] rounded-full transition-colors whitespace-nowrap cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-[#A1A1AA]" strokeWidth={1.6} />
                {showStakeholder ? 'Ẩn quy ước' : 'Quy ước liên hệ'}
              </button>
            )}
          </div>
        </div>

        <div className={shouldBlurHeader ? 'privacy-blur' : ''}>
          <h1 className="text-3xl sm:text-4xl leading-[1.1] tracking-[-0.04em] text-white">
            <span className="font-semibold font-mono text-[#0099FF]">{space.code}</span>{' '}
            <span className="font-semibold">{space.name}</span>
          </h1>
          {stakeholder && (
            <p className="mt-2 text-xs text-[#888888]">
              Phụ trách: <span className="text-white font-medium">{stakeholder.name}</span> ·{' '}
              {stakeholder.role}
            </p>
          )}
        </div>

        {/* Stakeholder Context Panel */}
        {stakeholder && showStakeholder && (
          <div
            className={`bg-[#111111] border border-white/[0.08] rounded-2xl px-4 py-3.5 text-xs space-y-1.5 ${
              privacyMode ? 'privacy-blur' : ''
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 text-white">
              <span className="font-semibold">{stakeholder.name}</span>
              <span aria-hidden="true" className="text-[#52525B]">·</span>
              <span className="text-[#A1A1AA]">{stakeholder.role}</span>
            </div>
            <div className="text-[#888888] font-mono">{stakeholder.contact_info}</div>
            <p className="text-[#E4E4E7] leading-relaxed pt-1.5 border-t border-white/[0.06]">
              {stakeholder.unspoken_rules_text}
            </p>
          </div>
        )}

        {/* Pinned Resource Links Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#888888] pt-1">
          <span className="font-medium text-[#A1A1AA]">Liên kết ghim:</span>
          {space.pinned_links_json.map((lnk) => (
            <span key={lnk.id} className="inline-flex items-center gap-1">
              <a
                href={lnk.url}
                target="_blank"
                rel="noreferrer"
                className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
              >
                {lnk.label}
                <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
              </a>
              <button
                type="button"
                onClick={() => handleRemovePinnedLink(lnk.id)}
                aria-label={`Bỏ ghim ${lnk.label}`}
                className="text-[#71717A] hover:text-red-400 cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setShowPinForm((v) => !v)}
            className="inline-flex items-center gap-1 text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <Plus className="w-3 h-3" strokeWidth={1.6} />
            Ghim liên kết
          </button>
        </div>

        {showPinForm && (
          <form
            onSubmit={handleAddPinnedLink}
            className="flex flex-wrap items-center gap-2 bg-[#111111] border border-white/[0.10] rounded-xl p-3"
          >
            <input
              type="text"
              required
              value={pinLabel}
              onChange={(e) => setPinLabel(e.target.value)}
              placeholder="Tên liên kết (VD: Google Sheet nhóm, Google Meet, LMS)"
              className="px-3 py-1.5 text-xs bg-[#161616] text-white border border-white/[0.10] rounded-lg placeholder:text-[#666666] flex-1 min-w-[160px] focus:outline-none focus:border-[#0099FF]/60"
            />
            <input
              type="url"
              required
              value={pinUrl}
              onChange={(e) => setPinUrl(e.target.value)}
              placeholder="https://..."
              className="px-3 py-1.5 text-xs bg-[#161616] text-white border border-white/[0.10] rounded-lg placeholder:text-[#666666] flex-1 min-w-[200px] focus:outline-none focus:border-[#0099FF]/60"
            />
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium text-black bg-white hover:bg-neutral-200 rounded-full cursor-pointer transition-colors"
            >
              Ghim
            </button>
          </form>
        )}
      </div>

      {/* 4 Standardized Tabs + Documents Notebook Toggle */}
      <div className="border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-6 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeTab(tab.key)}
                className={`pb-3 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'border-[#0099FF] text-white font-semibold'
                    : 'border-transparent text-[#888888] hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-xs tabular-nums text-[#71717A]">
                  ({tab.count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Notebook Studio Mode Toggle inside Documents tab */}
        {activeTab === 'documents' && flags.enable_notebook_studio && (
          <div className="flex items-center gap-2 pb-2">
            <div className="inline-flex items-center p-0.5 bg-[#161616] border border-white/[0.08] rounded-full">
              <button
                type="button"
                onClick={() => setDocViewMode('files')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                  docViewMode === 'files'
                    ? 'bg-[#262626] text-white'
                    : 'text-[#888888] hover:text-white'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" strokeWidth={1.6} />
                Danh sách tệp
              </button>
              <button
                type="button"
                onClick={() => setDocViewMode('notebook')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                  docViewMode === 'notebook'
                    ? 'bg-[#0099FF] text-white'
                    : 'text-[#888888] hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.6} />
                Trợ lý 3 cột (Notebook)
              </button>
            </div>

            {docViewMode === 'notebook' && (
              <button
                type="button"
                onClick={() => setNotebookWide((v) => !v)}
                title={notebookWide ? 'Thu gọn chiều ngang' : 'Mở rộng toàn màn hình ngang'}
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:text-white bg-[#161616] border border-white/[0.10] rounded-full transition-colors cursor-pointer"
              >
                {notebookWide ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>Thu gọn</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>Mở rộng</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Active Tab Content */}
      <div>
        {activeTab === 'notes' && (
          <NotesTab
            space={space}
            workspaceType={workspaceType}
            notes={notes}
            documents={documents}
            documentChunks={documentChunks}
            deliverables={deliverables}
            rules={rules}
            externalRuleInsert={externalRuleInsert}
            externalTimerTrigger={externalTimerTrigger}
            onOpenCapture={onOpenCapture}
            onCreateNote={onCreateNote}
            onUpdateNote={onUpdateNote}
            onDeleteNote={onDeleteNote}
            onExtractRule={onAddRule}
            onExtractDeliverable={onAddDeliverable}
          />
        )}

        {activeTab === 'documents' &&
          (isNotebookActive ? (
            <SpaceNotebookStudio
              space={space}
              workspaceType={workspaceType}
              privacyPiiMasking={flags.privacyPiiMasking}
              documents={documents}
              notes={notes}
              onQuickAddDocument={handleQuickAddNotebookDoc}
              onSaveArtifactAsNote={handleSaveStudioArtifactAsNote}
            />
          ) : (
            <DocumentRepository
              workspaceId={workspaceId}
              workspaceType={workspaceType}
              spaces={allSpaces}
              documents={documents}
              allWorkspaces={allWorkspaces}
              allSpaces={allSpacesGlobal}
              allDocuments={allDocumentsGlobal}
              documentChunks={documentChunks}
              allNotes={allNotesGlobal}
              studyPacks={studyPacks}
              fixedSpaceId={space.id}
              privacyMode={privacyMode}
              initialPreviewDocId={initialPreviewDocId}
              initialHighlightPage={initialHighlightPage}
              onClearInitialPreview={onClearInitialPreview}
              externalSidecarPreview
              selectedPreviewDocId={selectedPreviewDocId}
              onSelectPreviewDoc={onSelectPreviewDoc}
              onOpenCapture={onOpenCapture}
              onAddDocument={onAddDocument}
              onDeleteDocument={onDeleteDocument}
              onCreateStudyPack={(pack) => onSaveStudyPack(pack, true)}
              onDeleteStudyPack={onDeleteStudyPack}
              onOpenNoteSpace={onOpenNoteSpace}
              onSendToAuditor={(doc) => onOpenAuditor(deliverables[0]?.id, doc)}
            />
          ))}

        {activeTab === 'rules' && (
          <RulesTab
            space={space}
            workspaceType={workspaceType}
            rules={rules}
            onOpenCapture={onOpenCapture}
            onAddRule={onAddRule}
            onUpdateRule={onUpdateRule}
            onDeleteRule={onDeleteRule}
          />
        )}

        {activeTab === 'deliverables' && (
          <DeliverablesTab
            workspaceId={workspaceId}
            space={space}
            workspaceType={workspaceType}
            deliverables={deliverables}
            rules={rules}
            auditSessions={auditSessions}
            notes={notes}
            documents={documents}
            studyPacks={studyPacks}
            selectedAuditDeliverableId={selectedAuditDeliverableId}
            onSelectDeliverableForSidecar={onSelectDeliverableForSidecar}
            onOpenCapture={onOpenCapture}
            onAddDeliverable={onAddDeliverable}
            onUpdateDeliverable={onUpdateDeliverable}
            onDeleteDeliverable={onDeleteDeliverable}
            onOpenAuditor={(delId) => onOpenAuditor(delId)}
            onSaveStudyPack={onSaveStudyPack}
            onDeleteStudyPack={onDeleteStudyPack}
            onOpenVault={onOpenVault}
            onShowToast={onShowToast}
          />
        )}
      </div>
    </div>
  );
}
