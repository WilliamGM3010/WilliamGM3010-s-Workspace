import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AtomicRule,
  Deliverable,
  DocumentItem,
  KickoffPlaybook,
  NoteItem,
  PlaybookQuizQuestion,
  PlaybookStep,
  PlaybookStepStatus,
  PlaybookStudySection,
  RuleSeverity,
  Space,
  WorkspaceType,
} from '../types/schema';
import {
  generateStudyQuizWithAi,
  PLAYBOOK_TYPE_CATALOG,
} from '../services/playbookGenerator';
import { generateId } from '../services/storage';
import { formatVnDayMonth } from '../utils/format';

interface KickoffPlaybookTabProps {
  space: Space;
  workspaceType: WorkspaceType;
  playbooks: KickoffPlaybook[];
  documents: DocumentItem[];
  notes: NoteItem[];
  deliverables: Deliverable[];
  onOpenWizard: (editingPlaybook?: KickoffPlaybook | null) => void;
  onUpdatePlaybook: (playbook: KickoffPlaybook) => void;
  onDeletePlaybook: (playbookId: string) => void;
  onPushToMasterplan: (playbook: KickoffPlaybook, createdDeliverables: Deliverable[]) => void;
  onCreateNote: (note: NoteItem) => void;
  onAddRule: (rule: AtomicRule) => void;
  onOpenAuditor: (deliverableId?: string) => void;
  onOpenNotesTab: () => void;
  onShowToast?: (message: string) => void;
}

const STATUS_META: Record<
  PlaybookStepStatus,
  { label: string; badgeClass: string }
> = {
  todo: {
    label: 'Chưa làm',
    badgeClass: 'bg-[#161616] text-[#888888] border-white/[0.08]',
  },
  in_progress: {
    label: 'Đang triển khai',
    badgeClass: 'bg-[#111111] text-[#FFFFFF] border-white/[0.18]',
  },
  done: {
    label: 'Hoàn thành',
    badgeClass: 'bg-[#0099FF] text-white border-white/[0.18]',
  },
};

type ActiveQuizState =
  | {
      mode: 'section';
      sectionId: string;
      title: string;
      questions: PlaybookQuizQuestion[];
    }
  | {
      mode: 'final';
      title: string;
      questions: PlaybookQuizQuestion[];
    };

export function KickoffPlaybookTab({
  space,
  workspaceType,
  playbooks,
  documents,
  notes,
  deliverables,
  onOpenWizard,
  onUpdatePlaybook,
  onDeletePlaybook,
  onPushToMasterplan,
  onCreateNote,
  onAddRule,
  onOpenAuditor,
  onOpenNotesTab,
  onShowToast,
}: KickoffPlaybookTabProps) {
  // === 100% React Hooks declared unconditionally at top ===
  const [selectedPlaybookId, setSelectedPlaybookId] = useState<string>('');
  const [newChecklistDrafts, setNewChecklistDrafts] = useState<Record<string, string>>({});
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, string>>({});
  const [lessonSeverity, setLessonSeverity] = useState<Record<string, RuleSeverity>>({});
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionSummary, setNewSectionSummary] = useState('');
  const [showAddSectionForm, setShowAddSectionForm] = useState(false);

  // Interactive Quiz Runner state
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizState | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizGeneratingId, setQuizGeneratingId] = useState<string | null>(null);

  const activePlaybook = useMemo(() => {
    if (playbooks.length === 0) return null;
    if (selectedPlaybookId) {
      const exact = playbooks.find((p) => p.id === selectedPlaybookId);
      if (exact) return exact;
    }
    return playbooks[0];
  }, [playbooks, selectedPlaybookId]);

  const completionStats = useMemo(() => {
    if (!activePlaybook || activePlaybook.steps_json.length === 0) {
      return { doneSteps: 0, totalSteps: 0, percent: 0 };
    }
    const totalSteps = activePlaybook.steps_json.length;
    const doneSteps = activePlaybook.steps_json.filter((s) => s.status === 'done').length;
    const percent = Math.round((doneSteps / totalSteps) * 100);
    return { doneSteps, totalSteps, percent };
  }, [activePlaybook]);

  const studyProgress = useMemo(() => {
    if (!activePlaybook || activePlaybook.study_sections_json.length === 0) {
      return { passedCount: 0, totalCount: 0, allPassed: false };
    }
    const totalCount = activePlaybook.study_sections_json.length;
    const passedCount = activePlaybook.study_sections_json.filter(
      (sec) => sec.quiz_passed || sec.mastered
    ).length;
    return {
      passedCount,
      totalCount,
      allPassed: totalCount > 0 && passedCount === totalCount,
    };
  }, [activePlaybook]);

  const contextExcerpt = useMemo(() => {
    const docBits = documents
      .slice(0, 4)
      .map((d) => `${d.title}: ${d.summary_text || d.content_text.slice(0, 400)}`);
    const noteBits = notes
      .slice(0, 3)
      .map((n) => `${n.title}: ${n.content_json.body.slice(0, 400)}`);
    return [...docBits, ...noteBits].join('\n\n');
  }, [documents, notes]);

  // Empty State
  if (!activePlaybook) {
    return (
      <div className="bg-[#111111] border border-white/[0.08] rounded-xl p-10 text-center space-y-4">
        <div className="inline-flex items-center justify-center w-11 h-11 rounded-full border border-white/[0.18] bg-[#161616] text-[#FFFFFF]">
          <Sparkles className="w-5 h-5" strokeWidth={1.5} />
        </div>
        <div className="space-y-1.5 max-w-lg mx-auto">
          <h2 className="text-lg font-bold tracking-tight text-[#FFFFFF]">
            Chưa có Lộ trình triển khai cho {space.code}
          </h2>
          <p className="text-xs text-[#888888] leading-relaxed">
            Trợ lý Khởi tạo (Smart Kickoff Playbook) sẽ đọc các tài liệu, ghi chú và quy tắc đã có trên web để tự động dựng lộ trình hành động chuẩn hóa — kèm Agenda họp, Outline học sâu + Mini-Quiz và đồng bộ 1 chạm sang Bảng Masterplan.
          </p>
        </div>
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onOpenWizard(null)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            Khởi tạo lộ trình (AI)
          </button>
        </div>
      </div>
    );
  }

  const isWork = workspaceType === 'work';
  const typeMeta = PLAYBOOK_TYPE_CATALOG.find((c) => c.type === activePlaybook.playbook_type);

  const commitPlaybookUpdate = (updater: (pb: KickoffPlaybook) => KickoffPlaybook) => {
    const next = updater(activePlaybook);
    onUpdatePlaybook({
      ...next,
      updated_at: new Date().toISOString(),
    });
  };

  const handleUpdateStep = (stepId: string, patch: Partial<PlaybookStep>) => {
    commitPlaybookUpdate((pb) => ({
      ...pb,
      steps_json: pb.steps_json.map((st) => (st.id === stepId ? { ...st, ...patch } : st)),
    }));
  };

  const handleToggleChecklistItem = (stepId: string, itemId: string) => {
    commitPlaybookUpdate((pb) => ({
      ...pb,
      steps_json: pb.steps_json.map((st) => {
        if (st.id !== stepId) return st;
        const nextChecklist = st.checklist.map((item) =>
          item.id === itemId ? { ...item, done: !item.done } : item
        );
        const allDone =
          nextChecklist.length > 0 && nextChecklist.every((item) => item.done);
        const anyDone = nextChecklist.some((item) => item.done);
        const nextStatus: PlaybookStepStatus = allDone
          ? 'done'
          : anyDone && st.status === 'todo'
            ? 'in_progress'
            : st.status;
        return { ...st, checklist: nextChecklist, status: nextStatus };
      }),
    }));
  };

  const handleAddChecklistItem = (e: FormEvent, stepId: string) => {
    e.preventDefault();
    const text = (newChecklistDrafts[stepId] || '').trim();
    if (!text) return;
    commitPlaybookUpdate((pb) => ({
      ...pb,
      steps_json: pb.steps_json.map((st) =>
        st.id === stepId
          ? {
              ...st,
              checklist: [...st.checklist, { id: generateId('chk'), text, done: false }],
            }
          : st
      ),
    }));
    setNewChecklistDrafts((prev) => ({ ...prev, [stepId]: '' }));
  };

  const handlePushAllToMasterplan = () => {
    if (activePlaybook.synced_to_masterplan) {
      onShowToast?.('Lộ trình này đã được đẩy sang Bảng Masterplan trước đó.');
      return;
    }

    const nowIso = new Date().toISOString();
    const createdDeliverables: Deliverable[] = [];
    const stepDeliverableMap = new Map<string, string>();

    activePlaybook.steps_json.forEach((step, idx) => {
      const delId = generateId('del');
      stepDeliverableMap.set(step.id, delId);
      const dueDateStr = /^\d{4}-\d{2}-\d{2}$/.test(step.suggested_due_at)
        ? step.suggested_due_at
        : activePlaybook.target_deadline;
      const checklistSummary = step.checklist.map((c) => `- ${c.text}`).join('\n');

      createdDeliverables.push({
        id: delId,
        space_id: space.id,
        title: `${String(step.order).padStart(2, '0')}. ${step.title}`,
        start_at: null,
        due_at: `${dueDateStr}T23:59:00+07:00`,
        channel: isWork ? 'Masterplan / Nội bộ' : 'LMS / Học phần',
        submission_url: '',
        required_format: '.pdf',
        naming_pattern: '',
        pipeline_stage:
          step.status === 'done'
            ? isWork
              ? 'Đã nghiệm thu (Approved)'
              : 'Đã hoàn thành nộp bài'
            : isWork
              ? 'Dự thảo (Draft)'
              : 'Chưa bắt đầu',
        direction: 'mine',
        eisenhower_quadrant: idx <= 1 ? 'urgent_important' : 'important',
        color_tag: isWork ? 'forest' : 'ink',
        phase: step.phase || `Giai đoạn ${Math.min(4, Math.ceil((idx + 1) / 2))}`,
        task_group: typeMeta?.shortLabel || 'Lộ trình triển khai',
        sort_order: deliverables.length + idx + 1,
        note: [step.description, checklistSummary].filter(Boolean).join('\n'),
        proof_url: '',
        proof_note: '',
        deadline_history_json: [],
        is_sensitive: isWork,
        created_at: nowIso,
      });
    });

    const updatedPlaybook: KickoffPlaybook = {
      ...activePlaybook,
      synced_to_masterplan: true,
      steps_json: activePlaybook.steps_json.map((st) => ({
        ...st,
        synced_deliverable_id: stepDeliverableMap.get(st.id) || st.synced_deliverable_id || null,
      })),
      updated_at: nowIso,
    };

    onPushToMasterplan(updatedPlaybook, createdDeliverables);
  };

  const handleSaveMeetingAgendaToNote = (step: PlaybookStep) => {
    const nowIso = new Date().toISOString();
    const agendaBody =
      step.meeting_agenda?.trim() ||
      `Agenda cuộc họp cho bước "${step.title}"\n- Mục tiêu:\n- Nội dung thảo luận:\n- Action Items:`;

    const newNote: NoteItem = {
      id: generateId('note'),
      space_id: space.id,
      title: `Họp triển khai · ${step.title} (${formatVnDayMonth(step.suggested_due_at)})`,
      content_json: {
        body: `${agendaBody}\n\n---\nBIÊN BẢN & QUYẾT ĐỊNH SAU CUỘC HỌP:\n- `,
      },
      note_kind: 'meeting',
      attached_document_id: null,
      audio_bookmarks_json: [],
      created_at: nowIso,
      updated_at: nowIso,
    };

    onCreateNote(newNote);
    onShowToast?.('Đã lưu Agenda thành Ghi chú họp trong tab Ghi chép & Họp.');
    onOpenNotesTab();
  };

  const handleExtractLessonToRule = (e: FormEvent, step: PlaybookStep) => {
    e.preventDefault();
    const content = (lessonDrafts[step.id] || '').trim();
    if (!content) return;
    const sev: RuleSeverity = lessonSeverity[step.id] || 'warning';

    const newRule: AtomicRule = {
      id: generateId('rule'),
      space_id: space.id,
      stakeholder_id: space.stakeholder_id,
      content,
      activity_type: isWork ? 'Rút kinh nghiệm dự án' : 'Rút kinh nghiệm học tập',
      note_type:
        sev === 'forbidden'
          ? 'Lỗi trừ điểm'
          : sev === 'tip'
            ? 'Mẹo thực thi'
            : 'Bảng kiểm tra',
      severity: sev,
      check_mode: 'auto',
      scope: 'space',
      visibility: 'private',
      created_at: new Date().toISOString(),
    };

    onAddRule(newRule);
    setLessonDrafts((prev) => ({ ...prev, [step.id]: '' }));
    onShowToast?.('Đã trích xuất bài học vào kho Lưu ý & Quy tắc.');
  };

  // Study Mastery Outline handlers
  const handleToggleSectionMastered = (sectionId: string) => {
    commitPlaybookUpdate((pb) => ({
      ...pb,
      study_sections_json: pb.study_sections_json.map((sec) =>
        sec.id === sectionId ? { ...sec, mastered: !sec.mastered } : sec
      ),
    }));
  };

  const handleAddStudySection = (e: FormEvent) => {
    e.preventDefault();
    if (!newSectionTitle.trim()) return;
    const created: PlaybookStudySection = {
      id: generateId('sec'),
      title: newSectionTitle.trim(),
      summary:
        newSectionSummary.trim() ||
        `Tóm tắt kiến thức trọng tâm cho "${newSectionTitle.trim()}".`,
      key_concepts: ['Khái niệm trọng tâm', 'Ứng dụng thực hành'],
      mastered: false,
      quiz_questions: [],
      quiz_score: null,
      quiz_passed: false,
    };
    commitPlaybookUpdate((pb) => ({
      ...pb,
      study_sections_json: [...pb.study_sections_json, created],
    }));
    setNewSectionTitle('');
    setNewSectionSummary('');
    setShowAddSectionForm(false);
    onShowToast?.(`Đã thêm phần "${created.title}" vào Outline.`);
  };

  const handleOpenSectionQuiz = async (
    section: PlaybookStudySection,
    forceRegenerate = false
  ) => {
    if (!forceRegenerate && section.quiz_questions.length > 0) {
      setActiveQuiz({
        mode: 'section',
        sectionId: section.id,
        title: `Mini-Quiz · ${section.title}`,
        questions: section.quiz_questions,
      });
      setQuizAnswers({});
      setQuizSubmitted(false);
      return;
    }

    setQuizGeneratingId(section.id);
    try {
      const res = await generateStudyQuizWithAi({
        mode: 'section',
        spaceName: space.name,
        workspaceType,
        section,
        allSections: activePlaybook.study_sections_json,
        contextExcerpt,
      });
      commitPlaybookUpdate((pb) => ({
        ...pb,
        study_sections_json: pb.study_sections_json.map((sec) =>
          sec.id === section.id ? { ...sec, quiz_questions: res.questions } : sec
        ),
      }));
      setActiveQuiz({
        mode: 'section',
        sectionId: section.id,
        title: `Mini-Quiz · ${section.title}`,
        questions: res.questions,
      });
      setQuizAnswers({});
      setQuizSubmitted(false);
    } finally {
      setQuizGeneratingId(null);
    }
  };

  const handleOpenFinalExam = async (forceRegenerate = false) => {
    if (!forceRegenerate && activePlaybook.final_exam_json.length > 0) {
      setActiveQuiz({
        mode: 'final',
        title: `Tổng kiểm tra toàn phần · ${space.code}`,
        questions: activePlaybook.final_exam_json,
      });
      setQuizAnswers({});
      setQuizSubmitted(false);
      return;
    }

    setQuizGeneratingId('final');
    try {
      const res = await generateStudyQuizWithAi({
        mode: 'final',
        spaceName: space.name,
        workspaceType,
        allSections: activePlaybook.study_sections_json,
        contextExcerpt,
      });
      commitPlaybookUpdate((pb) => ({
        ...pb,
        final_exam_json: res.questions,
      }));
      setActiveQuiz({
        mode: 'final',
        title: `Tổng kiểm tra toàn phần · ${space.code}`,
        questions: res.questions,
      });
      setQuizAnswers({});
      setQuizSubmitted(false);
    } finally {
      setQuizGeneratingId(null);
    }
  };

  const handleSubmitActiveQuiz = () => {
    if (!activeQuiz || activeQuiz.questions.length === 0) return;
    let correct = 0;
    for (const q of activeQuiz.questions) {
      if (quizAnswers[q.id] === q.correct_index) correct += 1;
    }
    const percent = Math.round((correct / activeQuiz.questions.length) * 100);
    setQuizSubmitted(true);

    if (activeQuiz.mode === 'section') {
      const passed = percent >= 65;
      commitPlaybookUpdate((pb) => {
        const nextSections = pb.study_sections_json.map((sec) =>
          sec.id === activeQuiz.sectionId
            ? {
                ...sec,
                quiz_score: percent,
                quiz_passed: passed || sec.quiz_passed,
                mastered: passed ? true : sec.mastered,
              }
            : sec
        );
        const allSectionsPassed =
          nextSections.length > 0 &&
          nextSections.every((sec) => sec.quiz_passed || sec.mastered);
        const nextSteps = pb.steps_json.map((st) => {
          if (st.is_mini_quiz_step && allSectionsPassed) {
            return { ...st, status: 'done' as PlaybookStepStatus };
          }
          if (st.is_mini_quiz_step && st.status === 'todo') {
            return { ...st, status: 'in_progress' as PlaybookStepStatus };
          }
          return st;
        });
        return {
          ...pb,
          study_sections_json: nextSections,
          steps_json: nextSteps,
        };
      });
      onShowToast?.(
        `Hoàn thành Mini-Quiz: ${correct}/${activeQuiz.questions.length} câu đúng (${percent}%).`
      );
    } else {
      commitPlaybookUpdate((pb) => ({
        ...pb,
        final_exam_score: percent,
        steps_json: pb.steps_json.map((st) =>
          st.is_final_exam_step
            ? {
                ...st,
                status: percent >= 65 ? ('done' as PlaybookStepStatus) : ('in_progress' as PlaybookStepStatus),
              }
            : st
        ),
      }));
      onShowToast?.(
        `Đã lưu điểm Tổng kiểm tra toàn phần: ${correct}/${activeQuiz.questions.length} (${percent}%).`
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Progress & Action Card */}
      <section className="bg-[#111111] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-widest px-2 py-0.5 border border-white/[0.18] rounded text-[#FFFFFF]">
                {typeMeta?.shortLabel || 'LỘ TRÌNH'}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[#888888]">
                Hạn đích: {formatVnDayMonth(activePlaybook.target_deadline)}
              </span>
              {activePlaybook.synced_to_masterplan && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded bg-[#161616] border border-white/[0.08] text-[#FFFFFF]">
                  <Check className="w-3 h-3" strokeWidth={2} />
                  Đã đồng bộ Masterplan
                </span>
              )}
              {activePlaybook.pii_masked_count > 0 && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] px-2 py-0.5 rounded bg-[#161616] border border-white/[0.08] text-[#888888]">
                  <Lock className="w-3 h-3" strokeWidth={1.5} />
                  Đã che {activePlaybook.pii_masked_count} mục PII
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-bold tracking-tight text-[#FFFFFF]">
                {activePlaybook.title}
              </h2>
              {playbooks.length > 1 && (
                <select
                  value={activePlaybook.id}
                  onChange={(e) => setSelectedPlaybookId(e.target.value)}
                  aria-label="Chọn lộ trình khác"
                  className="px-2.5 py-1 text-xs bg-[#161616] border border-white/[0.08] rounded-md text-[#FFFFFF]"
                >
                  {playbooks.map((pb) => (
                    <option key={pb.id} value={pb.id}>
                      {pb.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {activePlaybook.goal && (
              <p className="text-xs text-[#888888] leading-relaxed max-w-2xl">
                {activePlaybook.goal}
              </p>
            )}
          </div>

          {/* 2 Primary Actions + Delete */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePushAllToMasterplan}
              disabled={activePlaybook.synced_to_masterplan}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                activePlaybook.synced_to_masterplan
                  ? 'bg-[#1C1C1C] text-[#888888] border border-white/[0.08] cursor-default'
                  : 'bg-[#0099FF] hover:bg-[#0088EE] text-white cursor-pointer'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              {activePlaybook.synced_to_masterplan
                ? 'Đã đẩy sang Bảng Masterplan'
                : 'Đẩy toàn bộ bước sang Bảng Masterplan'}
            </button>

            <button
              type="button"
              onClick={() => onOpenWizard(activePlaybook)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border-[1.5px] border-white/[0.18] hover:bg-white/[0.12] hover:text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Tái tạo / Điều chỉnh bằng AI
            </button>

            <button
              type="button"
              onClick={() => onDeletePlaybook(activePlaybook.id)}
              title="Xóa lộ trình này"
              aria-label="Xóa lộ trình này"
              className="p-2 text-[#888888] hover:text-red-400 border border-white/[0.08] hover:border-red-500/60 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-[#888888]">
              Tiến độ lộ trình: {completionStats.doneSteps}/{completionStats.totalSteps} chặng hoàn thành
            </span>
            <span className="font-bold text-[#FFFFFF]">{completionStats.percent}%</span>
          </div>
          <div className="w-full h-2 bg-white/[0.08] rounded-[2px] overflow-hidden">
            <div
              className="h-full bg-[#0099FF] transition-all duration-300"
              style={{ width: `${completionStats.percent}%` }}
            />
          </div>
          {activePlaybook.engine_note && (
            <div className="text-[11px] text-[#888888]">{activePlaybook.engine_note}</div>
          )}
        </div>
      </section>

      {/* Vertical Monochrome Timeline */}
      <section className="relative space-y-4">
        {activePlaybook.steps_json.map((step, idx) => {
          const isLast = idx === activePlaybook.steps_json.length - 1;
          const stepNum = String(step.order || idx + 1).padStart(2, '0');
          const statusMeta = STATUS_META[step.status];
          const doneChecks = step.checklist.filter((c) => c.done).length;
          const linkedDeliverableId =
            step.synced_deliverable_id || deliverables[0]?.id || undefined;

          return (
            <div key={step.id} className="relative pl-10 sm:pl-12">
              {/* Vertical Hairline Connector */}
              {!isLast && (
                <div
                  className="absolute left-[15px] sm:left-[17px] top-9 bottom-[-20px] w-px bg-white/[0.10]"
                  aria-hidden="true"
                />
              )}

              {/* Monospace Step Node */}
              <div
                className={`absolute left-0 top-5 w-8 h-8 sm:w-9 sm:h-9 rounded-full border-[1.5px] flex items-center justify-center font-mono text-xs font-bold tabular-nums transition-colors ${
                  step.status === 'done'
                    ? 'bg-[#0099FF] text-white border-white/[0.18]'
                    : step.status === 'in_progress'
                      ? 'bg-[#111111] text-[#FFFFFF] border-white/[0.18]'
                      : 'bg-[#161616] text-[#888888] border-white/[0.08]'
                }`}
              >
                {stepNum}
              </div>

              {/* Step Card */}
              <article className="bg-[#111111] border border-white/[0.08] hover:border-white/[0.22] rounded-xl p-5 space-y-4 transition-colors">
                {/* Step Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#888888]">
                      <span className="uppercase tracking-wider">{step.phase}</span>
                      <span aria-hidden="true">·</span>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <Calendar className="w-3 h-3" strokeWidth={1.5} />
                        <input
                          type="date"
                          value={step.suggested_due_at}
                          onChange={(e) =>
                            handleUpdateStep(step.id, { suggested_due_at: e.target.value })
                          }
                          aria-label={`Ngày đề xuất cho bước ${step.title}`}
                          className="bg-transparent font-mono tabular-nums text-[11px] text-[#FFFFFF] focus:outline-none border-b border-transparent hover:border-white/[0.24] cursor-pointer"
                        />
                      </label>
                    </div>
                    <h3
                      className={`text-base font-bold tracking-tight ${
                        step.status === 'done' ? 'line-through text-[#888888]' : 'text-[#FFFFFF]'
                      }`}
                    >
                      {step.title}
                    </h3>
                    {step.description && (
                      <p className="text-xs text-[#888888] leading-relaxed">{step.description}</p>
                    )}
                  </div>

                  {/* Status Switcher */}
                  <div className="inline-flex items-center border border-white/[0.08] rounded-lg p-0.5 bg-[#161616] shrink-0 self-start">
                    {(['todo', 'in_progress', 'done'] as PlaybookStepStatus[]).map((stKey) => {
                      const active = step.status === stKey;
                      return (
                        <button
                          key={stKey}
                          type="button"
                          onClick={() => handleUpdateStep(step.id, { status: stKey })}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? STATUS_META[stKey].badgeClass + ' border'
                              : 'text-[#888888] hover:text-white'
                          }`}
                        >
                          {STATUS_META[stKey].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sub-Checklist */}
                <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#888888] tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <ClipboardList className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Checklist hành động ({doneChecks}/{step.checklist.length})
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] ${statusMeta.badgeClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {step.checklist.map((item) => (
                      <label
                        key={item.id}
                        className="flex items-start gap-2.5 px-2.5 py-1.5 rounded-md hover:bg-white/[0.06] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={() => handleToggleChecklistItem(step.id, item.id)}
                          className="mt-0.5 accent-[#0099FF] shrink-0 cursor-pointer"
                        />
                        <span
                          className={`leading-snug ${
                            item.done ? 'line-through text-[#888888]' : 'text-[#FFFFFF]'
                          }`}
                        >
                          {item.text}
                        </span>
                      </label>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => handleAddChecklistItem(e, step.id)}
                    className="flex items-center gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={newChecklistDrafts[step.id] || ''}
                      onChange={(e) =>
                        setNewChecklistDrafts((prev) => ({
                          ...prev,
                          [step.id]: e.target.value,
                        }))
                      }
                      placeholder="+ Thêm đầu mục checklist cho bước này..."
                      className="flex-1 px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Thêm
                    </button>
                  </form>
                </div>

                {/* CONTEXTUAL WIDGET 1: MEETING AGENDA + SAVE AS MEETING NOTE */}
                {step.is_meeting_step && (
                  <div className="bg-[#161616] border border-white/[0.08] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FFFFFF]">
                        <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Agenda &amp; Nội dung dự kiến trước buổi họp
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveMeetingAgendaToNote(step)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Lưu thành Ghi chú họp
                      </button>
                    </div>
                    <textarea
                      rows={6}
                      value={step.meeting_agenda || ''}
                      onChange={(e) =>
                        handleUpdateStep(step.id, { meeting_agenda: e.target.value })
                      }
                      placeholder="Nhập Agenda, câu hỏi cần chốt và nội dung dự kiến trước buổi họp..."
                      className="w-full px-3 py-2 text-xs font-sans leading-relaxed bg-[#111111] border border-white/[0.08] focus:border-[#0099FF]/60 rounded-lg focus:outline-none"
                    />
                  </div>
                )}

                {/* CONTEXTUAL WIDGET 2: STUDY MASTERY — OUTLINE SECTIONS & MINI-QUIZ */}
                {activePlaybook.playbook_type === 'study_mastery' &&
                  (step.is_outline_step ||
                    step.is_study_sections_step ||
                    step.is_mini_quiz_step) && (
                    <div className="bg-[#161616] border border-white/[0.08] rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2">
                          <GraduationCap className="w-4 h-4 text-[#FFFFFF]" strokeWidth={1.5} />
                          <span className="text-xs font-bold text-[#FFFFFF]">
                            {step.is_outline_step
                              ? `Outline kiến thức cần học (${activePlaybook.study_sections_json.length} phần)`
                              : step.is_study_sections_step
                                ? 'Học sâu tuần tự từng phần trong Outline'
                                : `Mini-Quiz kiểm tra từng phần (${studyProgress.passedCount}/${studyProgress.totalCount} đạt)`}
                          </span>
                        </div>
                        {step.is_outline_step && (
                          <button
                            type="button"
                            onClick={() => setShowAddSectionForm((v) => !v)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-md cursor-pointer"
                          >
                            <Plus className="w-3 h-3" strokeWidth={1.75} />
                            Thêm phần Outline
                          </button>
                        )}
                      </div>

                      {step.is_outline_step && showAddSectionForm && (
                        <form
                          onSubmit={handleAddStudySection}
                          className="bg-[#111111] border border-white/[0.18] rounded-lg p-3 space-y-2"
                        >
                          <input
                            type="text"
                            required
                            value={newSectionTitle}
                            onChange={(e) => setNewSectionTitle(e.target.value)}
                            placeholder="Tên phần / chương mới (VD: Chương 4: Kiểm định giả thuyết)"
                            className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                          />
                          <input
                            type="text"
                            value={newSectionSummary}
                            onChange={(e) => setNewSectionSummary(e.target.value)}
                            placeholder="Tóm tắt ngắn kiến thức trọng tâm..."
                            className="w-full px-2.5 py-1.5 text-xs bg-[#161616] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowAddSectionForm(false)}
                              className="px-2.5 py-1 text-[11px] text-[#888888] cursor-pointer"
                            >
                              Hủy
                            </button>
                            <button
                              type="submit"
                              className="px-3 py-1 text-[11px] font-medium bg-[#0099FF] text-white rounded-md cursor-pointer"
                            >
                              Lưu phần
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="space-y-2">
                        {activePlaybook.study_sections_json.map((sec, sIdx) => {
                          const isGen = quizGeneratingId === sec.id;
                          return (
                            <div
                              key={sec.id}
                              className="bg-[#111111] border border-white/[0.08] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={sec.mastered}
                                  onChange={() => handleToggleSectionMastered(sec.id)}
                                  aria-label={`Đánh dấu đã học xong ${sec.title}`}
                                  className="mt-1 accent-[#0099FF] shrink-0 cursor-pointer"
                                />
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-[11px] font-semibold text-[#888888] tabular-nums">
                                      P{String(sIdx + 1).padStart(2, '0')}
                                    </span>
                                    <span
                                      className={`text-xs font-bold ${
                                        sec.mastered
                                          ? 'text-[#888888] line-through'
                                          : 'text-[#FFFFFF]'
                                      }`}
                                    >
                                      {sec.title}
                                    </span>
                                    {sec.quiz_score !== null && (
                                      <span className="font-mono text-[10px] tabular-nums px-2 py-0.5 rounded border border-white/[0.18] bg-[#161616] text-[#FFFFFF]">
                                        Quiz: {sec.quiz_score}%
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-[#888888] leading-relaxed">
                                    {sec.summary}
                                  </p>
                                  {sec.key_concepts.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                      {sec.key_concepts.map((kc) => (
                                        <span
                                          key={kc}
                                          className="text-[10px] px-2 py-0.5 bg-[#161616] border border-white/[0.08] rounded text-[#FFFFFF]"
                                        >
                                          {kc}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isGen}
                                  onClick={() => handleOpenSectionQuiz(sec, false)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                >
                                  {isGen ? (
                                    <>
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Đang tạo đề...
                                    </>
                                  ) : (
                                    <>
                                      <BookOpen className="w-3 h-3" strokeWidth={1.5} />
                                      Tạo/Làm bài kiểm tra phần này
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* CONTEXTUAL WIDGET 3: STUDY MASTERY — FINAL MOCK EXAM */}
                {activePlaybook.playbook_type === 'study_mastery' &&
                  step.is_final_exam_step && (
                    <div
                      className={`rounded-xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                        studyProgress.allPassed
                          ? 'bg-[#111111] border-[1.5px] border-white/[0.18]'
                          : 'bg-[#161616] border-white/[0.08]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[#FFFFFF]">
                            Bài Tổng kiểm tra lại toàn phần (Final Mock Test)
                          </span>
                          <span className="font-mono text-[11px] tabular-nums px-2 py-0.5 rounded border border-white/[0.08] bg-[#111111] text-[#FFFFFF]">
                            {studyProgress.passedCount}/{studyProgress.totalCount} phần đã hoàn tất
                          </span>
                          {activePlaybook.final_exam_score !== null && (
                            <span className="font-mono text-[11px] font-bold tabular-nums px-2 py-0.5 rounded bg-[#0099FF] text-white">
                              Điểm gần nhất: {activePlaybook.final_exam_score}%
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#888888] leading-relaxed">
                          {studyProgress.allPassed
                            ? 'Toàn bộ các phần trong Outline đã sẵn sàng. Bạn có thể làm bài Tổng kiểm tra bao phủ toàn bộ học phần ngay bây giờ.'
                            : 'Hoàn thành Mini-Quiz hoặc đánh dấu học xong toàn bộ các phần Outline phía trên để mở khóa chuẩn (hoặc chọn làm thử ngay nếu muốn tự đánh giá đầu vào).'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={quizGeneratingId === 'final'}
                          onClick={() => handleOpenFinalExam(false)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                            studyProgress.allPassed
                              ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
                              : 'bg-[#111111] border border-white/[0.18] text-[#FFFFFF] hover:bg-white/[0.12] hover:text-white'
                          }`}
                        >
                          {quizGeneratingId === 'final' ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Đang tạo đề tổng...
                            </>
                          ) : (
                            <>
                              {!studyProgress.allPassed && (
                                <Lock className="w-3.5 h-3.5" strokeWidth={1.5} />
                              )}
                              Làm bài Tổng kiểm tra toàn phần
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                {/* CONTEXTUAL WIDGET 4: OUTPUT AUDIT / AI QA QUICK JUMP */}
                {step.is_audit_step && (
                  <div className="bg-[#161616] border border-white/[0.08] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#FFFFFF]">
                      <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      <span>
                        Đối chiếu sản phẩm đầu ra với toàn bộ Quy tắc kiểm duyệt của {space.code}.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenAuditor(linkedDeliverableId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Mở cổng AI Kiểm duyệt
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                )}

                {/* CONTEXTUAL WIDGET 5: RETROSPECTIVE -> EXTRACT LESSON TO ATOMIC RULES */}
                {step.is_retrospective_step && (
                  <form
                    onSubmit={(e) => handleExtractLessonToRule(e, step)}
                    className="bg-[#161616] border border-white/[0.08] rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#FFFFFF]">
                      <ShieldAlert className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Rút kinh nghiệm &amp; Đóng gói thành Quy tắc cho các dự án sau
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={lessonDrafts[step.id] || ''}
                        onChange={(e) =>
                          setLessonDrafts((prev) => ({
                            ...prev,
                            [step.id]: e.target.value,
                          }))
                        }
                        placeholder="VD: Luôn chốt bản thiết kế in ấn trước ngày chạy sự kiện ít nhất 48h để kịp test màu..."
                        className="flex-1 px-3 py-1.5 text-xs bg-[#111111] border border-white/[0.08] focus:border-[#0099FF]/60 rounded-md focus:outline-none"
                      />
                      <select
                        value={lessonSeverity[step.id] || 'warning'}
                        onChange={(e) =>
                          setLessonSeverity((prev) => ({
                            ...prev,
                            [step.id]: e.target.value as RuleSeverity,
                          }))
                        }
                        aria-label="Mức độ quy tắc"
                        className="px-2.5 py-1.5 text-xs bg-[#111111] border border-white/[0.08] rounded-md text-[#FFFFFF]"
                      >
                        <option value="forbidden">Cấm kỵ / Bắt buộc</option>
                        <option value="warning">Lưu ý quan trọng</option>
                        <option value="tip">Mẹo tối ưu</option>
                      </select>
                      <button
                        type="submit"
                        disabled={!(lessonDrafts[step.id] || '').trim()}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                        Trích xuất bài học thành Quy tắc (Rules)
                      </button>
                    </div>
                  </form>
                )}
              </article>
            </div>
          );
        })}
      </section>

      {/* INLINE MONOCHROME QUIZ RUNNER MODAL (Mini-Quiz & Final Mock Test) */}
      {activeQuiz && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm backdrop-blur-[1px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setActiveQuiz(null);
          }}
        >
          <div className="w-full max-w-2xl max-h-[88vh] bg-[#111111] border-[1.5px] border-white/[0.18] rounded-xl flex flex-col overflow-hidden text-[#FFFFFF]">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#888888]">
                  {activeQuiz.mode === 'final'
                    ? 'FINAL MOCK TEST · TỔNG KIỂM TRA TOÀN PHẦN'
                    : 'MINI-QUIZ · KIỂM TRA TỪNG PHẦN'}
                </div>
                <h3 className="text-sm font-bold text-[#FFFFFF] truncate mt-0.5">
                  {activeQuiz.title}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={Boolean(quizGeneratingId)}
                  onClick={() => {
                    if (activeQuiz.mode === 'final') {
                      void handleOpenFinalExam(true);
                    } else {
                      const sec = activePlaybook.study_sections_json.find(
                        (s) => s.id === activeQuiz.sectionId
                      );
                      if (sec) void handleOpenSectionQuiz(sec, true);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] bg-[#161616] border border-white/[0.08] hover:border-white/[0.24] rounded-md cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" strokeWidth={1.5} />
                  Đổi bộ câu hỏi (AI)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveQuiz(null)}
                  aria-label="Đóng bài kiểm tra"
                  className="p-1.5 text-[#888888] hover:text-white rounded cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {quizSubmitted && (
                <div className="bg-[#161616] border-[1.5px] border-white/[0.18] rounded-xl p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#FFFFFF] shrink-0" strokeWidth={1.75} />
                    <div>
                      <div className="text-xs font-bold text-[#FFFFFF]">
                        Kết quả chấm điểm tức thì
                      </div>
                      <div className="text-[11px] text-[#888888]">
                        Xem giải thích chi tiết bên dưới từng câu để củng cố kiến thức.
                      </div>
                    </div>
                  </div>
                  <div className="font-mono text-2xl font-bold tabular-nums text-[#FFFFFF]">
                    {Math.round(
                      (activeQuiz.questions.filter(
                        (q) => quizAnswers[q.id] === q.correct_index
                      ).length /
                        Math.max(1, activeQuiz.questions.length)) *
                        100
                    )}
                    %
                  </div>
                </div>
              )}

              {activeQuiz.questions.map((q, qIdx) => {
                const picked = quizAnswers[q.id];
                const isCorrect = quizSubmitted && picked === q.correct_index;
                return (
                  <div
                    key={q.id}
                    className="border border-white/[0.08] rounded-xl p-4 space-y-3 bg-[#111111]"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="font-mono text-xs font-bold tabular-nums text-[#888888] shrink-0 mt-0.5">
                        {String(qIdx + 1).padStart(2, '0')}
                      </span>
                      <p className="text-xs font-semibold text-[#FFFFFF] leading-relaxed">
                        {q.question}
                      </p>
                    </div>

                    <div className="space-y-1.5 pl-6">
                      {q.options.map((opt, oIdx) => {
                        const letter = String.fromCharCode(65 + oIdx);
                        const chosen = picked === oIdx;
                        const isAnswer = q.correct_index === oIdx;

                        let optClass =
                          'bg-[#111111] border-white/[0.08] text-[#FFFFFF] hover:border-white/[0.24]';
                        if (quizSubmitted) {
                          if (isAnswer) {
                            optClass = 'bg-emerald-500/10 border-emerald-500/45 text-[#FFFFFF] font-medium';
                          } else if (chosen && !isAnswer) {
                            optClass = 'bg-red-500/10 border-red-500/50 text-red-400';
                          } else {
                            optClass = 'bg-[#161616] border-white/[0.08] text-[#888888]';
                          }
                        } else if (chosen) {
                          optClass = 'bg-[#0099FF] border-white/[0.18] text-white font-medium';
                        }

                        return (
                          <button
                            key={oIdx}
                            type="button"
                            disabled={quizSubmitted}
                            onClick={() =>
                              setQuizAnswers((prev) => ({ ...prev, [q.id]: oIdx }))
                            }
                            className={`w-full text-left px-3 py-2 text-xs rounded-lg border transition-colors flex items-start gap-2.5 cursor-pointer disabled:cursor-default ${optClass}`}
                          >
                            <span className="font-mono text-[11px] font-semibold shrink-0">
                              {letter}.
                            </span>
                            <span className="leading-snug">{opt}</span>
                          </button>
                        );
                      })}
                    </div>

                    {quizSubmitted && (
                      <div className="ml-6 px-3 py-2 rounded-lg bg-[#161616] border border-white/[0.08] text-[11px] leading-relaxed text-[#FFFFFF]">
                        <span className="font-mono font-semibold mr-1.5">
                          {isCorrect ? 'ĐÚNG ·' : 'GIẢI THÍCH ·'}
                        </span>
                        {q.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="px-6 py-4 bg-[#161616] border-t border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="font-mono text-[11px] tabular-nums text-[#888888]">
                Đã chọn {Object.keys(quizAnswers).length}/{activeQuiz.questions.length} câu
              </div>
              <div className="flex items-center gap-2">
                {quizSubmitted ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setQuizAnswers({});
                        setQuizSubmitted(false);
                      }}
                      className="px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-lg cursor-pointer"
                    >
                      Làm lại
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveQuiz(null)}
                      className="px-4 py-2 text-xs font-medium bg-[#0099FF] text-white rounded-lg cursor-pointer"
                    >
                      Đóng &amp; Tiếp tục lộ trình
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={Object.keys(quizAnswers).length === 0}
                    onClick={handleSubmitActiveQuiz}
                    className="px-4 py-2 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg cursor-pointer disabled:opacity-40"
                  >
                    Nộp bài &amp; Chấm điểm ngay
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
