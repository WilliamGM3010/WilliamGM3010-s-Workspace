import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import type { FeatureFlags } from '../types/schema';

interface SettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (message: string) => void;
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
    title: 'Khối Trang chủ (Hôm nay)',
    items: [
      {
        key: 'homeYearProgress',
        label: 'Thanh tiến độ năm',
        description: 'Hiển thị tiến độ ngày và phần trăm năm hiện tại theo múi giờ Việt Nam.',
      },
      {
        key: 'homeTwoWeekCalendar',
        label: 'Lịch 2 tuần trực quan',
        description: 'Hiển thị lưới lịch 14 ngày kèm chấm màu đầu việc và chọn ngày nhanh.',
      },
      {
        key: 'homeEisenhowerMatrix',
        label: 'Ma trận Eisenhower 4 ô',
        description: 'Phân loại đầu việc theo 4 góc ưu tiên và hỗ trợ kéo-thả nhanh.',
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

function MonochromeSwitch({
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
          ? 'bg-[#111111] border-[#111111]'
          : 'bg-[#F4F4F5] border-[#D4D4D8]'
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

export function SettingsDrawer({ isOpen, onClose, onShowToast }: SettingsDrawerProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const {
    flags,
    toggleFlag,
    resetFlags,
    aiLaunchpadAlwaysVisible,
    setAiLaunchpadAlwaysVisible,
  } = useFeatureFlags();

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111111]/25"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        aria-label="Cài đặt & Feature Flags"
        className="w-full max-w-md h-full bg-[#FFFFFF] border-l-[1.5px] border-[#111111] flex flex-col text-[#111111]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E4E4E7] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[#111111] shrink-0" strokeWidth={1.75} />
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight text-[#111111] truncate">
                Cài đặt &amp; Feature Flags
              </h2>
              <p className="text-[11px] text-[#71717A] truncate">
                Bật/tắt tức thì các mô-đun giao diện không cần sửa code
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng cài đặt"
            className="p-1.5 rounded-md text-[#71717A] hover:text-[#111111] hover:bg-[#F4F4F5] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {FLAG_GROUPS.map((group) => (
            <div key={group.title} className="space-y-3">
              <h3 className="font-mono text-[11px] uppercase tracking-widest text-[#71717A] border-b border-[#E4E4E7] pb-1.5">
                {group.title}
              </h3>

              <div className="space-y-3">
                {group.items.map((item) => (
                  <div key={item.key} className="space-y-2">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-[#111111]">
                          {item.label}
                        </div>
                        <p className="text-[11px] leading-relaxed text-[#71717A]">
                          {item.description}
                        </p>
                      </div>
                      <MonochromeSwitch
                        checked={flags[item.key]}
                        onChange={() => toggleFlag(item.key)}
                        ariaLabel={item.label}
                      />
                    </div>

                    {/* Sub-option for AI Launchpad persistence across all pages */}
                    {item.key === 'show_ai_launchpad' && flags.show_ai_launchpad && (
                      <div className="ml-3 pl-3 border-l border-[#E4E4E7] flex items-center justify-between gap-3 py-1">
                        <div className="space-y-0.5">
                          <div className="text-[11px] font-medium text-[#111111]">
                            Hiển thị xuyên suốt mọi trang
                          </div>
                          <p className="text-[10px] text-[#71717A]">
                            Tắt để chỉ hiện AI Launchpad ở Trang chủ (Hôm nay).
                          </p>
                        </div>
                        <MonochromeSwitch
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
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E4E4E7] bg-[#F9F9F9] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetFlags();
              setAiLaunchpadAlwaysVisible(true);
              onShowToast('Đã khôi phục toàn bộ Feature Flags về mặc định.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111111] bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            Khôi phục mặc định
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-[#111111] hover:bg-[#27272A] text-[#FFFFFF] rounded-md transition-colors cursor-pointer"
          >
            Xong
          </button>
        </div>
      </aside>
    </div>
  );
}
