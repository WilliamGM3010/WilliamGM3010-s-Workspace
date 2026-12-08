import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isSupabaseEnabled, supabase } from '../lib/supabase';
import type {
  VaultConfig,
  VaultDomain,
  VaultDomainIcon,
  VaultEntryDecrypted,
  VaultEntryRecord,
  VaultFieldType,
  VaultTemplate,
} from '../types/schema';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  decryptVaultPayload,
  deriveVaultKey,
  encryptVaultPayload,
  encryptVerificationSentinel,
  generateSalt,
  toFieldKeySlug,
  toNoAccentCompact,
  verifyVaultKey,
} from '../utils/vaultCrypto';
import {
  createDefaultVaultDomains,
  createDefaultVaultTemplates,
  deleteVaultDomainRemote,
  deleteVaultEntryRemote,
  deleteVaultTemplateRemote,
  exportEncryptedVaultBackup,
  fetchVaultEncryptedBundle,
  insertVaultDomainsBatch,
  insertVaultTemplatesBatch,
  reorderVaultDomainsRemote,
  saveVaultConfig,
  saveVaultDomain,
  saveVaultEntry,
  saveVaultTemplate,
  updateVaultEntriesBatch,
} from '../services/vaultStorage';

export interface VaultEntryInput {
  id?: string;
  domain_id: string;
  label: string;
  field_key: string;
  field_type: VaultFieldType;
  value: string;
  note: string;
  expiry_date: string;
  is_sensitive: boolean;
  is_pinned: boolean;
}

export interface VaultContextValue {
  supabaseConfigured: boolean;
  authUserId: string | null;
  authUserEmail: string | null;
  loading: boolean;
  config: VaultConfig | null;
  domains: VaultDomain[];
  encryptedEntries: VaultEntryRecord[];
  decryptedEntries: VaultEntryDecrypted[];
  templates: VaultTemplate[];
  isUnlocked: boolean;
  secondsUntilLock: number;
  fieldValuesMap: Record<string, string>;

  refreshVault: () => Promise<void>;
  setupVault: (passphrase: string, autoLockMinutes?: number) => Promise<{ error?: string }>;
  unlockVault: (passphrase: string) => Promise<{ error?: string }>;
  lockVault: () => void;
  updateAutoLockMinutes: (minutes: number) => Promise<{ error?: string }>;
  changePassphrase: (oldPassphrase: string, newPassphrase: string) => Promise<{ error?: string }>;
  exportEncryptedBackup: () => void;

  // Domain CRUD
  saveDomain: (domain: {
    id?: string;
    name: string;
    description: string;
    icon: VaultDomainIcon;
    sort_order?: number;
  }) => Promise<{ error?: string }>;
  reorderDomains: (orderedIds: string[]) => Promise<void>;
  deleteDomain: (domainId: string) => Promise<{ error?: string }>;

  // Entry CRUD (encrypted AES-256-GCM before persisting)
  saveEntry: (input: VaultEntryInput) => Promise<{ error?: string }>;
  togglePinEntry: (entryId: string) => Promise<void>;
  deleteEntry: (entryId: string) => Promise<{ error?: string }>;

  // Template CRUD (synced with vault_templates)
  saveTemplate: (tpl: {
    id?: string;
    title: string;
    category: string;
    body: string;
  }) => Promise<{ error?: string }>;
  deleteTemplate: (templateId: string) => Promise<{ error?: string }>;

  // Clipboard helper with 30-second auto-wipe
  copySecretWithAutoClear: (text: string) => Promise<boolean>;
}

const VaultContext = createContext<VaultContextValue>({
  supabaseConfigured: false,
  authUserId: null,
  authUserEmail: null,
  loading: false,
  config: null,
  domains: [],
  encryptedEntries: [],
  decryptedEntries: [],
  templates: [],
  isUnlocked: false,
  secondsUntilLock: 0,
  fieldValuesMap: {},
  refreshVault: async () => {},
  setupVault: async () => ({ error: 'Vault chưa sẵn sàng' }),
  unlockVault: async () => ({ error: 'Vault chưa sẵn sàng' }),
  lockVault: () => {},
  updateAutoLockMinutes: async () => ({}),
  changePassphrase: async () => ({}),
  exportEncryptedBackup: () => {},
  saveDomain: async () => ({}),
  reorderDomains: async () => {},
  deleteDomain: async () => ({}),
  saveEntry: async () => ({}),
  togglePinEntry: async () => {},
  deleteEntry: async () => ({}),
  saveTemplate: async () => ({}),
  deleteTemplate: async () => ({}),
  copySecretWithAutoClear: async () => false,
});

async function writeClipboardSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function VaultProvider({ children }: { children: ReactNode }) {
  // === 100% React Hooks unconditionally declared at top ===
  const supabaseConfigured = isSupabaseEnabled();
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [authUserEmail, setAuthUserEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Encrypted records mirrored from Supabase
  const [config, setConfig] = useState<VaultConfig | null>(null);
  const [domains, setDomains] = useState<VaultDomain[]>([]);
  const [encryptedEntries, setEncryptedEntries] = useState<VaultEntryRecord[]>([]);
  const [templates, setTemplates] = useState<VaultTemplate[]>([]);

  // RAM-ONLY sensitive state (NEVER stored in localStorage / sessionStorage)
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [decryptedEntries, setDecryptedEntries] = useState<VaultEntryDecrypted[]>([]);
  const [secondsUntilLock, setSecondsUntilLock] = useState(0);

  const lockDeadlineRef = useRef<number>(0);
  const clipboardClearTimerRef = useRef<number | null>(null);

  const isUnlocked = cryptoKey !== null;

  const clearClipboardTimer = useCallback(() => {
    if (clipboardClearTimerRef.current !== null) {
      window.clearTimeout(clipboardClearTimerRef.current);
      clipboardClearTimerRef.current = null;
    }
  }, []);

  const lockVault = useCallback(() => {
    setCryptoKey(null);
    setDecryptedEntries([]);
    setSecondsUntilLock(0);
    lockDeadlineRef.current = 0;
    clearClipboardTimer();
  }, [clearClipboardTimer]);

  const loadEncryptedFromSupabase = useCallback(async (uid: string) => {
    setLoading(true);
    try {
      const bundle = await fetchVaultEncryptedBundle(uid);
      setConfig(bundle.config);
      setDomains(bundle.domains);
      setEncryptedEntries(bundle.entries);
      setTemplates(bundle.templates);
    } finally {
      setLoading(false);
    }
  }, []);

  // Track Supabase Google Auth session; wipe RAM immediately on sign-out
  useEffect(() => {
    if (!supabase) return;
    let active = true;

    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      const u = data?.user;
      setAuthUserId(u?.id || null);
      setAuthUserEmail(u?.email || null);
      if (u?.id) {
        void loadEncryptedFromSupabase(u.id);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const u = session?.user;
      setAuthUserId(u?.id || null);
      setAuthUserEmail(u?.email || null);
      if (u?.id) {
        void loadEncryptedFromSupabase(u.id);
      } else {
        lockVault();
        setConfig(null);
        setDomains([]);
        setEncryptedEntries([]);
        setTemplates([]);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadEncryptedFromSupabase, lockVault]);

  // Auto-lock inactivity monitor while Vault is unlocked
  useEffect(() => {
    if (!isUnlocked) return;
    const minutes = Math.max(1, config?.auto_lock_minutes || 5);
    const resetDeadline = () => {
      lockDeadlineRef.current = Date.now() + minutes * 60_000;
      setSecondsUntilLock(minutes * 60);
    };
    resetDeadline();

    const activityEvents: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll'];
    activityEvents.forEach((evt) => window.addEventListener(evt, resetDeadline, { passive: true }));

    const intervalId = window.setInterval(() => {
      const remainingSec = Math.ceil((lockDeadlineRef.current - Date.now()) / 1000);
      if (remainingSec <= 0) {
        lockVault();
      } else {
        setSecondsUntilLock(remainingSec);
      }
    }, 1000);

    return () => {
      activityEvents.forEach((evt) => window.removeEventListener(evt, resetDeadline));
      window.clearInterval(intervalId);
    };
  }, [isUnlocked, config?.auto_lock_minutes, lockVault]);

  // Cleanup clipboard timer on unmount
  useEffect(() => {
    return () => clearClipboardTimer();
  }, [clearClipboardTimer]);

  const refreshVault = useCallback(async () => {
    if (!authUserId) return;
    await loadEncryptedFromSupabase(authUserId);
  }, [authUserId, loadEncryptedFromSupabase]);

  const setupVault = useCallback(
    async (passphrase: string, autoLockMinutes = 5): Promise<{ error?: string }> => {
      if (!authUserId) return { error: 'Vui lòng đăng nhập Google trước khi thiết lập Kho.' };
      if ((passphrase || '').length < 8) {
        return { error: 'Mã khóa chính phải có tối thiểu 8 ký tự.' };
      }

      try {
        const salt = generateSalt();
        const key = await deriveVaultKey(passphrase, salt, DEFAULT_PBKDF2_ITERATIONS);
        const { verify_iv, verify_ciphertext } = await encryptVerificationSentinel(key);
        const nowIso = new Date().toISOString();

        const newConfig: VaultConfig = {
          id: authUserId,
          user_id: authUserId,
          salt,
          iterations: DEFAULT_PBKDF2_ITERATIONS,
          verify_iv,
          verify_ciphertext,
          auto_lock_minutes: autoLockMinutes,
          created_at: nowIso,
          updated_at: nowIso,
        };

        const cfgRes = await saveVaultConfig(newConfig);
        if (cfgRes.error) {
          return { error: `Không thể lưu cấu hình Vault: ${cfgRes.error}` };
        }

        const existingBundle = await fetchVaultEncryptedBundle(authUserId);
        let seededDomains = existingBundle.domains;
        if (seededDomains.length === 0) {
          const domRes = await insertVaultDomainsBatch(
            createDefaultVaultDomains(authUserId),
            authUserId
          );
          if (domRes.error) {
            return { error: `Không thể khởi tạo miền thông tin mặc định: ${domRes.error}` };
          }
          seededDomains = domRes.data || [];
        }

        let seededTemplates = existingBundle.templates;
        if (seededTemplates.length === 0) {
          const tplRes = await insertVaultTemplatesBatch(
            createDefaultVaultTemplates(authUserId),
            authUserId
          );
          if (tplRes.error) {
            return { error: `Không thể khởi tạo mẫu văn bản mặc định: ${tplRes.error}` };
          }
          seededTemplates = tplRes.data || [];
        }

        setConfig(newConfig);
        setDomains(seededDomains);
        setEncryptedEntries(existingBundle.entries);
        setDecryptedEntries([]);
        setTemplates(seededTemplates);
        setCryptoKey(key);
        return {};
      } catch (err) {
        return {
          error:
            err instanceof Error
              ? err.message
              : 'Không thể khởi tạo mã hóa AES-256-GCM trên trình duyệt.',
        };
      }
    },
    [authUserId]
  );

  const unlockVault = useCallback(
    async (passphrase: string): Promise<{ error?: string }> => {
      if (!authUserId || !config) {
        return { error: 'Chưa có cấu hình Kho bảo mật cho tài khoản này.' };
      }
      if (!passphrase) {
        return { error: 'Vui lòng nhập Mã khóa chính.' };
      }

      try {
        const key = await deriveVaultKey(
          passphrase,
          config.salt,
          config.iterations || DEFAULT_PBKDF2_ITERATIONS
        );
        const ok = await verifyVaultKey(key, config.verify_iv, config.verify_ciphertext);
        if (!ok) {
          return { error: 'Mã khóa chính không đúng. Vui lòng kiểm tra lại.' };
        }

        // Fetch freshest encrypted rows from Supabase before decrypting on RAM
        const freshBundle = await fetchVaultEncryptedBundle(authUserId);
        const rowsToDecrypt = freshBundle.entries;

        const decryptedList: VaultEntryDecrypted[] = await Promise.all(
          rowsToDecrypt.map(async (rec) => {
            try {
              const plain = await decryptVaultPayload(key, rec.iv, rec.ciphertext);
              return {
                ...rec,
                field_key: rec.field_key || toFieldKeySlug(rec.label),
                is_pinned: Boolean(plain.is_pinned),
                value: plain.value,
                note: plain.note || '',
                expiry_date: plain.expiry_date || '',
              };
            } catch {
              return {
                ...rec,
                field_key: rec.field_key || toFieldKeySlug(rec.label),
                value: '',
                note: '',
                expiry_date: '',
                decryption_failed: true,
              };
            }
          })
        );

        let effectiveDomains = freshBundle.domains;
        if (effectiveDomains.length === 0) {
          const domRes = await insertVaultDomainsBatch(
            createDefaultVaultDomains(authUserId),
            authUserId
          );
          if (!domRes.error && domRes.data) {
            effectiveDomains = domRes.data;
          }
        }

        let effectiveTemplates = freshBundle.templates;
        if (effectiveTemplates.length === 0) {
          const tplRes = await insertVaultTemplatesBatch(
            createDefaultVaultTemplates(authUserId),
            authUserId
          );
          if (!tplRes.error && tplRes.data) {
            effectiveTemplates = tplRes.data;
          }
        }

        setConfig(freshBundle.config || config);
        setDomains(effectiveDomains);
        setEncryptedEntries(rowsToDecrypt);
        setDecryptedEntries(decryptedList);
        setTemplates(effectiveTemplates);
        setCryptoKey(key);
        return {};
      } catch (err) {
        return {
          error:
            err instanceof Error
              ? err.message
              : 'Lỗi giải mã AES-256-GCM. Vui lòng thử lại.',
        };
      }
    },
    [authUserId, config]
  );

  const updateAutoLockMinutes = useCallback(
    async (minutes: number): Promise<{ error?: string }> => {
      if (!config) return {};
      const safeMin = [1, 5, 15].includes(minutes) ? minutes : 5;
      const updated: VaultConfig = {
        ...config,
        auto_lock_minutes: safeMin,
        updated_at: new Date().toISOString(),
      };
      setConfig(updated);
      return saveVaultConfig(updated);
    },
    [config]
  );

  const changePassphrase = useCallback(
    async (oldPassphrase: string, newPassphrase: string): Promise<{ error?: string }> => {
      if (!authUserId || !config || !cryptoKey) {
        return { error: 'Kho phải đang ở trạng thái mở khóa.' };
      }
      if (newPassphrase.length < 8) {
        return { error: 'Mã khóa mới phải có tối thiểu 8 ký tự.' };
      }

      try {
        const oldKey = await deriveVaultKey(
          oldPassphrase,
          config.salt,
          config.iterations || DEFAULT_PBKDF2_ITERATIONS
        );
        const validOld = await verifyVaultKey(
          oldKey,
          config.verify_iv,
          config.verify_ciphertext
        );
        if (!validOld) {
          return { error: 'Mã khóa cũ không chính xác.' };
        }

        const newSalt = generateSalt();
        const newKey = await deriveVaultKey(newPassphrase, newSalt, DEFAULT_PBKDF2_ITERATIONS);
        const { verify_iv, verify_ciphertext } = await encryptVerificationSentinel(newKey);
        const nowIso = new Date().toISOString();

        // Re-encrypt 100% of decrypted entries on RAM with fresh random 12-byte IVs
        const reEncryptedRecords: VaultEntryRecord[] = [];
        const updatedDecrypted: VaultEntryDecrypted[] = [];

        for (const item of decryptedEntries) {
          if (item.decryption_failed) {
            reEncryptedRecords.push({
              id: item.id,
              user_id: item.user_id,
              domain_id: item.domain_id,
              label: item.label,
              field_key: item.field_key,
              field_type: item.field_type,
              iv: item.iv,
              ciphertext: item.ciphertext,
              is_sensitive: item.is_sensitive,
              is_pinned: item.is_pinned,
              sort_order: item.sort_order,
              created_at: item.created_at,
              updated_at: nowIso,
            });
            updatedDecrypted.push(item);
            continue;
          }

          const { iv, ciphertext } = await encryptVaultPayload(newKey, {
            value: item.value,
            note: item.note,
            expiry_date: item.expiry_date,
            is_pinned: item.is_pinned,
          });
          const rec: VaultEntryRecord = {
            id: item.id,
            user_id: item.user_id,
            domain_id: item.domain_id,
            label: item.label,
            field_key: item.field_key,
            field_type: item.field_type,
            iv,
            ciphertext,
            is_sensitive: item.is_sensitive,
            is_pinned: item.is_pinned,
            sort_order: item.sort_order,
            created_at: item.created_at,
            updated_at: nowIso,
          };
          reEncryptedRecords.push(rec);
          updatedDecrypted.push({ ...item, iv, ciphertext, updated_at: nowIso });
        }

        const nextConfig: VaultConfig = {
          ...config,
          id: authUserId,
          user_id: authUserId,
          salt: newSalt,
          iterations: DEFAULT_PBKDF2_ITERATIONS,
          verify_iv,
          verify_ciphertext,
          updated_at: nowIso,
        };

        const entRes = await updateVaultEntriesBatch(reEncryptedRecords, authUserId);
        if (entRes.error) {
          return { error: `Lỗi cập nhật bản mã hóa dữ liệu: ${entRes.error}` };
        }
        const cfgRes = await saveVaultConfig(nextConfig);
        if (cfgRes.error) {
          return { error: `Lỗi cập nhật cấu hình khóa mới: ${cfgRes.error}` };
        }

        setConfig(nextConfig);
        setEncryptedEntries(reEncryptedRecords);
        setDecryptedEntries(updatedDecrypted);
        setCryptoKey(newKey);
        return {};
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Không thể đổi mã khóa lúc này.',
        };
      }
    },
    [authUserId, config, cryptoKey, decryptedEntries]
  );

  const exportEncryptedBackup = useCallback(() => {
    exportEncryptedVaultBackup({
      config,
      domains,
      entries: encryptedEntries,
      templates,
    });
  }, [config, domains, encryptedEntries, templates]);

  const saveDomain = useCallback(
    async (input: {
      id?: string;
      name: string;
      description: string;
      icon: VaultDomainIcon;
      sort_order?: number;
    }): Promise<{ error?: string }> => {
      if (!authUserId) return { error: 'Chưa đăng nhập.' };
      const existing = input.id ? domains.find((d) => d.id === input.id) : null;
      const sortOrder =
        input.sort_order !== undefined
          ? input.sort_order
          : existing?.sort_order ?? domains.length;

      const res = await saveVaultDomain({
        id: existing?.id,
        user_id: authUserId,
        name: input.name.trim(),
        description: input.description.trim(),
        icon: input.icon,
        sort_order: sortOrder,
      });

      if (res.error || !res.data) {
        return { error: res.error || 'Không thể lưu miền thông tin.' };
      }

      const savedDomain = res.data;
      setDomains((prev) =>
        existing
          ? prev.map((d) => (d.id === savedDomain.id ? savedDomain : d))
          : [...prev, savedDomain].sort((a, b) => a.sort_order - b.sort_order)
      );
      return {};
    },
    [authUserId, domains]
  );

  const reorderDomains = useCallback(
    async (orderedIds: string[]) => {
      if (!authUserId) return;
      const reordered = orderedIds
        .map((id, idx) => {
          const found = domains.find((d) => d.id === id);
          return found ? { ...found, sort_order: idx } : null;
        })
        .filter((d): d is VaultDomain => d !== null);
      setDomains(reordered);
      await reorderVaultDomainsRemote(reordered, authUserId);
    },
    [authUserId, domains]
  );

  const deleteDomain = useCallback(
    async (domainId: string): Promise<{ error?: string }> => {
      if (!authUserId) return { error: 'Chưa đăng nhập.' };
      setDomains((prev) => prev.filter((d) => d.id !== domainId));
      setEncryptedEntries((prev) => prev.filter((e) => e.domain_id !== domainId));
      setDecryptedEntries((prev) => prev.filter((e) => e.domain_id !== domainId));
      return deleteVaultDomainRemote(domainId, authUserId);
    },
    [authUserId]
  );

  const saveEntry = useCallback(
    async (input: VaultEntryInput): Promise<{ error?: string }> => {
      if (!authUserId || !cryptoKey) {
        return { error: 'Kho đang khóa. Vui lòng mở khóa trước khi lưu.' };
      }

      try {
        const nowIso = new Date().toISOString();
        const existing = input.id ? encryptedEntries.find((e) => e.id === input.id) : null;
        const { iv, ciphertext } = await encryptVaultPayload(cryptoKey, {
          value: input.value,
          note: input.note,
          expiry_date: input.expiry_date,
          is_pinned: input.is_pinned,
        });

        const cleanedKey = (input.field_key || toFieldKeySlug(input.label))
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_');

        const res = await saveVaultEntry({
          id: existing?.id,
          user_id: authUserId,
          domain_id: input.domain_id,
          label: input.label.trim(),
          field_key: cleanedKey || toFieldKeySlug(input.label),
          field_type: input.field_type,
          is_sensitive: input.is_sensitive,
          iv,
          ciphertext,
          sort_order: existing?.sort_order ?? encryptedEntries.length,
          updated_at: nowIso,
        });

        if (res.error || !res.data) {
          return { error: res.error || 'Không thể lưu mục thông tin vào Supabase.' };
        }

        const record: VaultEntryRecord = {
          ...res.data,
          is_pinned: input.is_pinned,
        };
        const decrypted: VaultEntryDecrypted = {
          ...record,
          value: input.value,
          note: input.note,
          expiry_date: input.expiry_date,
        };

        setEncryptedEntries((prev) =>
          existing ? prev.map((e) => (e.id === record.id ? record : e)) : [...prev, record]
        );
        setDecryptedEntries((prev) =>
          existing ? prev.map((e) => (e.id === decrypted.id ? decrypted : e)) : [...prev, decrypted]
        );

        return {};
      } catch (err) {
        return {
          error: err instanceof Error ? err.message : 'Không thể mã hóa dữ liệu trước khi lưu.',
        };
      }
    },
    [authUserId, cryptoKey, encryptedEntries]
  );

  const togglePinEntry = useCallback(
    async (entryId: string) => {
      if (!authUserId || !cryptoKey) return;
      const target = decryptedEntries.find((e) => e.id === entryId);
      if (!target || target.decryption_failed) return;
      const nextPinned = !target.is_pinned;
      const nowIso = new Date().toISOString();

      const { iv, ciphertext } = await encryptVaultPayload(cryptoKey, {
        value: target.value,
        note: target.note,
        expiry_date: target.expiry_date,
        is_pinned: nextPinned,
      });

      const updatedRecord: VaultEntryRecord = {
        ...target,
        iv,
        ciphertext,
        is_pinned: nextPinned,
        updated_at: nowIso,
      };
      setEncryptedEntries((prev) => prev.map((e) => (e.id === entryId ? updatedRecord : e)));
      setDecryptedEntries((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? { ...e, iv, ciphertext, is_pinned: nextPinned, updated_at: nowIso }
            : e
        )
      );
      await saveVaultEntry({
        id: target.id,
        user_id: authUserId,
        domain_id: target.domain_id,
        label: target.label,
        field_key: target.field_key,
        field_type: target.field_type,
        is_sensitive: target.is_sensitive,
        iv,
        ciphertext,
        sort_order: target.sort_order,
        updated_at: nowIso,
      });
    },
    [authUserId, cryptoKey, decryptedEntries]
  );

  const deleteEntry = useCallback(
    async (entryId: string): Promise<{ error?: string }> => {
      if (!authUserId) return { error: 'Chưa đăng nhập.' };
      setEncryptedEntries((prev) => prev.filter((e) => e.id !== entryId));
      setDecryptedEntries((prev) => prev.filter((e) => e.id !== entryId));
      return deleteVaultEntryRemote(entryId, authUserId);
    },
    [authUserId]
  );

  const saveTemplate = useCallback(
    async (input: {
      id?: string;
      title: string;
      category: string;
      body: string;
    }): Promise<{ error?: string }> => {
      if (!authUserId) return { error: 'Chưa đăng nhập.' };
      const nowIso = new Date().toISOString();
      const existing = input.id ? templates.find((t) => t.id === input.id) : null;

      const res = await saveVaultTemplate({
        id: existing?.id,
        user_id: authUserId,
        title: input.title.trim(),
        category: input.category.trim() || 'Chung',
        body: input.body,
        updated_at: nowIso,
      });

      if (res.error || !res.data) {
        return { error: res.error || 'Không thể lưu mẫu văn bản.' };
      }

      const savedTpl = res.data;
      setTemplates((prev) =>
        existing ? prev.map((t) => (t.id === savedTpl.id ? savedTpl : t)) : [...prev, savedTpl]
      );
      return {};
    },
    [authUserId, templates]
  );

  const deleteTemplate = useCallback(
    async (templateId: string): Promise<{ error?: string }> => {
      if (!authUserId) return { error: 'Chưa đăng nhập.' };
      setTemplates((prev) => prev.filter((t) => t.id !== templateId));
      return deleteVaultTemplateRemote(templateId, authUserId);
    },
    [authUserId]
  );

  const copySecretWithAutoClear = useCallback(
    async (text: string): Promise<boolean> => {
      const ok = await writeClipboardSafe(text);
      if (ok) {
        clearClipboardTimer();
        clipboardClearTimerRef.current = window.setTimeout(() => {
          void writeClipboardSafe('');
          clipboardClearTimerRef.current = null;
        }, 30_000);
      }
      return ok;
    },
    [clearClipboardTimer]
  );

  // RAM-only lookup map for Template Engine, VietQR, and Smart File Naming
  const fieldValuesMap = useMemo<Record<string, string>>(() => {
    if (!isUnlocked) return {};
    const map: Record<string, string> = {};
    for (const entry of decryptedEntries) {
      if (entry.decryption_failed) continue;
      const key = entry.field_key || toFieldKeySlug(entry.label);
      if (key && entry.value) {
        map[key] = entry.value;
      }
    }
    if (map.ho_ten && !map.ho_ten_khong_dau) {
      map.ho_ten_khong_dau = toNoAccentCompact(map.ho_ten);
    }
    return map;
  }, [isUnlocked, decryptedEntries]);

  const value = useMemo<VaultContextValue>(
    () => ({
      supabaseConfigured,
      authUserId,
      authUserEmail,
      loading,
      config,
      domains,
      encryptedEntries,
      decryptedEntries,
      templates,
      isUnlocked,
      secondsUntilLock,
      fieldValuesMap,
      refreshVault,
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
      saveTemplate,
      deleteTemplate,
      copySecretWithAutoClear,
    }),
    [
      supabaseConfigured,
      authUserId,
      authUserEmail,
      loading,
      config,
      domains,
      encryptedEntries,
      decryptedEntries,
      templates,
      isUnlocked,
      secondsUntilLock,
      fieldValuesMap,
      refreshVault,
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
      saveTemplate,
      deleteTemplate,
      copySecretWithAutoClear,
    ]
  );

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault(): VaultContextValue {
  return useContext(VaultContext);
}
