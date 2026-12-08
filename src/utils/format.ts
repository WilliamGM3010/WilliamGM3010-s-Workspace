import type { AuditStatus, PipelineStage, RuleSeverity, WorkspaceType } from '../types/schema';

export function normalizeVietnamese(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/y/g, 'i')
    .trim();
}

export function formatVnDateTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatVnDateShort(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function toDatetimeLocalValue(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function fromDatetimeLocalValue(val: string): string {
  if (!val) return new Date().toISOString();
  return val.length === 16 ? `${val}:00+07:00` : `${val}+07:00`;
}

export function getDeadlineUrgency(
  iso: string,
  isCompleted: boolean
): { label: string; tone: 'muted' | 'warning' | 'error' | 'pass' } {
  if (isCompleted) {
    return { label: 'Đã hoàn tất', tone: 'pass' };
  }
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return { label: 'Chưa rõ hạn', tone: 'muted' };
  const diffMs = target - Date.now();
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.abs(Math.floor(diffMs / (1000 * 60 * 60 * 24))));
    return { label: `Quá hạn ${overdueDays} ngày`, tone: 'error' };
  }
  if (diffHours <= 24) {
    return { label: `Còn ${Math.max(1, diffHours)} giờ`, tone: 'error' };
  }
  if (diffDays <= 3) {
    return { label: `Còn ${diffDays} ngày`, tone: 'warning' };
  }
  return { label: `Còn ${diffDays} ngày`, tone: 'muted' };
}

export function isDeliverableDone(stage: string): boolean {
  return stage === 'Đã hoàn thành nộp bài' || stage === 'Đã nghiệm thu (Approved)';
}

export function getPipelineStages(workspaceType: WorkspaceType): PipelineStage[] {
  if (workspaceType === 'work') {
    return [
      'Dự thảo (Draft)',
      'Đã qua AI QA',
      'Kiểm duyệt nội bộ',
      'Đã gửi đối tác',
      'Đang sửa đổi (Revision)',
      'Đã nghiệm thu (Approved)',
    ];
  }
  return [
    'Chưa bắt đầu',
    'Đang soạn thảo',
    'Đã qua AI Audit',
    'Đã hoàn thành nộp bài',
  ];
}

export function getSeverityMeta(severity: RuleSeverity): {
  label: string;
  textClass: string;
} {
  switch (severity) {
    case 'forbidden':
      return { label: 'Cấm kỵ', textClass: 'text-[#B42318] font-semibold' };
    case 'warning':
      return { label: 'Cảnh báo', textClass: 'text-[#B54708] font-medium' };
    case 'tip':
      return { label: 'Mẹo hay', textClass: 'text-[#166534] font-medium' };
  }
}

export function getAuditStatusMeta(status: AuditStatus): {
  label: string;
  textClass: string;
  surfaceClass: string;
} {
  switch (status) {
    case 'fail':
      return {
        label: 'Vi phạm nghiêm trọng',
        textClass: 'text-[#B42318]',
        surfaceClass: 'bg-[#FEF3F2]',
      };
    case 'warning':
      return {
        label: 'Cảnh báo cần tối ưu',
        textClass: 'text-[#B54708]',
        surfaceClass: 'bg-[#FFFAEB]',
      };
    case 'pass':
      return {
        label: 'Đạt yêu cầu',
        textClass: 'text-[#166534]',
        surfaceClass: 'bg-[#F0FDF4]',
      };
  }
}

export function extractMatchSnippet(content: string, query: string): string | null {
  const q = query.trim();
  if (!q || !content) return null;
  const normContent = normalizeVietnamese(content);
  const terms = normalizeVietnamese(q)
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (terms.length === 0) return null;

  let matchIndex = normContent.indexOf(normalizeVietnamese(q));
  if (matchIndex === -1) {
    for (const term of terms) {
      const idx = normContent.indexOf(term);
      if (idx !== -1) {
        matchIndex = idx;
        break;
      }
    }
  }
  if (matchIndex === -1) return null;

  const start = Math.max(0, matchIndex - 50);
  const end = Math.min(content.length, matchIndex + 150);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < content.length ? '...' : '';
  return `${prefix}${content.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

/**
 * Splits a snippet into matched/unmatched spans using accent-insensitive matching
 * so Vietnamese queries like "thi cuối kì" cleanly highlight "thi cuối kỳ".
 */
export function highlightMatchedSegments(text: string, query: string): HighlightSegment[] {
  const cleanText = text || '';
  const terms = normalizeVietnamese(query)
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (!cleanText || terms.length === 0) {
    return [{ text: cleanText, matched: false }];
  }

  // Build normalized-char -> original-index map (1-to-1 per char after NFD strip)
  const normChars: string[] = [];
  const origIndices: number[] = [];
  for (let i = 0; i < cleanText.length; i++) {
    const normChar = normalizeVietnamese(cleanText[i]);
    for (let j = 0; j < normChar.length; j++) {
      normChars.push(normChar[j]);
      origIndices.push(i);
    }
  }
  const normStr = normChars.join('');
  const mask = new Array<boolean>(cleanText.length).fill(false);

  for (const term of terms) {
    let pos = normStr.indexOf(term);
    while (pos !== -1) {
      const startOrig = origIndices[pos];
      const endOrig = origIndices[Math.min(pos + term.length - 1, origIndices.length - 1)];
      for (let k = startOrig; k <= endOrig; k++) {
        mask[k] = true;
      }
      pos = normStr.indexOf(term, pos + term.length);
    }
  }

  const segments: HighlightSegment[] = [];
  let buf = '';
  let currState = mask[0] || false;

  for (let i = 0; i < cleanText.length; i++) {
    const isMatch = mask[i];
    if (isMatch !== currState && buf.length > 0) {
      segments.push({ text: buf, matched: currState });
      buf = '';
      currState = isMatch;
    }
    buf += cleanText[i];
  }
  if (buf.length > 0) {
    segments.push({ text: buf, matched: currState });
  }

  return segments;
}

export function getMultiStageReminder(
  dueAtIso: string,
  isCompleted: boolean
): { label: string; tone: 'error' | 'warning' | 'muted' | 'pass' } {
  if (isCompleted) {
    return { label: 'Đã hoàn tất bàn giao', tone: 'pass' };
  }
  const target = new Date(dueAtIso).getTime();
  if (Number.isNaN(target)) {
    return { label: 'Chưa thiết lập hạn', tone: 'muted' };
  }
  const diffHours = (target - Date.now()) / (1000 * 60 * 60);
  if (diffHours <= 0) {
    return { label: 'Quá hạn: Cần rà soát & nộp ngay', tone: 'error' };
  }
  if (diffHours <= 2) {
    return { label: 'Còn 2h: Rà soát & Nộp', tone: 'error' };
  }
  if (diffHours <= 24) {
    return { label: 'Còn 24h: Chạy AI Audit', tone: 'warning' };
  }
  if (diffHours <= 72) {
    return { label: 'Còn 3 ngày: Hoàn thiện khung', tone: 'warning' };
  }
  return { label: '3 mốc nhắc sẵn sàng (3 ngày · 24h · 2h)', tone: 'muted' };
}

export function formatSecondsMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function toIcsUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function escapeIcsText(val: string): string {
  return (val || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function buildDeliverableIcs(
  items: Array<{
    id: string;
    title: string;
    due_at: string;
    channel: string;
    required_format?: string;
    naming_pattern?: string;
    spaceCode?: string;
    spaceName?: string;
  }>
): string {
  const nowStamp = toIcsUtcStamp(new Date());
  const events = items.map((d) => {
    const due = new Date(d.due_at);
    const validDue = Number.isNaN(due.getTime()) ? new Date(Date.now() + 86400000) : due;
    const start = new Date(validDue.getTime() - 30 * 60 * 1000);
    const summary = `[${d.spaceCode || 'OS'}] ${d.title}`;
    const descParts = [
      d.spaceName ? `Không gian: ${d.spaceName}` : '',
      `Kênh nộp: ${d.channel}`,
      d.required_format ? `Định dạng: ${d.required_format}` : '',
      d.naming_pattern ? `Regex tên tệp: ${d.naming_pattern}` : '',
    ].filter(Boolean);

    return [
      'BEGIN:VEVENT',
      `UID:${d.id}@academic-work-os`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${toIcsUtcStamp(start)}`,
      `DTEND:${toIcsUtcStamp(validDue)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      'BEGIN:VALARM',
      'TRIGGER:-P3D',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText('Còn 3 ngày: Hoàn thiện khung — ' + d.title)}`,
      'END:VALARM',
      'BEGIN:VALARM',
      'TRIGGER:-PT24H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText('Còn 24h: Chạy AI Audit — ' + d.title)}`,
      'END:VALARM',
      'BEGIN:VALARM',
      'TRIGGER:-PT2H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText('Còn 2h: Rà soát tệp & Nộp — ' + d.title)}`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Academic & Work OS//VN',
    'CALSCALE:GREGORIAN',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcsFile(fileName: string, icsContent: string): void {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName.endsWith('.ics') ? fileName : `${fileName}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Returns YYYY-MM-DD in Asia/Ho_Chi_Minh timezone for any Date or ISO string.
 */
export function toVnDateKey(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function parseDateKeyToUtcNoon(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const d = parseDateKeyToUtcNoon(dateKey);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function formatVnDayMonth(dateKeyOrIso: string): string {
  if (!dateKeyOrIso) return '—';
  const key = /^\d{4}-\d{2}-\d{2}$/.test(dateKeyOrIso)
    ? dateKeyOrIso
    : toVnDateKey(dateKeyOrIso);
  if (!key) return '—';
  const [, m, d] = key.split('-').map(Number);
  return `${d} thg ${m}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Dynamic Year Progress in Asia/Ho_Chi_Minh timezone with exact leap-year math.
 */
export function getVietnamYearProgress(now: Date = new Date()): {
  year: number;
  dayOfYear: number;
  totalDays: number;
  remainingDays: number;
  percent: number;
  todayKey: string;
} {
  const todayKey = toVnDateKey(now);
  const [year, month, day] = todayKey.split('-').map(Number);
  const totalDays = isLeapYear(year) ? 366 : 365;
  const startUtc = Date.UTC(year, 0, 1);
  const todayUtc = Date.UTC(year, month - 1, day);
  const dayOfYear = Math.floor((todayUtc - startUtc) / 86_400_000) + 1;
  const remainingDays = Math.max(0, totalDays - dayOfYear);
  const percent = Math.min(100, Math.max(0, Math.round((dayOfYear / totalDays) * 100)));
  return { year, dayOfYear, totalDays, remainingDays, percent, todayKey };
}

export function resolveDeliverableQuadrant(del: {
  eisenhower_quadrant?: 'urgent_important' | 'important' | 'urgent' | 'later';
  due_at: string;
  direction?: 'mine' | 'waiting_for';
}): 'urgent_important' | 'important' | 'urgent' | 'later' {
  if (del.eisenhower_quadrant) return del.eisenhower_quadrant;
  const target = new Date(del.due_at).getTime();
  if (Number.isNaN(target)) return 'later';
  const diffDays = (target - Date.now()) / 86_400_000;
  if (del.direction === 'waiting_for') {
    return diffDays <= 3 ? 'urgent' : 'later';
  }
  if (diffDays <= 2) return 'urgent_important';
  if (diffDays <= 7) return 'important';
  return 'later';
}

export function resolveDeliverableItemType(del?: {
  item_type?: 'deadline' | 'event' | null;
} | null): 'deadline' | 'event' {
  return del?.item_type === 'event' ? 'event' : 'deadline';
}

export function formatVnTimeHm(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const formatted = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  // Hide sentinel 23:59 (default all-day due time) so all-day events show clean dot instead of 23:59
  if (formatted === '23:59' || formatted === '00:00') return '';
  return formatted;
}



