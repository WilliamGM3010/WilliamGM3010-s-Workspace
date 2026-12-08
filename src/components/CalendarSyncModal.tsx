import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  RotateCcw,
  Unlink,
  X,
} from 'lucide-react';
import type {
  CalendarSyncDiagnosticLog,
  CalendarSyncScope,
  CalendarSyncSettings,
  GoogleCalendarListItem,
  Space,
  Workspace,
} from '../types/schema';
import { buildCalendarFeedUrls } from '../services/calendarTwoWaySync';

interface CalendarSyncModalProps {
  isOpen: boolean;
  settings: CalendarSyncSettings;
  isConnected: boolean;
  isSyncing: boolean;
  syncError: string | null;
  diagnosticLog: CalendarSyncDiagnosticLog | null;
  spaces: Space[];
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onClose: () => void;
  onConnectGoogle: () => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onForceFullPull: () => Promise<void>;
  onReclassifySynced?: () => Promise<void>;
  onFetchCalendars: () => Promise<{
    calendars: GoogleCalendarListItem[];
    error?: string;
    needsReconnect?: boolean;
  }>;
  onUpdateSettings: (patch: Partial<CalendarSyncSettings>) => Promise<void>;
  onRegenerateFeedToken: () => Promise<void>;
  onDownloadLocalIcs: (scope: CalendarSyncScope) => void;
  onShowToast: (message: string) => void;
}

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return 'Chưa đồng bộ';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Chưa đồng bộ';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).format(d);
}

function ToggleSwitch({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        checked ? 'bg-[#111111] border-[#111111]' : 'bg-[#F4F4F5] border-[#D4D4D8]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
          checked ? 'translate-x-4 bg-[#FFFFFF]' : 'translate-x-0.5 bg-[#71717A]'
        }`}
      />
    </button>
  );
}

export function CalendarSyncModal({
  isOpen,
  settings,
  isConnected,
  isSyncing,
  syncError,
  diagnosticLog,
  spaces,
  workspaces,
  activeWorkspaceId,
  onClose,
  onConnectGoogle,
  onDisconnectGoogle,
  onSyncNow,
  onForceFullPull,
  onReclassifySynced,
  onFetchCalendars,
  onUpdateSettings,
  onRegenerateFeedToken,
  onDownloadLocalIcs,
  onShowToast,
}: CalendarSyncModalProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const [oneWayOpen, setOneWayOpen] = useState(false);
  const [copiedFeed, setCopiedFeed] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);
  const [calendarList, setCalendarList] = useState<GoogleCalendarListItem[]>([]);
  const [calendarListLoading, setCalendarListLoading] = useState(false);
  const [calendarListError, setCalendarListError] = useState<string | null>(null);
  const [calendarListNeedsReconnect, setCalendarListNeedsReconnect] = useState(false);

  const loadCalendarList = useCallback(async () => {
    setCalendarListLoading(true);
    setCalendarListError(null);
    setCalendarListNeedsReconnect(false);
    try {
      const res = await onFetchCalendars();
      setCalendarList(res.calendars);
      if (res.error) {
        setCalendarListError(res.error);
        setCalendarListNeedsReconnect(Boolean(res.needsReconnect));
      }
    } finally {
      setCalendarListLoading(false);
    }
  }, [onFetchCalendars]);

  useEffect(() => {
    if (!isOpen || !isConnected) return;
    void loadCalendarList();
  }, [isOpen, isConnected, loadCalendarList]);

  const workspaceMap = useMemo(
    () => new Map(workspaces.map((w) => [w.id, w])),
    [workspaces]
  );

  const groupedSpaces = useMemo(() => {
    const study: Space[] = [];
    const work: Space[] = [];
    for (const sp of spaces) {
      const ws = workspaceMap.get(sp.workspace_id);
      if (ws?.type === 'work') work.push(sp);
      else study.push(sp);
    }
    return { study, work };
  }, [spaces, workspaceMap]);

  const feedUrls = useMemo(
    () => buildCalendarFeedUrls(settings.calendar_sync_token, settings.sync_scope),
    [settings.calendar_sync_token, settings.sync_scope]
  );

  const defaultSpaceFallbackLabel = useMemo(() => {
    const activeSp = spaces.find((s) => s.workspace_id === activeWorkspaceId);
    if (!activeSp) return 'Tự tạo "Lịch đồng bộ" (CAL)';
    return `Tự động (${activeSp.code || activeSp.name})`;
  }, [spaces, activeWorkspaceId]);

  const selectedCalendarIds = useMemo(() => {
    if (Array.isArray(settings.google_calendar_ids) && settings.google_calendar_ids.length > 0) {
      return settings.google_calendar_ids;
    }
    return [settings.google_calendar_id || 'primary'];
  }, [settings.google_calendar_ids, settings.google_calendar_id]);

  if (!isOpen) return null;

  const handleCopyFeedLink = async () => {
    try {
      await navigator.clipboard.writeText(feedUrls.httpsUrl);
      setCopiedFeed(true);
      onShowToast('Đã sao chép liên kết đăng ký lịch (.ics).');
      window.setTimeout(() => setCopiedFeed(false), 2000);
    } catch {
      onShowToast('Không thể sao chép tự động. Vui lòng chọn trực tiếp đường dẫn.');
    }
  };

  const handleConnectClick = async () => {
    setConnecting(true);
    try {
      await onConnectGoogle();
    } finally {
      setConnecting(false);
    }
  };

  const handleRegenerateClick = async () => {
    setRotatingToken(true);
    try {
      await onRegenerateFeedToken();
    } finally {
      setRotatingToken(false);
    }
  };

  const handleReclassifyClick = async () => {
    if (!onReclassifySynced) return;
    setReclassifying(true);
    try {
      await onReclassifySynced();
    } finally {
      setReclassifying(false);
    }
  };

  const handleToggleCalendarId = async (calId: string) => {
    const has = selectedCalendarIds.includes(calId);
    let nextIds: string[];
    if (has) {
      nextIds = selectedCalendarIds.filter((id) => id !== calId);
      if (nextIds.length === 0) {
        onShowToast('Cần chọn ít nhất 1 lịch Google để đồng bộ.');
        return;
      }
    } else {
      nextIds = [...selectedCalendarIds, calId];
    }
    await onUpdateSettings({
      google_calendar_ids: nextIds,
      google_sync_token: null,
    });
  };

  const handleSelectAllCalendars = async () => {
    if (calendarList.length === 0) return;
    const allIds = calendarList.map((c) => c.id);
    await onUpdateSettings({
      google_calendar_ids: allIds,
      google_sync_token: null,
    });
  };

  const handleSelectPrimaryOnly = async () => {
    await onUpdateSettings({
      google_calendar_ids: ['primary'],
      google_sync_token: null,
    });
  };

  const scopeOptions: Array<{ value: CalendarSyncScope; label: string }> = [
    { value: 'all', label: 'Tất cả' },
    { value: 'study', label: 'Chỉ Study' },
    { value: 'work', label: 'Chỉ Work' },
  ];

  const diagnosticModeLabel =
    diagnosticLog?.mode === 'full_pull'
      ? 'Kéo lại toàn bộ lịch (-14d → +60d)'
      : diagnosticLog?.mode === 'manual'
        ? 'Đồng bộ 2 chiều thủ công'
        : 'Đồng bộ nền tự động';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6 bg-[#111111]/25"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Đồng bộ Lịch 2 chiều"
        className="w-full max-w-xl max-h-[90vh] bg-[#FFFFFF] border-[1.5px] border-[#111111] rounded-xl flex flex-col overflow-hidden text-[#111111]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E4E4E7] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar className="w-4 h-4 text-[#111111] shrink-0" strokeWidth={1.75} />
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight text-[#111111] truncate">
                Đồng bộ Lịch 2 chiều
              </h2>
              <p className="text-[11px] text-[#71717A] truncate">
                Web ↔ Google Calendar ↔ Apple Calendar theo thời gian thực
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại đồng bộ lịch"
            className="p-1.5 rounded-md text-[#71717A] hover:text-[#111111] hover:bg-[#F4F4F5] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Status Banner */}
          <div className="border border-[#E4E4E7] rounded-lg p-3.5 bg-[#F9F9F9] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    isConnected ? 'bg-[#15803D]' : 'bg-[#A1A1AA]'
                  }`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#111111] flex flex-wrap items-center gap-1.5">
                    <span>{isConnected ? 'Đang đồng bộ 2 chiều' : 'Chưa kết nối'}</span>
                    {isConnected && settings.connected_email && (
                      <span className="font-mono text-[11px] font-normal text-[#71717A] truncate">
                        ({settings.connected_email})
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-[#71717A] tabular-nums mt-0.5">
                    Đồng bộ gần nhất: {formatSyncTimestamp(settings.last_synced_at)}
                  </div>
                </div>
              </div>
            </div>

            {isConnected && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E4E4E7]">
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void onSyncNow()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#FFFFFF] bg-[#111111] hover:bg-[#27272A] border border-[#111111] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                    strokeWidth={1.75}
                  />
                  {isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
                </button>

                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void onForceFullPull()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-[#FFFFFF] border border-[#111111] hover:bg-[#111111] hover:text-[#FFFFFF] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Kéo lại toàn bộ lịch (30 ngày)
                </button>

                {onReclassifySynced && (
                  <button
                    type="button"
                    disabled={isSyncing || reclassifying}
                    onClick={() => void handleReclassifyClick()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#52525B] hover:text-[#111111] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {reclassifying
                      ? 'Đang phân loại...'
                      : 'Tự động phân loại lại lịch đã đồng bộ'}
                  </button>
                )}
              </div>
            )}
          </div>

          {syncError && (
            <div className="border border-[#B91C1C]/40 bg-[#FFFFFF] rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#B91C1C]">
              <span>{syncError}</span>
              {(diagnosticLog?.needsReconnect || /401|403|hết hạn|quyền/i.test(syncError)) && (
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleConnectClick()}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#111111] bg-[#FFFFFF] border border-[#111111] hover:bg-[#111111] hover:text-[#FFFFFF] rounded transition-colors cursor-pointer shrink-0"
                >
                  Kết nối lại
                </button>
              )}
            </div>
          )}

          {/* Diagnostic Log Box (IBM Plex Mono) */}
          <div className="font-mono text-xs bg-[#F9F9F9] border border-[#E4E4E7] rounded-md p-3 space-y-1.5 text-[#111111]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E4E4E7]">
              <span className="text-[10px] uppercase tracking-widest text-[#71717A] font-semibold">
                NHẬT KÝ CHẨN ĐOÁN ĐỒNG BỘ
              </span>
              {diagnosticLog && (
                <span className="text-[10px] text-[#71717A] tabular-nums">
                  {formatSyncTimestamp(diagnosticLog.timestamp)}
                </span>
              )}
            </div>

            {!diagnosticLog ? (
              <p className="text-[11px] text-[#71717A]">
                Chưa có kết quả đồng bộ trong phiên này. Bấm &quot;Kéo lại toàn bộ lịch (30 ngày)&quot; để kiểm tra dữ liệu từ Google Calendar.
              </p>
            ) : (
              <div className="space-y-1 text-[11px] tabular-nums">
                <div className="text-[#71717A]">
                  Chế độ: <span className="text-[#111111]">{diagnosticModeLabel}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    Đọc từ Google:{' '}
                    <strong className="font-semibold text-[#111111]">
                      {diagnosticLog.fetchedCount}
                    </strong>{' '}
                    sự kiện ({diagnosticLog.calendarsScanned} lịch)
                  </span>
                  <span>
                    Thêm mới:{' '}
                    <strong className="font-semibold text-[#15803D]">
                      {diagnosticLog.createdCount}
                    </strong>
                  </span>
                  <span>
                    Cập nhật:{' '}
                    <strong className="font-semibold text-[#111111]">
                      {diagnosticLog.updatedCount}
                    </strong>
                  </span>
                  {diagnosticLog.pushedCount > 0 && (
                    <span>
                      Đẩy lên Google:{' '}
                      <strong className="font-semibold text-[#111111]">
                        {diagnosticLog.pushedCount}
                      </strong>
                    </span>
                  )}
                </div>

                {diagnosticLog.autoCreatedSpaceName && (
                  <div className="text-[#111111]">
                    Tự tạo không gian mặc định:{' '}
                    <span className="font-semibold">{diagnosticLog.autoCreatedSpaceName}</span>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <span>
                    Lỗi:{' '}
                    <strong
                      className={
                        diagnosticLog.errorCount > 0
                          ? 'font-semibold text-[#B91C1C]'
                          : 'font-semibold text-[#15803D]'
                      }
                    >
                      {diagnosticLog.errorCount}
                    </strong>
                  </span>
                  {diagnosticLog.errorCount === 0 && diagnosticLog.fetchedCount === 0 && (
                    <span className="text-[#71717A]">
                      — Không có sự kiện nào trong khung -14 ngày → +60 ngày ở các lịch đã chọn.
                    </span>
                  )}
                </div>

                {diagnosticLog.errors.length > 0 && (
                  <div className="pt-1 border-t border-[#E4E4E7] space-y-1">
                    {diagnosticLog.errors.map((errLine, idx) => (
                      <div key={idx} className="text-[#B91C1C] break-words">
                        · {errLine}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* MAIN BLOCK: Real-Time Two-Way Sync */}
          <div className="border border-[#E4E4E7] rounded-lg p-4 bg-[#FFFFFF] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#71717A]">
                  KHUYÊN DÙNG · APPLE CALENDAR &amp; GOOGLE CALENDAR
                </div>
                <h3 className="text-xs font-bold text-[#111111]">
                  Đồng bộ 2 chiều thời gian thực
                </h3>
              </div>

              {!isConnected ? (
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => void handleConnectClick()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#111111] hover:bg-[#27272A] text-[#FFFFFF] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  {connecting ? 'Đang chuyển hướng...' : 'Kết nối Google Calendar (2 chiều)'}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={connecting}
                    onClick={() => void handleConnectClick()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#111111] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Kết nối lại
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDisconnectGoogle()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#71717A] hover:text-[#B91C1C] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#B91C1C] rounded-md transition-colors cursor-pointer"
                  >
                    <Unlink className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Ngắt kết nối
                  </button>
                </div>
              )}
            </div>

            {/* Multi-Calendar Selector from Google calendarList */}
            {isConnected && (
              <div className="pt-3 border-t border-[#E4E4E7] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                    LỊCH GOOGLE CẦN ĐỒNG BỘ ({selectedCalendarIds.length} đang chọn)
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    {calendarList.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleSelectAllCalendars()}
                          className="text-[#111111] underline underline-offset-2 hover:text-[#71717A] cursor-pointer"
                        >
                          Chọn tất cả
                        </button>
                        <span className="text-[#E4E4E7]">|</span>
                        <button
                          type="button"
                          onClick={() => void handleSelectPrimaryOnly()}
                          className="text-[#71717A] hover:text-[#111111] cursor-pointer"
                        >
                          Chỉ lịch chính
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={calendarListLoading}
                      onClick={() => void loadCalendarList()}
                      aria-label="Tải lại danh sách lịch Google"
                      className="p-1 rounded border border-[#E4E4E7] hover:border-[#111111] text-[#71717A] hover:text-[#111111] cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${calendarListLoading ? 'animate-spin' : ''}`}
                        strokeWidth={1.75}
                      />
                    </button>
                  </div>
                </div>

                {calendarListLoading && calendarList.length === 0 ? (
                  <div className="text-[11px] font-mono text-[#71717A] py-1">
                    Đang đọc danh sách lịch từ Google Calendar...
                  </div>
                ) : calendarListError ? (
                  <div className="border border-[#E4E4E7] bg-[#F9F9F9] rounded-md px-3 py-2 text-[11px] space-y-1.5">
                    <div className="text-[#B91C1C] font-mono">{calendarListError}</div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[#71717A]">
                      <span>Vẫn đang dùng lịch Chính (primary).</span>
                      {calendarListNeedsReconnect && (
                        <button
                          type="button"
                          onClick={() => void handleConnectClick()}
                          className="text-[#111111] font-medium underline underline-offset-2 cursor-pointer"
                        >
                          Cấp quyền đọc lịch phụ
                        </button>
                      )}
                    </div>
                  </div>
                ) : calendarList.length > 0 ? (
                  <div className="max-h-36 overflow-y-auto border border-[#E4E4E7] rounded-md divide-y divide-[#E4E4E7] bg-[#F9F9F9]">
                    {calendarList.map((cal) => {
                      const checked = selectedCalendarIds.includes(cal.id);
                      return (
                        <label
                          key={cal.id}
                          className="flex items-center justify-between gap-2.5 px-3 py-2 text-xs hover:bg-[#FFFFFF] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => void handleToggleCalendarId(cal.id)}
                              className="h-3.5 w-3.5 accent-[#111111] rounded cursor-pointer shrink-0"
                            />
                            <span className="truncate text-[#111111] font-medium">
                              {cal.summary}
                            </span>
                          </div>
                          {cal.primary && (
                            <span className="font-mono text-[10px] text-[#71717A] border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 py-0.5 rounded shrink-0">
                              Chính
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] font-mono text-[#71717A]">
                    Đang chọn lịch mặc định: primary
                  </div>
                )}
              </div>
            )}

            {/* Auto-sync toggle */}
            <div className="pt-3 border-t border-[#E4E4E7] flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#111111]">
                  Tự động đẩy &amp; kéo theo thời gian thực (mỗi 60 giây)
                </div>
                <p className="text-[11px] leading-relaxed text-[#71717A]">
                  Đẩy ngay thay đổi từ web lên lịch sau 1–2 giây và tự kéo lịch mới từ điện thoại
                  khi mở tab hoặc sau mỗi 60 giây.
                </p>
              </div>
              <ToggleSwitch
                checked={settings.auto_sync_enabled}
                onChange={() =>
                  void onUpdateSettings({ auto_sync_enabled: !settings.auto_sync_enabled })
                }
                ariaLabel="Tự động đẩy và kéo theo thời gian thực"
              />
            </div>

            {/* Completed items handling */}
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-[#111111]">
                  Giữ sự kiện đã hoàn thành trên lịch (thêm tiền tố [Xong])
                </div>
                <p className="text-[11px] text-[#71717A]">
                  Tắt để tự động xóa sự kiện khỏi Google Calendar ngay khi bạn đánh dấu hoàn thành.
                </p>
              </div>
              <ToggleSwitch
                checked={settings.include_completed}
                onChange={() =>
                  void onUpdateSettings({ include_completed: !settings.include_completed })
                }
                ariaLabel="Giữ sự kiện đã hoàn thành trên lịch"
              />
            </div>

            {/* Scope + Default Space selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E4E4E7]">
              <div className="space-y-1.5">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                  Phạm vi đồng bộ
                </span>
                <div className="inline-flex w-full rounded-md border border-[#E4E4E7] bg-[#F9F9F9] p-0.5">
                  {scopeOptions.map((opt) => {
                    const active = settings.sync_scope === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => void onUpdateSettings({ sync_scope: opt.value })}
                        className={`flex-1 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#111111] text-[#FFFFFF]'
                            : 'text-[#71717A] hover:text-[#111111]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="space-y-1.5 block">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
                  Môn học / Dự án mặc định
                </span>
                <select
                  value={settings.default_space_id}
                  onChange={(e) => void onUpdateSettings({ default_space_id: e.target.value })}
                  className="w-full h-[34px] px-2.5 text-xs bg-[#FFFFFF] border border-[#E4E4E7] focus:border-[#111111] focus:outline-none rounded-md text-[#111111]"
                >
                  <option value="">{defaultSpaceFallbackLabel}</option>
                  {groupedSpaces.study.length > 0 && (
                    <optgroup label="Study Mode (Môn học)">
                      {groupedSpaces.study.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.code ? `[${sp.code}] ${sp.name}` : sp.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {groupedSpaces.work.length > 0 && (
                    <optgroup label="My Work Mode (Dự án)">
                      {groupedSpaces.work.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.code ? `[${sp.code}] ${sp.name}` : sp.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
            </div>

            {/* Compact 2-line Apple Calendar Guide */}
            <div className="border border-[#E4E4E7] bg-[#F9F9F9] rounded-md px-3.5 py-2.5 text-[11px] leading-relaxed text-[#111111]">
              <span className="font-semibold">Dùng iPhone/Mac?</span> Chỉ cần vào{' '}
              <span className="font-medium">
                Cài đặt → Lịch → Tài khoản → Thêm tài khoản Google này
              </span>
              . Mọi thứ bạn nhập trên Apple Calendar sẽ tự chạy 2 chiều với web.
            </div>
          </div>

          {/* COLLAPSIBLE SECONDARY BLOCK: One-Way Read-Only webcal:// / .ics Feed */}
          <div className="border border-[#E4E4E7] rounded-lg bg-[#FFFFFF] overflow-hidden">
            <button
              type="button"
              onClick={() => setOneWayOpen((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F9F9F9] transition-colors cursor-pointer"
            >
              <div>
                <div className="text-xs font-semibold text-[#111111]">
                  Đăng ký lịch 1 chiều (webcal:// / .ics)
                </div>
                <div className="text-[11px] text-[#71717A]">
                  Dùng dự phòng chỉ đọc trên Apple Calendar không cần kết nối tài khoản Google
                </div>
              </div>
              {oneWayOpen ? (
                <ChevronDown className="w-4 h-4 text-[#71717A] shrink-0" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="w-4 h-4 text-[#71717A] shrink-0" strokeWidth={1.75} />
              )}
            </button>

            {oneWayOpen && (
              <div className="px-4 pb-4 pt-3 border-t border-[#E4E4E7] space-y-3">
                <div className="bg-[#F9F9F9] border border-[#E4E4E7] rounded-md px-3 py-2 font-mono text-[11px] text-[#111111] break-all select-all">
                  {feedUrls.httpsUrl}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={feedUrls.webcalUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#111111] hover:bg-[#27272A] text-[#FFFFFF] rounded-md transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Mở trên Apple Calendar (1 chiều)
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyFeedLink()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer"
                  >
                    {copiedFeed ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" strokeWidth={2} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                    )}
                    {copiedFeed ? 'Đã sao chép' : 'Sao chép link .ics'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDownloadLocalIcs(settings.sync_scope)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Tải file .ics
                  </button>

                  <button
                    type="button"
                    disabled={rotatingToken}
                    onClick={() => void handleRegenerateClick()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#71717A] hover:text-[#111111] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
                    {rotatingToken ? 'Đang tạo mới...' : 'Tạo lại mã bí mật'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-[#E4E4E7] bg-[#F9F9F9] flex items-center justify-between gap-3 shrink-0">
          <span className="font-mono text-[10px] text-[#71717A]">
            Nhắc tự động: -3 ngày · -24 giờ · -2 giờ
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-[#111111] hover:bg-[#27272A] text-[#FFFFFF] rounded-md transition-colors cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
