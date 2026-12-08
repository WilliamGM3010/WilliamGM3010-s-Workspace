import type { AuditStatus, RuleSeverity } from '../types/schema';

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
