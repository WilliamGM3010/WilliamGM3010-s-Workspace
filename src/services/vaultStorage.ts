import { supabase } from '../lib/supabase';
import type {
  VaultConfig,
  VaultDomain,
  VaultDomainIcon,
  VaultEntryRecord,
  VaultFieldType,
  VaultTemplate,
} from '../types/schema';
import { generateId } from './storage';

export interface VaultEncryptedBundle {
  config: VaultConfig | null;
  domains: VaultDomain[];
  entries: VaultEntryRecord[];
  templates: VaultTemplate[];
}

export const VAULT_ICON_OPTIONS: VaultDomainIcon[] = [
  'User',
  'GraduationCap',
  'CreditCard',
  'FileBadge',
  'Link2',
  'Building2',
  'Shield',
  'FolderLock',
];

export function createDefaultVaultDomains(userId: string): VaultDomain[] {
  const nowIso = new Date().toISOString();
  const defs: Array<{ name: string; description: string; icon: VaultDomainIcon }> = [
    {
      name: 'Thông tin cơ bản',
      description: 'Họ tên, ngày sinh, số điện thoại, email, địa chỉ liên hệ.',
      icon: 'User',
    },
    {
      name: 'Học vấn & Sinh viên',
      description: 'MSSV, lớp hành chính, khoa, email trường, cố vấn học tập.',
      icon: 'GraduationCap',
    },
    {
      name: 'Giấy tờ định danh',
      description: 'CCCD, hộ chiếu, BHYT, bằng lái xe, chứng chỉ ngoại ngữ.',
      icon: 'FileBadge',
    },
    {
      name: 'Tài chính & Ngân hàng',
      description: 'Mã ngân hàng, số tài khoản, chủ tài khoản, mã số thuế.',
      icon: 'CreditCard',
    },
    {
      name: 'Liên kết & Hồ sơ',
      description: 'GitHub, LinkedIn, Portfolio, CV link, hồ sơ chuyên môn.',
      icon: 'Link2',
    },
  ];

  return defs.map((d, idx) => ({
    id: generateId('vdom'),
    user_id: userId,
    name: d.name,
    description: d.description,
    icon: d.icon,
    sort_order: idx,
    created_at: nowIso,
  }));
}

export function createDefaultVaultTemplates(userId: string): VaultTemplate[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: generateId('vtpl'),
      user_id: userId,
      title: 'Email gửi Giảng viên / Đối tác',
      category: 'Email',
      body: [
        'Kính gửi Thầy/Cô / Anh/Chị,',
        '',
        'Em là {{ho_ten}} (MSSV: {{mssv}}, Lớp: {{lop}}).',
        'Em xin phép gửi [nội dung trao đổi / tài liệu đính kèm] theo yêu cầu.',
        'Nếu cần bổ sung thêm thông tin, Thầy/Cô / Anh/Chị có thể liên hệ với em qua email này hoặc SĐT {{sdt}}.',
        '',
        'Em xin trân trọng cảm ơn.',
        'Trân trọng,',
        '{{ho_ten}}',
      ].join('\n'),
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: generateId('vtpl'),
      user_id: userId,
      title: 'Chữ ký Email chuyên nghiệp',
      category: 'Chữ ký',
      body: [
        'Trân trọng,',
        '{{ho_ten}}',
        '{{vai_tro}}',
        'Email: {{email}} | SĐT: {{sdt}}',
        'Hồ sơ: {{github}}',
      ].join('\n'),
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: generateId('vtpl'),
      user_id: userId,
      title: 'Giới thiệu bản thân ngắn (Short Bio — VN & EN)',
      category: 'Bio',
      body: [
        '[TIẾNG VIỆT]',
        '{{ho_ten}} — {{vai_tro}} ({{lop}}). Liên hệ: {{email}} | {{sdt}}.',
        '',
        '[ENGLISH]',
        '{{ho_ten}} is a {{vai_tro}} ({{lop}}). Reach out via {{email}} or view portfolio at {{github}}.',
      ].join('\n'),
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: generateId('vtpl'),
      user_id: userId,
      title: 'Chuẩn đặt tên file nộp bài',
      category: 'Nộp bài',
      body: '{{mssv}}_{{ho_ten_khong_dau}}_[MaMon]_[TenBai].pdf',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
}

function normalizeIcon(val: unknown): VaultDomainIcon {
  if (typeof val === 'string' && (VAULT_ICON_OPTIONS as string[]).includes(val)) {
    return val as VaultDomainIcon;
  }
  return 'FolderLock';
}

function normalizeFieldType(val: unknown): VaultFieldType {
  if (
    val === 'text' ||
    val === 'number' ||
    val === 'date' ||
    val === 'url' ||
    val === 'multiline'
  ) {
    return val;
  }
  return 'text';
}

export async function fetchVaultEncryptedBundle(userId: string): Promise<VaultEncryptedBundle> {
  if (!supabase || !userId) {
    return { config: null, domains: [], entries: [], templates: [] };
  }

  const [cfgRes, domRes, entRes, tplRes] = await Promise.all([
    supabase.from('vault_config').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('vault_domains')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('vault_entries')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('vault_templates')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
  ]);

  const configRow = cfgRes.error ? null : (cfgRes.data as Record<string, unknown> | null);
  const config: VaultConfig | null = configRow
    ? {
        id: String(configRow.id || userId),
        user_id: String(configRow.user_id || userId),
        salt: String(configRow.salt || ''),
        iterations: Number(configRow.iterations) || 250_000,
        verify_iv: String(configRow.verify_iv || ''),
        verify_ciphertext: String(configRow.verify_ciphertext || ''),
        auto_lock_minutes: Number(configRow.auto_lock_minutes) || 5,
        created_at: String(configRow.created_at || new Date().toISOString()),
        updated_at: configRow.updated_at ? String(configRow.updated_at) : undefined,
      }
    : null;

  const domains: VaultDomain[] = domRes.error
    ? []
    : (domRes.data || []).map((r, idx) => {
        const row = r as Record<string, unknown>;
        return {
          id: String(row.id),
          user_id: String(row.user_id || userId),
          name: String(row.name || 'Miền thông tin'),
          description: String(row.description || ''),
          icon: normalizeIcon(row.icon),
          sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx,
          created_at: String(row.created_at || new Date().toISOString()),
        };
      });

  const entries: VaultEntryRecord[] = entRes.error
    ? []
    : (entRes.data || []).map((r, idx) => {
        const row = r as Record<string, unknown>;
        return {
          id: String(row.id),
          user_id: String(row.user_id || userId),
          domain_id: String(row.domain_id || ''),
          label: String(row.label || ''),
          field_key: String(row.field_key || ''),
          field_type: normalizeFieldType(row.field_type),
          iv: String(row.iv || ''),
          ciphertext: String(row.ciphertext || ''),
          is_sensitive: row.is_sensitive !== false,
          is_pinned: Boolean(row.is_pinned),
          sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx,
          created_at: String(row.created_at || new Date().toISOString()),
          updated_at: row.updated_at ? String(row.updated_at) : undefined,
        };
      });

  const templates: VaultTemplate[] = tplRes.error
    ? []
    : (tplRes.data || []).map((r) => {
        const row = r as Record<string, unknown>;
        return {
          id: String(row.id),
          user_id: String(row.user_id || userId),
          title: String(row.title || 'Mẫu mới'),
          category: String(row.category || 'Chung'),
          body: String(row.body || ''),
          created_at: String(row.created_at || new Date().toISOString()),
          updated_at: row.updated_at ? String(row.updated_at) : undefined,
        };
      });

  return { config, domains, entries, templates };
}

export async function saveVaultConfig(config: VaultConfig): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const payload = {
    id: config.id,
    user_id: config.user_id,
    salt: config.salt,
    iterations: config.iterations,
    verify_iv: config.verify_iv,
    verify_ciphertext: config.verify_ciphertext,
    auto_lock_minutes: config.auto_lock_minutes,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from('vault_config')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) {
    const retry = await supabase.from('vault_config').upsert(payload, { onConflict: 'id' });
    if (retry.error) return { error: retry.error.message };
  }
  return {};
}

export async function upsertVaultDomainsBatch(domains: VaultDomain[]): Promise<{ error?: string }> {
  if (!supabase || domains.length === 0) return {};
  const { error } = await supabase.from('vault_domains').upsert(domains, { onConflict: 'id' });
  return error ? { error: error.message } : {};
}

export async function upsertVaultDomain(domain: VaultDomain): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const { error } = await supabase.from('vault_domains').upsert(domain, { onConflict: 'id' });
  return error ? { error: error.message } : {};
}

export async function deleteVaultDomainRemote(domainId: string, userId: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  await supabase.from('vault_entries').delete().eq('domain_id', domainId).eq('user_id', userId);
  const { error } = await supabase
    .from('vault_domains')
    .delete()
    .eq('id', domainId)
    .eq('user_id', userId);
  return error ? { error: error.message } : {};
}

export async function upsertVaultEntry(entry: VaultEntryRecord): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const { error } = await supabase.from('vault_entries').upsert(entry, { onConflict: 'id' });
  if (error) {
    // Graceful fallback if optional columns (field_key, is_pinned) aren't migrated yet
    const { field_key: _fk, is_pinned: _pin, ...base } = entry;
    const retry = await supabase.from('vault_entries').upsert(base, { onConflict: 'id' });
    if (retry.error) return { error: retry.error.message };
  }
  return {};
}

export async function upsertVaultEntriesBatch(
  entries: VaultEntryRecord[]
): Promise<{ error?: string }> {
  if (!supabase || entries.length === 0) return {};
  const { error } = await supabase.from('vault_entries').upsert(entries, { onConflict: 'id' });
  if (error) {
    const fallbackRows = entries.map(({ field_key: _fk, is_pinned: _pin, ...base }) => base);
    const retry = await supabase.from('vault_entries').upsert(fallbackRows, { onConflict: 'id' });
    if (retry.error) return { error: retry.error.message };
  }
  return {};
}

export async function deleteVaultEntryRemote(entryId: string, userId: string): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const { error } = await supabase
    .from('vault_entries')
    .delete()
    .eq('id', entryId)
    .eq('user_id', userId);
  return error ? { error: error.message } : {};
}

export async function upsertVaultTemplatesBatch(
  templates: VaultTemplate[]
): Promise<{ error?: string }> {
  if (!supabase || templates.length === 0) return {};
  const { error } = await supabase
    .from('vault_templates')
    .upsert(templates, { onConflict: 'id' });
  return error ? { error: error.message } : {};
}

export async function upsertVaultTemplate(template: VaultTemplate): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const { error } = await supabase
    .from('vault_templates')
    .upsert(template, { onConflict: 'id' });
  return error ? { error: error.message } : {};
}

export async function deleteVaultTemplateRemote(
  templateId: string,
  userId: string
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const { error } = await supabase
    .from('vault_templates')
    .delete()
    .eq('id', templateId)
    .eq('user_id', userId);
  return error ? { error: error.message } : {};
}

/**
 * Validates user-supplied URLs strictly allowing http: or https: only.
 */
export function isSafeHttpUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Exports an ENCRYPTED-ONLY JSON backup (never includes plaintext or passphrase).
 */
export function exportEncryptedVaultBackup(bundle: VaultEncryptedBundle): void {
  const payload = {
    format: 'academic-work-os-vault-encrypted-v1',
    exported_at: new Date().toISOString(),
    encryption: 'AES-256-GCM + PBKDF2-SHA256',
    zero_knowledge_notice:
      'File sao lưu này chỉ chứa dữ liệu đã mã hóa (ciphertext, iv, salt). Cần Mã khóa chính gốc để giải mã.',
    vault_config: bundle.config,
    vault_domains: bundle.domains,
    vault_entries: bundle.entries,
    vault_templates: bundle.templates,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Personal_Vault_Encrypted_${stamp}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
