import JSZip from 'jszip';
import type {
  AtomicRule,
  AuditCluster,
  AudioBookmark,
  CheatSheetItem,
  Deliverable,
  FlashcardItem,
  PracticeQuestionItem,
  RuleCheckMode,
  RuleScope,
  RuleSeverity,
  Space,
  Stakeholder,
  WorkspaceType,
} from '../types/schema';

export type CaptureMode = 'quick' | 'bulk_import' | 'feedback_to_rule';

export interface CaptureRuleDraft {
  id: string;
  selected: boolean;
  content: string;
  space_id: string;
  stakeholder_id?: string | null;
  severity: RuleSeverity;
  check_mode: RuleCheckMode;
  activity_type: string;
  note_type: string;
  scope: RuleScope;
}

export interface CaptureDeliverableDraft {
  id: string;
  selected: boolean;
  title: string;
  space_id: string;
  due_at: string;
  channel: string;
  required_format: string;
  naming_pattern: string;
  direction: 'mine' | 'waiting_for';
}

export interface CaptureDeadlineUpdateDraft {
  id: string;
  selected: boolean;
  deliverable_id: string;
  old_due_at: string;
  new_due_at: string;
  reason: string;
}

export interface CaptureResponse {
  extracted_rules: Omit<CaptureRuleDraft, 'id' | 'selected'>[];
  new_deliverables: Omit<CaptureDeliverableDraft, 'id' | 'selected'>[];
  deadline_updates: Omit<CaptureDeadlineUpdateDraft, 'id' | 'selected'>[];
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
  reference_time: string;
}

export interface AuditApiItem {
  rule_id: string;
  rule_content: string;
  status: 'fail' | 'warning' | 'pass';
  location: string;
  evidence_quote: string;
  fix_suggestion: string;
  is_technical: boolean;
  cluster?: AuditCluster;
  is_resolved?: boolean;
}

export interface SlideImagePayload {
  name: string;
  base64: string;
  mimeType: string;
  previewUrl?: string;
}

export interface SessionSummaryResponse {
  zalo_slack_message: string;
  formal_email_subject: string;
  formal_email_body: string;
  audio_highlights: string[];
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
}

export interface StudyPackGenerationResponse {
  cheat_sheet: CheatSheetItem[];
  flashcards: FlashcardItem[];
  practice_questions: PracticeQuestionItem[];
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
}

export interface AuditApiResponse {
  readiness_score: number;
  items: AuditApiItem[];
  manual_rules: AtomicRule[];
  summary: string;
  pii_masked_count: number;
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
}

export async function runAiCapture(params: {
  rawText: string;
  spaces: Space[];
  stakeholders?: Stakeholder[];
  openDeliverables: Deliverable[];
  workspaceType: WorkspaceType;
  captureMode?: CaptureMode;
  preferredSpaceId?: string;
  preferredStakeholderId?: string | null;
}): Promise<CaptureResponse> {
  const res = await fetch('/api/ai/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rawText: params.rawText,
      spaces: params.spaces.map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        workspace_id: s.workspace_id,
        stakeholder_id: s.stakeholder_id,
      })),
      stakeholders: (params.stakeholders || []).map((st) => ({
        id: st.id,
        name: st.name,
        role: st.role,
        workspace_id: st.workspace_id,
      })),
      openDeliverables: params.openDeliverables.map((d) => ({
        id: d.id,
        space_id: d.space_id,
        title: d.title,
        due_at: d.due_at,
      })),
      workspaceType: params.workspaceType,
      captureMode: params.captureMode || 'quick',
      preferredSpaceId: params.preferredSpaceId,
      preferredStakeholderId: params.preferredStakeholderId,
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || 'Không thể bóc tách nội dung lúc này.');
  }
  return res.json();
}

export interface TextChunkDraft {
  page_number: number;
  content_snippet: string;
}

/**
 * Splits extracted document text into clean ~500-800 character semantic chunks
 * while respecting explicit page/slide markers when present.
 */
export function splitDocumentIntoChunks(rawText: string): TextChunkDraft[] {
  const text = (rawText || '').trim();
  if (!text) return [];

  // Check if text has explicit Slide/Page sections (e.g., from PPTX or form-feeds)
  const explicitPages = text.split(/\f|\n(?=(?:Slide|Trang)\s+\d+[:.\s-])/i).filter((p) => p.trim().length > 0);
  const chunks: TextChunkDraft[] = [];

  const MIN_LEN = 480;
  const MAX_LEN = 800;

  let runningPage = 1;

  for (const section of explicitPages) {
    const pageMatch = section.match(/^(?:Slide|Trang)\s+(\d+)/i);
    if (pageMatch) {
      runningPage = Math.max(1, Number(pageMatch[1]));
    }

    const trimmed = section.trim();
    if (trimmed.length <= MAX_LEN) {
      chunks.push({ page_number: runningPage, content_snippet: trimmed });
      runningPage += 1;
      continue;
    }

    // Slice longer sections cleanly on paragraph / sentence boundaries
    const paragraphs = trimmed.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    let buffer = '';

    for (const para of paragraphs) {
      if (buffer.length > 0 && buffer.length + para.length + 1 > MAX_LEN) {
        chunks.push({ page_number: runningPage, content_snippet: buffer.trim() });
        runningPage += 1;
        buffer = '';
      }

      if (para.length > MAX_LEN) {
        // Split very long paragraph into ~650 char windows on whitespace
        let cursor = 0;
        while (cursor < para.length) {
          let end = Math.min(para.length, cursor + 680);
          if (end < para.length) {
            const lastSpace = para.lastIndexOf(' ', end);
            if (lastSpace > cursor + MIN_LEN * 0.6) {
              end = lastSpace;
            }
          }
          chunks.push({
            page_number: runningPage,
            content_snippet: para.slice(cursor, end).trim(),
          });
          runningPage += 1;
          cursor = end;
        }
      } else {
        buffer = buffer ? `${buffer}\n${para}` : para;
        if (buffer.length >= MIN_LEN) {
          chunks.push({ page_number: runningPage, content_snippet: buffer.trim() });
          runningPage += 1;
          buffer = '';
        }
      }
    }

    if (buffer.trim().length > 0) {
      chunks.push({ page_number: runningPage, content_snippet: buffer.trim() });
      runningPage += 1;
    }
  }

  return chunks.slice(0, 24);
}

export async function generateEmbeddings(
  texts: string[]
): Promise<{ embeddings: (number[] | null)[]; engine: 'gemini' | 'local_fallback' }> {
  if (!texts.length) {
    return { embeddings: [], engine: 'local_fallback' };
  }
  try {
    const res = await fetch('/api/ai/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts }),
    });
    if (!res.ok) {
      return { embeddings: texts.map(() => null), engine: 'local_fallback' };
    }
    const data = (await res.json()) as {
      embeddings?: (number[] | null)[];
      engine?: 'gemini' | 'local_fallback';
    };
    return {
      embeddings: Array.isArray(data.embeddings)
        ? data.embeddings
        : texts.map(() => null),
      engine: data.engine === 'gemini' ? 'gemini' : 'local_fallback',
    };
  } catch {
    return { embeddings: texts.map(() => null), engine: 'local_fallback' };
  }
}

export async function runAiAudit(params: {
  deliverable: Deliverable;
  rules: AtomicRule[];
  fileName: string;
  fileText: string;
  fileBase64?: string;
  fileMimeType?: string;
  slideImages?: Array<{ name: string; base64: string; mimeType: string }>;
  briefText?: string;
  briefTitle?: string;
  previousIssues?: Array<{
    rule_id: string;
    rule_content: string;
    status: string;
    location: string;
    evidence_quote: string;
  }>;
  workspaceType: WorkspaceType;
}): Promise<AuditApiResponse> {
  const res = await fetch('/api/ai/audit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deliverable: {
        id: params.deliverable.id,
        title: params.deliverable.title,
        required_format: params.deliverable.required_format,
        naming_pattern: params.deliverable.naming_pattern,
        channel: params.deliverable.channel,
      },
      rules: params.rules.map((r) => ({
        id: r.id,
        content: r.content,
        severity: r.severity,
        check_mode: r.check_mode,
        scope: r.scope,
      })),
      fileName: params.fileName,
      fileText: params.fileText,
      fileBase64: params.fileBase64,
      fileMimeType: params.fileMimeType,
      slideImages: params.slideImages || [],
      briefText: params.briefText || '',
      briefTitle: params.briefTitle || '',
      previousIssues: params.previousIssues || [],
      workspaceType: params.workspaceType,
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || 'Không thể chạy kiểm duyệt bản nháp.');
  }
  return res.json();
}

export async function runSessionSummary(params: {
  noteTitle: string;
  noteBody: string;
  spaceName: string;
  spaceCode: string;
  workspaceType: WorkspaceType;
  audioBookmarks?: AudioBookmark[];
}): Promise<SessionSummaryResponse> {
  const res = await fetch('/api/ai/summarize-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      noteTitle: params.noteTitle,
      noteBody: params.noteBody,
      spaceName: params.spaceName,
      spaceCode: params.spaceCode,
      workspaceType: params.workspaceType,
      audioBookmarks: (params.audioBookmarks || []).map((b) => ({
        timestamp_sec: b.timestamp_sec,
        label: b.label,
      })),
    }),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || 'Không thể xuất tóm tắt phiên làm việc.');
  }
  return res.json();
}

export async function runStudyPackGeneration(params: {
  title: string;
  spaceName: string;
  spaceCode: string;
  sourceDocuments: Array<{ title: string; content: string }>;
  sourceNotes: Array<{ title: string; content: string }>;
  spaceRules: Array<{ content: string; severity: string }>;
}): Promise<StudyPackGenerationResponse> {
  const res = await fetch('/api/ai/study-pack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || 'Không thể tổng hợp bộ ôn tập lúc này.');
  }
  return res.json();
}

/**
 * Browser-only image encoder for multimodal slide audit (Zero Retention: never uploaded to Storage).
 */
export async function extractImageBase64(file: File): Promise<SlideImagePayload> {
  const buffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  const mimeType = file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
  return {
    name: file.name,
    base64,
    mimeType,
    previewUrl: `data:${mimeType};base64,${base64}`,
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Browser-safe file text extractor for .txt, .md, .docx, .pptx, and .pdf
 * Never relies on Node-only modules like fs or pdf-parse.
 */
export async function extractBrowserFilePayload(file: File): Promise<{
  fileName: string;
  text: string;
  base64?: string;
  mimeType?: string;
}> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.csv') || lower.endsWith('.json')) {
    const text = await file.text();
    return { fileName: file.name, text };
  }

  if (lower.endsWith('.docx')) {
    try {
      const buffer = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buffer);
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (docXml) {
        const paragraphs = docXml
          .split(/<\/w:p>/g)
          .map((p) =>
            p
              .replace(/<w:tab\/>/g, ' ')
              .replace(/<[^>]+>/g, '')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .trim()
          )
          .filter(Boolean);
        return {
          fileName: file.name,
          text: paragraphs.join('\n'),
        };
      }
    } catch {
      // Fallback below
    }
    return {
      fileName: file.name,
      text: `[Tệp DOCX: ${file.name}] Không đọc được cấu trúc XML trực tiếp — vui lòng dán nội dung văn bản nếu cần phân tích sâu hơn.`,
    };
  }

  if (lower.endsWith('.pptx')) {
    try {
      const buffer = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buffer);
      const slideNames = Object.keys(zip.files)
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
        .sort((a, b) => {
          const na = Number(a.match(/slide(\d+)/)?.[1] || 0);
          const nb = Number(b.match(/slide(\d+)/)?.[1] || 0);
          return na - nb;
        });
      const slideTexts: string[] = [];
      for (let i = 0; i < slideNames.length; i++) {
        const xml = await zip.file(slideNames[i])?.async('string');
        if (xml) {
          const cleaned = xml
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (cleaned) {
            slideTexts.push(`Slide ${i + 1}: ${cleaned}`);
          }
        }
      }
      if (slideTexts.length > 0) {
        return { fileName: file.name, text: slideTexts.join('\n\n') };
      }
    } catch {
      // Fallback below
    }
  }

  if (lower.endsWith('.pdf')) {
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    // Also extract printable UTF-8/ASCII strings for offline fallback preview
    const decoder = new TextDecoder('latin1');
    const rawStr = decoder.decode(buffer);
    const extractedParens = Array.from(rawStr.matchAll(/\(([^()\\]{4,180})\)/g))
      .map((m) => m[1].trim())
      .filter((s) => /[a-zA-Z0-9]/.test(s))
      .slice(0, 120)
      .join(' ');
    return {
      fileName: file.name,
      text:
        extractedParens.length > 40
          ? extractedParens
          : `[Tệp PDF: ${file.name}, ${(file.size / 1024).toFixed(1)} KB] Đã đính kèm tệp PDF gốc cho đường ống thẩm định AI.`,
      base64: file.size <= 8 * 1024 * 1024 ? base64 : undefined,
      mimeType: 'application/pdf',
    };
  }

  const text = await file.text().catch(() => '');
  return { fileName: file.name, text };
}
