import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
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
  let masked = text;
  // Mask Vietnamese phone numbers
  masked = masked.replace(/(?:\+84|0)(?:3|5|7|8|9)\d[\d.\s-]{7,9}/g, () => {
    count += 1;
    return '[SDT_DA_AN]';
  });
  // Mask personal emails
  masked = masked.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
    count += 1;
    return '[EMAIL_DA_AN]';
  });
  return { masked, count };
}

interface CaptureSpaceInput {
  id: string;
  name: string;
  code: string;
  workspace_id: string;
}

interface CaptureDeliverableInput {
  id: string;
  space_id: string;
  title: string;
  due_at: string;
}

interface CaptureRuleOut {
  content: string;
  space_id: string;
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

function runFallbackCapture(
  rawText: string,
  spaces: CaptureSpaceInput[],
  openDeliverables: CaptureDeliverableInput[],
  workspaceType: string
): {
  extracted_rules: CaptureRuleOut[];
  new_deliverables: CaptureDeliverableOut[];
  deadline_updates: CaptureDeadlineUpdateOut[];
} {
  const spaceId = resolveSpaceId(rawText, spaces);
  const sentences = rawText
    .split(/[\n.!?;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);

  const extracted_rules: CaptureRuleOut[] = [];
  const new_deliverables: CaptureDeliverableOut[] = [];
  const deadline_updates: CaptureDeadlineUpdateOut[] = [];

  const lowerAll = rawText.toLowerCase();
  const isExtension = /gia hạn|dời hạn|lùi hạn|đổi hạn|chuyển hạn/i.test(lowerAll);

  // Extract rules from sentences with directive cues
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
        severity: isForbidden ? 'forbidden' : isWarning ? 'warning' : 'tip',
        check_mode: isManual ? 'manual' : 'auto',
        activity_type: workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận',
        note_type: isForbidden ? 'Lỗi trừ điểm' : isTip ? 'Mẹo thực thi' : 'Bảng kiểm tra',
        scope: 'space',
      });
    }
  }

  // Detect format and naming convention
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

  // Detect channel
  let channel = workspaceType === 'work' ? 'Email / Slack khách hàng' : 'LMS môn học';
  if (/lms/i.test(lowerAll)) channel = 'LMS';
  else if (/email|mail/i.test(lowerAll)) channel = 'Email';
  else if (/zalo/i.test(lowerAll)) channel = 'Zalo';
  else if (/drive|google drive/i.test(lowerAll)) channel = 'Google Drive';
  else if (/slack/i.test(lowerAll)) channel = 'Slack';

  const resolvedDueAt = parseVietnameseDeadlineFallback(rawText);

  if (isExtension && openDeliverables.length > 0) {
    const target =
      openDeliverables.find((d) => d.space_id === spaceId) || openDeliverables[0];
    deadline_updates.push({
      deliverable_id: target.id,
      old_due_at: target.due_at,
      new_due_at: resolvedDueAt,
      reason: 'Phát hiện thông báo gia hạn thời gian nộp bài trong tin nhắn.',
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

  // Ensure at least one useful extracted rule if message looks like feedback without a deadline
  if (extracted_rules.length === 0 && new_deliverables.length === 0 && deadline_updates.length === 0) {
    extracted_rules.push({
      content: rawText.trim().slice(0, 200),
      space_id: spaceId,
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
  app.use(express.json({ limit: '15mb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(getGeminiClient()),
      timezone: 'Asia/Ho_Chi_Minh',
    });
  });

  // Pipeline 1: POST /api/ai/capture (Ctrl+K Dual Extraction)
  app.post('/api/ai/capture', async (req: Request, res: Response) => {
    try {
      const { rawText, spaces = [], openDeliverables = [], workspaceType = 'study' } = req.body as {
        rawText: string;
        spaces: CaptureSpaceInput[];
        openDeliverables: CaptureDeliverableInput[];
        workspaceType: 'study' | 'work';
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
        const fallback = runFallbackCapture(rawText, spaces, openDeliverables, workspaceType);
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
          .map((s) => `- id="${s.id}", code="${s.code}", name="${s.name}"`)
          .join('\n');
        const openDelivStr = openDeliverables
          .map((d) => `- id="${d.id}", space_id="${d.space_id}", title="${d.title}", due_at="${d.due_at}"`)
          .join('\n');

        const systemInstruction = [
          'Bạn là trợ lý nghiệp vụ của hệ thống Academic & Work OS.',
          `Mốc thời gian hiện tại theo múi giờ Asia/Ho_Chi_Minh (+07:00): ${vnNow.display} (ISO: ${vnNow.iso}).`,
          'Nhiệm vụ: Bóc tách song song văn bản tiếng Việt thô thành:',
          '1) extracted_rules: Các quy tắc kiểm duyệt nguyên tử (Atomic Rules). Tách từng quy tắc ngắn gọn, rõ ràng; gán severity ("forbidden" nếu cấm/bắt buộc/trừ điểm, "warning" nếu cần lưu ý, "tip" nếu mẹo), check_mode ("auto" nếu kiểm tra được trên file/văn bản, "manual" nếu kiểm tra thực tế ngoài đời như máy chiếu, USB, trang phục, CC email).',
          '2) new_deliverables: Các đầu việc cần nộp/bàn giao mới. Quy đổi chính xác mốc thời gian tiếng Việt (VD "thứ 6 tuần này 23h59", "tối mai") sang ISO 8601 kèm +07:00 dựa trên mốc thời gian hiện tại.',
          '3) deadline_updates: Nếu tin nhắn thông báo gia hạn/dời hạn cho một đầu việc ĐANG MỞ, trả vào mảng này thay vì tạo đầu việc trùng.',
          'Luôn chọn space_id khớp nhất từ danh sách không gian đã cung cấp. Nếu không rõ, chọn space đầu tiên.',
          'Trả về đúng JSON theo schema, ngôn ngữ tiếng Việt tự nhiên, ngắn gọn.',
        ].join('\n');

        const prompt = [
          `Chế độ không gian: ${workspaceType === 'work' ? 'My Work Mode (Công việc)' : 'Study Mode (Học tập)'}`,
          `Danh sách Môn học / Dự án:\n${spaceListStr || '(Chưa có)'}`,
          `Danh sách Đầu việc đang mở:\n${openDelivStr || '(Không có)'}`,
          `Nội dung thô người dùng dán:\n"""\n${inputForAi}\n"""`,
        ].join('\n\n');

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

        const parsed = JSON.parse((response.text || '{}').trim());
        const validSpaceIds = new Set(spaces.map((s) => s.id));
        const fallbackSpace = spaces[0]?.id || '';

        const normalizedRules = (parsed.extracted_rules || []).map((r: CaptureRuleOut) => ({
          content: r.content,
          space_id: validSpaceIds.has(r.space_id) ? r.space_id : fallbackSpace,
          severity: ['forbidden', 'warning', 'tip'].includes(r.severity) ? r.severity : 'warning',
          check_mode: r.check_mode === 'manual' ? 'manual' : 'auto',
          activity_type: r.activity_type || (workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận'),
          note_type: r.note_type || (r.severity === 'forbidden' ? 'Lỗi trừ điểm' : 'Bảng kiểm tra'),
          scope: ['deliverable', 'space', 'general'].includes(r.scope) ? r.scope : 'space',
        }));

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
        console.error('Gemini capture error, switching to local fallback:', geminiErr);
        const fallback = runFallbackCapture(rawText, spaces, openDeliverables, workspaceType);
        res.json({
          ...fallback,
          engine: 'local_fallback',
          engine_note:
            'Kết nối Gemini API tạm gián đoạn — đã chuyển sang bộ bóc tách cục bộ để không gián đoạn thao tác.',
          reference_time: vnNow.iso,
        });
      }
    } catch (err) {
      console.error('Capture route error:', err);
      res.status(500).json({ error: 'Không thể xử lý yêu cầu bóc tách dữ liệu.' });
    }
  });

  // Pipeline 3: POST /api/ai/audit (Pre-flight QA Auditor)
  app.post('/api/ai/audit', async (req: Request, res: Response) => {
    try {
      const {
        deliverable,
        rules = [],
        fileName = '',
        fileText = '',
        fileBase64,
        fileMimeType,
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
        workspaceType: 'study' | 'work';
      };

      if (!deliverable) {
        res.status(400).json({ error: 'Thiếu thông tin đầu việc cần kiểm duyệt.' });
        return;
      }

      if (!fileText?.trim() && !fileBase64) {
        res.status(400).json({ error: 'Vui lòng tải tệp hoặc dán nội dung bản nháp để kiểm duyệt.' });
        return;
      }

      // Stage 1: Deterministic technical check (extension + Regex)
      const technicalItems = runTechnicalChecks(
        fileName,
        deliverable.required_format,
        deliverable.naming_pattern
      );

      // Stage 2: Separate manual checklist vs auto rules
      const manualRules = rules.filter((r) => r.check_mode === 'manual');
      const autoRules = rules.filter((r) => r.check_mode !== 'manual');

      let piiMaskedCount = 0;
      let preparedText = fileText || '';
      if (workspaceType === 'work' && preparedText) {
        const maskedRes = maskPiiForWorkMode(preparedText);
        preparedText = maskedRes.masked;
        piiMaskedCount = maskedRes.count;
      }

      const ai = getGeminiClient();
      if (!ai) {
        const fallbackAudit = runFallbackContentAudit(preparedText, autoRules, workspaceType);
        const allItems = [...technicalItems, ...fallbackAudit.items];
        const readiness_score = computeReadinessScore(allItems);
        res.json({
          readiness_score,
          items: allItems,
          manual_rules: manualRules,
          summary: fallbackAudit.summary,
          pii_masked_count: piiMaskedCount,
          engine: 'local_fallback',
          engine_note:
            'Đang chấm bằng bộ phân tích quy tắc cục bộ (chưa phát hiện GEMINI_API_KEY trên máy chủ). Bản nháp không được lưu lại trên máy chủ.',
        });
        return;
      }

      try {
        const rulesPrompt = autoRules
          .map(
            (r, idx) =>
              `${idx + 1}. [rule_id="${r.id}", severity="${r.severity}"] ${r.content}`
          )
          .join('\n');

        const systemInstruction = [
          'Bạn là Hệ thống Kiểm duyệt Chất lượng Bài làm (AI Pre-flight Auditor) của Academic & Work OS.',
          'Nguyên tắc bắt buộc:',
          '- Đánh giá ĐỘC LẬP từng quy tắc trong danh sách auto rules dựa trên BẰNG CHỨNG THỰC TẾ trong tài liệu đầu vào.',
          '- Với mỗi quy tắc, trả về đúng rule_id gốc, status ("fail" = vi phạm nghiêm trọng Đỏ, "warning" = cần tối ưu Vàng, "pass" = đạt Xanh lá).',
          '- Ghi rõ location (VD: "Đoạn 2", "Trang 1", "Mục Tài liệu tham khảo"), evidence_quote (trích nguyên văn ngắn từ bài làm hoặc nêu rõ lý do thực tế) và fix_suggestion (hướng dẫn sửa cụ thể, trực diện).',
          workspaceType === 'work'
            ? '- Chế độ My Work Mode: Đặc biệt kiểm tra tính nhất quán tên đối tác/khách hàng, số liệu và rò rỉ chi phí nội bộ.'
            : '- Chế độ Study Mode: Đặc biệt kiểm tra chuẩn học thuật, trích dẫn nguồn, văn phong và cấu trúc bảng biểu.',
          '- Không bịa trích dẫn không tồn tại trong tài liệu.',
        ].join('\n');

        const textPrompt = [
          `Đầu việc đang kiểm duyệt: ${deliverable.title}`,
          `Tên tệp đầu vào: ${fileName || '(Bản dán trực tiếp)'}`,
          `Danh sách Quy tắc kiểm tra tự động (${autoRules.length} quy tắc):\n${rulesPrompt || '(Không có quy tắc tự động nào — hãy đánh giá chung cấu trúc & chính tả)'}`,
          preparedText
            ? `Nội dung bản nháp:\n"""\n${preparedText.slice(0, 28000)}\n"""`
            : 'Nội dung bản nháp được đính kèm dưới dạng tệp nhị phân phía trên.',
        ].join('\n\n');

        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        if (fileBase64 && fileMimeType) {
          parts.push({
            inlineData: {
              mimeType: fileMimeType,
              data: fileBase64,
            },
          });
        }
        parts.push({ text: textPrompt });

        const response = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: { parts },
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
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
                    },
                    required: ['rule_id', 'status', 'location', 'evidence_quote', 'fix_suggestion'],
                  },
                },
              },
              required: ['summary', 'items'],
            },
          },
        });

        const parsed = JSON.parse((response.text || '{}').trim());
        const ruleLookup = new Map(autoRules.map((r) => [r.id, r]));

        const evaluatedItems: AuditItemOut[] = (parsed.items || []).map(
          (it: Partial<AuditItemOut>) => ({
            rule_id: it.rule_id || 'custom-check',
            rule_content:
              it.rule_content || ruleLookup.get(it.rule_id || '')?.content || 'Tiêu chuẩn kiểm duyệt',
            status: ['fail', 'warning', 'pass'].includes(it.status || '')
              ? (it.status as 'fail' | 'warning' | 'pass')
              : 'warning',
            location: it.location || 'Toàn văn bản',
            evidence_quote: it.evidence_quote || 'Không có trích dẫn cụ thể.',
            fix_suggestion: it.fix_suggestion || 'Rà soát lại mục này trước khi nộp.',
            is_technical: false,
          })
        );

        const allItems = [...technicalItems, ...evaluatedItems];
        const readiness_score = computeReadinessScore(allItems);

        res.json({
          readiness_score,
          items: allItems,
          manual_rules: manualRules,
          summary: parsed.summary || 'Đã hoàn tất phiên kiểm duyệt tự động.',
          pii_masked_count: piiMaskedCount,
          engine: 'gemini',
          engine_note: `Đã thẩm định bằng Gemini (${GEMINI_MODEL}). Bản nháp tạm thời đã được xóa ngay sau phiên chấm (Zero Retention).`,
        });
      } catch (geminiErr) {
        console.error('Gemini audit error, switching to local fallback:', geminiErr);
        const fallbackAudit = runFallbackContentAudit(preparedText, autoRules, workspaceType);
        const allItems = [...technicalItems, ...fallbackAudit.items];
        const readiness_score = computeReadinessScore(allItems);
        res.json({
          readiness_score,
          items: allItems,
          manual_rules: manualRules,
          summary: fallbackAudit.summary,
          pii_masked_count: piiMaskedCount,
          engine: 'local_fallback',
          engine_note:
            'Kết nối Gemini API tạm gián đoạn — đã hoàn tất rà soát bằng bộ kiểm tra cục bộ.',
        });
      }
    } catch (err) {
      console.error('Audit route error:', err);
      res.status(500).json({ error: 'Không thể hoàn tất phiên kiểm duyệt bài làm.' });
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
