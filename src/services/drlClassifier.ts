import type { DrlCategoryCode } from '../types/schema';
import { normalizeVietnamese } from '../utils/format';

export interface DrlClassificationResult {
  category_code: DrlCategoryCode;
  raw_points: number;
  is_media_share: boolean;
  is_violation: boolean;
  organizer: string;
  ai_reasoning: string;
  engine: 'gemini' | 'local_fallback';
  engine_note: string;
}

const VALID_CATEGORIES = new Set<DrlCategoryCode>([
  '1.1',
  '3.1',
  '3.2',
  '3.3',
  '4.2',
  '5.1',
  '5.2',
]);

function inferOrganizerLocal(rawText: string): string {
  const norm = normalizeVietnamese(rawText);
  if (/hoi sinh vien|\bhsv\b/.test(norm)) return 'Hội Sinh viên';
  if (/doan thanh nien|doan truong|chi doan/.test(norm)) return 'Đoàn Thanh niên';
  if (/clb|cau lac bo/.test(norm)) return 'CLB / Đội / Nhóm';
  if (/khoa|vien|phong ctsv|nha truong|csii|ftu/.test(norm)) return 'Nhà trường / Khoa';
  if (/hoi chu thap do|hien mau/.test(norm)) return 'Hội Chữ thập đỏ / Đoàn–Hội';
  return '';
}

/**
 * Deterministic Vietnamese keyword regex classifier per Hướng dẫn 1554/HD-CSII.
 * Used as an offline/no-key fallback so 1-tap classification always stays accurate.
 */
export function classifyDrlActivityLocal(rawText: string): DrlClassificationResult {
  const text = (rawText || '').trim();
  const norm = normalizeVietnamese(text);
  const organizer = inferOrganizerLocal(text);

  const isViolation =
    /vi pham|khong tham gia|bo buoi|tru diem|di tre|khong dong bhyt|tre hoc phi/.test(norm);

  // 1. Media share (0.5đ, is_media_share = true)
  if (/truyen thong|lan toa|share bai|chia se bai|doi avatar|frame avatar|minigame share/.test(norm)) {
    return {
      category_code: '3.1',
      raw_points: 0.5,
      is_media_share: true,
      is_violation: isViolation,
      organizer: organizer || 'Đoàn–Hội / CLB',
      ai_reasoning:
        'Hoạt động truyền thông/lan tỏa/đổi avatar thuộc Mục 3.1 (+0.5đ/lần, trần chung 5đ cho 3.1 & 3.2).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 2. Mục 5.2 — Khen thưởng đặc biệt, SV5T, Sao Tháng Giêng
  if (
    /bang khen|sao thang gieng|sv5t cap thanh|sv5t cap trung uong|sv5t cap tw|tntt cap thanh|tntt cap tw|nckh cap bo|nckh cap quoc gia/.test(
      norm
    )
  ) {
    return {
      category_code: '5.2',
      raw_points: 10,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Thành đoàn / Trung ương',
      ai_reasoning:
        'Bằng khen, Sao Tháng Giêng, SV5T/TNTT cấp Thành–TW hoặc NCKH cấp Bộ/Quốc gia thuộc Mục 5.2 (+10đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  if (
    /giay khen|sinh vien 5 tot|\bsv5t\b|thanh nien tien tien|\btntt\b|dat giai|giai nhat|giai nhi|giai ba|giai khuyen khich/.test(
      norm
    )
  ) {
    const isHighLevel = /cap thanh|cap trung uong|cap tw|cap bo|quoc gia|quoc te/.test(norm);
    return {
      category_code: '5.2',
      raw_points: isHighLevel && !/dat giai cap thanh/.test(norm) ? 10 : 5,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Nhà trường / Đoàn–Hội',
      ai_reasoning:
        'Giấy khen, danh hiệu SV5T/TNTT cấp Trường hoặc đạt giải cấp Thành thuộc Mục 5.2 (+5đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 3. Mục 5.1 — Cán bộ lớp, Đoàn–Hội, CLB
  if (
    /uy vien bch|uy vien ban chap hanh|uv bch/.test(norm) &&
    !/truong|chu tich|bi thu/.test(norm)
  ) {
    return {
      category_code: '5.1',
      raw_points: 2,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Chi đoàn / Chi hội',
      ai_reasoning: 'Ủy viên BCH Chi đoàn/Chi hội thuộc Mục 5.1 (+2đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  if (/truong ban|lop truong tin chi/.test(norm)) {
    return {
      category_code: '5.1',
      raw_points: 4,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'CLB / Lớp tín chỉ',
      ai_reasoning: 'Trưởng Ban CLB/Đội/Nhóm hoặc Lớp trưởng lớp tín chỉ thuộc Mục 5.1 (+4đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  if (/lop pho|pho bi thu|chi hoi pho|pho chu tich|pho ban chap hanh/.test(norm)) {
    return {
      category_code: '5.1',
      raw_points: 6,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Ban Cán sự / Đoàn–Hội / CLB',
      ai_reasoning:
        'Lớp phó, Phó bí thư, Chi hội phó hoặc Phó Chủ tịch CLB thuộc Mục 5.1 (+6đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  if (/\bbch\b|ban chap hanh|lop truong|bi thu|chi hoi truong|chu tich clb|chu nhiem clb/.test(norm)) {
    return {
      category_code: '5.1',
      raw_points: 10,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Đoàn–Hội / Ban Cán sự / CLB',
      ai_reasoning:
        'BCH Đoàn/HSV, Lớp trưởng, Bí thư, Chi hội trưởng hoặc Chủ tịch CLB thuộc Mục 5.1 (+10đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 4. Mục 1.1 — NCKH, Học thuật, IELTS ≥ 6.5
  if (
    /ielts|toeic|toefl|nckh|nghien cuu khoa hoc|hoi thao hoc thuat|khoi nghiep|kinh te luong|cuoc thi hoc thuat|case competition|olympic kinh te|hackathon/.test(
      norm
    )
  ) {
    let pts = 5;
    let reason = 'Hoạt động NCKH, thi học thuật hoặc chứng chỉ IELTS ≥ 6.5 thuộc Mục 1.1 (+5đ).';
    if (/quoc gia|quoc te|truong nhom|chu nhiem de tai/.test(norm)) {
      pts = 10;
      reason = 'NCKH/thi học thuật cấp Quốc gia–Quốc tế hoặc Trưởng nhóm đề tài thuộc Mục 1.1 (+10đ).';
    } else if (/hoi thao|toa dam|vong loai|seminar|workshop hoc thuat/.test(norm)) {
      pts = 2;
      reason = 'Tham gia hội thảo học thuật hoặc vòng loại cuộc thi học thuật thuộc Mục 1.1 (+2đ).';
    }
    return {
      category_code: '1.1',
      raw_points: pts,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Khoa / CLB Học thuật',
      ai_reasoning: reason,
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 5. Mục 3.3 — Tuyên truyền, phòng chống tệ nạn
  if (
    /an toan giao thong|\batgt\b|phap luat|bien dao|olympic mac|mac lenin|suc khoe sinh san|mau hinh|ky cam ket|phong chong te nan|ma tuy/.test(
      norm
    )
  ) {
    return {
      category_code: '3.3',
      raw_points: 5,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Đoàn Thanh niên / Nhà trường',
      ai_reasoning:
        'Hoạt động tuyên truyền pháp luật, ATGT, biển đảo, Olympic Mác-Lênin thuộc Mục 3.3 (+5đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 6. Mục 4.2 — Hiến máu, biểu dương, chiến dịch tình nguyện & quyên góp
  if (/hien mau|bieu duong/.test(norm)) {
    return {
      category_code: '4.2',
      raw_points: 5,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Hội Chữ thập đỏ / Đoàn–Hội',
      ai_reasoning: 'Hiến máu nhân đạo hoặc hoạt động xã hội được biểu dương thuộc Mục 4.2 (+5đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  if (
    /xuan tinh nguyen|mua he xanh|tiep suc mua thi|quyen gop|thien nguyen|chu nhat xanh|thu 7 tinh nguyen|thu bay tinh nguyen|khong bien gioi/.test(
      norm
    )
  ) {
    return {
      category_code: '4.2',
      raw_points: 3,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Đoàn Thanh niên / Hội Sinh viên',
      ai_reasoning:
        'Chiến dịch tình nguyện (XTN/MHX/TSMT/CNX) hoặc quyên góp thiện nguyện thuộc Mục 4.2 (+3đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 7. Mục 3.2 — Công ích, hỗ trợ nhà trường, trực bàn
  if (/ho tro|truc ban|cong tac xa hoi|tinh nguyen dai ngay|cong ich|ctv truc/.test(norm)) {
    const isLongTerm = /dai ngay|ca hoc ky|theo hoc ky|suot hoc ky/.test(norm);
    return {
      category_code: '3.2',
      raw_points: isLongTerm ? 5 : 2,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Nhà trường / Hội Sinh viên',
      ai_reasoning: isLongTerm
        ? 'Hoạt động công ích/tình nguyện dài ngày theo học kỳ thuộc Mục 3.2 (+5đ).'
        : 'Hoạt động trực bàn, hỗ trợ sự kiện nhà trường thuộc Mục 3.2 (+2đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // 8. Mục 3.1 — Tập huấn, về nguồn, VH-VN-TT, tư vấn tuyển sinh
  if (
    /tap huan|ve nguon|van nghe|ftugames|the thao|giao luu van hoa|icebreaker|tu van tuyen sinh|ftu'?s day|ngay hoi/.test(
      norm
    )
  ) {
    return {
      category_code: '3.1',
      raw_points: 2,
      is_media_share: false,
      is_violation: isViolation,
      organizer: organizer || 'Đoàn–Hội / CLB',
      ai_reasoning:
        'Hoạt động chính trị, văn hóa, văn nghệ, thể thao hoặc tư vấn tuyển sinh thuộc Mục 3.1 (+2đ).',
      engine: 'local_fallback',
      engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
    };
  }

  // Default fallback to 3.1 (+2đ)
  return {
    category_code: '3.1',
    raw_points: 2,
    is_media_share: false,
    is_violation: isViolation,
    organizer: organizer || '',
    ai_reasoning:
      'Chưa khớp từ khóa đặc thù — tạm xếp Mục 3.1 (+2đ). Bạn có thể điều chỉnh lại Mục và Điểm trước khi lưu.',
    engine: 'local_fallback',
    engine_note: 'Phân loại cục bộ theo quy chuẩn 1554/HD-CSII',
  };
}

/**
 * Classifies a DRL activity using server-side Gemini 2.5 Flash JSON mode,
 * gracefully falling back to deterministic 1554/HD-CSII keyword rules when offline or unconfigured.
 */
export async function classifyDrlActivity(rawText: string): Promise<DrlClassificationResult> {
  const clean = (rawText || '').trim();
  if (!clean) {
    return classifyDrlActivityLocal('');
  }

  let timeoutId: number | undefined;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (controller && typeof window !== 'undefined') {
      timeoutId = window.setTimeout(() => controller.abort(), 12_000);
    }

    const resp = await fetch('/api/drl/classify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean }),
      signal: controller?.signal,
    });

    if (resp.ok) {
      const data = (await resp.json().catch(() => null)) as Partial<DrlClassificationResult> | null;
      if (data && data.category_code && VALID_CATEGORIES.has(data.category_code)) {
        const cat = data.category_code;
        const pts =
          typeof data.raw_points === 'number' &&
          Number.isFinite(data.raw_points) &&
          data.raw_points >= 0
            ? Math.min(20, Math.round(data.raw_points * 10) / 10)
            : 2;

        return {
          category_code: cat,
          raw_points: pts,
          is_media_share: Boolean(data.is_media_share),
          is_violation: Boolean(data.is_violation),
          organizer: typeof data.organizer === 'string' ? data.organizer : '',
          ai_reasoning:
            typeof data.ai_reasoning === 'string' && data.ai_reasoning.trim()
              ? data.ai_reasoning.trim()
              : `Phân loại vào Mục ${cat} (+${pts}đ) theo 1554/HD-CSII.`,
          engine: 'gemini',
          engine_note: data.engine_note || 'Phân loại bằng Gemini (gemini-2.5-flash)',
        };
      }
    }
  } catch {
    // Offline, missing API key, quota limit, timeout, or network error -> deterministic local fallback
  } finally {
    if (timeoutId !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }

  return classifyDrlActivityLocal(clean);
}
