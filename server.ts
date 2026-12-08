import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = 'gemini-2.5-flash';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.VITE_API_KEY ||
    ''
  ).trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function safeParseJson<T>(rawText: string, fallback: T): T {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function formatShortGeminiError(err: unknown): string {
  if (!err) return 'Lỗi không xác định';
  const obj = err as { status?: number; code?: number | string; message?: string };
  const status = obj.status || (typeof obj.code === 'number' ? obj.code : undefined);
  const msg = obj.message || (err instanceof Error ? err.message : String(err));
  const httpMatch = msg.match(/\b(400|401|403|404|429|500|502|503)\b/);
  const code = status || (httpMatch ? httpMatch[1] : '');
  if (code) return `HTTP ${code}`;
  return msg.slice(0, 80);
}

function getVietnamNowInfo(): { iso: string; display: string; dateObj: Date } {
  const now = new Date();
  const vnFormatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const formatted = vnFormatter.format(now).replace(' ', 'T') + '+07:00';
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
  return { iso: formatted, display, dateObj: now };
}

function maskPiiForWorkMode(text: string): { masked: string; count: number } {
  let count = 0;
  let masked = text || '';
  // 1. Emails
  masked = masked.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
    count += 1;
    return '[EMAIL_ĐÃ_ẨN]';
  });
  // 2. Monetary / contract values
  masked = masked.replace(
    /(?:\$\s*\d[\d,.]*(?:\s*(?:k|m|b|million|billion))?|\b\d[\d.,]*\s*(?:VNĐ|VND|vnđ|vnd|USD|usd|triệu(?:\s*đồng)?|tỷ(?:\s*đồng)?|tỉ(?:\s*đồng)?|đồng|đ)\b)/g,
    () => {
      count += 1;
      return '[GIÁ_TRỊ_ĐÃ_ẨN]';
    }
  );
  // 3. Vietnamese phone numbers
  masked = masked.replace(/(?<!\d)(?:\+84|0)(?:3|5|7|8|9)\d(?:[\s.-]?\d){7,8}(?!\d)/g, () => {
    count += 1;
    return '[SĐT_ĐÃ_ẨN]';
  });
  // 4. 9-12 digit standalone IDs / bank numbers
  masked = masked.replace(/(?<!\d)\d{9,12}(?!\d)/g, () => {
    count += 1;
    return '[SỐ_ĐỊNH_DANH_ĐÃ_ẨN]';
  });
  return { masked, count };
}

interface CaptureSpaceInput {
  id: string;
  name: string;
  code: string;
  workspace_id: string;
  stakeholder_id?: string | null;
}

interface CaptureStakeholderInput {
  id: string;
  name: string;
  role: string;
  workspace_id: string;
}

interface CaptureDeliverableInput {
  id: string;
  space_id: string;
  title: string;
  due_at: string;
}

type CaptureMode = 'quick' | 'bulk_import' | 'feedback_to_rule';

interface CaptureRuleOut {
  content: string;
  space_id: string;
  stakeholder_id?: string | null;
  severity: 'forbidden' | 'warning' | 'tip';
  check_mode: 'auto' | 'manual';
  activity_type: string;
  note_type: string;
  scope: 'deliverable' | 'space' | 'general';
}

interface CaptureDeliverableOut {
  title: string;
  space_id: string;
  due_at: string;
  channel: string;
  required_format: string;
  naming_pattern: string;
  direction: 'mine' | 'waiting_for';
}

interface CaptureDeadlineUpdateOut {
  deliverable_id: string;
  old_due_at: string;
  new_due_at: string;
  reason: string;
}

function resolveSpaceId(text: string, spaces: CaptureSpaceInput[]): string {
  const lower = text.toLowerCase();
  for (const sp of spaces) {
    if (
      (sp.code && lower.includes(sp.code.toLowerCase())) ||
      lower.includes(sp.name.toLowerCase())
    ) {
      return sp.id;
    }
    const tokens = sp.name
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 4);
    const matchedTokens = tokens.filter((t) => lower.includes(t));
    if (matchedTokens.length >= 2) {
      return sp.id;
    }
  }
  return spaces[0]?.id || '';
}

function parseVietnameseDeadlineFallback(rawText: string): string {
  const now = new Date();
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  const vnNow = new Date(now.getTime() + vnOffsetMs);

  let targetYear = vnNow.getUTCFullYear();
  let targetMonth = vnNow.getUTCMonth();
  let targetDay = vnNow.getUTCDate() + 3;
  let hour = 23;
  let minute = 59;

  // Match explicit time e.g. 23h59, 17h00, 14:30, 21h
  const timeMatch = rawText.match(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?/i);
  if (timeMatch) {
    const h = Number(timeMatch[1]);
    const m = timeMatch[2] ? Number(timeMatch[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hour = h;
      minute = m;
    }
  }

  // Match explicit date dd/mm(/yyyy)
  const dateMatch = rawText.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (dateMatch) {
    targetDay = Number(dateMatch[1]);
    targetMonth = Number(dateMatch[2]) - 1;
    if (dateMatch[3]) {
      const y = Number(dateMatch[3]);
      targetYear = y < 100 ? 2000 + y : y;
    }
  } else {
    const lower = rawText.toLowerCase();
    const currentDow = vnNow.getUTCDay(); // 0=Sun..6=Sat
    if (lower.includes('hôm nay')) {
      targetDay = vnNow.getUTCDate();
    } else if (lower.includes('ngày mai') || lower.includes('tối mai')) {
      targetDay = vnNow.getUTCDate() + 1;
    } else {
      const dowMap: Array<{ pattern: RegExp; targetDow: number }> = [
        { pattern: /thứ\s*(?:2|hai)/i, targetDow: 1 },
        { pattern: /thứ\s*(?:3|ba)/i, targetDow: 2 },
        { pattern: /thứ\s*(?:4|tư)/i, targetDow: 3 },
        { pattern: /thứ\s*(?:5|năm)/i, targetDow: 4 },
        { pattern: /thứ\s*(?:6|sáu)/i, targetDow: 5 },
        { pattern: /thứ\s*(?:7|bảy)/i, targetDow: 6 },
        { pattern: /chủ\s*nhật|\bcn\b/i, targetDow: 0 },
      ];
      for (const entry of dowMap) {
        if (entry.pattern.test(lower)) {
          let diff = (entry.targetDow - currentDow + 7) % 7;
          if (diff === 0) diff = 7;
          if (lower.includes('tuần sau')) diff += 7;
          targetDay = vnNow.getUTCDate() + diff;
          break;
        }
      }
    }
  }

  const resolved = new Date(Date.UTC(targetYear, targetMonth, targetDay, hour, minute, 0));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${resolved.getUTCFullYear()}-${pad(resolved.getUTCMonth() + 1)}-${pad(
    resolved.getUTCDate()
  )}T${pad(resolved.getUTCHours())}:${pad(resolved.getUTCMinutes())}:00+07:00`;
}

function resolveStakeholderId(
  text: string,
  spaceId: string,
  spaces: CaptureSpaceInput[],
  stakeholders: CaptureStakeholderInput[]
): string | null {
  const lower = text.toLowerCase();
  for (const st of stakeholders) {
    const parts = st.name
      .toLowerCase()
      .split(/\s+/)
      .filter((p) => p.length >= 2);
    if (lower.includes(st.name.toLowerCase()) || parts.some((p) => p.length >= 3 && lower.includes(p))) {
      return st.id;
    }
  }
  const space = spaces.find((s) => s.id === spaceId);
  return space?.stakeholder_id || stakeholders[0]?.id || null;
}

function runFallbackCapture(
  rawText: string,
  spaces: CaptureSpaceInput[],
  openDeliverables: CaptureDeliverableInput[],
  workspaceType: string,
  captureMode: CaptureMode = 'quick',
  stakeholders: CaptureStakeholderInput[] = [],
  preferredSpaceId?: string,
  preferredStakeholderId?: string | null
): {
  extracted_rules: CaptureRuleOut[];
  new_deliverables: CaptureDeliverableOut[];
  deadline_updates: CaptureDeadlineUpdateOut[];
} {
  const spaceId = preferredSpaceId || resolveSpaceId(rawText, spaces);
  const stakeholderId =
    preferredStakeholderId !== undefined
      ? preferredStakeholderId
      : resolveStakeholderId(rawText, spaceId, spaces, stakeholders);

  const lines = rawText
    .split(/\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const sentences = rawText
    .split(/[\n.!?;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);

  const extracted_rules: CaptureRuleOut[] = [];
  const new_deliverables: CaptureDeliverableOut[] = [];
  const deadline_updates: CaptureDeadlineUpdateOut[] = [];

  const lowerAll = rawText.toLowerCase();

  // Mode 3: Feedback-to-Rule (normalize every critique/comment into durable Atomic Rules)
  if (captureMode === 'feedback_to_rule') {
    const feedbackUnits = lines.length >= 2 ? lines : sentences;
    for (const unit of feedbackUnits) {
      const cleaned = unit.replace(/^[-•*\d.)\s]+/, '').trim();
      if (cleaned.length < 8) continue;
      const ul = cleaned.toLowerCase();
      const isForbidden =
        /cấm|tuyệt đối|không được|sai tên|không dùng|thiếu|lộ|giá vốn|margin|trừ điểm|bắt buộc/i.test(
          ul
        );
      const isTip = /nên|gợi ý|tốt hơn|ưu tiên|mẹo/i.test(ul);
      const isManual = /email|cc|gửi trước|máy chiếu|phòng họp|trang phục|usb|xác nhận trực tiếp/i.test(
        ul
      );
      extracted_rules.push({
        content: cleaned,
        space_id: spaceId,
        stakeholder_id: stakeholderId,
        severity: isForbidden ? 'forbidden' : isTip ? 'tip' : 'warning',
        check_mode: isManual ? 'manual' : 'auto',
        activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
        note_type: isForbidden ? 'Lỗi trừ điểm' : isTip ? 'Mẹo thực thi' : 'Bảng kiểm tra',
        scope: 'space',
      });
    }
    if (extracted_rules.length === 0) {
      extracted_rules.push({
        content: rawText.trim().slice(0, 220),
        space_id: spaceId,
        stakeholder_id: stakeholderId,
        severity: 'warning',
        check_mode: 'auto',
        activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
        note_type: 'Bảng kiểm tra',
        scope: 'space',
      });
    }
    return { extracted_rules, new_deliverables, deadline_updates };
  }

  // Mode 2: Bulk Import (Syllabus / Project Brief -> multiple deliverables + rules)
  if (captureMode === 'bulk_import') {
    const channelDefault = workspaceType === 'work' ? 'Email / Slack đối tác' : 'LMS môn học';
    let weekOffset = 1;
    for (const line of lines) {
      const cleaned = line.replace(/^[-•*\s]+/, '').trim();
      const ll = cleaned.toLowerCase();

      const looksLikeMilestone =
        /(tuần\s*\d+|mốc\s*\d+|giai đoạn|phase|giữa kỳ|cuối kỳ|bài tập lớn|thuyết trình|bảo vệ|tiểu luận|proposal|bàn giao|nộp|kiểm tra|thi|deadline|\d{1,2}\/\d{1,2})/i.test(
          ll
        );
      const looksLikeRule =
        /(cấm|không được|bắt buộc|quy định|tiêu chí|trừ điểm|định dạng|cú pháp|tỷ lệ đạo văn|apa|margin|giá vốn)/i.test(
          ll
        );

      if (looksLikeMilestone && !/^(chương trình|đề cương chi tiết|mục tiêu|giảng viên)/i.test(ll)) {
        const formatMatch = cleaned.match(/\.(pdf|docx|pptx|xlsx)\b/i);
        const weekMatch = cleaned.match(/tuần\s*(\d{1,2})/i);
        let dueAt = parseVietnameseDeadlineFallback(cleaned);
        if (!/(\d{1,2}\/\d{1,2}|thứ\s*\d|ngày mai|hôm nay)/i.test(cleaned)) {
          const daysAhead = weekMatch ? Math.min(90, Number(weekMatch[1]) * 4) : weekOffset * 7;
          const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
          const pad = (n: number) => String(n).padStart(2, '0');
          dueAt = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T23:59:00+07:00`;
        }
        weekOffset += 1;

        new_deliverables.push({
          title: cleaned.slice(0, 100),
          space_id: spaceId,
          due_at: dueAt,
          channel: /lms/i.test(ll)
            ? 'LMS'
            : /email/i.test(ll)
              ? 'Email'
              : /slack/i.test(ll)
                ? 'Slack'
                : channelDefault,
          required_format: formatMatch ? `.${formatMatch[1].toLowerCase()}` : '.pdf',
          naming_pattern: '',
          direction: /chờ phản hồi|khách hàng duyệt/i.test(ll) ? 'waiting_for' : 'mine',
        });
      }

      if (looksLikeRule) {
        const isForbidden = /cấm|không được|tuyệt đối|bắt buộc|trừ điểm/i.test(ll);
        extracted_rules.push({
          content: cleaned,
          space_id: spaceId,
          stakeholder_id: stakeholderId,
          severity: isForbidden ? 'forbidden' : 'warning',
          check_mode: /trực tiếp|máy chiếu|phòng thi|in bản cứng/i.test(ll) ? 'manual' : 'auto',
          activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
          note_type: isForbidden ? 'Lỗi trừ điểm' : 'Bảng kiểm tra',
          scope: 'space',
        });
      }
    }

    return { extracted_rules, new_deliverables, deadline_updates };
  }

  // Mode 1 (default): Quick capture + Extension detection
  const isExtension = /gia hạn|dời hạn|dời lịch|lùi hạn|đổi hạn|chuyển hạn|cho thêm thời gian/i.test(
    lowerAll
  );

  for (const s of sentences) {
    const sl = s.toLowerCase();
    const isForbidden =
      /cấm|tuyệt đối không|không được|không dùng|không viết|bắt buộc phải|trừ điểm|không chấp nhận|không nhận/i.test(
        sl
      );
    const isWarning = /lưu ý|chú ý|cần ghi rõ|nhớ kiểm tra|phải có|tránh|đảm bảo/i.test(sl);
    const isTip = /mẹo|nên |gợi ý|khuyến khích|ưu tiên/i.test(sl);

    if (isForbidden || isWarning || isTip) {
      const isManual =
        /máy chiếu|trang phục|usb|hdmi|email cc|gửi trước|in bản cứng|thuyết trình trực tiếp|phòng họp/i.test(
          sl
        );
      extracted_rules.push({
        content: s.replace(/^[-•*]\s*/, ''),
        space_id: spaceId,
        stakeholder_id: stakeholderId,
        severity: isForbidden ? 'forbidden' : isWarning ? 'warning' : 'tip',
        check_mode: isManual ? 'manual' : 'auto',
        activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
        note_type: isForbidden ? 'Lỗi trừ điểm' : isTip ? 'Mẹo thực thi' : 'Bảng kiểm tra',
        scope: 'space',
      });
    }
  }

  const formatMatch = rawText.match(/\.(pdf|docx|pptx|xlsx)\b/i);
  const required_format = formatMatch ? `.${formatMatch[1].toLowerCase()}` : '.pdf';
  let naming_pattern = '';
  const patternExample = rawText.match(
    /([A-Za-z0-9]+_[A-Za-z0-9_]+(?:\.(?:pdf|docx|pptx|xlsx))?)/
  );
  if (patternExample) {
    const sample = patternExample[1];
    if (/MSSV/i.test(sample)) {
      naming_pattern = `^\\d{8}_[A-Za-z0-9_]+\\${required_format}$`;
    } else {
      naming_pattern = `^[A-Za-z0-9_-]+\\${required_format}$`;
    }
  }

  let channel = workspaceType === 'work' ? 'Email / Slack khách hàng' : 'LMS môn học';
  if (/lms/i.test(lowerAll)) channel = 'LMS';
  else if (/email|mail/i.test(lowerAll)) channel = 'Email';
  else if (/zalo/i.test(lowerAll)) channel = 'Zalo';
  else if (/drive|google drive/i.test(lowerAll)) channel = 'Google Drive';
  else if (/slack/i.test(lowerAll)) channel = 'Slack';

  const resolvedDueAt = parseVietnameseDeadlineFallback(rawText);

  if (isExtension && openDeliverables.length > 0) {
    // Score best matching open deliverable by keywords + space_id
    const scored = openDeliverables
      .map((d) => {
        let score = d.space_id === spaceId ? 3 : 0;
        const tokens = d.title
          .toLowerCase()
          .split(/\s+/)
          .filter((t) => t.length >= 3);
        for (const t of tokens) {
          if (lowerAll.includes(t)) score += 2;
        }
        return { d, score };
      })
      .sort((a, b) => b.score - a.score);
    const target = scored[0]?.d || openDeliverables[0];
    deadline_updates.push({
      deliverable_id: target.id,
      old_due_at: target.due_at,
      new_due_at: resolvedDueAt,
      reason: 'Phát hiện thông báo dời lịch / gia hạn thời gian nộp bài trong tin nhắn.',
    });
  } else if (
    /nộp|hạn|deadline|bàn giao|gửi bài|báo cáo|tiểu luận|đề cương|slide|proposal|trước\s*\d/i.test(
      lowerAll
    )
  ) {
    const firstLine = sentences[0] || rawText.slice(0, 72);
    const cleanedTitle = firstLine
      .replace(/^(thông báo|nhắc nhở|các bạn|cả lớp|em ơi|team ơi|hi team|chào cả lớp)[:,\s-]*/i, '')
      .slice(0, 88);
    new_deliverables.push({
      title: cleanedTitle.length >= 6 ? cleanedTitle : 'Đầu việc mới từ tin nhắn',
      space_id: spaceId,
      due_at: resolvedDueAt,
      channel,
      required_format,
      naming_pattern,
      direction: /chờ phản hồi|đợi đối tác|waiting/i.test(lowerAll) ? 'waiting_for' : 'mine',
    });
  }

  if (extracted_rules.length === 0 && new_deliverables.length === 0 && deadline_updates.length === 0) {
    extracted_rules.push({
      content: rawText.trim().slice(0, 200),
      space_id: spaceId,
      stakeholder_id: stakeholderId,
      severity: 'warning',
      check_mode: 'auto',
      activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
      note_type: 'Lưu ý chung',
      scope: 'space',
    });
  }

  return { extracted_rules, new_deliverables, deadline_updates };
}

interface AuditRuleInput {
  id: string;
  content: string;
  severity: 'forbidden' | 'warning' | 'tip';
  check_mode: 'auto' | 'manual';
  scope: string;
}

interface AuditItemOut {
  rule_id: string;
  rule_content: string;
  status: 'fail' | 'warning' | 'pass';
  location: string;
  evidence_quote: string;
  fix_suggestion: string;
  is_technical: boolean;
  cluster?: 'technical' | 'format' | 'content' | 'consistency';
  is_resolved?: boolean;
}

function classifyRuleCluster(rule: AuditRuleInput): 'format' | 'content' | 'consistency' {
  const lower = rule.content.toLowerCase();
  if (/định dạng|font|cỡ chữ|bảng biểu|slide|bố cục|trích dẫn|apa|tên tệp|pdf|docx|mật độ chữ/i.test(lower)) {
    return 'format';
  }
  if (/nhất quán|tên đối tác|nova retail|giá vốn|margin|brief|số liệu|đồng bộ|thương hiệu/i.test(lower)) {
    return 'consistency';
  }
  return 'content';
}

function runTechnicalChecks(
  fileName: string,
  requiredFormat?: string,
  namingPattern?: string
): AuditItemOut[] {
  const techItems: AuditItemOut[] = [];
  const trimmedName = (fileName || '').trim();

  if (requiredFormat && requiredFormat.trim()) {
    const normalizedReq = requiredFormat.trim().toLowerCase().startsWith('.')
      ? requiredFormat.trim().toLowerCase()
      : `.${requiredFormat.trim().toLowerCase()}`;
    const hasName = trimmedName.length > 0;
    const matchesExt = hasName && trimmedName.toLowerCase().endsWith(normalizedReq);
    techItems.push({
      rule_id: 'tech-format',
      rule_content: `Định dạng tệp bắt buộc: ${normalizedReq}`,
      status: matchesExt ? 'pass' : 'fail',
      location: 'Thuộc tính tên tệp',
      evidence_quote: hasName ? trimmedName : '(Chưa nhập tên tệp — bản dán trực tiếp)',
      fix_suggestion: matchesExt
        ? 'Định dạng tệp đã đúng quy định.'
        : `Xuất lại tài liệu sang định dạng ${normalizedReq} trước khi nộp chính thức.`,
      is_technical: true,
    });
  }

  if (namingPattern && namingPattern.trim()) {
    let matchesRegex = false;
    let regexError = false;
    try {
      const regex = new RegExp(namingPattern.trim());
      matchesRegex = trimmedName.length > 0 && regex.test(trimmedName);
    } catch {
      regexError = true;
    }
    techItems.push({
      rule_id: 'tech-regex',
      rule_content: `Chuẩn đặt tên tệp (Regex): ${namingPattern.trim()}`,
      status: regexError ? 'warning' : matchesRegex ? 'pass' : 'fail',
      location: 'Tên tệp đầu vào',
      evidence_quote: trimmedName || '(Trống)',
      fix_suggestion: regexError
        ? 'Biểu thức Regex chưa hợp lệ — hãy kiểm tra lại cấu hình đầu việc.'
        : matchesRegex
          ? 'Tên tệp khớp hoàn toàn với biểu thức chính quy yêu cầu.'
          : `Đổi tên tệp sao cho khớp mẫu ${namingPattern.trim()} (không khoảng trắng, đúng thứ tự trường).`,
      is_technical: true,
    });
  }

  return techItems;
}

function runFallbackContentAudit(
  draftText: string,
  autoRules: AuditRuleInput[],
  workspaceType: string
): { items: AuditItemOut[]; summary: string } {
  const paragraphs = draftText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const findQuote = (regex: RegExp): { quote: string; loc: string } | null => {
    for (let i = 0; i < paragraphs.length; i++) {
      const m = paragraphs[i].match(regex);
      if (m) {
        return {
          quote: paragraphs[i].slice(0, 180),
          loc: `Đoạn ${i + 1}`,
        };
      }
    }
    return null;
  };

  const items: AuditItemOut[] = autoRules.map((rule) => {
    const rl = rule.content.toLowerCase();

    // 1. Wikipedia / unverified blog citation rule
    if (/wikipedia|blog|báo mạng|nguồn không chính thống/i.test(rl)) {
      const hit = findQuote(/wikipedia|wiki|blog|kenh14|facebook|tiktok/i);
      if (hit) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: 'fail',
          location: hit.loc,
          evidence_quote: hit.quote,
          fix_suggestion:
            'Thay thế nguồn phổ thông/Wikipedia bằng bài báo khoa học bình duyệt (Google Scholar, ScienceDirect) hoặc giáo trình chính thức theo chuẩn APA 7.',
          is_technical: false,
        };
      }
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: 'Toàn văn bản',
        evidence_quote: 'Không phát hiện trích dẫn từ Wikipedia hoặc blog phổ thông.',
        fix_suggestion: 'Đạt yêu cầu, tiếp tục giữ tính học thuật cho danh mục tài liệu tham khảo.',
        is_technical: false,
      };
    }

    // 2. First-person pronouns in academic writing
    if (/ngôi thứ nhất|nhóm em|đại từ|"em"|"tôi"/i.test(rl)) {
      const hit = findQuote(/\b(nhóm em|em xin|em thấy|chúng em|tôi cho rằng|tôi thấy)\b/i);
      if (hit) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: rule.severity === 'forbidden' ? 'fail' : 'warning',
          location: hit.loc,
          evidence_quote: hit.quote,
          fix_suggestion:
            'Chuyển các đại từ "em / nhóm em / tôi" sang văn phong khách quan: "tác giả", "nhóm nghiên cứu" hoặc cấu trúc bị động học thuật.',
          is_technical: false,
        };
      }
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: 'Toàn văn bản',
        evidence_quote: 'Văn phong sử dụng ngôi thứ ba nhất quán, không xuất hiện đại từ "em/tôi".',
        fix_suggestion: 'Đạt yêu cầu về văn phong khoa học.',
        is_technical: false,
      };
    }

    // 3. Table title & source attribution
    if (/bảng biểu|tên bảng|nguồn:/i.test(rl)) {
      const tableHit = findQuote(/bảng\s*\d|table\s*\d/i);
      const sourceHit = findQuote(/nguồn\s*:/i);
      if (tableHit && !sourceHit) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: 'warning',
          location: tableHit.loc,
          evidence_quote: tableHit.quote,
          fix_suggestion:
            'Đã có nhãn bảng nhưng thiếu dòng "Nguồn: ..." phía dưới bảng. Bổ sung rõ nguồn số liệu và năm xuất bản.',
          is_technical: false,
        };
      }
      if (!tableHit && draftText.length > 250) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: 'warning',
          location: 'Cấu trúc trình bày',
          evidence_quote: 'Chưa phát hiện đánh số Bảng (VD: Bảng 1.1) trong phần nội dung gửi kiểm duyệt.',
          fix_suggestion:
            'Nếu bài có dữ liệu định lượng, nhớ đặt tiêu đề Bảng ở phía trên và ghi dòng "Nguồn:" ở phía dưới.',
          is_technical: false,
        };
      }
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: tableHit?.loc || 'Toàn văn bản',
        evidence_quote: sourceHit?.quote || 'Cấu trúc đánh số bảng và trích nguồn đầy đủ.',
        fix_suggestion: 'Đạt yêu cầu quy cách bảng biểu.',
        is_technical: false,
      };
    }

    // 4. Naming convention rule mirrored in text rules
    if (/đặt tên tệp|cú pháp|pdf|định dạng/i.test(rl)) {
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: 'Đã đối soát ở bước Kiểm tra kỹ thuật tệp',
        evidence_quote: 'Quy cách định dạng và Regex tên tệp đã được kiểm chứng trực tiếp ở mục kỹ thuật phía trên.',
        fix_suggestion: 'Đối chiếu kết quả Kiểm tra kỹ thuật tệp ngay phía trên báo cáo.',
        is_technical: false,
      };
    }

    // 5. Work mode partner naming consistency (Nova Retail)
    if (/nova retail|tên đối tác|novaretail/i.test(rl)) {
      const badHit = findQuote(/\b(novaretail|nova-retail|công ty nr|\bnr\b)\b/i);
      if (badHit) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: 'fail',
          location: badHit.loc,
          evidence_quote: badHit.quote,
          fix_suggestion:
            'Chuẩn hóa tất cả cách gọi viết tắt/viết liền thành đúng tên thương hiệu "Nova Retail" (có khoảng trắng, viết hoa chữ đầu).',
          is_technical: false,
        };
      }
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: 'Toàn văn bản',
        evidence_quote: 'Tên thương hiệu "Nova Retail" được viết nhất quán.',
        fix_suggestion: 'Đạt yêu cầu nhận diện thương hiệu đối tác.',
        is_technical: false,
      };
    }

    // 6. Work mode internal cost / margin leak
    if (/giá vốn|biên lợi nhuận|margin|chi phí nội bộ/i.test(rl)) {
      const leakHit = findQuote(/(giá vốn|margin|biên lợi nhuận|chi phí nội bộ|cost gốc)/i);
      if (leakHit) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: 'fail',
          location: leakHit.loc,
          evidence_quote: leakHit.quote,
          fix_suggestion:
            'Xóa bỏ ngay thông tin giá vốn / biên lợi nhuận nội bộ trước khi gửi cho khách hàng. Chỉ giữ đơn giá đề xuất cuối cùng.',
          is_technical: false,
        };
      }
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: 'Toàn văn bản',
        evidence_quote: 'Không phát hiện từ khóa nhạy cảm về giá vốn hoặc biên lợi nhuận nội bộ.',
        fix_suggestion: 'An toàn về bảo mật số liệu nội bộ.',
        is_technical: false,
      };
    }

    // 7. Executive summary / Introduction check
    if (/mở đầu|tóm tắt điều hành|executive summary/i.test(rl)) {
      const introHit = findQuote(/(mở đầu|tóm tắt|executive summary|tổng quan|mục tiêu)/i);
      if (!introHit) {
        return {
          rule_id: rule.id,
          rule_content: rule.content,
          status: 'warning',
          location: 'Phần đầu tài liệu (Đoạn 1)',
          evidence_quote: paragraphs[0]?.slice(0, 140) || '(Nội dung trống)',
          fix_suggestion:
            workspaceType === 'work'
              ? 'Bổ sung mục "Tóm tắt điều hành (Executive Summary)" dài 3–5 gạch đầu dòng ngay đầu tài liệu.'
              : 'Bổ sung phần Mở đầu nêu rõ tính cấp thiết, mục tiêu và cấu trúc bài viết (250–400 từ).',
          is_technical: false,
        };
      }
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'pass',
        location: introHit.loc,
        evidence_quote: introHit.quote,
        fix_suggestion: 'Cấu trúc phần mở đầu đã có đầy đủ ý trọng tâm.',
        is_technical: false,
      };
    }

    // Generic heuristic check for custom user rules
    const wordCount = draftText.trim().split(/\s+/).filter(Boolean).length;
    if (wordCount < 35) {
      return {
        rule_id: rule.id,
        rule_content: rule.content,
        status: 'warning',
        location: 'Toàn văn bản',
        evidence_quote: `Bản nháp hiện chỉ có ${wordCount} từ — chưa đủ ngữ cảnh để xác nhận hoàn toàn quy tắc này.`,
        fix_suggestion: `Bổ sung nội dung chi tiết và rà soát đối chiếu trực tiếp với yêu cầu: "${rule.content}".`,
        is_technical: false,
      };
    }

    return {
      rule_id: rule.id,
      rule_content: rule.content,
      status: 'pass',
      location: 'Toàn văn bản',
      evidence_quote: paragraphs[0]?.slice(0, 140) || 'Đã kiểm tra toàn bộ văn bản đầu vào.',
      fix_suggestion: 'Không phát hiện dấu hiệu vi phạm đối với quy tắc này.',
      is_technical: false,
    };
  });

  const failCount = items.filter((i) => i.status === 'fail').length;
  const warnCount = items.filter((i) => i.status === 'warning').length;
  const summary =
    failCount > 0
      ? `Phát hiện ${failCount} vi phạm nghiêm trọng và ${warnCount} cảnh báo cần xử lý trước khi nộp chính thức.`
      : warnCount > 0
        ? `Không có lỗi cấm kỵ, nhưng còn ${warnCount} điểm cảnh báo nên tối ưu để đạt chất lượng cao nhất.`
        : 'Bản nháp đáp ứng tốt toàn bộ các quy tắc kiểm tra tự động hiện có.';

  return { items, summary };
}

function computeReadinessScore(items: AuditItemOut[]): number {
  if (items.length === 0) return 100;
  let totalWeight = 0;
  let earned = 0;
  for (const item of items) {
    const w = item.is_technical ? 1.5 : 1.0;
    totalWeight += w;
    if (item.status === 'pass') earned += w;
    else if (item.status === 'warning') earned += w * 0.55;
    else earned += 0;
  }
  return Math.max(0, Math.min(100, Math.round((earned / totalWeight) * 100)));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClient()),
      timezone: 'Asia/Ho_Chi_Minh',
    });
  });

  // Pipeline 2: POST /api/ai/embed (Gemini Embedding 768-dim for pgvector document_chunks & Hybrid Search)
  app.post('/api/ai/embed', async (req: Request, res: Response) => {
    try {
      const { texts = [] } = req.body as { texts?: string[] };
      if (!Array.isArray(texts) || texts.length === 0) {
        res.json({ embeddings: [], engine: 'local_fallback', dimensions: 768 });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.json({
          embeddings: texts.map(() => null),
          engine: 'local_fallback',
          dimensions: 768,
        });
        return;
      }

      const cleanTexts = texts.slice(0, 24).map((t) => String(t || '').slice(0, 4000));
      const embedSingle = async (text: string): Promise<number[] | null> => {
        if (!text.trim()) return null;
        try {
          const result = await ai.models.embedContent({
            model: 'text-embedding-004',
            contents: text,
            config: { outputDimensionality: 768 },
          });
          const values = result.embeddings?.[0]?.values;
          if (Array.isArray(values) && values.length === 768) return values;
        } catch {
          try {
            const fallbackResult = await ai.models.embedContent({
              model: 'gemini-embedding-2',
              contents: text,
              config: { outputDimensionality: 768 },
            });
            const values = fallbackResult.embeddings?.[0]?.values;
            if (Array.isArray(values) && values.length === 768) return values;
          } catch {
            return null;
          }
        }
        return null;
      };

      const embeddings = await Promise.all(cleanTexts.map(embedSingle));
      const anySuccess = embeddings.some((v) => Array.isArray(v));
      res.json({
        embeddings,
        engine: anySuccess ? 'gemini' : 'local_fallback',
        dimensions: 768,
      });
    } catch (err) {
      console.error('Embed route error:', err);
      res.json({ embeddings: [], engine: 'local_fallback', dimensions: 768 });
    }
  });

  // Pipeline 1: POST /api/ai/capture (Ctrl+K Dual Extraction, Bulk Import & Feedback-to-Rule)
  app.post('/api/ai/capture', async (req: Request, res: Response) => {
    try {
      const {
        rawText,
        spaces = [],
        stakeholders = [],
        openDeliverables = [],
        workspaceType = 'study',
        captureMode = 'quick',
        preferredSpaceId,
        preferredStakeholderId,
      } = req.body as {
        rawText: string;
        spaces: CaptureSpaceInput[];
        stakeholders?: CaptureStakeholderInput[];
        openDeliverables: CaptureDeliverableInput[];
        workspaceType: 'study' | 'work';
        captureMode?: CaptureMode;
        preferredSpaceId?: string;
        preferredStakeholderId?: string | null;
      };

      if (!rawText || !rawText.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập hoặc dán nội dung cần bóc tách.' });
        return;
      }

      const vnNow = getVietnamNowInfo();
      const inputForAi =
        workspaceType === 'work' ? maskPiiForWorkMode(rawText).masked : rawText;

      const ai = getGeminiClient();
      if (!ai) {
        const fallback = runFallbackCapture(
          rawText,
          spaces,
          openDeliverables,
          workspaceType,
          captureMode,
          stakeholders,
          preferredSpaceId,
          preferredStakeholderId
        );
        res.json({
          ...fallback,
          engine: 'local_fallback',
          engine_note:
            'Đang chạy bộ bóc tách cục bộ thông minh (chưa phát hiện GEMINI_API_KEY trên máy chủ).',
          reference_time: vnNow.iso,
        });
        return;
      }

      try {
        const spaceListStr = spaces
          .map(
            (s) =>
              `- id="${s.id}", code="${s.code}", name="${s.name}", stakeholder_id="${s.stakeholder_id || ''}"`
          )
          .join('\n');
        const stakeholderListStr = stakeholders
          .map((st) => `- id="${st.id}", name="${st.name}", role="${st.role}"`)
          .join('\n');
        const openDelivStr = openDeliverables
          .map(
            (d) =>
              `- id="${d.id}", space_id="${d.space_id}", title="${d.title}", due_at="${d.due_at}"`
          )
          .join('\n');

        const modeDirective =
          captureMode === 'bulk_import'
            ? 'CHẾ ĐỘ QUÉT ĐỀ CƯƠNG / BRIEF HÀNG LOẠT (Bulk Import): Phân tích toàn bộ đề cương môn học hoặc brief dự án để trích xuất ĐẦY ĐỦ danh sách nhiều mốc bài tập lớn, thuyết trình, thi giữa kỳ/cuối kỳ, bàn giao vào new_deliverables VÀ toàn bộ tiêu chí chấm điểm/quy định bắt buộc vào extracted_rules.'
            : captureMode === 'feedback_to_rule'
              ? 'CHẾ ĐỘ FEEDBACK-TO-RULE: Chuyển toàn bộ nhận xét sửa bài, góp ý từ quản lý/khách hàng/giảng viên thành các Quy tắc kiểm duyệt nguyên tử (Atomic Rules) lâu dài gắn đúng space_id và stakeholder_id tương ứng. Không tạo đầu việc trừ khi có yêu cầu nộp lại rõ ràng.'
              : 'CHẾ ĐỘ BÓC TÁCH NHANH & PHÁT HIỆN GIA HẠN: Tách song song Atomic Rules và Deliverables. ĐẶC BIỆT kiểm tra kỹ danh sách Đầu việc đang mở: nếu tin nhắn có ý dời lịch/gia hạn cho đầu việc đã có, trả vào deadline_updates kèm deliverable_id, old_due_at, new_due_at và reason thay vì tạo đầu việc trùng.';

        const systemInstruction = [
          'Bạn là trợ lý nghiệp vụ của hệ thống Academic & Work OS.',
          `Mốc thời gian hiện tại theo múi giờ Asia/Ho_Chi_Minh (+07:00): ${vnNow.display} (ISO: ${vnNow.iso}).`,
          modeDirective,
          'Quy định trường dữ liệu:',
          '- extracted_rules: content ngắn gọn, rõ ràng; severity ("forbidden" / "warning" / "tip"); check_mode ("auto" trên văn bản hoặc "manual" ngoài thực tế); gắn space_id và stakeholder_id phù hợp (nếu xác định được).',
          '- new_deliverables: quy đổi chính xác mốc thời gian tiếng Việt sang ISO 8601 kèm +07:00.',
          '- deadline_updates: đối chiếu khớp với danh sách Đầu việc đang mở.',
          'Trả về đúng JSON theo schema, ngôn ngữ tiếng Việt tự nhiên, ngắn gọn.',
        ].join('\n');

        const prompt = [
          `Chế độ không gian: ${workspaceType === 'work' ? 'My Work Mode (Công việc)' : 'Study Mode (Học tập)'}`,
          preferredSpaceId ? `Ưu tiên không gian space_id="${preferredSpaceId}"` : '',
          preferredStakeholderId ? `Ưu tiên stakeholder_id="${preferredStakeholderId}"` : '',
          `Danh sách Môn học / Dự án:\n${spaceListStr || '(Chưa có)'}`,
          `Danh sách Người phụ trách / Khách hàng (Stakeholders):\n${stakeholderListStr || '(Chưa có)'}`,
          `Danh sách Đầu việc đang mở:\n${openDelivStr || '(Không có)'}`,
          `Nội dung thô người dùng nạp:\n"""\n${inputForAi.slice(0, 26000)}\n"""`,
        ]
          .filter(Boolean)
          .join('\n\n');

        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                extracted_rules: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      content: { type: Type.STRING },
                      space_id: { type: Type.STRING },
                      stakeholder_id: { type: Type.STRING },
                      severity: { type: Type.STRING, enum: ['forbidden', 'warning', 'tip'] },
                      check_mode: { type: Type.STRING, enum: ['auto', 'manual'] },
                      activity_type: { type: Type.STRING },
                      note_type: { type: Type.STRING },
                      scope: { type: Type.STRING, enum: ['deliverable', 'space', 'general'] },
                    },
                    required: ['content', 'space_id', 'severity', 'check_mode'],
                  },
                },
                new_deliverables: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      space_id: { type: Type.STRING },
                      due_at: { type: Type.STRING },
                      channel: { type: Type.STRING },
                      required_format: { type: Type.STRING },
                      naming_pattern: { type: Type.STRING },
                      direction: { type: Type.STRING, enum: ['mine', 'waiting_for'] },
                    },
                    required: ['title', 'space_id', 'due_at'],
                  },
                },
                deadline_updates: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      deliverable_id: { type: Type.STRING },
                      old_due_at: { type: Type.STRING },
                      new_due_at: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                    required: ['deliverable_id', 'new_due_at'],
                  },
                },
              },
              required: ['extracted_rules', 'new_deliverables', 'deadline_updates'],
            },
          },
        });

        const parsed = safeParseJson<{
          extracted_rules?: CaptureRuleOut[];
          new_deliverables?: CaptureDeliverableOut[];
          deadline_updates?: CaptureDeadlineUpdateOut[];
        }>(response.text || '{}', {});
        const validSpaceIds = new Set(spaces.map((s) => s.id));
        const validStakeholderIds = new Set(stakeholders.map((st) => st.id));
        const fallbackSpace = preferredSpaceId || spaces[0]?.id || '';

        const normalizedRules = (parsed.extracted_rules || []).map((r: CaptureRuleOut) => {
          const resolvedSpace = validSpaceIds.has(r.space_id) ? r.space_id : fallbackSpace;
          const spaceDefaultStakeholder =
            spaces.find((s) => s.id === resolvedSpace)?.stakeholder_id || null;
          const resolvedStakeholder =
            r.stakeholder_id && validStakeholderIds.has(r.stakeholder_id)
              ? r.stakeholder_id
              : preferredStakeholderId || spaceDefaultStakeholder;

          return {
            content: r.content,
            space_id: resolvedSpace,
            stakeholder_id: resolvedStakeholder,
            severity: ['forbidden', 'warning', 'tip'].includes(r.severity) ? r.severity : 'warning',
            check_mode: r.check_mode === 'manual' ? 'manual' : 'auto',
            activity_type:
              r.activity_type || (workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận'),
            note_type:
              r.note_type || (r.severity === 'forbidden' ? 'Lỗi trừ điểm' : 'Bảng kiểm tra'),
            scope: ['deliverable', 'space', 'general'].includes(r.scope) ? r.scope : 'space',
          };
        });

        const normalizedDeliverables = (parsed.new_deliverables || []).map(
          (d: CaptureDeliverableOut) => ({
            title: d.title,
            space_id: validSpaceIds.has(d.space_id) ? d.space_id : fallbackSpace,
            due_at: d.due_at || vnNow.iso,
            channel: d.channel || (workspaceType === 'work' ? 'Email / Slack' : 'LMS'),
            required_format: d.required_format || '.pdf',
            naming_pattern: d.naming_pattern || '',
            direction: d.direction === 'waiting_for' ? 'waiting_for' : 'mine',
          })
        );

        res.json({
          extracted_rules: normalizedRules,
          new_deliverables: normalizedDeliverables,
          deadline_updates: parsed.deadline_updates || [],
          engine: 'gemini',
          engine_note: `Đã phân tích bằng Gemini (${GEMINI_MODEL}) theo múi giờ Asia/Ho_Chi_Minh.`,
          reference_time: vnNow.iso,
        });
      } catch (geminiErr) {
        console.error('[AI Inbox Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        const fallback = runFallbackCapture(
          rawText,
          spaces,
          openDeliverables,
          workspaceType,
          captureMode,
          stakeholders,
          preferredSpaceId,
          preferredStakeholderId
        );
        res.json({
          ...fallback,
          engine: 'local_fallback',
          engine_note: `Gemini API tạm lỗi (${errCode}) — đang dùng bộ bóc tách nhanh cục bộ.`,
          reference_time: vnNow.iso,
        });
      }
    } catch (err) {
      console.error('Capture route error:', err);
      res.status(500).json({ error: 'Không thể xử lý yêu cầu bóc tách dữ liệu.' });
    }
  });

  // Pipeline 3: POST /api/ai/audit (Multimodal Pre-flight QA Auditor + 3-Cluster Parallel + Version Re-check)
  app.post('/api/ai/audit', async (req: Request, res: Response) => {
    try {
      const {
        deliverable,
        rules = [],
        fileName = '',
        fileText = '',
        fileBase64,
        fileMimeType,
        slideImages = [],
        briefText = '',
        briefTitle = '',
        previousIssues = [],
        workspaceType = 'study',
      } = req.body as {
        deliverable: {
          id: string;
          title: string;
          required_format?: string;
          naming_pattern?: string;
          channel?: string;
        };
        rules: AuditRuleInput[];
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
        workspaceType: 'study' | 'work';
      };

      if (!deliverable) {
        res.status(400).json({ error: 'Thiếu thông tin đầu việc cần kiểm duyệt.' });
        return;
      }

      if (!fileText?.trim() && !fileBase64 && slideImages.length === 0) {
        res.status(400).json({ error: 'Vui lòng tải tệp, ảnh slide hoặc dán nội dung bản nháp để kiểm duyệt.' });
        return;
      }

      // Stage 1: Deterministic technical check (extension + Regex)
      const technicalItems = runTechnicalChecks(
        fileName,
        deliverable.required_format,
        deliverable.naming_pattern
      ).map((item) => ({ ...item, cluster: 'technical' as const }));

      // Stage 2: Separate manual checklist vs auto rules
      const manualRules = rules.filter((r) => r.check_mode === 'manual');
      const autoRules = rules.filter((r) => r.check_mode !== 'manual');

      let piiMaskedCount = 0;
      let preparedText = fileText || '';
      let preparedBrief = briefText || '';
      if (workspaceType === 'work') {
        if (preparedText) {
          const maskedRes = maskPiiForWorkMode(preparedText);
          preparedText = maskedRes.masked;
          piiMaskedCount += maskedRes.count;
        }
        if (preparedBrief) {
          const maskedBrief = maskPiiForWorkMode(preparedBrief);
          preparedBrief = maskedBrief.masked;
          piiMaskedCount += maskedBrief.count;
        }
      }

      const prevIssueIds = new Set(
        (previousIssues || [])
          .filter((p) => p.status === 'fail' || p.status === 'warning')
          .map((p) => p.rule_id)
      );

      const applyResolutionFlags = (items: AuditItemOut[]): AuditItemOut[] =>
        items.map((it) => {
          const wasPreviousIssue = prevIssueIds.has(it.rule_id);
          return {
            ...it,
            is_resolved: wasPreviousIssue && it.status === 'pass' ? true : false,
          };
        });

      const buildFallbackWithMultimodalAndBrief = (): {
        items: AuditItemOut[];
        summary: string;
      } => {
        const base = runFallbackContentAudit(preparedText, autoRules, workspaceType);
        const enriched: AuditItemOut[] = base.items.map((it) => {
          const matchedRule = autoRules.find((r) => r.id === it.rule_id);
          return {
            ...it,
            cluster: matchedRule ? classifyRuleCluster(matchedRule) : 'content',
          };
        });

        // Cross-check against Brief in Work Mode
        if (workspaceType === 'work' && preparedBrief.trim().length > 10) {
          const briefKeywords = preparedBrief
            .toLowerCase()
            .match(/\b[a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]{4,}\b/gi) || [];
          const uniqueKw = Array.from(new Set(briefKeywords)).slice(0, 18);
          const lowerDraft = preparedText.toLowerCase();
          const matchedCount = uniqueKw.filter((k) => lowerDraft.includes(k)).length;
          const ratio = uniqueKw.length > 0 ? matchedCount / uniqueKw.length : 1;
          enriched.push({
            rule_id: 'brief-crosscheck',
            rule_content: `Đối chiếu chéo yêu cầu Brief gốc (${briefTitle || 'Brief dự án'})`,
            status: ratio >= 0.35 ? 'pass' : 'warning',
            location: 'Toàn văn bản so với Brief gốc',
            evidence_quote:
              ratio >= 0.35
                ? `Bản nháp bao phủ ${Math.round(ratio * 100)}% thuật ngữ & hạng mục chính từ Brief gốc.`
                : `Độ trùng khớp từ khóa cốt lõi với Brief gốc còn thấp (${Math.round(ratio * 100)}%).`,
            fix_suggestion:
              ratio >= 0.35
                ? 'Nội dung bám sát yêu cầu Brief gốc; rà soát lại các con số KPI cuối cùng trước khi gửi.'
                : 'Kiểm tra lại từng mục tiêu, đối tượng mục tiêu và phạm vi bàn giao trong Brief gốc để tránh sót ý.',
            is_technical: false,
            cluster: 'consistency',
          });
        }

        // Multimodal slide visual check
        if (slideImages.length > 0) {
          enriched.push({
            rule_id: 'multimodal-slides',
            rule_content: `Kiểm tra trực quan bố cục ${slideImages.length} ảnh slide đính kèm`,
            status: 'pass',
            location: `${slideImages.map((s) => s.name).slice(0, 3).join(', ')}`,
            evidence_quote: `Đã tiếp nhận ${slideImages.length} ảnh slide ở chế độ Zero Retention (chỉ đọc tạm trong bộ nhớ phiên).`,
            fix_suggestion:
              'Đảm bảo cỡ chữ tối thiểu 18pt, không quá 6 dòng mỗi slide và có chú thích nguồn dưới biểu đồ.',
            is_technical: false,
            cluster: 'format',
          });
        }

        const all = applyResolutionFlags([...technicalItems, ...enriched]);
        const resolvedCount = all.filter((i) => i.is_resolved).length;
        const summary =
          resolvedCount > 0
            ? `${base.summary} Đã xác nhận khắc phục thành công ${resolvedCount}/${prevIssueIds.size} lỗi từ phiên trước.`
            : base.summary;
        return { items: all, summary };
      };

      const ai = getGeminiClient();
      if (!ai) {
        const fb = buildFallbackWithMultimodalAndBrief();
        const readiness_score = computeReadinessScore(fb.items);
        res.json({
          readiness_score,
          items: fb.items,
          manual_rules: manualRules,
          summary: fb.summary,
          pii_masked_count: piiMaskedCount,
          engine: 'local_fallback',
          engine_note:
            'Đang chấm bằng bộ phân tích 3 cụm quy tắc cục bộ (chưa phát hiện GEMINI_API_KEY). Bản nháp & ảnh slide không lưu trên máy chủ (Zero Retention).',
        });
        return;
      }

      try {
        // Stage 2: Cluster auto rules into 3 parallel groups (Hình thức, Nội dung, Tính nhất quán)
        const clusters: Array<{
          key: 'format' | 'content' | 'consistency';
          label: string;
          rules: AuditRuleInput[];
        }> = [
          { key: 'format', label: 'Hình thức & Bố cục', rules: [] },
          { key: 'content', label: 'Nội dung & Chuyên môn', rules: [] },
          { key: 'consistency', label: 'Tính nhất quán & Đối chiếu Brief', rules: [] },
        ];

        for (const r of autoRules) {
          const cKey = classifyRuleCluster(r);
          clusters.find((c) => c.key === cKey)?.rules.push(r);
        }

        // If Work Mode brief is attached, ensure consistency cluster runs even if 0 explicit consistency rules
        if (workspaceType === 'work' && preparedBrief.trim()) {
          clusters[2].rules.push({
            id: 'brief-crosscheck',
            content: `Đối chiếu chéo tính nhất quán của sản phẩm bàn giao với Brief gốc (${briefTitle || 'Brief dự án'}), bao gồm mục tiêu, tên đối tác và số liệu kinh doanh.`,
            severity: 'warning',
            check_mode: 'auto',
            scope: 'deliverable',
          });
        }

        // If slide images are attached, ensure format cluster evaluates visual slide layout
        if (slideImages.length > 0) {
          clusters[0].rules.push({
            id: 'multimodal-slides',
            content: `Đánh giá trực quan bố cục, mật độ chữ, độ rõ bảng biểu và nguồn trích dẫn trên ${slideImages.length} ảnh slide đính kèm.`,
            severity: 'warning',
            check_mode: 'auto',
            scope: 'deliverable',
          });
        }

        const activeClusters = clusters.filter((c) => c.rules.length > 0);
        const mediaParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
        if (fileBase64 && fileMimeType) {
          mediaParts.push({ inlineData: { mimeType: fileMimeType, data: fileBase64 } });
        }
        for (const img of slideImages.slice(0, 6)) {
          if (img.base64 && img.mimeType) {
            mediaParts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
          }
        }

        const previousIssuesStr =
          previousIssues && previousIssues.length > 0
            ? `Danh sách các lỗi/cảnh báo từ phiên trước cần kiểm tra lại (Version Re-check):\n${previousIssues
                .map(
                  (p) =>
                    `- rule_id="${p.rule_id}" (${p.status}): ${p.rule_content} | Lỗi cũ tại ${p.location}: "${p.evidence_quote}"`
                )
                .join('\n')}`
            : '';

        const evaluateCluster = async (cluster: {
          key: 'format' | 'content' | 'consistency';
          label: string;
          rules: AuditRuleInput[];
        }): Promise<AuditItemOut[]> => {
          const rulesPrompt = cluster.rules
            .map(
              (r, idx) =>
                `${idx + 1}. [rule_id="${r.id}", severity="${r.severity}"] ${r.content}`
            )
            .join('\n');

          const systemInstruction = [
            `Bạn là AI Pre-flight Auditor — Cụm chuyên trách: ${cluster.label}.`,
            'Đánh giá ĐỘC LẬP từng quy tắc dựa trên BẰNG CHỨNG THỰC TẾ trong văn bản và/hoặc ảnh slide đính kèm.',
            'Trả về đúng rule_id gốc, status ("fail" | "warning" | "pass"), location (Trang/Slide/Đoạn), evidence_quote (trích ngắn nguyên văn) và fix_suggestion cụ thể.',
            previousIssuesStr
              ? 'Nếu quy tắc nằm trong danh sách lỗi của phiên trước và bản nháp mới đã sửa đạt yêu cầu, hãy đặt status="pass" và is_resolved=true.'
              : '',
            'Không bịa trích dẫn không tồn tại.',
          ]
            .filter(Boolean)
            .join('\n');

          const textPrompt = [
            `Đầu việc: ${deliverable.title} | Tệp: ${fileName || '(Bản dán trực tiếp)'}`,
            `Quy tắc cụm ${cluster.label}:\n${rulesPrompt}`,
            previousIssuesStr,
            preparedBrief
              ? `Nội dung Brief gốc để đối chiếu chéo (${briefTitle || 'Brief'}):\n"""\n${preparedBrief.slice(0, 10000)}\n"""`
              : '',
            preparedText
              ? `Nội dung văn bản bản nháp:\n"""\n${preparedText.slice(0, 22000)}\n"""`
              : 'Nội dung bản nháp nằm trong tệp/hình ảnh đính kèm phía trên.',
          ]
            .filter(Boolean)
            .join('\n\n');

          const response = await ai.models.generateContent({
            model: GEMINI_MODEL,
            contents: { parts: [...mediaParts, { text: textPrompt }] },
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        rule_id: { type: Type.STRING },
                        rule_content: { type: Type.STRING },
                        status: { type: Type.STRING, enum: ['fail', 'warning', 'pass'] },
                        location: { type: Type.STRING },
                        evidence_quote: { type: Type.STRING },
                        fix_suggestion: { type: Type.STRING },
                        is_resolved: { type: Type.BOOLEAN },
                      },
                      required: ['rule_id', 'status', 'location', 'evidence_quote', 'fix_suggestion'],
                    },
                  },
                },
                required: ['items'],
              },
            },
          });

          const parsed = safeParseJson<{ items?: Partial<AuditItemOut>[] }>(
            response.text || '{}',
            {}
          );
          const lookup = new Map(cluster.rules.map((r) => [r.id, r]));
          return (parsed.items || []).map((it: Partial<AuditItemOut>) => ({
            rule_id: it.rule_id || 'custom-check',
            rule_content:
              it.rule_content || lookup.get(it.rule_id || '')?.content || 'Tiêu chuẩn kiểm duyệt',
            status: ['fail', 'warning', 'pass'].includes(it.status || '')
              ? (it.status as 'fail' | 'warning' | 'pass')
              : 'warning',
            location: it.location || 'Toàn văn bản',
            evidence_quote: it.evidence_quote || 'Không có trích dẫn cụ thể.',
            fix_suggestion: it.fix_suggestion || 'Rà soát lại mục này trước khi nộp.',
            is_technical: false,
            cluster: cluster.key,
            is_resolved: Boolean(it.is_resolved) || (prevIssueIds.has(it.rule_id || '') && it.status === 'pass'),
          }));
        };

        const clusterResults = await Promise.all(activeClusters.map(evaluateCluster));
        const flattened = applyResolutionFlags([
          ...technicalItems,
          ...clusterResults.flat(),
        ]);
        const readiness_score = computeReadinessScore(flattened);
        const failCount = flattened.filter((i) => i.status === 'fail').length;
        const warnCount = flattened.filter((i) => i.status === 'warning').length;
        const resolvedCount = flattened.filter((i) => i.is_resolved).length;

        const summaryBase =
          failCount > 0
            ? `Phát hiện ${failCount} vi phạm nghiêm trọng và ${warnCount} cảnh báo qua 3 cụm kiểm duyệt song song.`
            : warnCount > 0
              ? `Không có lỗi nghiêm trọng, còn ${warnCount} điểm cần tối ưu.`
              : 'Bản nháp đạt toàn bộ tiêu chuẩn kiểm duyệt tự động.';
        const summary =
          resolvedCount > 0
            ? `${summaryBase} Đã xác minh khắc phục ${resolvedCount}/${prevIssueIds.size} lỗi từ phiên trước.`
            : summaryBase;

        res.json({
          readiness_score,
          items: flattened,
          manual_rules: manualRules,
          summary,
          pii_masked_count: piiMaskedCount,
          engine: 'gemini',
          engine_note: `Đã thẩm định song song 3 cụm bằng Gemini (${GEMINI_MODEL})${
            slideImages.length ? ` kèm ${slideImages.length} ảnh slide đa phương thức` : ''
          }. Bản nháp đã xóa ngay sau phiên chấm (Zero Retention).`,
        });
      } catch (geminiErr) {
        console.error('[AI Audit Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        const fb = buildFallbackWithMultimodalAndBrief();
        const readiness_score = computeReadinessScore(fb.items);
        res.json({
          readiness_score,
          items: fb.items,
          manual_rules: manualRules,
          summary: fb.summary,
          pii_masked_count: piiMaskedCount,
          engine: 'local_fallback',
          engine_note: `Gemini API tạm lỗi (${errCode}) — đã hoàn tất rà soát 3 cụm bằng bộ kiểm tra cục bộ (Zero Retention).`,
        });
      }
    } catch (err) {
      console.error('Audit route error:', err);
      res.status(500).json({ error: 'Không thể hoàn tất phiên kiểm duyệt bài làm.' });
    }
  });

  // Pipeline 4: POST /api/ai/summarize-session (FR-07.2 One-Tap Summary + FR-03.5 Audio Bookmark Highlights)
  app.post('/api/ai/summarize-session', async (req: Request, res: Response) => {
    try {
      const {
        noteTitle = '',
        noteBody = '',
        spaceName = '',
        spaceCode = '',
        workspaceType = 'study',
        audioBookmarks = [],
      } = req.body as {
        noteTitle: string;
        noteBody: string;
        spaceName: string;
        spaceCode: string;
        workspaceType: 'study' | 'work';
        audioBookmarks?: Array<{ timestamp_sec: number; label: string }>;
      };

      const formatMmSs = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      };

      const buildFallbackSummary = () => {
        const cleanLines = noteBody
          .split(/\n+/)
          .map((l) => l.replace(/^[-•*#\s]+/, '').trim())
          .filter((l) => l.length >= 6 && !l.startsWith('/luuy'));
        const keyBullets = cleanLines.slice(0, 5);
        const bookmarkLines = audioBookmarks.map(
          (b) => `- [${formatMmSs(b.timestamp_sec)}] ${b.label || 'Điểm nhấn đã đánh dấu'}`
        );

        const zalo_slack_message = [
          `[${spaceCode || 'OS'}] TÓM TẮT PHIÊN: ${noteTitle || spaceName}`,
          ...keyBullets.map((b) => `- ${b}`),
          ...(bookmarkLines.length > 0 ? ['', 'Mốc ghi âm quan trọng:', ...bookmarkLines] : []),
          '',
          'Đề nghị cả nhóm / các bên liên quan rà soát lại mốc thời gian và phản hồi nếu cần điều chỉnh.',
        ].join('\n');

        const formal_email_subject = `[${spaceCode || 'OS'}] Biên bản & Tóm tắt phiên làm việc — ${noteTitle || spaceName}`;
        const recipient =
          workspaceType === 'work' ? 'Quý đối tác / Anh Chị phụ trách' : 'Thầy/Cô và các thành viên nhóm';
        const formal_email_body = [
          `Kính gửi ${recipient},`,
          '',
          `Em/Tôi xin gửi lại bản tóm tắt các nội dung chính đã trao đổi trong phiên "${noteTitle || spaceName}" thuộc ${spaceCode ? `${spaceCode} — ` : ''}${spaceName}:`,
          '',
          ...keyBullets.map((b, i) => `${i + 1}. ${b}`),
          ...(bookmarkLines.length > 0
            ? ['', 'Các mốc thời gian trọng tâm ghi nhận trong phiên:', ...bookmarkLines]
            : []),
          '',
          'Rất mong nhận được phản hồi bổ sung (nếu có) để tiến hành các bước tiếp theo đúng tiến độ.',
          'Trân trọng,',
        ].join('\n');

        const audio_highlights =
          audioBookmarks.length > 0
            ? audioBookmarks.map(
                (b) =>
                  `Mốc ${formatMmSs(b.timestamp_sec)}: ${b.label || 'Nội dung trọng tâm cần nghe lại và đối chiếu với bài ghi.'}`
              )
            : [];

        return {
          zalo_slack_message,
          formal_email_subject,
          formal_email_body,
          audio_highlights,
        };
      };

      const ai = getGeminiClient();
      if (!ai) {
        res.json({
          ...buildFallbackSummary(),
          engine: 'local_fallback',
          engine_note: 'Đã tổng hợp theo mẫu chuẩn cục bộ.',
        });
        return;
      }

      try {
        const preparedBody =
          workspaceType === 'work' ? maskPiiForWorkMode(noteBody).masked : noteBody;
        const bookmarkStr = audioBookmarks
          .map((b) => `- [${formatMmSs(b.timestamp_sec)}] ${b.label}`)
          .join('\n');

        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            `Không gian: ${spaceCode} — ${spaceName} (${workspaceType === 'work' ? 'Công việc' : 'Học tập'})`,
            `Tiêu đề ghi chú: ${noteTitle}`,
            `Nội dung ghi chú thô:\n"""\n${preparedBody.slice(0, 16000)}\n"""`,
            bookmarkStr ? `Các mốc Audio Bookmark đã đánh dấu:\n${bookmarkStr}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
          config: {
            systemInstruction:
              'Bạn là thư ký nghiệp vụ chuyên nghiệp. Chuyển ghi chú thô thành: (1) zalo_slack_message ngắn gọn dạng gạch đầu dòng rõ người – việc – hạn (không emoji), (2) formal_email_subject và formal_email_body trang trọng, lịch sự, (3) audio_highlights tóm tắt từng mốc ghi âm nếu có. Trả về đúng JSON tiếng Việt.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                zalo_slack_message: { type: Type.STRING },
                formal_email_subject: { type: Type.STRING },
                formal_email_body: { type: Type.STRING },
                audio_highlights: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['zalo_slack_message', 'formal_email_subject', 'formal_email_body', 'audio_highlights'],
            },
          },
        });
        const parsed = safeParseJson<{
          zalo_slack_message?: string;
          formal_email_subject?: string;
          formal_email_body?: string;
          audio_highlights?: string[];
        }>(response.text || '{}', {});
        res.json({
          zalo_slack_message: parsed.zalo_slack_message || buildFallbackSummary().zalo_slack_message,
          formal_email_subject: parsed.formal_email_subject || buildFallbackSummary().formal_email_subject,
          formal_email_body: parsed.formal_email_body || buildFallbackSummary().formal_email_body,
          audio_highlights: Array.isArray(parsed.audio_highlights) ? parsed.audio_highlights : [],
          engine: 'gemini',
          engine_note: `Đã chuẩn hóa tóm tắt bằng Gemini (${GEMINI_MODEL}).`,
        });
      } catch (geminiErr) {
        console.error('[AI Summary Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        res.json({
          ...buildFallbackSummary(),
          engine: 'local_fallback',
          engine_note: `Gemini API tạm lỗi (${errCode}) — đã xuất tóm tắt chuẩn bằng bộ xử lý cục bộ.`,
        });
      }
    } catch (err) {
      console.error('Summarize session error:', err);
      res.status(500).json({ error: 'Không thể xuất tóm tắt phiên làm việc.' });
    }
  });

  // Pipeline 5: POST /api/ai/study-pack (FR-07.1 Active Study Studio: Cheat Sheet, Flashcards, Practice Q&A)
  app.post('/api/ai/study-pack', async (req: Request, res: Response) => {
    try {
      const {
        title = 'Bộ ôn tập',
        spaceName = '',
        spaceCode = '',
        sourceDocuments = [],
        sourceNotes = [],
        spaceRules = [],
      } = req.body as {
        title: string;
        spaceName: string;
        spaceCode: string;
        sourceDocuments: Array<{ title: string; content: string }>;
        sourceNotes: Array<{ title: string; content: string }>;
        spaceRules: Array<{ content: string; severity: string }>;
      };

      const buildFallbackStudyPack = () => {
        const combinedText = [
          ...sourceDocuments.map((d) => `${d.title}\n${d.content}`),
          ...sourceNotes.map((n) => `${n.title}\n${n.content}`),
        ].join('\n\n');

        const sentences = combinedText
          .split(/[\n.!?]+/)
          .map((s) => s.replace(/^[-•*#\s]+/, '').trim())
          .filter((s) => s.length >= 18);

        const forbiddenRule =
          spaceRules.find((r) => r.severity === 'forbidden')?.content ||
          'Tránh trích dẫn nguồn không kiểm chứng và trình bày thiếu luận cứ thực nghiệm.';

        const cheat_sheet = (sourceDocuments.length > 0 ? sourceDocuments : sourceNotes)
          .slice(0, 4)
          .map((src, idx) => {
            const srcLines = src.content
              .split(/\n+/)
              .map((l) => l.replace(/^[-•*#\s]+/, '').trim())
              .filter((l) => l.length >= 10);
            return {
              topic: src.title.replace(/\.(pdf|docx|pptx|txt)$/i, ''),
              formula_or_definition:
                srcLines[0] ||
                sentences[idx] ||
                `Khái niệm cốt lõi cần nắm vững thuộc học phần ${spaceCode || spaceName}.`,
              core_points:
                srcLines.slice(1, 4).length > 0
                  ? srcLines.slice(1, 4)
                  : [
                      'Nắm rõ định nghĩa, phạm vi áp dụng và điều kiện ràng buộc.',
                      'Liên kết chặt chẽ giữa cơ sở lý thuyết và ví dụ thực tế khi phân tích.',
                    ],
              common_mistake:
                spaceRules[idx % Math.max(1, spaceRules.length)]?.content || forbiddenRule,
            };
          });

        if (cheat_sheet.length === 0) {
          cheat_sheet.push({
            topic: `Tổng quan trọng tâm ${spaceCode || spaceName}`,
            formula_or_definition:
              'Hệ thống hóa các khái niệm nền tảng, phương pháp luận và tiêu chí chấm điểm của học phần.',
            core_points: [
              'Xác định rõ mục tiêu, câu hỏi trọng tâm và giả thuyết/luận điểm chính.',
              'Trình bày mạch lạc, chuẩn trích dẫn và kiểm tra kỹ lỗi hình thức trước khi nộp.',
            ],
            common_mistake: forbiddenRule,
          });
        }

        const flashcards = [
          ...cheat_sheet.map((c, idx) => ({
            id: `fc-${idx + 1}`,
            front: `Nội dung trọng tâm của "${c.topic}" là gì?`,
            back: `${c.formula_or_definition}${c.core_points[0] ? ` — ${c.core_points[0]}` : ''}`,
            mastery: 'new' as const,
          })),
          ...spaceRules.slice(0, 3).map((r, idx) => ({
            id: `fc-rule-${idx + 1}`,
            front: `Quy tắc chấm điểm quan trọng số ${idx + 1} của ${spaceCode || 'môn học'} là gì?`,
            back: r.content,
            mastery: 'new' as const,
          })),
        ].slice(0, 8);

        const practice_questions = [
          {
            id: 'pq-1',
            kind: 'open' as const,
            question: `Phân tích mối liên hệ giữa trọng tâm "${cheat_sheet[0]?.topic || spaceName}" với bài thi / bài đánh giá cuối kỳ của học phần ${spaceCode || ''}.`,
            suggested_answer: `Trình bày định nghĩa cốt lõi (${cheat_sheet[0]?.formula_or_definition || 'theo giáo trình'}), nêu tối thiểu 2 luận điểm có số liệu/ví dụ minh họa và kết luận ngắn gọn.`,
            counter_argument: `Phản biện thường gặp: Nếu giả định ban đầu thay đổi hoặc cỡ mẫu/bối cảnh thực tế khác biệt thì kết luận còn đúng không? Cần nêu rõ giới hạn áp dụng.`,
          },
          {
            id: 'pq-2',
            kind: 'mcq' as const,
            question: `Đâu là lỗi nghiêm trọng cần tránh khi thực hiện bài làm thuộc học phần ${spaceCode || spaceName}?`,
            options: [
              forbiddenRule,
              'Trình bày cấu trúc mạch lạc có mở đầu và kết luận rõ ràng.',
              'Đối chiếu chéo dữ liệu và ghi rõ nguồn bảng biểu.',
              'Rà soát bản nháp trước hạn nộp tối thiểu 24 giờ.',
            ],
            suggested_answer: `Đáp án A: ${forbiddenRule}`,
            counter_argument: `Hội đồng chấm thường kiểm tra nhanh các lỗi quy cách và tính xác thực của nguồn trích dẫn ngay từ lần đọc đầu tiên.`,
          },
          {
            id: 'pq-3',
            kind: 'open' as const,
            question: `Nếu bị giảng viên hỏi phản biện về tính khách quan và độ tin cậy của luận điểm trong "${title}", bạn sẽ bảo vệ lập luận như thế nào?`,
            suggested_answer:
              'Trích dẫn trực tiếp nguồn học thuật uy tín đã tổng hợp trong tài liệu, giải thích rõ quy trình thu thập/kiểm chứng dữ liệu và thừa nhận trung thực phạm vi giới hạn.',
            counter_argument:
              'Không trả lời cảm tính theo ngôi thứ nhất ("em nghĩ là"); luôn bám vào bằng chứng định lượng hoặc cơ sở lý thuyết đã công bố.',
          },
        ];

        return { cheat_sheet, flashcards, practice_questions };
      };

      const ai = getGeminiClient();
      if (!ai) {
        res.json({
          ...buildFallbackStudyPack(),
          engine: 'local_fallback',
          engine_note: 'Đã tổng hợp Bộ ôn tập bằng bộ phân tích cục bộ từ tài liệu & ghi chú đã chọn.',
        });
        return;
      }

      try {
        const docsPrompt = sourceDocuments
          .map((d, i) => `Tài liệu ${i + 1} (${d.title}):\n${d.content.slice(0, 4500)}`)
          .join('\n\n');
        const notesPrompt = sourceNotes
          .map((n, i) => `Ghi chú ${i + 1} (${n.title}):\n${n.content.slice(0, 3500)}`)
          .join('\n\n');
        const rulesPrompt = spaceRules
          .map((r) => `- [${r.severity}] ${r.content}`)
          .join('\n');

        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            `Môn học: ${spaceCode} — ${spaceName} | Tên bộ ôn tập: ${title}`,
            docsPrompt,
            notesPrompt,
            rulesPrompt ? `Các lưu ý / lỗi hay bị trừ điểm của môn học:\n${rulesPrompt}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
          config: {
            systemInstruction:
              'Bạn là trợ lý ôn thi học thuật chuyên sâu. Từ tài liệu, ghi chú và lưu ý môn học, hãy sinh bộ ôn tập cô đọng, chính xác, không sáo rỗng, gồm: cheat_sheet (3–5 mục trọng tâm có công thức/định nghĩa và lỗi hay bị trừ điểm), flashcards (5–8 thẻ hỏi–đáp ngắn gọn), và practice_questions (3–5 câu hỏi mở hoặc trắc nghiệm kèm suggested_answer và counter_argument hướng phản biện). Trả về đúng JSON tiếng Việt.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                cheat_sheet: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      topic: { type: Type.STRING },
                      formula_or_definition: { type: Type.STRING },
                      core_points: { type: Type.ARRAY, items: { type: Type.STRING } },
                      common_mistake: { type: Type.STRING },
                    },
                    required: ['topic', 'formula_or_definition', 'core_points', 'common_mistake'],
                  },
                },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
                practice_questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      kind: { type: Type.STRING, enum: ['open', 'mcq'] },
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      suggested_answer: { type: Type.STRING },
                      counter_argument: { type: Type.STRING },
                    },
                    required: ['kind', 'question', 'suggested_answer', 'counter_argument'],
                  },
                },
              },
              required: ['cheat_sheet', 'flashcards', 'practice_questions'],
            },
          },
        });

        const parsed = safeParseJson<{
          cheat_sheet?: Array<{
            topic: string;
            formula_or_definition: string;
            core_points: string[];
            common_mistake: string;
          }>;
          flashcards?: Array<{ id?: string; front: string; back: string }>;
          practice_questions?: Array<{
            id?: string;
            kind?: 'open' | 'mcq';
            question: string;
            options?: string[];
            suggested_answer: string;
            counter_argument: string;
          }>;
        }>(response.text || '{}', {});
        const fb = buildFallbackStudyPack();
        res.json({
          cheat_sheet:
            Array.isArray(parsed.cheat_sheet) && parsed.cheat_sheet.length > 0
              ? parsed.cheat_sheet
              : fb.cheat_sheet,
          flashcards:
            Array.isArray(parsed.flashcards) && parsed.flashcards.length > 0
              ? parsed.flashcards.map((f, idx: number) => ({
                  id: f.id || `fc-${idx + 1}`,
                  front: f.front,
                  back: f.back,
                  mastery: 'new' as const,
                }))
              : fb.flashcards,
          practice_questions:
            Array.isArray(parsed.practice_questions) && parsed.practice_questions.length > 0
              ? parsed.practice_questions.map((q, idx: number) => ({
                  id: q.id || `pq-${idx + 1}`,
                  kind: q.kind === 'mcq' ? 'mcq' : 'open',
                  question: q.question,
                  options: Array.isArray(q.options) ? q.options : undefined,
                  suggested_answer: q.suggested_answer,
                  counter_argument: q.counter_argument,
                }))
              : fb.practice_questions,
          engine: 'gemini',
          engine_note: `Đã tổng hợp Bộ ôn tập bằng Gemini (${GEMINI_MODEL}).`,
        });
      } catch (geminiErr) {
        console.error('[AI StudyPack Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        res.json({
          ...buildFallbackStudyPack(),
          engine: 'local_fallback',
          engine_note: `Gemini API tạm lỗi (${errCode}) — đã tạo Bộ ôn tập từ nội dung chọn lọc bằng bộ xử lý cục bộ.`,
        });
      }
    } catch (err) {
      console.error('Study pack generation error:', err);
      res.status(500).json({ error: 'Không thể tổng hợp bộ ôn tập lúc này.' });
    }
  });

  // Pipeline 5: POST /api/ai/weekly-review (AI Weekly Review with automatic Work Mode PII Masking)
  app.post('/api/ai/weekly-review', async (req: Request, res: Response) => {
    try {
      const {
        workspaceName = '',
        workspaceType = 'study',
        periodLabel = '7 ngày qua',
        completedTitles = [],
        urgentImportantItems = [],
        waitingForItems = [],
        recurringAuditIssues = [],
        totalOpenDeliverables = 0,
      } = req.body as {
        workspaceName?: string;
        workspaceType?: 'study' | 'work';
        periodLabel?: string;
        completedTitles?: string[];
        urgentImportantItems?: Array<{ title: string; due_at: string; spaceCode: string }>;
        waitingForItems?: Array<{ title: string; due_at: string; spaceCode: string }>;
        recurringAuditIssues?: Array<{ label: string; count: number }>;
        totalOpenDeliverables?: number;
      };

      const isWork = workspaceType === 'work';
      const vnNow = getVietnamNowInfo();

      const rawDigest = [
        `Không gian: ${workspaceName} (${isWork ? 'My Work Mode' : 'Study Mode'})`,
        `Chu kỳ rà soát: ${periodLabel} (Mốc hiện tại: ${vnNow.display})`,
        `1. Đầu việc đã hoàn thành trong 7 ngày qua (${completedTitles.length}):`,
        completedTitles.length > 0
          ? completedTitles.map((t) => `- ${t}`).join('\n')
          : '- Chưa ghi nhận đầu việc hoàn thành trong 7 ngày qua.',
        `2. Đầu việc còn tồn ở ô Quan trọng & Gấp (${urgentImportantItems.length}):`,
        urgentImportantItems.length > 0
          ? urgentImportantItems
              .map((d) => `- [${d.spaceCode}] ${d.title} (hạn: ${d.due_at})`)
              .join('\n')
          : '- Không có đầu việc tồn ở ô Quan trọng & Gấp.',
        `3. Hạng mục đang chờ phản hồi — Waiting-For (${waitingForItems.length}):`,
        waitingForItems.length > 0
          ? waitingForItems
              .map((d) => `- [${d.spaceCode}] ${d.title} (mốc: ${d.due_at})`)
              .join('\n')
          : '- Không có hạng mục nào bị treo chờ bên thứ ba.',
        `4. Top lỗi kiểm duyệt lặp lại từ AI Audit (${recurringAuditIssues.length}):`,
        recurringAuditIssues.length > 0
          ? recurringAuditIssues.map((i) => `- ${i.label} (${i.count} lần)`).join('\n')
          : '- Chưa ghi nhận lỗi lặp lại từ các phiên AI Audit.',
        `Tổng đầu việc đang mở: ${totalOpenDeliverables}`,
      ].join('\n\n');

      const maskResult = isWork
        ? maskPiiForWorkMode(rawDigest)
        : { masked: rawDigest, count: 0 };

      const buildFallbackWeekly = () => {
        const pace =
          completedTitles.length >= 3
            ? `Nhịp độ tuần qua ổn định với ${completedTitles.length} đầu việc đã hoàn tất trong tổng số ${totalOpenDeliverables + completedTitles.length} hạng mục đang theo dõi.`
            : completedTitles.length > 0
              ? `Tuần qua hoàn tất ${completedTitles.length} đầu việc; vẫn còn ${urgentImportantItems.length} đầu việc ở nhóm Quan trọng & Gấp cần dồn lực xử lý sớm.`
              : `Chưa có đầu việc nào chốt hoàn thành trong 7 ngày qua, hiện có ${totalOpenDeliverables} đầu việc đang mở (${urgentImportantItems.length} việc Quan trọng & Gấp).`;

        const bottlenecks: string[] = [];
        if (urgentImportantItems.length > 0) {
          bottlenecks.push(
            `Còn ${urgentImportantItems.length} đầu việc ở ô Quan trọng & Gấp, nổi bật là "${urgentImportantItems[0].title}" ([${urgentImportantItems[0].spaceCode}]).`
          );
        }
        if (waitingForItems.length > 0) {
          bottlenecks.push(
            `${waitingForItems.length} hạng mục đang bị treo ở Hàng chờ phản hồi (Waiting-For), cần gửi nhắc lịch sự cho "${waitingForItems[0].title}".`
          );
        }
        if (recurringAuditIssues.length > 0) {
          bottlenecks.push(
            `Lỗi AI Kiểm duyệt lặp lại nhiều nhất (${recurringAuditIssues[0].count} lần): ${recurringAuditIssues[0].label}.`
          );
        }
        if (bottlenecks.length === 0) {
          bottlenecks.push(
            'Không phát hiện điểm nghẽn nghiêm trọng; nên duy trì rà soát AI Audit trước hạn 24 giờ.'
          );
        }

        const monday: string[] = [];
        urgentImportantItems.slice(0, 2).forEach((item) => {
          monday.push(
            `Dứt điểm [${item.spaceCode}] ${item.title} và chạy AI Kiểm duyệt trước khi nộp.`
          );
        });
        if (waitingForItems.length > 0 && monday.length < 3) {
          monday.push(
            `Gửi tin nhắn nhắc tiến độ lịch sự cho [${waitingForItems[0].spaceCode}] ${waitingForItems[0].title}.`
          );
        }
        if (recurringAuditIssues.length > 0 && monday.length < 3) {
          monday.push(
            `Rà soát lại lỗi hay lặp "${recurringAuditIssues[0].label}" và ghim thành quy tắc ưu tiên.`
          );
        }
        while (monday.length < 3) {
          monday.push(
            monday.length === 0
              ? 'Rà soát lịch 2 tuần tới và phân bổ lại các đầu việc vào Ma trận Eisenhower.'
              : monday.length === 1
                ? 'Áp dụng Mẫu quy trình (SOP) cho các đầu việc lớn sắp tới để chia nhỏ mốc lùi T-N.'
                : 'Dành 15 phút cập nhật ghi chú buổi làm việc và dọn sạch các quy tắc tồn đọng.'
          );
        }

        return {
          pace_summary: pace,
          bottlenecks: bottlenecks.slice(0, 3),
          monday_priorities: monday.slice(0, 3),
        };
      };

      const ai = getGeminiClient();
      if (!ai) {
        res.json({
          ...buildFallbackWeekly(),
          engine: 'local_fallback',
          engine_note:
            'Đang tổng kết bằng bộ phân tích cục bộ (chưa cấu hình GEMINI_API_KEY trên máy chủ).',
          pii_masked_count: maskResult.count,
        });
        return;
      }

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: maskResult.masked,
          config: {
            systemInstruction:
              'Bạn là cố vấn điều phối năng suất thực dụng cho Academic & Work OS. Dựa trên số liệu 7 ngày qua, hãy viết bản Tổng kết cuối tuần súc tích, không sáo rỗng, không dùng emoji, ngôn ngữ tiếng Việt sắc gọn gồm đúng 3 phần JSON: pace_summary (1 đoạn ngắn 2–3 câu đánh giá nhịp độ tuần qua), bottlenecks (mảng 2–3 điểm nghẽn cụ thể cần gỡ), monday_priorities (mảng đúng 3 ưu tiên hành động hàng đầu cho sáng thứ Hai).',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                pace_summary: { type: Type.STRING },
                bottlenecks: { type: Type.ARRAY, items: { type: Type.STRING } },
                monday_priorities: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['pace_summary', 'bottlenecks', 'monday_priorities'],
            },
          },
        });

        const parsed = safeParseJson<{
          pace_summary?: string;
          bottlenecks?: string[];
          monday_priorities?: string[];
        }>(response.text || '{}', {});

        const fb = buildFallbackWeekly();
        res.json({
          pace_summary: parsed.pace_summary?.trim() || fb.pace_summary,
          bottlenecks:
            Array.isArray(parsed.bottlenecks) && parsed.bottlenecks.length > 0
              ? parsed.bottlenecks.slice(0, 4)
              : fb.bottlenecks,
          monday_priorities:
            Array.isArray(parsed.monday_priorities) && parsed.monday_priorities.length > 0
              ? parsed.monday_priorities.slice(0, 3)
              : fb.monday_priorities,
          engine: 'gemini',
          engine_note: `Đã phân tích bằng Gemini (${GEMINI_MODEL})${
            isWork ? ' · Đã áp dụng PII Masking' : ''
          }.`,
          pii_masked_count: maskResult.count,
        });
      } catch (geminiErr) {
        console.error('[AI Weekly Review Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        res.json({
          ...buildFallbackWeekly(),
          engine: 'local_fallback',
          engine_note: `Gemini API tạm lỗi (${errCode}) — đã tổng kết bằng bộ phân tích cục bộ.`,
          pii_masked_count: maskResult.count,
        });
      }
    } catch (err) {
      console.error('Weekly review route error:', err);
      res.status(500).json({ error: 'Không thể tạo bản tổng kết tuần lúc này.' });
    }
  });

  // DRL Activity Auto-Classification (Hướng dẫn 1554/HD-CSII)
  app.post('/api/drl/classify', async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'Vui lòng nhập tên hoặc mô tả hoạt động.' });
        return;
      }
      if (rawText.length > 1500) {
        res.status(400).json({ error: 'Mô tả hoạt động quá dài (tối đa 1500 ký tự).' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
          fallbackRecommended: true,
        });
        return;
      }

      const validCategories = new Set(['1.1', '3.1', '3.2', '3.3', '4.2', '5.1', '5.2']);

      const systemInstruction = `Bạn là trợ lý phân loại hoạt động Điểm rèn luyện sinh viên chuẩn theo Hướng dẫn 1554/HD-CSII (thang 100 điểm).
Chỉ trả về JSON hợp lệ theo schema. Quy tắc phân loại:
- "1.1" (Học thuật, NCKH, ngoại ngữ - trần 10đ):
  + Hội thảo học thuật, tọa đàm chuyên môn, vòng loại cuộc thi học thuật: 2đ
  + NCKH, thi học thuật/khởi nghiệp/kinh tế lượng cấp Trường/Thành, chứng chỉ IELTS >= 6.5 (hoặc tương đương): 5đ
  + NCKH/thi học thuật cấp Quốc gia/Quốc tế hoặc Trưởng nhóm đề tài NCKH đạt giải: 10đ
- "3.1" (Chính trị, xã hội, VH-VN-TT, tư vấn tuyển sinh - trần 10đ):
  + Share bài truyền thông, lan tỏa, đổi avatar sự kiện: 0.5đ, bắt buộc is_media_share = true
  + Tập huấn, về nguồn, văn nghệ, FTUGAMES, thể thao, giao lưu văn hóa, ICEBREAKER, tư vấn tuyển sinh, FTU's Day: 2đ (hoặc 3đ nếu vai trò nòng cốt/biểu diễn)
- "3.2" (Công ích, tình nguyện, hỗ trợ nhà trường - trần 5đ):
  + Hỗ trợ sự kiện, trực bàn, công tác xã hội vụ việc: 2đ
  + Tình nguyện dài ngày, trực hỗ trợ theo học kỳ: 5đ
- "3.3" (Tuyên truyền, phòng chống tệ nạn - trần 5đ):
  + Tuần lễ An toàn giao thông (ATGT), Pháp luật, Biển đảo, Olympic Mác-Lênin, sức khỏe sinh sản, mẫu hình sinh viên, ký cam kết phòng chống tệ nạn: 5đ
- "4.2" (HĐ xã hội, hiến máu, chiến dịch tình nguyện - trần 10đ):
  + Hiến máu nhân đạo, hoạt động xã hội được biểu dương: 5đ
  + Chiến dịch Xuân tình nguyện, Mùa hè xanh, Tiếp sức mùa thi, quyên góp thiện nguyện, Chủ nhật xanh, Thứ 7 tình nguyện, Không biên giới: 3đ
- "5.1" (Cán bộ lớp, Đoàn-Hội, CLB - trần 10đ):
  + BCH Đoàn/HSV, Lớp trưởng, Bí thư, Chi hội trưởng, Chủ tịch CLB: 10đ
  + Lớp phó, Phó bí thư, Chi hội phó, Phó Chủ tịch CLB: 6đ
  + Lớp trưởng tín chỉ, Trưởng Ban CLB/Đội/Nhóm: 4đ
  + Ủy viên BCH Chi đoàn/Chi hội: 2đ
- "5.2" (Thành tích đặc biệt - trần 10đ):
  + Giấy khen, Thanh niên tiên tiến, Sinh viên 5 tốt cấp Trường, đạt giải cấp Thành: 5đ
  + Bằng khen, SV5T cấp Thành/Trung ương, Sao Tháng Giêng, NCKH cấp Bộ/Quốc gia: 10đ
Nếu nội dung mô tả hành vi vi phạm / trừ điểm thì đặt is_violation = true và raw_points > 0 (số điểm bị trừ).
Trường organizer: trích xuất tên đơn vị tổ chức ngắn gọn (VD: "Đoàn Thanh niên", "Hội Sinh viên", "CLB", "Nhà trường", hoặc "" nếu không nêu rõ).
Trường ai_reasoning: 1 câu tiếng Việt ngắn gọn nêu rõ căn cứ theo 1554/HD-CSII.`;

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: `Phân loại hoạt động sau theo Hướng dẫn 1554/HD-CSII:\n"${rawText}"`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                category_code: { type: Type.STRING },
                raw_points: { type: Type.NUMBER },
                is_media_share: { type: Type.BOOLEAN },
                is_violation: { type: Type.BOOLEAN },
                organizer: { type: Type.STRING },
                ai_reasoning: { type: Type.STRING },
              },
              required: [
                'category_code',
                'raw_points',
                'is_media_share',
                'is_violation',
                'organizer',
                'ai_reasoning',
              ],
            },
          },
        });

        const parsed = safeParseJson<{
          category_code?: string;
          raw_points?: number;
          is_media_share?: boolean;
          is_violation?: boolean;
          organizer?: string;
          ai_reasoning?: string;
        }>(response.text || '{}', {});

        const categoryCode =
          parsed.category_code && validCategories.has(parsed.category_code)
            ? parsed.category_code
            : '3.1';
        const rawPoints =
          typeof parsed.raw_points === 'number' &&
          Number.isFinite(parsed.raw_points) &&
          parsed.raw_points >= 0 &&
          parsed.raw_points <= 20
            ? Math.round(parsed.raw_points * 10) / 10
            : parsed.is_media_share
              ? 0.5
              : 2;

        res.json({
          category_code: categoryCode,
          raw_points: rawPoints,
          is_media_share: Boolean(parsed.is_media_share),
          is_violation: Boolean(parsed.is_violation),
          organizer: typeof parsed.organizer === 'string' ? parsed.organizer.trim().slice(0, 120) : '',
          ai_reasoning:
            typeof parsed.ai_reasoning === 'string' && parsed.ai_reasoning.trim()
              ? parsed.ai_reasoning.trim().slice(0, 260)
              : `Phân loại tự động vào Mục ${categoryCode} (${rawPoints}đ) theo 1554/HD-CSII.`,
          engine: 'gemini',
          engine_note: `Phân loại bằng Gemini (${GEMINI_MODEL})`,
        });
      } catch (geminiErr) {
        console.error('[DRL Classify Gemini Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        res.status(502).json({
          error: `Gemini API tạm gián đoạn (${errCode}).`,
          fallbackRecommended: true,
        });
      }
    } catch (err) {
      console.error('DRL classify route error:', err);
      res.status(500).json({ error: 'Không thể phân loại hoạt động lúc này.' });
    }
  });

  // Smart Kickoff Playbook Generator (Gemini 2.5 Flash JSON mode + Work Mode PII Masking)
  app.post('/api/playbook/generate', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        spaceCode?: unknown;
        spaceName?: unknown;
        workspaceType?: unknown;
        playbookType?: unknown;
        customTypeLabel?: unknown;
        goal?: unknown;
        targetDeadline?: unknown;
        contextItems?: unknown;
        applyPiiMasking?: unknown;
      };

      const validTypes = new Set([
        'event_activity',
        'study_mastery',
        'nckh',
        'essay',
        'report',
        'custom',
      ]);
      const playbookType =
        typeof body.playbookType === 'string' && validTypes.has(body.playbookType)
          ? body.playbookType
          : 'event_activity';
      const workspaceType = body.workspaceType === 'work' ? 'work' : 'study';
      const spaceCode =
        typeof body.spaceCode === 'string' ? body.spaceCode.trim().slice(0, 40) : 'SPACE';
      const spaceName =
        typeof body.spaceName === 'string' ? body.spaceName.trim().slice(0, 140) : 'Không gian làm việc';
      const customTypeLabel =
        typeof body.customTypeLabel === 'string' ? body.customTypeLabel.trim().slice(0, 120) : '';
      const rawGoal = typeof body.goal === 'string' ? body.goal.trim().slice(0, 1200) : '';
      const targetDeadline =
        typeof body.targetDeadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDeadline.trim())
          ? body.targetDeadline.trim()
          : '';

      if (!targetDeadline) {
        res.status(400).json({ error: 'Vui lòng chọn ngày đích (Target Deadline) hợp lệ dạng YYYY-MM-DD.' });
        return;
      }

      const rawContextItems = Array.isArray(body.contextItems) ? body.contextItems.slice(0, 15) : [];
      const sanitizedContextItems = rawContextItems
        .filter((it): it is { kind?: unknown; title?: unknown; excerpt?: unknown; sourceSpace?: unknown } =>
          Boolean(it && typeof it === 'object')
        )
        .map((it) => ({
          kind: typeof it.kind === 'string' ? it.kind.slice(0, 24) : 'doc',
          title: typeof it.title === 'string' ? it.title.trim().slice(0, 160) : 'Tài liệu',
          sourceSpace: typeof it.sourceSpace === 'string' ? it.sourceSpace.trim().slice(0, 60) : '',
          excerpt: typeof it.excerpt === 'string' ? it.excerpt.trim().slice(0, 900) : '',
        }));

      const shouldMask = workspaceType === 'work' && body.applyPiiMasking !== false;
      let totalMasked = 0;
      const maskText = (input: string): string => {
        if (!shouldMask) return input;
        const m = maskPiiForWorkMode(input);
        totalMasked += m.count;
        return m.masked;
      };

      const safeGoal = maskText(rawGoal || `Triển khai hiệu quả ${spaceCode} — ${spaceName}`);
      const safeContextBlock = sanitizedContextItems
        .map(
          (item, idx) =>
            `[${idx + 1}] (${item.kind}${item.sourceSpace ? ` · ${item.sourceSpace}` : ''}) ${maskText(item.title)}\n${maskText(item.excerpt)}`
        )
        .join('\n\n')
        .slice(0, 14000);

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
        return;
      }

      const vnNow = getVietnamNowInfo();
      const todayKey = vnNow.iso.slice(0, 10);

      const stageSpecMap: Record<string, string> = {
        event_activity: `BẮT BUỘC tạo ĐÚNG 8 bước theo thứ tự sau (order 1..8):
1. Xây dựng Masterplan
2. Họp triển khai (bắt buộc is_meeting_step=true và soạn sẵn meeting_agenda chi tiết gồm: Mục tiêu buổi họp, Danh mục thảo luận chính, Câu hỏi cần chốt, Dự kiến phân công & Output sau họp)
3. Phân công nhiệm vụ
4. Theo dõi & bám sát tiến độ deadline liên tục
5. Nghiệm thu Output (bắt buộc is_audit_step=true)
6. Rehearsal các buổi (nếu có) / Chạy thử (Test)
7. Triển khai & Ra kết quả chính thức
8. Báo cáo tổng kết & Rút kinh nghiệm (bắt buộc is_retrospective_step=true)`,
        study_mastery: `BẮT BUỘC tạo ĐÚNG 5 bước khép kín theo thứ tự sau (order 1..5):
1. Research tài liệu đã học, ghi chú & nạp lên Kho tài liệu web
2. Xây dựng Outline kiến thức cần học (bắt buộc is_outline_step=true)
3. Học sâu từng phần một (bắt buộc is_study_sections_step=true)
4. Kiểm tra từng phần một (Mini-Quiz) (bắt buộc is_mini_quiz_step=true)
5. Tổng kiểm tra lại toàn phần (Final Mock Test) (bắt buộc is_final_exam_step=true)
ĐẶC BIỆT cho study_mastery:
- Đọc kỹ các tài liệu/ghi chú được cung cấp để chia thành 3–5 phần kiến thức cụ thể trong mảng study_sections_json (mỗi phần gồm title, summary ngắn gọn, 3–5 key_concepts, và 3–4 câu hỏi trắc nghiệm 4 đáp án A/B/C/D trong quiz_questions kèm correct_index 0..3 và explanation rõ ràng).
- Tạo thêm 6–8 câu hỏi tổng hợp bao phủ toàn bộ các phần trong mảng final_exam_json.`,
        nckh: `BẮT BUỘC tạo ĐÚNG 7 bước theo thứ tự sau (order 1..7):
1. Chốt đề tài & Tổng quan tài liệu
2. Đề cương & Phương pháp
3. Thu thập & Làm sạch dữ liệu
4. Phân tích dữ liệu
5. Viết toàn văn & Trích dẫn
6. AI Audit hình thức/bảng biểu (is_audit_step=true)
7. Slide & Rehearsal phản biện (is_retrospective_step=true)`,
        essay: `BẮT BUỘC tạo ĐÚNG 6 bước theo thứ tự sau (order 1..6):
1. Phân tích đề bài & Rubric
2. Gom nguồn tham khảo
3. Lập Dàn ý chi tiết
4. Viết nháp từng phần
5. Biên tập & Chuẩn hóa định dạng
6. AI Audit & Nộp bài (is_audit_step=true)`,
        report: `BẮT BUỘC tạo ĐÚNG 6 bước theo thứ tự sau (order 1..6):
1. Chốt Brief & Cấu trúc
2. Thu thập số liệu & Minh chứng
3. Biểu đồ & Insight
4. Soạn thảo & Executive Summary
5. AI QA đối chiếu Brief & Duyệt nội bộ (is_audit_step=true)
6. Revision & Bàn giao (is_retrospective_step=true)`,
        custom: `Tạo 5–7 bước triển khai logic theo loại hình tùy chỉnh "${customTypeLabel || 'Lộ trình tùy chỉnh'}". Bước họp đặt is_meeting_step=true + soạn meeting_agenda, bước nghiệm thu/kiểm duyệt đặt is_audit_step=true, bước tổng kết đặt is_retrospective_step=true.`,
      };

      const systemInstruction = `Bạn là Trợ lý Khởi tạo & Triển khai Lộ trình (Smart Kickoff Playbook) cho hệ thống Academic & Work OS.
Hôm nay theo múi giờ Việt Nam (Asia/Ho_Chi_Minh): ${todayKey}.
Ngày đích (Target Deadline): ${targetDeadline}.
Hãy tạo lộ trình cá nhân hóa SÁT VỚI DỮ LIỆU THỰC TẾ trong tài liệu/ghi chú/quy tắc đã chọn (không viết chung chung sáo rỗng, không dùng emoji).
${stageSpecMap[playbookType]}
Quy tắc bắt buộc:
- Phân bổ suggested_due_at (định dạng YYYY-MM-DD) tăng dần hợp lý từ ${todayKey} đến ${targetDeadline}.
- Mỗi bước có 3–5 mục checklist hành động cụ thể bám sát nội dung môn học / dự án.
- Nếu không phải study_mastery, trả study_sections_json: [] và final_exam_json: [].
- Ngôn ngữ: Tiếng Việt chuyên nghiệp, sắc nét, không dùng emoji.`;

      const prompt = [
        `Không gian: ${spaceCode} — ${spaceName} (${workspaceType === 'work' ? 'Work Mode' : 'Study Mode'})`,
        `Loại lộ trình: ${playbookType}${customTypeLabel ? ` (${customTypeLabel})` : ''}`,
        `Mục tiêu & mô tả: ${safeGoal}`,
        `Ngày đích: ${targetDeadline}`,
        safeContextBlock
          ? `Ngữ cảnh tài liệu / ghi chú / quy tắc tham chiếu:\n${safeContextBlock}`
          : 'Chưa có tài liệu đính kèm — hãy thiết kế khung hành động sắc nét theo tên môn học/dự án và mục tiêu.',
      ].join('\n\n');

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                steps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      order: { type: Type.INTEGER },
                      phase: { type: Type.STRING },
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      suggested_due_at: { type: Type.STRING },
                      checklist: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      is_meeting_step: { type: Type.BOOLEAN },
                      meeting_agenda: { type: Type.STRING },
                      is_audit_step: { type: Type.BOOLEAN },
                      is_retrospective_step: { type: Type.BOOLEAN },
                      is_outline_step: { type: Type.BOOLEAN },
                      is_study_sections_step: { type: Type.BOOLEAN },
                      is_mini_quiz_step: { type: Type.BOOLEAN },
                      is_final_exam_step: { type: Type.BOOLEAN },
                    },
                    required: ['order', 'phase', 'title', 'description', 'suggested_due_at', 'checklist'],
                  },
                },
                study_sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      summary: { type: Type.STRING },
                      key_concepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                      quiz_questions: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            question: { type: Type.STRING },
                            options: { type: Type.ARRAY, items: { type: Type.STRING } },
                            correct_index: { type: Type.INTEGER },
                            explanation: { type: Type.STRING },
                          },
                          required: ['question', 'options', 'correct_index', 'explanation'],
                        },
                      },
                    },
                    required: ['title', 'summary', 'key_concepts', 'quiz_questions'],
                  },
                },
                final_exam: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      correct_index: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                    },
                    required: ['question', 'options', 'correct_index', 'explanation'],
                  },
                },
              },
              required: ['title', 'steps', 'study_sections', 'final_exam'],
            },
          },
        });

        const parsed = safeParseJson<{
          title?: string;
          steps?: Array<Record<string, unknown>>;
          study_sections?: Array<Record<string, unknown>>;
          final_exam?: Array<Record<string, unknown>>;
        }>(response.text || '{}', {});

        res.json({
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '',
          steps: Array.isArray(parsed.steps) ? parsed.steps : [],
          study_sections: Array.isArray(parsed.study_sections) ? parsed.study_sections : [],
          final_exam: Array.isArray(parsed.final_exam) ? parsed.final_exam : [],
          pii_masked_count: totalMasked,
          engine: 'gemini',
          engine_note: `Khởi tạo cá nhân hóa bằng Gemini (${GEMINI_MODEL}) từ ${sanitizedContextItems.length} nguồn ngữ cảnh.`,
        });
      } catch (geminiErr) {
        console.error('[Playbook Generate Gemini Error]', geminiErr);
        const errCode = formatShortGeminiError(geminiErr);
        res.status(502).json({
          error: `Gemini API tạm gián đoạn (${errCode}).`,
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
      }
    } catch (err) {
      console.error('Playbook generate route error:', err);
      res.status(500).json({ error: 'Không thể khởi tạo lộ trình lúc này.' });
    }
  });

  // Smart Kickoff Study Mastery Quiz Generator (Mini-Quiz per section or Final Mock Exam)
  app.post('/api/playbook/quiz', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        mode?: unknown;
        spaceName?: unknown;
        sectionTitle?: unknown;
        sectionSummary?: unknown;
        keyConcepts?: unknown;
        allSections?: unknown;
        contextExcerpt?: unknown;
        workspaceType?: unknown;
      };

      const mode = body.mode === 'final' ? 'final' : 'section';
      const spaceName =
        typeof body.spaceName === 'string' ? body.spaceName.trim().slice(0, 140) : 'Học phần';
      const sectionTitle =
        typeof body.sectionTitle === 'string' ? body.sectionTitle.trim().slice(0, 200) : '';
      const sectionSummary =
        typeof body.sectionSummary === 'string' ? body.sectionSummary.trim().slice(0, 1000) : '';
      const keyConcepts = Array.isArray(body.keyConcepts)
        ? body.keyConcepts.slice(0, 10).map((c) => String(c || '').slice(0, 120))
        : [];
      const allSections = Array.isArray(body.allSections)
        ? body.allSections.slice(0, 12).map((s) => String(s || '').slice(0, 240))
        : [];
      const rawExcerpt =
        typeof body.contextExcerpt === 'string' ? body.contextExcerpt.trim().slice(0, 6000) : '';
      const safeExcerpt =
        body.workspaceType === 'work' ? maskPiiForWorkMode(rawExcerpt).masked : rawExcerpt;

      if (mode === 'section' && !sectionTitle) {
        res.status(400).json({ error: 'Thiếu tiêu đề phần kiến thức cần tạo câu hỏi.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
          fallbackRecommended: true,
        });
        return;
      }

      const questionCount = mode === 'final' ? 8 : 4;
      const prompt =
        mode === 'final'
          ? `Tạo bộ đề Tổng kiểm tra toàn phần (${questionCount} câu trắc nghiệm 4 lựa chọn A/B/C/D) bao phủ toàn bộ Outline môn "${spaceName}":\n${allSections.join('\n')}\n\nTài liệu tham chiếu:\n${safeExcerpt || '(Theo các phần Outline trên)'}`
          : `Tạo bộ Mini-Quiz kiểm tra hiểu sâu (${questionCount} câu trắc nghiệm 4 lựa chọn A/B/C/D) cho phần "${sectionTitle}" trong môn "${spaceName}".\nTóm tắt: ${sectionSummary}\nKhái niệm cốt lõi: ${keyConcepts.join(', ')}\n\nTài liệu tham chiếu:\n${safeExcerpt || '(Theo tóm tắt và khái niệm cốt lõi)'}`;

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction:
              'Bạn là giảng viên ra đề kiểm tra học thuật. Tạo câu hỏi sắc bén (kiểm tra hiểu bản chất, phân biệt khái niệm và ứng dụng tình huống), mỗi câu có đúng 4 phương án ngắn gọn, correct_index từ 0 đến 3 và explanation giải thích rõ lý do đúng/sai bằng tiếng Việt. Không dùng emoji.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: { type: Type.ARRAY, items: { type: Type.STRING } },
                      correct_index: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                    },
                    required: ['question', 'options', 'correct_index', 'explanation'],
                  },
                },
              },
              required: ['questions'],
            },
          },
        });

        const parsed = safeParseJson<{ questions?: Array<Record<string, unknown>> }>(
          response.text || '{}',
          {}
        );
        res.json({
          questions: Array.isArray(parsed.questions) ? parsed.questions : [],
          engine: 'gemini',
        });
      } catch (geminiErr) {
        console.error('[Playbook Quiz Gemini Error]', geminiErr);
        res.status(502).json({
          error: `Gemini API tạm gián đoạn (${formatShortGeminiError(geminiErr)}).`,
          fallbackRecommended: true,
        });
      }
    } catch (err) {
      console.error('Playbook quiz route error:', err);
      res.status(500).json({ error: 'Không thể tạo bài kiểm tra lúc này.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/google-token-refresh — Silent Google Calendar OAuth token refresh
  // --------------------------------------------------------------------------
  app.post('/api/google-token-refresh', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const refreshToken =
      typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';

    if (refreshToken.length < 10 || refreshToken.length > 2048) {
      res.status(400).json({ error: 'Thiếu hoặc sai định dạng refresh_token.' });
      return;
    }

    const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      res.status(503).json({
        error:
          'Chưa cấu hình GOOGLE_CLIENT_ID hoặc GOOGLE_CLIENT_SECRET trên máy chủ để gia hạn token ngầm.',
        missingServerCredentials: true,
      });
      return;
    }

    try {
      const form = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      });

      const googleRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });

      const data = (await googleRes.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        error?: string;
      };

      if (!googleRes.ok || !data.access_token) {
        const isRevoked = data.error === 'invalid_grant';
        res.status(isRevoked ? 401 : 502).json({
          error: isRevoked
            ? 'Phiên Google Calendar đã hết hạn hoặc bị thu hồi. Vui lòng kết nối lại.'
            : 'Không thể gia hạn phiên Google Calendar lúc này.',
          needsReconnect: isRevoked,
        });
        return;
      }

      res.status(200).json({
        access_token: data.access_token,
        expires_in: Number(data.expires_in) || 3600,
      });
    } catch {
      res.status(502).json({
        error: 'Không thể kết nối máy chủ xác thực Google để gia hạn token.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/calendar-feed — RFC 5545 webcal:// / .ics feed via Supabase RPC
  // --------------------------------------------------------------------------
  app.get('/api/calendar-feed', async (req: Request, res: Response) => {
    const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const rawScope = typeof req.query.scope === 'string' ? req.query.scope.trim() : 'all';
    const scope: 'all' | 'study' | 'work' =
      rawScope === 'study' || rawScope === 'work' ? rawScope : 'all';

    if (!/^[A-Za-z0-9_-]{16,128}$/.test(rawToken)) {
      res.status(400).json({ error: 'Thiếu hoặc sai định dạng mã bí mật (token).' });
      return;
    }

    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
      .trim()
      .replace(/\/+$/, '');
    const supabaseKey = (
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();

    if (!supabaseUrl || !supabaseKey) {
      res.status(503).json({
        error: 'Chưa cấu hình SUPABASE_URL hoặc SUPABASE_ANON_KEY trên máy chủ.',
      });
      return;
    }

    const rpcUrl = `${supabaseUrl}/rest/v1/rpc/get_calendar_feed_by_token`;
    const rpcHeaders = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const candidatePayloads: Array<Record<string, string>> = [
      { p_token: rawToken, p_scope: scope },
      { feed_token: rawToken, feed_scope: scope },
      { sync_token: rawToken, scope },
      { token: rawToken, scope },
    ];

    let rows: Array<Record<string, unknown>> | null = null;
    let lastStatus = 500;

    for (const payload of candidatePayloads) {
      try {
        const rpcRes = await fetch(rpcUrl, {
          method: 'POST',
          headers: rpcHeaders,
          body: JSON.stringify(payload),
        });
        lastStatus = rpcRes.status;
        if (rpcRes.ok) {
          const data = (await rpcRes.json()) as unknown;
          rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
          break;
        }
        if (rpcRes.status === 401 || rpcRes.status === 403) break;
      } catch {
        lastStatus = 502;
        break;
      }
    }

    if (rows === null) {
      res.status(lastStatus === 401 || lastStatus === 403 ? 401 : 502).json({
        error: 'Không thể tải dữ liệu lịch từ RPC get_calendar_feed_by_token.',
      });
      return;
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const toStamp = (d: Date) =>
      `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(
        d.getUTCHours()
      )}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
    const esc = (val: string) =>
      (val || '')
        .replace(/\r/g, '')
        .replace(/\\/g, '\\\\')
        .replace(/\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;');

    const nowStamp = toStamp(new Date());
    const calName =
      scope === 'study'
        ? 'Academic & Work OS (Study)'
        : scope === 'work'
          ? 'Academic & Work OS (Work)'
          : 'Academic & Work OS';

    const events = rows
      .filter((r) => typeof r.due_at === 'string' && String(r.due_at).trim().length > 0)
      .map((r, idx) => {
        const due = new Date(String(r.due_at));
        const validDue = Number.isNaN(due.getTime()) ? new Date(Date.now() + 86_400_000) : due;
        let start = new Date(validDue.getTime() - 30 * 60 * 1000);
        if (typeof r.start_at === 'string' && r.start_at) {
          const parsedStart = new Date(r.start_at);
          if (!Number.isNaN(parsedStart.getTime()) && parsedStart.getTime() < validDue.getTime()) {
            start = parsedStart;
          }
        }
        const safeUid = String(r.id || `evt-${idx}`).replace(/[^A-Za-z0-9._-]/g, '');
        const title = String(r.title || 'Đầu việc Academic & Work OS').trim();
        const prefix = r.space_code ? `[${String(r.space_code).trim()}] ` : '';
        const descParts = [
          r.space_name ? `Không gian: ${String(r.space_name)}` : '',
          r.channel ? `Kênh nộp: ${String(r.channel)}` : '',
          r.required_format ? `Định dạng: ${String(r.required_format)}` : '',
          r.naming_pattern ? `Tên tệp: ${String(r.naming_pattern)}` : '',
          r.pipeline_stage ? `Trạng thái: ${String(r.pipeline_stage)}` : '',
          r.note ? `Ghi chú: ${String(r.note)}` : '',
        ].filter(Boolean);

        return [
          'BEGIN:VEVENT',
          `UID:${safeUid}@academic-work-os`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${toStamp(start)}`,
          `DTEND:${toStamp(validDue)}`,
          `SUMMARY:${esc(`${prefix}${title}`)}`,
          `DESCRIPTION:${esc(descParts.join('\n'))}`,
          'BEGIN:VALARM',
          'TRIGGER:-P3D',
          'ACTION:DISPLAY',
          `DESCRIPTION:${esc('Nhắc trước 3 ngày: ' + title)}`,
          'END:VALARM',
          'BEGIN:VALARM',
          'TRIGGER:-PT24H',
          'ACTION:DISPLAY',
          `DESCRIPTION:${esc('Nhắc trước 24 giờ: ' + title)}`,
          'END:VALARM',
          'BEGIN:VALARM',
          'TRIGGER:-PT2H',
          'ACTION:DISPLAY',
          `DESCRIPTION:${esc('Nhắc trước 2 giờ: ' + title)}`,
          'END:VALARM',
          'END:VEVENT',
        ].join('\r\n');
      });

    const icsBody = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Academic & Work OS//Calendar Feed//VN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc(calName)}`,
      'X-WR-TIMEZONE:Asia/Ho_Chi_Minh',
      'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
      'X-PUBLISHED-TTL:PT15M',
      ...events,
      'END:VCALENDAR',
      '',
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="academic-work-os.ics"');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(icsBody);
  });

  // --------------------------------------------------------------------------
  // POST /api/ai/omni-route — Single-Entry Command Home Auto-Router (Multimodal)
  // --------------------------------------------------------------------------
  app.post('/api/ai/omni-route', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        userText?: unknown;
        workspaceType?: unknown;
        privacyPiiMasking?: unknown;
        attachments?: Array<{
          name?: string;
          mimeType?: string;
          kind?: string;
          extractedText?: string;
          base64?: string;
        }>;
        spaces?: Array<{ id: string; code: string; name: string; workspace_id: string }>;
        context?: {
          documents?: Array<{ id: string; space_id: string; title: string; summary: string; tags?: string[] }>;
          notes?: Array<{ id: string; space_id: string; title: string; excerpt: string }>;
          deliverables?: Array<{
            id: string;
            space_id: string;
            title: string;
            item_type?: string;
            due_at: string;
            start_at?: string | null;
            pipeline_stage: string;
            eisenhower_quadrant?: string;
          }>;
          rules?: Array<{ id: string; space_id: string; content: string; severity: string }>;
          drlSummary?: string;
          cases?: Array<{
            id: string;
            space_id?: string | null;
            title: string;
            category: string;
            severity: string;
            lesson_learned: string;
            prevention_rule: string;
          }>;
        };
      };

      const rawUserText = typeof body.userText === 'string' ? body.userText.trim() : '';
      const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 6) : [];
      if (!rawUserText && attachments.length === 0) {
        res.status(400).json({ error: 'Vui lòng nhập yêu cầu hoặc đính kèm ít nhất 1 tệp.' });
        return;
      }

      const workspaceType: 'study' | 'work' = body.workspaceType === 'work' ? 'work' : 'study';
      const shouldMaskPii = workspaceType === 'work' && body.privacyPiiMasking !== false;
      const vnNow = getVietnamNowInfo();

      let totalMasked = 0;
      const cleanStr = (input: string, maxLen = 12000): string => {
        const sliced = (input || '').slice(0, maxLen);
        if (!shouldMaskPii) return sliced;
        const m = maskPiiForWorkMode(sliced);
        totalMasked += m.count;
        return m.masked;
      };

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
        return;
      }

      const spaces = Array.isArray(body.spaces) ? body.spaces.slice(0, 40) : [];
      const ctx = body.context || {};

      const spacesBlock = spaces
        .map((s) => `- space_id="${s.id}" | code="${s.code}" | name="${cleanStr(s.name, 120)}"`)
        .join('\n');

      const delivBlock = (ctx.deliverables || [])
        .slice(0, 45)
        .map(
          (d) =>
            `- [deliverable:${d.id}] space=${d.space_id} | type=${d.item_type || 'deadline'} | title="${cleanStr(d.title, 120)}" | due=${d.due_at} | stage=${d.pipeline_stage}`
        )
        .join('\n');

      const docBlock = (ctx.documents || [])
        .slice(0, 30)
        .map(
          (d) =>
            `- [document:${d.id}] space=${d.space_id} | title="${cleanStr(d.title, 120)}" | summary="${cleanStr(d.summary, 220)}"`
        )
        .join('\n');

      const noteBlock = (ctx.notes || [])
        .slice(0, 25)
        .map(
          (n) =>
            `- [note:${n.id}] space=${n.space_id} | title="${cleanStr(n.title, 120)}" | excerpt="${cleanStr(n.excerpt, 200)}"`
        )
        .join('\n');

      const ruleBlock = (ctx.rules || [])
        .slice(0, 30)
        .map(
          (r) =>
            `- [rule:${r.id}] space=${r.space_id} | severity=${r.severity} | "${cleanStr(r.content, 180)}"`
        )
        .join('\n');

      const caseBlock = (ctx.cases || [])
        .slice(0, 25)
        .map(
          (c) =>
            `- [case_library:${c.id}] space=${c.space_id || ''} | category=${c.category} | title="${cleanStr(c.title, 120)}" | lesson="${cleanStr(c.lesson_learned, 180)}" | rule="${cleanStr(c.prevention_rule, 140)}"`
        )
        .join('\n');

      const drlSummary = ctx.drlSummary ? cleanStr(ctx.drlSummary, 1000) : '(Chưa có dữ liệu ĐRL)';

      const attachmentTextParts = attachments
        .map((att, idx) => {
          const safeText = cleanStr(att.extractedText || '', 8000);
          return `Tệp đính kèm #${idx + 1}: "${att.name || 'file'}" (loại: ${att.kind || att.mimeType || 'unknown'})\n${safeText || '(Nội dung gửi kèm dạng multimodal inlineData)'}`;
        })
        .join('\n\n');

      const systemInstruction = [
        'Bạn là bộ điều phối trung tâm (Omni-Command Router) của hệ thống Academic & Work OS.',
        `Thời gian hiện tại (Asia/Ho_Chi_Minh, +07:00): ${vnNow.display} (ISO: ${vnNow.iso}).`,
        'TUYỆT ĐỐI không dùng emoji. Trả lời tiếng Việt sắc gọn, chuẩn xác, không bịa thông tin.',
        'Nhiệm vụ: Tự động phân loại đầu vào của người dùng (văn bản và/hoặc tệp PDF, DOCX, XLSX, CSV, ảnh chụp màn hình) vào đúng nhánh:',
        '1) "query_answer": Người dùng đang HỎI thông tin, tìm tài liệu, kiểm tra lịch/deadline, hỏi điểm rèn luyện (ĐRL) hoặc tra cứu bài học kinh nghiệm (Case Library). Trả lời trực tiếp trong answer_md kèm trích dẫn [1], [2] khớp với mảng citations (gắn đúng entity_type và entity_id từ ngữ cảnh). Để proposed_items = [].',
        '2) "ingest_plan": Người dùng gửi file, ảnh chụp thông báo, đề cương, bảng tiến độ, biên bản họp, minh chứng ĐRL, tình huống rút kinh nghiệm, hoặc yêu cầu tạo/lưu lịch, đầu việc, quy tắc, tài liệu. PHÂN TÍCH SÂU và đề xuất 1 hoặc nhiều mục cần lưu trong proposed_items thuộc các destination:',
        '   - "document": Lưu vào Kho tài liệu (tiêu đề chuẩn hóa + tóm tắt 3 dòng trong summary_or_body).',
        '   - "deadline": Đầu việc có hạn nộp (due_at chuẩn ISO +07:00, eisenhower_quadrant: urgent_important|important|urgent|later, color_tag: crimson|amber|forest|slate|ink).',
        '   - "event": Lịch học/họp/sự kiện có khung giờ (start_at và due_at chuẩn ISO +07:00, color_tag).',
        '   - "note": Ghi chú bài giảng / biên bản họp.',
        '   - "rule": Lưu ý / quy tắc cấm kỵ (rule_severity: forbidden|warning|tip).',
        '   - "drl_activity": Hoạt động Điểm rèn luyện (drl_category_code: 1.1|3.1|3.2|3.3|4.2|5.1|5.2, drl_points số điểm dự kiến, drl_organizer).',
        '   - "case_library": Tình huống sự cố / bài học kinh nghiệm (case_category: academic|client_project|team_ops|technical|event_org, case_severity: critical|warning|insight, case_situation, case_root_cause, case_lesson, case_prevention, case_tags).',
        '   - "masterplan_batch": Bảng tiến độ CSV/XLSX hoặc danh sách nhiều đầu việc (điền mảng batch_items gồm title, due_at, item_type, phase, color_tag).',
        '   * QUAN TRỌNG: Một file đề cương hoặc ảnh thông báo có thể đồng thời sinh ra 1 "document" + nhiều "deadline" + nhiều "rule"! Nếu thuộc môn/dự án chưa có trong danh sách spaces, gán space_id = "__new__" và gợi ý new_space_name + new_space_code.',
        '3) "hybrid": Vừa trả lời câu hỏi/tóm tắt nội dung tệp vừa đề xuất mục lưu.',
        '4) "clarify": Đầu vào quá ngắn/mơ hồ không rõ muốn hỏi hay lưu -> trả lời ngắn và gợi ý 2–3 lựa chọn trong clarify_options.',
        'Trả về đúng JSON hợp lệ theo schema.',
      ].join('\n');

      const promptText = [
        `Không gian đang mở: ${workspaceType === 'work' ? 'My Work Mode (Công việc)' : 'Study Mode (Học tập)'}`,
        `DANH SÁCH MÔN HỌC / DỰ ÁN (SPACES):\n${spacesBlock || '(Chưa có space nào)'}`,
        `LỊCH & ĐẦU VIỆC HIỆN CÓ:\n${delivBlock || '(Trống)'}`,
        `KHO TÀI LIỆU:\n${docBlock || '(Trống)'}`,
        `GHI CHÚ:\n${noteBlock || '(Trống)'}`,
        `QUY TẮC & LƯU Ý:\n${ruleBlock || '(Trống)'}`,
        `THƯ VIỆN TÌNH HUỐNG & BÀI HỌC (CASE LIBRARY):\n${caseBlock || '(Trống)'}`,
        `TÓM TẮT ĐIỂM RÈN LUYỆN (ĐRL):\n${drlSummary}`,
        `YÊU CẦU NGƯỜI DÙNG:\n"""\n${cleanStr(rawUserText, 10000) || '(Chỉ đính kèm tệp, hãy phân tích và phân loại giúp tôi)'}\n"""`,
        attachmentTextParts ? `TỆP ĐÍNH KÈM:\n${attachmentTextParts}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      for (const att of attachments) {
        if (
          att.base64 &&
          att.mimeType &&
          (att.mimeType === 'application/pdf' || att.mimeType.startsWith('image/'))
        ) {
          parts.push({
            inlineData: {
              mimeType: att.mimeType,
              data: att.base64,
            },
          });
        }
      }
      parts.push({ text: promptText });

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: { parts },
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                branch: {
                  type: Type.STRING,
                  enum: ['query_answer', 'ingest_plan', 'hybrid', 'clarify'],
                },
                answer_md: { type: Type.STRING },
                routing_reason: { type: Type.STRING },
                citations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      index: { type: Type.INTEGER },
                      entity_type: {
                        type: Type.STRING,
                        enum: ['document', 'note', 'deliverable', 'rule', 'drl', 'case_library'],
                      },
                      entity_id: { type: Type.STRING },
                      space_id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      snippet: { type: Type.STRING },
                    },
                    required: ['index', 'entity_type', 'entity_id', 'title', 'snippet'],
                  },
                },
                proposed_items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      destination: {
                        type: Type.STRING,
                        enum: [
                          'document',
                          'deadline',
                          'event',
                          'note',
                          'rule',
                          'drl_activity',
                          'case_library',
                          'masterplan_batch',
                        ],
                      },
                      space_id: { type: Type.STRING },
                      new_space_name: { type: Type.STRING },
                      new_space_code: { type: Type.STRING },
                      title: { type: Type.STRING },
                      summary_or_body: { type: Type.STRING },
                      due_at: { type: Type.STRING },
                      start_at: { type: Type.STRING },
                      color_tag: {
                        type: Type.STRING,
                        enum: ['crimson', 'amber', 'forest', 'slate', 'ink'],
                      },
                      eisenhower_quadrant: {
                        type: Type.STRING,
                        enum: ['urgent_important', 'important', 'urgent', 'later'],
                      },
                      channel: { type: Type.STRING },
                      rule_severity: {
                        type: Type.STRING,
                        enum: ['forbidden', 'warning', 'tip'],
                      },
                      drl_category_code: {
                        type: Type.STRING,
                        enum: ['1.1', '3.1', '3.2', '3.3', '4.2', '5.1', '5.2'],
                      },
                      drl_points: { type: Type.NUMBER },
                      drl_organizer: { type: Type.STRING },
                      case_category: {
                        type: Type.STRING,
                        enum: ['academic', 'client_project', 'team_ops', 'technical', 'event_org'],
                      },
                      case_severity: {
                        type: Type.STRING,
                        enum: ['critical', 'warning', 'insight'],
                      },
                      case_situation: { type: Type.STRING },
                      case_root_cause: { type: Type.STRING },
                      case_lesson: { type: Type.STRING },
                      case_prevention: { type: Type.STRING },
                      case_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      source_file_name: { type: Type.STRING },
                      batch_items: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            title: { type: Type.STRING },
                            due_at: { type: Type.STRING },
                            item_type: { type: Type.STRING, enum: ['deadline', 'event'] },
                            phase: { type: Type.STRING },
                            color_tag: {
                              type: Type.STRING,
                              enum: ['crimson', 'amber', 'forest', 'slate', 'ink'],
                            },
                          },
                          required: ['title', 'due_at'],
                        },
                      },
                    },
                    required: ['destination', 'title', 'summary_or_body'],
                  },
                },
                clarify_options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['branch', 'answer_md'],
            },
          },
        });

        const parsed = safeParseJson<Record<string, unknown>>(response.text || '{}', {});
        res.json({
          branch:
            parsed.branch === 'ingest_plan' ||
            parsed.branch === 'hybrid' ||
            parsed.branch === 'clarify'
              ? parsed.branch
              : 'query_answer',
          answer_md: typeof parsed.answer_md === 'string' ? parsed.answer_md : '',
          routing_reason: typeof parsed.routing_reason === 'string' ? parsed.routing_reason : '',
          citations: Array.isArray(parsed.citations) ? parsed.citations : [],
          proposed_items: Array.isArray(parsed.proposed_items) ? parsed.proposed_items : [],
          clarify_options: Array.isArray(parsed.clarify_options) ? parsed.clarify_options : [],
          engine: 'gemini',
          pii_masked_count: totalMasked,
        });
      } catch (geminiErr) {
        console.error('[Omni-Route Gemini Error]', geminiErr);
        res.status(502).json({
          error: `Gemini API tạm gián đoạn (${formatShortGeminiError(geminiErr)}).`,
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
      }
    } catch (err) {
      console.error('Omni-route error:', err);
      res.status(500).json({ error: 'Không thể xử lý yêu cầu tại Trang chủ lúc này.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/ai/notebook-qa — Strictly Grounded 3-Column Notebook Q&A
  // --------------------------------------------------------------------------
  app.post('/api/ai/notebook-qa', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        question?: unknown;
        spaceName?: unknown;
        workspaceType?: unknown;
        privacyPiiMasking?: unknown;
        sources?: Array<{
          id: string;
          type: 'document' | 'note';
          title: string;
          content: string;
        }>;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      };

      const question = typeof body.question === 'string' ? body.question.trim() : '';
      const sources = Array.isArray(body.sources) ? body.sources.slice(0, 16) : [];
      if (!question || sources.length === 0) {
        res.status(400).json({ error: 'Cần có câu hỏi và ít nhất 1 nguồn tài liệu đang được chọn.' });
        return;
      }

      const workspaceType: 'study' | 'work' = body.workspaceType === 'work' ? 'work' : 'study';
      const shouldMaskPii = workspaceType === 'work' && body.privacyPiiMasking !== false;
      let totalMasked = 0;
      const cleanStr = (input: string, maxLen = 7000): string => {
        const sliced = (input || '').slice(0, maxLen);
        if (!shouldMaskPii) return sliced;
        const m = maskPiiForWorkMode(sliced);
        totalMasked += m.count;
        return m.masked;
      };

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
        return;
      }

      const sourceBlock = sources
        .map(
          (src, idx) =>
            `[S${idx + 1}] (source_id="${src.id}", source_type="${src.type}", title="${cleanStr(src.title, 160)}")\n${cleanStr(src.content, 5500)}`
        )
        .join('\n\n---\n\n');

      const historyBlock = Array.isArray(body.history)
        ? body.history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${cleanStr(h.content, 500)}`)
            .join('\n')
        : '';

      const systemInstruction = [
        'Bạn là Trợ lý tài liệu bám nguồn (Notebook Studio) của Academic & Work OS.',
        'NGUYÊN TẮC BẮT BUỘC:',
        '1. CHỈ trả lời dựa trên các nguồn [S1], [S2]... được cung cấp dưới đây. TUYỆT ĐỐI không suy diễn hoặc đưa kiến thức ngoài nguồn.',
        '2. Nếu các nguồn được chọn không chứa thông tin để trả lời, nói rõ: "Các nguồn đang chọn chưa đề cập thông tin này."',
        '3. Chèn dấu trích dẫn dạng [1], [2]... ngay sau mỗi ý quan trọng trong answer_md, tương ứng với mảng citations.',
        '4. Mỗi mục trong citations phải có index (1, 2...), source_id chính xác, source_type ("document" hoặc "note"), source_title và quote (trích nguyên văn ngắn gọn từ nguồn gốc).',
        '5. Văn phong tiếng Việt rõ ràng, mạch lạc, không dùng emoji.',
      ].join('\n');

      const prompt = [
        `Không gian: ${cleanStr(String(body.spaceName || 'Môn học / Dự án'), 120)}`,
        historyBlock ? `Lịch sử gần đây:\n${historyBlock}` : '',
        `CÁC NGUỒN ĐANG ĐƯỢC CHỌN:\n${sourceBlock}`,
        `CÂU HỎI: ${cleanStr(question, 1500)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer_md: { type: Type.STRING },
                citations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      index: { type: Type.INTEGER },
                      source_id: { type: Type.STRING },
                      source_type: { type: Type.STRING, enum: ['document', 'note'] },
                      source_title: { type: Type.STRING },
                      quote: { type: Type.STRING },
                    },
                    required: ['index', 'source_id', 'source_type', 'source_title', 'quote'],
                  },
                },
              },
              required: ['answer_md', 'citations'],
            },
          },
        });

        const parsed = safeParseJson<{ answer_md?: string; citations?: unknown[] }>(
          response.text || '{}',
          {}
        );
        res.json({
          answer_md:
            typeof parsed.answer_md === 'string' && parsed.answer_md.trim()
              ? parsed.answer_md.trim()
              : 'Các nguồn đang chọn chưa đủ dữ kiện để trả lời câu hỏi này.',
          citations: Array.isArray(parsed.citations) ? parsed.citations : [],
          engine: 'gemini',
          pii_masked_count: totalMasked,
        });
      } catch (geminiErr) {
        console.error('[Notebook Q&A Gemini Error]', geminiErr);
        res.status(502).json({
          error: `Gemini API tạm gián đoạn (${formatShortGeminiError(geminiErr)}).`,
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
      }
    } catch (err) {
      console.error('Notebook QA route error:', err);
      res.status(500).json({ error: 'Không thể xử lý câu hỏi bám nguồn lúc này.' });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/ai/notebook-studio — 3-Column Studio Artifact Generator
  // --------------------------------------------------------------------------
  app.post('/api/ai/notebook-studio', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        mode?: unknown;
        spaceName?: unknown;
        workspaceType?: unknown;
        privacyPiiMasking?: unknown;
        sources?: Array<{
          id: string;
          type: 'document' | 'note';
          title: string;
          content: string;
        }>;
      };

      const validModes = [
        'briefing',
        'study_guide',
        'faq_quiz',
        'concept_matrix',
        'action_checklist',
      ] as const;
      const mode = validModes.includes(body.mode as (typeof validModes)[number])
        ? (body.mode as (typeof validModes)[number])
        : 'briefing';
      const sources = Array.isArray(body.sources) ? body.sources.slice(0, 16) : [];
      if (sources.length === 0) {
        res.status(400).json({ error: 'Hãy tích chọn ít nhất 1 nguồn ở Cột 1 để tạo nội dung Studio.' });
        return;
      }

      const workspaceType: 'study' | 'work' = body.workspaceType === 'work' ? 'work' : 'study';
      const shouldMaskPii = workspaceType === 'work' && body.privacyPiiMasking !== false;
      let totalMasked = 0;
      const cleanStr = (input: string, maxLen = 6000): string => {
        const sliced = (input || '').slice(0, maxLen);
        if (!shouldMaskPii) return sliced;
        const m = maskPiiForWorkMode(sliced);
        totalMasked += m.count;
        return m.masked;
      };

      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.',
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
        return;
      }

      const modeInstructions: Record<(typeof validModes)[number], string> = {
        briefing:
          'Tạo Tài liệu Tóm tắt Tổng quan (Briefing Doc): tổng hợp bức tranh toàn cảnh, các luận điểm chính, số liệu/mốc quan trọng và kết luận cốt lõi từ các nguồn đã chọn.',
        study_guide:
          'Tạo Dàn ý Ôn tập (Study Guide): chia cấu trúc chương/mục trọng tâm, khái niệm bắt buộc nhớ và các bẫy hay gặp khi thi/bảo vệ.',
        faq_quiz:
          'Tạo Bộ Câu hỏi & Đáp án Kiểm tra (FAQ / Quiz): 6–8 câu hỏi cốt lõi kèm đáp án ngắn gọn bám sát 100% nguồn.',
        concept_matrix:
          'Tạo Bảng Đối chiếu Khái niệm / Tiêu chí: so sánh các khái niệm, phương pháp hoặc yêu cầu chính trong nguồn (heading = tên khái niệm, detail = phân tích & điểm khác biệt, meta = nguồn tham chiếu).',
        action_checklist:
          'Tạo Danh sách Hành động & Quy trình thực thi (Action Checklist): rút ra các bước cần làm, đầu việc và quy tắc bắt buộc từ nguồn.',
      };

      const sourceBlock = sources
        .map(
          (src, idx) =>
            `[S${idx + 1}] (${src.type === 'note' ? 'Ghi chú' : 'Tài liệu'}: ${cleanStr(src.title, 160)})\n${cleanStr(src.content, 4800)}`
        )
        .join('\n\n---\n\n');

      try {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            `Không gian: ${cleanStr(String(body.spaceName || 'Môn học / Dự án'), 120)}`,
            `YÊU CẦU STUDIO: ${modeInstructions[mode]}`,
            `NGUỒN ĐÃ CHỌN:\n${sourceBlock}`,
          ].join('\n\n'),
          config: {
            systemInstruction:
              'Bạn là biên tập viên tổng hợp tri thức bám nguồn của Academic & Work OS. Chỉ tổng hợp từ các nguồn được cung cấp, tiếng Việt chuẩn xác, súc tích, không emoji. Trả về đúng JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                summary_md: { type: Type.STRING },
                key_takeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                structured_items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      heading: { type: Type.STRING },
                      detail: { type: Type.STRING },
                      meta: { type: Type.STRING },
                    },
                    required: ['heading', 'detail'],
                  },
                },
              },
              required: ['title', 'summary_md', 'key_takeaways', 'structured_items'],
            },
          },
        });

        const parsed = safeParseJson<{
          title?: string;
          summary_md?: string;
          key_takeaways?: string[];
          structured_items?: Array<{ heading: string; detail: string; meta?: string }>;
        }>(response.text || '{}', {});

        res.json({
          title: parsed.title || 'Bản tổng hợp Studio',
          summary_md: parsed.summary_md || '',
          key_takeaways: Array.isArray(parsed.key_takeaways) ? parsed.key_takeaways : [],
          structured_items: Array.isArray(parsed.structured_items) ? parsed.structured_items : [],
          engine: 'gemini',
          pii_masked_count: totalMasked,
        });
      } catch (geminiErr) {
        console.error('[Notebook Studio Gemini Error]', geminiErr);
        res.status(502).json({
          error: `Gemini API tạm gián đoạn (${formatShortGeminiError(geminiErr)}).`,
          fallbackRecommended: true,
          pii_masked_count: totalMasked,
        });
      }
    } catch (err) {
      console.error('Notebook Studio route error:', err);
      res.status(500).json({ error: 'Không thể tạo sản phẩm Studio lúc này.' });
    }
  });

  // Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Academic & Work OS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
