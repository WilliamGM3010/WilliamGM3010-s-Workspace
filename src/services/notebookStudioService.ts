import type {
  NotebookCitation,
  NotebookSourceType,
  NotebookStudioArtifact,
  NotebookStudioToolMode,
  WorkspaceType,
} from '../types/schema';
import { maskSensitiveData } from '../utils/piiMasker';
import { generateUuid } from './caseLibraryStorage';

export interface NotebookSourceInput {
  id: string;
  type: NotebookSourceType;
  title: string;
  content: string;
}

export interface AskNotebookParams {
  question: string;
  spaceName: string;
  workspaceType: WorkspaceType;
  privacyPiiMasking: boolean;
  sources: NotebookSourceInput[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface AskNotebookResult {
  answer_md: string;
  citations: NotebookCitation[];
  engine: 'gemini' | 'local_fallback';
  pii_masked_count: number;
}

function buildLocalGroundedAnswer(
  question: string,
  sources: NotebookSourceInput[],
  piiMaskedCount: number
): AskNotebookResult {
  const tokens = question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const hits: Array<{
    source: NotebookSourceInput;
    sentence: string;
    score: number;
  }> = [];

  for (const src of sources) {
    const raw = (src.content || '').trim();
    if (!raw) continue;
    const sentences = raw
      .split(/(?<=[.!?\n])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 16);

    for (const sentence of sentences.slice(0, 80)) {
      const lower = sentence.toLowerCase();
      const score = tokens.reduce((acc, tok) => (lower.includes(tok) ? acc + 1 : acc), 0);
      if (score > 0) {
        hits.push({ source: src, sentence, score });
      }
    }
  }

  hits.sort((a, b) => b.score - a.score);
  const topHits = hits.slice(0, 4);

  if (topHits.length === 0) {
    return {
      answer_md:
        'Các nguồn đang chọn chưa đề cập trực tiếp từ khóa trong câu hỏi này. Hãy thử tích chọn thêm tài liệu ở Cột 1 hoặc hỏi cụ thể theo thuật ngữ có trong nguồn.',
      citations: [],
      engine: 'local_fallback',
      pii_masked_count: piiMaskedCount,
    };
  }

  const citations: NotebookCitation[] = topHits.map((h, idx) => ({
    index: idx + 1,
    source_id: h.source.id,
    source_type: h.source.type,
    source_title: h.source.title,
    quote: h.sentence.slice(0, 220),
  }));

  const bullets = topHits.map(
    (h, idx) => `- ${h.sentence.slice(0, 220)} [${idx + 1}]`
  );

  return {
    answer_md: [
      `Dựa trên **${sources.length} nguồn đang bật**, các đoạn liên quan nhất cho câu hỏi của bạn:`,
      '',
      ...bullets,
    ].join('\n'),
    citations,
    engine: 'local_fallback',
    pii_masked_count: piiMaskedCount,
  };
}

export async function askNotebookSources(params: AskNotebookParams): Promise<AskNotebookResult> {
  const shouldMask = params.workspaceType === 'work' && params.privacyPiiMasking;
  let maskedCount = 0;

  const prep = (txt: string, maxLen = 5500): string => {
    const sliced = (txt || '').slice(0, maxLen);
    if (!shouldMask) return sliced;
    const res = maskSensitiveData(sliced);
    maskedCount += res.maskedCount;
    return res.maskedText;
  };

  try {
    const res = await fetch('/api/ai/notebook-qa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: prep(params.question, 1500),
        spaceName: prep(params.spaceName, 120),
        workspaceType: params.workspaceType,
        privacyPiiMasking: params.privacyPiiMasking,
        sources: params.sources.slice(0, 16).map((s) => ({
          id: s.id,
          type: s.type,
          title: prep(s.title, 160),
          content: prep(s.content, 5500),
        })),
        history: params.history.slice(-6).map((h) => ({
          role: h.role,
          content: prep(h.content, 500),
        })),
      }),
    });

    if (!res.ok) {
      return buildLocalGroundedAnswer(params.question, params.sources, maskedCount);
    }

    const data = (await res.json()) as {
      answer_md?: string;
      citations?: NotebookCitation[];
      engine?: 'gemini' | 'local_fallback';
      pii_masked_count?: number;
    };

    const validSourceMap = new Map(params.sources.map((s) => [s.id, s]));
    const normalizedCitations: NotebookCitation[] = Array.isArray(data.citations)
      ? data.citations.map((c, idx) => {
          const matched = validSourceMap.get(c.source_id);
          return {
            index: Number(c.index) || idx + 1,
            source_id: matched ? matched.id : params.sources[0]?.id || c.source_id || '',
            source_type: matched ? matched.type : c.source_type === 'note' ? 'note' : 'document',
            source_title: matched ? matched.title : c.source_title || 'Nguồn tài liệu',
            quote: c.quote || '',
          };
        })
      : [];

    return {
      answer_md:
        (typeof data.answer_md === 'string' && data.answer_md.trim()) ||
        'Các nguồn đang chọn chưa đề cập thông tin này.',
      citations: normalizedCitations,
      engine: data.engine === 'gemini' ? 'gemini' : 'local_fallback',
      pii_masked_count: Math.max(maskedCount, Number(data.pii_masked_count) || 0),
    };
  } catch {
    return buildLocalGroundedAnswer(params.question, params.sources, maskedCount);
  }
}

export interface GenerateStudioArtifactParams {
  mode: NotebookStudioToolMode;
  spaceName: string;
  workspaceType: WorkspaceType;
  privacyPiiMasking: boolean;
  sources: NotebookSourceInput[];
}

const STUDIO_TITLES: Record<NotebookStudioToolMode, string> = {
  briefing: 'Tóm tắt tổng quan (Briefing Doc)',
  study_guide: 'Dàn ý ôn tập trọng tâm',
  faq_quiz: 'Bộ câu hỏi kiểm tra kiến thức',
  concept_matrix: 'Bảng đối chiếu khái niệm & tiêu chí',
  action_checklist: 'Danh sách hành động & quy trình',
};

function buildLocalStudioArtifact(
  mode: NotebookStudioToolMode,
  spaceName: string,
  sources: NotebookSourceInput[]
): NotebookStudioArtifact {
  const keyTakeaways = sources.slice(0, 5).map((src) => {
    const firstSentence =
      (src.content || '')
        .replace(/\s+/g, ' ')
        .trim()
        .split(/(?<=[.!?])\s+/)[0] || src.title;
    return `${src.title}: ${firstSentence.slice(0, 140)}`;
  });

  const structuredItems = sources.slice(0, 6).map((src, idx) => {
    const cleanExcerpt = (src.content || '').replace(/\s+/g, ' ').trim().slice(0, 260);
    if (mode === 'faq_quiz') {
      return {
        heading: `Câu ${idx + 1}: Nội dung trọng tâm của "${src.title}" là gì?`,
        detail: cleanExcerpt || 'Cần xem lại nguyên văn tài liệu gốc.',
        meta: src.type === 'note' ? 'Ghi chú' : 'Tài liệu',
      };
    }
    if (mode === 'action_checklist') {
      return {
        heading: `Bước ${idx + 1}: Rà soát và áp dụng yêu cầu từ ${src.title}`,
        detail: cleanExcerpt || 'Đối chiếu với tài liệu gốc trước khi hoàn thiện bản nộp.',
        meta: src.title,
      };
    }
    return {
      heading: src.title,
      detail: cleanExcerpt || 'Nguồn chưa có trích xuất văn bản chi tiết.',
      meta: src.type === 'note' ? 'NOTE' : 'DOC',
    };
  });

  return {
    id: generateUuid(),
    mode,
    title: `${STUDIO_TITLES[mode]} — ${spaceName}`,
    summary_md: `Bản tổng hợp cục bộ từ **${sources.length} nguồn đang bật** thuộc không gian **${spaceName}**.`,
    key_takeaways: keyTakeaways,
    structured_items: structuredItems,
    source_count: sources.length,
    engine: 'local_fallback',
    created_at: new Date().toISOString(),
  };
}

export async function generateNotebookStudioArtifact(
  params: GenerateStudioArtifactParams
): Promise<NotebookStudioArtifact> {
  const shouldMask = params.workspaceType === 'work' && params.privacyPiiMasking;

  const prep = (txt: string, maxLen = 4800): string => {
    const sliced = (txt || '').slice(0, maxLen);
    if (!shouldMask) return sliced;
    return maskSensitiveData(sliced).maskedText;
  };

  try {
    const res = await fetch('/api/ai/notebook-studio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: params.mode,
        spaceName: prep(params.spaceName, 120),
        workspaceType: params.workspaceType,
        privacyPiiMasking: params.privacyPiiMasking,
        sources: params.sources.slice(0, 16).map((s) => ({
          id: s.id,
          type: s.type,
          title: prep(s.title, 160),
          content: prep(s.content, 4800),
        })),
      }),
    });

    if (!res.ok) {
      return buildLocalStudioArtifact(params.mode, params.spaceName, params.sources);
    }

    const data = (await res.json()) as {
      title?: string;
      summary_md?: string;
      key_takeaways?: string[];
      structured_items?: Array<{ heading: string; detail: string; meta?: string }>;
      engine?: 'gemini' | 'local_fallback';
    };

    return {
      id: generateUuid(),
      mode: params.mode,
      title: data.title || `${STUDIO_TITLES[params.mode]} — ${params.spaceName}`,
      summary_md: data.summary_md || '',
      key_takeaways: Array.isArray(data.key_takeaways) ? data.key_takeaways : [],
      structured_items: Array.isArray(data.structured_items) ? data.structured_items : [],
      source_count: params.sources.length,
      engine: data.engine === 'gemini' ? 'gemini' : 'local_fallback',
      created_at: new Date().toISOString(),
    };
  } catch {
    return buildLocalStudioArtifact(params.mode, params.spaceName, params.sources);
  }
}

export function formatStudioArtifactAsMarkdown(artifact: NotebookStudioArtifact): string {
  const lines: string[] = [
    `# ${artifact.title}`,
    '',
    artifact.summary_md,
    '',
  ];

  if (artifact.key_takeaways.length > 0) {
    lines.push('## Điểm cốt lõi');
    artifact.key_takeaways.forEach((k) => lines.push(`- ${k}`));
    lines.push('');
  }

  if (artifact.structured_items.length > 0) {
    lines.push('## Chi tiết triển khai');
    artifact.structured_items.forEach((item) => {
      lines.push(`### ${item.heading}${item.meta ? ` (${item.meta})` : ''}`);
      lines.push(item.detail);
      lines.push('');
    });
  }

  return lines.join('\n').trim();
}
