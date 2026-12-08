import { useMemo, useState, type FormEvent } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type {
  AtomicRule,
  RuleCheckMode,
  RuleScope,
  RuleSeverity,
  RuleVisibility,
  Space,
  WorkspaceType,
} from '../types/schema';
import { generateId } from '../services/storage';
import { getSeverityMeta } from '../utils/format';

interface RulesTabProps {
  space: Space;
  workspaceType: WorkspaceType;
  rules: AtomicRule[];
  onOpenCapture?: () => void;
  onAddRule: (rule: AtomicRule) => void;
  onUpdateRule: (rule: AtomicRule) => void;
  onDeleteRule: (ruleId: string) => void;
}

export function RulesTab({
  space,
  workspaceType,
  rules,
  onOpenCapture,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
}: RulesTabProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | RuleSeverity>('all');
  const [modeFilter, setModeFilter] = useState<'all' | RuleCheckMode>('all');
  const [showForm, setShowForm] = useState(false);

  const [content, setContent] = useState('');
  const [severity, setSeverity] = useState<RuleSeverity>('forbidden');
  const [checkMode, setCheckMode] = useState<RuleCheckMode>('auto');
  const [activityType, setActivityType] = useState(
    workspaceType === 'work' ? 'Báo cáo công việc' : 'Tiểu luận'
  );
  const [scope, setScope] = useState<RuleScope>('space');
  const [visibility, setVisibility] = useState<RuleVisibility>('private');

  const isWork = workspaceType === 'work';

  const filteredRules = useMemo(() => {
    const weight: Record<RuleSeverity, number> = { forbidden: 0, warning: 1, tip: 2 };
    return rules
      .filter((r) => {
        if (severityFilter !== 'all' && r.severity !== severityFilter) return false;
        if (modeFilter !== 'all' && r.check_mode !== modeFilter) return false;
        return true;
      })
      .sort((a, b) => weight[a.severity] - weight[b.severity]);
  }, [rules, severityFilter, modeFilter]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    const rule: AtomicRule = {
      id: generateId('rule'),
      space_id: space.id,
      stakeholder_id: space.stakeholder_id,
      content: content.trim(),
      activity_type: activityType,
      note_type:
        severity === 'forbidden'
          ? 'Lỗi trừ điểm'
          : severity === 'tip'
            ? 'Mẹo thực thi'
            : 'Bảng kiểm tra',
      severity,
      check_mode: checkMode,
      scope,
      visibility: isWork ? 'private' : visibility,
      created_at: new Date().toISOString(),
    };
    onAddRule(rule);
    setContent('');
    setShowForm(false);
  };

  const accentBtn = isWork
    ? 'bg-[#0099FF] hover:bg-[#0088EE] text-white'
    : 'bg-[#0099FF] hover:bg-[#0088EE] text-white';

  return (
    <div className="space-y-5">
      {/* Filter & Action Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Interactive Severity Filter Segmented Control */}
          <div className="inline-flex items-center p-0.5 bg-[#1C1C1C] rounded-md border border-white/[0.08]">
            {(
              [
                ['all', 'Tất cả'],
                ['forbidden', 'Cấm kỵ'],
                ['warning', 'Cảnh báo'],
                ['tip', 'Mẹo hay'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSeverityFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  severityFilter === val
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Interactive Check Mode Filter */}
          <div className="inline-flex items-center p-0.5 bg-[#1C1C1C] rounded-md border border-white/[0.08]">
            {(
              [
                ['all', 'Mọi chế độ'],
                ['auto', 'Tự động (auto)'],
                ['manual', 'Thủ công (manual)'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setModeFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  modeFilter === val
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${accentBtn}`}
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          Thêm quy tắc mới
        </button>
      </div>

      {/* Work Mode Privacy Notice */}
      {isWork && (
        <div className="flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/35 rounded-md px-4 py-2.5">
          <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
          <span>
            My Work Mode khóa hoàn toàn tính năng chia sẻ ra cộng đồng. Mọi quy tắc và SOP dự án chỉ lưu trữ riêng tư nội bộ.
          </span>
        </div>
      )}

      {/* Add Rule Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#111111] border border-white/[0.08] rounded-md p-5 space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
              Nội dung quy tắc nguyên tử (Atomic Rule) *
            </label>
            <textarea
              required
              rows={2}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="VD: Mọi biểu đồ phải ghi rõ đơn vị tính trên trục tung và ghi nguồn dữ liệu ở chân biểu đồ."
              className="w-full px-3 py-2 text-sm bg-[#111111] border border-white/[0.08] rounded-md focus:outline-none focus:border-[#0099FF]/60"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Mức độ nghiêm trọng
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as RuleSeverity)}
                className="w-full px-2.5 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md"
              >
                <option value="forbidden">Cấm kỵ (lỗi trừ điểm)</option>
                <option value="warning">Cảnh báo cần tối ưu</option>
                <option value="tip">Mẹo hay thực thi</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Cơ chế kiểm thử
              </label>
              <select
                value={checkMode}
                onChange={(e) => setCheckMode(e.target.value as RuleCheckMode)}
                className="w-full px-2.5 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md"
              >
                <option value="auto">Tự động trên văn bản (auto)</option>
                <option value="manual">Kiểm tra thực tế (manual)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Loại hoạt động
              </label>
              <select
                value={activityType}
                onChange={(e) => setActivityType(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md"
              >
                <option value="Tiểu luận">Tiểu luận</option>
                <option value="Thuyết trình">Thuyết trình</option>
                <option value="NCKH">NCKH</option>
                <option value="Báo cáo công việc">Báo cáo công việc</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Phạm vi & Quyền riêng tư
              </label>
              <select
                value={isWork ? 'private' : visibility}
                disabled={isWork}
                onChange={(e) => setVisibility(e.target.value as RuleVisibility)}
                className="w-full px-2.5 py-2 text-xs bg-[#111111] border border-white/[0.08] rounded-md disabled:bg-[#1C1C1C] disabled:text-[#666666]"
              >
                <option value="private">Lưu trữ riêng tư</option>
                {!isWork && <option value="anonymous">Sẵn sàng đóng góp ẩn danh (V3)</option>}
                {!isWork && <option value="public">Sẵn sàng đóng góp định danh (V3)</option>}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
            <div className="flex items-center gap-3 text-xs text-[#A1A1AA]">
              <span>Phạm vi áp dụng:</span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as RuleScope)}
                className="px-2 py-1 text-xs bg-[#111111] border border-white/[0.08] rounded"
              >
                <option value="space">Toàn bộ {isWork ? 'dự án' : 'môn học'}</option>
                <option value="deliverable">Riêng bài nộp ưu tiên cao</option>
                <option value="general">Quy tắc chung</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className={`px-4 py-1.5 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
              >
                Lưu quy tắc
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Rules List — Hairline table, zero pill enclosures */}
      {filteredRules.length === 0 ? (
        <div className="bg-[#111111] border border-white/[0.08] rounded-md p-9 text-center space-y-3">
          <p className="text-sm font-medium text-[#FFFFFF]">
            {rules.length === 0
              ? `Chưa có quy tắc kiểm duyệt nào cho ${space.code}`
              : 'Không có quy tắc nào khớp với bộ lọc hiện tại'}
          </p>
          <p className="text-xs text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
            Dán đề cương hoặc nhận xét sửa bài qua{' '}
            <span className="font-mono text-[#FFFFFF]">Ctrl + K</span> để tự động tách quy tắc kiểm duyệt cho không gian này.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onOpenCapture && (
              <button
                type="button"
                onClick={onOpenCapture}
                className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${accentBtn}`}
              >
                Dán đề cương / feedback qua Ctrl + K
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="px-3.5 py-2 text-xs font-medium text-[#FFFFFF] bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded-md cursor-pointer"
            >
              + Thêm quy tắc thủ công
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-[#111111] border border-white/[0.08] rounded-md divide-y divide-white/[0.06]">
          {filteredRules.map((rule) => {
            const sevMeta = getSeverityMeta(rule.severity);
            return (
              <div
                key={rule.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-white/[0.05] transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                    <span className={sevMeta.textClass}>{sevMeta.label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#FFFFFF]">{rule.check_mode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rule.activity_type}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {rule.scope === 'deliverable'
                        ? 'Ưu tiên bài nộp'
                        : rule.scope === 'space'
                          ? 'Cấp không gian'
                          : 'Quy tắc chung'}
                    </span>
                  </div>
                  <p className="text-sm text-[#FFFFFF] leading-relaxed">{rule.content}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRule({
                        ...rule,
                        check_mode: rule.check_mode === 'auto' ? 'manual' : 'auto',
                      })
                    }
                    className="px-2.5 py-1 text-xs font-mono text-[#A1A1AA] hover:text-white bg-[#161616] hover:bg-white/[0.06] border border-white/[0.08] rounded cursor-pointer whitespace-nowrap"
                    title="Đổi chế độ kiểm tự động / thủ công"
                  >
                    Đổi sang {rule.check_mode === 'auto' ? 'manual' : 'auto'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRule(rule.id)}
                    aria-label="Xóa quy tắc"
                    className="p-1.5 text-[#A1A1AA] hover:text-red-400 rounded cursor-pointer"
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
}
