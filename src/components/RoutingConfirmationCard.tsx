import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  BookMarked,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  NotebookPen,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  CaseLibraryCategory,
  CaseLibrarySeverity,
  DeliverableColorTag,
  DrlCategoryCode,
  OmniDestinationType,
  OmniProposedItem,
  OmniSavedTarget,
  RuleSeverity,
  Space,
} from '../types/schema';

interface RoutingConfirmationCardProps {
  messageId: string;
  routingReason?: string;
  initialItems: OmniProposedItem[];
  status: 'pending' | 'saved' | 'cancelled';
  savedTargets?: OmniSavedTarget[];
  spaces: Space[];
  onConfirmSave: (
    messageId: string,
    selectedItems: OmniProposedItem[]
  ) => Promise<OmniSavedTarget[]>;
  onCancel: (messageId: string) => void;
  onJumpToTarget: (target: OmniSavedTarget) => void;
}

const DESTINATION_OPTIONS: Array<{
  value: OmniDestinationType;
  label: string;
}> = [
  { value: 'document', label: 'Tài liệu' },
  { value: 'deadline', label: 'Deadline' },
  { value: 'event', label: 'Sự kiện' },
  { value: 'note', label: 'Ghi chú' },
  { value: 'rule', label: 'Quy tắc' },
  { value: 'drl_activity', label: 'Điểm rèn luyện' },
  { value: 'case_library', label: 'Thư viện Tình huống' },
  { value: 'masterplan_batch', label: 'Bảng Masterplan' },
];

const COLOR_OPTIONS: Array<{
  value: DeliverableColorTag;
  label: string;
  dotClass: string;
}> = [
  { value: 'crimson', label: 'Đỏ', dotClass: 'bg-red-500' },
  { value: 'amber', label: 'Vàng', dotClass: 'bg-amber-400' },
  { value: 'forest', label: 'Xanh lá', dotClass: 'bg-emerald-400' },
  { value: 'slate', label: 'Xanh dương', dotClass: 'bg-[#0099FF]' },
  { value: 'ink', label: 'Trung tính', dotClass: 'bg-neutral-400' },
];

const DRL_CODES: DrlCategoryCode[] = ['1.1', '3.1', '3.2', '3.3', '4.2', '5.1', '5.2'];

const CASE_CATEGORIES: Array<{ value: CaseLibraryCategory; label: string }> = [
  { value: 'academic', label: 'Học tập / Nghiên cứu' },
  { value: 'client_project', label: 'Dự án khách hàng' },
  { value: 'team_ops', label: 'Vận hành nhóm' },
  { value: 'technical', label: 'Kỹ thuật / Công cụ' },
  { value: 'event_org', label: 'Tổ chức sự kiện' },
];

function getDestinationIcon(dest: OmniDestinationType) {
  switch (dest) {
    case 'document':
      return FileText;
    case 'deadline':
      return CalendarClock;
    case 'event':
      return CalendarDays;
    case 'note':
      return NotebookPen;
    case 'rule':
      return ShieldAlert;
    case 'drl_activity':
      return Award;
    case 'case_library':
      return BookMarked;
    case 'masterplan_batch':
      return FileSpreadsheet;
    default:
      return Layers;
  }
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (match) return `${match[1]}T${match[2]}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(localStr: string): string {
  if (!localStr) return '';
  return localStr.length === 16 ? `${localStr}:00+07:00` : `${localStr}+07:00`;
}

export const RoutingConfirmationCard: React.FC<RoutingConfirmationCardProps> = ({
  messageId,
  routingReason,
  initialItems,
  status,
  savedTargets = [],
  spaces,
  onConfirmSave,
  onCancel,
  onJumpToTarget,
}) => {
  // 100% Hooks unconditionally at the top
  const [items, setItems] = useState<OmniProposedItem[]>(initialItems);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const selectedCount = useMemo(
    () => items.filter((item) => item.selected).length,
    [items]
  );

  const updateItem = (id: string, patch: Partial<OmniProposedItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleConfirm = async () => {
    const chosen = items.filter((it) => it.selected);
    if (chosen.length === 0 || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      await onConfirmSave(messageId, chosen);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Không thể lưu dữ liệu lúc này. Vui lòng thử lại.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (status === 'cancelled') {
    return (
      <div className="mt-3 rounded-2xl border border-white/[0.08] bg-[#111111] px-4 py-3 text-xs text-[#888888] flex items-center justify-between">
        <span>Đã hủy bỏ đề xuất phân loại này. Không có dữ liệu nào bị thay đổi.</span>
        <span className="font-mono text-[11px] text-[#666666]">CANCELLED</span>
      </div>
    );
  }

  if (status === 'saved') {
    return (
      <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-[#111111] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-emerald-300 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Đã lưu thành công ({savedTargets.length} mục)</span>
          </div>
          <span className="font-mono text-[11px] text-emerald-400/80 uppercase tracking-wider">
            SYNCED
          </span>
        </div>

        {savedTargets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {savedTargets.map((target, idx) => {
              const Icon = getDestinationIcon(target.destination);
              return (
                <button
                  key={`${target.entity_id}-${idx}`}
                  type="button"
                  onClick={() => onJumpToTarget(target)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1C1C] hover:bg-[#0099FF]/15 border border-white/[0.1] hover:border-[#0099FF]/50 px-3 py-1.5 text-xs text-white transition-colors"
                >
                  <Icon className="w-3.5 h-3.5 text-[#0099FF]" />
                  <span className="max-w-[220px] truncate">{target.label}</span>
                  <span className="text-[#0099FF] font-medium inline-flex items-center gap-0.5 ml-0.5">
                    Mở xem ngay
                    <ArrowUpRight className="w-3 h-3" />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-white/[0.12] bg-[#111111] overflow-hidden shadow-[0_8px_32px_rgba(0,0,0,0.45)]">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-white/[0.08] bg-[#141414]">
        <p className="text-[13px] font-medium text-white">
          Hệ thống phân loại nội dung này vào các mục sau — bạn kiểm tra và xác nhận nhé:
        </p>
        {routingReason && (
          <p className="mt-1 text-xs text-[#888888] leading-relaxed">{routingReason}</p>
        )}
      </div>

      {/* Proposed Items List */}
      <div className="p-3.5 space-y-3">
        {items.map((item) => {
          const Icon = getDestinationIcon(item.destination);
          const needsSpace = item.destination !== 'drl_activity';

          return (
            <div
              key={item.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                item.selected
                  ? 'bg-[#161616] border-white/[0.1]'
                  : 'bg-[#0F0F0F] border-white/[0.05] opacity-55'
              }`}
            >
              {/* Top Row: Checkbox + Destination + Space */}
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => updateItem(item.id, { selected: !item.selected })}
                  aria-label={item.selected ? 'Bỏ chọn mục này' : 'Chọn lưu mục này'}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                    item.selected
                      ? 'bg-[#0099FF] border-[#0099FF] text-white'
                      : 'bg-[#1C1C1C] border-white/[0.2] text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>

                <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C1C1C] border border-white/[0.1] px-2 py-1">
                  <Icon className="w-3.5 h-3.5 text-[#0099FF] shrink-0" />
                  <select
                    value={item.destination}
                    onChange={(e) =>
                      updateItem(item.id, {
                        destination: e.target.value as OmniDestinationType,
                      })
                    }
                    className="bg-transparent text-xs font-medium text-white focus:outline-none cursor-pointer"
                  >
                    {DESTINATION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {needsSpace && (
                  <select
                    value={item.space_id}
                    onChange={(e) =>
                      updateItem(item.id, {
                        space_id: e.target.value,
                        new_space_name:
                          e.target.value === '__new__'
                            ? item.new_space_name || 'Môn / Dự án mới'
                            : item.new_space_name,
                        new_space_code:
                          e.target.value === '__new__'
                            ? item.new_space_code || 'NEW'
                            : item.new_space_code,
                      })
                    }
                    className="rounded-lg bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-2.5 py-1 text-xs text-[#E4E4E7] focus:outline-none max-w-[220px]"
                  >
                    {spaces.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        [{sp.code}] {sp.name}
                      </option>
                    ))}
                    <option value="__new__">+ Tạo môn/dự án mới</option>
                  </select>
                )}

                {item.source_file_name && (
                  <span className="font-mono text-[11px] text-[#888888] truncate max-w-[180px] ml-auto">
                    {item.source_file_name}
                  </span>
                )}
              </div>

              {/* Inline New Space Creator */}
              {needsSpace && item.space_id === '__new__' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3 p-2.5 rounded-lg bg-[#111111] border border-[#0099FF]/30">
                  <input
                    type="text"
                    value={item.new_space_name || ''}
                    onChange={(e) => updateItem(item.id, { new_space_name: e.target.value })}
                    placeholder="Tên môn học / dự án mới..."
                    className="sm:col-span-2 rounded-md bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-2.5 py-1.5 text-xs text-white placeholder-[#666666] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={item.new_space_code || ''}
                    onChange={(e) =>
                      updateItem(item.id, { new_space_code: e.target.value.toUpperCase().slice(0, 8) })
                    }
                    placeholder="Mã (VD: FIN301)"
                    className="rounded-md bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-2.5 py-1.5 text-xs font-mono text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
              )}

              {/* Title + Summary/Body */}
              <div className="space-y-2">
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) => updateItem(item.id, { title: e.target.value })}
                  placeholder="Tiêu đề..."
                  className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.08] focus:border-[#0099FF]/60 px-3 py-1.5 text-[13px] font-medium text-white placeholder-[#666666] focus:outline-none"
                />

                {item.destination !== 'masterplan_batch' && (
                  <textarea
                    rows={2}
                    value={item.summary_or_body}
                    onChange={(e) => updateItem(item.id, { summary_or_body: e.target.value })}
                    placeholder="Nội dung / tóm tắt..."
                    className="w-full rounded-lg bg-[#1C1C1C] border border-white/[0.08] focus:border-[#0099FF]/60 px-3 py-1.5 text-xs text-[#D4D4D8] placeholder-[#666666] focus:outline-none resize-y"
                  />
                )}
              </div>

              {/* Destination-specific Quick Editors */}
              {(item.destination === 'deadline' || item.destination === 'event') && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                  {item.destination === 'event' && (
                    <label className="flex items-center gap-1.5 text-[11px] text-[#888888]">
                      <span>Bắt đầu</span>
                      <input
                        type="datetime-local"
                        value={toDatetimeLocalValue(item.start_at)}
                        onChange={(e) =>
                          updateItem(item.id, { start_at: fromDatetimeLocalValue(e.target.value) })
                        }
                        className="rounded-md bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-2 py-1 text-xs font-mono text-white focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="flex items-center gap-1.5 text-[11px] text-[#888888]">
                    <span>{item.destination === 'event' ? 'Kết thúc' : 'Hạn nộp'}</span>
                    <input
                      type="datetime-local"
                      value={toDatetimeLocalValue(item.due_at)}
                      onChange={(e) =>
                        updateItem(item.id, { due_at: fromDatetimeLocalValue(e.target.value) })
                      }
                      className="rounded-md bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 px-2 py-1 text-xs font-mono text-white focus:outline-none"
                    />
                  </label>

                  <div className="flex items-center gap-1.5 ml-auto">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        title={c.label}
                        onClick={() => updateItem(item.id, { color_tag: c.value })}
                        className={`w-5 h-5 rounded-full flex items-center justify-center border transition-all ${
                          item.color_tag === c.value
                            ? 'border-white scale-110'
                            : 'border-white/15 opacity-60 hover:opacity-100'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${c.dotClass}`} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {item.destination === 'rule' && (
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="text-[11px] text-[#888888]">Mức độ:</span>
                  {(['forbidden', 'warning', 'tip'] as RuleSeverity[]).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => updateItem(item.id, { rule_severity: sev })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                        item.rule_severity === sev
                          ? sev === 'forbidden'
                            ? 'bg-red-500/20 border-red-500/50 text-red-200'
                            : sev === 'warning'
                              ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                              : 'bg-[#0099FF]/20 border-[#0099FF]/50 text-sky-200'
                          : 'bg-[#1C1C1C] border-white/[0.08] text-[#888888] hover:text-white'
                      }`}
                    >
                      {sev === 'forbidden'
                        ? 'Cấm kỵ'
                        : sev === 'warning'
                          ? 'Cảnh báo'
                          : 'Mẹo hay'}
                    </button>
                  ))}
                </div>
              )}

              {item.destination === 'drl_activity' && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-[#888888]">
                    <span>Mục ĐRL</span>
                    <select
                      value={item.drl_category_code || '3.1'}
                      onChange={(e) =>
                        updateItem(item.id, {
                          drl_category_code: e.target.value as DrlCategoryCode,
                        })
                      }
                      className="rounded-md bg-[#1C1C1C] border border-white/[0.1] px-2 py-1 text-xs font-mono text-white focus:outline-none"
                    >
                      {DRL_CODES.map((code) => (
                        <option key={code} value={code}>
                          Mục {code}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex items-center gap-1.5 text-[11px] text-[#888888]">
                    <span>Điểm dự kiến</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="10"
                      value={item.drl_points ?? 2}
                      onChange={(e) =>
                        updateItem(item.id, { drl_points: Number(e.target.value) || 0 })
                      }
                      className="w-16 rounded-md bg-[#1C1C1C] border border-white/[0.1] px-2 py-1 text-xs font-mono text-white focus:outline-none"
                    />
                  </label>

                  <input
                    type="text"
                    value={item.drl_organizer || ''}
                    onChange={(e) => updateItem(item.id, { drl_organizer: e.target.value })}
                    placeholder="Đơn vị tổ chức..."
                    className="flex-1 min-w-[140px] rounded-md bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-1 text-xs text-white placeholder-[#666666] focus:outline-none"
                  />
                </div>
              )}

              {item.destination === 'case_library' && (
                <div className="mt-2.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={item.case_category || 'academic'}
                      onChange={(e) =>
                        updateItem(item.id, {
                          case_category: e.target.value as CaseLibraryCategory,
                        })
                      }
                      className="rounded-md bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-1 text-xs text-white focus:outline-none"
                    >
                      {CASE_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={item.case_severity || 'warning'}
                      onChange={(e) =>
                        updateItem(item.id, {
                          case_severity: e.target.value as CaseLibrarySeverity,
                        })
                      }
                      className="rounded-md bg-[#1C1C1C] border border-white/[0.1] px-2.5 py-1 text-xs text-white focus:outline-none"
                    >
                      <option value="critical">Sự cố nghiêm trọng</option>
                      <option value="warning">Bài học cảnh báo</option>
                      <option value="insight">Kinh nghiệm tối ưu</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={item.case_lesson || ''}
                    onChange={(e) => updateItem(item.id, { case_lesson: e.target.value })}
                    placeholder="Bài học rút ra..."
                    className="w-full rounded-md bg-[#1C1C1C] border border-white/[0.08] px-2.5 py-1.5 text-xs text-[#E4E4E7] placeholder-[#666666] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={item.case_prevention || ''}
                    onChange={(e) => updateItem(item.id, { case_prevention: e.target.value })}
                    placeholder="Quy tắc phòng ngừa lặp lại..."
                    className="w-full rounded-md bg-[#1C1C1C] border border-[#0099FF]/30 px-2.5 py-1.5 text-xs text-sky-200 placeholder-[#666666] focus:outline-none"
                  />
                </div>
              )}

              {item.destination === 'masterplan_batch' &&
                Array.isArray(item.batch_items) &&
                item.batch_items.length > 0 && (
                  <div className="mt-2.5 rounded-lg border border-white/[0.08] bg-[#111111] divide-y divide-white/[0.06] max-h-44 overflow-y-auto">
                    {item.batch_items.map((b, bIdx) => (
                      <div
                        key={bIdx}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[#E4E4E7] truncate">{b.title}</span>
                        <span className="font-mono text-[11px] text-[#888888] shrink-0">
                          {b.due_at ? b.due_at.slice(0, 10) : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          );
        })}
      </div>

      {saveError && (
        <div className="mx-3.5 mb-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {saveError}
        </div>
      )}

      {/* Footer Actions */}
      <div className="px-4 py-3 border-t border-white/[0.08] bg-[#0F0F0F] flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onCancel(messageId)}
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] px-4 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors disabled:opacity-50"
        >
          <X className="w-3.5 h-3.5" />
          Hủy bỏ
        </button>

        <button
          type="button"
          onClick={handleConfirm}
          disabled={selectedCount === 0 || isSaving}
          className="inline-flex items-center gap-2 rounded-full bg-[#0099FF] hover:bg-[#0088EE] px-5 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-40 cursor-pointer"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Đang lưu vào hệ thống...
            </>
          ) : (
            <>
              <Check className="w-3.5 h-3.5" />
              Xác nhận & Lưu tất cả ({selectedCount} mục)
            </>
          )}
        </button>
      </div>
    </div>
  );
};
