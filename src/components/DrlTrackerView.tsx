import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type ErrorInfo,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DrlActivity,
  DrlCategoryCode,
  DrlDisciplineLevel,
  DrlSemester,
} from '../types/schema';
import {
  calculateDrl,
  DISCIPLINE_LABELS,
  DRL_CATEGORY_LIST,
  DRL_CATEGORY_META,
  formatDrlScore,
  type DrlCalculationResult,
  type DrlSubcategoryScore,
} from '../utils/drlCalculator';
import { classifyDrlActivity } from '../services/drlClassifier';
import {
  bootstrapDrlFromSupabase,
  createDefaultDrlSemester,
  exportDrlSemesterCsv,
  generateDrlUuid,
  isSafeProofUrl,
  isValidUuid,
  loadDrlLocal,
  saveDrlLocal,
  syncDeleteDrlActivity,
  syncDeleteDrlSemester,
  syncInsertDrlSemester,
  syncUpsertDrlActivity,
  syncUpsertDrlSemester,
  type DrlStoreState,
} from '../services/drlStorage';
import { uploadProofFile } from '../services/storage';
import { toVnDateKey } from '../utils/format';

interface DrlTrackerViewProps {
  ownerId: string;
  onShowToast: (message: string) => void;
}

interface ActivityDraft {
  id: string | null; // null = new, string = editing existing
  title: string;
  category_code: DrlCategoryCode;
  raw_points: string;
  is_media_share: boolean;
  is_violation: boolean;
  organizer: string;
  activity_date: string;
  proof_url: string;
  ai_reasoning: string;
  engine_note: string;
}

// ============================================================================
// DEDICATED MONOCHROME ERROR BOUNDARY (PREVENTS BLANK SCREEN)
// ============================================================================

interface DrlErrorBoundaryProps {
  children: ReactNode;
  onReset: () => void;
}

interface DrlErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class DrlErrorBoundary extends Component<DrlErrorBoundaryProps, DrlErrorBoundaryState> {
  constructor(props: DrlErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): DrlErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Lỗi không xác định khi hiển thị trang Điểm rèn luyện.';
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[DrlErrorBoundary] Caught render error:', error, info.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
          <div className="bg-[#111111] border border-white/[0.18] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-[#888888]">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400" strokeWidth={1.75} />
              <span>ĐIỂM RÈN LUYỆN · KHÔI PHỤC HIỂN THỊ</span>
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-[#FFFFFF]">
                Đã phát hiện sự cố khi tải bảng Điểm rèn luyện
              </h2>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                Dữ liệu học kỳ và hoạt động của bạn vẫn an toàn. Bấm nút bên dưới để khởi tạo lại giao diện ĐRL.
              </p>
            </div>
            {this.state.errorMessage && (
              <div className="px-3 py-2 rounded-md bg-[#161616] border border-white/[0.08] font-mono text-[11px] text-[#888888] break-words">
                Chi tiết: {this.state.errorMessage}
              </div>
            )}
            <div className="pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                Tải lại trang ĐRL
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// MAIN ĐRL TRACKER CONTENT (100% REACT HOOKS UNCONDITIONALLY AT TOP)
// ============================================================================

function DrlTrackerContent({
  ownerId,
  onShowToast,
  onRequestReload,
}: DrlTrackerViewProps & { onRequestReload: () => void }) {
  // === 100% React Hooks unconditionally declared at top (anti-React Error #310) ===
  const [store, setStore] = useState<DrlStoreState>(() => loadDrlLocal());
  const [activeSemesterId, setActiveSemesterId] = useState<string>(
    () => loadDrlLocal().semesters[0]?.id || ''
  );

  // Smart 1-tap classification input & confirmation draft
  const [quickInput, setQuickInput] = useState('');
  const [classifying, setClassifying] = useState(false);
  const [draft, setDraft] = useState<ActivityDraft | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  // New semester inline modal
  const [showNewSemesterForm, setShowNewSemesterForm] = useState(false);
  const [newSemName, setNewSemName] = useState('');
  const [newSemGpa, setNewSemGpa] = useState('3.60');

  // Accordion expand/collapse state for 5 major sections
  const [openSections, setOpenSections] = useState<Record<1 | 2 | 3 | 4 | 5, boolean>>({
    1: true,
    2: true,
    3: true,
    4: true,
    5: true,
  });

  // Proof image lightbox modal
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);
  const [previewProofTitle, setPreviewProofTitle] = useState<string>('');

  // Stable fallback semester so activeSemester can NEVER be null
  const emergencySemester = useMemo<DrlSemester>(
    () => createDefaultDrlSemester(ownerId),
    [ownerId]
  );

  // Persist locally on every change (always keep at least 1 semester)
  useEffect(() => {
    if (store.semesters.length === 0) {
      const seeded: DrlStoreState = { semesters: [emergencySemester], activities: [] };
      setStore(seeded);
      setActiveSemesterId(emergencySemester.id);
      saveDrlLocal(seeded);
      void syncInsertDrlSemester(emergencySemester);
      return;
    }
    saveDrlLocal(store);
  }, [store, emergencySemester]);

  // Hydrate from Supabase `drl_semesters` & `drl_activities` if configured
  useEffect(() => {
    let active = true;
    void bootstrapDrlFromSupabase().then((remote) => {
      if (!active || !remote || remote.semesters.length === 0) return;
      setStore(remote);
      setActiveSemesterId((prev) =>
        remote.semesters.some((s) => s.id === prev) ? prev : remote.semesters[0].id
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const activeSemester = useMemo<DrlSemester>(() => {
    return (
      store.semesters.find((s) => s.id === activeSemesterId) ||
      store.semesters[0] ||
      emergencySemester
    );
  }, [store.semesters, activeSemesterId, emergencySemester]);

  const semesterActivities = useMemo<DrlActivity[]>(() => {
    return store.activities
      .filter((a) => a.semester_id === activeSemester.id)
      .sort((a, b) => {
        const da = a.activity_date || a.created_at || '';
        const db = b.activity_date || b.created_at || '';
        return db.localeCompare(da);
      });
  }, [store.activities, activeSemester]);

  const calcState = useMemo<{
    result: DrlCalculationResult | null;
    error: string | null;
  }>(() => {
    try {
      return {
        result: calculateDrl(activeSemester, semesterActivities),
        error: null,
      };
    } catch (err) {
      return {
        result: null,
        error:
          err instanceof Error
            ? err.message
            : 'Không thể tính toán bảng Điểm rèn luyện cho học kỳ hiện tại.',
      };
    }
  }, [activeSemester, semesterActivities]);

  const activitiesByCode = useMemo(() => {
    const map: Record<DrlCategoryCode, DrlActivity[]> = {
      '1.1': [],
      '3.1': [],
      '3.2': [],
      '3.3': [],
      '4.2': [],
      '5.1': [],
      '5.2': [],
    };
    for (const act of semesterActivities) {
      if (act.category_code in map) {
        map[act.category_code].push(act);
      }
    }
    return map;
  }, [semesterActivities]);

  const updateActiveSemester = useCallback(
    (patch: Partial<DrlSemester>) => {
      const updated: DrlSemester = {
        ...activeSemester,
        ...patch,
        updated_at: new Date().toISOString(),
      };
      setStore((prev) => {
        const exists = prev.semesters.some((s) => s.id === updated.id);
        return {
          ...prev,
          semesters: exists
            ? prev.semesters.map((s) => (s.id === updated.id ? updated : s))
            : [updated, ...prev.semesters],
        };
      });
      void syncUpsertDrlSemester(updated);
    },
    [activeSemester]
  );

  const handleClassifyAndOpenDraft = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const text = quickInput.trim();
      if (!text) return;

      setClassifying(true);
      try {
        const res = await classifyDrlActivity(text);
        setDraft({
          id: null,
          title: text,
          category_code: res.category_code,
          raw_points: String(res.raw_points),
          is_media_share: res.is_media_share,
          is_violation: res.is_violation,
          organizer: res.organizer,
          activity_date: toVnDateKey(new Date()),
          proof_url: '',
          ai_reasoning: res.ai_reasoning,
          engine_note: res.engine_note,
        });
      } catch {
        setDraft({
          id: null,
          title: text,
          category_code: '3.1',
          raw_points: '2',
          is_media_share: false,
          is_violation: false,
          organizer: '',
          activity_date: toVnDateKey(new Date()),
          proof_url: '',
          ai_reasoning: 'Phân loại mặc định Mục 3.1 (+2đ). Bạn có thể điều chỉnh trước khi lưu.',
          engine_note: 'Phân loại cục bộ dự phòng',
        });
      } finally {
        setClassifying(false);
      }
    },
    [quickInput]
  );

  const openManualDraftForCategory = useCallback(
    (code: DrlCategoryCode) => {
      const defaultPts = code === '3.3' || code === '4.2' || code === '5.2' ? '5' : '2';
      setDraft({
        id: null,
        title: quickInput.trim(),
        category_code: code,
        raw_points: defaultPts,
        is_media_share: false,
        is_violation: false,
        organizer: '',
        activity_date: toVnDateKey(new Date()),
        proof_url: '',
        ai_reasoning: `Thêm thủ công vào Mục ${code} (${DRL_CATEGORY_META[code].shortTitle}).`,
        engine_note: 'Nhập thủ công',
      });
    },
    [quickInput]
  );

  const openEditDraft = useCallback((act: DrlActivity) => {
    setDraft({
      id: act.id,
      title: act.title,
      category_code: act.category_code,
      raw_points: String(act.raw_points),
      is_media_share: act.is_media_share,
      is_violation: act.is_violation,
      organizer: act.organizer,
      activity_date: act.activity_date || toVnDateKey(new Date()),
      proof_url: act.proof_url,
      ai_reasoning: act.ai_reasoning,
      engine_note: 'Đang chỉnh sửa hoạt động',
    });
  }, []);

  const handleUploadProofImage = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !draft) return;

      setUploadingProof(true);
      try {
        const tempId = draft.id || generateDrlUuid();
        const publicUrl = await uploadProofFile(file, `drl_${tempId}`);
        if (publicUrl) {
          setDraft((prev) =>
            prev
              ? {
                  ...prev,
                  proof_url: publicUrl,
                }
              : prev
          );
          onShowToast('Đã tải ảnh minh chứng lên kho os-proofs.');
          return;
        }

        // Offline / local fallback: base64 DataURL for image files <= 2MB
        if (file.type.startsWith('image/') && file.size <= 2 * 1024 * 1024) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          });
          if (dataUrl) {
            setDraft((prev) =>
              prev
                ? {
                    ...prev,
                    proof_url: dataUrl,
                  }
                : prev
            );
            onShowToast('Đã đính kèm ảnh minh chứng cục bộ.');
            return;
          }
        }
        onShowToast('Chưa cấu hình kho ảnh trực tuyến — bạn có thể dán link ảnh minh chứng.');
      } finally {
        setUploadingProof(false);
        e.target.value = '';
      }
    },
    [draft, onShowToast]
  );

  const handleSaveDraft = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!draft || !draft.title.trim()) return;

      const parsedPoints = Number(draft.raw_points.replace(',', '.'));
      const safePoints =
        Number.isFinite(parsedPoints) && parsedPoints >= 0
          ? Math.min(20, Math.round(parsedPoints * 10) / 10)
          : 0;
      const cleanedProofUrl = draft.proof_url.trim();
      if (cleanedProofUrl && !isSafeProofUrl(cleanedProofUrl)) {
        onShowToast('Link minh chứng phải bắt đầu bằng https:// hoặc http://');
        return;
      }

      const nowIso = new Date().toISOString();
      const isEditing = Boolean(draft.id && isValidUuid(draft.id));
      const record: DrlActivity = {
        id: isEditing && draft.id ? draft.id : generateDrlUuid(),
        semester_id: activeSemester.id,
        owner_id: isValidUuid(activeSemester.owner_id) ? activeSemester.owner_id : ownerId,
        title: draft.title.trim(),
        activity_date: draft.activity_date || toVnDateKey(new Date()),
        category_code: draft.category_code,
        is_media_share: draft.is_media_share,
        is_violation: draft.is_violation,
        raw_points: safePoints,
        organizer: draft.organizer.trim(),
        proof_url: cleanedProofUrl,
        ai_reasoning: draft.ai_reasoning.trim(),
        created_at: isEditing
          ? store.activities.find((a) => a.id === draft.id)?.created_at || nowIso
          : nowIso,
      };

      setStore((prev) => ({
        ...prev,
        activities: isEditing
          ? prev.activities.map((a) => (a.id === record.id ? record : a))
          : [record, ...prev.activities],
      }));
      void syncUpsertDrlActivity(record);

      // Ensure target section is open
      const sec = DRL_CATEGORY_META[record.category_code].section;
      setOpenSections((prev) => ({ ...prev, [sec]: true }));

      setDraft(null);
      setQuickInput('');
      onShowToast(
        isEditing
          ? `Đã cập nhật hoạt động vào Mục ${record.category_code}.`
          : `Đã lưu "${record.title}" vào Mục ${record.category_code} (${record.is_violation ? '-' : '+'}${formatDrlScore(record.raw_points)}đ).`
      );
    },
    [draft, activeSemester, ownerId, store.activities, onShowToast]
  );

  const handleDeleteActivity = useCallback(
    (act: DrlActivity) => {
      setStore((prev) => ({
        ...prev,
        activities: prev.activities.filter((a) => a.id !== act.id),
      }));
      void syncDeleteDrlActivity(act.id);
      onShowToast(`Đã xóa hoạt động "${act.title}".`);
    },
    [onShowToast]
  );

  const handleCreateSemester = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!newSemName.trim()) return;
      const gpaVal = Math.min(4, Math.max(0, Number(newSemGpa.replace(',', '.')) || 3.6));
      const nowIso = new Date().toISOString();
      const created: DrlSemester = {
        id: generateDrlUuid(),
        owner_id: ownerId,
        semester_name: newSemName.trim(),
        gpa_4: Math.round(gpaVal * 100) / 100,
        is_financial_aid: false,
        v_2_1_count: 0,
        v_2_2_count: 0,
        v_4_1_count: 0,
        discipline_level: 'none',
        created_at: nowIso,
        updated_at: nowIso,
      };
      setStore((prev) => ({
        ...prev,
        semesters: [created, ...prev.semesters],
      }));
      setActiveSemesterId(created.id);
      void syncInsertDrlSemester(created);
      setNewSemName('');
      setNewSemGpa('3.60');
      setShowNewSemesterForm(false);
      onShowToast(`Đã tạo học kỳ "${created.semester_name}".`);
    },
    [newSemName, newSemGpa, ownerId, onShowToast]
  );

  const handleDeleteSemester = useCallback(() => {
    if (store.semesters.length <= 1) {
      onShowToast('Cần giữ lại tối thiểu 1 học kỳ trong bảng ĐRL.');
      return;
    }
    const remaining = store.semesters.filter((s) => s.id !== activeSemester.id);
    setStore((prev) => ({
      semesters: prev.semesters.filter((s) => s.id !== activeSemester.id),
      activities: prev.activities.filter((a) => a.semester_id !== activeSemester.id),
    }));
    setActiveSemesterId(remaining[0]?.id || '');
    void syncDeleteDrlSemester(activeSemester.id);
    onShowToast(`Đã xóa học kỳ "${activeSemester.semester_name}".`);
  }, [activeSemester, store.semesters, onShowToast]);

  const toggleSection = useCallback((sec: 1 | 2 | 3 | 4 | 5) => {
    setOpenSections((prev) => ({ ...prev, [sec]: !prev[sec] }));
  }, []);

  const allExpanded = useMemo(
    () => Object.values(openSections).every(Boolean),
    [openSections]
  );

  const handleToggleAllSections = useCallback(() => {
    const next = !allExpanded;
    setOpenSections({ 1: next, 2: next, 3: next, 4: next, 5: next });
  }, [allExpanded]);

  // === Safe render block wrapped in try/catch (never returns blank screen) ===
  const calc = calcState.result;
  if (!calc || calcState.error) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-[#111111] border border-white/[0.18] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-[#888888]">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400" strokeWidth={1.75} />
            <span>ĐIỂM RÈN LUYỆN · CẢNH BÁO TÍNH ĐIỂM</span>
          </div>
          <p className="text-xs text-[#A1A1AA]">
            {calcState.error || 'Không thể khởi tạo bảng tính Điểm rèn luyện.'}
          </p>
          <button
            type="button"
            onClick={onRequestReload}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            Tải lại trang ĐRL
          </button>
        </div>
      </div>
    );
  }

  try {
    const renderSubcategoryBlock = (sub: DrlSubcategoryScore) => {
      const meta = DRL_CATEGORY_META[sub.code];
      const items = activitiesByCode[sub.code] || [];
      return (
        <div key={sub.code} className="border-t border-white/[0.08] first:border-t-0">
          {/* Subcategory Header */}
          <div className="px-5 py-3 bg-[#161616] flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-[#FFFFFF]">
                  Mục {sub.code}
                </span>
                <span className="text-xs font-semibold text-[#FFFFFF]">{meta.title}</span>
                {sub.code === '3.1' && calc.mediaShareRaw > 0 && (
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-white/[0.08] bg-[#111111] text-[#888888] tabular-nums">
                    Truyền thông 3.1+3.2: {formatDrlScore(calc.mediaShareEffective)}/5đ
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#888888]">{meta.description}</p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right font-mono tabular-nums text-xs">
                <span className="text-[#888888]">
                  Gốc {formatDrlScore(sub.raw)}đ
                  {sub.receivedOverflow > 0 && (
                    <span className="text-[#FFFFFF] font-semibold">
                      {' '}
                      +{formatDrlScore(sub.receivedOverflow)}đ dư
                    </span>
                  )}
                </span>
                <span className="mx-1.5 text-[#D4D4D8]">|</span>
                <span className="font-bold text-[#FFFFFF]">
                  {formatDrlScore(sub.final)} / {sub.max}đ
                </span>
              </div>

              <button
                type="button"
                onClick={() => openManualDraftForCategory(sub.code)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded transition-colors cursor-pointer whitespace-nowrap print:hidden"
              >
                <Plus className="w-3 h-3" strokeWidth={1.75} />
                Thêm
              </button>
            </div>
          </div>

          {/* Activities List */}
          {items.length === 0 ? (
            <div className="px-5 py-3 text-xs text-[#888888] bg-[#111111]">
              Chưa có hoạt động nào trong Mục {sub.code}.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] bg-[#111111]">
              {items.map((act) => {
                const hasValidProof = isSafeProofUrl(act.proof_url);
                const isDataImage = act.proof_url.startsWith('data:image/');
                return (
                  <div
                    key={act.id}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-white/[0.06] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-[#FFFFFF]">{act.title}</span>
                        {act.is_media_share && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-white/[0.08] bg-[#161616] text-[#A1A1AA]">
                            Truyền thông 0.5đ
                          </span>
                        )}
                        {act.is_violation && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-red-500/35 bg-red-500/10 text-red-400">
                            Trừ điểm
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#888888]">
                        {act.activity_date && (
                          <span className="font-mono tabular-nums">{act.activity_date}</span>
                        )}
                        {act.organizer && <span>{act.organizer}</span>}
                        {act.ai_reasoning && (
                          <span className="truncate max-w-md">{act.ai_reasoning}</span>
                        )}
                        {hasValidProof &&
                          (isDataImage ? (
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewProofUrl(act.proof_url);
                                setPreviewProofTitle(act.title);
                              }}
                              className="inline-flex items-center gap-1 text-[#FFFFFF] underline hover:opacity-75 cursor-pointer"
                            >
                              <ImageIcon className="w-3 h-3" strokeWidth={1.75} />
                              Xem minh chứng
                            </button>
                          ) : (
                            <a
                              href={act.proof_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#FFFFFF] underline hover:opacity-75"
                            >
                              <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                              Minh chứng
                            </a>
                          ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                      <span
                        className={`font-mono tabular-nums text-xs font-bold px-2 py-0.5 rounded border ${
                          act.is_violation
                            ? 'border-red-500/35 bg-red-500/10 text-red-400'
                            : 'border-white/[0.08] bg-[#161616] text-[#FFFFFF]'
                        }`}
                      >
                        {act.is_violation ? '-' : '+'}
                        {formatDrlScore(act.raw_points)}đ
                      </span>

                      <button
                        type="button"
                        onClick={() => openEditDraft(act)}
                        aria-label={`Sửa ${act.title}`}
                        className="p-1 text-[#888888] hover:text-white rounded hover:bg-white/[0.06] transition-colors cursor-pointer print:hidden"
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteActivity(act)}
                        aria-label={`Xóa ${act.title}`}
                        className="p-1 text-[#888888] hover:text-red-400 rounded hover:bg-red-500/15 transition-colors cursor-pointer print:hidden"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    };

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8 text-[#FFFFFF]">
        {/* HEADER HERO (Bold × Light + 2 Minimal Pills) */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-[#888888]">
              <Award className="w-3.5 h-3.5 text-[#FFFFFF]" strokeWidth={1.5} />
              <span>HƯỚNG DẪN 1554/HD-CSII · THANG 100</span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl leading-[1.1] tracking-tight text-[#FFFFFF]">
              <span className="font-bold">Điểm rèn luyện</span>{' '}
              <span className="font-light">{activeSemester.semester_name}</span>
            </h1>

            {/* Semester Selector & Quick Semester Creation */}
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <select
                aria-label="Chọn học kỳ"
                value={activeSemester.id}
                onChange={(e) => setActiveSemesterId(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-lg text-[#FFFFFF] cursor-pointer focus:outline-none focus:border-[#0099FF]/60"
              >
                {store.semesters.map((sem) => (
                  <option key={sem.id} value={sem.id}>
                    {sem.semester_name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowNewSemesterForm((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-lg text-[#FFFFFF] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                Học kỳ mới
              </button>

              {store.semesters.length > 1 && (
                <button
                  type="button"
                  onClick={handleDeleteSemester}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#888888] hover:text-red-400 bg-[#111111] border border-white/[0.08] hover:border-red-500/60 rounded-lg transition-colors cursor-pointer"
                  title="Xóa học kỳ đang chọn"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
            </div>
          </div>

          {/* 2 Minimalist Score & Rank Pills */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#111111] border border-white/[0.14] text-xs text-[#FFFFFF]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0099FF]" aria-hidden="true" />
              <span className="font-mono font-bold tabular-nums">
                {formatDrlScore(calc.finalTotal)} / 100 điểm
              </span>
            </span>

            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#111111] border border-white/[0.08] text-xs text-[#FFFFFF]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  calc.isCapped || calc.finalTotal < 65
                    ? 'bg-red-500'
                    : calc.finalTotal >= 90
                      ? 'bg-[#0099FF]'
                      : 'bg-[#71717A]'
                }`}
                aria-hidden="true"
              />
              <span className="text-[#888888]">Xếp loại:</span>
              <span className="font-semibold text-[#FFFFFF]">{calc.rank}</span>
            </span>
          </div>
        </div>

        {/* Framer Dark Studio Score Progress Card toward 90đ (Xuất sắc) */}
        <section className="bg-[#111111] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-white">
                {formatDrlScore(calc.finalTotal)}
              </span>
              <span className="text-xs font-mono text-[#888888]">/ 100 điểm</span>
            </div>
            <div className="text-xs font-mono tabular-nums text-[#A1A1AA]">
              {calc.finalTotal >= 90 ? (
                <span className="text-[#38BDF8]">Đã đạt chuẩn Xuất sắc (≥ 90đ)</span>
              ) : (
                <span>
                  Còn thiếu{' '}
                  <strong className="text-white">{formatDrlScore(90 - calc.finalTotal)}đ</strong>{' '}
                  đạt Xuất sắc (90đ)
                </span>
              )}
            </div>
          </div>
          <div className="relative w-full h-2 bg-white/[0.08] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0099FF] rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, calc.finalTotal))}%` }}
            />
            <div
              aria-hidden="true"
              title="Mốc 90đ (Xuất sắc)"
              className="absolute top-0 bottom-0 w-0.5 bg-white/50"
              style={{ left: '90%' }}
            />
          </div>
        </section>

        {/* Inline New Semester Form */}
        {showNewSemesterForm && (
          <form
            onSubmit={handleCreateSemester}
            className="bg-[#111111] border border-white/[0.18] rounded-xl p-5 space-y-4 print:hidden"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#FFFFFF]">
                Tạo học kỳ ĐRL mới
              </h2>
              <button
                type="button"
                onClick={() => setShowNewSemesterForm(false)}
                className="text-[#888888] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#888888] mb-1">
                  Tên học kỳ *
                </label>
                <input
                  type="text"
                  required
                  value={newSemName}
                  onChange={(e) => setNewSemName(e.target.value)}
                  placeholder="VD: HK2 2026-2027"
                  className="w-full px-3 py-1.5 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#888888] mb-1">
                  GPA dự kiến (hệ 4)
                </label>
                <input
                  type="number"
                  min="0"
                  max="4"
                  step="0.01"
                  value={newSemGpa}
                  onChange={(e) => setNewSemGpa(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewSemesterForm(false)}
                className="px-3 py-1.5 text-xs text-[#888888] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md cursor-pointer"
              >
                Tạo học kỳ
              </button>
            </div>
          </form>
        )}

        {/* SMART 1-TAP ACTIVITY INPUT & AI CLASSIFIER */}
        <section className="bg-[#111111] border border-white/[0.18] rounded-xl p-5 space-y-4 print:hidden">
          <form onSubmit={handleClassifyAndOpenDraft} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="drl-smart-input"
                className="font-mono text-[11px] uppercase tracking-widest text-[#888888]"
              >
                NHẬP HOẠT ĐỘNG 1 CHẠM · TỰ ĐỘNG PHÂN LOẠI 1554/HD-CSII
              </label>
              <span className="text-[11px] text-[#888888] hidden sm:inline">
                Phân loại AI + Bộ quy chuẩn cục bộ
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                id="drl-smart-input"
                type="text"
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                placeholder='VD: "Tham gia hội thảo NCKH", "Trưởng ban Nội dung HSV", "Hiến máu nhân đạo", "Share bài truyền thông"...'
                className="flex-1 px-3.5 py-2.5 text-sm bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-lg focus:outline-none text-[#FFFFFF] placeholder:text-[#71717A]"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={classifying || !quickInput.trim()}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {classifying ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                      Đang phân loại...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Phân loại &amp; Thêm
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openManualDraftForCategory('3.1')}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] text-[#FFFFFF] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Thêm thủ công
                </button>
              </div>
            </div>
          </form>

          {/* Confirmation / Edit Card */}
          {draft && (
            <form onSubmit={handleSaveDraft} className="border-t border-white/[0.08] pt-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 bg-[#161616] border border-white/[0.08] rounded-lg px-3.5 py-2.5">
                <div className="space-y-0.5 text-xs">
                  <div className="font-semibold text-[#FFFFFF]">
                    {draft.id ? 'Chỉnh sửa hoạt động' : 'Xác nhận phân loại hoạt động'}
                  </div>
                  <p className="text-[#A1A1AA]">{draft.ai_reasoning}</p>
                </div>
                <span className="font-mono text-[10px] text-[#888888] shrink-0">
                  {draft.engine_note}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-6">
                  <label className="block text-[11px] font-medium text-[#888888] mb-1">
                    Tên hoạt động *
                  </label>
                  <input
                    type="text"
                    required
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-[11px] font-medium text-[#888888] mb-1">
                    Tiểu mục ĐRL
                  </label>
                  <select
                    value={draft.category_code}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        category_code: e.target.value as DrlCategoryCode,
                      })
                    }
                    className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                  >
                    {DRL_CATEGORY_LIST.map((code) => (
                      <option key={code} value={code}>
                        Mục {code} — {DRL_CATEGORY_META[code].shortTitle} (trần{' '}
                        {DRL_CATEGORY_META[code].maxPoints}đ)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[11px] font-medium text-[#888888] mb-1">
                    Điểm số
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    step="0.5"
                    required
                    value={draft.raw_points}
                    onChange={(e) => setDraft({ ...draft, raw_points: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-[11px] font-medium text-[#888888] mb-1">
                    Đơn vị tổ chức
                  </label>
                  <input
                    type="text"
                    value={draft.organizer}
                    onChange={(e) => setDraft({ ...draft, organizer: e.target.value })}
                    placeholder="VD: Đoàn Thanh niên / CLB"
                    className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] font-medium text-[#888888] mb-1">
                    Ngày thực hiện
                  </label>
                  <input
                    type="date"
                    value={draft.activity_date}
                    onChange={(e) => setDraft({ ...draft, activity_date: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                  />
                </div>

                <div className="md:col-span-5">
                  <label className="block text-[11px] font-medium text-[#888888] mb-1">
                    Link / Ảnh minh chứng (bucket os-proofs)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={draft.proof_url}
                      onChange={(e) => setDraft({ ...draft, proof_url: e.target.value })}
                      placeholder="https://... hoặc tải ảnh từ máy"
                      className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                    />
                    <label className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-md cursor-pointer shrink-0">
                      {uploadingProof ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                      ) : (
                        <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                      )}
                      <span className="hidden sm:inline">Tải ảnh</span>
                      <input
                        type="file"
                        accept="image/*,.pdf"
                        onChange={handleUploadProofImage}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={draft.is_media_share}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          is_media_share: e.target.checked,
                          raw_points: e.target.checked ? '0.5' : draft.raw_points,
                        })
                      }
                      className="accent-[#0099FF]"
                    />
                    <span>Truyền thông / Share bài (0.5đ, trần chung 5đ)</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={draft.is_violation}
                      onChange={(e) => setDraft({ ...draft, is_violation: e.target.checked })}
                      className="accent-red-500"
                    />
                    <span className="text-[#888888]">Hoạt động trừ điểm vi phạm</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDraft(null)}
                    className="px-3.5 py-1.5 text-xs text-[#888888] hover:text-white cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2} />
                    {draft.id ? 'Cập nhật hoạt động' : 'Lưu vào bảng ĐRL'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* KHỐI 1 — TỔNG QUAN & CỐ VẤN LẤP ĐIỂM TRỐNG (GAP ADVISOR) */}
        <section className="bg-[#111111] border border-white/[0.08] rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1">
              <div className="font-mono text-[11px] uppercase tracking-widest text-[#888888]">
                TỔNG ĐIỂM RÈN LUYỆN HIỆN TẠI
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-tight text-[#FFFFFF]">
                  {formatDrlScore(calc.finalTotal)}
                </span>
                <span className="font-mono text-lg text-[#888888] tabular-nums">/ 100</span>
                {calc.isCapped && (
                  <span className="font-mono text-xs text-red-400 tabular-nums">
                    (Thô: {formatDrlScore(calc.rawTotal)}đ → Trần {calc.capLimit}đ)
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#888888]">
              <span>M1: {formatDrlScore(calc.section1)}/20</span>
              <span>·</span>
              <span>M2: {formatDrlScore(calc.section2)}/25</span>
              <span>·</span>
              <span>M3: {formatDrlScore(calc.section3)}/20</span>
              <span>·</span>
              <span>M4: {formatDrlScore(calc.section4)}/25</span>
              <span>·</span>
              <span>M5: {formatDrlScore(calc.section5)}/10</span>
            </div>
          </div>

          {/* Thin Monochrome Progress Bar toward 90đ (Xuất sắc) */}
          <div className="space-y-1.5">
            <div className="relative w-full h-2.5 bg-white/[0.08] rounded-[2px] overflow-visible">
              <div
                className="h-full bg-[#0099FF] transition-all duration-300 rounded-[2px]"
                style={{ width: `${Math.min(100, Math.max(0, calc.finalTotal))}%` }}
              />
              {/* 90-point Xuất sắc threshold marker */}
              <div
                className="absolute top-[-3px] bottom-[-3px] w-[1.5px] bg-[#0099FF]"
                style={{ left: '90%' }}
                title="Mốc Xuất sắc: 90đ"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#888888]">
              <span>0đ</span>
              <span>65đ (Khá) · 80đ (Tốt) · 90đ (Xuất sắc)</span>
              <span>100đ</span>
            </div>
          </div>

          {/* Ceiling Warning Banner */}
          {calc.capReason && (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-red-500/35 bg-red-500/10 text-xs text-red-400">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
              <span>{calc.capReason}</span>
            </div>
          )}

          {/* Gap Advisor Summary */}
          <div className="border-t border-white/[0.08] pt-4 space-y-2.5">
            <div className="text-xs leading-relaxed text-[#FFFFFF]">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#888888] mr-2">
                CỐ VẤN LẤP ĐIỂM:
              </span>
              <span className="font-medium">{calc.advisorSummary}</span>
            </div>

            {calc.gapSlots.length > 0 && calc.finalTotal < 100 && (
              <div className="flex flex-wrap items-center gap-1.5 print:hidden">
                {calc.gapSlots.slice(0, 4).map((slot) => (
                  <button
                    key={slot.code}
                    type="button"
                    onClick={() => {
                      const targetCode =
                        slot.code === '5' ? '5.1' : (slot.code as DrlCategoryCode);
                      openManualDraftForCategory(targetCode);
                    }}
                    title={slot.hint}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#161616] border border-white/[0.08] hover:border-white/[0.24] text-[11px] text-[#FFFFFF] transition-colors cursor-pointer"
                  >
                    <span>{slot.label}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      +{formatDrlScore(slot.remaining)}đ
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Overflow Transfer Logs (Only shown when overflow or media cap triggers) */}
          {calc.overflowLogs.length > 0 && (
            <div className="border-t border-white/[0.08] pt-4 space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-widest text-[#888888]">
                NHẬT KÝ CHUYỂN ĐIỂM DƯ (TỐI ĐA 1 CHẶNG)
              </div>
              <div className="space-y-1.5">
                {calc.overflowLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-md border text-xs ${
                      log.tone === 'transfer'
                        ? 'bg-[#161616] border-white/[0.08] text-[#FFFFFF]'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-400'
                    }`}
                  >
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{log.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* KHỐI 2 — BẢNG 5 MỤC LỚN (ACCORDION) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold tracking-tight text-[#FFFFFF]">
              Chi tiết 5 Mục đánh giá
            </h2>
            <button
              type="button"
              onClick={handleToggleAllSections}
              className="text-xs text-[#888888] hover:text-white cursor-pointer print:hidden"
            >
              {allExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
            </button>
          </div>

          {/* MỤC 1 — HỌC TẬP (Tối đa 20đ) */}
          <div className="bg-[#111111] border border-white/[0.08] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection(1)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChevronDown
                  className={`w-4 h-4 text-[#888888] transition-transform shrink-0 ${
                    openSections[1] ? '' : '-rotate-90'
                  }`}
                  strokeWidth={1.75}
                />
                <span className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  Mục 1 · Ý thức tham gia học tập &amp; NCKH
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:block w-24 h-1.5 bg-white/[0.08] rounded-[1px] overflow-hidden">
                  <div
                    className="h-full bg-[#0099FF]"
                    style={{ width: `${(calc.section1 / 20) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[64px] text-right">
                  {formatDrlScore(calc.section1)} / 20đ
                </span>
              </div>
            </button>

            {openSections[1] && (
              <div className="border-t border-white/[0.08]">
                {/* 1.1 Activities */}
                {renderSubcategoryBlock(calc.sub11)}

                {/* 1.2 Vượt khó — Inline Toggle */}
                <div className="px-5 py-3.5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-[#111111]">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#FFFFFF]">
                        Mục 1.2
                      </span>
                      <span className="text-xs font-semibold text-[#FFFFFF]">
                        Ý thức vượt khó phấn đấu vươn lên trong học tập
                      </span>
                    </div>
                    <p className="text-[11px] text-[#888888]">
                      Cộng +2đ khi thuộc diện hỗ trợ tài chính/vượt khó và GPA học kỳ ≥ 2.50.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeSemester.is_financial_aid}
                      onClick={() =>
                        updateActiveSemester({
                          is_financial_aid: !activeSemester.is_financial_aid,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-colors cursor-pointer print:hidden ${
                        activeSemester.is_financial_aid
                          ? 'bg-[#0099FF] border-white/[0.18]'
                          : 'bg-[#1C1C1C] border-white/[0.10]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                          activeSemester.is_financial_aid
                            ? 'translate-x-4 bg-[#111111]'
                            : 'translate-x-0.5 bg-[#71717A]'
                        }`}
                      />
                    </button>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[54px] text-right">
                      {formatDrlScore(calc.score12)} / 2đ
                    </span>
                  </div>
                </div>

                {/* 1.3 GPA hệ 4 & Kỷ luật — Inline Controls */}
                <div className="px-5 py-3.5 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#161616]">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#FFFFFF]">
                        Mục 1.3
                      </span>
                      <span className="text-xs font-semibold text-[#FFFFFF]">
                        Kết quả học tập (GPA học kỳ hệ 4) &amp; Xét trần kỷ luật
                      </span>
                    </div>
                    <p className="text-[11px] text-[#888888] font-mono tabular-nums">
                      ≥3.60: 10đ · 3.20–3.59: 8đ · 2.50–3.19: 6đ · 2.20–2.49: 4đ · 2.00–2.19: 2đ
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#888888]">
                      <span>GPA:</span>
                      <input
                        type="number"
                        min="0"
                        max="4"
                        step="0.05"
                        value={activeSemester.gpa_4}
                        onChange={(e) => {
                          const v = Math.min(4, Math.max(0, Number(e.target.value) || 0));
                          updateActiveSemester({ gpa_4: Math.round(v * 100) / 100 });
                        }}
                        className="w-20 px-2 py-1 text-xs font-mono font-semibold tabular-nums text-[#FFFFFF] bg-[#111111] border border-white/[0.08] focus:border-[#0099FF]/60 rounded focus:outline-none"
                      />
                    </label>

                    <select
                      aria-label="Mức kỷ luật học kỳ"
                      value={activeSemester.discipline_level}
                      onChange={(e) =>
                        updateActiveSemester({
                          discipline_level: e.target.value as DrlDisciplineLevel,
                        })
                      }
                      className="px-2.5 py-1 text-xs bg-[#111111] border border-white/[0.08] focus:border-[#0099FF]/60 rounded text-[#FFFFFF] focus:outline-none cursor-pointer"
                    >
                      {(Object.keys(DISCIPLINE_LABELS) as DrlDisciplineLevel[]).map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {DISCIPLINE_LABELS[lvl]}
                        </option>
                      ))}
                    </select>

                    <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[54px] text-right">
                      {formatDrlScore(calc.score13)} / 10đ
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* MỤC 2 — NỘI QUY, QUY CHẾ (Tối đa 25đ) */}
          <div className="bg-[#111111] border border-white/[0.08] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection(2)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChevronDown
                  className={`w-4 h-4 text-[#888888] transition-transform shrink-0 ${
                    openSections[2] ? '' : '-rotate-90'
                  }`}
                  strokeWidth={1.75}
                />
                <span className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  Mục 2 · Chấp hành nội quy, quy chế nhà trường
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:block w-24 h-1.5 bg-white/[0.08] rounded-[1px] overflow-hidden">
                  <div
                    className="h-full bg-[#0099FF]"
                    style={{ width: `${(calc.section2 / 25) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[64px] text-right">
                  {formatDrlScore(calc.section2)} / 25đ
                </span>
              </div>
            </button>

            {openSections[2] && (
              <div className="border-t border-white/[0.08] divide-y divide-white/[0.06]">
                {/* 2.1 */}
                <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#FFFFFF]">
                        Mục 2.1
                      </span>
                      <span className="text-xs font-semibold text-[#FFFFFF]">
                        Đóng BHYT và học phí đúng thời hạn
                      </span>
                    </div>
                    <p className="text-[11px] text-[#888888]">
                      Mặc định 10đ — trừ 10đ cho mỗi lần vi phạm.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center border border-white/[0.08] rounded-md bg-[#161616] print:hidden">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSemester({
                            v_2_1_count: Math.max(0, activeSemester.v_2_1_count - 1),
                          })
                        }
                        aria-label="Giảm số vi phạm Mục 2.1"
                        className="p-1.5 text-[#888888] hover:text-white cursor-pointer"
                      >
                        <Minus className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                      <span className="px-2.5 text-xs font-mono tabular-nums text-[#FFFFFF]">
                        {activeSemester.v_2_1_count} lỗi
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSemester({
                            v_2_1_count: activeSemester.v_2_1_count + 1,
                          })
                        }
                        aria-label="Tăng số vi phạm Mục 2.1"
                        className="p-1.5 text-[#888888] hover:text-white cursor-pointer"
                      >
                        <Plus className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[54px] text-right">
                      {formatDrlScore(calc.score21)} / 10đ
                    </span>
                  </div>
                </div>

                {/* 2.2 */}
                <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#FFFFFF]">
                        Mục 2.2
                      </span>
                      <span className="text-xs font-semibold text-[#FFFFFF]">
                        Chấp hành nội quy, quy chế học vụ &amp; thi cử
                      </span>
                    </div>
                    <p className="text-[11px] text-[#888888]">
                      Mặc định 15đ — trừ 5đ cho mỗi lần vi phạm.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center border border-white/[0.08] rounded-md bg-[#161616] print:hidden">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSemester({
                            v_2_2_count: Math.max(0, activeSemester.v_2_2_count - 1),
                          })
                        }
                        aria-label="Giảm số vi phạm Mục 2.2"
                        className="p-1.5 text-[#888888] hover:text-white cursor-pointer"
                      >
                        <Minus className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                      <span className="px-2.5 text-xs font-mono tabular-nums text-[#FFFFFF]">
                        {activeSemester.v_2_2_count} lỗi
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSemester({
                            v_2_2_count: activeSemester.v_2_2_count + 1,
                          })
                        }
                        aria-label="Tăng số vi phạm Mục 2.2"
                        className="p-1.5 text-[#888888] hover:text-white cursor-pointer"
                      >
                        <Plus className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[54px] text-right">
                      {formatDrlScore(calc.score22)} / 15đ
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* MỤC 3 — CHÍNH TRỊ, XH, VH-VN-TT, CÔNG ÍCH (Tối đa 20đ) */}
          <div className="bg-[#111111] border border-white/[0.08] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection(3)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChevronDown
                  className={`w-4 h-4 text-[#888888] transition-transform shrink-0 ${
                    openSections[3] ? '' : '-rotate-90'
                  }`}
                  strokeWidth={1.75}
                />
                <span className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  Mục 3 · Hoạt động Chính trị, XH, VH-VN-TT &amp; Tuyên truyền
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:block w-24 h-1.5 bg-white/[0.08] rounded-[1px] overflow-hidden">
                  <div
                    className="h-full bg-[#0099FF]"
                    style={{ width: `${(calc.section3 / 20) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[64px] text-right">
                  {formatDrlScore(calc.section3)} / 20đ
                </span>
              </div>
            </button>

            {openSections[3] && (
              <div className="border-t border-white/[0.08]">
                {renderSubcategoryBlock(calc.sub31)}
                {renderSubcategoryBlock(calc.sub32)}
                {renderSubcategoryBlock(calc.sub33)}
              </div>
            )}
          </div>

          {/* MỤC 4 — CÔNG DÂN & CỘNG ĐỒNG (Tối đa 25đ) */}
          <div className="bg-[#111111] border border-white/[0.08] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection(4)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChevronDown
                  className={`w-4 h-4 text-[#888888] transition-transform shrink-0 ${
                    openSections[4] ? '' : '-rotate-90'
                  }`}
                  strokeWidth={1.75}
                />
                <span className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  Mục 4 · Phẩm chất công dân &amp; Quan hệ cộng đồng
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:block w-24 h-1.5 bg-white/[0.08] rounded-[1px] overflow-hidden">
                  <div
                    className="h-full bg-[#0099FF]"
                    style={{ width: `${(calc.section4 / 25) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[64px] text-right">
                  {formatDrlScore(calc.section4)} / 25đ
                </span>
              </div>
            </button>

            {openSections[4] && (
              <div className="border-t border-white/[0.08]">
                {/* 4.1 Inline Violation Counter */}
                <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#111111]">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#FFFFFF]">
                        Mục 4.1
                      </span>
                      <span className="text-xs font-semibold text-[#FFFFFF]">
                        Tuần SHCD sinh viên, cập nhật cư trú &amp; ký cam kết
                      </span>
                    </div>
                    <p className="text-[11px] text-[#888888]">
                      Mặc định 15đ — trừ 5đ cho mỗi lần vi phạm / không tham gia.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center border border-white/[0.08] rounded-md bg-[#161616] print:hidden">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSemester({
                            v_4_1_count: Math.max(0, activeSemester.v_4_1_count - 1),
                          })
                        }
                        aria-label="Giảm số vi phạm Mục 4.1"
                        className="p-1.5 text-[#888888] hover:text-white cursor-pointer"
                      >
                        <Minus className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                      <span className="px-2.5 text-xs font-mono tabular-nums text-[#FFFFFF]">
                        {activeSemester.v_4_1_count} lỗi
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveSemester({
                            v_4_1_count: activeSemester.v_4_1_count + 1,
                          })
                        }
                        aria-label="Tăng số vi phạm Mục 4.1"
                        className="p-1.5 text-[#888888] hover:text-white cursor-pointer"
                      >
                        <Plus className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[54px] text-right">
                      {formatDrlScore(calc.score41)} / 15đ
                    </span>
                  </div>
                </div>

                {/* 4.2 Activities */}
                {renderSubcategoryBlock(calc.sub42)}
              </div>
            )}
          </div>

          {/* MỤC 5 — CÁN BỘ LỚP, ĐOÀN–HỘI, THÀNH TÍCH ĐẶC BIỆT (Tối đa 10đ) */}
          <div className="bg-[#111111] border border-white/[0.08] rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection(5)}
              className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ChevronDown
                  className={`w-4 h-4 text-[#888888] transition-transform shrink-0 ${
                    openSections[5] ? '' : '-rotate-90'
                  }`}
                  strokeWidth={1.75}
                />
                <span className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  Mục 5 · Công tác Cán bộ lớp, Đoàn–Hội, CLB &amp; Thành tích đặc biệt
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="hidden sm:block w-24 h-1.5 bg-white/[0.08] rounded-[1px] overflow-hidden">
                  <div
                    className="h-full bg-[#0099FF]"
                    style={{ width: `${(calc.section5 / 10) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-[#FFFFFF] min-w-[64px] text-right">
                  {formatDrlScore(calc.section5)} / 10đ
                </span>
              </div>
            </button>

            {openSections[5] && (
              <div className="border-t border-white/[0.08]">
                {renderSubcategoryBlock(calc.sub51)}
                {renderSubcategoryBlock(calc.sub52)}
              </div>
            )}
          </div>
        </section>

        {/* KHỐI 3 — XUẤT BẢNG KÊ KHAI ĐRL (.CSV UTF-8 / IN PDF) */}
        <section className="bg-[#111111] border border-white/[0.08] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
          <div className="space-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#FFFFFF]">
              Xuất bảng kê khai ĐRL cuối kỳ
            </h3>
            <p className="text-xs text-[#888888]">
              Xuất tệp CSV (UTF-8 chuẩn Excel) hoặc in PDF để đối chiếu và nhập trực tiếp vào cổng đánh giá của trường.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                exportDrlSemesterCsv(activeSemester, semesterActivities);
                onShowToast(
                  `Đã tải xuống bảng kê khai ĐRL ${activeSemester.semester_name} (.csv).`
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
              Xuất bảng kê khai ĐRL (.CSV)
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#111111] border border-white/[0.18] text-[#FFFFFF] hover:bg-white/[0.12] hover:text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" strokeWidth={1.75} />
              In / Lưu PDF
            </button>
          </div>
        </section>

        {/* Proof Image Lightbox Modal */}
        {previewProofUrl && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm print:hidden"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPreviewProofUrl(null);
            }}
          >
            <div className="max-w-2xl w-full bg-[#111111] border border-white/[0.18] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#FFFFFF] truncate">
                  Minh chứng · {previewProofTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewProofUrl(null)}
                  className="p-1 text-[#888888] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
              <div className="p-4 bg-[#161616] flex justify-center">
                <img
                  src={previewProofUrl}
                  alt={previewProofTitle}
                  className="max-h-[70vh] object-contain border border-white/[0.08] rounded"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  } catch (renderErr) {
    const detail =
      renderErr instanceof Error
        ? renderErr.message
        : 'Lỗi không xác định trong quá trình kết xuất giao diện ĐRL.';
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-[#111111] border border-white/[0.18] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-[#888888]">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400" strokeWidth={1.75} />
            <span>ĐIỂM RÈN LUYỆN · KHÔI PHỤC HIỂN THỊ</span>
          </div>
          <p className="text-xs text-[#A1A1AA]">{detail}</p>
          <button
            type="button"
            onClick={onRequestReload}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            Tải lại trang ĐRL
          </button>
        </div>
      </div>
    );
  }
}

export function DrlTrackerView(props: DrlTrackerViewProps) {
  const [reloadNonce, setReloadNonce] = useState(0);

  const handleReset = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  return (
    <DrlErrorBoundary onReset={handleReset}>
      <DrlTrackerContent key={reloadNonce} {...props} onRequestReload={handleReset} />
    </DrlErrorBoundary>
  );
}
