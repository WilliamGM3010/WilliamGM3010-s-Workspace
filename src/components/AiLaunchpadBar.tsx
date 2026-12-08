import { useCallback, useMemo, useState } from 'react';
import { ArrowUpRight, Check, Copy, Pin, X } from 'lucide-react';
import type { AtomicRule, Deliverable, Space, WorkspaceType } from '../types/schema';
import { formatVnDateTime, isDeliverableDone } from '../utils/format';

interface AiLaunchpadBarProps {
  workspaceType: WorkspaceType;
  activeSpace: Space | null;
  spaceRules: AtomicRule[];
  spaceDeliverables: Deliverable[];
  alwaysVisible: boolean;
  onToggleAlwaysVisible: () => void;
  onShowToast: (message: string) => void;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function AiLaunchpadBar({
  workspaceType,
  activeSpace,
  spaceRules,
  spaceDeliverables,
  alwaysVisible,
  onToggleAlwaysVisible,
  onShowToast,
}: AiLaunchpadBarProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const [quickPrompt, setQuickPrompt] = useState('');
  const [copiedContext, setCopiedContext] = useState(false);

  const trimmedPrompt = useMemo(() => quickPrompt.trim(), [quickPrompt]);

  const geminiUrl = 'https://gemini.google.com/app';
  const claudeUrl = useMemo(
    () =>
      trimmedPrompt
        ? `https://claude.ai/new?q=${encodeURIComponent(trimmedPrompt)}`
        : 'https://claude.ai/new',
    [trimmedPrompt]
  );
  const chatgptUrl = useMemo(
    () =>
      trimmedPrompt
        ? `https://chatgpt.com/?q=${encodeURIComponent(trimmedPrompt)}`
        : 'https://chatgpt.com',
    [trimmedPrompt]
  );

  const spaceContextPayload = useMemo(() => {
    if (!activeSpace) return '';

    const forbiddenRules = spaceRules.filter((r) => r.severity === 'forbidden');
    const warningRules = spaceRules.filter((r) => r.severity === 'warning');
    const upcomingDeliverables = [...spaceDeliverables]
      .filter((d) => !isDeliverableDone(d.pipeline_stage))
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 3);

    const lines: string[] = [
      `NGỮ CẢNH ${workspaceType === 'work' ? 'DỰ ÁN' : 'MÔN HỌC'}: [${activeSpace.code}] ${activeSpace.name}`,
    ];

    if (activeSpace.semester_or_client) {
      lines.push(
        `${workspaceType === 'work' ? 'Khách hàng / Đơn vị' : 'Học kỳ'}: ${activeSpace.semester_or_client}`
      );
    }

    lines.push('');
    lines.push('1. QUY TẮC CẤM KỴ (TUYỆT ĐỐI KHÔNG VI PHẠM):');
    if (forbiddenRules.length > 0) {
      forbiddenRules.forEach((rule, idx) => {
        lines.push(`- ${idx + 1}. ${rule.content}`);
      });
    } else if (warningRules.length > 0) {
      lines.push('- (Chưa có quy tắc cấm kỵ; các lưu ý quan trọng:)');
      warningRules.slice(0, 4).forEach((rule, idx) => {
        lines.push(`- ${idx + 1}. ${rule.content}`);
      });
    } else {
      lines.push('- Chưa ghi nhận quy tắc cấm kỵ.');
    }

    lines.push('');
    lines.push('2. DEADLINE GẦN NHẤT:');
    if (upcomingDeliverables.length > 0) {
      upcomingDeliverables.forEach((del, idx) => {
        const metaParts = [
          `Hạn: ${formatVnDateTime(del.due_at)}`,
          del.channel ? `Kênh: ${del.channel}` : '',
          del.required_format ? `Định dạng: ${del.required_format}` : '',
          del.naming_pattern ? `Tên tệp: ${del.naming_pattern}` : '',
        ].filter(Boolean);
        lines.push(`- ${idx + 1}. ${del.title} (${metaParts.join(' · ')})`);
      });
    } else {
      lines.push('- Hiện không có deadline đang mở.');
    }

    lines.push('');
    lines.push(
      'Hãy hỗ trợ tôi dựa đúng theo ngữ cảnh và tuân thủ nghiêm ngặt các quy tắc trên.'
    );
    return lines.join('\n');
  }, [activeSpace, spaceRules, spaceDeliverables, workspaceType]);

  const handleGeminiClick = useCallback(() => {
    if (!trimmedPrompt) return;
    void copyTextSafe(trimmedPrompt).then(() => {
      onShowToast('Đã sao chép câu hỏi — dán (Ctrl+V) vào Gemini');
    });
  }, [trimmedPrompt, onShowToast]);

  const handleCopySpaceContext = useCallback(() => {
    if (!activeSpace || !spaceContextPayload) return;
    void copyTextSafe(spaceContextPayload).then((ok) => {
      if (ok) {
        setCopiedContext(true);
        onShowToast(
          `Đã sao chép ngữ cảnh [${activeSpace.code}] — sẵn sàng dán vào Gemini / Claude / ChatGPT`
        );
        window.setTimeout(() => {
          setCopiedContext(false);
        }, 2200);
      } else {
        onShowToast('Không thể truy cập clipboard lúc này.');
      }
    });
  }, [activeSpace, spaceContextPayload, onShowToast]);

  return (
    <section
      aria-label="AI Launchpad"
      className="w-full bg-[#FFFFFF] border-b border-[#E4E4E7] text-[#111111]"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Monospace Label + Subtle Scope Pin */}
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="font-mono text-[11px] uppercase tracking-widest text-[#71717A]">
            AI LAUNCHPAD
          </span>
          <button
            type="button"
            onClick={onToggleAlwaysVisible}
            title={
              alwaysVisible
                ? 'Đang hiển thị xuyên suốt mọi trang — bấm để chỉ hiện ở Trang chủ'
                : 'Đang chỉ hiện ở Trang chủ — bấm để ghim xuyên suốt mọi trang'
            }
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono transition-colors cursor-pointer ${
              alwaysVisible
                ? 'border-[#111111]/25 text-[#111111] bg-[#F9F9F9]'
                : 'border-[#E4E4E7] text-[#71717A] hover:border-[#111111]/40 hover:text-[#111111]'
            }`}
          >
            <Pin className="w-2.5 h-2.5" strokeWidth={1.75} />
            {alwaysVisible ? 'Xuyên suốt' : 'Trang chủ'}
          </button>
        </div>

        {/* Center + Right: Quick Prompt Input + 3 AI Pill Buttons + Space Context Copy */}
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2 min-w-[240px]">
          {/* Compact Quick Prompt Input */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <input
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder="Gõ nhanh câu hỏi rồi chọn AI..."
              aria-label="Gõ nhanh câu hỏi rồi chọn AI"
              className="w-full bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-[#FFFFFF] focus:outline-none rounded-full pl-3.5 pr-7 py-1.5 text-xs text-[#111111] placeholder:text-[#71717A] transition-colors"
            />
            {quickPrompt.length > 0 && (
              <button
                type="button"
                onClick={() => setQuickPrompt('')}
                aria-label="Xóa câu hỏi nhanh"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {/* 3 Monochrome AI Pill Links */}
          <div className="flex flex-wrap items-center gap-1.5">
            <a
              href={geminiUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleGeminiClick}
              className="rounded-full border border-[#111111]/20 hover:border-[#111111] hover:bg-[#111111] hover:text-white transition-colors px-4 py-1.5 text-sm font-medium flex items-center gap-2 whitespace-nowrap text-[#111111]"
            >
              <span>Gemini</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            </a>

            <a
              href={claudeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-[#111111]/20 hover:border-[#111111] hover:bg-[#111111] hover:text-white transition-colors px-4 py-1.5 text-sm font-medium flex items-center gap-2 whitespace-nowrap text-[#111111]"
            >
              <span>Claude</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            </a>

            <a
              href={chatgptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-[#111111]/20 hover:border-[#111111] hover:bg-[#111111] hover:text-white transition-colors px-4 py-1.5 text-sm font-medium flex items-center gap-2 whitespace-nowrap text-[#111111]"
            >
              <span>ChatGPT</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
            </a>
          </div>

          {/* Contextual Copy Button when inside a Course / Project */}
          {activeSpace && (
            <button
              type="button"
              onClick={handleCopySpaceContext}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                copiedContext
                  ? 'border-[#111111] bg-[#111111] text-white'
                  : 'border-[#E4E4E7] bg-[#F9F9F9] text-[#111111] hover:border-[#111111] hover:bg-[#FFFFFF]'
              }`}
              title={`Chép Tên ${workspaceType === 'work' ? 'dự án' : 'môn'}, Quy tắc Cấm kỵ và Deadline gần nhất`}
            >
              {copiedContext ? (
                <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              ) : (
                <Copy className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              )}
              <span>
                {copiedContext
                  ? 'Đã chép ngữ cảnh'
                  : workspaceType === 'work'
                    ? 'Chép ngữ cảnh dự án'
                    : 'Chép ngữ cảnh môn này'}
              </span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
