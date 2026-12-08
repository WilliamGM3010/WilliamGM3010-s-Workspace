import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import type { FeatureFlags } from '../types/schema';

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (message: string) => void;
  onClearSampleData: () => Promise<void>;
  onFactoryReset: () => Promise<void>;
  onOpenCalendarSync?: () => void;
  calendarSyncConnected?: boolean;
}

interface FlagItemConfig {
  key: keyof FeatureFlags;
  label: string;
  description: string;
}

const FLAG_GROUPS: Array<{
  title: string;
  items: FlagItemConfig[];
}> = [
  {
    title: 'Khối Lịch & Việc (Schedule)',
    items: [
      {
        key: 'homeYearProgress',
        label: 'Thanh tiến độ năm',
        description: 'Hiển thị tiến độ ngày và phần trăm năm hiện tại theo múi giờ Việt Nam.',
      },
      {
        key: 'homeTwoWeekCalendar',
        label: 'Lịch trực quan 3 chế độ',
        description: 'Hiển thị lưới lịch 2 tuần / Tháng / Tuần giờ kèm mã màu và chọn ngày nhanh.',
      },
      {
        key: 'homeEisenhowerMatrix',
        label: 'Ma trận Eisenhower 4 ô',
        description: 'Phân loại đầu việc theo 4 góc ưu tiên và hỗ trợ chuyển nhanh ô.',
      },
      {
        key: 'homeWaitingFor',
        label: 'Danh sách Đang chờ phản hồi',
        description: 'Theo dõi các hạng mục đang chờ đối tác hoặc thành viên phản hồi.',
      },
    ],
  },
  {
    title: 'Công cụ Học tập & Công việc',
    items: [
      {
        key: 'toolMasterplanSheet',
        label: 'Bảng Masterplan 8 cột',
        description: 'Cho phép chuyển sang chế độ bảng Masterplan trong tab Quản lý Task.',
      },
      {
        key: 'toolSopTemplates',
        label: 'Kho Mẫu quy trình (SOP)',
        description: 'Hiển thị mục Mẫu SOP trên thanh điều hướng để nhân bản nhanh lộ trình.',
      },
      {
        key: 'toolSplitScreen',
        label: 'Ghi chép chia đôi (Split-Screen)',
        description: 'Cho phép mở tài liệu tham chiếu song song ngay bên cạnh trình soạn thảo.',
      },
      {
        key: 'toolAudioBookmark',
        label: 'Đánh dấu mốc ghi âm (Audio Bookmark)',
        description: 'Ghi mốc thời gian quan trọng khi nghe giảng hoặc họp trực tiếp.',
      },
      {
        key: 'toolStudyStudio',
        label: 'Studio Ôn tập Chủ động',
        description: 'Hiển thị khu vực Cheat Sheet, Flashcard và luyện đề trong Study Mode.',
      },
      {
        key: 'enable_drl_tracker',
        label: 'Điểm rèn luyện (ĐRL Tracker)',
        description: 'Thống kê, tính điểm dư 1 chặng chuẩn 1554/HD-CSII và tự động phân loại hoạt động bằng AI.',
      },
      {
        key: 'enable_personal_vault',
        label: 'Kho thông tin cá nhân bảo mật (Vault)',
        description: 'Lưu trữ thông tin cá nhân mã hóa đầu cuối AES-256-GCM (Zero-Knowledge) với tự khóa trên RAM.',
      },
      {
        key: 'enable_vault_utilities',
        label: 'Bộ 6 Tiện ích khai thác Vault',
        description: 'Quick Kit sao chép tuần tự, Mẫu văn bản, VietQR, Xuất CV, Radar hạn giấy tờ và Tạo tên file.',
      },
      {
        key: 'enable_smart_kickoff',
        label: 'Trợ lý Khởi tạo Lộ trình (Smart Kickoff)',
        description: 'Hiển thị nút Khởi tạo lộ trình (AI) và tab Lộ trình triển khai liên thông Masterplan, Ghi chú họp & Mini-Quiz.',
      },
      {
        key: 'enable_calendar_sync',
        label: 'Đồng bộ Lịch 2 chiều',
        description: 'Đồng bộ thời gian thực đầu việc giữa Web, Google Calendar và Apple Calendar kèm link đăng ký .ics dự phòng.',
      },
      {
        key: 'enable_notebook_studio',
        label: 'Trợ lý tài liệu 3 cột (Notebook Studio)',
        description: 'Chế độ hỏi đáp bám nguồn 100% và tổng hợp Studio kiểu NotebookLM ngay trong tab Tài liệu của từng môn/dự án.',
      },
      {
        key: 'enable_case_library',
        label: 'Thư viện Tình huống & Bài học (Case Library)',
        description: 'Lưu trữ có cấu trúc các tình huống thực tế, nguyên nhân gốc và bài học phòng ngừa liên thông với Trang chủ.',
      },
    ],
  },
  {
    title: 'Trợ lý AI & Quyền riêng tư',
    items: [
      {
        key: 'show_ai_launchpad',
        label: 'Thanh truy cập nhanh Gemini / Claude / ChatGPT',
        description: 'Hiển thị dải AI Launchpad kèm ô gõ prompt nhanh và chép ngữ cảnh môn học.',
      },
      {
        key: 'aiCaptureModal',
        label: 'Cổng AI Inbox & Tìm kiếm nhanh (Ctrl+K)',
        description: 'Bật hộp thoại bóc tách quy tắc, deadline và tìm kiếm ngữ nghĩa toàn cục.',
      },
      {
        key: 'aiPreflightAuditor',
        label: 'Trợ lý AI Kiểm duyệt bài nộp',
        description: 'Hiển thị công cụ chấm bài tự động theo quy tắc trước khi nộp.',
      },
      {
        key: 'aiWeeklyReview',
        label: 'AI Tổng kết cuối tuần (Weekly Review)',
        description: 'Cho phép tạo báo cáo nhịp độ, điểm nghẽn và ưu tiên đầu tuần.',
      },
      {
        key: 'privacyPiiMasking',
        label: 'Tự động ẩn thông tin nhạy cảm (PII Masking)',
        description: 'Che email, số điện thoại và thông tin cá nhân trước khi gửi phân tích AI.',
      },
    ],
  },
];

function FramerSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
        checked
          ? 'bg-[#0099FF] border-[#0099FF]'
          : 'bg-[#2A2A2A] border-white/[0.12]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
          checked ? 'translate-x-4 bg-white' : 'translate-x-0.5 bg-[#888888]'
        }`}
      />
    </button>
  );
}

export function SettingsDrawer({
  isOpen,
  onClose,
  onShowToast,
  onClearSampleData,
  onFactoryReset,
  onOpenCalendarSync,
  calendarSyncConnected = false,
}: SettingsDrawerProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const {
    flags,
    toggleFlag,
    resetFlags,
    aiLaunchpadAlwaysVisible,
    setAiLaunchpadAlwaysVisible,
  } = useFeatureFlags();
  const [confirmClearSample, setConfirmClearSample] = useState(false);
  const [clearSampleBusy, setClearSampleBusy] = useState(false);
  const [confirmFactoryOpen, setConfirmFactoryOpen] = useState(false);
  const [factoryConfirmInput, setFactoryConfirmInput] = useState('');
  const [factoryBusy, setFactoryBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmClearSample(false);
      setConfirmFactoryOpen(false);
      setFactoryConfirmInput('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const canConfirmFactory = factoryConfirmInput.trim() === 'XOA' && !factoryBusy;

  const handleConfirmClearSample = async () => {
    if (clearSampleBusy) return;
    setClearSampleBusy(true);
    try {
      await onClearSampleData();
      setConfirmClearSample(false);
    } finally {
      setClearSampleBusy(false);
    }
  };

  const handleConfirmFactoryReset = async () => {
    if (!canConfirmFactory) return;
    setFactoryBusy(true);
    try {
      await onFactoryReset();
      setConfirmFactoryOpen(false);
      setFactoryConfirmInput('');
    } finally {
      setFactoryBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        aria-label="Cài đặt & Feature Flags"
        className="w-full max-w-md h-full bg-[#0F0F0F] border-l border-white/[0.10] flex flex-col text-white shadow-2xl shadow-black"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[#0099FF] shrink-0" strokeWidth={1.75} />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-tight text-white truncate">
                Cài đặt &amp; Feature Flags
              </h2>
              <p className="text-[11px] text-[#888888] truncate">
                Bật/tắt tức thì các mô-đun giao diện không cần sửa code
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng cài đặt"
            className="p-1.5 rounded-lg text-[#888888] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {FLAG_GROUPS.map((group) => (
            <div key={group.title} className="space-y-3">
              <h3 className="font-mono text-[11px] uppercase tracking-widest text-[#888888] border-b border-white/[0.08] pb-1.5">
                {group.title}
              </h3>

              <div className="space-y-3">
                {group.items.map((item) => (
                  <div key={item.key} className="space-y-2">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-medium text-white">
                          {item.label}
                        </div>
                        <p className="text-[11px] leading-relaxed text-[#888888]">
                          {item.description}
                        </p>
                      </div>
                      <FramerSwitch
                        checked={flags[item.key]}
                        onChange={() => toggleFlag(item.key)}
                        ariaLabel={item.label}
                      />
                    </div>

                    {/* Sub-option for Calendar Sync configuration */}
                    {item.key === 'enable_calendar_sync' &&
                      flags.enable_calendar_sync &&
                      onOpenCalendarSync && (
                        <div className="ml-3 pl-3 border-l border-white/[0.10] flex items-center justify-between gap-3 py-1">
                          <div className="flex items-center gap-2 text-[11px] text-[#A1A1AA]">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                calendarSyncConnected ? 'bg-emerald-400' : 'bg-[#71717A]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {calendarSyncConnected ? 'Đang đồng bộ 2 chiều' : 'Chưa kết nối lịch'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenCalendarSync();
                            }}
                            className="px-3 py-1 text-[11px] font-medium text-white bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.14] rounded-full transition-colors cursor-pointer"
                          >
                            Cài đặt đồng bộ
                          </button>
                        </div>
                      )}

                    {/* Sub-option for AI Launchpad persistence across all pages */}
                    {item.key === 'show_ai_launchpad' && flags.show_ai_launchpad && (
                      <div className="ml-3 pl-3 border-l border-white/[0.10] flex items-center justify-between gap-3 py-1">
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-medium text-[#E4E4E7]">
                            Hiển thị xuyên suốt mọi trang
                          </div>
                          <p className="text-[10px] text-[#888888]">
                            Tắt để chỉ hiện AI Launchpad ở tab Lịch &amp; Việc.
                          </p>
                        </div>
                        <FramerSwitch
                          checked={aiLaunchpadAlwaysVisible}
                          onChange={() =>
                            setAiLaunchpadAlwaysVisible(!aiLaunchpadAlwaysVisible)
                          }
                          ariaLabel="Hiển thị AI Launchpad xuyên suốt mọi trang"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}

          {/* QUẢN LÝ DỮ LIỆU (Clear Sample Data & Factory Reset) */}
          <div className="border-t border-white/[0.08] pt-5 mt-6 space-y-4">
            <h3 className="font-mono text-[11px] uppercase tracking-widest text-[#888888]">
              QUẢN LÝ DỮ LIỆU
            </h3>

            {/* 1. Xóa toàn bộ dữ liệu mẫu */}
            <div className="border border-white/[0.08] rounded-xl p-4 bg-[#161616] space-y-2.5">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-white">
                  Xóa toàn bộ dữ liệu mẫu
                </div>
                <p className="text-[11px] leading-relaxed text-[#888888]">
                  Dọn sạch các môn học, dự án, ghi chú, quy tắc và đầu việc khởi tạo mẫu. Giữ nguyên
                  dữ liệu bạn tự tạo và 2 không gian trống Study / Work.
                </p>
              </div>

              {!confirmClearSample ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmFactoryOpen(false);
                    setConfirmClearSample(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-white/[0.08] border border-white/[0.14] hover:bg-white/[0.15] rounded-full transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Xóa toàn bộ dữ liệu mẫu
                </button>
              ) : (
                <div className="border border-white/[0.14] rounded-xl p-3 bg-[#111111] space-y-2.5">
                  <p className="text-[11px] leading-relaxed text-[#E4E4E7]">
                    Xác nhận dọn sạch toàn bộ bản ghi mẫu trên cả Supabase và trình duyệt? Dữ liệu
                    mẫu sẽ không tự tạo lại ở các lần mở sau.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={clearSampleBusy}
                      onClick={() => void handleConfirmClearSample()}
                      className="px-3.5 py-1.5 text-xs font-medium bg-white hover:bg-neutral-200 text-black rounded-full transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {clearSampleBusy ? 'Đang dọn dẹp...' : 'Xác nhận xóa mẫu'}
                    </button>
                    <button
                      type="button"
                      disabled={clearSampleBusy}
                      onClick={() => setConfirmClearSample(false)}
                      className="px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Xóa trắng dữ liệu làm việc (Factory Reset) */}
            <div className="border border-red-500/25 rounded-xl p-4 bg-[#161616] space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>Xóa trắng dữ liệu làm việc (Factory Reset)</span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#888888]">
                  Xóa toàn bộ môn học, dự án, công việc, tài liệu, ghi chú, Case, lịch sử AI Audit và ĐRL
                  về trạng thái trống hoàn toàn (KHÔNG xóa dữ liệu mã hóa trong Kho cá nhân Vault).
                </p>
              </div>

              {!confirmFactoryOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearSample(false);
                    setFactoryConfirmInput('');
                    setConfirmFactoryOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/40 hover:bg-red-500/20 rounded-full transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Xóa trắng toàn bộ dữ liệu
                </button>
              ) : (
                <div className="border border-red-500/45 rounded-xl p-3 bg-[#111111] space-y-2.5">
                  <label className="block space-y-1.5">
                    <span className="block text-[11px] text-[#E4E4E7]">
                      Nhập chính xác chữ{' '}
                      <span className="font-mono font-bold text-red-400">XOA</span> để xác nhận
                      xóa trắng toàn bộ dữ liệu làm việc:
                    </span>
                    <input
                      type="text"
                      value={factoryConfirmInput}
                      onChange={(e) => setFactoryConfirmInput(e.target.value)}
                      placeholder="XOA"
                      autoComplete="off"
                      className="w-full px-3 py-1.5 text-xs font-mono bg-[#0B0B0B] border border-white/[0.12] focus:border-red-500 focus:outline-none rounded-lg text-white placeholder:text-[#666666]"
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canConfirmFactory}
                      onClick={() => void handleConfirmFactoryReset()}
                      className="px-3.5 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-full transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {factoryBusy ? 'Đang xóa trắng...' : 'Xác nhận xóa trắng'}
                    </button>
                    <button
                      type="button"
                      disabled={factoryBusy}
                      onClick={() => {
                        setConfirmFactoryOpen(false);
                        setFactoryConfirmInput('');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-[#0A0A0A] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetFlags();
              setAiLaunchpadAlwaysVisible(true);
              onShowToast('Đã khôi phục toàn bộ Feature Flags về mặc định.');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#E4E4E7] bg-white/[0.06] border border-white/[0.10] hover:bg-white/[0.12] rounded-full transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.6} />
            Khôi phục mặc định
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-white hover:bg-neutral-200 text-black rounded-full transition-colors cursor-pointer"
          >
            Xong
          </button>
        </div>
      </aside>
    </div>
  );
}
