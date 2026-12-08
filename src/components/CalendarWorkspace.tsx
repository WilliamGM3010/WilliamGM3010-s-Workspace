import { useCallback, useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Maximize2,
  Minimize2,
  Plus,
  X,
} from 'lucide-react';
import type {
  Deliverable,
  DeliverableColorTag,
  DeliverableItemType,
  Space,
} from '../types/schema';
import { generateId } from '../services/storage';
import { deduplicateDeliverablesList } from '../services/calendarTwoWaySync';
import {
  addDaysToDateKey,
  formatVnDayMonth,
  formatVnTimeHm,
  isDeliverableDone,
  parseDateKeyToUtcNoon,
  resolveDeliverableItemType,
  toVnDateKey,
} from '../utils/format';
import {
  CALENDAR_COLOR_ORDER,
  EDITORIAL_CALENDAR_COLORS,
  buildVnIsoFromDateAndTime,
  getExactVnTimeHm,
  getVnTimeMinutes,
  resolveEditorialColorTag,
  shiftDeliverableSchedule,
} from '../utils/calendarColors';

export type CalendarViewMode = 'two_week' | 'month' | 'week_time';

interface CalendarWorkspaceProps {
  deliverables: Deliverable[];
  spaces: Space[];
  isWork: boolean;
  privacyMode: boolean;
  todayKey: string;
  selectedCalendarDate: string | null;
  selectedDeliverableId: string | null;
  onSelectCalendarDate: (dateKey: string) => void;
  onSelectDeliverable: (deliverableId: string) => void;
  onCreateDeliverable: (deliverable: Deliverable) => void;
  onUpdateDeliverable: (deliverable: Deliverable) => void;
}

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HOURS_RANGE = Array.from({ length: 17 }, (_, i) => i + 7); // 07:00 .. 23:00
const HOUR_ROW_PX = 56;
const START_HOUR = 7;
const END_HOUR = 23;

interface CalendarDayCell {
  dateKey: string;
  dayNum: number;
  monthNum: number;
  yearNum: number;
  isToday: boolean;
  isWeekend: boolean;
  isOutsideMonth?: boolean;
}

interface MultiDaySegment {
  deliverable: Deliverable;
  startCol: number;
  spanCols: number;
  continuesLeft: boolean;
  continuesRight: boolean;
}

function getMondayOfDateKey(dateKey: string): string {
  const dt = parseDateKeyToUtcNoon(dateKey);
  const dow = dt.getUTCDay(); // 0=Sun, 1=Mon, ...
  const deltaToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysToDateKey(dateKey, deltaToMonday);
}

function formatMonthYearTitle(startKey: string, endKey: string, viewMode: CalendarViewMode): string {
  const [sy, sm] = startKey.split('-').map(Number);
  const [ey, em] = endKey.split('-').map(Number);
  if (viewMode === 'month') {
    const midKey = addDaysToDateKey(startKey, 15);
    const [my, mm] = midKey.split('-').map(Number);
    return `Tháng ${mm}, ${my}`;
  }
  if (sy === ey && sm === em) {
    return `Tháng ${sm}, ${sy}`;
  }
  if (sy === ey) {
    return `Tháng ${sm} – Tháng ${em}, ${sy}`;
  }
  return `Tháng ${sm}/${sy} – Tháng ${em}/${ey}`;
}

function formatFullVnDateHeader(dateKey: string): string {
  const dt = parseDateKeyToUtcNoon(dateKey);
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'UTC',
    weekday: 'long',
  }).format(dt);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${formatVnDayMonth(dateKey)}`;
}

export function CalendarWorkspace({
  deliverables,
  spaces,
  isWork,
  privacyMode,
  todayKey,
  selectedCalendarDate,
  selectedDeliverableId,
  onSelectCalendarDate,
  onSelectDeliverable,
  onCreateDeliverable,
  onUpdateDeliverable,
}: CalendarWorkspaceProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const [viewMode, setViewMode] = useState<CalendarViewMode>('two_week');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [typeFilter, setTypeFilter] = useState<'all' | 'deadline' | 'event'>('all');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Drag & Drop state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Quick-Add Popover state (click empty day cell or hourly slot)
  const [quickAddState, setQuickAddState] = useState<{
    dateKey: string;
    timeHm: string;
    fromTimeSlot: boolean;
  } | null>(null);
  const [qaTitle, setQaTitle] = useState('');
  const [qaType, setQaType] = useState<DeliverableItemType>('deadline');
  const [qaTime, setQaTime] = useState('23:59');
  const [qaColor, setQaColor] = useState<DeliverableColorTag>('amber');
  const [qaSpaceId, setQaSpaceId] = useState('');

  // Overflow Day Popover ("+X mục khác")
  const [overflowDateKey, setOverflowDateKey] = useState<string | null>(null);

  // Live current time indicator in Week (Time) view
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const mins = getVnTimeMinutes(new Date().toISOString());
    return mins ?? 9 * 60;
  });

  useEffect(() => {
    const timer = window.setInterval(() => {
      const mins = getVnTimeMinutes(new Date().toISOString());
      if (mins !== null) setNowMinutes(mins);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Escape key closes popovers or fullscreen cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (quickAddState) {
        setQuickAddState(null);
      } else if (overflowDateKey) {
        setOverflowDateKey(null);
      } else if (isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickAddState, overflowDateKey, isFullscreen]);

  // Keep space default valid when spaces change
  useEffect(() => {
    if (spaces.length > 0 && !spaces.some((s) => s.id === qaSpaceId)) {
      setQaSpaceId(spaces[0].id);
    }
  }, [spaces, qaSpaceId]);

  const spaceMap = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);

  // Deduplicate deliverables right before rendering
  const uniqueDeliverables = useMemo(
    () => deduplicateDeliverablesList(deliverables),
    [deliverables]
  );

  // Compute active date window & week rows depending on viewMode
  const calendarWindow = useMemo(() => {
    const baseMonday = getMondayOfDateKey(todayKey);

    if (viewMode === 'week_time') {
      const startKey = addDaysToDateKey(baseMonday, periodOffset * 7);
      const weekDays: CalendarDayCell[] = [];
      for (let i = 0; i < 7; i += 1) {
        const dateKey = addDaysToDateKey(startKey, i);
        const [y, m, d] = dateKey.split('-').map(Number);
        weekDays.push({
          dateKey,
          dayNum: d,
          monthNum: m,
          yearNum: y,
          isToday: dateKey === todayKey,
          isWeekend: i >= 5,
        });
      }
      const endKey = weekDays[6].dateKey;
      return {
        startKey,
        endKey,
        title: formatMonthYearTitle(startKey, endKey, 'week_time'),
        rangeLabel: `${formatVnDayMonth(startKey)} – ${formatVnDayMonth(endKey)}`,
        weeks: [weekDays],
      };
    }

    if (viewMode === 'month') {
      const [ty, tm] = todayKey.split('-').map(Number);
      const targetDate = new Date(Date.UTC(ty, tm - 1 + periodOffset, 1, 12));
      const targetYear = targetDate.getUTCFullYear();
      const targetMonth = targetDate.getUTCMonth() + 1; // 1..12
      const firstOfMonthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
      const gridStart = getMondayOfDateKey(firstOfMonthKey);

      const lastOfMonthDate = new Date(Date.UTC(targetYear, targetMonth, 0, 12));
      const daysInMonth = lastOfMonthDate.getUTCDate();
      const lastOfMonthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(
        daysInMonth
      ).padStart(2, '0')}`;

      const weeks: CalendarDayCell[][] = [];
      let cursor = gridStart;
      for (let w = 0; w < 6; w += 1) {
        const row: CalendarDayCell[] = [];
        for (let col = 0; col < 7; col += 1) {
          const dateKey = addDaysToDateKey(cursor, col);
          const [y, m, d] = dateKey.split('-').map(Number);
          row.push({
            dateKey,
            dayNum: d,
            monthNum: m,
            yearNum: y,
            isToday: dateKey === todayKey,
            isWeekend: col >= 5,
            isOutsideMonth: m !== targetMonth || y !== targetYear,
          });
        }
        weeks.push(row);
        cursor = addDaysToDateKey(cursor, 7);
        if (row[6].dateKey >= lastOfMonthKey && weeks.length >= 5) {
          break;
        }
      }

      const startKey = weeks[0][0].dateKey;
      const endKey = weeks[weeks.length - 1][6].dateKey;
      return {
        startKey,
        endKey,
        title: `Tháng ${targetMonth}, ${targetYear}`,
        rangeLabel: `${formatVnDayMonth(startKey)} – ${formatVnDayMonth(endKey)}`,
        weeks,
      };
    }

    // Default: 2-Week View (14 days)
    const startKey = addDaysToDateKey(baseMonday, periodOffset * 7);
    const days: CalendarDayCell[] = [];
    for (let i = 0; i < 14; i += 1) {
      const dateKey = addDaysToDateKey(startKey, i);
      const [y, m, d] = dateKey.split('-').map(Number);
      days.push({
        dateKey,
        dayNum: d,
        monthNum: m,
        yearNum: y,
        isToday: dateKey === todayKey,
        isWeekend: i % 7 >= 5,
      });
    }
    const endKey = days[13].dateKey;
    return {
      startKey,
      endKey,
      title: formatMonthYearTitle(startKey, endKey, 'two_week'),
      rangeLabel: `${formatVnDayMonth(startKey)} – ${formatVnDayMonth(endKey)}`,
      weeks: [days.slice(0, 7), days.slice(7, 14)],
    };
  }, [todayKey, viewMode, periodOffset]);

  // Compute spanning bars, single-day maps, hourly blocks, counts, and congestion radar
  const calendarData = useMemo(() => {
    const { startKey, endKey, weeks } = calendarWindow;
    const weekSpanningBars: MultiDaySegment[][] = weeks.map(() => []);
    const singleDayMap = new Map<string, Deliverable[]>();
    const allItemsByDayMap = new Map<string, Deliverable[]>();
    const dueCountByDay = new Map<string, number>();

    // For Week (Time) view
    const weekAllDayByDay = new Map<string, Deliverable[]>();
    const weekTimedByDay = new Map<
      string,
      Array<{
        deliverable: Deliverable;
        startMinutes: number;
        endMinutes: number;
      }>
    >();

    let deadlineCountInWindow = 0;
    let eventCountInWindow = 0;

    const sorted = [...uniqueDeliverables].sort((a, b) => {
      const aTime = new Date(a.start_at || a.due_at).getTime();
      const bTime = new Date(b.start_at || b.due_at).getTime();
      return aTime - bTime;
    });

    for (const del of sorted) {
      const dueKey = toVnDateKey(del.due_at);
      if (!dueKey) continue;
      const startKeyDel = del.start_at ? toVnDateKey(del.start_at) : '';
      const hasValidRange = Boolean(startKeyDel && startKeyDel < dueKey);
      const effectiveStart = hasValidRange ? startKeyDel : dueKey;

      if (dueKey < startKey || effectiveStart > endKey) continue;

      const itemType = resolveDeliverableItemType(del);
      if (itemType === 'event') eventCountInWindow += 1;
      else deadlineCountInWindow += 1;

      // Congestion radar ONLY counts open deadlines
      if (
        itemType === 'deadline' &&
        !isDeliverableDone(del.pipeline_stage) &&
        dueKey >= startKey &&
        dueKey <= endKey
      ) {
        dueCountByDay.set(dueKey, (dueCountByDay.get(dueKey) || 0) + 1);
      }

      if (typeFilter !== 'all' && itemType !== typeFilter) continue;

      // Track all overlapping items per day (for Overflow Day Popover)
      for (const weekDays of weeks) {
        for (const day of weekDays) {
          if (day.dateKey >= effectiveStart && day.dateKey <= dueKey) {
            const list = allItemsByDayMap.get(day.dateKey) || [];
            list.push(del);
            allItemsByDayMap.set(day.dateKey, list);
          }
        }
      }

      if (hasValidRange) {
        weeks.forEach((weekDays, wIdx) => {
          const wStart = weekDays[0].dateKey;
          const wEnd = weekDays[6].dateKey;
          if (dueKey < wStart || effectiveStart > wEnd) return;

          const clampedStart = effectiveStart < wStart ? wStart : effectiveStart;
          const clampedEnd = dueKey > wEnd ? wEnd : dueKey;
          const startCol = weekDays.findIndex((d) => d.dateKey === clampedStart);
          const endCol = weekDays.findIndex((d) => d.dateKey === clampedEnd);
          if (startCol === -1 || endCol === -1) return;

          weekSpanningBars[wIdx].push({
            deliverable: del,
            startCol,
            spanCols: endCol - startCol + 1,
            continuesLeft: effectiveStart < wStart,
            continuesRight: dueKey > wEnd,
          });
        });
      } else {
        const list = singleDayMap.get(dueKey) || [];
        list.push(del);
        singleDayMap.set(dueKey, list);

        // Classify into Timed vs All-Day for Week (Time) view
        if (viewMode === 'week_time') {
          const startMins = del.start_at ? getVnTimeMinutes(del.start_at) : null;
          const dueMins = getVnTimeMinutes(del.due_at);
          const isSentinelDue = dueMins === null || dueMins === 23 * 60 + 59 || dueMins === 0;
          const isSentinelStart =
            startMins === null || startMins === 0 || startMins === 23 * 60 + 59;

          if (isSentinelStart && isSentinelDue) {
            const arr = weekAllDayByDay.get(dueKey) || [];
            arr.push(del);
            weekAllDayByDay.set(dueKey, arr);
          } else {
            let sMin = !isSentinelStart && startMins !== null ? startMins : dueMins!;
            let eMin =
              !isSentinelDue && dueMins !== null && dueMins > sMin
                ? dueMins
                : Math.min(24 * 60, sMin + 60);
            // Clamp to visible 07:00..23:59 range if item starts before 07:00
            if (eMin <= START_HOUR * 60) {
              const arr = weekAllDayByDay.get(dueKey) || [];
              arr.push(del);
              weekAllDayByDay.set(dueKey, arr);
            } else {
              sMin = Math.max(START_HOUR * 60, sMin);
              eMin = Math.min((END_HOUR + 1) * 60, Math.max(sMin + 35, eMin));
              const arr = weekTimedByDay.get(dueKey) || [];
              arr.push({ deliverable: del, startMinutes: sMin, endMinutes: eMin });
              weekTimedByDay.set(dueKey, arr);
            }
          }
        }
      }
    }

    const congestedDays = Array.from(dueCountByDay.entries())
      .filter(([, count]) => count >= 3)
      .sort((a, b) => a[0].localeCompare(b[0]));

    return {
      weekSpanningBars,
      singleDayMap,
      allItemsByDayMap,
      dueCountByDay,
      weekAllDayByDay,
      weekTimedByDay,
      deadlineCountInWindow,
      eventCountInWindow,
      congestedDays,
    };
  }, [calendarWindow, uniqueDeliverables, typeFilter, viewMode]);

  const overflowItems = useMemo(() => {
    if (!overflowDateKey) return [];
    const list = calendarData.allItemsByDayMap.get(overflowDateKey) || [];
    return [...list].sort((a, b) => {
      const aMin = getVnTimeMinutes(a.start_at || a.due_at) ?? 23 * 60 + 59;
      const bMin = getVnTimeMinutes(b.start_at || b.due_at) ?? 23 * 60 + 59;
      return aMin - bMin;
    });
  }, [overflowDateKey, calendarData.allItemsByDayMap]);

  // === Handlers ===
  const handleSwitchViewMode = useCallback((nextMode: CalendarViewMode) => {
    setViewMode(nextMode);
    setPeriodOffset(0);
    setOverflowDateKey(null);
  }, []);

  const handleToggleDone = useCallback(
    (del: Deliverable) => {
      const currentlyDone = isDeliverableDone(del.pipeline_stage);
      const nextStage = currentlyDone
        ? isWork
          ? 'Dự thảo (Draft)'
          : 'Đang soạn thảo'
        : isWork
          ? 'Đã nghiệm thu (Approved)'
          : 'Đã hoàn thành nộp bài';
      onUpdateDeliverable({ ...del, pipeline_stage: nextStage });
    },
    [isWork, onUpdateDeliverable]
  );

  const openQuickAddPopover = useCallback(
    (dateKey: string, initialTimeHm?: string) => {
      const fromTimeSlot = Boolean(initialTimeHm);
      const defaultType: DeliverableItemType = fromTimeSlot ? 'event' : 'deadline';
      const defaultTime = initialTimeHm || (defaultType === 'deadline' ? '23:59' : '09:00');
      setOverflowDateKey(null);
      setQuickAddState({ dateKey, timeHm: defaultTime, fromTimeSlot });
      setQaTitle('');
      setQaType(defaultType);
      setQaTime(defaultTime);
      setQaColor(defaultType === 'deadline' ? 'amber' : 'slate');
      setQaSpaceId(spaces[0]?.id || '');
    },
    [spaces]
  );

  const handleQaTypeChange = (nextType: DeliverableItemType) => {
    setQaType(nextType);
    if (!quickAddState?.fromTimeSlot) {
      setQaTime(nextType === 'deadline' ? '23:59' : '09:00');
    }
    if (nextType === 'deadline' && qaColor === 'slate') setQaColor('amber');
    if (nextType === 'event' && qaColor === 'amber') setQaColor('slate');
  };

  const handleSubmitQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!quickAddState || !qaTitle.trim()) return;
    const targetSpaceId = qaSpaceId || spaces[0]?.id || '';
    if (!targetSpaceId) return;

    const { dateKey } = quickAddState;
    const safeTime = /^\d{2}:\d{2}$/.test(qaTime)
      ? qaTime
      : qaType === 'deadline'
        ? '23:59'
        : '09:00';

    let startAt: string | null = null;
    let dueAt = buildVnIsoFromDateAndTime(dateKey, safeTime);

    if (qaType === 'event') {
      startAt = buildVnIsoFromDateAndTime(dateKey, safeTime);
      const [hh, mm] = safeTime.split(':').map(Number);
      const endMins = Math.min(23 * 60 + 55, hh * 60 + mm + 60);
      const endHh = String(Math.floor(endMins / 60)).padStart(2, '0');
      const endMm = String(endMins % 60).padStart(2, '0');
      dueAt = buildVnIsoFromDateAndTime(dateKey, `${endHh}:${endMm}`);
    }

    const created: Deliverable = {
      id: generateId('del'),
      space_id: targetSpaceId,
      title: qaTitle.trim(),
      item_type: qaType,
      start_at: startAt,
      due_at: dueAt,
      channel: isWork ? 'Email / Slack' : 'LMS',
      submission_url: '',
      required_format: qaType === 'deadline' ? '.pdf' : '',
      naming_pattern: '',
      pipeline_stage: isWork ? 'Dự thảo (Draft)' : 'Chưa bắt đầu',
      direction: 'mine',
      eisenhower_quadrant: qaColor === 'crimson' ? 'urgent_important' : 'important',
      color_tag: qaColor,
      proof_url: '',
      proof_note: '',
      is_sensitive: isWork,
      created_at: new Date().toISOString(),
    };

    onCreateDeliverable(created);
    setQuickAddState(null);
    setQaTitle('');
  };

  // Drag & Drop handlers
  const handleCardDragStart = (e: DragEvent, delId: string) => {
    e.stopPropagation();
    e.dataTransfer.setData('text/plain', delId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggingId(delId);
  };

  const handleCardDragEnd = () => {
    setDraggingId(null);
    setDragOverTarget(null);
  };

  const handleCellDragOver = (e: DragEvent, targetKey: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverTarget !== targetKey) {
      setDragOverTarget(targetKey);
    }
  };

  const handleCellDrop = (e: DragEvent, targetDateKey: string, targetHourHm?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const delId = e.dataTransfer.getData('text/plain') || draggingId;
    setDraggingId(null);
    setDragOverTarget(null);
    if (!delId) return;
    const found = uniqueDeliverables.find((d) => d.id === delId);
    if (!found) return;
    const oldDueKey = toVnDateKey(found.due_at);
    const oldStartKey = found.start_at ? toVnDateKey(found.start_at) : oldDueKey;
    const oldTimeHm = getExactVnTimeHm(found.start_at || found.due_at);
    if (!targetHourHm && oldDueKey === targetDateKey && oldStartKey === targetDateKey) {
      return;
    }
    if (targetHourHm && oldDueKey === targetDateKey && oldTimeHm === targetHourHm) {
      return;
    }
    const shifted = shiftDeliverableSchedule(found, targetDateKey, targetHourHm);
    onUpdateDeliverable(shifted);
  };

  // Reusable editorial card renderer for 2-Week & Month grid cells
  const renderDayCard = (del: Deliverable, onAfterSelect?: () => void) => {
    const sp = spaceMap.get(del.space_id);
    const done = isDeliverableDone(del.pipeline_stage);
    const itemType = resolveDeliverableItemType(del);
    const isEvent = itemType === 'event';
    const colorTag = resolveEditorialColorTag(del);
    const palette = EDITORIAL_CALENDAR_COLORS[colorTag];
    const shouldBlur = privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
    const isSel = selectedDeliverableId === del.id;
    const isDragging = draggingId === del.id;

    const timeLabel = isEvent
      ? formatVnTimeHm(del.start_at || del.due_at)
      : getExactVnTimeHm(del.due_at);

    const handleCardActivate = () => {
      onAfterSelect?.();
      onSelectDeliverable(del.id);
    };

    if (isEvent) {
      return (
        <div
          key={del.id}
          draggable
          onDragStart={(e) => handleCardDragStart(e, del.id)}
          onDragEnd={handleCardDragEnd}
          onClick={(e) => {
            e.stopPropagation();
            handleCardActivate();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              handleCardActivate();
            }
          }}
          title={`Sự kiện${timeLabel ? ` (${timeLabel})` : ''} · ${sp?.code || 'CAL'} · ${del.title}`}
          style={{
            backgroundColor: palette.bgHex,
            borderColor: palette.borderHex,
            color: palette.textHex,
          }}
          className={`group relative w-full text-left px-2 py-1.5 rounded-md border transition-all cursor-pointer select-none ${
            isSel ? 'ring-2 ring-[#0099FF] ring-offset-1 ring-offset-[#0E0E0E]' : 'hover:brightness-110'
          } ${done ? 'opacity-55 line-through' : ''} ${
            isDragging ? 'opacity-40 scale-[0.98]' : ''
          } ${shouldBlur ? 'privacy-blur' : ''}`}
        >
          <div className="flex items-start gap-1.5">
            <span
              className="w-2 h-2 rounded-full shrink-0 mt-[5px]"
              style={{ backgroundColor: palette.accentHex }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] leading-[1.35] line-clamp-2 break-words">
                {timeLabel && (
                  <span className="font-mono text-[11px] font-medium tabular-nums mr-1.5 opacity-80">
                    {timeLabel}
                  </span>
                )}
                <span>{del.title}</span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Deadline card: thick left vertical bar (3.5px), bold medium title, IBM Plex Mono due time, hover quick-complete checkbox
    return (
      <div
        key={del.id}
        draggable
        onDragStart={(e) => handleCardDragStart(e, del.id)}
        onDragEnd={handleCardDragEnd}
        onClick={(e) => {
          e.stopPropagation();
          handleCardActivate();
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            handleCardActivate();
          }
        }}
        title={`Deadline (${timeLabel || '23:59'}) · ${sp?.code || 'TASK'} · ${del.title}`}
        style={{
          backgroundColor: palette.bgHex,
          borderColor: palette.borderHex,
          borderLeftColor: palette.accentHex,
          color: palette.textHex,
        }}
        className={`group relative w-full text-left pl-2 pr-2 py-1.5 rounded-r-md rounded-l-[2px] border border-l-[3.5px] transition-all cursor-pointer select-none ${
          isSel ? 'ring-2 ring-[#0099FF] ring-offset-1 ring-offset-[#0E0E0E]' : 'hover:brightness-110'
        } ${done ? 'opacity-55 line-through' : ''} ${
          isDragging ? 'opacity-40 scale-[0.98]' : ''
        } ${shouldBlur ? 'privacy-blur' : ''}`}
      >
        <div className="flex items-start gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium leading-[1.35] line-clamp-2 break-words">
              {del.title}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums opacity-75">
              <span>{timeLabel || '23:59'}</span>
              {sp?.code && <span className="truncate max-w-[68px]">{sp.code}</span>}
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleDone(del);
            }}
            aria-label={done ? 'Mở lại deadline' : 'Hoàn thành nhanh'}
            title={done ? 'Mở lại' : 'Đánh dấu xong'}
            className={`w-4 h-4 rounded-[3px] border flex items-center justify-center shrink-0 mt-0.5 transition-opacity cursor-pointer ${
              done
                ? 'opacity-100 bg-[#0099FF] border-[#0099FF] text-white'
                : 'opacity-0 group-hover:opacity-100 focus:opacity-100 bg-[#111111]/80 border-white/30 hover:border-white'
            }`}
          >
            {done && <Check className="w-2.5 h-2.5" strokeWidth={2.5} />}
          </button>
        </div>
      </div>
    );
  };

  // Render the 2-Week or Month calendar grid
  const renderDayGrid = () => {
    const isMonth = viewMode === 'month';
    const maxVisiblePerDay = isMonth ? 2 : 3;
    const minCellHeightClass = isMonth
      ? 'min-h-[120px] xl:min-h-[136px]'
      : 'min-h-[136px] xl:min-h-[150px]';

    return (
      <div className="overflow-x-auto flex-1">
        <div className="min-w-[780px] border border-white/[0.08] rounded-xl overflow-hidden bg-[#0E0E0E]">
          {/* Weekday Labels */}
          <div className="grid grid-cols-7 bg-[#121212] border-b border-white/[0.07]">
            {WEEKDAY_LABELS.map((label, idx) => (
              <div
                key={label}
                className={`px-3 py-2 text-xs font-mono font-semibold text-center ${
                  idx >= 5 ? 'text-[#666666]' : 'text-[#A1A1AA]'
                } ${idx > 0 ? 'border-l border-white/[0.06]' : ''}`}
              >
                {label}
              </div>
            ))}
          </div>

          {/* Week Rows */}
          {calendarWindow.weeks.map((weekDays, wIdx) => {
            const spanningBars = calendarData.weekSpanningBars[wIdx] || [];
            return (
              <div
                key={weekDays[0].dateKey}
                className={wIdx > 0 ? 'border-t border-white/[0.06]' : ''}
              >
                {/* Continuous Colored Multi-Day Spanning Bars */}
                {spanningBars.length > 0 && (
                  <div className="bg-[#111111] border-b border-white/[0.06] py-1.5 space-y-1">
                    {spanningBars.map((seg) => {
                      const sp = spaceMap.get(seg.deliverable.space_id);
                      const done = isDeliverableDone(seg.deliverable.pipeline_stage);
                      const isEvent = resolveDeliverableItemType(seg.deliverable) === 'event';
                      const palette =
                        EDITORIAL_CALENDAR_COLORS[resolveEditorialColorTag(seg.deliverable)];
                      const shouldBlur =
                        privacyMode &&
                        (seg.deliverable.is_sensitive || sp?.is_sensitive || isWork);
                      const isSelected = selectedDeliverableId === seg.deliverable.id;

                      return (
                        <div
                          key={`${wIdx}-${seg.deliverable.id}`}
                          className="grid grid-cols-7 px-1.5"
                        >
                          <button
                            type="button"
                            draggable
                            onDragStart={(e) => handleCardDragStart(e, seg.deliverable.id)}
                            onDragEnd={handleCardDragEnd}
                            onClick={() => onSelectDeliverable(seg.deliverable.id)}
                            style={{
                              gridColumn: `${seg.startCol + 1} / span ${seg.spanCols}`,
                              backgroundColor: palette.bgHex,
                              borderColor: palette.borderHex,
                              borderLeftColor: palette.accentHex,
                              color: palette.textHex,
                            }}
                            title={`${isEvent ? 'Sự kiện nhiều ngày' : 'Deadline nhiều ngày'} · ${sp?.code || ''} · ${seg.deliverable.title}`}
                            className={`flex items-center gap-1.5 text-left px-2.5 py-1 text-[13px] font-medium truncate border ${
                              isEvent ? 'border-l-[3px]' : 'border-l-[3.5px]'
                            } transition-all cursor-pointer ${
                              seg.continuesLeft ? 'rounded-l-none' : 'rounded-l-md'
                            } ${seg.continuesRight ? 'rounded-r-none' : 'rounded-r-md'} ${
                              isSelected ? 'ring-2 ring-[#0099FF]' : 'hover:brightness-110'
                            } ${done ? 'opacity-55 line-through' : ''} ${
                              shouldBlur ? 'privacy-blur' : ''
                            }`}
                          >
                            {isEvent && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: palette.accentHex }}
                                aria-hidden="true"
                              />
                            )}
                            {sp?.code && (
                              <span className="font-mono text-[11px] opacity-80 shrink-0">
                                {sp.code}
                              </span>
                            )}
                            <span className="truncate">{seg.deliverable.title}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 7 Day Cells */}
                <div className="grid grid-cols-7">
                  {weekDays.map((day, colIdx) => {
                    const dayItems = calendarData.singleDayMap.get(day.dateKey) || [];
                    const openDueHere = calendarData.dueCountByDay.get(day.dateKey) || 0;
                    const isCongested = openDueHere >= 3;
                    const isSelectedDay = selectedCalendarDate === day.dateKey;
                    const isDragTarget = dragOverTarget === day.dateKey;
                    const visibleItems = dayItems.slice(0, maxVisiblePerDay);
                    const overflowCount = Math.max(0, dayItems.length - maxVisiblePerDay);

                    return (
                      <div
                        key={day.dateKey}
                        onClick={() => openQuickAddPopover(day.dateKey)}
                        onDragOver={(e) => handleCellDragOver(e, day.dateKey)}
                        onDragLeave={() => {
                          if (dragOverTarget === day.dateKey) setDragOverTarget(null);
                        }}
                        onDrop={(e) => handleCellDrop(e, day.dateKey)}
                        className={`group/cell ${minCellHeightClass} p-2.5 flex flex-col justify-between transition-colors cursor-pointer ${
                          colIdx > 0 ? 'border-l border-white/[0.06]' : ''
                        } ${
                          day.isToday
                            ? 'bg-[#0099FF]/[0.05] border-t-2 border-t-[#0099FF]'
                            : isSelectedDay
                              ? 'bg-white/[0.05]'
                              : day.isOutsideMonth
                                ? 'bg-[#0A0A0A] opacity-45'
                                : day.isWeekend
                                  ? 'bg-[#0C0C0C] hover:bg-white/[0.03]'
                                  : 'bg-[#0E0E0E] hover:bg-white/[0.03]'
                        } ${isDragTarget ? 'ring-2 ring-inset ring-[#0099FF] bg-[#0099FF]/10' : ''}`}
                      >
                        <div className="space-y-2">
                          {/* Day Number Row */}
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectCalendarDate(day.dateKey);
                              }}
                              title="Xem chi tiết ngày này trong thanh bên"
                              className={`inline-flex items-center justify-center font-mono tabular-nums text-xs leading-none transition-colors cursor-pointer ${
                                day.isToday
                                  ? 'w-6 h-6 rounded-full bg-[#0099FF] text-white font-semibold'
                                  : 'px-1 py-0.5 rounded text-[#A1A1AA] hover:text-white hover:bg-white/[0.08] font-medium'
                              }`}
                            >
                              {day.dayNum === 1 || (wIdx === 0 && colIdx === 0 && !day.isToday)
                                ? `${day.dayNum}/${day.monthNum}`
                                : day.dayNum}
                            </button>

                            <div className="flex items-center gap-1">
                              {isCongested && (
                                <span
                                  title={`Ngày có ${openDueHere} hạn nộp`}
                                  className="text-[10px] font-mono tabular-nums font-semibold text-red-400"
                                >
                                  {openDueHere} hạn
                                </span>
                              )}
                              <span
                                aria-hidden="true"
                                className="opacity-0 group-hover/cell:opacity-100 text-[#888888] transition-opacity"
                              >
                                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </span>
                            </div>
                          </div>

                          {/* Dark Translucent Cards */}
                          <div className="space-y-1.5">
                            {visibleItems.map((del) => renderDayCard(del))}

                            {overflowCount > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setQuickAddState(null);
                                  setOverflowDateKey(day.dateKey);
                                }}
                                className="w-full text-left px-1.5 py-0.5 text-xs font-mono tabular-nums font-semibold text-[#38BDF8] hover:text-white hover:bg-white/[0.06] rounded transition-colors cursor-pointer"
                              >
                                +{overflowCount} mục khác
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Render the Week Hourly Time Grid (07:00 – 23:00)
  const renderWeekTimeGrid = () => {
    const weekDays = calendarWindow.weeks[0] || [];
    const spanningBars = calendarData.weekSpanningBars[0] || [];
    const totalGridHeight = HOURS_RANGE.length * HOUR_ROW_PX;
    const showNowLine = nowMinutes >= START_HOUR * 60 && nowMinutes <= (END_HOUR + 1) * 60;
    const nowTopPx = ((nowMinutes - START_HOUR * 60) / 60) * HOUR_ROW_PX;

    return (
      <div className="overflow-x-auto flex-1">
        <div className="min-w-[820px] border border-white/[0.08] rounded-xl overflow-hidden bg-[#0E0E0E]">
          {/* Day Column Header */}
          <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] bg-[#121212] border-b border-white/[0.07]">
            <div className="px-2 py-2.5 text-[10px] font-mono text-[#666666] flex items-center justify-center">
              GMT+7
            </div>
            {weekDays.map((day, idx) => (
              <div
                key={day.dateKey}
                onClick={() => onSelectCalendarDate(day.dateKey)}
                className={`px-2.5 py-2 border-l border-white/[0.06] flex items-center justify-center gap-2 cursor-pointer ${
                  day.isToday ? 'bg-[#0099FF]/[0.06] border-t-2 border-t-[#0099FF]' : ''
                }`}
              >
                <span className="font-mono text-xs text-[#888888]">{WEEKDAY_LABELS[idx]}</span>
                <span
                  className={`inline-flex items-center justify-center font-mono tabular-nums text-xs ${
                    day.isToday
                      ? 'w-6 h-6 rounded-full bg-[#0099FF] text-white font-semibold'
                      : 'text-white font-semibold'
                  }`}
                >
                  {day.dayNum}
                </span>
              </div>
            ))}
          </div>

          {/* All-day / Multi-day / End-of-day Deadline Strip */}
          <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] bg-[#111111] border-b border-white/[0.07]">
            <div className="px-2 py-2 text-[10px] font-mono text-[#777777] text-center leading-tight flex items-center justify-center">
              Cả ngày
            </div>
            <div className="col-span-7 border-l border-white/[0.06] p-1.5 space-y-1.5">
              {spanningBars.length > 0 && (
                <div className="space-y-1">
                  {spanningBars.map((seg) => {
                    const palette =
                      EDITORIAL_CALENDAR_COLORS[resolveEditorialColorTag(seg.deliverable)];
                    const done = isDeliverableDone(seg.deliverable.pipeline_stage);
                    return (
                      <div key={seg.deliverable.id} className="grid grid-cols-7">
                        <button
                          type="button"
                          onClick={() => onSelectDeliverable(seg.deliverable.id)}
                          style={{
                            gridColumn: `${seg.startCol + 1} / span ${seg.spanCols}`,
                            backgroundColor: palette.bgHex,
                            borderColor: palette.borderHex,
                            borderLeftColor: palette.accentHex,
                            color: palette.textHex,
                          }}
                          className={`text-left px-2 py-1 text-xs font-medium truncate border border-l-[3px] rounded-md cursor-pointer ${
                            done ? 'opacity-55 line-through' : ''
                          }`}
                        >
                          {seg.deliverable.title}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-7 gap-1">
                {weekDays.map((day) => {
                  const allDayItems = calendarData.weekAllDayByDay.get(day.dateKey) || [];
                  return (
                    <div
                      key={day.dateKey}
                      onClick={() => openQuickAddPopover(day.dateKey)}
                      onDragOver={(e) => handleCellDragOver(e, `allday-${day.dateKey}`)}
                      onDrop={(e) => handleCellDrop(e, day.dateKey)}
                      className={`min-h-[30px] space-y-1 rounded p-0.5 cursor-pointer ${
                        dragOverTarget === `allday-${day.dateKey}`
                          ? 'ring-1 ring-[#0099FF] bg-[#0099FF]/10'
                          : ''
                      }`}
                    >
                      {allDayItems.map((del) => renderDayCard(del))}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Scrollable 07:00 – 23:00 Hourly Grid */}
          <div className={isFullscreen ? 'overflow-y-auto max-h-[calc(100vh-270px)]' : 'overflow-y-auto max-h-[600px]'}>
            <div className="grid grid-cols-[64px_repeat(7,minmax(0,1fr))] relative">
              {/* Left Hour Axis */}
              <div className="bg-[#0B0B0B]" style={{ height: `${totalGridHeight}px` }}>
                {HOURS_RANGE.map((hour) => (
                  <div
                    key={hour}
                    style={{ height: `${HOUR_ROW_PX}px` }}
                    className="pr-2 pt-1 text-right font-mono tabular-nums text-[11px] text-[#666666] border-b border-white/[0.06]"
                  >
                    {String(hour).padStart(2, '0')}:00
                  </div>
                ))}
              </div>

              {/* 7 Day Columns */}
              {weekDays.map((day) => {
                const timedBlocks = calendarData.weekTimedByDay.get(day.dateKey) || [];
                return (
                  <div
                    key={day.dateKey}
                    style={{ height: `${totalGridHeight}px` }}
                    className={`relative border-l border-white/[0.06] ${
                      day.isToday ? 'bg-[#0099FF]/[0.04]' : 'bg-[#0E0E0E]'
                    }`}
                  >
                    {/* Clickable & Droppable Hour Slots */}
                    {HOURS_RANGE.map((hour) => {
                      const hourHm = `${String(hour).padStart(2, '0')}:00`;
                      const slotKey = `${day.dateKey}__${hourHm}`;
                      const isOver = dragOverTarget === slotKey;
                      return (
                        <div
                          key={hour}
                          style={{ height: `${HOUR_ROW_PX}px` }}
                          onClick={() => openQuickAddPopover(day.dateKey, hourHm)}
                          onDragOver={(e) => handleCellDragOver(e, slotKey)}
                          onDragLeave={() => {
                            if (dragOverTarget === slotKey) setDragOverTarget(null);
                          }}
                          onDrop={(e) => handleCellDrop(e, day.dateKey, hourHm)}
                          className={`border-b border-white/[0.05] hover:bg-white/[0.04] transition-colors cursor-pointer ${
                            isOver ? 'bg-[#0099FF]/10 ring-1 ring-inset ring-[#0099FF]' : ''
                          }`}
                        />
                      );
                    })}

                    {/* Live Current Time Line on Today */}
                    {day.isToday && showNowLine && (
                      <div
                        style={{ top: `${nowTopPx}px` }}
                        className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                      >
                        <span className="w-2 h-2 rounded-full bg-[#0099FF] -ml-1 shrink-0" />
                        <div className="h-[1.5px] flex-1 bg-[#0099FF]" />
                      </div>
                    )}

                    {/* Positioned Timed Event / Deadline Blocks */}
                    {timedBlocks.map(({ deliverable: del, startMinutes, endMinutes }) => {
                      const palette =
                        EDITORIAL_CALENDAR_COLORS[resolveEditorialColorTag(del)];
                      const isEvent = resolveDeliverableItemType(del) === 'event';
                      const done = isDeliverableDone(del.pipeline_stage);
                      const sp = spaceMap.get(del.space_id);
                      const shouldBlur =
                        privacyMode && (del.is_sensitive || sp?.is_sensitive || isWork);
                      const isSel = selectedDeliverableId === del.id;
                      const topPx = ((startMinutes - START_HOUR * 60) / 60) * HOUR_ROW_PX;
                      const heightPx = Math.max(
                        34,
                        ((endMinutes - startMinutes) / 60) * HOUR_ROW_PX - 2
                      );
                      const startHm = getExactVnTimeHm(del.start_at || del.due_at);

                      return (
                        <div
                          key={del.id}
                          draggable
                          onDragStart={(e) => handleCardDragStart(e, del.id)}
                          onDragEnd={handleCardDragEnd}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDeliverable(del.id);
                          }}
                          style={{
                            top: `${topPx}px`,
                            height: `${heightPx}px`,
                            backgroundColor: palette.bgHex,
                            borderColor: palette.borderHex,
                            borderLeftColor: palette.accentHex,
                            color: palette.textHex,
                          }}
                          title={`${isEvent ? 'Sự kiện' : 'Deadline'} (${startHm}) · ${del.title}`}
                          className={`absolute inset-x-1 z-10 px-2 py-1 rounded-md border ${
                            isEvent ? 'border-l-[2.5px]' : 'border-l-[3.5px]'
                          } overflow-hidden cursor-pointer transition-all ${
                            isSel ? 'ring-2 ring-[#0099FF]' : 'hover:brightness-110'
                          } ${done ? 'opacity-55 line-through' : ''} ${
                            shouldBlur ? 'privacy-blur' : ''
                          }`}
                        >
                          <div className="flex items-center gap-1 font-mono text-[10px] tabular-nums opacity-80">
                            {isEvent && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: palette.accentHex }}
                              />
                            )}
                            <span>{startHm}</span>
                            {sp?.code && <span className="truncate">· {sp.code}</span>}
                          </div>
                          <div className="text-[12px] font-medium leading-snug line-clamp-2">
                            {del.title}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const workspaceBody = (
    <section
      className={
        isFullscreen
          ? 'fixed inset-4 z-50 bg-[#0E0E0E] border border-white/[0.15] rounded-2xl p-5 sm:p-6 flex flex-col gap-4 overflow-hidden shadow-2xl'
          : 'bg-[#0E0E0E] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-4 relative'
      }
    >
      {/* Single-Row Clean Calendar Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* LEFT: Period Title + < Hôm nay > */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#0099FF] shrink-0" strokeWidth={1.75} />
            <h2 className="text-base font-bold text-white tracking-tight whitespace-nowrap">
              {calendarWindow.title}
            </h2>
          </div>

          <div className="inline-flex items-center border border-white/[0.08] rounded-lg bg-[#161616]">
            <button
              type="button"
              onClick={() => setPeriodOffset((p) => p - 1)}
              aria-label="Kỳ trước"
              className="p-1.5 text-[#888888] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setPeriodOffset(0)}
              className="px-2.5 py-1 text-xs font-medium text-white hover:bg-white/[0.06] border-x border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setPeriodOffset((p) => p + 1)}
              aria-label="Kỳ sau"
              className="p-1.5 text-[#888888] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* CENTER: 3-Mode View Switcher */}
        <div
          role="tablist"
          aria-label="Chế độ xem lịch"
          className="inline-flex items-center border border-white/[0.08] rounded-lg bg-[#161616] p-0.5"
        >
          {(
            [
              { key: 'two_week', label: '2 Tuần' },
              { key: 'month', label: 'Tháng' },
              { key: 'week_time', label: 'Tuần (Giờ)' },
            ] as const
          ).map((mode) => {
            const active = viewMode === mode.key;
            return (
              <button
                key={mode.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchViewMode(mode.key)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0099FF] text-white'
                    : 'text-[#888888] hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>

        {/* RIGHT: Filter + Counter + Congestion + Fullscreen */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Lọc loại mục lịch"
            className="inline-flex items-center border border-white/[0.08] rounded-lg bg-[#161616] p-0.5"
          >
            {(
              [
                { key: 'all', label: 'Tất cả' },
                { key: 'deadline', label: 'Deadline' },
                { key: 'event', label: 'Sự kiện' },
              ] as const
            ).map((opt) => {
              const active = typeFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTypeFilter(opt.key)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-[5px] transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#262626] text-white'
                      : 'text-[#888888] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <span className="font-mono tabular-nums text-xs text-[#888888] px-1 whitespace-nowrap">
            <strong className="font-semibold text-white">
              {calendarData.deadlineCountInWindow}
            </strong>{' '}
            hạn ·{' '}
            <strong className="font-semibold text-white">
              {calendarData.eventCountInWindow}
            </strong>{' '}
            sự kiện
          </span>

          {calendarData.congestedDays.length > 0 && (
            <button
              type="button"
              onClick={() => setOverflowDateKey(calendarData.congestedDays[0][0])}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-300 bg-red-500/15 border border-red-500/35 rounded-md cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              Dồn lịch ({formatVnDayMonth(calendarData.congestedDays[0][0])}:{' '}
              <span className="font-mono tabular-nums">{calendarData.congestedDays[0][1]}</span>)
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            title={isFullscreen ? 'Thu gọn lịch (Esc)' : 'Mở rộng toàn màn hình'}
            aria-label={isFullscreen ? 'Thu gọn lịch' : 'Mở rộng toàn màn hình'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#E4E4E7] bg-[#161616] border border-white/[0.1] hover:border-white/[0.25] hover:text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                Thu gọn
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                Mở rộng
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Calendar Grid Body */}
      {viewMode === 'week_time' ? renderWeekTimeGrid() : renderDayGrid()}

      {/* Clean Dark Studio Color Legend Footer */}
      <div className="pt-2.5 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#888888] shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {CALENDAR_COLOR_ORDER.map((tag) => {
            const spec = EDITORIAL_CALENDAR_COLORS[tag];
            return (
              <span key={tag} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: spec.accentHex }}
                  aria-hidden="true"
                />
                <span>{spec.legendLabel}</span>
              </span>
            );
          })}
        </div>
        <span className="font-mono text-[10px] text-[#666666] whitespace-nowrap">
          Bấm ô trống để thêm nhanh · Kéo thẻ để dời ngày
        </span>
      </div>

      {/* QUICK-ADD POPOVER */}
      {quickAddState && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setQuickAddState(null);
          }}
        >
          <form
            onSubmit={handleSubmitQuickAdd}
            className="w-full max-w-md bg-[#111111] border border-white/[0.12] rounded-2xl p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#0099FF]">
                  Thêm nhanh lên lịch
                </div>
                <div className="text-sm font-bold text-white mt-0.5">
                  {formatFullVnDateHeader(quickAddState.dateKey)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickAddState(null)}
                aria-label="Đóng hộp thêm nhanh"
                className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="inline-flex w-full rounded-lg border border-white/[0.08] bg-[#161616] p-0.5">
              {(
                [
                  { key: 'deadline', label: 'Deadline' },
                  { key: 'event', label: 'Sự kiện' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleQaTypeChange(opt.key)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    qaType === opt.key
                      ? 'bg-[#0099FF] text-white'
                      : 'text-[#888888] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#888888] mb-1">
                Tiêu đề
              </label>
              <input
                type="text"
                required
                autoFocus
                value={qaTitle}
                onChange={(e) => setQaTitle(e.target.value)}
                placeholder={
                  qaType === 'event'
                    ? 'VD: Họp ban truyền thông, Tập huấn, Xem phim...'
                    : 'VD: Nộp bài phân tích SPSS, Chốt thiết kế booklet...'
                }
                className="w-full px-3 py-2 text-sm bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 focus:outline-none rounded-lg text-white placeholder-[#666666]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#888888] mb-1">
                  {qaType === 'event' ? 'Giờ bắt đầu' : 'Giờ hạn chót'}
                </label>
                <div className="relative">
                  <Clock
                    className="w-3.5 h-3.5 text-[#888888] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
                  <input
                    type="time"
                    value={qaTime}
                    onChange={(e) => setQaTime(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 focus:outline-none rounded-lg text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#888888] mb-1">
                  {isWork ? 'Dự án' : 'Môn học / Nhóm'}
                </label>
                <select
                  value={qaSpaceId || spaces[0]?.id || ''}
                  onChange={(e) => setQaSpaceId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-[#1C1C1C] border border-white/[0.1] focus:border-[#0099FF]/60 focus:outline-none rounded-lg text-white"
                >
                  {spaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.code ? `${sp.code} — ${sp.name}` : sp.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-medium text-[#888888] mb-1.5">
                Màu sắc phân loại
              </span>
              <div className="flex items-center gap-2.5">
                {CALENDAR_COLOR_ORDER.map((tag) => {
                  const spec = EDITORIAL_CALENDAR_COLORS[tag];
                  const active = qaColor === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setQaColor(tag)}
                      title={`${spec.name} — ${spec.legendLabel}`}
                      style={{ backgroundColor: spec.accentHex }}
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                        active ? 'ring-2 ring-offset-2 ring-offset-[#111111] ring-white scale-105' : 'opacity-80 hover:opacity-100'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickAddState(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white bg-white/[0.06] border border-white/[0.1] rounded-full cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={spaces.length === 0 || !qaTitle.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-full cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                Lưu &amp; đồng bộ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* OVERFLOW DAY POPOVER */}
      {overflowDateKey && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOverflowDateKey(null);
          }}
        >
          <div className="w-full max-w-md max-h-[80vh] bg-[#111111] border border-white/[0.12] rounded-2xl flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-[#0099FF]">
                  Toàn bộ lịch trong ngày ({overflowItems.length})
                </div>
                <div className="text-sm font-bold text-white mt-0.5">
                  {formatFullVnDateHeader(overflowDateKey)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOverflowDateKey(null)}
                aria-label="Đóng danh sách ngày"
                className="p-1 text-[#888888] hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {overflowItems.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#888888]">
                  Không có mục lịch nào trong ngày này.
                </div>
              ) : (
                overflowItems.map((del) =>
                  renderDayCard(del, () => setOverflowDateKey(null))
                )
              )}
            </div>

            <div className="px-5 py-3 border-t border-white/[0.08] bg-[#0D0D0D] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const target = overflowDateKey;
                  setOverflowDateKey(null);
                  openQuickAddPopover(target);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-full cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                Thêm vào ngày này
              </button>
              <button
                type="button"
                onClick={() => setOverflowDateKey(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white bg-white/[0.06] border border-white/[0.1] rounded-full cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <>
      {isFullscreen && (
        <div
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm"
          onClick={() => setIsFullscreen(false)}
          aria-hidden="true"
        />
      )}
      {workspaceBody}
    </>
  );
}
