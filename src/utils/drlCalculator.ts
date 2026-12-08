import type {
  DrlActivity,
  DrlCategoryCode,
  DrlDisciplineLevel,
  DrlSemester,
} from '../types/schema';

export interface DrlCategoryMeta {
  code: DrlCategoryCode;
  section: 1 | 3 | 4 | 5;
  title: string;
  shortTitle: string;
  maxPoints: number;
  description: string;
  overflowTarget: DrlCategoryCode | null;
}

export const DRL_CATEGORY_META: Record<DrlCategoryCode, DrlCategoryMeta> = {
  '1.1': {
    code: '1.1',
    section: 1,
    title: 'HĐ NCKH, học thuật, ngoại ngữ (IELTS ≥ 6.5)',
    shortTitle: 'Học thuật & NCKH',
    maxPoints: 10,
    description: 'NCKH, hội thảo học thuật, cuộc thi học thuật, khởi nghiệp, IELTS ≥ 6.5.',
    overflowTarget: '3.1',
  },
  '3.1': {
    code: '3.1',
    section: 3,
    title: 'HĐ chính trị, xã hội, VH-VN-TT, tư vấn tuyển sinh',
    shortTitle: 'VH-VN-TT & Sự kiện',
    maxPoints: 10,
    description: 'Tập huấn, về nguồn, văn nghệ, thể thao, FTUGAMES, FTU’s Day, truyền thông (0.5đ).',
    overflowTarget: '3.2',
  },
  '3.2': {
    code: '3.2',
    section: 3,
    title: 'HĐ công ích, tình nguyện, hỗ trợ nhà trường',
    shortTitle: 'Công ích & Hỗ trợ',
    maxPoints: 5,
    description: 'Trực bàn, hỗ trợ sự kiện, công tác xã hội, tình nguyện dài ngày.',
    overflowTarget: '4.2',
  },
  '3.3': {
    code: '3.3',
    section: 3,
    title: 'Tuyên truyền, phòng chống tệ nạn xã hội',
    shortTitle: 'Tuyên truyền & Pháp luật',
    maxPoints: 5,
    description: 'Tuần lễ ATGT, Pháp luật, Biển đảo, Olympic Mác-Lênin, sức khỏe sinh sản.',
    overflowTarget: null,
  },
  '4.2': {
    code: '4.2',
    section: 4,
    title: 'HĐ xã hội, hiến máu, chiến dịch tình nguyện',
    shortTitle: 'Hiến máu & Thiện nguyện',
    maxPoints: 10,
    description: 'Hiến máu (5đ), biểu dương (5đ), Xuân tình nguyện / MHX / TSMT / quyên góp (3đ).',
    overflowTarget: null,
  },
  '5.1': {
    code: '5.1',
    section: 5,
    title: 'Cán bộ lớp, Đoàn–Hội, CLB/Đội/Nhóm',
    shortTitle: 'Cán bộ lớp & CLB',
    maxPoints: 10,
    description: 'BCH/Lớp trưởng/CT CLB (10đ), Phó (6đ), Trưởng ban/LT tín chỉ (4đ), UV BCH (2đ).',
    overflowTarget: '3.2',
  },
  '5.2': {
    code: '5.2',
    section: 5,
    title: 'Thành tích đặc biệt, khen thưởng, SV5T',
    shortTitle: 'Khen thưởng & SV5T',
    maxPoints: 10,
    description: 'Giấy khen/SV5T cấp Trường/Giải cấp Thành (5đ); Bằng khen/SV5T cấp Thành-TW/STG (10đ).',
    overflowTarget: '4.2',
  },
};

export const DRL_CATEGORY_LIST: DrlCategoryCode[] = [
  '1.1',
  '3.1',
  '3.2',
  '3.3',
  '4.2',
  '5.1',
  '5.2',
];

export const DISCIPLINE_LABELS: Record<DrlDisciplineLevel, string> = {
  none: 'Không bị kỷ luật',
  reprimand: 'Khiển trách (trần 79đ — Khá)',
  warning: 'Cảnh cáo (trần 64đ — Trung bình)',
  suspended: 'Đình chỉ học tập (0đ — Không đánh giá)',
};

export interface DrlSubcategoryScore {
  code: DrlCategoryCode;
  raw: number;
  intrinsicOverflow: number;
  receivedOverflow: number;
  final: number;
  max: number;
}

export interface DrlOverflowLog {
  id: string;
  source: DrlCategoryCode | 'media_cap';
  target: DrlCategoryCode | null;
  appliedPoints: number;
  blockedPoints: number;
  message: string;
  tone: 'transfer' | 'blocked';
}

export interface DrlGapSlot {
  code: string;
  label: string;
  remaining: number;
  max: number;
  hint: string;
}

export interface DrlCalculationResult {
  // Section 1 (max 20)
  sub11: DrlSubcategoryScore;
  score12: number;
  score13: number;
  section1: number;
  section1Max: 20;

  // Section 2 (max 25)
  score21: number;
  score22: number;
  section2: number;
  section2Max: 25;

  // Section 3 (max 20)
  sub31: DrlSubcategoryScore;
  sub32: DrlSubcategoryScore;
  sub33: DrlSubcategoryScore;
  section3: number;
  section3Max: 20;
  mediaShareRaw: number;
  mediaShareEffective: number;
  mediaShareCapped: boolean;

  // Section 4 (max 25)
  score41: number;
  sub42: DrlSubcategoryScore;
  section4: number;
  section4Max: 25;

  // Section 5 (max 10)
  sub51: DrlSubcategoryScore;
  sub52: DrlSubcategoryScore;
  section5: number;
  section5Max: 10;

  // Totals, caps & classification
  rawTotal: number;
  finalTotal: number;
  capLimit: number | null;
  capReason: string | null;
  isCapped: boolean;
  rank: 'Xuất sắc' | 'Tốt' | 'Khá' | 'Trung bình' | 'Yếu' | 'Kém' | 'Không đánh giá';

  // Logs & Gap Advisor
  overflowLogs: DrlOverflowLog[];
  gapToExcellent: number;
  gapSlots: DrlGapSlot[];
  advisorSummary: string;
}

function roundScore(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatDrlScore(n: number): string {
  const rounded = roundScore(n);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function calculateGpaPoints(gpa4: number): number {
  const g = Number.isFinite(gpa4) ? gpa4 : 0;
  if (g >= 3.6) return 10;
  if (g >= 3.2) return 8;
  if (g >= 2.5) return 6;
  if (g >= 2.2) return 4;
  if (g >= 2.0) return 2;
  return 0;
}

export function classifyDrlRank(
  score: number,
  disciplineLevel: DrlDisciplineLevel
): DrlCalculationResult['rank'] {
  if (disciplineLevel === 'suspended') return 'Không đánh giá';
  if (score >= 90) return 'Xuất sắc';
  if (score >= 80) return 'Tốt';
  if (score >= 65) return 'Khá';
  if (score >= 50) return 'Trung bình';
  if (score >= 35) return 'Yếu';
  return 'Kém';
}

function signedPoints(a: DrlActivity): number {
  const pts = Number.isFinite(a.raw_points) ? Math.abs(a.raw_points) : 0;
  return a.is_violation ? -pts : pts;
}

/**
 * Computes exact DRL scores per Hướng dẫn 1554/HD-CSII:
 * - 5 major sections totaling max 100 points
 * - Strict 5-point combined cap for media share activities (0.5đ each) across 3.1 & 3.2
 * - Strict 1-hop overflow transfer from intrinsic raw scores only (no 2-hop cascading)
 * - GPA & discipline ceiling enforcement
 */
export function calculateDrl(
  semester: DrlSemester,
  activities: DrlActivity[]
): DrlCalculationResult {
  const byCategory: Record<DrlCategoryCode, DrlActivity[]> = {
    '1.1': [],
    '3.1': [],
    '3.2': [],
    '3.3': [],
    '4.2': [],
    '5.1': [],
    '5.2': [],
  };

  for (const act of activities) {
    if (act.category_code in byCategory) {
      byCategory[act.category_code].push(act);
    }
  }

  // Raw scores for 1.1, 3.3, 4.2, 5.1, 5.2
  const raw_1_1 = roundScore(byCategory['1.1'].reduce((s, a) => s + signedPoints(a), 0));
  const raw_3_3 = roundScore(byCategory['3.3'].reduce((s, a) => s + signedPoints(a), 0));
  const raw_4_2 = roundScore(byCategory['4.2'].reduce((s, a) => s + signedPoints(a), 0));
  const raw_5_1 = roundScore(byCategory['5.1'].reduce((s, a) => s + signedPoints(a), 0));
  const raw_5_2 = roundScore(byCategory['5.2'].reduce((s, a) => s + signedPoints(a), 0));

  // Media share cap across 3.1 and 3.2 combined: max 5 points total
  let nonMedia31 = 0;
  let media31Raw = 0;
  for (const act of byCategory['3.1']) {
    if (act.is_media_share && !act.is_violation) {
      media31Raw += Math.abs(act.raw_points || 0.5);
    } else {
      nonMedia31 += signedPoints(act);
    }
  }

  let nonMedia32 = 0;
  let media32Raw = 0;
  for (const act of byCategory['3.2']) {
    if (act.is_media_share && !act.is_violation) {
      media32Raw += Math.abs(act.raw_points || 0.5);
    } else {
      nonMedia32 += signedPoints(act);
    }
  }

  const mediaShareRaw = roundScore(media31Raw + media32Raw);
  const effectiveMedia31 = roundScore(Math.min(5, media31Raw));
  const remainingMediaCap = roundScore(Math.max(0, 5 - effectiveMedia31));
  const effectiveMedia32 = roundScore(Math.min(remainingMediaCap, media32Raw));
  const mediaShareEffective = roundScore(effectiveMedia31 + effectiveMedia32);
  const mediaShareCapped = mediaShareRaw > 5;

  const raw_3_1 = roundScore(nonMedia31 + effectiveMedia31);
  const raw_3_2 = roundScore(nonMedia32 + effectiveMedia32);

  // Intrinsic overflows computed strictly BEFORE adding incoming transfers (1-hop only!)
  const overflow_1_1 = roundScore(Math.max(0, raw_1_1 - 10));
  const overflow_3_1 = roundScore(Math.max(0, raw_3_1 - 10));
  const overflow_5_1 = roundScore(Math.max(0, raw_5_1 - 10));
  const overflow_3_2 = roundScore(Math.max(0, raw_3_2 - 5));
  const overflow_5_2 = roundScore(Math.max(0, raw_5_2 - 10));

  const overflowLogs: DrlOverflowLog[] = [];

  if (mediaShareCapped) {
    const trimmed = roundScore(mediaShareRaw - 5);
    overflowLogs.push({
      id: 'media-cap',
      source: 'media_cap',
      target: null,
      appliedPoints: 5,
      blockedPoints: trimmed,
      message: `Điểm truyền thông (0.5đ/lần) trên Mục 3.1 & 3.2 đã đạt trần 5đ (không tính ${formatDrlScore(trimmed)}đ vượt trần).`,
      tone: 'blocked',
    });
  }

  // Transfer 1.1 -> 3.1
  const base31 = roundScore(Math.max(0, raw_3_1));
  const room31 = roundScore(Math.max(0, 10 - base31));
  const applied_1_1_to_3_1 = roundScore(Math.min(overflow_1_1, room31));
  const blocked_1_1 = roundScore(overflow_1_1 - applied_1_1_to_3_1);

  if (applied_1_1_to_3_1 > 0) {
    overflowLogs.push({
      id: 'ov-1.1-3.1',
      source: '1.1',
      target: '3.1',
      appliedPoints: applied_1_1_to_3_1,
      blockedPoints: 0,
      message: `+${formatDrlScore(applied_1_1_to_3_1)}đ dư từ Mục 1.1 → cộng sang Mục 3.1`,
      tone: 'transfer',
    });
  }
  if (blocked_1_1 > 0) {
    overflowLogs.push({
      id: 'ov-1.1-blocked',
      source: '1.1',
      target: '3.2',
      appliedPoints: 0,
      blockedPoints: blocked_1_1,
      message: `${formatDrlScore(blocked_1_1)}đ dư từ Mục 1.1 không được chuyển tiếp sang Mục 3.2 theo quy định tối đa 1 chặng`,
      tone: 'blocked',
    });
  }

  // Transfer 3.1 & 5.1 -> 3.2
  const base32 = roundScore(Math.max(0, raw_3_2));
  let remainingRoom32 = roundScore(Math.max(0, 5 - base32));

  const applied_3_1_to_3_2 = roundScore(Math.min(overflow_3_1, remainingRoom32));
  const blocked_3_1 = roundScore(overflow_3_1 - applied_3_1_to_3_2);
  remainingRoom32 = roundScore(Math.max(0, remainingRoom32 - applied_3_1_to_3_2));

  const applied_5_1_to_3_2 = roundScore(Math.min(overflow_5_1, remainingRoom32));
  const blocked_5_1 = roundScore(overflow_5_1 - applied_5_1_to_3_2);

  if (applied_3_1_to_3_2 > 0) {
    overflowLogs.push({
      id: 'ov-3.1-3.2',
      source: '3.1',
      target: '3.2',
      appliedPoints: applied_3_1_to_3_2,
      blockedPoints: 0,
      message: `+${formatDrlScore(applied_3_1_to_3_2)}đ dư từ Mục 3.1 → cộng sang Mục 3.2`,
      tone: 'transfer',
    });
  }
  if (blocked_3_1 > 0) {
    overflowLogs.push({
      id: 'ov-3.1-blocked',
      source: '3.1',
      target: '4.2',
      appliedPoints: 0,
      blockedPoints: blocked_3_1,
      message: `${formatDrlScore(blocked_3_1)}đ dư từ Mục 3.1 không được chuyển tiếp sang Mục 4.2 theo quy định tối đa 1 chặng`,
      tone: 'blocked',
    });
  }
  if (applied_5_1_to_3_2 > 0) {
    overflowLogs.push({
      id: 'ov-5.1-3.2',
      source: '5.1',
      target: '3.2',
      appliedPoints: applied_5_1_to_3_2,
      blockedPoints: 0,
      message: `+${formatDrlScore(applied_5_1_to_3_2)}đ dư từ Mục 5.1 → cộng sang Mục 3.2`,
      tone: 'transfer',
    });
  }
  if (blocked_5_1 > 0) {
    overflowLogs.push({
      id: 'ov-5.1-blocked',
      source: '5.1',
      target: '4.2',
      appliedPoints: 0,
      blockedPoints: blocked_5_1,
      message: `${formatDrlScore(blocked_5_1)}đ dư từ Mục 5.1 không được chuyển tiếp sang Mục 4.2 theo quy định tối đa 1 chặng`,
      tone: 'blocked',
    });
  }

  // Transfer 3.2 & 5.2 -> 4.2
  const base42 = roundScore(Math.max(0, raw_4_2));
  let remainingRoom42 = roundScore(Math.max(0, 10 - base42));

  const applied_3_2_to_4_2 = roundScore(Math.min(overflow_3_2, remainingRoom42));
  const blocked_3_2 = roundScore(overflow_3_2 - applied_3_2_to_4_2);
  remainingRoom42 = roundScore(Math.max(0, remainingRoom42 - applied_3_2_to_4_2));

  const applied_5_2_to_4_2 = roundScore(Math.min(overflow_5_2, remainingRoom42));
  const blocked_5_2 = roundScore(overflow_5_2 - applied_5_2_to_4_2);

  if (applied_3_2_to_4_2 > 0) {
    overflowLogs.push({
      id: 'ov-3.2-4.2',
      source: '3.2',
      target: '4.2',
      appliedPoints: applied_3_2_to_4_2,
      blockedPoints: 0,
      message: `+${formatDrlScore(applied_3_2_to_4_2)}đ dư từ Mục 3.2 → cộng sang Mục 4.2`,
      tone: 'transfer',
    });
  }
  if (blocked_3_2 > 0) {
    overflowLogs.push({
      id: 'ov-3.2-blocked',
      source: '3.2',
      target: null,
      appliedPoints: 0,
      blockedPoints: blocked_3_2,
      message: `${formatDrlScore(blocked_3_2)}đ dư từ Mục 3.2 vượt trần Mục 4.2 (10đ) nên không cộng thêm`,
      tone: 'blocked',
    });
  }
  if (applied_5_2_to_4_2 > 0) {
    overflowLogs.push({
      id: 'ov-5.2-4.2',
      source: '5.2',
      target: '4.2',
      appliedPoints: applied_5_2_to_4_2,
      blockedPoints: 0,
      message: `+${formatDrlScore(applied_5_2_to_4_2)}đ dư từ Mục 5.2 → cộng sang Mục 4.2`,
      tone: 'transfer',
    });
  }
  if (blocked_5_2 > 0) {
    overflowLogs.push({
      id: 'ov-5.2-blocked',
      source: '5.2',
      target: null,
      appliedPoints: 0,
      blockedPoints: blocked_5_2,
      message: `${formatDrlScore(blocked_5_2)}đ dư từ Mục 5.2 vượt trần Mục 4.2 (10đ) nên không cộng thêm`,
      tone: 'blocked',
    });
  }

  // Final capped sub-category scores (strictly per formula)
  const final_1_1 = roundScore(Math.min(10, Math.max(0, raw_1_1)));
  const final_3_1 = roundScore(Math.min(10, Math.max(0, raw_3_1 + overflow_1_1)));
  const final_3_2 = roundScore(Math.min(5, Math.max(0, raw_3_2 + overflow_3_1 + overflow_5_1)));
  const final_3_3 = roundScore(Math.min(5, Math.max(0, raw_3_3)));
  const final_4_2 = roundScore(Math.min(10, Math.max(0, raw_4_2 + overflow_3_2 + overflow_5_2)));
  const final_5_1 = roundScore(Math.min(10, Math.max(0, raw_5_1)));
  const final_5_2 = roundScore(Math.min(10, Math.max(0, raw_5_2)));

  // Section 1
  const score13 = calculateGpaPoints(semester.gpa_4);
  const score12 = semester.is_financial_aid && semester.gpa_4 >= 2.5 ? 2 : 0;
  const section1 = roundScore(Math.min(20, final_1_1 + score12 + score13));

  // Section 2
  const score21 = Math.max(0, 10 - Math.max(0, Math.floor(semester.v_2_1_count || 0)) * 10);
  const score22 = Math.max(0, 15 - Math.max(0, Math.floor(semester.v_2_2_count || 0)) * 5);
  const section2 = roundScore(Math.min(25, score21 + score22));

  // Section 3
  const section3 = roundScore(Math.min(20, final_3_1 + final_3_2 + final_3_3));

  // Section 4
  const score41 = Math.max(0, 15 - Math.max(0, Math.floor(semester.v_4_1_count || 0)) * 5);
  const section4 = roundScore(Math.min(25, score41 + final_4_2));

  // Section 5
  const section5 = roundScore(Math.min(10, final_5_1 + final_5_2));

  const rawTotal = roundScore(Math.min(100, section1 + section2 + section3 + section4 + section5));

  // Ceiling caps (GPA & discipline)
  let capLimit: number | null = null;
  let capReason: string | null = null;

  if (semester.discipline_level === 'suspended') {
    capLimit = 0;
    capReason = 'Đang chịu kỷ luật Đình chỉ học tập — không xếp loại điểm rèn luyện (0đ).';
  } else if (semester.gpa_4 < 2.0 || semester.discipline_level === 'warning') {
    capLimit = 64;
    const reasons: string[] = [];
    if (semester.gpa_4 < 2.0) reasons.push(`GPA ${semester.gpa_4.toFixed(2)} < 2.00`);
    if (semester.discipline_level === 'warning') reasons.push('Kỷ luật mức Cảnh cáo');
    capReason = `Khống chế trần tối đa 64đ (Trung bình) do ${reasons.join(' & ')}.`;
  } else if (semester.gpa_4 < 2.5 || semester.discipline_level === 'reprimand') {
    capLimit = 79;
    const reasons: string[] = [];
    if (semester.gpa_4 < 2.5) reasons.push(`GPA ${semester.gpa_4.toFixed(2)} < 2.50`);
    if (semester.discipline_level === 'reprimand') reasons.push('Kỷ luật mức Khiển trách');
    capReason = `Khống chế trần tối đa 79đ (Khá) do ${reasons.join(' & ')}.`;
  }

  const finalTotal =
    capLimit !== null ? roundScore(Math.min(rawTotal, capLimit)) : rawTotal;
  const isCapped = capLimit !== null && rawTotal > capLimit;
  const rank = classifyDrlRank(finalTotal, semester.discipline_level);

  // Gap Advisor slots
  const gapSlots: DrlGapSlot[] = [];

  if (section1 < 20 && final_1_1 < 10) {
    const rem = roundScore(Math.min(20 - section1, 10 - final_1_1));
    if (rem > 0) {
      gapSlots.push({
        code: '1.1',
        label: 'Mục 1.1 (NCKH / Học thuật / IELTS)',
        remaining: rem,
        max: 10,
        hint: 'Hội thảo học thuật (+2đ), thi học thuật/NCKH/IELTS ≥ 6.5 (+5đ).',
      });
    }
  }
  if (final_3_3 < 5) {
    gapSlots.push({
      code: '3.3',
      label: 'Mục 3.3 (Tuyên truyền)',
      remaining: roundScore(5 - final_3_3),
      max: 5,
      hint: 'Tuần lễ ATGT, Pháp luật, Biển đảo, Olympic Mác-Lênin (+5đ).',
    });
  }
  if (final_4_2 < 10) {
    gapSlots.push({
      code: '4.2',
      label: 'Mục 4.2 (Tình nguyện / Hiến máu)',
      remaining: roundScore(10 - final_4_2),
      max: 10,
      hint: 'Hiến máu (+5đ), Xuân tình nguyện / Mùa hè xanh / quyên góp (+3đ).',
    });
  }
  if (final_3_1 < 10) {
    gapSlots.push({
      code: '3.1',
      label: 'Mục 3.1 (VH-VN-TT & Sự kiện)',
      remaining: roundScore(10 - final_3_1),
      max: 10,
      hint: 'Tập huấn, văn nghệ, thể thao (+2đ), share truyền thông (+0.5đ).',
    });
  }
  if (final_3_2 < 5) {
    gapSlots.push({
      code: '3.2',
      label: 'Mục 3.2 (Công ích & Hỗ trợ)',
      remaining: roundScore(5 - final_3_2),
      max: 5,
      hint: 'Trực bàn, hỗ trợ sự kiện (+2đ), tình nguyện dài ngày (+5đ).',
    });
  }
  if (section5 < 10) {
    gapSlots.push({
      code: '5',
      label: 'Mục 5 (Cán bộ / Thành tích)',
      remaining: roundScore(10 - section5),
      max: 10,
      hint: 'Chức vụ lớp/CLB (2–10đ) hoặc Giấy khen / SV5T (5–10đ).',
    });
  }

  gapSlots.sort((a, b) => b.remaining - a.remaining);

  const gapToExcellent = roundScore(Math.max(0, 90 - finalTotal));
  let advisorSummary = '';
  if (semester.discipline_level === 'suspended') {
    advisorSummary = 'Học kỳ hiện đang ở trạng thái Đình chỉ học tập (0đ, không xét xếp loại).';
  } else if (capLimit !== null) {
    advisorSummary = `${capReason} Cần ưu tiên cải thiện học lực (GPA ≥ 2.50) để mở trần 100đ.`;
  } else if (finalTotal >= 90) {
    advisorSummary = `Đã đạt mốc Xuất sắc (${formatDrlScore(finalTotal)}/100đ). Tiếp tục giữ vững điểm chuyên cần Mục 2 & Mục 4.1 để bảo toàn xếp loại.`;
  } else {
    const topSlots = gapSlots
      .slice(0, 2)
      .map((s) => `${s.label} còn trống ${formatDrlScore(s.remaining)}đ`);
    advisorSummary =
      topSlots.length > 0
        ? `Còn thiếu ${formatDrlScore(gapToExcellent)}đ để đạt Xuất sắc (90đ) — ${topSlots.join(', ')}.`
        : `Còn thiếu ${formatDrlScore(gapToExcellent)}đ để đạt Xuất sắc (90đ).`;
  }

  return {
    sub11: {
      code: '1.1',
      raw: raw_1_1,
      intrinsicOverflow: overflow_1_1,
      receivedOverflow: 0,
      final: final_1_1,
      max: 10,
    },
    score12,
    score13,
    section1,
    section1Max: 20,

    score21,
    score22,
    section2,
    section2Max: 25,

    sub31: {
      code: '3.1',
      raw: raw_3_1,
      intrinsicOverflow: overflow_3_1,
      receivedOverflow: applied_1_1_to_3_1,
      final: final_3_1,
      max: 10,
    },
    sub32: {
      code: '3.2',
      raw: raw_3_2,
      intrinsicOverflow: overflow_3_2,
      receivedOverflow: roundScore(applied_3_1_to_3_2 + applied_5_1_to_3_2),
      final: final_3_2,
      max: 5,
    },
    sub33: {
      code: '3.3',
      raw: raw_3_3,
      intrinsicOverflow: 0,
      receivedOverflow: 0,
      final: final_3_3,
      max: 5,
    },
    section3,
    section3Max: 20,
    mediaShareRaw,
    mediaShareEffective,
    mediaShareCapped,

    score41,
    sub42: {
      code: '4.2',
      raw: raw_4_2,
      intrinsicOverflow: 0,
      receivedOverflow: roundScore(applied_3_2_to_4_2 + applied_5_2_to_4_2),
      final: final_4_2,
      max: 10,
    },
    section4,
    section4Max: 25,

    sub51: {
      code: '5.1',
      raw: raw_5_1,
      intrinsicOverflow: overflow_5_1,
      receivedOverflow: 0,
      final: final_5_1,
      max: 10,
    },
    sub52: {
      code: '5.2',
      raw: raw_5_2,
      intrinsicOverflow: overflow_5_2,
      receivedOverflow: 0,
      final: final_5_2,
      max: 10,
    },
    section5,
    section5Max: 10,

    rawTotal,
    finalTotal,
    capLimit,
    capReason,
    isCapped,
    rank,

    overflowLogs,
    gapToExcellent,
    gapSlots,
    advisorSummary,
  };
}
