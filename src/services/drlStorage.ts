import { SEED_OWNER_ID } from '../data/seed';
import { supabase } from '../lib/supabase';
import type {
  DrlActivity,
  DrlCategoryCode,
  DrlDisciplineLevel,
  DrlSemester,
} from '../types/schema';
import {
  calculateDrl,
  DISCIPLINE_LABELS,
  DRL_CATEGORY_META,
  formatDrlScore,
} from '../utils/drlCalculator';
import { generateId } from './storage';

const DRL_STORAGE_KEY = 'os_drl_tracker_v1';

export interface DrlStoreState {
  semesters: DrlSemester[];
  activities: DrlActivity[];
}

function createInitialDrlState(): DrlStoreState {
  const nowIso = new Date().toISOString();
  const semId = '77777777-0000-4000-8000-000000000001';

  const defaultSemester: DrlSemester = {
    id: semId,
    owner_id: SEED_OWNER_ID,
    name: 'HK1 2026–2027',
    academic_year: '2026–2027',
    gpa_4: 3.45,
    is_financial_aid: false,
    v_2_1_count: 0,
    v_2_2_count: 0,
    v_4_1_count: 0,
    discipline_level: 'none',
    created_at: nowIso,
    updated_at: nowIso,
  };

  const defaultActivities: DrlActivity[] = [
    {
      id: '77777777-0000-4000-8000-000000000101',
      semester_id: semId,
      owner_id: SEED_OWNER_ID,
      title: 'Đạt chứng chỉ IELTS 7.0 (quy đổi hoạt động học thuật)',
      category_code: '1.1',
      raw_points: 5,
      is_media_share: false,
      is_violation: false,
      organizer: 'Nhà trường / Hội đồng thi',
      activity_date: '2026-09-18',
      proof_url: '',
      proof_note: 'Bản scan chứng chỉ IELTS 7.0',
      ai_reasoning: 'Chứng chỉ ngoại ngữ IELTS ≥ 6.5 thuộc Mục 1.1 (+5đ).',
      created_at: nowIso,
    },
    {
      id: '77777777-0000-4000-8000-000000000102',
      semester_id: semId,
      owner_id: SEED_OWNER_ID,
      title: 'Tham gia Hội thảo NCKH Sinh viên Cơ sở II',
      category_code: '1.1',
      raw_points: 2,
      is_media_share: false,
      is_violation: false,
      organizer: 'Ban Học thuật / Đoàn Trường',
      activity_date: '2026-10-05',
      proof_url: '',
      proof_note: 'Giấy xác nhận tham dự',
      ai_reasoning: 'Hội thảo học thuật thuộc Mục 1.1 (+2đ).',
      created_at: nowIso,
    },
    {
      id: '77777777-0000-4000-8000-000000000103',
      semester_id: semId,
      owner_id: SEED_OWNER_ID,
      title: 'Tham gia Ngày hội FTU’s Day & Tư vấn tuyển sinh',
      category_code: '3.1',
      raw_points: 2,
      is_media_share: false,
      is_violation: false,
      organizer: 'Đoàn Thanh niên',
      activity_date: '2026-10-14',
      proof_url: '',
      proof_note: '',
      ai_reasoning: 'Hoạt động VH-VN-TT & tư vấn tuyển sinh thuộc Mục 3.1 (+2đ).',
      created_at: nowIso,
    },
    {
      id: '77777777-0000-4000-8000-000000000104',
      semester_id: semId,
      owner_id: SEED_OWNER_ID,
      title: 'Tuần lễ Tuyên truyền An toàn giao thông & Pháp luật',
      category_code: '3.3',
      raw_points: 5,
      is_media_share: false,
      is_violation: false,
      organizer: 'Đoàn Thanh niên / Nhà trường',
      activity_date: '2026-10-22',
      proof_url: '',
      proof_note: 'Hoàn thành bài trắc nghiệm 100%',
      ai_reasoning: 'Tuần lễ ATGT & Pháp luật thuộc Mục 3.3 (+5đ).',
      created_at: nowIso,
    },
    {
      id: '77777777-0000-4000-8000-000000000105',
      semester_id: semId,
      owner_id: SEED_OWNER_ID,
      title: 'Tham gia Hiến máu nhân đạo đợt 1',
      category_code: '4.2',
      raw_points: 5,
      is_media_share: false,
      is_violation: false,
      organizer: 'Hội Chữ thập đỏ / Hội Sinh viên',
      activity_date: '2026-11-02',
      proof_url: '',
      proof_note: 'Giấy chứng nhận hiến máu 350ml',
      ai_reasoning: 'Hiến máu nhân đạo thuộc Mục 4.2 (+5đ).',
      created_at: nowIso,
    },
    {
      id: '77777777-0000-4000-8000-000000000106',
      semester_id: semId,
      owner_id: SEED_OWNER_ID,
      title: 'Trưởng Ban Nội dung CLB Học thuật',
      category_code: '5.1',
      raw_points: 4,
      is_media_share: false,
      is_violation: false,
      organizer: 'CLB Học thuật',
      activity_date: '2026-09-01',
      proof_url: '',
      proof_note: 'Quyết định bổ nhiệm Ban Chủ nhiệm CLB',
      ai_reasoning: 'Trưởng Ban CLB thuộc Mục 5.1 (+4đ).',
      created_at: nowIso,
    },
  ];

  return {
    semesters: [defaultSemester],
    activities: defaultActivities,
  };
}

export function loadDrlLocal(): DrlStoreState {
  const sampleCleared = (() => {
    try {
      return window.localStorage.getItem('os_sample_data_cleared') === 'true';
    } catch {
      return false;
    }
  })();

  try {
    const raw = window.localStorage.getItem(DRL_STORAGE_KEY);
    if (!raw) {
      if (sampleCleared) {
        return { semesters: [], activities: [] };
      }
      const init = createInitialDrlState();
      window.localStorage.setItem(DRL_STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw) as Partial<DrlStoreState>;
    if (!parsed || !Array.isArray(parsed.semesters)) {
      if (sampleCleared) {
        return { semesters: [], activities: [] };
      }
      const init = createInitialDrlState();
      window.localStorage.setItem(DRL_STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    if (parsed.semesters.length === 0) {
      if (sampleCleared) {
        return { semesters: [], activities: [] };
      }
      const init = createInitialDrlState();
      window.localStorage.setItem(DRL_STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    return {
      semesters: parsed.semesters,
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    };
  } catch {
    return sampleCleared ? { semesters: [], activities: [] } : createInitialDrlState();
  }
}

export function saveDrlLocal(state: DrlStoreState): void {
  try {
    window.localStorage.setItem(DRL_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('[DRL] Failed to persist localStorage:', err);
  }
}

async function resolveOwnerId(): Promise<string> {
  if (!supabase) return SEED_OWNER_ID;
  try {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || SEED_OWNER_ID;
  } catch {
    return SEED_OWNER_ID;
  }
}

function normalizeDiscipline(val: unknown): DrlDisciplineLevel {
  if (val === 'reprimand' || val === 'warning' || val === 'suspended') return val;
  return 'none';
}

function normalizeCategoryCode(val: unknown): DrlCategoryCode {
  if (
    val === '1.1' ||
    val === '3.1' ||
    val === '3.2' ||
    val === '3.3' ||
    val === '4.2' ||
    val === '5.1' ||
    val === '5.2'
  ) {
    return val;
  }
  return '3.1';
}

function mapSemesterFromRow(row: Record<string, unknown>): DrlSemester {
  return {
    id: String(row.id || generateId('drl_sem')),
    owner_id: String(row.owner_id || row.user_id || SEED_OWNER_ID),
    name: String(row.name || 'Học kỳ mới'),
    academic_year: String(row.academic_year || ''),
    gpa_4: Number.isFinite(Number(row.gpa_4)) ? Number(row.gpa_4) : 3.2,
    is_financial_aid: Boolean(row.is_financial_aid),
    v_2_1_count: Math.max(0, Number(row.v_2_1_count) || 0),
    v_2_2_count: Math.max(0, Number(row.v_2_2_count) || 0),
    v_4_1_count: Math.max(0, Number(row.v_4_1_count) || 0),
    discipline_level: normalizeDiscipline(row.discipline_level),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapActivityFromRow(row: Record<string, unknown>): DrlActivity {
  return {
    id: String(row.id || generateId('drl_act')),
    semester_id: String(row.semester_id || ''),
    owner_id: String(row.owner_id || row.user_id || SEED_OWNER_ID),
    title: String(row.title || ''),
    category_code: normalizeCategoryCode(row.category_code),
    raw_points: Number.isFinite(Number(row.raw_points)) ? Number(row.raw_points) : 0,
    is_media_share: Boolean(row.is_media_share),
    is_violation: Boolean(row.is_violation),
    organizer: String(row.organizer || ''),
    activity_date: String(row.activity_date || ''),
    proof_url: String(row.proof_url || ''),
    proof_note: String(row.proof_note || ''),
    ai_reasoning: String(row.ai_reasoning || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export async function bootstrapDrlFromSupabase(): Promise<DrlStoreState | null> {
  if (!supabase) return null;
  try {
    const [semRes, actRes] = await Promise.all([
      supabase.from('drl_semesters').select('*').order('created_at', { ascending: false }),
      supabase.from('drl_activities').select('*').order('created_at', { ascending: false }),
    ]);

    if (semRes.error) {
      console.warn('[Supabase] drl_semesters fetch skipped:', semRes.error.message);
      return null;
    }

    const semesters = (semRes.data || []).map((r) =>
      mapSemesterFromRow(r as Record<string, unknown>)
    );
    const activities = actRes.error
      ? []
      : (actRes.data || []).map((r) => mapActivityFromRow(r as Record<string, unknown>));

    if (semesters.length === 0) {
      return null;
    }

    const state: DrlStoreState = { semesters, activities };
    saveDrlLocal(state);
    return state;
  } catch (err) {
    console.warn('[Supabase] bootstrapDrlFromSupabase error:', err);
    return null;
  }
}

export async function syncUpsertDrlSemester(semester: DrlSemester): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveOwnerId();
    const payload = {
      id: semester.id,
      owner_id: semester.owner_id || ownerId,
      name: semester.name,
      academic_year: semester.academic_year || '',
      gpa_4: semester.gpa_4,
      is_financial_aid: semester.is_financial_aid,
      v_2_1_count: semester.v_2_1_count,
      v_2_2_count: semester.v_2_2_count,
      v_4_1_count: semester.v_4_1_count,
      discipline_level: semester.discipline_level,
      created_at: semester.created_at,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('drl_semesters').upsert(payload, { onConflict: 'id' });
    if (error) {
      // Retry with user_id alias if table schema uses user_id instead of owner_id
      const { owner_id: _omitted, ...rest } = payload;
      await supabase
        .from('drl_semesters')
        .upsert({ ...rest, user_id: ownerId }, { onConflict: 'id' });
    }
  } catch (err) {
    console.warn('[Supabase] syncUpsertDrlSemester network error:', err);
  }
}

export async function syncDeleteDrlSemester(semesterId: string): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from('drl_activities').delete().eq('semester_id', semesterId);
    await supabase.from('drl_semesters').delete().eq('id', semesterId);
  } catch (err) {
    console.warn('[Supabase] syncDeleteDrlSemester network error:', err);
  }
}

export async function syncUpsertDrlActivity(activity: DrlActivity): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveOwnerId();
    const payload = {
      id: activity.id,
      semester_id: activity.semester_id,
      owner_id: activity.owner_id || ownerId,
      title: activity.title,
      category_code: activity.category_code,
      raw_points: activity.raw_points,
      is_media_share: activity.is_media_share,
      is_violation: activity.is_violation,
      organizer: activity.organizer || '',
      activity_date: activity.activity_date || null,
      proof_url: activity.proof_url || '',
      proof_note: activity.proof_note || '',
      ai_reasoning: activity.ai_reasoning || '',
      created_at: activity.created_at,
    };
    const { error } = await supabase.from('drl_activities').upsert(payload, { onConflict: 'id' });
    if (error) {
      const { owner_id: _omitted, ...rest } = payload;
      await supabase
        .from('drl_activities')
        .upsert({ ...rest, user_id: ownerId }, { onConflict: 'id' });
    }
  } catch (err) {
    console.warn('[Supabase] syncUpsertDrlActivity network error:', err);
  }
}

export async function syncDeleteDrlActivity(activityId: string): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.from('drl_activities').delete().eq('id', activityId);
  } catch (err) {
    console.warn('[Supabase] syncDeleteDrlActivity network error:', err);
  }
}

/**
 * Validates that a user-provided proof link uses safe http(s) or image data URI schemes.
 */
export function isSafeProofUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports a complete UTF-8 BOM CSV declaration table for the semester
 * so students can open directly in Excel without Vietnamese font corruption.
 */
export function exportDrlSemesterCsv(semester: DrlSemester, activities: DrlActivity[]): void {
  const calc = calculateDrl(semester, activities);
  const rows: Array<Array<string | number>> = [
    ['BẢNG KÊ KHAI ĐIỂM RÈN LUYỆN SINH VIÊN (CHUẨN 1554/HD-CSII)'],
    ['Học kỳ', semester.name, 'Năm học', semester.academic_year || '—'],
    ['GPA hệ 4', semester.gpa_4.toFixed(2), 'Đối tượng vượt khó', semester.is_financial_aid ? 'Có' : 'Không'],
    ['Kỷ luật', DISCIPLINE_LABELS[semester.discipline_level], 'Tổng điểm chốt', `${formatDrlScore(calc.finalTotal)} / 100`],
    ['Xếp loại', calc.rank, 'Ghi chú trần', calc.capReason || 'Không bị khống chế trần'],
    [],
    ['TỔNG HỢP 5 MỤC LỚN'],
    ['Mục', 'Nội dung', 'Điểm gốc', 'Điểm dư nhận', 'Điểm chốt', 'Trần điểm'],
    ['1.1', DRL_CATEGORY_META['1.1'].title, formatDrlScore(calc.sub11.raw), '0', formatDrlScore(calc.sub11.final), 10],
    ['1.2', 'Vượt khó (GPA ≥ 2.50)', formatDrlScore(calc.score12), '0', formatDrlScore(calc.score12), 2],
    ['1.3', `GPA học kỳ (${semester.gpa_4.toFixed(2)})`, formatDrlScore(calc.score13), '0', formatDrlScore(calc.score13), 10],
    ['Mục 1', 'Tổng Mục 1 (Học tập)', '', '', formatDrlScore(calc.section1), 20],
    ['2.1', `BHYT, học phí đúng hạn (${semester.v_2_1_count} vi phạm)`, formatDrlScore(calc.score21), '0', formatDrlScore(calc.score21), 10],
    ['2.2', `Nội quy, quy chế (${semester.v_2_2_count} vi phạm)`, formatDrlScore(calc.score22), '0', formatDrlScore(calc.score22), 15],
    ['Mục 2', 'Tổng Mục 2 (Chấp hành nội quy)', '', '', formatDrlScore(calc.section2), 25],
    ['3.1', DRL_CATEGORY_META['3.1'].title, formatDrlScore(calc.sub31.raw), formatDrlScore(calc.sub31.receivedOverflow), formatDrlScore(calc.sub31.final), 10],
    ['3.2', DRL_CATEGORY_META['3.2'].title, formatDrlScore(calc.sub32.raw), formatDrlScore(calc.sub32.receivedOverflow), formatDrlScore(calc.sub32.final), 5],
    ['3.3', DRL_CATEGORY_META['3.3'].title, formatDrlScore(calc.sub33.raw), '0', formatDrlScore(calc.sub33.final), 5],
    ['Mục 3', 'Tổng Mục 3 (CT-XH, VH-VN-TT, Công ích)', '', '', formatDrlScore(calc.section3), 20],
    ['4.1', `Tuần SHCD, cư trú, cam kết (${semester.v_4_1_count} vi phạm)`, formatDrlScore(calc.score41), '0', formatDrlScore(calc.score41), 15],
    ['4.2', DRL_CATEGORY_META['4.2'].title, formatDrlScore(calc.sub42.raw), formatDrlScore(calc.sub42.receivedOverflow), formatDrlScore(calc.sub42.final), 10],
    ['Mục 4', 'Tổng Mục 4 (Công dân & Cộng đồng)', '', '', formatDrlScore(calc.section4), 25],
    ['5.1', DRL_CATEGORY_META['5.1'].title, formatDrlScore(calc.sub51.raw), '0', formatDrlScore(calc.sub51.final), 10],
    ['5.2', DRL_CATEGORY_META['5.2'].title, formatDrlScore(calc.sub52.raw), '0', formatDrlScore(calc.sub52.final), 10],
    ['Mục 5', 'Tổng Mục 5 (Cán bộ & Thành tích)', '', '', formatDrlScore(calc.section5), 10],
    [],
    ['CHI TIẾT HOẠT ĐỘNG ĐÃ KÊ KHAI'],
    ['STT', 'Mục', 'Tên hoạt động', 'Điểm', 'Truyền thông', 'Đơn vị tổ chức', 'Ngày', 'Minh chứng', 'Ghi chú'],
    ...activities.map((a, idx) => [
      idx + 1,
      a.category_code,
      a.title,
      a.is_violation ? `-${formatDrlScore(a.raw_points)}` : `+${formatDrlScore(a.raw_points)}`,
      a.is_media_share ? 'Có (0.5đ)' : 'Không',
      a.organizer || '',
      a.activity_date || '',
      a.proof_url || '',
      a.proof_note || a.ai_reasoning || '',
    ]),
  ];

  const csvContent =
    '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const safeName = semester.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Bang_Ke_Khai_DRL_${safeName}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
