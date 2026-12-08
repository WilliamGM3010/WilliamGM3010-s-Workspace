import JSZip from 'jszip';
import { GoogleGenAI } from '@google/genai';
import type {
  AtomicRule,
  AuditCluster,
  AuditItem,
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
  WeeklyReviewReport,
  WeeklyReviewStats,
  WorkspaceType,
} from '../types/schema';
import { maskSensitiveData } from '../utils/piiMasker';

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
  item_type?: 'deadline' | 'event';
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

const GEMINI_MODEL = 'gemini-2.5-flash';

/**
 * Resolves Gemini API key across AI Studio Preview, Vite/Vercel (VITE_*), and Node runtimes.
 */
export function getGeminiApiKey(): string {
  const viteEnv =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as Record<string, string | undefined>)
      : {};
  const nodeEnv =
    typeof process !== 'undefined' && process?.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  const apiKey = (
    viteEnv.VITE_GEMINI_API_KEY ||
    viteEnv.VITE_API_KEY ||
    nodeEnv.GEMINI_API_KEY ||
    nodeEnv.API_KEY ||
    ''
  ).trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return '';
  return apiKey;
}

/**
 * Safely parses JSON returned by LLMs: strips ```json fences and extracts the outermost { ... }.
 */
export function safeParseJson<T>(rawText: string, fallback: T): T {
  const stripped = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!stripped) return fallback;
  try {
    return JSON.parse(stripped) as T;
  } catch {
    const firstBrace = stripped.indexOf('{');
    const lastBrace = stripped.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(stripped.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function formatShortError(err: unknown): string {
  if (!err) return 'Lỗi kết nối';
  const obj = err as { status?: number; code?: number | string; message?: string };
  const status = obj.status || (typeof obj.code === 'number' ? obj.code : undefined);
  const msg = obj.message || (err instanceof Error ? err.message : String(err));
  const httpMatch = msg.match(/\b(400|401|403|404|429|500|502|503)\b/);
  const code = status || (httpMatch ? httpMatch[1] : '');
  if (code) return `HTTP ${code}`;
  return msg.slice(0, 70);
}

function normalizeTextForMatch(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function normalizeSeverity(val?: string): RuleSeverity {
  const lower = (val || '').toLowerCase().trim();
  if (lower === 'forbidden' || lower === 'critical' || lower === 'cấm kỵ') return 'forbidden';
  if (lower === 'tip' || lower === 'mẹo hay') return 'tip';
  return 'warning';
}

function getVietnamNowParts(): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sun, 1 = Mon ... 6 = Sat
  iso: string;
  display: string;
} {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(now).map((p) => [p.type, p.value])
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second || '0');

  // Compute weekday in Asia/Ho_Chi_Minh reliably using UTC noon of that calendar day
  const utcDay = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const weekday = utcDay.getUTCDay();
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}+07:00`;
  const display = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  return { year, month, day, hour, minute, weekday, iso, display };
}

function buildVnIsoFromOffset(
  base: { year: number; month: number; day: number },
  addDays: number,
  hour: number,
  minute: number
): string {
  const d = new Date(Date.UTC(base.year, base.month - 1, base.day + addDays, 12, 0, 0));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(
    hour
  )}:${pad(minute)}:00+07:00`;
}

function parseVietnameseDeadline(text: string): { dueAt: string; matched: boolean } {
  const vnNow = getVietnamNowParts();
  const norm = normalizeTextForMatch(text);

  // Extract time: 23h59, 22h00, 17h, 14:30
  let hour = 23;
  let minute = 59;
  const timeMatch = norm.match(/\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b/);
  if (timeMatch) {
    const h = Number(timeMatch[1]);
    const m = timeMatch[2] ? Number(timeMatch[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hour = h;
      minute = m;
    }
  }

  // 1. Explicit date: dd/mm/yyyy or dd/mm or dd-mm
  const dateMatch = norm.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (dateMatch) {
    const d = Number(dateMatch[1]);
    const m = Number(dateMatch[2]);
    let y = dateMatch[3] ? Number(dateMatch[3]) : vnNow.year;
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      // If dd/mm without year is in the past by > 30 days (e.g., Dec -> Jan), roll to next year
      if (!dateMatch[3]) {
        const candidateMs = Date.UTC(y, m - 1, d);
        const nowMs = Date.UTC(vnNow.year, vnNow.month - 1, vnNow.day);
        if (candidateMs < nowMs - 30 * 86400_000) {
          y += 1;
        }
      }
      const pad = (n: number) => String(n).padStart(2, '0');
      return {
        dueAt: `${y}-${pad(m)}-${pad(d)}T${pad(hour)}:${pad(minute)}:00+07:00`,
        matched: true,
      };
    }
  }

  // 2. Relative days: hôm nay, ngày mai, ngày kia
  if (/\bhom nay\b/.test(norm)) {
    return { dueAt: buildVnIsoFromOffset(vnNow, 0, hour, minute), matched: true };
  }
  if (/\bngay mai\b|\bmai\b/.test(norm)) {
    return { dueAt: buildVnIsoFromOffset(vnNow, 1, hour, minute), matched: true };
  }
  if (/\bngay kia\b|\bmot\b/.test(norm)) {
    return { dueAt: buildVnIsoFromOffset(vnNow, 2, hour, minute), matched: true };
  }

  // 3. Vietnamese weekday: Thứ 2..7 / Chủ nhật + tuần này / tuần sau
  const weekdayMatch = norm.match(/\b(?:thu\s*([2-7])|t([2-7])|chu\s*nhat|cn)\b/);
  if (weekdayMatch) {
    let targetDay = 0; // Sunday
    const numStr = weekdayMatch[1] || weekdayMatch[2];
    if (numStr) {
      targetDay = Number(numStr) - 1; // Thứ 2 -> 1 (Mon) ... Thứ 7 -> 6 (Sat)
    } else {
      targetDay = 0; // Chủ nhật
    }

    // Current week Monday-based index (Mon=0..Sun=6)
    const currMonIdx = (vnNow.weekday + 6) % 7;
    const targetMonIdx = (targetDay + 6) % 7;
    let delta = targetMonIdx - currMonIdx;

    if (/\btuan sau\b|\btuan toi\b/.test(norm)) {
      delta += 7;
    } else if (/\btuan nay\b/.test(norm)) {
      if (delta < 0) delta += 7;
    } else if (delta <= 0) {
      delta += 7;
    }

    return { dueAt: buildVnIsoFromOffset(vnNow, delta, hour, minute), matched: true };
  }

  // 4. Default: +3 days at parsed time
  return { dueAt: buildVnIsoFromOffset(vnNow, 3, hour, minute), matched: Boolean(timeMatch) };
}

function detectSpaceFromText(
  text: string,
  spaces: Space[],
  preferredSpaceId?: string
): Space | null {
  const norm = normalizeTextForMatch(text);
  for (const sp of spaces) {
    const normCode = normalizeTextForMatch(sp.code);
    const normName = normalizeTextForMatch(sp.name);
    if (normCode && normCode.length >= 2 && norm.includes(normCode)) {
      return sp;
    }
    if (normName && normName.length >= 4 && norm.includes(normName)) {
      return sp;
    }
  }
  if (preferredSpaceId) {
    const pref = spaces.find((s) => s.id === preferredSpaceId);
    if (pref) return pref;
  }
  return spaces[0] || null;
}

function detectFileFormat(text: string): string {
  const lower = text.toLowerCase();
  if (/\.pdf\b|\bfile pdf\b|\bpdf\b/.test(lower)) return '.pdf';
  if (/\.docx\b|\bword\b|\bdocx\b/.test(lower)) return '.docx';
  if (/\.pptx\b|\bslide\b|\bpowerpoint\b|\bpptx\b/.test(lower)) return '.pptx';
  if (/\.xlsx\b|\bexcel\b/.test(lower)) return '.xlsx';
  if (/\.zip\b/.test(lower)) return '.zip';
  return '.pdf';
}

function detectChannel(text: string, workspaceType: WorkspaceType): string {
  const lower = text.toLowerCase();
  if (/\blms\b|\bcổng lms\b/.test(lower)) return 'LMS';
  if (/\bgoogle drive\b|\bdrive\b/.test(lower)) return 'Google Drive';
  if (/\bslack\b/.test(lower)) return 'Slack';
  if (/\bemail\b|\bgmail\b|\bmail\b/.test(lower)) return 'Email';
  if (/\bzalo\b/.test(lower)) return 'Zalo';
  if (/\btrên lớp\b|\btrực tiếp\b/.test(lower)) return 'Trên lớp';
  return workspaceType === 'work' ? 'Email / Slack' : 'LMS';
}

function detectNamingPattern(text: string): { exampleFile: string; regexPattern: string } {
  const match = text.match(/([A-Za-z0-9]+_[A-Za-z0-9_-]+\.(?:pdf|docx|pptx|xlsx|zip))/i);
  if (!match) return { exampleFile: '', regexPattern: '' };
  const example = match[1];
  const extMatch = example.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'pdf';
  const base = example.slice(0, -(ext.length + 1));
  const parts = base.split('_');
  const patternParts = parts.map((seg) => {
    if (/^\d{6,10}$/.test(seg)) return `\\d{${seg.length}}`;
    if (/^[A-Z]{2,}[0-9]{2,}$/.test(seg)) return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (/^v\d+$/i.test(seg)) return 'v\\d+';
    if (/^Q[1-4]$/i.test(seg)) return 'Q[1-4]';
    return '[A-Za-z0-9-]+';
  });
  return {
    exampleFile: example,
    regexPattern: `^${patternParts.join('_')}\\.${ext}$`,
  };
}

/**
 * Offline / deterministic Vietnamese Regex inbox extractor — guarantees Ctrl+K NEVER crashes or blocks!
 */
export function fallbackExtractInbox(
  rawText: string,
  spaces: Space[],
  openDeliverables: Deliverable[],
  options?: {
    workspaceType?: WorkspaceType;
    captureMode?: CaptureMode;
    stakeholders?: Stakeholder[];
    preferredSpaceId?: string;
    preferredStakeholderId?: string | null;
    reasonNote?: string;
  }
): CaptureResponse {
  const vnNow = getVietnamNowParts();
  const workspaceType = options?.workspaceType || 'study';
  const captureMode = options?.captureMode || 'quick';
  const matchedSpace = detectSpaceFromText(rawText, spaces, options?.preferredSpaceId);
  const spaceId = matchedSpace?.id || spaces[0]?.id || '';
  const stakeholderId =
    options?.preferredStakeholderId ?? matchedSpace?.stakeholder_id ?? null;

  const extracted_rules: Omit<CaptureRuleDraft, 'id' | 'selected'>[] = [];
  const new_deliverables: Omit<CaptureDeliverableDraft, 'id' | 'selected'>[] = [];
  const deadline_updates: Omit<CaptureDeadlineUpdateDraft, 'id' | 'selected'>[] = [];

  const normFull = normalizeTextForMatch(rawText);
  const isWork = workspaceType === 'work';

  // Split into clean sentences / lines
  const lines = rawText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const sentences = rawText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-•*]\s*/, '').trim())
    .filter((s) => s.length >= 10);

  // Extract rules from sentences matching severity keywords
  const seenRuleNorms = new Set<string>();
  for (const sent of sentences) {
    const nSent = normalizeTextForMatch(sent);
    let severity: RuleSeverity | null = null;

    if (/(cam tuyet doi|tuyet doi khong|khong duoc|\bcam\b|khong dung)/.test(nSent)) {
      severity = 'forbidden';
    } else if (/(meo hay|\bmeo\b|nen\s+|goi y|khuyen khich)/.test(nSent)) {
      severity = 'tip';
    } else if (
      /(bat buoc|\bphai\b|luu y|yeu cau|quy dinh|tieu chi|tranh\s+|khong quen|chuan apa|canh bao)/.test(
        nSent
      )
    ) {
      severity = 'warning';
    } else if (captureMode === 'feedback_to_rule' && sent.length >= 18) {
      severity = /(khong|sai|thieu|xoa|bo)/.test(nSent) ? 'forbidden' : 'warning';
    }

    if (!severity) continue;
    // Skip pure deadline announcement lines unless they contain actual constraints
    if (
      /(doi han|gia han|lui han)/.test(nSent) &&
      !/(cam|bat buoc|phai|tranh|meo|chuan)/.test(nSent)
    ) {
      continue;
    }

    const dedupeKey = nSent.slice(0, 60);
    if (seenRuleNorms.has(dedupeKey)) continue;
    seenRuleNorms.add(dedupeKey);

    const isManual = /(in an|in giay|trang phuc|thiet bi|may chieu|gui email|den som|ky ten|cc\s)/.test(
      nSent
    );
    extracted_rules.push({
      content: sent,
      space_id: spaceId,
      stakeholder_id: stakeholderId,
      severity,
      check_mode: isManual ? 'manual' : 'auto',
      activity_type: isWork ? 'Báo cáo công việc' : 'Tiểu luận',
      note_type:
        severity === 'forbidden'
          ? 'Lỗi trừ điểm'
          : severity === 'tip'
            ? 'Mẹo thực thi'
            : 'Bảng kiểm tra',
      scope: captureMode === 'feedback_to_rule' ? 'space' : 'deliverable',
    });
  }

  // Handle deadline extension vs bulk import vs single deliverable
  const hasExtensionIntent = /(gia han|doi han|lui han|chuyen han|chuyen sang|doi sang|doi lich)/.test(
    normFull
  );

  if (captureMode === 'bulk_import') {
    for (const line of lines) {
      const nLine = normalizeTextForMatch(line);
      const parsedDate = parseVietnameseDeadline(line);
      const isMilestone =
        /(tuan\s*\d|phase|giai doan|moc|nop|thuyet trinh|giua ky|cuoi ky|bao ve|ban giao|deck|proposal|bao cao)/.test(
          nLine
        ) && parsedDate.matched;

      if (isMilestone) {
        const cleanTitle = line
          .replace(/^[-•*]\s*/, '')
          .replace(/^(?:Tuần\s*\d+|Phase\s*\d+|Mốc\s*\d+)\s*(?:\([^)]+\))?\s*[:.-]?\s*/i, '')
          .split(/\s*\(\d+%\s*điểm\)/i)[0]
          .trim()
          .slice(0, 120);
        const naming = detectNamingPattern(line);
        new_deliverables.push({
          title: cleanTitle || line.slice(0, 100),
          space_id: spaceId,
          due_at: parsedDate.dueAt,
          channel: detectChannel(line, workspaceType),
          required_format: detectFileFormat(line),
          naming_pattern: naming.regexPattern,
          direction: /(cho phan hoi|khach hang duyet|waiting)/.test(nLine) ? 'waiting_for' : 'mine',
        });
      }
    }
  } else if (captureMode === 'quick') {
    const parsedDate = parseVietnameseDeadline(rawText);

    if (hasExtensionIntent && openDeliverables.length > 0) {
      // Find best matching open deliverable by space + title keyword overlap
      const scored = openDeliverables
        .map((del) => {
          let score = del.space_id === spaceId ? 4 : 0;
          const words = normalizeTextForMatch(del.title)
            .split(/\s+/)
            .filter((w) => w.length >= 3);
          for (const w of words) {
            if (normFull.includes(w)) score += 2;
          }
          return { del, score };
        })
        .sort((a, b) => b.score - a.score);

      const best = scored[0]?.del;
      if (best) {
        deadline_updates.push({
          deliverable_id: best.id,
          old_due_at: best.due_at,
          new_due_at: parsedDate.dueAt,
          reason: rawText.trim().slice(0, 180),
        });
      }
    } else if (
      /(nop|han chot|han cuoi|deadline|ban giao|gui|thuyet trinh|bao cao|tieu luan|proposal)/.test(
        normFull
      ) ||
      parsedDate.matched
    ) {
      // Extract clean deliverable title
      const titleMatch = rawText.match(
        /(?:Bài|Đầu việc|Nộp|Bàn giao|Thuyết trình|Báo cáo|Tiểu luận|Proposal|Kế hoạch)\s+[^.!?\n,;]{4,85}/i
      );
      const rawTitle = titleMatch
        ? titleMatch[0]
            .replace(/\s+(?:nộp|hạn cuối|hạn chót|trước|lúc|vào|trên|dạng|tại)\b.*$/i, '')
            .trim()
        : (lines[0] || 'Đầu việc mới').slice(0, 80);

      const naming = detectNamingPattern(rawText);
      new_deliverables.push({
        title: rawTitle || 'Đầu việc nộp bài mới',
        space_id: spaceId,
        due_at: parsedDate.dueAt,
        channel: detectChannel(rawText, workspaceType),
        required_format: detectFileFormat(rawText),
        naming_pattern: naming.regexPattern,
        direction: /(cho phan hoi|cho duyet|ben thu ba|waiting)/.test(normFull)
          ? 'waiting_for'
          : 'mine',
      });
    }
  }

  // Guarantee at least 1 actionable preview item if user pasted freeform text
  if (
    extracted_rules.length === 0 &&
    new_deliverables.length === 0 &&
    deadline_updates.length === 0 &&
    rawText.trim().length > 0
  ) {
    extracted_rules.push({
      content: rawText.trim().slice(0, 260),
      space_id: spaceId,
      stakeholder_id: stakeholderId,
      severity: 'warning',
      check_mode: 'auto',
      activity_type: isWork ? 'Báo cáo công việc' : 'Tiểu luận',
      note_type: 'Bảng kiểm tra',
      scope: 'space',
    });
  }

  return {
    extracted_rules,
    new_deliverables,
    deadline_updates,
    engine: 'local_fallback',
    engine_note:
      options?.reasonNote ||
      'Chưa cấu hình VITE_GEMINI_API_KEY — đang dùng bộ bóc tách nhanh cục bộ.',
    reference_time: vnNow.iso,
  };
}

async function runDirectGeminiCapture(
  apiKey: string,
  params: {
    rawText: string;
    spaces: Space[];
    stakeholders?: Stakeholder[];
    openDeliverables: Deliverable[];
    workspaceType: WorkspaceType;
    captureMode?: CaptureMode;
    preferredSpaceId?: string;
    preferredStakeholderId?: string | null;
  }
): Promise<CaptureResponse> {
  const vnNow = getVietnamNowParts();
  const ai = new GoogleGenAI({ apiKey });
  const spaceListStr = params.spaces
    .map(
      (s) =>
        `- id="${s.id}", code="${s.code}", name="${s.name}", stakeholder_id="${s.stakeholder_id || ''}"`
    )
    .join('\n');
  const stakeholderListStr = (params.stakeholders || [])
    .map((st) => `- id="${st.id}", name="${st.name}", role="${st.role}"`)
    .join('\n');
  const openDelivStr = params.openDeliverables
    .map(
      (d) => `- id="${d.id}", space_id="${d.space_id}", title="${d.title}", due_at="${d.due_at}"`
    )
    .join('\n');

  const prompt = [
    `Mốc thời gian hiện tại (Asia/Ho_Chi_Minh, +07:00): ${vnNow.display} (ISO: ${vnNow.iso}).`,
    `Chế độ không gian: ${params.workspaceType === 'work' ? 'My Work Mode' : 'Study Mode'} | Capture mode: ${params.captureMode || 'quick'}.`,
    `Danh sách Môn học / Dự án:\n${spaceListStr || '(Chưa có)'}`,
    `Danh sách Stakeholders:\n${stakeholderListStr || '(Chưa có)'}`,
    `Danh sách Đầu việc đang mở:\n${openDelivStr || '(Không có)'}`,
    `Trả về JSON đúng cấu trúc { "extracted_rules": [{ "content", "space_id", "stakeholder_id", "severity": "forbidden"|"warning"|"tip", "check_mode": "auto"|"manual", "activity_type", "note_type", "scope": "deliverable"|"space"|"general" }], "new_deliverables": [{ "title", "space_id", "due_at", "channel", "required_format", "naming_pattern", "direction": "mine"|"waiting_for" }], "deadline_updates": [{ "deliverable_id", "old_due_at", "new_due_at", "reason" }] }.`,
    `Nội dung người dùng nạp:\n"""\n${params.rawText.slice(0, 24000)}\n"""`,
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
    },
  });

  const parsed = safeParseJson<{
    extracted_rules?: Array<Partial<Omit<CaptureRuleDraft, 'id' | 'selected'>>>;
    new_deliverables?: Array<Partial<Omit<CaptureDeliverableDraft, 'id' | 'selected'>>>;
    deadline_updates?: Array<Partial<Omit<CaptureDeadlineUpdateDraft, 'id' | 'selected'>>>;
  }>(response.text || '{}', {});

  const validSpaceIds = new Set(params.spaces.map((s) => s.id));
  const fallbackSpaceId = params.preferredSpaceId || params.spaces[0]?.id || '';
  const isWork = params.workspaceType === 'work';

  return {
    extracted_rules: (parsed.extracted_rules || [])
      .filter((r) => Boolean(r.content?.trim()))
      .map((r) => {
        const resolvedSpace =
          r.space_id && validSpaceIds.has(r.space_id) ? r.space_id : fallbackSpaceId;
        const sev = normalizeSeverity(r.severity);
        return {
          content: r.content!.trim(),
          space_id: resolvedSpace,
          stakeholder_id:
            r.stakeholder_id ??
            params.preferredStakeholderId ??
            params.spaces.find((s) => s.id === resolvedSpace)?.stakeholder_id ??
            null,
          severity: sev,
          check_mode: r.check_mode === 'manual' ? 'manual' : 'auto',
          activity_type: r.activity_type || (isWork ? 'Báo cáo công việc' : 'Tiểu luận'),
          note_type:
            r.note_type ||
            (sev === 'forbidden'
              ? 'Lỗi trừ điểm'
              : sev === 'tip'
                ? 'Mẹo thực thi'
                : 'Bảng kiểm tra'),
          scope:
            r.scope === 'deliverable' || r.scope === 'general' ? r.scope : 'space',
        };
      }),
    new_deliverables: (parsed.new_deliverables || [])
      .filter((d) => Boolean(d.title?.trim()))
      .map((d) => ({
        title: d.title!.trim(),
        space_id: d.space_id && validSpaceIds.has(d.space_id) ? d.space_id : fallbackSpaceId,
        due_at: d.due_at || vnNow.iso,
        channel: d.channel || (isWork ? 'Email / Slack' : 'LMS'),
        required_format: d.required_format || '.pdf',
        naming_pattern: d.naming_pattern || '',
        direction: d.direction === 'waiting_for' ? 'waiting_for' : 'mine',
      })),
    deadline_updates: (parsed.deadline_updates || [])
      .filter((u) => Boolean(u.deliverable_id && u.new_due_at))
      .map((u) => ({
        deliverable_id: u.deliverable_id!,
        old_due_at: u.old_due_at || '',
        new_due_at: u.new_due_at!,
        reason: u.reason || 'Cập nhật gia hạn từ Cổng AI Inbox',
      })),
    engine: 'gemini',
    engine_note: `Đã phân tích bằng Gemini (${GEMINI_MODEL}) theo múi giờ Asia/Ho_Chi_Minh.`,
    reference_time: vnNow.iso,
  };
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
  let serverErrorReason = '';

  // 1. Try server-side Express route first (AI Studio Preview / full-stack deployment)
  try {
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

    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as CaptureResponse;
        if (data.engine === 'gemini' || !getGeminiApiKey()) {
          return data;
        }
        // Server had no key or failed, but client VITE_GEMINI_API_KEY is available -> try direct Gemini below
        serverErrorReason = data.engine_note;
      } else {
        serverErrorReason = 'Không có backend /api trên bản tĩnh';
      }
    } else {
      serverErrorReason = `HTTP ${res.status}`;
    }
  } catch (err) {
    console.error('[AI Inbox Error]', err);
    serverErrorReason = formatShortError(err);
  }

  // 2. Direct browser Gemini fallback when VITE_GEMINI_API_KEY / VITE_API_KEY is configured (e.g., Vite/Vercel static)
  const apiKey = getGeminiApiKey();
  if (apiKey) {
    try {
      return await runDirectGeminiCapture(apiKey, params);
    } catch (err) {
      console.error('[AI Inbox Error]', err);
      const errCode = formatShortError(err);
      return fallbackExtractInbox(params.rawText, params.spaces, params.openDeliverables, {
        workspaceType: params.workspaceType,
        captureMode: params.captureMode,
        stakeholders: params.stakeholders,
        preferredSpaceId: params.preferredSpaceId,
        preferredStakeholderId: params.preferredStakeholderId,
        reasonNote: `Không gọi được Gemini (${errCode}) — đang dùng bộ bóc tách nhanh cục bộ.`,
      });
    }
  }

  // 3. Guaranteed local Vietnamese Regex fallback — never crashes Ctrl+K!
  const reasonNote = serverErrorReason
    ? `${serverErrorReason} — đang dùng bộ bóc tách nhanh cục bộ.`
    : 'Chưa cấu hình VITE_GEMINI_API_KEY — đang dùng bộ bóc tách nhanh cục bộ.';
  return fallbackExtractInbox(params.rawText, params.spaces, params.openDeliverables, {
    workspaceType: params.workspaceType,
    captureMode: params.captureMode,
    stakeholders: params.stakeholders,
    preferredSpaceId: params.preferredSpaceId,
    preferredStakeholderId: params.preferredStakeholderId,
    reasonNote,
  });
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

  const explicitPages = text
    .split(/\f|\n(?=(?:Slide|Trang)\s+\d+[:.\s-])/i)
    .filter((p) => p.trim().length > 0);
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

    const paragraphs = trimmed
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    let buffer = '';

    for (const para of paragraphs) {
      if (buffer.length > 0 && buffer.length + para.length + 1 > MAX_LEN) {
        chunks.push({ page_number: runningPage, content_snippet: buffer.trim() });
        runningPage += 1;
        buffer = '';
      }

      if (para.length > MAX_LEN) {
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

function fallbackAuditLocal(params: {
  deliverable: Deliverable;
  rules: AtomicRule[];
  fileName: string;
  fileText: string;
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
  reasonNote: string;
}): AuditApiResponse {
  const manual_rules = params.rules.filter((r) => r.check_mode === 'manual');
  const autoRules = params.rules.filter((r) => r.check_mode === 'auto');
  const items: AuditApiItem[] = [];
  const prevIds = new Set((params.previousIssues || []).map((i) => i.rule_id));

  // Technical checks: format & regex
  if (params.deliverable.required_format && params.fileName) {
    const reqExt = params.deliverable.required_format.toLowerCase().trim();
    const okExt = params.fileName.toLowerCase().endsWith(reqExt);
    items.push({
      rule_id: 'tech-format',
      rule_content: `Định dạng tệp bắt buộc: ${params.deliverable.required_format}`,
      status: okExt ? 'pass' : 'fail',
      location: 'Tên tệp tải lên',
      evidence_quote: params.fileName,
      fix_suggestion: okExt
        ? 'Định dạng tệp đã đúng yêu cầu.'
        : `Chuyển đổi / xuất lại tệp sang định dạng ${params.deliverable.required_format} trước khi nộp.`,
      is_technical: true,
      cluster: 'technical',
      is_resolved: okExt && prevIds.has('tech-format'),
    });
  }

  if (params.deliverable.naming_pattern && params.fileName) {
    let okRegex = true;
    try {
      okRegex = new RegExp(params.deliverable.naming_pattern).test(params.fileName);
    } catch {
      okRegex = true;
    }
    items.push({
      rule_id: 'tech-regex',
      rule_content: `Quy chuẩn đặt tên tệp (Regex): ${params.deliverable.naming_pattern}`,
      status: okRegex ? 'pass' : 'fail',
      location: 'Tên tệp tải lên',
      evidence_quote: params.fileName,
      fix_suggestion: okRegex
        ? 'Tên tệp khớp hoàn toàn quy chuẩn.'
        : `Đổi tên tệp khớp biểu thức ${params.deliverable.naming_pattern}.`,
      is_technical: true,
      cluster: 'technical',
      is_resolved: okRegex && prevIds.has('tech-regex'),
    });
  }

  const normText = normalizeTextForMatch(params.fileText);
  for (const rule of autoRules) {
    const nRule = normalizeTextForMatch(rule.content);
    let status: 'fail' | 'warning' | 'pass' = 'pass';
    let evidence = 'Không phát hiện dấu hiệu vi phạm trong văn bản nháp.';
    let fix = 'Tiêu chuẩn này hiện đã đạt.';

    if (nRule.includes('wikipedia') && normText.includes('wikipedia')) {
      status = 'fail';
      evidence = 'Phát hiện nguồn trích dẫn chứa "Wikipedia" trong bản nháp.';
      fix = 'Thay thế nguồn Wikipedia bằng bài báo khoa học hoặc tài liệu chính thống.';
    } else if (
      /(ngoi thu nhat|nhom em|em xin|toi cho rang)/.test(nRule) &&
      /(nhom em|em xin|toi cho rang)/.test(normText)
    ) {
      status = 'fail';
      evidence = 'Phát hiện cách xưng hô ngôi thứ nhất ("nhóm em", "em xin", "tôi cho rằng").';
      fix = 'Chuyển sang văn phong học thuật khách quan (VD: "Nghiên cứu này phân tích...").';
    } else if (
      /(nguon|bang bieu)/.test(nRule) &&
      normText.includes('bang') &&
      !normText.includes('nguon:')
    ) {
      status = 'warning';
      evidence = 'Có bảng số liệu nhưng chưa tìm thấy dòng "Nguồn:" ngay phía dưới bảng.';
      fix = 'Bổ sung dòng "Nguồn: ..." bên dưới mỗi bảng biểu.';
    } else if (
      /(viet tat|novaretail)/.test(nRule) &&
      /\bnr\b/.test(normText)
    ) {
      status = 'fail';
      evidence = 'Phát hiện từ viết tắt "NR" thay cho tên đầy đủ "NovaRetail".';
      fix = 'Thay thế toàn bộ "NR" bằng "NovaRetail".';
    } else if (/(margin|gia von|noi bo)/.test(nRule) && /(margin|gia von)/.test(normText)) {
      status = 'fail';
      evidence = 'Phát hiện thông tin nhạy cảm nội bộ ("margin" / "giá vốn") trong tài liệu gửi ngoài.';
      fix = 'Xóa bỏ số liệu giá vốn và biên lợi nhuận nội bộ trước khi gửi khách hàng.';
    }

    items.push({
      rule_id: rule.id,
      rule_content: rule.content,
      status,
      location: 'Nội dung bản nháp',
      evidence_quote: evidence,
      fix_suggestion: fix,
      is_technical: false,
      cluster: /(bang|font|apa|dinh dang)/.test(nRule)
        ? 'format'
        : /(nhat quan|ten|so lieu|margin)/.test(nRule)
          ? 'consistency'
          : 'content',
      is_resolved: status === 'pass' && prevIds.has(rule.id),
    });
  }

  const failCount = items.filter((i) => i.status === 'fail').length;
  const warnCount = items.filter((i) => i.status === 'warning').length;
  const readiness_score = Math.max(10, Math.min(100, 100 - failCount * 22 - warnCount * 10));

  return {
    readiness_score,
    items,
    manual_rules,
    summary:
      failCount > 0
        ? `Phát hiện ${failCount} vi phạm nghiêm trọng và ${warnCount} cảnh báo cần xử lý trước khi nộp.`
        : warnCount > 0
          ? `Không có lỗi nghiêm trọng, còn ${warnCount} điểm nên tối ưu.`
          : 'Bản nháp đạt các quy tắc kiểm tra tự động cơ bản.',
    pii_masked_count: 0,
    engine: 'local_fallback',
    engine_note: params.reasonNote,
  };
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
  let reason = '';

  try {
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

    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as AuditApiResponse;
      if (data.engine === 'gemini' || !getGeminiApiKey()) {
        return data;
      }
      reason = data.engine_note;
    } else {
      reason = `HTTP ${res.status}`;
    }
  } catch (err) {
    console.error('[AI Audit Error]', err);
    reason = formatShortError(err);
  }

  const apiKey = getGeminiApiKey();
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const manual_rules = params.rules.filter((r) => r.check_mode === 'manual');
      const autoRules = params.rules.filter((r) => r.check_mode === 'auto');
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (params.fileBase64 && params.fileMimeType) {
        parts.push({ inlineData: { mimeType: params.fileMimeType, data: params.fileBase64 } });
      }
      for (const img of (params.slideImages || []).slice(0, 6)) {
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
      }
      parts.push({
        text: [
          `Kiểm duyệt bài làm "${params.deliverable.title}" (tệp: ${params.fileName || 'dán trực tiếp'}).`,
          `Danh sách quy tắc tự động:\n${autoRules.map((r) => `- [${r.id}] (${r.severity}) ${r.content}`).join('\n')}`,
          params.briefText ? `Brief gốc (${params.briefTitle || 'Brief'}):\n${params.briefText.slice(0, 8000)}` : '',
          params.previousIssues?.length
            ? `Lỗi phiên trước cần xác minh khắc phục:\n${params.previousIssues.map((i) => `- [${i.rule_id}] ${i.rule_content}`).join('\n')}`
            : '',
          `Nội dung bản nháp:\n${params.fileText.slice(0, 20000)}`,
          `Trả về JSON: { "readiness_score": number, "summary": string, "items": [{ "rule_id", "rule_content", "status": "fail"|"warning"|"pass", "location", "evidence_quote", "fix_suggestion", "cluster": "format"|"content"|"consistency", "is_resolved": boolean }] }`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: { parts },
        config: { responseMimeType: 'application/json' },
      });

      const parsed = safeParseJson<{
        readiness_score?: number;
        summary?: string;
        items?: Partial<AuditApiItem>[];
      }>(response.text || '{}', {});

      const items: AuditApiItem[] = (parsed.items || []).map((it) => ({
        rule_id: it.rule_id || 'ai-rule',
        rule_content: it.rule_content || 'Tiêu chuẩn kiểm duyệt',
        status:
          it.status === 'fail' || it.status === 'warning' || it.status === 'pass'
            ? it.status
            : 'warning',
        location: it.location || 'Toàn văn bản',
        evidence_quote: it.evidence_quote || 'Trích dẫn từ bản nháp.',
        fix_suggestion: it.fix_suggestion || 'Rà soát lại mục này trước khi nộp.',
        is_technical: false,
        cluster: it.cluster || 'content',
        is_resolved: Boolean(it.is_resolved),
      }));

      if (items.length > 0) {
        return {
          readiness_score:
            typeof parsed.readiness_score === 'number'
              ? Math.max(0, Math.min(100, Math.round(parsed.readiness_score)))
              : 80,
          items,
          manual_rules,
          summary: parsed.summary || 'Đã hoàn tất kiểm duyệt bằng Gemini.',
          pii_masked_count: 0,
          engine: 'gemini',
          engine_note: `Đã kiểm duyệt bằng Gemini (${GEMINI_MODEL}) — bản nháp không lưu trữ (Zero Retention).`,
        };
      }
    } catch (err) {
      console.error('[AI Audit Error]', err);
      reason = formatShortError(err);
    }
  }

  return fallbackAuditLocal({
    ...params,
    reasonNote: reason
      ? `Gemini tạm lỗi (${reason}) — đang dùng bộ kiểm duyệt cục bộ (Zero Retention).`
      : 'Chưa cấu hình VITE_GEMINI_API_KEY — đang dùng bộ kiểm duyệt cục bộ (Zero Retention).',
  });
}

export async function runSessionSummary(params: {
  noteTitle: string;
  noteBody: string;
  spaceName: string;
  spaceCode: string;
  workspaceType: WorkspaceType;
  audioBookmarks?: AudioBookmark[];
}): Promise<SessionSummaryResponse> {
  try {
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
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      return res.json();
    }
  } catch (err) {
    console.error('[AI Summary Error]', err);
  }

  const lines = params.noteBody
    .split(/\n+/)
    .map((l) => l.replace(/^[-•*#>\s]+/, '').trim())
    .filter((l) => l.length > 5)
    .slice(0, 6);
  const bullets = lines.length > 0 ? lines.map((l) => `- ${l}`).join('\n') : `- ${params.noteTitle}`;
  return {
    zalo_slack_message: `[${params.spaceCode}] Tóm tắt: ${params.noteTitle}\n${bullets}`,
    formal_email_subject: `[${params.spaceCode}] Tóm tắt nội dung ${params.noteTitle}`,
    formal_email_body: `Kính gửi Anh/Chị,\n\nEm xin gửi bản tóm tắt nội dung buổi "${params.noteTitle}" thuộc ${params.spaceCode} — ${params.spaceName}:\n\n${bullets}\n\nTrân trọng.`,
    audio_highlights: (params.audioBookmarks || []).map((b) => b.label),
    engine: 'local_fallback',
    engine_note: 'Đang dùng bộ tóm tắt nhanh cục bộ.',
  };
}

export async function runStudyPackGeneration(params: {
  title: string;
  spaceName: string;
  spaceCode: string;
  sourceDocuments: Array<{ title: string; content: string }>;
  sourceNotes: Array<{ title: string; content: string }>;
  spaceRules: Array<{ content: string; severity: string }>;
}): Promise<StudyPackGenerationResponse> {
  let reason = '';
  try {
    const res = await fetch('/api/ai/study-pack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as StudyPackGenerationResponse;
      if (data.engine === 'gemini' || !getGeminiApiKey()) {
        return data;
      }
      reason = data.engine_note;
    } else {
      reason = `HTTP ${res.status}`;
    }
  } catch (err) {
    console.error('[AI StudyPack Error]', err);
    reason = formatShortError(err);
  }

  const apiKey = getGeminiApiKey();
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = [
        `Tạo Bộ ôn tập "${params.title}" cho môn ${params.spaceCode} — ${params.spaceName}.`,
        params.sourceDocuments.map((d) => `Tài liệu (${d.title}):\n${d.content.slice(0, 3500)}`).join('\n\n'),
        params.sourceNotes.map((n) => `Ghi chú (${n.title}):\n${n.content.slice(0, 2500)}`).join('\n\n'),
        `Trả về JSON tiếng Việt: { "cheat_sheet": [{ "topic", "formula_or_definition", "core_points": string[], "common_mistake" }], "flashcards": [{ "id", "front", "back" }], "practice_questions": [{ "id", "kind": "open"|"mcq", "question", "options"?: string[], "suggested_answer", "counter_argument" }] }`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: prompt,
        config: { responseMimeType: 'application/json' },
      });
      const parsed = safeParseJson<{
        cheat_sheet?: CheatSheetItem[];
        flashcards?: Array<{ id?: string; front: string; back: string }>;
        practice_questions?: PracticeQuestionItem[];
      }>(response.text || '{}', {});

      if (parsed.cheat_sheet?.length || parsed.flashcards?.length) {
        return {
          cheat_sheet: parsed.cheat_sheet || [],
          flashcards: (parsed.flashcards || []).map((f, idx) => ({
            id: f.id || `fc-${idx + 1}`,
            front: f.front,
            back: f.back,
            mastery: 'new',
          })),
          practice_questions: parsed.practice_questions || [],
          engine: 'gemini',
          engine_note: `Đã tổng hợp Bộ ôn tập bằng Gemini (${GEMINI_MODEL}).`,
        };
      }
    } catch (err) {
      console.error('[AI StudyPack Error]', err);
      reason = formatShortError(err);
    }
  }

  const firstSource =
    params.sourceDocuments[0]?.title || params.sourceNotes[0]?.title || params.spaceName;
  return {
    cheat_sheet: [
      {
        topic: `Trọng tâm ${params.spaceCode}: ${firstSource}`,
        formula_or_definition: 'Hệ thống hóa khái niệm cốt lõi, tiêu chí đánh giá và minh chứng thực nghiệm từ tài liệu nguồn.',
        core_points: [
          ...params.sourceDocuments.slice(0, 2).map((d) => `Tài liệu: ${d.title}`),
          ...params.sourceNotes.slice(0, 2).map((n) => `Ghi chép: ${n.title}`),
        ],
        common_mistake:
          params.spaceRules[0]?.content || 'Bỏ sót nguồn trích dẫn hoặc trình bày thiếu lập luận chứng minh.',
      },
    ],
    flashcards: [
      {
        id: 'fc-local-1',
        front: `Mục tiêu cốt lõi của ${firstSource} là gì?`,
        back:
          params.sourceDocuments[0]?.content.slice(0, 240) ||
          params.sourceNotes[0]?.content.slice(0, 240) ||
          'Nắm vững khung lý thuyết và áp dụng đúng chuẩn trình bày của học phần.',
        mastery: 'new',
      },
    ],
    practice_questions: [
      {
        id: 'pq-local-1',
        kind: 'open',
        question: `Trình bày và bảo vệ luận điểm trọng tâm từ "${firstSource}" gắn với tiêu chuẩn chấm điểm của môn ${params.spaceCode}.`,
        suggested_answer:
          'Nêu rõ vấn đề nghiên cứu, dẫn chứng từ nguồn học thuật chuẩn và chốt hàm ý thực tiễn.',
        counter_argument:
          'Giảng viên có thể chất vấn về tính đại diện của dữ liệu hoặc giới hạn phương pháp; cần chuẩn bị minh chứng thay thế.',
      },
    ],
    engine: 'local_fallback',
    engine_note: reason
      ? `Gemini tạm lỗi (${reason}) — đã tạo Bộ ôn tập nhanh bằng bộ xử lý cục bộ.`
      : 'Chưa cấu hình VITE_GEMINI_API_KEY — đã tạo Bộ ôn tập nhanh bằng bộ xử lý cục bộ.',
  };
}

/**
 * Browser-only image encoder for multimodal slide audit (Zero Retention: never uploaded to Storage).
 */
export async function extractImageBase64(file: File): Promise<SlideImagePayload> {
  const buffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  const mimeType =
    file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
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

  if (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.json')
  ) {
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

export async function runWeeklyReview(params: {
  workspaceName: string;
  workspaceType: WorkspaceType;
  spaces: Space[];
  deliverables: Deliverable[];
  auditItems: AuditItem[];
  auditSessionSpaceMap: Map<string, string>;
  resolveQuadrant: (d: Deliverable) => 'urgent_important' | 'important' | 'urgent' | 'later';
}): Promise<WeeklyReviewReport> {
  const {
    workspaceName,
    workspaceType,
    spaces,
    deliverables,
    auditItems,
    auditSessionSpaceMap,
    resolveQuadrant,
  } = params;

  const isWork = workspaceType === 'work';
  const spaceMap = new Map(spaces.map((s) => [s.id, s]));
  const spaceIds = new Set(spaces.map((s) => s.id));
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400_000;

  const isDone = (stage: string) =>
    stage === 'Đã hoàn thành nộp bài' || stage === 'Đã nghiệm thu (Approved)';

  const completedLast7 = deliverables.filter((d) => {
    if (!isDone(d.pipeline_stage)) return false;
    const refTs = new Date(d.due_at || d.created_at).getTime();
    return Number.isNaN(refTs) || refTs >= sevenDaysAgo - 3 * 86400_000;
  });

  const openDeliverables = deliverables.filter((d) => !isDone(d.pipeline_stage));
  const urgentImportant = openDeliverables
    .filter((d) => resolveQuadrant(d) === 'urgent_important')
    .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
  const waitingFor = openDeliverables
    .filter((d) => d.direction === 'waiting_for')
    .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());

  // Aggregate recurring fail/warning items across workspace audit sessions
  const issueCountMap = new Map<string, number>();
  for (const item of auditItems) {
    if (item.status === 'pass') continue;
    const spId = auditSessionSpaceMap.get(item.session_id);
    if (spId && !spaceIds.has(spId)) continue;
    const key = (item.rule_content || item.location || 'Lỗi hình thức').trim().slice(0, 110);
    issueCountMap.set(key, (issueCountMap.get(key) || 0) + 1);
  }

  const recurringAuditIssues = Array.from(issueCountMap.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const stats: WeeklyReviewStats = {
    completedLast7Days: completedLast7.length,
    openUrgentImportant: urgentImportant.length,
    openWaitingFor: waitingFor.length,
    totalOpenDeliverables: openDeliverables.length,
    recurringAuditIssues,
  };

  const fmtShort = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
  });
  const periodLabel = `${fmtShort.format(new Date(sevenDaysAgo))} – ${fmtShort.format(new Date(now))}`;

  const maskText = (t: string) => (isWork ? maskSensitiveData(t) : { maskedText: t, maskedCount: 0 });

  let localMaskedCount = 0;
  const safeCompletedTitles = completedLast7.map((d) => {
    const r = maskText(d.title);
    localMaskedCount += r.maskedCount;
    return r.maskedText;
  });
  const safeUrgentItems = urgentImportant.slice(0, 8).map((d) => {
    const r = maskText(d.title);
    localMaskedCount += r.maskedCount;
    return {
      title: r.maskedText,
      due_at: d.due_at,
      spaceCode: spaceMap.get(d.space_id)?.code || 'CHUNG',
    };
  });
  const safeWaitingItems = waitingFor.slice(0, 6).map((d) => {
    const r = maskText(d.title);
    localMaskedCount += r.maskedCount;
    return {
      title: r.maskedText,
      due_at: d.due_at,
      spaceCode: spaceMap.get(d.space_id)?.code || 'CHUNG',
    };
  });
  const safeIssues = recurringAuditIssues.map((it) => {
    const r = maskText(it.label);
    localMaskedCount += r.maskedCount;
    return { label: r.maskedText, count: it.count };
  });

  const buildLocalFallback = (note: string): WeeklyReviewReport => {
    const pace =
      completedLast7.length >= 3
        ? `Nhịp độ tuần ${periodLabel} ổn định với ${completedLast7.length} đầu việc đã chốt hoàn tất, còn ${openDeliverables.length} đầu việc đang mở.`
        : completedLast7.length > 0
          ? `Tuần ${periodLabel} hoàn tất ${completedLast7.length} đầu việc; vẫn còn ${urgentImportant.length} việc ở ô Quan trọng & Gấp cần xử lý dứt điểm.`
          : `Trong 7 ngày qua (${periodLabel}) chưa ghi nhận đầu việc nào hoàn tất; hiện có ${openDeliverables.length} đầu việc đang mở (${urgentImportant.length} việc Quan trọng & Gấp).`;

    const bottlenecks: string[] = [];
    if (safeUrgentItems.length > 0) {
      bottlenecks.push(
        `Tồn ${safeUrgentItems.length} đầu việc Quan trọng & Gấp, sát hạn nhất là [${safeUrgentItems[0].spaceCode}] "${safeUrgentItems[0].title}".`
      );
    }
    if (safeWaitingItems.length > 0) {
      bottlenecks.push(
        `${safeWaitingItems.length} hạng mục đang chờ phản hồi bên thứ ba (Waiting-For), cần nhắc lịch sự "${safeWaitingItems[0].title}".`
      );
    }
    if (safeIssues.length > 0) {
      bottlenecks.push(
        `Lỗi AI Kiểm duyệt lặp lại nhiều nhất (${safeIssues[0].count} lần): ${safeIssues[0].label}.`
      );
    }
    if (bottlenecks.length === 0) {
      bottlenecks.push(
        'Chưa phát hiện điểm nghẽn lớn; tiếp tục duy trì lịch chạy AI Audit trước hạn nộp 24 giờ.'
      );
    }

    const monday: string[] = [];
    safeUrgentItems.slice(0, 2).forEach((item) => {
      monday.push(
        `Ưu tiên hoàn tất [${item.spaceCode}] ${item.title} và chạy AI Kiểm duyệt trước giờ chốt.`
      );
    });
    if (safeWaitingItems.length > 0 && monday.length < 3) {
      monday.push(
        `Gửi nhắc tiến độ lịch sự cho [${safeWaitingItems[0].spaceCode}] ${safeWaitingItems[0].title}.`
      );
    }
    if (safeIssues.length > 0 && monday.length < 3) {
      monday.push(
        `Khắc phục triệt để lỗi hay lặp "${safeIssues[0].label}" trong bản nháp kế tiếp.`
      );
    }
    while (monday.length < 3) {
      monday.push(
        monday.length === 0
          ? 'Rà soát Lịch 2 tuần tới và sắp xếp lại thứ tự ưu tiên trên Ma trận Eisenhower.'
          : monday.length === 1
            ? 'Áp dụng Mẫu quy trình (SOP) cho bài tập/dự án mới để chia mốc lùi T-N sớm.'
            : 'Cập nhật ghi chú phiên gần nhất và đồng bộ tệp tài liệu mới vào Kho tài liệu.'
      );
    }

    return {
      generated_at: new Date().toISOString(),
      period_label: periodLabel,
      pace_summary: pace,
      bottlenecks: bottlenecks.slice(0, 3),
      monday_priorities: monday.slice(0, 3),
      stats,
      engine: 'local_fallback',
      engine_note: note,
      pii_masked_count: localMaskedCount,
    };
  };

  // Offline short-circuit
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return buildLocalFallback(
      'Đang ngoại tuyến — đã tổng kết nhanh từ bộ phân tích cục bộ.'
    );
  }

  // 1. Call server-side /api/ai/weekly-review route
  try {
    const res = await fetch('/api/ai/weekly-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceName,
        workspaceType,
        periodLabel,
        completedTitles: safeCompletedTitles,
        urgentImportantItems: safeUrgentItems,
        waitingForItems: safeWaitingItems,
        recurringAuditIssues: safeIssues,
        totalOpenDeliverables: openDeliverables.length,
      }),
    });

    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = (await res.json()) as {
          pace_summary: string;
          bottlenecks: string[];
          monday_priorities: string[];
          engine: 'gemini' | 'local_fallback';
          engine_note: string;
          pii_masked_count?: number;
        };
        return {
          generated_at: new Date().toISOString(),
          period_label: periodLabel,
          pace_summary: data.pace_summary,
          bottlenecks: Array.isArray(data.bottlenecks) ? data.bottlenecks : [],
          monday_priorities: Array.isArray(data.monday_priorities)
            ? data.monday_priorities
            : [],
          stats,
          engine: data.engine || 'gemini',
          engine_note: data.engine_note || 'Đã phân tích tổng kết tuần.',
          pii_masked_count: Math.max(localMaskedCount, data.pii_masked_count || 0),
        };
      }
    }
  } catch (err) {
    console.warn('[Weekly Review] Falling back to local analysis:', err);
  }

  return buildLocalFallback(
    isWork
      ? 'Đã tổng kết bằng bộ phân tích cục bộ (đã bật PII Masking).'
      : 'Đã tổng kết bằng bộ phân tích cục bộ.'
  );
}
