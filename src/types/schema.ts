export type WorkspaceType = 'study' | 'work';

export interface Workspace {
  id: string;
  owner_id: string;
  name: string;
  type: WorkspaceType;
  allow_public_share: boolean;
}

export interface PinnedLink {
  id: string;
  label: string;
  url: string;
}

export interface Space {
  id: string;
  workspace_id: string;
  name: string;
  code: string;
  stakeholder_id: string | null;
  pinned_links_json: PinnedLink[];
  calendar_keyword: string;
  semester_or_client: string;
  is_sensitive?: boolean;
  is_sample?: boolean;
}

export interface Stakeholder {
  id: string;
  workspace_id: string;
  name: string;
  role: string;
  contact_info: string;
  unspoken_rules_text: string;
  is_sample?: boolean;
}

export type DocumentFileType = 'pdf' | 'docx' | 'pptx' | 'image' | 'link' | 'txt';

export interface DocumentItem {
  id: string;
  workspace_id: string;
  space_id: string;
  uploader_id: string;
  title: string;
  file_url: string;
  file_type: DocumentFileType;
  tags_array: string[];
  exam_or_phase_tag: string;
  summary_text: string;
  content_text: string;
  is_sensitive?: boolean;
  is_sample?: boolean;
  created_at: string;
}

export interface DocumentChunk {
  id: string;
  document_id: string;
  page_number: number;
  content_snippet: string;
  embedding?: number[] | null;
}

export interface CheatSheetItem {
  topic: string;
  formula_or_definition: string;
  core_points: string[];
  common_mistake: string;
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  mastery: 'new' | 'mastered' | 'review';
}

export interface PracticeQuestionItem {
  id: string;
  kind: 'open' | 'mcq';
  question: string;
  options?: string[];
  suggested_answer: string;
  counter_argument: string;
}

export interface StudyPack {
  id: string;
  workspace_id: string;
  space_id: string | null;
  title: string;
  source_document_ids: string[];
  source_note_ids?: string[];
  cheat_sheet_json?: CheatSheetItem[];
  flashcards_json?: FlashcardItem[];
  practice_questions_json?: PracticeQuestionItem[];
  updated_at?: string;
  created_at: string;
}

export type NoteKind = 'lecture' | 'meeting' | 'brief' | 'sop';

export interface AudioBookmark {
  id: string;
  timestamp_sec: number;
  label: string;
  created_at: string;
}

export interface NoteItem {
  id: string;
  space_id: string;
  title: string;
  content_json: {
    body: string;
  };
  note_kind: NoteKind;
  attached_document_id: string | null;
  audio_bookmarks_json?: AudioBookmark[];
  updated_at: string;
  is_sample?: boolean;
  created_at: string;
}

export interface RawCapture {
  id: string;
  user_id: string;
  source_text: string;
  created_at: string;
}

export type RuleSeverity = 'forbidden' | 'warning' | 'tip';
export type RuleCheckMode = 'auto' | 'manual';
export type RuleScope = 'deliverable' | 'space' | 'general';
export type RuleVisibility = 'private' | 'anonymous' | 'public';

export interface AtomicRule {
  id: string;
  space_id: string;
  stakeholder_id: string | null;
  content: string;
  activity_type: string;
  note_type: string;
  severity: RuleSeverity;
  check_mode: RuleCheckMode;
  scope: RuleScope;
  visibility: RuleVisibility;
  is_sample?: boolean;
  created_at: string;
}

export type StudyPipelineStage =
  | 'not_started'
  | 'Chưa bắt đầu'
  | 'Đang soạn thảo'
  | 'Đã qua AI Audit'
  | 'Đã hoàn thành nộp bài';

export type WorkPipelineStage =
  | 'Dự thảo (Draft)'
  | 'Đã qua AI QA'
  | 'Kiểm duyệt nội bộ'
  | 'Đã gửi đối tác'
  | 'Đang sửa đổi (Revision)'
  | 'Đã nghiệm thu (Approved)';

export type PipelineStage = StudyPipelineStage | WorkPipelineStage;

export interface DeadlineHistoryEntry {
  old_due_at: string;
  new_due_at: string;
  reason: string;
  changed_at: string;
}

export type EisenhowerQuadrant =
  | 'urgent_important'
  | 'important'
  | 'urgent'
  | 'later';

export type DeliverableColorTag = 'ink' | 'amber' | 'crimson' | 'forest' | 'slate';

export type DeliverableOutputType = 'sheet' | 'doc' | 'slides' | 'design' | 'link';

export type DeliverableItemType = 'deadline' | 'event';

export interface Deliverable {
  id: string;
  space_id: string;
  workspace_id?: string;
  title: string;
  item_type?: DeliverableItemType;
  start_at?: string | null;
  due_at: string;
  channel: string;
  submission_url: string;
  required_format: string;
  naming_pattern: string;
  pipeline_stage: PipelineStage;
  direction: 'mine' | 'waiting_for';
  eisenhower_quadrant?: EisenhowerQuadrant;
  color_tag?: DeliverableColorTag;
  phase?: string;
  task_group?: string;
  sort_order?: number;
  pics?: string[];
  output_title?: string;
  output_url?: string;
  output_type?: DeliverableOutputType;
  note?: string;
  proof_url: string;
  proof_note: string;
  deadline_history_json?: DeadlineHistoryEntry[];
  google_event_id?: string | null;
  last_synced_at?: string | null;
  external_source?: 'web' | 'google_calendar' | null;
  is_sensitive?: boolean;
  is_sample?: boolean;
  created_at: string;
}

export interface SopMilestoneTemplate {
  id: string;
  offset_days: number; // e.g. -10 for T-10, 0 for T-0
  title: string;
  channel: string;
  required_format: string;
  eisenhower_quadrant: EisenhowerQuadrant;
  color_tag: DeliverableColorTag;
  duration_days?: number; // optional span before milestone date
}

export interface SopRuleTemplate {
  id: string;
  content: string;
  severity: RuleSeverity;
  check_mode: RuleCheckMode;
  activity_type: string;
  note_type: string;
}

export interface SopTemplate {
  id: string;
  owner_id: string;
  workspace_type: WorkspaceType;
  title: string;
  description: string;
  milestones_json: SopMilestoneTemplate[];
  rules_json: SopRuleTemplate[];
  created_at: string;
  updated_at?: string;
  is_sample?: boolean;
}

export interface FeatureFlags {
  // Nhóm 1: Khối Trang chủ (Hôm nay)
  homeYearProgress: boolean;
  homeTwoWeekCalendar: boolean;
  homeEisenhowerMatrix: boolean;
  homeWaitingFor: boolean;
  // Nhóm 2: Công cụ Học tập & Công việc
  toolMasterplanSheet: boolean;
  toolSopTemplates: boolean;
  toolSplitScreen: boolean;
  toolAudioBookmark: boolean;
  toolStudyStudio: boolean;
  enable_drl_tracker: boolean;
  enable_personal_vault: boolean;
  enable_vault_utilities: boolean;
  enable_smart_kickoff: boolean;
  enable_calendar_sync: boolean;
  enable_notebook_studio: boolean;
  enable_case_library: boolean;
  // Nhóm 3: Trợ lý AI & Quyền riêng tư
  show_ai_launchpad: boolean;
  aiCaptureModal: boolean;
  aiPreflightAuditor: boolean;
  aiWeeklyReview: boolean;
  privacyPiiMasking: boolean;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  homeYearProgress: true,
  homeTwoWeekCalendar: true,
  homeEisenhowerMatrix: true,
  homeWaitingFor: true,
  toolMasterplanSheet: true,
  toolSopTemplates: true,
  toolSplitScreen: true,
  toolAudioBookmark: true,
  toolStudyStudio: true,
  enable_drl_tracker: true,
  enable_personal_vault: true,
  enable_vault_utilities: true,
  enable_smart_kickoff: true,
  enable_calendar_sync: true,
  enable_notebook_studio: true,
  enable_case_library: true,
  show_ai_launchpad: true,
  aiCaptureModal: true,
  aiPreflightAuditor: true,
  aiWeeklyReview: true,
  privacyPiiMasking: true,
};

export type CalendarSyncScope = 'all' | 'study' | 'work';

export interface CalendarSyncSettings {
  two_way_enabled: boolean;
  auto_sync_enabled: boolean;
  include_completed: boolean;
  sync_scope: CalendarSyncScope;
  google_calendar_id: string;
  google_calendar_ids?: string[];
  google_refresh_token: string | null;
  google_sync_token: string | null;
  calendar_sync_token: string;
  default_space_id: string;
  last_synced_at: string | null;
  connected_email: string | null;
}

export interface GoogleCalendarListItem {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
  backgroundColor?: string;
}

export interface CalendarSyncDiagnosticLog {
  timestamp: string;
  mode: 'auto' | 'manual' | 'full_pull';
  calendarsScanned: number;
  fetchedCount: number;
  createdCount: number;
  updatedCount: number;
  pushedCount: number;
  errorCount: number;
  autoCreatedSpaceName?: string | null;
  errors: string[];
  needsReconnect?: boolean;
}

export interface WeeklyReviewStats {
  completedLast7Days: number;
  openUrgentImportant: number;
  openWaitingFor: number;
  totalOpenDeliverables: number;
  recurringAuditIssues: Array<{ label: string; count: number }>;
}

export interface WeeklyReviewReport {
  generated_at: string;
  period_label: string;
  pace_summary: string;
  bottlenecks: string[];
  monday_priorities: string[];
  stats: WeeklyReviewStats;
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
  pii_masked_count: number;
}

export type AuditStatus = 'fail' | 'warning' | 'pass';
export type AuditCluster = 'technical' | 'format' | 'content' | 'consistency';

export interface AuditItem {
  id: string;
  session_id: string;
  rule_id: string;
  rule_content: string;
  status: AuditStatus;
  location: string;
  evidence_quote: string;
  fix_suggestion: string;
  is_technical?: boolean;
  cluster?: AuditCluster;
  is_resolved?: boolean;
}

export interface ManualChecklistEntry {
  rule_id: string;
  checked: boolean;
}

export interface AuditSession {
  id: string;
  deliverable_id: string;
  space_id: string;
  file_name: string;
  version_number: number;
  readiness_score: number;
  previous_session_id?: string | null;
  previous_readiness_score?: number | null;
  brief_reference_title?: string;
  slide_image_count?: number;
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
  summary: string;
  manual_rule_ids: string[];
  manual_checked_ids: string[];
  manual_checklist_json?: ManualChecklistEntry[];
  pii_masked_count?: number;
  created_at: string;
}

export interface DatabaseState {
  workspaces: Workspace[];
  spaces: Space[];
  stakeholders: Stakeholder[];
  documents: DocumentItem[];
  document_chunks: DocumentChunk[];
  study_packs: StudyPack[];
  sop_templates: SopTemplate[];
  notes: NoteItem[];
  raw_captures: RawCapture[];
  rules: AtomicRule[];
  deliverables: Deliverable[];
  audit_sessions: AuditSession[];
  audit_items: AuditItem[];
}

export const STUDY_PIPELINE_STAGES: StudyPipelineStage[] = [
  'Chưa bắt đầu',
  'Đang soạn thảo',
  'Đã qua AI Audit',
  'Đã hoàn thành nộp bài',
];

export const WORK_PIPELINE_STAGES: WorkPipelineStage[] = [
  'Dự thảo (Draft)',
  'Đã qua AI QA',
  'Kiểm duyệt nội bộ',
  'Đã gửi đối tác',
  'Đang sửa đổi (Revision)',
  'Đã nghiệm thu (Approved)',
];

// ============================================================================
// ĐRL TRACKER (HƯỚNG DẪN 1554/HD-CSII)
// ============================================================================

export type DrlDisciplineLevel = 'none' | 'reprimand' | 'warning' | 'suspended';

export type DrlCategoryCode = '1.1' | '3.1' | '3.2' | '3.3' | '4.2' | '5.1' | '5.2';

export interface DrlSemester {
  id: string;
  owner_id: string;
  semester_name: string;
  gpa_4: number;
  is_financial_aid: boolean;
  v_2_1_count: number;
  v_2_2_count: number;
  v_4_1_count: number;
  discipline_level: DrlDisciplineLevel;
  created_at: string;
  updated_at: string;
}

export interface DrlActivity {
  id: string;
  semester_id: string;
  owner_id: string;
  title: string;
  activity_date: string;
  category_code: DrlCategoryCode;
  is_media_share: boolean;
  is_violation: boolean;
  raw_points: number;
  organizer: string;
  proof_url: string;
  ai_reasoning: string;
  created_at: string;
}

// ============================================================================
// PERSONAL VAULT (AES-256-GCM ZERO-KNOWLEDGE & UTILITIES SUITE)
// ============================================================================

export type VaultDomainIcon =
  | 'User'
  | 'GraduationCap'
  | 'CreditCard'
  | 'FileBadge'
  | 'Link2'
  | 'Building2'
  | 'Shield'
  | 'FolderLock';

export type VaultFieldType = 'text' | 'number' | 'date' | 'url' | 'multiline';

export interface VaultConfig {
  id: string;
  user_id: string;
  salt: string;
  iterations: number;
  verify_iv: string;
  verify_ciphertext: string;
  auto_lock_minutes: number;
  created_at: string;
  updated_at?: string;
}

export interface VaultDomain {
  id: string;
  user_id: string;
  name: string;
  description: string;
  icon: VaultDomainIcon;
  sort_order: number;
  created_at: string;
}

export interface VaultEntryRecord {
  id: string;
  user_id: string;
  domain_id: string;
  label: string;
  field_key: string;
  field_type: VaultFieldType;
  iv: string;
  ciphertext: string;
  is_sensitive: boolean;
  is_pinned: boolean;
  sort_order: number;
  created_at: string;
  updated_at?: string;
}

export interface VaultDecryptedPayload {
  value: string;
  note?: string;
  expiry_date?: string;
  is_pinned?: boolean;
}

export interface VaultEntryDecrypted extends VaultEntryRecord {
  value: string;
  note: string;
  expiry_date: string;
  decryption_failed?: boolean;
}

export interface VaultTemplate {
  id: string;
  user_id: string;
  title: string;
  category: string;
  body: string;
  created_at: string;
  updated_at?: string;
}

// ============================================================================
// SMART KICKOFF PLAYBOOK (TRỢ LÝ KHỞI TẠO & TRIỂN KHAI LỘ TRÌNH)
// ============================================================================

export type PlaybookType =
  | 'event_activity'
  | 'study_mastery'
  | 'nckh'
  | 'essay'
  | 'report'
  | 'custom';

export type PlaybookStepStatus = 'todo' | 'in_progress' | 'done';

export interface PlaybookChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface PlaybookQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  short_answer_hint?: string;
}

export interface PlaybookStudySection {
  id: string;
  title: string;
  summary: string;
  key_concepts: string[];
  mastered: boolean;
  quiz_questions: PlaybookQuizQuestion[];
  quiz_score: number | null;
  quiz_passed: boolean;
}

export interface PlaybookStep {
  id: string;
  order: number;
  phase: string;
  title: string;
  description: string;
  suggested_due_at: string; // YYYY-MM-DD
  status: PlaybookStepStatus;
  checklist: PlaybookChecklistItem[];
  is_meeting_step?: boolean;
  meeting_agenda?: string;
  is_audit_step?: boolean;
  is_retrospective_step?: boolean;
  is_outline_step?: boolean;
  is_study_sections_step?: boolean;
  is_mini_quiz_step?: boolean;
  is_final_exam_step?: boolean;
  synced_deliverable_id?: string | null;
}

export interface KickoffPlaybook {
  id: string;
  owner_id: string;
  space_id: string;
  workspace_type: WorkspaceType;
  playbook_type: PlaybookType;
  title: string;
  goal: string;
  target_deadline: string; // YYYY-MM-DD
  source_document_ids: string[];
  source_note_ids: string[];
  source_rule_ids: string[];
  steps_json: PlaybookStep[];
  study_sections_json: PlaybookStudySection[];
  final_exam_json: PlaybookQuizQuestion[];
  final_exam_score: number | null;
  synced_to_masterplan: boolean;
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
  pii_masked_count: number;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// CASE LIBRARY (THƯ VIỆN TÌNH HUỐNG & BÀI HỌC KINH NGHIỆM)
// ============================================================================

export type CaseLibraryCategory =
  | 'academic'
  | 'client_project'
  | 'team_ops'
  | 'technical'
  | 'event_org';

export type CaseLibrarySeverity = 'critical' | 'warning' | 'insight';

export interface CaseLibraryEntry {
  id: string;
  owner_id: string;
  workspace_id: string;
  space_id: string | null;
  title: string;
  category: CaseLibraryCategory;
  severity: CaseLibrarySeverity;
  situation: string;
  root_cause: string;
  action_taken: string;
  lesson_learned: string;
  prevention_rule: string;
  tags: string[];
  source_ref: string;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// OMNI-COMMAND HOME (GEMINI-STYLE SINGLE ENTRY & HUMAN-IN-THE-LOOP ROUTING)
// ============================================================================

export type OmniDestinationType =
  | 'document'
  | 'deadline'
  | 'event'
  | 'note'
  | 'rule'
  | 'drl_activity'
  | 'case_library'
  | 'masterplan_batch';

export type OmniCitationEntityType =
  | 'document'
  | 'note'
  | 'deliverable'
  | 'rule'
  | 'drl'
  | 'case_library';

export interface OmniAttachmentMeta {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'text' | 'image' | 'pptx';
  extractedText: string;
  base64?: string;
  previewUrl?: string;
}

export interface OmniCitation {
  index: number;
  entity_type: OmniCitationEntityType;
  entity_id: string;
  space_id?: string | null;
  title: string;
  snippet: string;
}

export interface OmniBatchTaskDraft {
  title: string;
  due_at: string;
  item_type?: DeliverableItemType;
  phase?: string;
  color_tag?: DeliverableColorTag;
}

export interface OmniProposedItem {
  id: string;
  selected: boolean;
  destination: OmniDestinationType;
  space_id: string;
  new_space_name?: string;
  new_space_code?: string;
  title: string;
  summary_or_body: string;
  due_at?: string;
  start_at?: string;
  color_tag?: DeliverableColorTag;
  eisenhower_quadrant?: EisenhowerQuadrant;
  channel?: string;
  rule_severity?: RuleSeverity;
  drl_category_code?: DrlCategoryCode;
  drl_points?: number;
  drl_organizer?: string;
  case_category?: CaseLibraryCategory;
  case_severity?: CaseLibrarySeverity;
  case_situation?: string;
  case_root_cause?: string;
  case_lesson?: string;
  case_prevention?: string;
  case_tags?: string[];
  batch_items?: OmniBatchTaskDraft[];
  source_file_name?: string;
  source_file_type?: DocumentFileType;
}

export interface OmniSavedTarget {
  label: string;
  destination: OmniDestinationType;
  entity_id: string;
  space_id?: string | null;
}

export interface OmniMessageRecord {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: Array<{
    name: string;
    size: number;
    kind: OmniAttachmentMeta['kind'];
  }>;
  branch?: 'query_answer' | 'ingest_plan' | 'hybrid' | 'clarify';
  citations?: OmniCitation[];
  routing_reason?: string;
  proposed_items?: OmniProposedItem[];
  proposal_status?: 'pending' | 'saved' | 'cancelled';
  saved_targets?: OmniSavedTarget[];
  clarify_options?: string[];
  engine?: 'gemini' | 'local_fallback';
  pii_masked_count?: number;
  created_at: string;
}

// ============================================================================
// NOTEBOOK STUDIO (3-COLUMN GROUNDED DOCUMENT ASSISTANT)
// ============================================================================

export type NotebookSourceType = 'document' | 'note';

export interface NotebookCitation {
  index: number;
  source_id: string;
  source_type: NotebookSourceType;
  source_title: string;
  quote: string;
}

export interface NotebookChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: NotebookCitation[];
  engine?: 'gemini' | 'local_fallback';
  created_at: string;
}

export type NotebookStudioToolMode =
  | 'briefing'
  | 'study_guide'
  | 'faq_quiz'
  | 'concept_matrix'
  | 'action_checklist';

export interface NotebookStudioArtifact {
  id: string;
  mode: NotebookStudioToolMode;
  title: string;
  summary_md: string;
  key_takeaways: string[];
  structured_items: Array<{
    heading: string;
    detail: string;
    meta?: string;
  }>;
  source_count: number;
  engine: 'gemini' | 'local_fallback';
  created_at: string;
}



