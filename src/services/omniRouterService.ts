import JSZip from 'jszip';
import type {
  AtomicRule,
  CaseLibraryCategory,
  CaseLibraryEntry,
  CaseLibrarySeverity,
  Deliverable,
  DeliverableColorTag,
  DocumentFileType,
  DocumentItem,
  DrlCategoryCode,
  NoteItem,
  OmniAttachmentMeta,
  OmniBatchTaskDraft,
  OmniCitation,
  OmniDestinationType,
  OmniProposedItem,
  RuleSeverity,
  Space,
  WorkspaceType,
} from '../types/schema';
import { maskSensitiveData } from '../utils/piiMasker';
import { generateUuid } from './caseLibraryStorage';

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Không thể tạo bản xem trước ảnh.'));
    reader.readAsDataURL(file);
  });
}

async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (!docXml) return '';
    return decodeXmlEntities(
      docXml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<\/w:tc>/g, ' | ')
        .replace(/<[^>]+>/g, ' ')
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } catch {
    return '';
  }
}

async function extractPptxText(buffer: ArrayBuffer): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const slideNames = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    const slides: string[] = [];
    for (let i = 0; i < slideNames.length; i++) {
      const xml = await zip.file(slideNames[i])?.async('string');
      if (!xml) continue;
      const text = decodeXmlEntities(
        xml
          .replace(/<\/a:p>/g, '\n')
          .replace(/<[^>]+>/g, ' ')
      )
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{2,}/g, '\n')
        .trim();
      if (text) {
        slides.push(`[Slide ${i + 1}]\n${text}`);
      }
    }
    return slides.join('\n\n').trim();
  } catch {
    return '';
  }
}

async function extractXlsxText(buffer: ArrayBuffer): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const sharedStringsXml = await zip.file('xl/sharedStrings.xml')?.async('string');
    const sharedStrings: string[] = [];
    if (sharedStringsXml) {
      const siMatches = sharedStringsXml.match(/<si[\s\S]*?<\/si>/g) || [];
      for (const si of siMatches) {
        const tMatches = si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
        const combined = tMatches
          .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')))
          .join('');
        sharedStrings.push(combined);
      }
    }

    const sheetNames = Object.keys(zip.files)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = Number(a.match(/sheet(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/sheet(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    const lines: string[] = [];
    for (let sIdx = 0; sIdx < sheetNames.length && sIdx < 4; sIdx++) {
      const sheetXml = await zip.file(sheetNames[sIdx])?.async('string');
      if (!sheetXml) continue;
      const rowMatches = sheetXml.match(/<row[\s\S]*?<\/row>/g) || [];
      if (sheetNames.length > 1) {
        lines.push(`[Sheet ${sIdx + 1}]`);
      }
      for (const rowXml of rowMatches.slice(0, 120)) {
        const cellMatches = rowXml.match(/<c\b[\s\S]*?<\/c>/g) || [];
        const rowValues: string[] = [];
        for (const cellXml of cellMatches) {
          const isShared = /\bt="s"/.test(cellXml);
          const isInline = /\bt="inlineStr"/.test(cellXml);
          if (isInline) {
            const inlineT = cellXml.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] || '';
            rowValues.push(decodeXmlEntities(inlineT).trim());
          } else {
            const valMatch = cellXml.match(/<v>([\s\S]*?)<\/v>/)?.[1] || '';
            if (isShared) {
              const idx = Number(valMatch);
              rowValues.push((sharedStrings[idx] || '').trim());
            } else {
              rowValues.push(decodeXmlEntities(valMatch).trim());
            }
          }
        }
        const cleaned = rowValues.filter(Boolean);
        if (cleaned.length > 0) {
          lines.push(cleaned.join(' | '));
        }
      }
    }
    return lines.join('\n').trim();
  } catch {
    return '';
  }
}

function extractPdfPrintableFallback(buffer: ArrayBuffer): string {
  try {
    const bytes = new Uint8Array(buffer.slice(0, 260000));
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if ((b >= 32 && b <= 126) || b === 10 || b === 13) {
        out += String.fromCharCode(b);
      } else {
        out += ' ';
      }
    }
    const textBlocks = out.match(/\(([^()]{4,180})\)/g) || [];
    const cleaned = textBlocks
      .map((s) => s.slice(1, -1).replace(/\\[nrt]/g, ' ').trim())
      .filter((s) => /[a-zA-Z0-9]{3,}/.test(s) && !/^Adobe|^PDF|^Type\b/.test(s))
      .slice(0, 140)
      .join(' ');
    return cleaned.slice(0, 6000);
  } catch {
    return '';
  }
}

export async function extractOmniAttachment(file: File): Promise<OmniAttachmentMeta> {
  const lower = file.name.toLowerCase();
  const id = generateUuid();

  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lower)) {
    const [base64, previewUrl] = await Promise.all([
      readFileAsBase64(file),
      readFileAsDataUrl(file),
    ]);
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'image/png',
      kind: 'image',
      extractedText: `[Ảnh đính kèm: ${file.name}]`,
      base64,
      previewUrl,
    };
  }

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    const [buffer, base64] = await Promise.all([
      file.arrayBuffer(),
      file.size <= 7 * 1024 * 1024 ? readFileAsBase64(file) : Promise.resolve(undefined),
    ]);
    const fallbackText = extractPdfPrintableFallback(buffer);
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: 'application/pdf',
      kind: 'pdf',
      extractedText: fallbackText || `[Tệp PDF: ${file.name}]`,
      base64,
    };
  }

  if (lower.endsWith('.docx')) {
    const buffer = await file.arrayBuffer();
    const text = await extractDocxText(buffer);
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      kind: 'docx',
      extractedText: text || `[Tệp DOCX: ${file.name}]`,
    };
  }

  if (lower.endsWith('.pptx')) {
    const buffer = await file.arrayBuffer();
    const text = await extractPptxText(buffer);
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      kind: 'pptx',
      extractedText: text || `[Tệp PPTX: ${file.name}]`,
    };
  }

  if (lower.endsWith('.xlsx')) {
    const buffer = await file.arrayBuffer();
    const text = await extractXlsxText(buffer);
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      kind: 'xlsx',
      extractedText: text || `[Bảng tính XLSX: ${file.name}]`,
    };
  }

  if (lower.endsWith('.csv')) {
    const text = await file.text();
    return {
      id,
      name: file.name,
      size: file.size,
      mimeType: 'text/csv',
      kind: 'csv',
      extractedText: text.slice(0, 16000),
    };
  }

  const text = await file.text().catch(() => '');
  return {
    id,
    name: file.name,
    size: file.size,
    mimeType: file.type || 'text/plain',
    kind: 'text',
    extractedText: text.slice(0, 16000) || `[Tệp văn bản: ${file.name}]`,
  };
}

export function mapAttachmentKindToDocFileType(
  kind: OmniAttachmentMeta['kind']
): DocumentFileType {
  if (kind === 'pdf') return 'pdf';
  if (kind === 'docx') return 'docx';
  if (kind === 'pptx') return 'pptx';
  if (kind === 'image') return 'image';
  return 'txt';
}

export interface RunOmniCommandParams {
  userText: string;
  attachments: OmniAttachmentMeta[];
  workspaceType: WorkspaceType;
  privacyPiiMasking: boolean;
  spaces: Space[];
  deliverables: Deliverable[];
  documents: DocumentItem[];
  notes: NoteItem[];
  rules: AtomicRule[];
  cases: CaseLibraryEntry[];
  drlSummary: string;
}

export interface RunOmniCommandResult {
  branch: 'query_answer' | 'ingest_plan' | 'hybrid' | 'clarify';
  answer_md: string;
  routing_reason: string;
  citations: OmniCitation[];
  proposed_items: OmniProposedItem[];
  clarify_options: string[];
  engine: 'gemini' | 'local_fallback';
  pii_masked_count: number;
}

const VALID_DESTINATIONS: OmniDestinationType[] = [
  'document',
  'deadline',
  'event',
  'note',
  'rule',
  'drl_activity',
  'case_library',
  'masterplan_batch',
];

const VALID_COLORS: DeliverableColorTag[] = ['crimson', 'amber', 'forest', 'slate', 'ink'];
const VALID_RULE_SEVERITIES: RuleSeverity[] = ['forbidden', 'warning', 'tip'];
const VALID_DRL_CODES: DrlCategoryCode[] = ['1.1', '3.1', '3.2', '3.3', '4.2', '5.1', '5.2'];
const VALID_CASE_CATS: CaseLibraryCategory[] = [
  'academic',
  'client_project',
  'team_ops',
  'technical',
  'event_org',
];
const VALID_CASE_SEVS: CaseLibrarySeverity[] = ['critical', 'warning', 'insight'];

function buildIsoOffset(daysFromNow = 3, hour = 23, minute = 59): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:${pad(minute)}:00+07:00`;
}

function parseVietnameseDateHint(text: string): string {
  const isoMatch = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T23:59:00+07:00`;
  }
  const vnMatch = text.match(/(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?/);
  if (vnMatch) {
    const day = Number(vnMatch[1]);
    const month = Number(vnMatch[2]);
    const yearRaw = vnMatch[3] ? Number(vnMatch[3]) : new Date().getFullYear();
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${year}-${pad(month)}-${pad(day)}T23:59:00+07:00`;
    }
  }
  if (/ngày mai|mai\b/i.test(text)) return buildIsoOffset(1, 23, 59);
  if (/hôm nay/i.test(text)) return buildIsoOffset(0, 23, 59);
  if (/tuần sau/i.test(text)) return buildIsoOffset(7, 23, 59);
  return buildIsoOffset(3, 23, 59);
}

function guessSpaceId(text: string, spaces: Space[]): string {
  const lower = text.toLowerCase();
  for (const s of spaces) {
    if (
      (s.code && lower.includes(s.code.toLowerCase())) ||
      (s.name && lower.includes(s.name.toLowerCase()))
    ) {
      return s.id;
    }
  }
  return spaces[0]?.id || '__new__';
}

function normalizeProposedItems(
  rawItems: unknown[],
  spaces: Space[],
  attachments: OmniAttachmentMeta[]
): OmniProposedItem[] {
  const validSpaceIds = new Set(spaces.map((s) => s.id));
  const defaultSpaceId = spaces[0]?.id || '__new__';

  return rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item): OmniProposedItem => {
      const dest = VALID_DESTINATIONS.includes(item.destination as OmniDestinationType)
        ? (item.destination as OmniDestinationType)
        : 'note';
      const rawSpace = typeof item.space_id === 'string' ? item.space_id : '';
      const spaceId =
        rawSpace === '__new__'
          ? '__new__'
          : validSpaceIds.has(rawSpace)
            ? rawSpace
            : defaultSpaceId;

      const sourceFileName =
        typeof item.source_file_name === 'string' && item.source_file_name
          ? item.source_file_name
          : dest === 'document' && attachments[0]
            ? attachments[0].name
            : undefined;
      const matchedAtt = sourceFileName
        ? attachments.find((a) => a.name === sourceFileName)
        : undefined;

      const batchItems: OmniBatchTaskDraft[] | undefined = Array.isArray(item.batch_items)
        ? item.batch_items
            .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
            .map((b) => ({
              title: String(b.title || 'Đầu việc mới').trim(),
              due_at: typeof b.due_at === 'string' && b.due_at ? b.due_at : buildIsoOffset(3),
              item_type: b.item_type === 'event' ? 'event' : 'deadline',
              phase: typeof b.phase === 'string' ? b.phase : '',
              color_tag: VALID_COLORS.includes(b.color_tag as DeliverableColorTag)
                ? (b.color_tag as DeliverableColorTag)
                : 'slate',
            }))
        : undefined;

      return {
        id: generateUuid(),
        selected: true,
        destination: dest,
        space_id: spaceId,
        new_space_name:
          typeof item.new_space_name === 'string' && item.new_space_name.trim()
            ? item.new_space_name.trim()
            : spaceId === '__new__'
              ? 'Không gian mới'
              : undefined,
        new_space_code:
          typeof item.new_space_code === 'string' && item.new_space_code.trim()
            ? item.new_space_code.trim().toUpperCase().slice(0, 8)
            : spaceId === '__new__'
              ? 'NEW'
              : undefined,
        title: String(item.title || 'Mục mới chưa đặt tên').trim(),
        summary_or_body: String(item.summary_or_body || '').trim(),
        due_at: typeof item.due_at === 'string' && item.due_at ? item.due_at : undefined,
        start_at: typeof item.start_at === 'string' && item.start_at ? item.start_at : undefined,
        color_tag: VALID_COLORS.includes(item.color_tag as DeliverableColorTag)
          ? (item.color_tag as DeliverableColorTag)
          : dest === 'event'
            ? 'forest'
            : dest === 'deadline'
              ? 'crimson'
              : 'slate',
        eisenhower_quadrant:
          item.eisenhower_quadrant === 'urgent_important' ||
          item.eisenhower_quadrant === 'important' ||
          item.eisenhower_quadrant === 'urgent' ||
          item.eisenhower_quadrant === 'later'
            ? item.eisenhower_quadrant
            : 'important',
        channel: typeof item.channel === 'string' ? item.channel : '',
        rule_severity: VALID_RULE_SEVERITIES.includes(item.rule_severity as RuleSeverity)
          ? (item.rule_severity as RuleSeverity)
          : 'warning',
        drl_category_code: VALID_DRL_CODES.includes(item.drl_category_code as DrlCategoryCode)
          ? (item.drl_category_code as DrlCategoryCode)
          : '3.1',
        drl_points: typeof item.drl_points === 'number' && Number.isFinite(item.drl_points)
          ? item.drl_points
          : 2,
        drl_organizer: typeof item.drl_organizer === 'string' ? item.drl_organizer : '',
        case_category: VALID_CASE_CATS.includes(item.case_category as CaseLibraryCategory)
          ? (item.case_category as CaseLibraryCategory)
          : 'academic',
        case_severity: VALID_CASE_SEVS.includes(item.case_severity as CaseLibrarySeverity)
          ? (item.case_severity as CaseLibrarySeverity)
          : 'warning',
        case_situation: typeof item.case_situation === 'string' ? item.case_situation : '',
        case_root_cause: typeof item.case_root_cause === 'string' ? item.case_root_cause : '',
        case_lesson: typeof item.case_lesson === 'string' ? item.case_lesson : '',
        case_prevention: typeof item.case_prevention === 'string' ? item.case_prevention : '',
        case_tags: Array.isArray(item.case_tags)
          ? item.case_tags.map((t) => String(t).trim()).filter(Boolean)
          : [],
        batch_items: batchItems,
        source_file_name: sourceFileName,
        source_file_type: matchedAtt ? mapAttachmentKindToDocFileType(matchedAtt.kind) : undefined,
      };
    });
}

function runLocalFallbackOmni(
  params: RunOmniCommandParams,
  piiMaskedCount: number
): RunOmniCommandResult {
  const {
    userText,
    attachments,
    spaces,
    deliverables,
    documents,
    notes,
    rules,
    cases,
    drlSummary,
  } = params;
  const trimmed = userText.trim();
  const lower = trimmed.toLowerCase();
  const defaultSpace = guessSpaceId(
    `${trimmed}\n${attachments.map((a) => a.name).join(' ')}`,
    spaces
  );

  // Branch 1: Attachments present -> propose smart ingest items
  if (attachments.length > 0) {
    const proposals: OmniProposedItem[] = [];
    for (const att of attachments) {
      if (att.kind === 'csv' || att.kind === 'xlsx') {
        const lines = att.extractedText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('[Sheet'));
        const batchItems: OmniBatchTaskDraft[] = lines
          .slice(1, 16)
          .map((line, idx): OmniBatchTaskDraft => {
            const cols = line.split(/[|,;\t]/).map((c) => c.trim()).filter(Boolean);
            return {
              title: cols[0] || `Đầu việc ${idx + 1}`,
              due_at: parseVietnameseDateHint(line),
              item_type: /họp|lịch|sự kiện|workshop/i.test(line) ? 'event' : 'deadline',
              phase: cols[1] || 'Triển khai',
              color_tag: 'slate',
            };
          })
          .filter((b) => b.title.length > 1);

        if (batchItems.length >= 2) {
          proposals.push({
            id: generateUuid(),
            selected: true,
            destination: 'masterplan_batch',
            space_id: defaultSpace,
            new_space_name: defaultSpace === '__new__' ? att.name.replace(/\.[^.]+$/, '') : undefined,
            new_space_code: defaultSpace === '__new__' ? 'PLAN' : undefined,
            title: `Bảng Masterplan từ ${att.name}`,
            summary_or_body: `Tự động tách ${batchItems.length} dòng tiến độ từ tệp ${att.name}.`,
            batch_items: batchItems,
            source_file_name: att.name,
          });
          continue;
        }
      }

      const cleanTitle = att.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const excerpt = att.extractedText.replace(/\s+/g, ' ').trim().slice(0, 320);
      proposals.push({
        id: generateUuid(),
        selected: true,
        destination: 'document',
        space_id: defaultSpace,
        new_space_name: defaultSpace === '__new__' ? cleanTitle.slice(0, 32) : undefined,
        new_space_code: defaultSpace === '__new__' ? 'DOC' : undefined,
        title: cleanTitle || att.name,
        summary_or_body: excerpt || `Tài liệu tải lên từ tệp ${att.name}.`,
        source_file_name: att.name,
        source_file_type: mapAttachmentKindToDocFileType(att.kind),
      });

      // Also detect deadlines inside extracted text
      if (/hạn nộp|deadline|nộp bài|trước ngày/i.test(att.extractedText)) {
        proposals.push({
          id: generateUuid(),
          selected: true,
          destination: 'deadline',
          space_id: defaultSpace,
          title: `Hoàn thành & nộp: ${cleanTitle}`,
          summary_or_body: 'Trích xuất tự động từ nội dung tệp đính kèm.',
          due_at: parseVietnameseDateHint(att.extractedText),
          color_tag: 'crimson',
          eisenhower_quadrant: 'urgent_important',
        });
      }
    }

    return {
      branch: 'ingest_plan',
      answer_md: `Đã đọc **${attachments.length} tệp đính kèm** và phân loại sẵn **${proposals.length} mục** bên dưới. Bạn có thể đổi đích đến hoặc chọn lại Môn học / Dự án trước khi lưu.`,
      routing_reason: `Phát hiện tệp đính kèm (${attachments.map((a) => a.name).join(', ')}) cần lưu vào hệ thống.`,
      citations: [],
      proposed_items: proposals,
      clarify_options: [],
      engine: 'local_fallback',
      pii_masked_count: piiMaskedCount,
    };
  }

  // Branch 2: Too short / ambiguous
  if (trimmed.length < 6) {
    return {
      branch: 'clarify',
      answer_md: 'Yêu cầu hơi ngắn — bạn muốn tra cứu thông tin có sẵn hay nạp dữ liệu mới?',
      routing_reason: 'Đầu vào ngắn, cần xác nhận rõ mục đích.',
      citations: [],
      proposed_items: [],
      clarify_options: [
        'Tuần này tôi có hạn nào gấp?',
        'Kiểm tra điểm rèn luyện hiện tại',
        'Tạo deadline mới cho tuần này',
      ],
      engine: 'local_fallback',
      pii_masked_count: piiMaskedCount,
    };
  }

  // Branch 3: Query intent detection
  const isQuery =
    /^(tuần này|hôm nay|kiểm tra|xem|tìm|có hạn|deadline nào|điểm rèn luyện|đrl|lịch của tôi|tình huống|bài học|tài liệu nào|quy tắc nào|tóm tắt|bao nhiêu|khi nào|ở đâu)/i.test(
      lower
    ) || trimmed.endsWith('?');

  if (isQuery) {
    const citations: OmniCitation[] = [];
    const lines: string[] = [];

    // DRL question
    if (/điểm rèn luyện|đrl|rèn luyện/i.test(lower)) {
      lines.push(`**Tổng quan Điểm rèn luyện (ĐRL):** ${drlSummary}`);
      citations.push({
        index: citations.length + 1,
        entity_type: 'drl',
        entity_id: 'drl-overview',
        title: 'Bảng tính Điểm rèn luyện (1554/HD-CSII)',
        snippet: drlSummary.slice(0, 160),
      });
    }

    // Deadlines / schedule question
    if (/hạn|deadline|tuần này|lịch|gấp|sắp tới|việc/i.test(lower)) {
      const now = Date.now();
      const openDelivs = deliverables
        .filter(
          (d) =>
            d.pipeline_stage !== 'Đã hoàn thành nộp bài' &&
            d.pipeline_stage !== 'Đã nghiệm thu (Approved)'
        )
        .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());

      const upcoming = openDelivs.filter((d) => {
        const diffDays = (new Date(d.due_at).getTime() - now) / (1000 * 60 * 60 * 24);
        return diffDays >= -2 && diffDays <= 14;
      });
      const list = upcoming.length > 0 ? upcoming.slice(0, 6) : openDelivs.slice(0, 5);

      if (list.length > 0) {
        lines.push(`**Các mốc sắp tới (${list.length} mục):**`);
        list.forEach((d) => {
          const idx = citations.length + 1;
          const dateLabel = d.due_at ? d.due_at.slice(0, 10) : 'Chưa rõ ngày';
          const kindLabel = d.item_type === 'event' ? 'Sự kiện' : 'Deadline';
          lines.push(`- [${kindLabel}] **${d.title}** — hạn \`${dateLabel}\` (${d.pipeline_stage}) [${idx}]`);
          citations.push({
            index: idx,
            entity_type: 'deliverable',
            entity_id: d.id,
            space_id: d.space_id,
            title: d.title,
            snippet: `${kindLabel} · Hạn ${dateLabel} · ${d.pipeline_stage}`,
          });
        });
      } else {
        lines.push('Hiện chưa có deadline hay sự kiện nào đang mở trong 14 ngày tới.');
      }
    }

    // Keyword search across cases, documents, notes, rules
    const tokens = lower
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !['tôi', 'của', 'nào', 'hiện', 'tại', 'xem', 'tìm', 'kiểm', 'tra', 'có', 'và', 'là', 'cho'].includes(t));

    if (tokens.length > 0) {
      const scoreText = (txt: string) => {
        const lt = txt.toLowerCase();
        return tokens.reduce((acc, tok) => (lt.includes(tok) ? acc + 1 : acc), 0);
      };

      const matchedCases = cases
        .map((c) => ({ c, score: scoreText(`${c.title} ${c.situation} ${c.lesson_learned} ${c.prevention_rule} ${c.tags.join(' ')}`) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      if (matchedCases.length > 0) {
        lines.push('**Bài học từ Thư viện Tình huống:**');
        for (const { c } of matchedCases) {
          const idx = citations.length + 1;
          lines.push(`- **${c.title}**: ${c.lesson_learned || c.prevention_rule} [${idx}]`);
          citations.push({
            index: idx,
            entity_type: 'case_library',
            entity_id: c.id,
            space_id: c.space_id,
            title: c.title,
            snippet: (c.lesson_learned || c.situation).slice(0, 150),
          });
        }
      }

      const matchedDocs = documents
        .map((d) => ({ d, score: scoreText(`${d.title} ${d.summary_text} ${d.content_text}`) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      if (matchedDocs.length > 0) {
        lines.push('**Tài liệu liên quan:**');
        for (const { d } of matchedDocs) {
          const idx = citations.length + 1;
          lines.push(`- **${d.title}**: ${(d.summary_text || d.content_text || '').slice(0, 140)} [${idx}]`);
          citations.push({
            index: idx,
            entity_type: 'document',
            entity_id: d.id,
            space_id: d.space_id,
            title: d.title,
            snippet: (d.summary_text || d.content_text || '').slice(0, 150),
          });
        }
      }

      const matchedNotes = notes
        .map((n) => ({ n, score: scoreText(`${n.title} ${n.content_json?.body || ''}`) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);

      if (matchedNotes.length > 0) {
        lines.push('**Ghi chú phù hợp:**');
        for (const { n } of matchedNotes) {
          const idx = citations.length + 1;
          lines.push(`- **${n.title}**: ${(n.content_json?.body || '').slice(0, 140)} [${idx}]`);
          citations.push({
            index: idx,
            entity_type: 'note',
            entity_id: n.id,
            space_id: n.space_id,
            title: n.title,
            snippet: (n.content_json?.body || '').slice(0, 150),
          });
        }
      }

      const matchedRules = rules
        .map((r) => ({ r, score: scoreText(`${r.content} ${r.activity_type}`) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2);

      if (matchedRules.length > 0) {
        lines.push('**Quy tắc & Lưu ý áp dụng:**');
        for (const { r } of matchedRules) {
          const idx = citations.length + 1;
          lines.push(`- ${r.content} [${idx}]`);
          citations.push({
            index: idx,
            entity_type: 'rule',
            entity_id: r.id,
            space_id: r.space_id,
            title: r.content.slice(0, 60),
            snippet: r.content.slice(0, 150),
          });
        }
      }
    }

    if (lines.length === 0) {
      lines.push(
        'Chưa tìm thấy bản ghi khớp trực tiếp với câu hỏi này trong Không gian hiện tại. Bạn có thể dán trực tiếp tài liệu/thông báo hoặc thêm từ khóa cụ thể hơn.'
      );
    }

    return {
      branch: 'query_answer',
      answer_md: lines.join('\n'),
      routing_reason: 'Tra cứu trực tiếp từ dữ liệu học tập & công việc (chế độ cục bộ).',
      citations,
      proposed_items: [],
      clarify_options: [],
      engine: 'local_fallback',
      pii_masked_count: piiMaskedCount,
    };
  }

  // Branch 4: Ingest text -> classify into deadline / event / rule / drl_activity / case_library / note
  const proposals: OmniProposedItem[] = [];
  if (/bài học|rút kinh nghiệm|sự cố|case|kinh nghiệm|lỗi lặp/i.test(lower)) {
    proposals.push({
      id: generateUuid(),
      selected: true,
      destination: 'case_library',
      space_id: defaultSpace,
      title: trimmed.split(/[.!\n]/)[0].slice(0, 80) || 'Tình huống rút kinh nghiệm',
      summary_or_body: trimmed,
      case_category: params.workspaceType === 'work' ? 'client_project' : 'academic',
      case_severity: 'warning',
      case_situation: trimmed,
      case_root_cause: 'Cần bổ sung nguyên nhân gốc rễ',
      case_lesson: trimmed.slice(0, 160),
      case_prevention: 'Kiểm tra lại checklist trước khi nộp/bàn giao.',
      case_tags: ['kinh-nghiem'],
    });
  }
  if (/đrl|điểm rèn luyện|hiến máu|tình nguyện|hội thảo|ielts|đoàn|hội sinh viên/i.test(lower)) {
    proposals.push({
      id: generateUuid(),
      selected: true,
      destination: 'drl_activity',
      space_id: defaultSpace,
      title: trimmed.split(/[.!\n]/)[0].slice(0, 80),
      summary_or_body: trimmed,
      due_at: parseVietnameseDateHint(trimmed),
      drl_category_code: /hiến máu|tình nguyện/i.test(lower)
        ? '4.2'
        : /hội thảo|ielts|nckh/i.test(lower)
          ? '1.1'
          : '3.1',
      drl_points: /hiến máu|ielts/i.test(lower) ? 5 : 2,
      drl_organizer: 'Nhà trường / Đoàn - Hội',
    });
  }
  if (/cấm|tuyệt đối không|không được|bắt buộc|lưu ý|quy định|trừ điểm|format|font/i.test(lower)) {
    proposals.push({
      id: generateUuid(),
      selected: true,
      destination: 'rule',
      space_id: defaultSpace,
      title: trimmed.slice(0, 120),
      summary_or_body: trimmed,
      rule_severity: /cấm|tuyệt đối|trừ điểm/i.test(lower) ? 'forbidden' : 'warning',
    });
  }
  if (/họp|lịch học|workshop|seminar|phỏng vấn|gặp mặt|sự kiện/i.test(lower)) {
    const dueIso = parseVietnameseDateHint(trimmed);
    proposals.push({
      id: generateUuid(),
      selected: true,
      destination: 'event',
      space_id: defaultSpace,
      title: trimmed.split(/[.!\n]/)[0].slice(0, 80),
      summary_or_body: trimmed,
      start_at: dueIso.replace('23:59:00', '09:00:00'),
      due_at: dueIso.replace('23:59:00', '10:30:00'),
      color_tag: 'forest',
    });
  } else if (/nộp|deadline|hạn|bài tập|báo cáo|slide|thi\b|kiểm tra|gửi khách/i.test(lower)) {
    proposals.push({
      id: generateUuid(),
      selected: true,
      destination: 'deadline',
      space_id: defaultSpace,
      title: trimmed.split(/[.!\n]/)[0].slice(0, 80),
      summary_or_body: trimmed,
      due_at: parseVietnameseDateHint(trimmed),
      color_tag: 'crimson',
      eisenhower_quadrant: 'urgent_important',
    });
  }

  if (proposals.length === 0) {
    proposals.push({
      id: generateUuid(),
      selected: true,
      destination: 'note',
      space_id: defaultSpace,
      title: trimmed.split(/[.!\n]/)[0].slice(0, 72) || 'Ghi chú nhanh',
      summary_or_body: trimmed,
    });
  }

  return {
    branch: 'ingest_plan',
    answer_md: `Đã phân tích nội dung và đề xuất **${proposals.length} mục** lưu vào hệ thống. Kiểm tra nhanh các trường bên dưới rồi bấm xác nhận.`,
    routing_reason: 'Phân loại tự động nội dung nạp vào theo từ khóa nghiệp vụ.',
    citations: [],
    proposed_items: proposals,
    clarify_options: [],
    engine: 'local_fallback',
    pii_masked_count: piiMaskedCount,
  };
}

export async function runOmniCommand(params: RunOmniCommandParams): Promise<RunOmniCommandResult> {
  const {
    userText,
    attachments,
    workspaceType,
    privacyPiiMasking,
    spaces,
    deliverables,
    documents,
    notes,
    rules,
    cases,
    drlSummary,
  } = params;

  const shouldMask = workspaceType === 'work' && privacyPiiMasking;
  let clientMaskedCount = 0;
  const prep = (txt: string, maxLen = 9000): string => {
    const sliced = (txt || '').slice(0, maxLen);
    if (!shouldMask) return sliced;
    const res = maskSensitiveData(sliced);
    clientMaskedCount += res.maskedCount;
    return res.maskedText;
  };

  try {
    const payload = {
      userText: prep(userText, 10000),
      workspaceType,
      privacyPiiMasking,
      spaces: spaces.map((s) => ({ id: s.id, name: prep(s.name, 120), code: s.code })),
      attachments: attachments.slice(0, 6).map((att) => ({
        name: att.name,
        mimeType: att.mimeType,
        kind: att.kind,
        extractedText: prep(att.extractedText, 8000),
        base64: att.base64,
      })),
      context: {
        deliverables: deliverables.slice(0, 45).map((d) => ({
          id: d.id,
          space_id: d.space_id,
          title: prep(d.title, 120),
          due_at: d.due_at,
          item_type: d.item_type || 'deadline',
          pipeline_stage: d.pipeline_stage,
        })),
        documents: documents.slice(0, 30).map((d) => ({
          id: d.id,
          space_id: d.space_id,
          title: prep(d.title, 120),
          summary: prep(d.summary_text || d.content_text || '', 260),
        })),
        notes: notes.slice(0, 25).map((n) => ({
          id: n.id,
          space_id: n.space_id,
          title: prep(n.title, 120),
          excerpt: prep(n.content_json?.body || '', 220),
        })),
        rules: rules.slice(0, 30).map((r) => ({
          id: r.id,
          space_id: r.space_id,
          content: prep(r.content, 180),
          severity: r.severity,
        })),
        cases: cases.slice(0, 25).map((c) => ({
          id: c.id,
          space_id: c.space_id,
          title: prep(c.title, 120),
          category: c.category,
          severity: c.severity,
          lesson_learned: prep(c.lesson_learned, 180),
          prevention_rule: prep(c.prevention_rule, 140),
        })),
        drlSummary: prep(drlSummary, 800),
      },
    };

    const res = await fetch('/api/ai/omni-route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      return runLocalFallbackOmni(params, clientMaskedCount);
    }

    const data = (await res.json()) as {
      branch?: 'query_answer' | 'ingest_plan' | 'hybrid' | 'clarify';
      answer_md?: string;
      routing_reason?: string;
      citations?: OmniCitation[];
      proposed_items?: unknown[];
      clarify_options?: string[];
      engine?: 'gemini' | 'local_fallback';
      pii_masked_count?: number;
    };

    const normalizedProposals = normalizeProposedItems(
      Array.isArray(data.proposed_items) ? data.proposed_items : [],
      spaces,
      attachments
    );

    const normalizedCitations: OmniCitation[] = Array.isArray(data.citations)
      ? data.citations
          .filter((c) => c && typeof c.entity_id === 'string')
          .map((c, idx) => ({
            index: Number(c.index) || idx + 1,
            entity_type: c.entity_type || 'document',
            entity_id: c.entity_id,
            space_id: c.space_id || null,
            title: c.title || 'Nguồn tham chiếu',
            snippet: c.snippet || '',
          }))
      : [];

    return {
      branch: data.branch || (normalizedProposals.length > 0 ? 'ingest_plan' : 'query_answer'),
      answer_md:
        (typeof data.answer_md === 'string' && data.answer_md.trim()) ||
        (normalizedProposals.length > 0
          ? 'Đã phân loại xong dữ liệu đầu vào — vui lòng rà soát thẻ xác nhận bên dưới.'
          : 'Đã xử lý xong yêu cầu của bạn.'),
      routing_reason: typeof data.routing_reason === 'string' ? data.routing_reason : '',
      citations: normalizedCitations,
      proposed_items: normalizedProposals,
      clarify_options: Array.isArray(data.clarify_options)
        ? data.clarify_options.map(String).filter(Boolean).slice(0, 4)
        : [],
      engine: data.engine === 'gemini' ? 'gemini' : 'local_fallback',
      pii_masked_count: Math.max(clientMaskedCount, Number(data.pii_masked_count) || 0),
    };
  } catch {
    return runLocalFallbackOmni(params, clientMaskedCount);
  }
}
