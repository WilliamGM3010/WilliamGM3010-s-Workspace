import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  Check,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileBadge,
  FolderLock,
  GraduationCap,
  KeyRound,
  Link2,
  Lock,
  LogIn,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings2,
  Shield,
  Trash2,
  Unlock,
  User,
  X,
} from 'lucide-react';
import { useVault, type VaultEntryInput } from '../contexts/VaultContext';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import type {
  VaultDomain,
  VaultDomainIcon,
  VaultEntryDecrypted,
  VaultFieldType,
} from '../types/schema';
import {
  evaluatePassphraseStrength,
  toFieldKeySlug,
} from '../utils/vaultCrypto';
import { isSafeHttpUrl, VAULT_ICON_OPTIONS } from '../services/vaultStorage';
import { formatSecondsMmSs } from '../utils/format';
import {
  VaultCvBuilderPanel,
  VaultQuickKitPanel,
  VaultShareVietQrPanel,
  VaultTemplateEnginePanel,
} from './VaultUtilitiesPanels';

interface PersonalVaultViewProps {
  onRequestGoogleSignIn: () => void;
  onShowToast: (message: string) => void;
}

type VaultTabKey = 'domains' | 'quick_kit' | 'templates' | 'share_qr' | 'cv_builder';

function renderDomainIcon(icon: VaultDomainIcon, className = 'w-4 h-4') {
  switch (icon) {
    case 'User':
      return <User className={className} strokeWidth={1.5} />;
    case 'GraduationCap':
      return <GraduationCap className={className} strokeWidth={1.5} />;
    case 'CreditCard':
      return <CreditCard className={className} strokeWidth={1.5} />;
    case 'FileBadge':
      return <FileBadge className={className} strokeWidth={1.5} />;
    case 'Link2':
      return <Link2 className={className} strokeWidth={1.5} />;
    case 'Building2':
      return <Building2 className={className} strokeWidth={1.5} />;
    case 'Shield':
      return <Shield className={className} strokeWidth={1.5} />;
    case 'FolderLock':
    default:
      return <FolderLock className={className} strokeWidth={1.5} />;
  }
}

export function PersonalVaultView({
  onRequestGoogleSignIn,
  onShowToast,
}: PersonalVaultViewProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const { flags } = useFeatureFlags();
  const {
    supabaseConfigured,
    authUserId,
    authUserEmail,
    loading,
    config,
    domains,
    decryptedEntries,
    isUnlocked,
    secondsUntilLock,
    setupVault,
    unlockVault,
    lockVault,
    updateAutoLockMinutes,
    changePassphrase,
    exportEncryptedBackup,
    saveDomain,
    reorderDomains,
    deleteDomain,
    saveEntry,
    togglePinEntry,
    deleteEntry,
    copySecretWithAutoClear,
  } = useVault();

  // Setup & Unlock local form states (never persisted)
  const [setupPass, setSetupPass] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupAutoLock, setSetupAutoLock] = useState(5);
  const [unlockPass, setUnlockPass] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Unlocked navigation & search
  const [activeTab, setActiveTab] = useState<VaultTabKey>('domains');
  const [activeDomainId, setActiveDomainId] = useState<string>('');
  const [ramSearch, setRamSearch] = useState('');

  // Reveal timers (auto-hide each revealed sensitive field after 10 seconds)
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const revealTimersRef = useRef<Record<string, number>>({});

  // Entry Add/Edit Modal
  const [entryModal, setEntryModal] = useState<{
    id?: string;
    domain_id: string;
    label: string;
    field_key: string;
    field_key_manual: boolean;
    field_type: VaultFieldType;
    value: string;
    note: string;
    expiry_date: string;
    is_sensitive: boolean;
    is_pinned: boolean;
  } | null>(null);
  const [savingEntry, setSavingEntry] = useState(false);

  // Domain Manager Modal
  const [domainManagerOpen, setDomainManagerOpen] = useState(false);
  const [domainForm, setDomainForm] = useState<{
    id?: string;
    name: string;
    description: string;
    icon: VaultDomainIcon;
  }>({ name: '', description: '', icon: 'FolderLock' });

  // Key Settings & Re-encrypt Modal
  const [keySettingsOpen, setKeySettingsOpen] = useState(false);
  const [oldPassInput, setOldPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmNewPassInput, setConfirmNewPassInput] = useState('');
  const [reencryptError, setReencryptError] = useState<string | null>(null);
  const [reencrypting, setReencrypting] = useState(false);

  // Clear all transient reveal timers & modal state whenever Vault locks
  useEffect(() => {
    if (!isUnlocked) {
      Object.values(revealTimersRef.current).forEach((t) => window.clearTimeout(t));
      revealTimersRef.current = {};
      setRevealedIds({});
      setEntryModal(null);
      setDomainManagerOpen(false);
      setKeySettingsOpen(false);
      setRamSearch('');
      setActiveTab('domains');
    }
  }, [isUnlocked]);

  useEffect(() => {
    return () => {
      Object.values(revealTimersRef.current).forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Ensure activeDomainId points to a valid domain
  const currentDomain = useMemo<VaultDomain | null>(() => {
    return domains.find((d) => d.id === activeDomainId) || domains[0] || null;
  }, [domains, activeDomainId]);

  const strength = useMemo(() => evaluatePassphraseStrength(setupPass), [setupPass]);
  const newPassStrength = useMemo(
    () => evaluatePassphraseStrength(newPassInput),
    [newPassInput]
  );

  // Utility 5: Expiry Radar (within 60 days or overdue, computed purely on RAM)
  const expiryAlerts = useMemo(() => {
    if (!isUnlocked) return [];
    const todayMs = new Date().setHours(0, 0, 0, 0);
    return decryptedEntries
      .filter((e) => !e.decryption_failed && Boolean(e.expiry_date))
      .map((e) => {
        const targetMs = new Date(`${e.expiry_date}T00:00:00`).getTime();
        if (Number.isNaN(targetMs)) return null;
        const daysLeft = Math.ceil((targetMs - todayMs) / 86_400_000);
        return { entry: e, daysLeft };
      })
      .filter(
        (item): item is { entry: VaultEntryDecrypted; daysLeft: number } =>
          item !== null && item.daysLeft <= 60
      )
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [isUnlocked, decryptedEntries]);

  const filteredEntries = useMemo(() => {
    if (!isUnlocked) return [];
    const q = ramSearch.trim().toLowerCase();
    if (q) {
      return decryptedEntries.filter(
        (e) =>
          e.label.toLowerCase().includes(q) ||
          e.field_key.toLowerCase().includes(q) ||
          (!e.is_sensitive && e.value.toLowerCase().includes(q))
      );
    }
    if (!currentDomain) return [];
    return decryptedEntries.filter((e) => e.domain_id === currentDomain.id);
  }, [isUnlocked, decryptedEntries, ramSearch, currentDomain]);

  const effectiveTab: VaultTabKey = flags.enable_vault_utilities ? activeTab : 'domains';

  const handleToggleReveal = useCallback((entryId: string) => {
    setRevealedIds((prev) => {
      const nextState = !prev[entryId];
      if (revealTimersRef.current[entryId]) {
        window.clearTimeout(revealTimersRef.current[entryId]);
        delete revealTimersRef.current[entryId];
      }
      if (nextState) {
        revealTimersRef.current[entryId] = window.setTimeout(() => {
          setRevealedIds((curr) => ({ ...curr, [entryId]: false }));
          delete revealTimersRef.current[entryId];
        }, 10_000);
      }
      return { ...prev, [entryId]: nextState };
    });
  }, []);

  const handleSetupSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      if (setupPass.length < 8) {
        setAuthError('Mã khóa chính phải có tối thiểu 8 ký tự.');
        return;
      }
      if (setupPass !== setupConfirm) {
        setAuthError('Xác nhận Mã khóa chính không khớp.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await setupVault(setupPass, setupAutoLock);
        if (res.error) {
          setAuthError(res.error);
        } else {
          setSetupPass('');
          setSetupConfirm('');
          onShowToast('Đã khởi tạo Kho cá nhân AES-256-GCM và 5 miền mặc định.');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [setupPass, setupConfirm, setupAutoLock, setupVault, onShowToast]
  );

  const handleUnlockSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setAuthError(null);
      setSubmitting(true);
      try {
        const res = await unlockVault(unlockPass);
        if (res.error) {
          setAuthError(res.error);
        } else {
          setUnlockPass('');
          onShowToast('Đã mở khóa Kho bảo mật (AES-256-GCM trên RAM).');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [unlockPass, unlockVault, onShowToast]
  );

  const handleCopyEntry = useCallback(
    async (entry: VaultEntryDecrypted) => {
      const ok = await copySecretWithAutoClear(entry.value);
      if (ok) {
        onShowToast('Đã sao chép — tự xóa bộ nhớ tạm sau 30 giây');
      } else {
        onShowToast('Không thể truy cập clipboard lúc này.');
      }
    },
    [copySecretWithAutoClear, onShowToast]
  );

  const handleCopyDomainAll = useCallback(async () => {
    if (!currentDomain) return;
    const list = decryptedEntries.filter(
      (e) => e.domain_id === currentDomain.id && !e.decryption_failed && e.value
    );
    if (list.length === 0) {
      onShowToast('Miền này chưa có dữ liệu để sao chép.');
      return;
    }
    const text = list.map((e) => `${e.label}: ${e.value}`).join('\n');
    const ok = await copySecretWithAutoClear(text);
    if (ok) {
      onShowToast(
        `Đã sao chép ${list.length} trường trong "${currentDomain.name}" — tự xóa bộ nhớ tạm sau 30 giây`
      );
    }
  }, [currentDomain, decryptedEntries, copySecretWithAutoClear, onShowToast]);

  const handleSaveEntrySubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!entryModal || !entryModal.label.trim()) return;
      if (
        entryModal.field_type === 'url' &&
        entryModal.value.trim() &&
        !isSafeHttpUrl(entryModal.value.trim())
      ) {
        onShowToast('Trường đường dẫn (URL) phải bắt đầu bằng https:// hoặc http://');
        return;
      }
      setSavingEntry(true);
      try {
        const payload: VaultEntryInput = {
          id: entryModal.id,
          domain_id: entryModal.domain_id,
          label: entryModal.label,
          field_key: entryModal.field_key || toFieldKeySlug(entryModal.label),
          field_type: entryModal.field_type,
          value: entryModal.value,
          note: entryModal.note,
          expiry_date: entryModal.expiry_date,
          is_sensitive: entryModal.is_sensitive,
          is_pinned: entryModal.is_pinned,
        };
        const res = await saveEntry(payload);
        if (res.error) {
          onShowToast(`Lỗi lưu trường bảo mật: ${res.error}`);
        } else {
          setEntryModal(null);
          onShowToast(
            entryModal.id
              ? `Đã mã hóa lại và cập nhật "${entryModal.label}".`
              : `Đã mã hóa AES-256 và lưu "${entryModal.label}".`
          );
        }
      } finally {
        setSavingEntry(false);
      }
    },
    [entryModal, saveEntry, onShowToast]
  );

  const handleSaveDomainSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!domainForm.name.trim()) return;
      const res = await saveDomain(domainForm);
      if (res.error) {
        onShowToast(`Lỗi lưu miền: ${res.error}`);
      } else {
        setDomainForm({ name: '', description: '', icon: 'FolderLock' });
        onShowToast(domainForm.id ? 'Đã cập nhật miền thông tin.' : 'Đã thêm miền mới.');
      }
    },
    [domainForm, saveDomain, onShowToast]
  );

  const handleMoveDomain = useCallback(
    (index: number, delta: -1 | 1) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= domains.length) return;
      const ids = domains.map((d) => d.id);
      const [moved] = ids.splice(index, 1);
      ids.splice(targetIdx, 0, moved);
      void reorderDomains(ids);
    },
    [domains, reorderDomains]
  );

  const handleReencryptSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setReencryptError(null);
      if (newPassInput.length < 8) {
        setReencryptError('Mã khóa mới cần tối thiểu 8 ký tự.');
        return;
      }
      if (newPassInput !== confirmNewPassInput) {
        setReencryptError('Xác nhận mã khóa mới không khớp.');
        return;
      }
      setReencrypting(true);
      try {
        const res = await changePassphrase(oldPassInput, newPassInput);
        if (res.error) {
          setReencryptError(res.error);
        } else {
          setOldPassInput('');
          setNewPassInput('');
          setConfirmNewPassInput('');
          setKeySettingsOpen(false);
          onShowToast('Đã đổi Mã khóa chính và mã hóa lại toàn bộ dữ liệu Vault.');
        }
      } finally {
        setReencrypting(false);
      }
    },
    [oldPassInput, newPassInput, confirmNewPassInput, changePassphrase, onShowToast]
  );

  // ============================================================================
  // STATE 1: UNAUTHENTICATED (Requires Google Auth for Supabase auth.uid() RLS)
  // ============================================================================
  if (!supabaseConfigured || !authUserId) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#111111] rounded-xl p-8 space-y-5 text-center">
          <div className="w-11 h-11 mx-auto rounded-full border border-[#E4E4E7] bg-[#F9F9F9] flex items-center justify-center">
            <KeyRound className="w-5 h-5 text-[#111111]" strokeWidth={1.5} />
          </div>
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-widest text-[#71717A]">
              PERSONAL VAULT · AES-256-GCM ZERO-KNOWLEDGE
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#111111]">
              Đăng nhập Google để kích hoạt Kho bảo mật
            </h1>
            <p className="text-xs leading-relaxed text-[#52525B]">
              Các bảng <span className="font-mono">vault_config</span>,{' '}
              <span className="font-mono">vault_domains</span> và{' '}
              <span className="font-mono">vault_entries</span> trên Supabase được khóa cứng quyền truy cập theo tài khoản Google của riêng bạn. Dữ liệu được mã hóa đầu cuối trên trình duyệt trước khi rời thiết bị.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onRequestGoogleSignIn}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-lg transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" strokeWidth={1.75} />
              Đăng nhập Google ngay
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Loading encrypted config from Supabase
  if (loading && !config && !isUnlocked) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16 text-center text-xs font-mono text-[#71717A]">
        Đang kiểm tra trạng thái Kho bảo mật...
      </div>
    );
  }

  // ============================================================================
  // STATE 2: FIRST-RUN MASTER PASSPHRASE SETUP
  // ============================================================================
  if (!config) {
    return (
      <div className="max-w-lg mx-auto px-6 py-12">
        <form
          onSubmit={handleSetupSubmit}
          className="bg-white border border-[#111111] rounded-xl p-7 space-y-5"
        >
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-widest text-[#71717A]">
              THIẾT LẬP LẦN ĐẦU · PBKDF2-SHA256 + AES-256-GCM
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#111111]">
              Tạo Mã khóa chính (Master Passphrase)
            </h1>
            <p className="text-xs text-[#52525B]">
              Tài khoản: <span className="font-mono text-[#111111]">{authUserEmail}</span>
            </p>
          </div>

          <div className="p-3.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs text-[#991B1B] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
            <span>
              <strong>Mã khóa chính không lưu trên máy chủ.</strong> Nếu quên mã khóa, dữ liệu đã mã hóa sẽ không thể khôi phục.
            </span>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[#111111] mb-1">
                Mã khóa chính (tối thiểu 8 ký tự) *
              </label>
              <input
                type="password"
                required
                minLength={8}
                autoFocus
                value={setupPass}
                onChange={(e) => setSetupPass(e.target.value)}
                placeholder="Nhập mã khóa mạnh, dễ nhớ với riêng bạn..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-lg focus:outline-none"
              />
              {/* Monochrome Passphrase Strength Meter */}
              <div className="mt-2 space-y-1">
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((seg) => (
                    <div
                      key={seg}
                      className={`h-1.5 rounded-[1px] transition-colors ${
                        strength.score >= seg ? 'bg-[#111111]' : 'bg-[#E4E4E7]'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-[#71717A]">
                  <span>Độ mạnh: {strength.label}</span>
                  <span>250.000 vòng PBKDF2</span>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111111] mb-1">
                Xác nhận Mã khóa chính *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                placeholder="Nhập lại chính xác mã khóa..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-lg focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111111] mb-1">
                Tự động khóa khi không tương tác
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 5, 15].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => setSetupAutoLock(min)}
                    className={`py-2 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
                      setupAutoLock === min
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-[#111111] border-[#E4E4E7] hover:border-[#111111]'
                    }`}
                  >
                    {min} phút
                  </button>
                ))}
              </div>
            </div>
          </div>

          {authError && (
            <div className="text-xs text-[#B91C1C] font-medium">{authError}</div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Lock className="w-4 h-4" strokeWidth={1.75} />
            {submitting
              ? 'Đang sinh khóa AES-256-GCM...'
              : 'Khởi tạo Kho bảo mật & 5 miền mặc định'}
          </button>
        </form>
      </div>
    );
  }

  // ============================================================================
  // STATE 3: LOCKED (CryptoKey not in RAM)
  // ============================================================================
  if (!isUnlocked) {
    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <form
          onSubmit={handleUnlockSubmit}
          className="bg-white border border-[#111111] rounded-xl p-7 space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#71717A]">
                PERSONAL VAULT ĐANG KHÓA
              </div>
              <h1 className="text-lg font-bold tracking-tight text-[#111111] truncate">
                Nhập Mã khóa chính để mở khóa
              </h1>
            </div>
          </div>

          <p className="text-xs text-[#52525B] leading-relaxed">
            Mọi thông tin và 6 tiện ích khai thác đều bị khóa khi chưa có khóa giải mã trên RAM. Tự khóa sau{' '}
            <span className="font-mono font-semibold text-[#111111]">
              {config.auto_lock_minutes} phút
            </span>{' '}
            không tương tác.
          </p>

          <div className="space-y-2">
            <input
              type="password"
              required
              autoFocus
              value={unlockPass}
              onChange={(e) => setUnlockPass(e.target.value)}
              placeholder="Nhập Master Passphrase rồi bấm Enter..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-lg focus:outline-none"
            />
            {authError && (
              <div className="text-xs text-[#B91C1C] font-medium">{authError}</div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || !unlockPass}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Unlock className="w-4 h-4" strokeWidth={1.75} />
            {submitting ? 'Đang giải mã AES-256...' : 'Mở khóa Kho cá nhân'}
          </button>
        </form>
      </div>
    );
  }

  // ============================================================================
  // STATE 4: UNLOCKED VAULT + 6 UTILITIES SUITE (100% RAM)
  // ============================================================================
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 text-[#111111]">
      {/* Header Vault */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 print:hidden">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-[#71717A]">
            <Shield className="w-3.5 h-3.5 text-[#111111]" strokeWidth={1.75} />
            <span>ZERO-KNOWLEDGE · RAM ONLY</span>
            <span>·</span>
            <span className="tabular-nums text-[#111111]">
              Tự khóa: {formatSecondsMmSs(secondsUntilLock)}
            </span>
          </div>
          <h1 className="text-3xl sm:text-4xl leading-[1.1] tracking-tight text-[#111111]">
            <span className="font-bold">Kho cá nhân</span>{' '}
            <span className="font-light">đã mã hóa AES-256</span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDomainManagerOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#E4E4E7] hover:border-[#111111] rounded-lg text-[#111111] transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderLock className="w-3.5 h-3.5" strokeWidth={1.75} />
            Quản trị miền
          </button>

          <button
            type="button"
            onClick={() => setKeySettingsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#E4E4E7] hover:border-[#111111] rounded-lg text-[#111111] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            Cài đặt khóa
          </button>

          <button
            type="button"
            onClick={() => {
              lockVault();
              onShowToast('Đã khóa Kho cá nhân và xóa khóa khỏi RAM.');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" strokeWidth={1.75} />
            Khóa ngay
          </button>
        </div>
      </div>

      {/* UTILITY 5: RADAR NHẮC HẠN GIẤY TỜ (Within 60 days or overdue, RAM-only) */}
      {flags.enable_vault_utilities && expiryAlerts.length > 0 && (
        <div className="bg-white border border-[#FECACA] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs print:hidden">
          <div className="flex items-center gap-2 text-[#991B1B] font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span>Radar nhắc hạn giấy tờ / chứng chỉ:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {expiryAlerts.map(({ entry, daysLeft }) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FEF2F2] border border-[#FECACA] text-[11px] text-[#991B1B]"
              >
                <span className="font-medium">{entry.label}</span>
                <span className="font-mono font-bold tabular-nums">
                  {daysLeft < 0
                    ? `Quá hạn ${Math.abs(daysLeft)} ngày`
                    : daysLeft === 0
                      ? 'Hết hạn hôm nay'
                      : `Còn ${daysLeft} ngày`}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Horizontal Tab Bar for Vault Data + Utilities Suite */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E4E4E7] pb-3 print:hidden">
        {(
          [
            { key: 'domains', label: 'Kho dữ liệu (Các miền)' },
            ...(flags.enable_vault_utilities
              ? [
                  { key: 'quick_kit' as VaultTabKey, label: 'Điền nhanh Form' },
                  { key: 'templates' as VaultTabKey, label: 'Mẫu văn bản & Bio' },
                  { key: 'share_qr' as VaultTabKey, label: 'Chia sẻ & VietQR' },
                  { key: 'cv_builder' as VaultTabKey, label: 'Xuất CV / Lý lịch' },
                ]
              : []),
          ] as Array<{ key: VaultTabKey; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              effectiveTab === tab.key
                ? 'bg-[#111111] text-white'
                : 'bg-white border border-[#E4E4E7] text-[#52525B] hover:border-[#111111] hover:text-[#111111]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: KHO DỮ LIỆU (CÁC MIỀN) */}
      {effectiveTab === 'domains' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Domain Picker + RAM Search */}
          <div className="lg:col-span-4 space-y-3">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={ramSearch}
                onChange={(e) => setRamSearch(e.target.value)}
                placeholder="Lọc nhanh tên trường / mã biến trên RAM..."
                className="w-full pl-8 pr-8 py-2 text-xs bg-white border border-[#E4E4E7] focus:border-[#111111] rounded-lg focus:outline-none"
              />
              {ramSearch && (
                <button
                  type="button"
                  onClick={() => setRamSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#111111] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-xl divide-y divide-[#E4E4E7] overflow-hidden">
              {domains.map((dom) => {
                const count = decryptedEntries.filter((e) => e.domain_id === dom.id).length;
                const isActive = !ramSearch && currentDomain?.id === dom.id;
                return (
                  <button
                    key={dom.id}
                    type="button"
                    onClick={() => {
                      setRamSearch('');
                      setActiveDomainId(dom.id);
                    }}
                    className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#111111] text-white'
                        : 'bg-white text-[#111111] hover:bg-[#F9F9F9]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={isActive ? 'text-white' : 'text-[#71717A]'}>
                        {renderDomainIcon(dom.icon, 'w-4 h-4')}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{dom.name}</div>
                        {dom.description && (
                          <div
                            className={`text-[10px] truncate mt-0.5 ${
                              isActive ? 'text-white/70' : 'text-[#71717A]'
                            }`}
                          >
                            {dom.description}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] tabular-nums shrink-0 ${
                        isActive ? 'text-white/80' : 'text-[#71717A]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Active Domain Entries */}
          <div className="lg:col-span-8 bg-white border border-[#E4E4E7] rounded-xl overflow-hidden flex flex-col">
            {/* Domain Header Bar */}
            <div className="px-5 py-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3 bg-[#F9F9F9]">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#111111] truncate">
                  {ramSearch
                    ? `Kết quả lọc trên RAM: "${ramSearch}"`
                    : currentDomain?.name || 'Miền thông tin'}
                </h2>
                {!ramSearch && currentDomain?.description && (
                  <p className="text-[11px] text-[#71717A] mt-0.5">{currentDomain.description}</p>
                )}
              </div>

              {currentDomain && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!ramSearch && (
                    <button
                      type="button"
                      onClick={() => void handleCopyDomainAll()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E4E4E7] hover:border-[#111111] rounded-md text-[#111111] cursor-pointer whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Sao chép cả miền
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setEntryModal({
                        domain_id: currentDomain.id,
                        label: '',
                        field_key: '',
                        field_key_manual: false,
                        field_type: 'text',
                        value: '',
                        note: '',
                        expiry_date: '',
                        is_sensitive: true,
                        is_pinned: false,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Thêm trường thông tin
                  </button>
                </div>
              )}
            </div>

            {/* Flat Field Rows */}
            {filteredEntries.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-xs text-[#71717A]">
                  {ramSearch
                    ? 'Không tìm thấy trường nào khớp từ khóa.'
                    : 'Chưa có trường thông tin nào trong miền này.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E4E4E7]">
                {filteredEntries.map((entry) => {
                  const isRevealed = !entry.is_sensitive || Boolean(revealedIds[entry.id]);
                  const safeLink =
                    entry.field_type === 'url' && isRevealed && isSafeHttpUrl(entry.value);
                  return (
                    <div
                      key={entry.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAFAFA] transition-colors"
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-medium text-[#71717A]">
                            {entry.label}
                          </span>
                          {entry.field_key && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#F4F4F5] text-[#52525B]">
                              {`{{${entry.field_key}}}`}
                            </span>
                          )}
                          {entry.expiry_date && (
                            <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded border border-[#E4E4E7] text-[#71717A]">
                              Hạn: {entry.expiry_date}
                            </span>
                          )}
                        </div>

                        {entry.decryption_failed ? (
                          <div className="text-xs text-[#B91C1C]">
                            Không thể giải mã bản ghi này.
                          </div>
                        ) : isRevealed ? (
                          safeLink ? (
                            <a
                              href={entry.value}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sm font-medium text-[#111111] underline break-all"
                            >
                              <span>{entry.value}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                            </a>
                          ) : (
                            <div className="text-sm font-medium text-[#111111] whitespace-pre-wrap break-words font-mono">
                              {entry.value}
                            </div>
                          )
                        ) : (
                          <div className="font-mono text-sm tracking-widest text-[#111111]">
                            ••••••••••••
                          </div>
                        )}

                        {entry.note && isRevealed && (
                          <div className="text-[11px] text-[#71717A]">{entry.note}</div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        {entry.is_sensitive && (
                          <button
                            type="button"
                            onClick={() => handleToggleReveal(entry.id)}
                            title={
                              isRevealed
                                ? 'Ẩn ngay'
                                : 'Hiện trong 10 giây rồi tự ẩn lại'
                            }
                            aria-label={isRevealed ? 'Ẩn giá trị' : 'Hiện giá trị'}
                            className="p-1.5 text-[#71717A] hover:text-[#111111] border border-[#E4E4E7] hover:border-[#111111] rounded-md transition-colors cursor-pointer"
                          >
                            {isRevealed ? (
                              <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
                            ) : (
                              <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleCopyEntry(entry)}
                          title="Sao chép 1 chạm (tự xóa clipboard sau 30 giây)"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-[#E4E4E7] hover:border-[#111111] hover:bg-[#111111] hover:text-white rounded-md transition-colors cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Chép
                        </button>

                        {flags.enable_vault_utilities && (
                          <button
                            type="button"
                            onClick={() => void togglePinEntry(entry.id)}
                            title={entry.is_pinned ? 'Bỏ ghim Quick Kit' : 'Ghim vào Quick Kit'}
                            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                              entry.is_pinned
                                ? 'bg-[#111111] text-white border-[#111111]'
                                : 'text-[#71717A] border-[#E4E4E7] hover:border-[#111111] hover:text-[#111111]'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setEntryModal({
                              id: entry.id,
                              domain_id: entry.domain_id,
                              label: entry.label,
                              field_key: entry.field_key,
                              field_key_manual: true,
                              field_type: entry.field_type,
                              value: entry.value,
                              note: entry.note,
                              expiry_date: entry.expiry_date,
                              is_sensitive: entry.is_sensitive,
                              is_pinned: entry.is_pinned,
                            })
                          }
                          aria-label={`Sửa ${entry.label}`}
                          className="p-1.5 text-[#71717A] hover:text-[#111111] rounded-md hover:bg-[#F4F4F5] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void deleteEntry(entry.id);
                            onShowToast(`Đã xóa trường "${entry.label}".`);
                          }}
                          aria-label={`Xóa ${entry.label}`}
                          className="p-1.5 text-[#71717A] hover:text-[#B91C1C] rounded-md hover:bg-[#FEF2F2] cursor-pointer"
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
        </div>
      )}

      {/* UTILITIES SUITE TABS (100% RAM-Only when Unlocked) */}
      {effectiveTab === 'quick_kit' && <VaultQuickKitPanel onShowToast={onShowToast} />}
      {effectiveTab === 'templates' && <VaultTemplateEnginePanel onShowToast={onShowToast} />}
      {effectiveTab === 'share_qr' && <VaultShareVietQrPanel onShowToast={onShowToast} />}
      {effectiveTab === 'cv_builder' && <VaultCvBuilderPanel onShowToast={onShowToast} />}

      {/* MODAL: ADD / EDIT VAULT ENTRY */}
      {entryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/30 print:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEntryModal(null);
          }}
        >
          <form
            onSubmit={handleSaveEntrySubmit}
            className="w-full max-w-lg bg-white border border-[#111111] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h3 className="text-sm font-bold text-[#111111]">
                {entryModal.id ? 'Chỉnh sửa trường bảo mật' : 'Thêm trường thông tin bảo mật'}
              </h3>
              <button
                type="button"
                onClick={() => setEntryModal(null)}
                className="text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#71717A] mb-1">
                  Miền thông tin
                </label>
                <select
                  value={entryModal.domain_id}
                  onChange={(e) =>
                    setEntryModal({ ...entryModal, domain_id: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] rounded-md"
                >
                  {domains.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#71717A] mb-1">
                  Loại trường
                </label>
                <select
                  value={entryModal.field_type}
                  onChange={(e) =>
                    setEntryModal({
                      ...entryModal,
                      field_type: e.target.value as VaultFieldType,
                    })
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] rounded-md"
                >
                  <option value="text">Văn bản ngắn (text)</option>
                  <option value="number">Mã số / Tài khoản (number)</option>
                  <option value="date">Ngày tháng (date)</option>
                  <option value="url">Đường dẫn (url)</option>
                  <option value="multiline">Đoạn văn bản (multiline)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#71717A] mb-1">
                  Tên trường *
                </label>
                <input
                  type="text"
                  required
                  value={entryModal.label}
                  onChange={(e) => {
                    const nextLabel = e.target.value;
                    setEntryModal({
                      ...entryModal,
                      label: nextLabel,
                      field_key: entryModal.field_key_manual
                        ? entryModal.field_key
                        : toFieldKeySlug(nextLabel),
                    });
                  }}
                  placeholder="VD: Họ và tên, MSSV, Số tài khoản..."
                  className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-[11px] font-medium text-[#71717A] mb-1">
                  <span>Mã biến (field_key)</span>
                  {entryModal.field_key && (
                    <span className="font-mono text-[10px] text-[#111111]">
                      {`{{${entryModal.field_key}}}`}
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={entryModal.field_key}
                  onChange={(e) =>
                    setEntryModal({
                      ...entryModal,
                      field_key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                      field_key_manual: true,
                    })
                  }
                  placeholder="ho_ten, mssv, so_tai_khoan..."
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#71717A] mb-1">
                Giá trị (mã hóa AES-256-GCM trước khi lưu) *
              </label>
              {entryModal.field_type === 'multiline' ? (
                <textarea
                  rows={3}
                  required
                  value={entryModal.value}
                  onChange={(e) => setEntryModal({ ...entryModal, value: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
                />
              ) : (
                <input
                  type={entryModal.field_type === 'date' ? 'date' : 'text'}
                  required
                  value={entryModal.value}
                  onChange={(e) => setEntryModal({ ...entryModal, value: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#71717A] mb-1">
                  Ghi chú phụ (được mã hóa)
                </label>
                <input
                  type="text"
                  value={entryModal.note}
                  onChange={(e) => setEntryModal({ ...entryModal, note: e.target.value })}
                  placeholder="VD: Nơi cấp, chi nhánh..."
                  className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#71717A] mb-1">
                  Ngày hết hạn (tùy chọn — được mã hóa)
                </label>
                <input
                  type="date"
                  value={entryModal.expiry_date}
                  onChange={(e) =>
                    setEntryModal({ ...entryModal, expiry_date: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={entryModal.is_sensitive}
                  onChange={(e) =>
                    setEntryModal({ ...entryModal, is_sensitive: e.target.checked })
                  }
                  className="accent-[#111111]"
                />
                <span>Che mờ mặc định (••••••••••••)</span>
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={entryModal.is_pinned}
                  onChange={(e) =>
                    setEntryModal({ ...entryModal, is_pinned: e.target.checked })
                  }
                  className="accent-[#111111]"
                />
                <span>Ghim vào Quick Kit</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E4E4E7]">
              <button
                type="button"
                onClick={() => setEntryModal(null)}
                className="px-3.5 py-2 text-xs text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEntry}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-md cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                {savingEntry ? 'Đang mã hóa...' : 'Mã hóa & Lưu'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: DOMAIN MANAGER (QUẢN TRỊ MIỀN TÙY CHỈNH) */}
      {domainManagerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/30 print:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDomainManagerOpen(false);
          }}
        >
          <div className="w-full max-w-xl bg-white border border-[#111111] rounded-xl p-6 space-y-5 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h3 className="text-sm font-bold text-[#111111]">
                Quản trị Miền thông tin tùy chỉnh
              </h3>
              <button
                type="button"
                onClick={() => setDomainManagerOpen(false)}
                className="text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            <form
              onSubmit={handleSaveDomainSubmit}
              className="p-4 rounded-lg bg-[#F9F9F9] border border-[#E4E4E7] space-y-3"
            >
              <div className="text-xs font-semibold text-[#111111]">
                {domainForm.id ? 'Đổi tên / Chỉnh sửa miền' : 'Thêm miền thông tin mới'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={domainForm.name}
                  onChange={(e) => setDomainForm({ ...domainForm, name: e.target.value })}
                  placeholder="Tên miền (VD: Bảo hiểm & Y tế)"
                  className="px-3 py-2 text-xs bg-white border border-[#E4E4E7] focus:border-[#111111] rounded-md focus:outline-none"
                />
                <input
                  type="text"
                  value={domainForm.description}
                  onChange={(e) =>
                    setDomainForm({ ...domainForm, description: e.target.value })
                  }
                  placeholder="Mô tả ngắn..."
                  className="px-3 py-2 text-xs bg-white border border-[#E4E4E7] focus:border-[#111111] rounded-md focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {VAULT_ICON_OPTIONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setDomainForm({ ...domainForm, icon: ic })}
                    className={`p-2 rounded-md border transition-colors cursor-pointer ${
                      domainForm.icon === ic
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-[#111111] border-[#E4E4E7] hover:border-[#111111]'
                    }`}
                    title={ic}
                  >
                    {renderDomainIcon(ic, 'w-3.5 h-3.5')}
                  </button>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                {domainForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setDomainForm({ name: '', description: '', icon: 'FolderLock' })
                    }
                    className="px-3 py-1.5 text-xs text-[#71717A] cursor-pointer"
                  >
                    Hủy sửa
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-semibold bg-[#111111] text-white rounded-md cursor-pointer"
                >
                  {domainForm.id ? 'Cập nhật miền' : 'Thêm miền'}
                </button>
              </div>
            </form>

            <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-lg overflow-hidden">
              {domains.map((dom, idx) => (
                <div
                  key={dom.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {renderDomainIcon(dom.icon, 'w-4 h-4 text-[#71717A] shrink-0')}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#111111] truncate">
                        {dom.name}
                      </div>
                      <div className="text-[11px] text-[#71717A] truncate">
                        {dom.description || '—'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveDomain(idx, -1)}
                      className="p-1 text-[#71717A] hover:text-[#111111] disabled:opacity-30 cursor-pointer"
                      aria-label="Đưa lên"
                    >
                      <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === domains.length - 1}
                      onClick={() => handleMoveDomain(idx, 1)}
                      className="p-1 text-[#71717A] hover:text-[#111111] disabled:opacity-30 cursor-pointer"
                      aria-label="Đưa xuống"
                    >
                      <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDomainForm({
                          id: dom.id,
                          name: dom.name,
                          description: dom.description,
                          icon: dom.icon,
                        })
                      }
                      className="p-1 text-[#71717A] hover:text-[#111111] cursor-pointer"
                      aria-label={`Sửa ${dom.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteDomain(dom.id);
                        onShowToast(`Đã xóa miền "${dom.name}".`);
                      }}
                      className="p-1 text-[#71717A] hover:text-[#B91C1C] cursor-pointer"
                      aria-label={`Xóa ${dom.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: KEY SETTINGS, AUTO-LOCK, RE-ENCRYPT & ENCRYPTED BACKUP */}
      {keySettingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111111]/30 print:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setKeySettingsOpen(false);
          }}
        >
          <div className="w-full max-w-lg bg-white border border-[#111111] rounded-xl p-6 space-y-5 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
              <h3 className="text-sm font-bold text-[#111111]">
                Cài đặt khóa &amp; Sao lưu mã hóa
              </h3>
              <button
                type="button"
                onClick={() => setKeySettingsOpen(false)}
                className="text-[#71717A] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Auto-lock duration */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#111111]">
                Thời gian tự động khóa khi không tương tác
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[1, 5, 15].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => {
                      void updateAutoLockMinutes(min);
                      onShowToast(`Đã cập nhật tự khóa sau ${min} phút.`);
                    }}
                    className={`py-2 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
                      config.auto_lock_minutes === min
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-[#111111] border-[#E4E4E7] hover:border-[#111111]'
                    }`}
                  >
                    {min} phút
                  </button>
                ))}
              </div>
            </div>

            {/* Re-encrypt Master Passphrase */}
            <form
              onSubmit={handleReencryptSubmit}
              className="border-t border-[#E4E4E7] pt-4 space-y-3"
            >
              <div>
                <div className="text-xs font-semibold text-[#111111]">
                  Đổi Mã khóa chính (Re-encrypt toàn bộ dữ liệu)
                </div>
                <p className="text-[11px] text-[#71717A] mt-0.5">
                  Giải mã toàn bộ trường trên RAM, sinh salt mới và mã hóa lại bằng AES-256-GCM trước khi cập nhật Supabase.
                </p>
              </div>

              <input
                type="password"
                required
                value={oldPassInput}
                onChange={(e) => setOldPassInput(e.target.value)}
                placeholder="Mã khóa chính hiện tại..."
                className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassInput}
                onChange={(e) => setNewPassInput(e.target.value)}
                placeholder="Mã khóa chính mới (≥ 8 ký tự)..."
                className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
              />
              {newPassInput && (
                <div className="text-[11px] font-mono text-[#71717A]">
                  Độ mạnh khóa mới: {newPassStrength.label}
                </div>
              )}
              <input
                type="password"
                required
                minLength={8}
                value={confirmNewPassInput}
                onChange={(e) => setConfirmNewPassInput(e.target.value)}
                placeholder="Xác nhận mã khóa mới..."
                className="w-full px-3 py-2 text-xs bg-[#F9F9F9] border border-[#E4E4E7] focus:border-[#111111] focus:bg-white rounded-md focus:outline-none"
              />

              {reencryptError && (
                <div className="text-xs text-[#B91C1C]">{reencryptError}</div>
              )}

              <button
                type="submit"
                disabled={reencrypting}
                className="w-full py-2 text-xs font-semibold bg-[#111111] hover:bg-[#27272A] text-white rounded-md cursor-pointer disabled:opacity-50"
              >
                {reencrypting ? 'Đang mã hóa lại toàn bộ Vault...' : 'Đổi Mã khóa & Mã hóa lại'}
              </button>
            </form>

            {/* Encrypted-only JSON Backup */}
            <div className="border-t border-[#E4E4E7] pt-4 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#111111]">
                  Sao lưu định dạng đã mã hóa (.JSON)
                </div>
                <p className="text-[11px] text-[#71717A]">
                  Chỉ xuất ciphertext, IV và salt — an toàn lưu trữ ngoại tuyến.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  exportEncryptedBackup();
                  onShowToast('Đã xuất tệp sao lưu Vault đã mã hóa (.json).');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#111111] text-[#111111] hover:bg-[#111111] hover:text-white rounded-md transition-colors cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                Xuất .JSON
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
