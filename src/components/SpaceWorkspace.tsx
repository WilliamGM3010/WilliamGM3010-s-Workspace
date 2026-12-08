import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  PanelRightOpen,
  Plus,
  User,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  AuditSession,
  Deliverable,
  DocumentChunk,
  DocumentItem,
  NoteItem,
  Space,
  Stakeholder,
  StudyPack,
  Workspace,
  WorkspaceType,
} from '../types/schema';
import { generateId } from '../services/storage';
import { DocumentRepository } from './DocumentRepository';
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
  // 100% Hooks unconditionally at top
  const [showStakeholder, setShowStakeholder] = useState(false);
  const [showPinForm, setShowPinForm] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinUrl, setPinUrl] = useState('');

  const isWork = workspaceType === 'work';
  const shouldBlurHeader = privacyMode && (space.is_sensitive || isWork);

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

  const tabs: Array<{ key: SpaceTabKey; label: string; count: number }> = [
    { key: 'notes', label: 'Ghi chép & Họp', count: notes.length },
    { key: 'documents', label: 'Tài liệu', count: documents.length },
    { key: 'rules', label: 'Lưu ý & Quy tắc', count: rules.length },
    { key: 'deliverables', label: 'Quản lý Task / Masterplan', count: deliverables.length },
  ];

  const activeUnderline = 'border-[#111111] text-[#111111] font-semibold';

  return (
    <div className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      {/* Space Editorial Hero Header (Bold × Light) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-[#71717A]">
            {onBackToSpaces && (
              <button
                type="button"
                onClick={onBackToSpaces}
                className="inline-flex items-center gap-1.5 text-[#71717A] hover:text-[#111111] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                {isWork ? 'Tất cả dự án' : 'Tất cả môn học'}
              </button>
            )}
            <span aria-hidden="true">·</span>
            <span>{space.semester_or_client}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenDrawer && (
              <button
                type="button"
                onClick={onOpenDrawer}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-white border border-[#111111] rounded-md hover:bg-[#111111] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <PanelRightOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                {activeTab === 'notes' ? 'Quy tắc môn' : 'Ngăn phụ'}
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
                className="px-2.5 py-1.5 text-xs bg-white border border-[#E4E4E7] rounded-md text-[#71717A] hover:text-[#111111]"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-white border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-[#71717A]" strokeWidth={1.5} />
                {showStakeholder ? 'Ẩn quy ước' : 'Quy ước liên hệ'}
              </button>
            )}
          </div>
        </div>

        <div className={shouldBlurHeader ? 'privacy-blur' : ''}>
          <h1 className="text-3xl sm:text-4xl md:text-5xl leading-[1.1] tracking-tight text-[#111111]">
            <span className="font-bold font-mono">{space.code}</span>{' '}
            <span className="font-light">{space.name}</span>
          </h1>
          {stakeholder && (
            <p className="mt-2 text-xs text-[#71717A]">
              Phụ trách: <span className="text-[#111111] font-medium">{stakeholder.name}</span> ·{' '}
              {stakeholder.role}
            </p>
          )}
        </div>

        {/* Stakeholder Context Panel */}
        {stakeholder && showStakeholder && (
          <div
            className={`bg-white border border-[#E4E4E7] rounded-lg px-4 py-3.5 text-xs space-y-1.5 ${
              privacyMode ? 'privacy-blur' : ''
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 text-[#1A1A1A]">
              <span className="font-semibold">{stakeholder.name}</span>
              <span aria-hidden="true" className="text-[#5C5A54]">
                ·
              </span>
              <span className="text-[#5C5A54]">{stakeholder.role}</span>
            </div>
            <div className="text-[#5C5A54] font-mono">{stakeholder.contact_info}</div>
            <p className="text-[#1A1A1A] leading-relaxed pt-1 border-t border-[#E2DFD7]">
              {stakeholder.unspoken_rules_text}
            </p>
          </div>
        )}

        {/* Pinned Resource Links Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#5C5A54] pt-1">
          <span className="font-medium text-[#5C5A54]">Liên kết ghim:</span>
          {space.pinned_links_json.map((lnk) => (
            <span key={lnk.id} className="inline-flex items-center gap-1">
              <a
                href={lnk.url}
                target="_blank"
                rel="noreferrer"
                className="text-[#1E3A5F] hover:underline inline-flex items-center gap-1"
              >
                {lnk.label}
                <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
              </a>
              <button
                type="button"
                onClick={() => handleRemovePinnedLink(lnk.id)}
                aria-label={`Bỏ ghim ${lnk.label}`}
                className="text-[#5C5A54]/60 hover:text-[#B42318] cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setShowPinForm((v) => !v)}
            className="inline-flex items-center gap-1 text-[#5C5A54] hover:text-[#1A1A1A] cursor-pointer"
          >
            <Plus className="w-3 h-3" strokeWidth={1.5} />
            Ghim liên kết
          </button>
        </div>

        {showPinForm && (
          <form
            onSubmit={handleAddPinnedLink}
            className="flex flex-wrap items-center gap-2 bg-white border border-[#E2DFD7] rounded-md p-3"
          >
            <input
              type="text"
              required
              value={pinLabel}
              onChange={(e) => setPinLabel(e.target.value)}
              placeholder="Tên liên kết (VD: Google Sheet nhóm, Google Meet, LMS)"
              className="px-2.5 py-1.5 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded flex-1 min-w-[160px]"
            />
            <input
              type="url"
              required
              value={pinUrl}
              onChange={(e) => setPinUrl(e.target.value)}
              placeholder="https://..."
              className="px-2.5 py-1.5 text-xs bg-[#F7F6F2] border border-[#E2DFD7] rounded flex-1 min-w-[200px]"
            />
            <button
              type="submit"
              className={`px-3 py-1.5 text-xs font-medium text-white rounded cursor-pointer ${
                isWork
                  ? 'bg-[#1B4332] hover:bg-[#133124]'
                  : 'bg-[#1E3A5F] hover:bg-[#162C49]'
              }`}
            >
              Ghim
            </button>
          </form>
        )}
      </div>

      {/* 4 Standardized Tabs — Crisp black hairline underline */}
      <div className="border-b border-[#E4E4E7] flex items-center gap-7 overflow-x-auto">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChangeTab(tab.key)}
              className={`pb-3 text-sm border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? activeUnderline
                  : 'border-transparent text-[#71717A] hover:text-[#111111]'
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

        {activeTab === 'documents' && (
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
        )}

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
