import type {
  Deliverable,
  DeliverableColorTag,
  DeliverableItemType,
  EisenhowerQuadrant,
} from '../types/schema';
import {
  addDaysToDateKey,
  normalizeVietnamese,
  resolveDeliverableItemType,
  toVnDateKey,
} from './format';

export interface EditorialCalendarColorSpec {
  tag: DeliverableColorTag;
  name: string;
  legendLabel: string;
  bgHex: string;
  borderHex: string;
  accentHex: string;
  textHex: string;
}

/**
 * 5 Editorial Pastel Palettes — soft, high-contrast, scannable, matching Supabase `color_tag`.
 */
export const EDITORIAL_CALENDAR_COLORS: Record<
  DeliverableColorTag,
  EditorialCalendarColorSpec
> = {
  crimson: {
    tag: 'crimson',
    name: 'Đỏ trầm',
    legendLabel: 'Gấp / Thi cử',
    bgHex: '#FEF2F2',
    borderHex: '#FECACA',
    accentHex: '#DC2626',
    textHex: '#991B1B',
  },
  amber: {
    tag: 'amber',
    name: 'Vàng hổ phách',
    legendLabel: 'Deadline / Biên bài',
    bgHex: '#FFFBEB',
    borderHex: '#FDE68A',
    accentHex: '#D97706',
    textHex: '#92400E',
  },
  forest: {
    tag: 'forest',
    name: 'Xanh lá rừng',
    legendLabel: 'Dự án / Sự kiện',
    bgHex: '#ECFDF5',
    borderHex: '#A7F3D0',
    accentHex: '#059669',
    textHex: '#065F46',
  },
  slate: {
    tag: 'slate',
    name: 'Xanh lam dịu',
    legendLabel: 'Họp / Học tập',
    bgHex: '#EFF6FF',
    borderHex: '#BFDBFE',
    accentHex: '#2563EB',
    textHex: '#1E40AF',
  },
  ink: {
    tag: 'ink',
    name: 'Xám mực',
    legendLabel: 'Cá nhân / Giải trí',
    bgHex: '#F4F4F5',
    borderHex: '#E4E4E7',
    accentHex: '#18181B',
    textHex: '#18181B',
  },
};

export const CALENDAR_COLOR_ORDER: DeliverableColorTag[] = [
  'crimson',
  'amber',
  'forest',
  'slate',
  'ink',
];

const CRIMSON_KEYWORDS = [
  'thi',
  'thi cu',
  'exam',
  'kiem tra',
  'quiz',
  'midterm',
  'final',
  'bao ve',
  'gap',
  'khan',
  'urgent',
  'qua han',
  'chot gap',
];

const AMBER_KEYWORDS = [
  'bien bai',
  'viet bai',
  'nop bai',
  'nop',
  'tieu luan',
  'viral',
  'thiet ke',
  'design',
  'deadline',
  'ddl',
  'han chot',
  'han nop',
  'bao cao',
  'slide',
  'script',
  'booklet',
  'hoan thien',
  'chot',
  'gui bai',
  'bai tap',
  'output',
];

const FOREST_KEYWORDS = [
  'tap huan',
  'sinh hoat',
  'dong quan',
  'dem dong quan',
  'doan',
  'hoi',
  'chien dich',
  'tinh nguyen',
  'mua he xanh',
  'xuan tinh nguyen',
  'su kien',
  'gala',
  'ra mat',
  'ftu',
  'clb',
  'du an',
  'project',
  'ngay hoi',
  'hanh trinh',
];

const SLATE_KEYWORDS = [
  'hop',
  'meeting',
  'working hour',
  'rehearsal',
  'workshop',
  'tong duyet',
  'review',
  'mentoring',
  'buoi hoc',
  'hoc tap',
  'hoc nhom',
  'class',
  'seminar',
  'hoi thao',
  'training',
  'call',
  'briefing',
];

const INK_KEYWORDS = [
  'cgv',
  'xem phim',
  'di choi',
  'gap go',
  'gap',
  'an uong',
  'an toi',
  'an trua',
  'cafe',
  'ca phe',
  'over9',
  'sinh nhat',
  'ca nhan',
  'giai tri',
  'du lich',
  'nghi',
  'gym',
  'chill',
];

function containsKeyword(normText: string, keywords: string[]): boolean {
  const padded = ` ${normText} `;
  return keywords.some((kw) => {
    const clean = kw.trim();
    if (!clean) return false;
    return padded.includes(` ${clean} `);
  });
}

/**
 * Smart automatic Editorial Pastel color classifier for Google Calendar pulls & reclassify.
 */
export function classifyCalendarColorTag(
  title: string,
  options?: {
    itemType?: DeliverableItemType;
    isOverdue?: boolean;
    quadrant?: EisenhowerQuadrant;
  }
): DeliverableColorTag {
  if (options?.isOverdue || options?.quadrant === 'urgent_important') {
    return 'crimson';
  }
  const norm = normalizeVietnamese(title || '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (norm) {
    if (containsKeyword(norm, CRIMSON_KEYWORDS)) return 'crimson';
    if (containsKeyword(norm, AMBER_KEYWORDS)) return 'amber';
    if (containsKeyword(norm, FOREST_KEYWORDS)) return 'forest';
    if (containsKeyword(norm, SLATE_KEYWORDS)) return 'slate';
    if (containsKeyword(norm, INK_KEYWORDS)) return 'ink';
  }

  return options?.itemType === 'deadline' ? 'amber' : 'ink';
}

export function resolveEditorialColorTag(del: Deliverable): DeliverableColorTag {
  if (del.color_tag && del.color_tag in EDITORIAL_CALENDAR_COLORS) {
    return del.color_tag;
  }
  return classifyCalendarColorTag(del.title, {
    itemType: resolveDeliverableItemType(del),
    quadrant: del.eisenhower_quadrant,
  });
}

/**
 * Extracts exact HH:mm (24h) in Asia/Ho_Chi_Minh timezone (including 23:59 and 00:00).
 */
export function getExactVnTimeHm(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  const safeHh = hh === '24' ? '00' : hh;
  return `${safeHh}:${mm}`;
}

export function getVnTimeMinutes(iso?: string | null): number | null {
  const hm = getExactVnTimeHm(iso);
  if (!hm) return null;
  const [h, m] = hm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function buildVnIsoFromDateAndTime(dateKey: string, timeHm: string): string {
  const safeTime = /^\d{2}:\d{2}$/.test(timeHm) ? timeHm : '23:59';
  return `${dateKey}T${safeTime}:00+07:00`;
}

function diffDateKeysInDays(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

/**
 * Reschedule a deliverable via Drag & Drop to `targetDateKey` (optionally setting a new `targetHourHm` in Week Time Grid),
 * preserving existing time-of-day and multi-day duration cleanly in Asia/Ho_Chi_Minh (+07:00).
 */
export function shiftDeliverableSchedule(
  del: Deliverable,
  targetDateKey: string,
  targetHourHm?: string
): Deliverable {
  const oldDueKey = toVnDateKey(del.due_at);
  const oldStartKey = del.start_at ? toVnDateKey(del.start_at) : '';
  const isMultiDay = Boolean(oldStartKey && oldDueKey && oldStartKey < oldDueKey);

  // Hourly drop in Week (Time) view
  if (targetHourHm && /^\d{2}:\d{2}$/.test(targetHourHm)) {
    const [h, m] = targetHourHm.split(':').map(Number);
    const startMins = h * 60 + m;
    const oldStartMins = del.start_at ? getVnTimeMinutes(del.start_at) : null;
    const oldDueMins = getVnTimeMinutes(del.due_at);
    let durationMins = 60;
    if (
      !isMultiDay &&
      oldStartMins !== null &&
      oldDueMins !== null &&
      oldDueMins > oldStartMins &&
      oldDueMins - oldStartMins <= 6 * 60
    ) {
      durationMins = oldDueMins - oldStartMins;
    }
    const endMins = Math.min(23 * 60 + 55, startMins + durationMins);
    const endHh = String(Math.floor(endMins / 60)).padStart(2, '0');
    const endMm = String(endMins % 60).padStart(2, '0');

    const itemType = resolveDeliverableItemType(del);
    if (itemType === 'deadline') {
      return {
        ...del,
        start_at: null,
        due_at: buildVnIsoFromDateAndTime(targetDateKey, targetHourHm),
      };
    }
    return {
      ...del,
      start_at: buildVnIsoFromDateAndTime(targetDateKey, targetHourHm),
      due_at: buildVnIsoFromDateAndTime(targetDateKey, `${endHh}:${endMm}`),
    };
  }

  // Day-cell drop in 2-Week or Month view
  if (!oldDueKey) {
    return {
      ...del,
      due_at: buildVnIsoFromDateAndTime(targetDateKey, '23:59'),
    };
  }

  const dueHm = getExactVnTimeHm(del.due_at) || '23:59';

  if (isMultiDay && oldStartKey) {
    const spanDays = diffDateKeysInDays(oldStartKey, oldDueKey);
    const startHm = getExactVnTimeHm(del.start_at) || '08:00';
    const nextStartKey = targetDateKey;
    const nextDueKey = addDaysToDateKey(targetDateKey, Math.max(1, spanDays));
    return {
      ...del,
      start_at: buildVnIsoFromDateAndTime(nextStartKey, startHm),
      due_at: buildVnIsoFromDateAndTime(nextDueKey, dueHm),
    };
  }

  // Same-day item (keep exact start_at time if present, and exact due_at time)
  const nextStartAt =
    del.start_at && oldStartKey === oldDueKey
      ? buildVnIsoFromDateAndTime(targetDateKey, getExactVnTimeHm(del.start_at) || '09:00')
      : null;

  return {
    ...del,
    start_at: nextStartAt,
    due_at: buildVnIsoFromDateAndTime(targetDateKey, dueHm),
  };
}
