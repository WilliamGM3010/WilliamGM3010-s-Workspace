import type {
  AtomicRule,
  DocumentItem,
  KickoffPlaybook,
  NoteItem,
  PlaybookQuizQuestion,
  PlaybookStep,
  PlaybookStudySection,
  PlaybookType,
  Space,
  WorkspaceType,
} from '../types/schema';
import { addDaysToDateKey, toVnDateKey } from '../utils/format';
import { generateId } from './storage';

export interface PlaybookTypeOption {
  type: PlaybookType;
  label: string;
  shortLabel: string;
  stageCountLabel: string;
  recommendedFor: WorkspaceType | 'both';
  description: string;
  stageTitles: string[];
}

export const PLAYBOOK_TYPE_CATALOG: PlaybookTypeOption[] = [
  {
    type: 'event_activity',
    label: 'Triển khai Hoạt động / Sự kiện',
    shortLabel: 'Hoạt động / Sự kiện',
    stageCountLabel: '8 chặng chuẩn',
    recommendedFor: 'work',
    description:
      'Bám sát quy trình 8 chặng từ Masterplan, Họp triển khai kèm Agenda, Phân công, Bám deadline, Nghiệm thu Output, Rehearsal đến Tổng kết.',
    stageTitles: [
      'Xây dựng Masterplan',
      'Họp triển khai',
      'Phân công nhiệm vụ',
      'Theo dõi & bám sát tiến độ deadline liên tục',
      'Nghiệm thu Output',
      'Rehearsal các buổi (nếu có) / Chạy thử (Test)',
      'Triển khai & Ra kết quả chính thức',
      'Báo cáo tổng kết & Rút kinh nghiệm',
    ],
  },
  {
    type: 'study_mastery',
    label: 'Học môn mới & Ôn thi',
    shortLabel: 'Học & Ôn thi',
    stageCountLabel: '5 chặng khép kín',
    recommendedFor: 'study',
    description:
      'Quy trình 5 chặng: Gom tài liệu -> Xây dựng Outline kiến thức -> Học sâu từng phần -> Mini-Quiz từng phần -> Tổng kiểm tra toàn phần.',
    stageTitles: [
      'Research tài liệu đã học, ghi chú & nạp lên Kho tài liệu web',
      'Xây dựng Outline kiến thức cần học',
      'Học sâu từng phần một',
      'Kiểm tra từng phần một (Mini-Quiz)',
      'Tổng kiểm tra lại toàn phần (Final Mock Test)',
    ],
  },
  {
    type: 'nckh',
    label: 'Nghiên cứu khoa học (NCKH)',
    shortLabel: 'NCKH',
    stageCountLabel: '7 chặng chuẩn',
    recommendedFor: 'study',
    description:
      'Từ Chốt đề tài & Tổng quan, Đề cương & Phương pháp, Dữ liệu, Phân tích, Toàn văn đến AI Audit bảng biểu & Rehearsal phản biện.',
    stageTitles: [
      'Chốt đề tài & Tổng quan tài liệu',
      'Đề cương & Phương pháp',
      'Thu thập & Làm sạch dữ liệu',
      'Phân tích dữ liệu',
      'Viết toàn văn & Trích dẫn',
      'AI Audit hình thức/bảng biểu',
      'Slide & Rehearsal phản biện',
    ],
  },
  {
    type: 'essay',
    label: 'Làm Tiểu luận',
    shortLabel: 'Tiểu luận',
    stageCountLabel: '6 chặng chuẩn',
    recommendedFor: 'study',
    description:
      'Từ Phân tích Rubric, Gom nguồn học thuật, Dàn ý chi tiết, Viết nháp từng phần, Biên tập định dạng đến AI Audit & Nộp bài.',
    stageTitles: [
      'Phân tích đề bài & Rubric',
      'Gom nguồn tham khảo',
      'Lập Dàn ý chi tiết',
      'Viết nháp từng phần',
      'Biên tập & Chuẩn hóa định dạng',
      'AI Audit & Nộp bài',
    ],
  },
  {
    type: 'report',
    label: 'Làm Báo cáo chuyên môn / Thực tập',
    shortLabel: 'Báo cáo chuyên môn',
    stageCountLabel: '6 chặng chuẩn',
    recommendedFor: 'work',
    description:
      'Từ Chốt Brief & Cấu trúc, Số liệu minh chứng, Biểu đồ & Insight, Executive Summary đến AI QA đối chiếu Brief & Bàn giao.',
    stageTitles: [
      'Chốt Brief & Cấu trúc',
      'Thu thập số liệu & Minh chứng',
      'Biểu đồ & Insight',
      'Soạn thảo & Executive Summary',
      'AI QA đối chiếu Brief & Duyệt nội bộ',
      'Revision & Bàn giao',
    ],
  },
  {
    type: 'custom',
    label: 'Lộ trình tùy chỉnh',
    shortLabel: 'Tùy chỉnh',
    stageCountLabel: '5–7 chặng linh hoạt',
    recommendedFor: 'both',
    description:
      'AI tự thiết kế cấu trúc chặng phù hợp với mô tả mục tiêu riêng và tài liệu bạn chọn làm ngữ cảnh tham chiếu.',
    stageTitles: [],
  },
];

export interface PlaybookContextItem {
  id: string;
  kind: 'document' | 'note' | 'rule';
  title: string;
  sourceSpaceCode: string;
  excerpt: string;
}

export interface GeneratePlaybookParams {
  existingPlaybookId?: string;
  ownerId: string;
  space: Space;
  workspaceType: WorkspaceType;
  playbookType: PlaybookType;
  customTypeLabel?: string;
  goal: string;
  targetDeadline: string; // YYYY-MM-DD
  selectedDocuments: DocumentItem[];
  selectedNotes: NoteItem[];
  selectedRules: AtomicRule[];
  allSpacesMap: Map<string, Space>;
  applyPiiMasking: boolean;
}

function maskPiiClientSide(text: string): { masked: string; count: number } {
  let count = 0;
  let masked = text || '';
  masked = masked.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
    count += 1;
    return '[EMAIL_ĐÃ_ẨN]';
  });
  masked = masked.replace(
    /(?:\$\s*\d[\d,.]*(?:\s*(?:k|m|b|million|billion))?|\b\d[\d.,]*\s*(?:VNĐ|VND|vnđ|vnd|USD|usd|triệu(?:\s*đồng)?|tỷ(?:\s*đồng)?|tỉ(?:\s*đồng)?|đồng|đ)\b)/g,
    () => {
      count += 1;
      return '[GIÁ_TRỊ_ĐÃ_ẨN]';
    }
  );
  masked = masked.replace(/(?<!\d)(?:\+84|0)(?:3|5|7|8|9)\d(?:[\s.-]?\d){7,8}(?!\d)/g, () => {
    count += 1;
    return '[SĐT_ĐÃ_ẨN]';
  });
  masked = masked.replace(/(?<!\d)\d{9,12}(?!\d)/g, () => {
    count += 1;
    return '[SỐ_ĐỊNH_DANH_ĐÃ_ẨN]';
  });
  return { masked, count };
}

function diffDaysBetweenKeys(startKey: string, endKey: string): number {
  const s = new Date(`${startKey}T12:00:00Z`).getTime();
  const e = new Date(`${endKey}T12:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 14;
  return Math.max(1, Math.round((e - s) / (24 * 60 * 60 * 1000)));
}

function computeDistributedDates(targetDeadline: string, count: number): string[] {
  const todayKey = toVnDateKey(new Date().toISOString());
  const totalDays = Math.max(count, diffDaysBetweenKeys(todayKey, targetDeadline));
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    if (i === count - 1) {
      dates.push(targetDeadline);
    } else {
      const ratio = (i + 1) / count;
      const offset = Math.max(0, Math.min(totalDays, Math.round(totalDays * ratio)));
      const candidate = addDaysToDateKey(todayKey, offset);
      dates.push(candidate > targetDeadline ? targetDeadline : candidate);
    }
  }
  return dates;
}

function extractTopicsFromContext(
  space: Space,
  docs: DocumentItem[],
  notes: NoteItem[]
): Array<{ title: string; summary: string; keyConcepts: string[] }> {
  const topics: Array<{ title: string; summary: string; keyConcepts: string[] }> = [];

  for (const doc of docs.slice(0, 4)) {
    const rawSnippet = (doc.summary_text || doc.content_text || '').trim();
    const lines = rawSnippet
      .split(/[\n.!?]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8);
    const keyConcepts = (doc.tags_array.length > 0 ? doc.tags_array : lines.slice(0, 3)).map((c) =>
      c.slice(0, 65)
    );
    topics.push({
      title: doc.title.slice(0, 90),
      summary:
        lines.slice(0, 2).join('. ') ||
        `Hệ thống hóa các kiến thức trọng tâm và ví dụ ứng dụng trong "${doc.title}".`,
      keyConcepts:
        keyConcepts.length > 0
          ? keyConcepts
          : ['Khái niệm nền tảng', 'Cơ chế cốt lõi', 'Tình huống vận dụng'],
    });
  }

  for (const note of notes.slice(0, 3)) {
    if (topics.length >= 4) break;
    const body = (note.content_json?.body || '').trim();
    const lines = body
      .split(/\n+/)
      .map((l) => l.replace(/^[-*#\d.)\s]+/, '').trim())
      .filter((l) => l.length >= 6);
    topics.push({
      title: note.title.slice(0, 90),
      summary:
        lines.slice(0, 2).join('. ') ||
        `Tổng hợp luận điểm quan trọng từ ghi chú "${note.title}".`,
      keyConcepts:
        lines.slice(0, 3).map((l) => l.slice(0, 60)) || ['Ý chính bài giảng', 'Lưu ý thi cử'],
    });
  }

  if (topics.length < 3) {
    const defaults = [
      {
        title: `Phần 1: Khung lý thuyết & Khái niệm nền tảng (${space.code})`,
        summary: `Nắm chắc định nghĩa, mô hình cốt lõi và phạm vi ứng dụng của học phần ${space.name}.`,
        keyConcepts: ['Định nghĩa trọng tâm', 'Khung mô hình cơ bản', 'Phân biệt thuật ngữ dễ nhầm'],
      },
      {
        title: `Phần 2: Phương pháp phân tích & Công cụ thực hành (${space.code})`,
        summary: `Thực hành quy trình giải bài tập, công thức tính toán và đọc hiểu tình huống trọng tâm.`,
        keyConcepts: ['Quy trình từng bước', 'Công thức / tiêu chuẩn đánh giá', 'Lỗi tính toán thường gặp'],
      },
      {
        title: `Phần 3: Ứng dụng tổng hợp & Tình huống đề thi (${space.code})`,
        summary: `Tổng hợp dạng câu hỏi phân loại cao, case study thực tế và chiến lược trình bày tối đa điểm.`,
        keyConcepts: ['Case study tổng hợp', 'Lập luận phản biện', 'Cấu trúc trình bày đạt chuẩn'],
      },
    ];
    for (const def of defaults) {
      if (topics.length >= 3) break;
      topics.push(def);
    }
  }

  return topics.slice(0, 5);
}

export function buildLocalQuizQuestions(params: {
  mode: 'section' | 'final';
  spaceName: string;
  sectionTitle?: string;
  sectionSummary?: string;
  keyConcepts?: string[];
  sections?: PlaybookStudySection[];
}): PlaybookQuizQuestion[] {
  if (params.mode === 'final') {
    const sections = params.sections || [];
    const pool: PlaybookQuizQuestion[] = [];
    sections.forEach((sec, idx) => {
      const concept = sec.key_concepts[0] || sec.title;
      const concept2 = sec.key_concepts[1] || 'cách vận dụng thực tế';
      pool.push({
        id: generateId('fq'),
        question: `[Phần ${idx + 1}: ${sec.title}] Đâu là mục tiêu cốt lõi cần đảm bảo khi nắm vững "${concept}" trong học phần ${params.spaceName}?`,
        options: [
          `Hiểu bản chất, phân biệt ranh giới áp dụng và liên kết được với ${concept2}`,
          'Chỉ ghi nhớ thuộc lòng định nghĩa mà không cần đối chiếu ví dụ hay điều kiện áp dụng',
          'Bỏ qua các giả định nền tảng và áp dụng máy móc cho mọi tình huống',
          'Chỉ tập trung vào chi tiết phụ thay vì cấu trúc lập luận chính',
        ],
        correct_index: 0,
        explanation: `Để đạt điểm cao ở "${sec.title}", cần hiểu rõ bản chất của "${concept}", điều kiện áp dụng và mối liên hệ với ${concept2}.`,
      });
      if (sec.quiz_questions[0]) {
        pool.push({
          ...sec.quiz_questions[0],
          id: generateId('fq'),
        });
      }
    });

    if (pool.length < 4) {
      pool.push(
        {
          id: generateId('fq'),
          question: `Khi làm bài tổng hợp môn ${params.spaceName}, bước nào giúp hạn chế tối đa lỗi lạc đề hoặc thiếu luận cứ?`,
          options: [
            'Phân rã yêu cầu đề theo đúng Outline kiến thức, xác định khung lý thuyết rồi mới triển khai dẫn chứng',
            'Viết ngay mọi kiến thức nhớ được theo cảm tính mà không lập dàn ý',
            'Chỉ nêu kết luận ngắn gọn và bỏ qua bước lập luận trung gian',
            'Dùng ví dụ không liên quan đến phạm vi môn học để tăng độ dài bài',
          ],
          correct_index: 0,
          explanation:
            'Đối chiếu đề bài với Outline đã học giúp bảo đảm đủ ý trọng tâm, đúng thuật ngữ chuyên ngành và chặt chẽ về logic.',
        },
        {
          id: generateId('fq'),
          question: 'Khi gặp câu hỏi tình huống (Case Study) kết hợp nhiều chương, hướng tiếp cận nào hiệu quả nhất?',
          options: [
            'Xác định biến số / vấn đề cốt lõi, chọn mô hình phù hợp nhất rồi chỉ rõ ưu-nhược điểm khi áp dụng',
            'Liệt kê toàn bộ tên các chương trong giáo trình mà không phân tích dữ kiện',
            'Bỏ qua dữ kiện số liệu trong đề và trả lời thuần lý thuyết',
            'Chọn ngẫu nhiên một công thức mà không kiểm tra điều kiện biên',
          ],
          correct_index: 0,
          explanation:
            'Phân tích dữ kiện gắn với mô hình đúng điều kiện biên là tiêu chí chấm điểm chính của các câu hỏi tổng hợp.',
        }
      );
    }

    return pool.slice(0, 8);
  }

  const title = params.sectionTitle || 'Kiến thức trọng tâm';
  const concepts =
    params.keyConcepts && params.keyConcepts.length > 0
      ? params.keyConcepts
      : ['Khái niệm nền tảng', 'Quy trình phân tích', 'Điều kiện áp dụng'];

  return [
    {
      id: generateId('sq'),
      question: `Trong "${title}", yếu tố nào phản ánh đúng nhất vai trò của "${concepts[0]}"?`,
      options: [
        `Là nền tảng giúp định hướng phân tích và giải quyết đúng trọng tâm của ${title}`,
        'Là phần thông tin tham khảo thêm, không liên quan đến kết quả đánh giá cuối cùng',
        'Chỉ có ý nghĩa khi bỏ qua toàn bộ các khái niệm đi kèm khác',
        'Có thể thay thế bằng nhận định chủ quan không cần căn cứ tài liệu',
      ],
      correct_index: 0,
      explanation: `"${concepts[0]}" là mắt xích cốt lõi của "${title}" và thường xuyên xuất hiện trong câu hỏi nhận diện bản chất.`,
    },
    {
      id: generateId('sq'),
      question: `Khi áp dụng "${concepts[1] || concepts[0]}" vào bài tập thực hành của "${title}", lỗi phổ biến nào cần tránh nhất?`,
      options: [
        'Áp dụng công thức / khung lý thuyết nhưng không kiểm tra điều kiện giả định và ngữ cảnh dữ liệu',
        'Đối chiếu lại kết quả với tiêu chí đánh giá và giải thích ý nghĩa thực tiễn',
        'Tóm tắt các bước thực hiện rõ ràng, mạch lạc trước khi đưa kết luận',
        'Kiểm tra sự nhất quán giữa giả thuyết ban đầu và bằng chứng thu được',
      ],
      correct_index: 0,
      explanation:
        'Bỏ qua điều kiện giả định và ngữ cảnh dữ liệu là nguyên nhân chính khiến kết luận bị sai bản chất dù tính toán bề ngoài đúng.',
    },
    {
      id: generateId('sq'),
      question: `Đâu là cách tự kiểm chứng nhanh xem bạn đã thực sự nắm vững "${title}" hay chưa?`,
      options: [
        `Tự diễn đạt lại "${concepts[0]}" bằng ngôn ngữ của mình và giải thích được ví dụ thực tế mà không nhìn tài liệu`,
        'Đọc lướt slide một lần và đánh dấu đã hiểu ngay lập tức',
        'Chỉ sao chép nguyên văn định nghĩa vào vở mà không tự đặt câu hỏi phản biện',
        'Chờ đến sát ngày thi mới xem lại toàn bộ nội dung một lượt',
      ],
      correct_index: 0,
      explanation:
        'Kỹ thuật tự diễn giải (Active Recall / Feynman) giúp phát hiện ngay lỗ hổng hiểu biết trước khi bước sang phần tiếp theo.',
    },
  ];
}

function buildMeetingAgendaTemplate(
  space: Space,
  goal: string,
  targetDeadline: string,
  docTitles: string[],
  ruleSnippets: string[]
): string {
  return [
    `AGENDA & NỘI DUNG DỰ KIẾN — HỌP TRIỂN KHAI [${space.code}] ${space.name}`,
    `Mục tiêu chính: ${goal || `Thống nhất phạm vi, mốc tiến độ và tiêu chuẩn nghiệm thu trước ngày ${targetDeadline}.`}`,
    '',
    '1. Bối cảnh & Mục tiêu đầu ra (10 phút):',
    `- Rà soát yêu cầu cốt lõi và ngày đích (${targetDeadline}).`,
    docTitles.length > 0
      ? `- Đối chiếu tài liệu nền tảng đã nạp: ${docTitles.slice(0, 3).join('; ')}.`
      : '- Chốt đầu mối tổng hợp toàn bộ tài liệu gốc lên Kho tài liệu.',
    '',
    '2. Chốt Masterplan & Đường găng tiến độ (15 phút):',
    '- Thống nhất các mốc kiểm duyệt trung gian (T-7, T-3, T-1) và tiêu chí bàn giao từng chặng.',
    '- Khoanh vùng các điểm rủi ro hoặc phụ thuộc đối tác / bên thứ ba.',
    '',
    '3. Phân công PIC & Quy tắc phối hợp (15 phút):',
    '- Gán rõ người chịu trách nhiệm chính (PIC) cho từng nhóm việc.',
    ruleSnippets.length > 0
      ? `- Nhắc lại quy tắc bắt buộc từ kho lưu ý: ${ruleSnippets[0]}.`
      : '- Thống nhất chuẩn đặt tên file, kênh báo cáo tiến độ và khung giờ check-in.',
    '',
    '4. Câu hỏi cần chốt ngay trong buổi họp & Action Items (10 phút):',
    '- Chốt ngân sách / nguồn lực / tài liệu còn thiếu.',
    '- Ấn định lịch nghiệm thu Output và lịch Rehearsal / chạy thử.',
  ].join('\n');
}

function buildLocalFallbackPlaybook(
  params: GeneratePlaybookParams,
  reasonNote: string,
  piiMaskedCount: number
): KickoffPlaybook {
  const {
    existingPlaybookId,
    ownerId,
    space,
    workspaceType,
    playbookType,
    customTypeLabel,
    goal,
    targetDeadline,
    selectedDocuments,
    selectedNotes,
    selectedRules,
  } = params;

  const docTitles = selectedDocuments.map((d) => d.title);
  const noteTitles = selectedNotes.map((n) => n.title);
  const ruleSnippets = selectedRules.map((r) => r.content.slice(0, 90));
  const contextLead =
    docTitles[0] || noteTitles[0] || `${space.code} — ${space.name}`;
  const nowIso = new Date().toISOString();

  let steps: PlaybookStep[] = [];
  let studySections: PlaybookStudySection[] = [];
  let finalExam: PlaybookQuizQuestion[] = [];

  if (playbookType === 'event_activity') {
    const dates = computeDistributedDates(targetDeadline, 8);
    const agenda = buildMeetingAgendaTemplate(
      space,
      goal,
      targetDeadline,
      docTitles,
      ruleSnippets
    );
    steps = [
      {
        id: generateId('step'),
        order: 1,
        phase: 'Giai đoạn 1 · Lập kế hoạch',
        title: 'Xây dựng Masterplan',
        description: `Thiết lập cấu trúc tổng thể, mốc thời gian lùi từ ${targetDeadline} và danh mục hạng mục đầu ra bám sát "${contextLead}".`,
        suggested_due_at: dates[0],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: `Rà soát yêu cầu cốt lõi từ "${contextLead}" và mục tiêu triển khai`, done: false },
          { id: generateId('chk'), text: `Phân rã toàn bộ hạng mục công việc theo từng giai đoạn đến ${targetDeadline}`, done: false },
          { id: generateId('chk'), text: 'Xác định đường găng tiến độ, ngân sách dự kiến và đầu mục rủi ro chính', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 2,
        phase: 'Giai đoạn 1 · Khởi động',
        title: 'Họp triển khai',
        description: 'Tổ chức buổi Kickoff thống nhất Masterplan, tiêu chuẩn chất lượng và chốt toàn bộ câu hỏi mở trước khi thực thi.',
        suggested_due_at: dates[1],
        status: 'todo',
        is_meeting_step: true,
        meeting_agenda: agenda,
        checklist: [
          { id: generateId('chk'), text: 'Gửi trước Agenda & bản nháp Masterplan cho các thành viên liên quan', done: false },
          { id: generateId('chk'), text: 'Thống nhất định nghĩa hoàn thành (DoD) và quy tắc phối hợp', done: false },
          { id: generateId('chk'), text: 'Lưu biên bản cuộc họp thành Ghi chú họp chính thức ngay sau buổi họp', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 3,
        phase: 'Giai đoạn 2 · Phân bổ nguồn lực',
        title: 'Phân công nhiệm vụ',
        description: 'Gắn rõ đầu mối phụ trách (PIC), đầu ra cụ thể (Output) và hạn nộp trung gian cho từng mảng việc.',
        suggested_due_at: dates[2],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: 'Gán đúng 1 người chịu trách nhiệm chính (PIC) cho từng dòng trên Masterplan', done: false },
          { id: generateId('chk'), text: 'Xác nhận link thư mục lưu Output và chuẩn đặt tên tệp đồng nhất', done: false },
          { id: generateId('chk'), text: 'Xác nhận khối lượng công việc cân bằng và không trùng lịch cao điểm', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 4,
        phase: 'Giai đoạn 2 · Thực thi',
        title: 'Theo dõi & bám sát tiến độ deadline liên tục',
        description: 'Duy trì nhịp kiểm tra tiến độ định kỳ, gỡ vướng sớm các hạng mục Waiting-For hoặc có nguy cơ trễ hạn.',
        suggested_due_at: dates[3],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: 'Check-in nhanh tiến độ theo chu kỳ 48h và cập nhật trạng thái trên Bảng Masterplan', done: false },
          { id: generateId('chk'), text: 'Nhắc sớm các đầu việc phụ thuộc đối tác / bên thứ ba (Waiting-For)', done: false },
          { id: generateId('chk'), text: 'Xử lý kịp thời các hạng mục chạm ngưỡng cảnh báo tiến độ', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 5,
        phase: 'Giai đoạn 3 · Kiểm soát chất lượng',
        title: 'Nghiệm thu Output',
        description: 'Kiểm tra chéo toàn bộ sản phẩm đầu ra (nội dung, thiết kế, kịch bản, số liệu) đối chiếu với Quy tắc & Brief.',
        suggested_due_at: dates[4],
        status: 'todo',
        is_audit_step: true,
        checklist: [
          { id: generateId('chk'), text: 'Chạy AI Kiểm duyệt đối chiếu toàn bộ quy tắc bắt buộc của không gian', done: false },
          { id: generateId('chk'), text: 'Kiểm tra lỗi chính tả, nhận diện thương hiệu, link đính kèm và định dạng xuất bản', done: false },
          { id: generateId('chk'), text: 'Chốt phiên bản Final (vFinal) và khóa chỉnh sửa cho các ấn phẩm quan trọng', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 6,
        phase: 'Giai đoạn 3 · Chạy thử',
        title: 'Rehearsal các buổi (nếu có) / Chạy thử (Test)',
        description: 'Tổng duyệt kịch bản, thiết bị, đường truyền và phương án dự phòng (Plan B) trước giờ triển khai chính thức.',
        suggested_due_at: dates[5],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: 'Chạy thử toàn bộ luồng chương trình / kỹ thuật theo đúng thời lượng thực tế', done: false },
          { id: generateId('chk'), text: 'Kiểm tra thiết bị trình chiếu, âm thanh, link đăng ký / biểu mẫu thu thập dữ liệu', done: false },
          { id: generateId('chk'), text: 'Chốt kịch bản xử lý sự cố (Plan B) và danh sách liên hệ khẩn cấp', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 7,
        phase: 'Giai đoạn 4 · Về đích',
        title: 'Triển khai & Ra kết quả chính thức',
        description: `Vận hành chính thức hoạt động / sự kiện "${space.name}" theo kịch bản đã duyệt và thu thập minh chứng kết quả.`,
        suggested_due_at: dates[6],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: 'Kích hoạt vận hành theo timeline giờ chạy và phân vị trí trực chốt', done: false },
          { id: generateId('chk'), text: 'Ghi nhận số liệu tham gia, hình ảnh/minh chứng và phản hồi trực tiếp', done: false },
          { id: generateId('chk'), text: 'Hoàn tất bàn giao kết quả đầu ra chính thức tới các bên liên quan', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 8,
        phase: 'Giai đoạn 4 · Đóng dự án',
        title: 'Báo cáo tổng kết & Rút kinh nghiệm',
        description: 'Tổng hợp KPI đạt được, hoàn tất lưu trữ tài liệu và trích xuất bài học thành Quy tắc để các lần sau chạy mượt hơn.',
        suggested_due_at: dates[7],
        status: 'todo',
        is_retrospective_step: true,
        checklist: [
          { id: generateId('chk'), text: 'Lập báo cáo tổng kết so sánh KPI thực tế so với mục tiêu ban đầu', done: false },
          { id: generateId('chk'), text: 'Lưu trữ toàn bộ file Final, hóa đơn/chứng từ và hình ảnh vào Kho tài liệu', done: false },
          { id: generateId('chk'), text: 'Rút ra 2–3 bài học kinh nghiệm thực tế và lưu thành Quy tắc (Rules)', done: false },
        ],
      },
    ];
  } else if (playbookType === 'study_mastery') {
    const dates = computeDistributedDates(targetDeadline, 5);
    const extracted = extractTopicsFromContext(space, selectedDocuments, selectedNotes);
    studySections = extracted.map((t) => ({
      id: generateId('sec'),
      title: t.title,
      summary: t.summary,
      key_concepts: t.keyConcepts,
      mastered: false,
      quiz_questions: buildLocalQuizQuestions({
        mode: 'section',
        spaceName: space.name,
        sectionTitle: t.title,
        sectionSummary: t.summary,
        keyConcepts: t.keyConcepts,
      }),
      quiz_score: null,
      quiz_passed: false,
    }));
    finalExam = buildLocalQuizQuestions({
      mode: 'final',
      spaceName: space.name,
      sections: studySections,
    });

    steps = [
      {
        id: generateId('step'),
        order: 1,
        phase: 'Chặng 01 · Thu thập',
        title: 'Research tài liệu đã học, ghi chú & nạp lên Kho tài liệu web',
        description: `Gom toàn bộ giáo trình, slide bài giảng, đề cương và ghi chú của môn ${space.code} lên Kho tài liệu để hệ thống lập chỉ mục ngữ nghĩa.`,
        suggested_due_at: dates[0],
        status: selectedDocuments.length > 0 ? 'done' : 'todo',
        checklist: [
          { id: generateId('chk'), text: `Tải đầy đủ slide, giáo trình và đề cương môn ${space.code} lên tab Tài liệu`, done: selectedDocuments.length > 0 },
          { id: generateId('chk'), text: 'Tổng hợp ghi chú trọng tâm của giảng viên và các lưu ý thi cử', done: selectedNotes.length > 0 },
          { id: generateId('chk'), text: 'Gắn thẻ giai đoạn (Giữa kỳ / Cuối kỳ) cho từng tài liệu để dễ tìm kiếm', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 2,
        phase: 'Chặng 02 · Hệ thống hóa',
        title: 'Xây dựng Outline kiến thức cần học',
        description: `Phân rã kiến thức môn ${space.name} thành ${studySections.length} phần rõ ràng để học tuần tự không bị ngợp.`,
        suggested_due_at: dates[1],
        status: 'in_progress',
        is_outline_step: true,
        checklist: [
          { id: generateId('chk'), text: `Kiểm tra và tinh chỉnh ${studySections.length} phần trong Outline kiến thức bên dưới`, done: false },
          { id: generateId('chk'), text: 'Đánh dấu rõ các khái niệm cốt lõi và công thức dễ ra đề ở từng phần', done: false },
          { id: generateId('chk'), text: 'Sắp xếp thứ tự ưu tiên từ phần nền tảng đến phần vận dụng nâng cao', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 3,
        phase: 'Chặng 03 · Học sâu',
        title: 'Học sâu từng phần một',
        description: 'Tập trung hoàn thành từng phần trong Outline theo phương pháp Active Recall — xong chắc phần nào mới chuyển sang phần tiếp theo.',
        suggested_due_at: dates[2],
        status: 'todo',
        is_study_sections_step: true,
        checklist: studySections.map((sec) => ({
          id: generateId('chk'),
          text: `Học sâu & tóm tắt lại bằng ngôn ngữ riêng: ${sec.title}`,
          done: false,
        })),
      },
      {
        id: generateId('step'),
        order: 4,
        phase: 'Chặng 04 · Kiểm chứng',
        title: 'Kiểm tra từng phần một (Mini-Quiz)',
        description: 'Làm bài Mini-Quiz 3–5 câu cho từng phần Outline để phát hiện ngay điểm hổng kiến thức và đọc giải thích chi tiết.',
        suggested_due_at: dates[3],
        status: 'todo',
        is_mini_quiz_step: true,
        checklist: studySections.map((sec) => ({
          id: generateId('chk'),
          text: `Hoàn thành Mini-Quiz đạt >= 70%: ${sec.title}`,
          done: false,
        })),
      },
      {
        id: generateId('step'),
        order: 5,
        phase: 'Chặng 05 · Tổng duyệt',
        title: 'Tổng kiểm tra lại toàn phần (Final Mock Test)',
        description: 'Mở khóa sau khi vượt qua toàn bộ Mini-Quiz từng phần — mô phỏng bài kiểm tra tổng hợp bao phủ toàn bộ Outline trước ngày thi.',
        suggested_due_at: dates[4],
        status: 'todo',
        is_final_exam_step: true,
        checklist: [
          { id: generateId('chk'), text: 'Hoàn tất toàn bộ các phần Mini-Quiz phía trên để mở khóa đề tổng hợp', done: false },
          { id: generateId('chk'), text: 'Làm bài Tổng kiểm tra toàn phần trong điều kiện không mở tài liệu', done: false },
          { id: generateId('chk'), text: 'Ôn lại riêng các câu làm sai và ghi chú vào bản tóm tắt trước giờ thi', done: false },
        ],
      },
    ];
  } else if (playbookType === 'nckh') {
    const dates = computeDistributedDates(targetDeadline, 7);
    const titles = PLAYBOOK_TYPE_CATALOG.find((c) => c.type === 'nckh')!.stageTitles;
    const descs = [
      `Xác định câu hỏi nghiên cứu, khoảng trống lý thuyết và tổng hợp tài liệu nền tảng từ "${contextLead}".`,
      'Hoàn thiện khung lý thuyết, giả thuyết nghiên cứu, thiết kế bảng hỏi / mô hình định lượng hoặc định tính.',
      'Triển khai thu thập mẫu đúng quy mô, mã hóa biến số và làm sạch dữ liệu loại bỏ ngoại lai.',
      'Chạy phân tích thống kê / kiểm định giả thuyết và lập bảng kết quả theo chuẩn học thuật.',
      'Soạn thảo toàn văn các chương, thảo luận hàm ý quản trị và chuẩn hóa trích dẫn APA 7.',
      'Kiểm duyệt toàn diện hình thức, bảng biểu, nguồn trích dẫn và đạo văn trước khi hoàn tất bản in.',
      'Thiết kế slide bảo vệ ngắn gọn, tổng duyệt thời lượng trình bày và chuẩn bị bộ câu hỏi phản biện.',
    ];
    steps = titles.map((t, idx) => ({
      id: generateId('step'),
      order: idx + 1,
      phase: `Chặng 0${idx + 1} · NCKH`,
      title: t,
      description: descs[idx],
      suggested_due_at: dates[idx],
      status: 'todo',
      is_audit_step: idx === 5,
      is_retrospective_step: idx === 6,
      checklist: [
        { id: generateId('chk'), text: `Hoàn thiện bản nháp đầu ra của bước "${t}"`, done: false },
        { id: generateId('chk'), text: 'Đối chiếu với tiêu chuẩn học thuật và góp ý của giảng viên hướng dẫn', done: false },
        { id: generateId('chk'), text: 'Lưu bản cập nhật mới nhất lên Kho tài liệu', done: false },
      ],
    }));
  } else if (playbookType === 'essay') {
    const dates = computeDistributedDates(targetDeadline, 6);
    const titles = PLAYBOOK_TYPE_CATALOG.find((c) => c.type === 'essay')!.stageTitles;
    const descs = [
      `Bóc tách câu hỏi trọng tâm, trọng số điểm Rubric và các điều cấm kỵ từ "${contextLead}".`,
      'Tuyển chọn 6–10 nguồn học thuật uy tín (bài báo bình duyệt, giáo trình, báo cáo chính thức).',
      'Dựng dàn ý luận điểm 3 cấp kèm dẫn chứng cho từng đoạn văn.',
      'Viết nháp liền mạch từng phần theo đúng văn phong học thuật khách quan.',
      'Biên tập mạch lập luận, căn chỉnh font, bảng biểu, mục lục và chuẩn trích dẫn.',
      'Chạy AI Kiểm duyệt trước khi nộp, kiểm tra tên file và lưu biên nhận nộp bài.',
    ];
    steps = titles.map((t, idx) => ({
      id: generateId('step'),
      order: idx + 1,
      phase: `Chặng 0${idx + 1} · Tiểu luận`,
      title: t,
      description: descs[idx],
      suggested_due_at: dates[idx],
      status: 'todo',
      is_audit_step: idx === 5,
      checklist: [
        { id: generateId('chk'), text: `Thực hiện trọn vẹn các tiêu chí của bước "${t}"`, done: false },
        { id: generateId('chk'), text: 'Kiểm tra khớp Rubric và giới hạn số từ / số trang', done: false },
        { id: generateId('chk'), text: 'Lưu bản nháp có đánh số phiên bản', done: false },
      ],
    }));
  } else if (playbookType === 'report') {
    const dates = computeDistributedDates(targetDeadline, 6);
    const titles = PLAYBOOK_TYPE_CATALOG.find((c) => c.type === 'report')!.stageTitles;
    const descs = [
      `Khóa phạm vi Brief, đối tượng đọc và cấu trúc mục lục báo cáo từ "${contextLead}".`,
      'Tập hợp đầy đủ số liệu gốc, bảng tính và minh chứng kiểm chứng độ tin cậy.',
      'Trực quan hóa biểu đồ rõ ràng và rút ra 3–5 Insight hành động có giá trị nhất.',
      'Soạn thảo chi tiết nội dung và hoàn thiện trang Executive Summary súc tích ở đầu báo cáo.',
      'Chạy AI QA đối chiếu 100% tiêu chí Brief, kiểm tra bảo mật số liệu nội bộ và duyệt nội bộ.',
      'Chỉnh sửa theo góp ý cuối, xuất bản đúng định dạng, bàn giao và rút bài học quy trình.',
    ];
    steps = titles.map((t, idx) => ({
      id: generateId('step'),
      order: idx + 1,
      phase: `Chặng 0${idx + 1} · Báo cáo`,
      title: t,
      description: descs[idx],
      suggested_due_at: dates[idx],
      status: 'todo',
      is_audit_step: idx === 4,
      is_retrospective_step: idx === 5,
      checklist: [
        { id: generateId('chk'), text: `Hoàn tất hạng mục "${t}" bám sát Brief`, done: false },
        { id: generateId('chk'), text: 'Kiểm chứng nhất quán số liệu, đơn vị và tên đối tác', done: false },
        { id: generateId('chk'), text: 'Cập nhật trạng thái bàn giao trên Masterplan', done: false },
      ],
    }));
  } else {
    const dates = computeDistributedDates(targetDeadline, 5);
    const customName = customTypeLabel?.trim() || 'Lộ trình triển khai tùy chỉnh';
    const agenda = buildMeetingAgendaTemplate(space, goal, targetDeadline, docTitles, ruleSnippets);
    steps = [
      {
        id: generateId('step'),
        order: 1,
        phase: 'Giai đoạn 1 · Chuẩn bị',
        title: `Chốt mục tiêu & Khung kế hoạch (${customName})`,
        description: goal || `Xác lập phạm vi công việc và tiêu chuẩn hoàn thành cho ${space.name}.`,
        suggested_due_at: dates[0],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: `Tổng hợp ngữ cảnh từ "${contextLead}"`, done: false },
          { id: generateId('chk'), text: 'Xác định các đầu ra (Output) cụ thể cần hoàn thành', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 2,
        phase: 'Giai đoạn 1 · Khởi động',
        title: 'Họp thống nhất triển khai & Phân công',
        description: 'Đồng bộ đầu việc, vai trò phụ trách và lịch kiểm tra tiến độ.',
        suggested_due_at: dates[1],
        status: 'todo',
        is_meeting_step: true,
        meeting_agenda: agenda,
        checklist: [
          { id: generateId('chk'), text: 'Thống nhất Agenda họp và phân công rõ đầu mối phụ trách', done: false },
          { id: generateId('chk'), text: 'Lưu biên bản cuộc họp thành Ghi chú họp', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 3,
        phase: 'Giai đoạn 2 · Thực thi',
        title: 'Triển khai các hạng mục trọng tâm',
        description: 'Thực thi từng nhóm công việc và bám sát tiến độ hàng tuần.',
        suggested_due_at: dates[2],
        status: 'todo',
        checklist: [
          { id: generateId('chk'), text: 'Hoàn thiện bản nháp các sản phẩm cốt lõi', done: false },
          { id: generateId('chk'), text: 'Rà soát điểm nghẽn và xử lý sớm các đầu việc chờ phản hồi', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 4,
        phase: 'Giai đoạn 3 · Kiểm duyệt',
        title: 'Nghiệm thu Output & AI Kiểm duyệt',
        description: 'Rà soát chất lượng đầu ra trước khi chốt phiên bản chính thức.',
        suggested_due_at: dates[3],
        status: 'todo',
        is_audit_step: true,
        checklist: [
          { id: generateId('chk'), text: 'Đối chiếu toàn bộ quy tắc bắt buộc bằng cổng AI Kiểm duyệt', done: false },
          { id: generateId('chk'), text: 'Hoàn tất sửa lỗi và chốt bản Final', done: false },
        ],
      },
      {
        id: generateId('step'),
        order: 5,
        phase: 'Giai đoạn 4 · Hoàn tất',
        title: 'Bàn giao kết quả & Rút kinh nghiệm',
        description: 'Bàn giao chính thức đúng hạn và lưu bài học rút kinh nghiệm thành Quy tắc.',
        suggested_due_at: dates[4],
        status: 'todo',
        is_retrospective_step: true,
        checklist: [
          { id: generateId('chk'), text: 'Bàn giao đầy đủ kết quả và lưu minh chứng', done: false },
          { id: generateId('chk'), text: 'Trích xuất bài học kinh nghiệm vào kho Quy tắc (Rules)', done: false },
        ],
      },
    ];
  }

  const catalogMeta = PLAYBOOK_TYPE_CATALOG.find((c) => c.type === playbookType);
  const titleLabel =
    playbookType === 'custom' && customTypeLabel?.trim()
      ? customTypeLabel.trim()
      : catalogMeta?.label || 'Lộ trình triển khai';

  return {
    id: existingPlaybookId || generateId('pb'),
    owner_id: ownerId,
    space_id: space.id,
    workspace_type: workspaceType,
    playbook_type: playbookType,
    title: `${titleLabel} — ${space.code}`,
    goal: goal.trim(),
    target_deadline: targetDeadline,
    source_document_ids: selectedDocuments.map((d) => d.id),
    source_note_ids: selectedNotes.map((n) => n.id),
    source_rule_ids: selectedRules.map((r) => r.id),
    steps_json: steps,
    study_sections_json: studySections,
    final_exam_json: finalExam,
    final_exam_score: null,
    synced_to_masterplan: false,
    engine: 'local_fallback',
    engine_note: reasonNote,
    pii_masked_count: piiMaskedCount,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function normalizeQuizArray(raw: unknown): PlaybookQuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const results: PlaybookQuizQuestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const question = typeof obj.question === 'string' ? obj.question.trim() : '';
    const options = Array.isArray(obj.options)
      ? obj.options.map((o) => String(o || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    if (!question || options.length < 2) continue;
    while (options.length < 4) {
      options.push(`Phương án bổ sung ${options.length + 1}`);
    }
    const rawIdx = typeof obj.correct_index === 'number' ? Math.floor(obj.correct_index) : 0;
    const correctIndex = rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;
    const explanation =
      typeof obj.explanation === 'string' && obj.explanation.trim()
        ? obj.explanation.trim()
        : 'Đáp án này phản ánh chính xác nội dung cốt lõi trong tài liệu tham chiếu.';
    results.push({
      id: generateId('q'),
      question,
      options,
      correct_index: correctIndex,
      explanation,
    });
  }
  return results;
}

export async function generateKickoffPlaybook(
  params: GeneratePlaybookParams
): Promise<KickoffPlaybook> {
  const shouldMask = params.workspaceType === 'work' && params.applyPiiMasking;
  let clientMaskCount = 0;

  const maskIfNeeded = (input: string): string => {
    if (!shouldMask) return input;
    const res = maskPiiClientSide(input);
    clientMaskCount += res.count;
    return res.masked;
  };

  const contextItems: Array<{
    kind: string;
    title: string;
    sourceSpace: string;
    excerpt: string;
  }> = [];

  for (const doc of params.selectedDocuments.slice(0, 7)) {
    const sp = params.allSpacesMap.get(doc.space_id);
    contextItems.push({
      kind: 'Tài liệu',
      title: maskIfNeeded(doc.title),
      sourceSpace: sp?.code || params.space.code,
      excerpt: maskIfNeeded((doc.summary_text || doc.content_text || '').slice(0, 850)),
    });
  }

  for (const note of params.selectedNotes.slice(0, 5)) {
    const sp = params.allSpacesMap.get(note.space_id);
    contextItems.push({
      kind: 'Ghi chú',
      title: maskIfNeeded(note.title),
      sourceSpace: sp?.code || params.space.code,
      excerpt: maskIfNeeded((note.content_json?.body || '').slice(0, 850)),
    });
  }

  for (const rule of params.selectedRules.slice(0, 5)) {
    const sp = params.allSpacesMap.get(rule.space_id);
    contextItems.push({
      kind: `Quy tắc (${rule.severity})`,
      title: maskIfNeeded(rule.activity_type || 'Lưu ý kiểm duyệt'),
      sourceSpace: sp?.code || params.space.code,
      excerpt: maskIfNeeded(rule.content.slice(0, 500)),
    });
  }

  const fallback = buildLocalFallbackPlaybook(
    params,
    'Khởi tạo bằng bộ sinh lộ trình chuẩn hóa cục bộ (sẵn sàng hoạt động ngoại tuyến).',
    clientMaskCount
  );

  try {
    const resp = await fetch('/api/playbook/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spaceCode: params.space.code,
        spaceName: params.space.name,
        workspaceType: params.workspaceType,
        playbookType: params.playbookType,
        customTypeLabel: params.customTypeLabel || '',
        goal: maskIfNeeded(params.goal),
        targetDeadline: params.targetDeadline,
        contextItems,
        applyPiiMasking: shouldMask,
      }),
    });

    if (!resp.ok) {
      const errData = (await resp.json().catch(() => ({}))) as { error?: string };
      return {
        ...fallback,
        engine_note: errData.error
          ? `${errData.error} Đang dùng bộ sinh lộ trình cục bộ cá nhân hóa theo tài liệu của bạn.`
          : fallback.engine_note,
      };
    }

    const data = (await resp.json()) as {
      title?: string;
      steps?: Array<Record<string, unknown>>;
      study_sections?: Array<Record<string, unknown>>;
      final_exam?: Array<Record<string, unknown>>;
      pii_masked_count?: number;
      engine?: 'gemini' | 'local_fallback';
      engine_note?: string;
    };

    const rawSteps = Array.isArray(data.steps) ? data.steps : [];
    if (rawSteps.length === 0) {
      return fallback;
    }

    const fallbackDates = computeDistributedDates(params.targetDeadline, rawSteps.length);
    const catalogSpec = PLAYBOOK_TYPE_CATALOG.find((c) => c.type === params.playbookType);

    const normalizedSteps: PlaybookStep[] = rawSteps.map((st, idx) => {
      const fallbackStep = fallback.steps_json[idx];
      const titleFromAi = typeof st.title === 'string' && st.title.trim() ? st.title.trim() : '';
      const enforcedTitle =
        catalogSpec && catalogSpec.stageTitles[idx]
          ? catalogSpec.stageTitles[idx]
          : titleFromAi || fallbackStep?.title || `Bước ${idx + 1}`;
      const rawDate = typeof st.suggested_due_at === 'string' ? st.suggested_due_at.trim() : '';
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : fallbackStep?.suggested_due_at || fallbackDates[idx];
      const checklistRaw = Array.isArray(st.checklist)
        ? st.checklist.map((c) => String(c || '').trim()).filter(Boolean)
        : [];
      const checklist =
        checklistRaw.length > 0
          ? checklistRaw.map((text) => ({ id: generateId('chk'), text, done: false }))
          : fallbackStep?.checklist || [];

      const isMeeting =
        Boolean(st.is_meeting_step) ||
        Boolean(fallbackStep?.is_meeting_step) ||
        /họp|kickoff/i.test(enforcedTitle);
      const agendaText =
        typeof st.meeting_agenda === 'string' && st.meeting_agenda.trim()
          ? st.meeting_agenda.trim()
          : isMeeting
            ? fallbackStep?.meeting_agenda ||
              buildMeetingAgendaTemplate(
                params.space,
                params.goal,
                params.targetDeadline,
                params.selectedDocuments.map((d) => d.title),
                params.selectedRules.map((r) => r.content)
              )
            : undefined;

      return {
        id: generateId('step'),
        order: idx + 1,
        phase:
          typeof st.phase === 'string' && st.phase.trim()
            ? st.phase.trim()
            : fallbackStep?.phase || `Chặng 0${idx + 1}`,
        title: enforcedTitle,
        description:
          typeof st.description === 'string' && st.description.trim()
            ? st.description.trim()
            : fallbackStep?.description || '',
        suggested_due_at: validDate,
        status: 'todo',
        checklist,
        is_meeting_step: isMeeting,
        meeting_agenda: agendaText,
        is_audit_step: Boolean(st.is_audit_step) || Boolean(fallbackStep?.is_audit_step),
        is_retrospective_step:
          Boolean(st.is_retrospective_step) || Boolean(fallbackStep?.is_retrospective_step),
        is_outline_step: Boolean(st.is_outline_step) || Boolean(fallbackStep?.is_outline_step),
        is_study_sections_step:
          Boolean(st.is_study_sections_step) || Boolean(fallbackStep?.is_study_sections_step),
        is_mini_quiz_step:
          Boolean(st.is_mini_quiz_step) || Boolean(fallbackStep?.is_mini_quiz_step),
        is_final_exam_step:
          Boolean(st.is_final_exam_step) || Boolean(fallbackStep?.is_final_exam_step),
        synced_deliverable_id: null,
      };
    });

    let normalizedSections: PlaybookStudySection[] = [];
    let normalizedFinalExam: PlaybookQuizQuestion[] = [];

    if (params.playbookType === 'study_mastery') {
      const aiSections = Array.isArray(data.study_sections) ? data.study_sections : [];
      normalizedSections = aiSections
        .map((sec): PlaybookStudySection | null => {
          const title = typeof sec.title === 'string' && sec.title.trim() ? sec.title.trim() : '';
          if (!title) return null;
          const summary =
            typeof sec.summary === 'string' && sec.summary.trim()
              ? sec.summary.trim()
              : `Trọng tâm cần nắm vững trong ${title}.`;
          const keyConcepts = Array.isArray(sec.key_concepts)
            ? sec.key_concepts.map((k) => String(k || '').trim()).filter(Boolean).slice(0, 6)
            : [];
          const qs = normalizeQuizArray(sec.quiz_questions);
          return {
            id: generateId('sec'),
            title,
            summary,
            key_concepts: keyConcepts.length > 0 ? keyConcepts : ['Khái niệm cốt lõi'],
            mastered: false,
            quiz_questions:
              qs.length > 0
                ? qs
                : buildLocalQuizQuestions({
                    mode: 'section',
                    spaceName: params.space.name,
                    sectionTitle: title,
                    sectionSummary: summary,
                    keyConcepts,
                  }),
            quiz_score: null,
            quiz_passed: false,
          } satisfies PlaybookStudySection;
        })
        .filter((s): s is PlaybookStudySection => Boolean(s));

      if (normalizedSections.length === 0) {
        normalizedSections = fallback.study_sections_json;
      }

      normalizedFinalExam = normalizeQuizArray(data.final_exam);
      if (normalizedFinalExam.length === 0) {
        normalizedFinalExam = buildLocalQuizQuestions({
          mode: 'final',
          spaceName: params.space.name,
          sections: normalizedSections,
        });
      }
    }

    const nowIso = new Date().toISOString();
    return {
      ...fallback,
      title: data.title?.trim() || fallback.title,
      steps_json: normalizedSteps,
      study_sections_json: normalizedSections,
      final_exam_json: normalizedFinalExam,
      engine: data.engine || 'gemini',
      engine_note: data.engine_note || 'Khởi tạo thành công bằng Gemini AI.',
      pii_masked_count: Math.max(clientMaskCount, Number(data.pii_masked_count || 0)),
      updated_at: nowIso,
    };
  } catch {
    return fallback;
  }
}

export async function generateStudyQuizWithAi(params: {
  mode: 'section' | 'final';
  spaceName: string;
  workspaceType: WorkspaceType;
  section?: PlaybookStudySection;
  allSections: PlaybookStudySection[];
  contextExcerpt: string;
}): Promise<{ questions: PlaybookQuizQuestion[]; engine: 'gemini' | 'local_fallback' }> {
  const localFallback = buildLocalQuizQuestions({
    mode: params.mode,
    spaceName: params.spaceName,
    sectionTitle: params.section?.title,
    sectionSummary: params.section?.summary,
    keyConcepts: params.section?.key_concepts,
    sections: params.allSections,
  });

  try {
    const resp = await fetch('/api/playbook/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: params.mode,
        spaceName: params.spaceName,
        workspaceType: params.workspaceType,
        sectionTitle: params.section?.title || '',
        sectionSummary: params.section?.summary || '',
        keyConcepts: params.section?.key_concepts || [],
        allSections: params.allSections.map(
          (s, i) => `${i + 1}. ${s.title}: ${s.summary} (${s.key_concepts.join(', ')})`
        ),
        contextExcerpt: params.contextExcerpt.slice(0, 5500),
      }),
    });

    if (!resp.ok) {
      return { questions: localFallback, engine: 'local_fallback' };
    }

    const data = (await resp.json()) as { questions?: unknown };
    const normalized = normalizeQuizArray(data.questions);
    if (normalized.length === 0) {
      return { questions: localFallback, engine: 'local_fallback' };
    }
    return { questions: normalized, engine: 'gemini' };
  } catch {
    return { questions: localFallback, engine: 'local_fallback' };
  }
}
