import { supabase } from '../lib/supabase';
import type {
  VaultConfig,
  VaultDomain,
  VaultDomainIcon,
  VaultEntryRecord,
  VaultFieldType,
  VaultTemplate,
} from '../types/schema';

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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | undefined | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

const VAULT_CONFIG_COLUMNS =
  'owner_id, kdf_salt, kdf_iterations, verify_iv, verify_ciphertext, auto_lock_minutes, updated_at';
const VAULT_DOMAIN_COLUMNS = 'id, owner_id, name, description, icon_name, sort_order';
const VAULT_ENTRY_COLUMNS =
  'id, owner_id, domain_id, label, field_key, field_type, is_sensitive, iv, ciphertext, sort_order, updated_at';
const VAULT_TEMPLATE_COLUMNS = 'id, owner_id, name, category, body_template, updated_at';

export function createDefaultVaultDomains(userId: string): Omit<VaultDomain, 'id'>[] {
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
    user_id: userId,
    name: d.name,
    description: d.description,
    icon: d.icon,
    sort_order: idx,
    created_at: nowIso,
  }));
}

export function createDefaultVaultTemplates(userId: string): Omit<VaultTemplate, 'id'>[] {
  const nowIso = new Date().toISOString();
  return [
    {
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

function mapDomainRow(row: Record<string, unknown>, fallbackOwnerId: string, idx: number): VaultDomain {
  return {
    id: String(row.id),
    user_id: String(row.owner_id || fallbackOwnerId),
    name: String(row.name || 'Miền thông tin'),
    description: String(row.description || ''),
    icon: normalizeIcon(row.icon_name),
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx,
    created_at: new Date().toISOString(),
  };
}

function mapEntryRow(
  row: Record<string, unknown>,
  fallbackOwnerId: string,
  idx: number
): VaultEntryRecord {
  const updatedAt = row.updated_at ? String(row.updated_at) : undefined;
  return {
    id: String(row.id),
    user_id: String(row.owner_id || fallbackOwnerId),
    domain_id: String(row.domain_id || ''),
    label: String(row.label || ''),
    field_key: String(row.field_key || ''),
    field_type: normalizeFieldType(row.field_type),
    iv: String(row.iv || ''),
    ciphertext: String(row.ciphertext || ''),
    is_sensitive: row.is_sensitive !== false,
    is_pinned: false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : idx,
    created_at: updatedAt || new Date().toISOString(),
    updated_at: updatedAt,
  };
}

function mapTemplateRow(row: Record<string, unknown>, fallbackOwnerId: string): VaultTemplate {
  const updatedAt = row.updated_at ? String(row.updated_at) : undefined;
  return {
    id: String(row.id),
    user_id: String(row.owner_id || fallbackOwnerId),
    title: String(row.name || 'Mẫu mới'),
    category: String(row.category || 'Chung'),
    body: String(row.body_template || ''),
    created_at: updatedAt || new Date().toISOString(),
    updated_at: updatedAt,
  };
}

export async function fetchVaultEncryptedBundle(userId: string): Promise<VaultEncryptedBundle> {
  if (!supabase || !userId) {
    return { config: null, domains: [], entries: [], templates: [] };
  }

  const [cfgRes, domRes, entRes, tplRes] = await Promise.all([
    supabase
      .from('vault_config')
      .select(VAULT_CONFIG_COLUMNS)
      .eq('owner_id', userId)
      .maybeSingle(),
    supabase
      .from('vault_domains')
      .select(VAULT_DOMAIN_COLUMNS)
      .eq('owner_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('vault_entries')
      .select(VAULT_ENTRY_COLUMNS)
      .eq('owner_id', userId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('vault_templates')
      .select(VAULT_TEMPLATE_COLUMNS)
      .eq('owner_id', userId)
      .order('updated_at', { ascending: true }),
  ]);

  const configRow = cfgRes.error ? null : (cfgRes.data as Record<string, unknown> | null);
  const config: VaultConfig | null = configRow
    ? {
        id: String(configRow.owner_id || userId),
        user_id: String(configRow.owner_id || userId),
        salt: String(configRow.kdf_salt || ''),
        iterations: Number(configRow.kdf_iterations) || 250_000,
        verify_iv: String(configRow.verify_iv || ''),
        verify_ciphertext: String(configRow.verify_ciphertext || ''),
        auto_lock_minutes: Number(configRow.auto_lock_minutes) || 5,
        created_at: String(configRow.updated_at || new Date().toISOString()),
        updated_at: configRow.updated_at ? String(configRow.updated_at) : undefined,
      }
    : null;

  const domains: VaultDomain[] = domRes.error
    ? []
    : (domRes.data || []).map((r, idx) =>
        mapDomainRow(r as Record<string, unknown>, userId, idx)
      );

  const entries: VaultEntryRecord[] = entRes.error
    ? []
    : (entRes.data || []).map((r, idx) =>
        mapEntryRow(r as Record<string, unknown>, userId, idx)
      );

  const templates: VaultTemplate[] = tplRes.error
    ? []
    : (tplRes.data || []).map((r) => mapTemplateRow(r as Record<string, unknown>, userId));

  return { config, domains, entries, templates };
}

export async function saveVaultConfig(config: VaultConfig): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const ownerId = (config.user_id || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)) {
    return { error: 'Cần đăng nhập tài khoản hợp lệ để lưu cấu hình Kho cá nhân.' };
  }
  const payload = {
    owner_id: ownerId,
    kdf_salt: config.salt,
    kdf_iterations: config.iterations,
    verify_iv: config.verify_iv,
    verify_ciphertext: config.verify_ciphertext,
    auto_lock_minutes: config.auto_lock_minutes,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from('vault_config')
    .upsert(payload, { onConflict: 'owner_id' });
  return error ? { error: error.message } : {};
}

export async function insertVaultDomainsBatch(
  domains: Array<Omit<VaultDomain, 'id'>>,
  ownerId: string
): Promise<{ data?: VaultDomain[]; error?: string }> {
  if (!supabase || domains.length === 0) return { data: [] };
  const rows = domains.map((d, idx) => ({
    owner_id: ownerId,
    name: d.name,
    description: d.description,
    icon_name: d.icon,
    sort_order: Number.isFinite(d.sort_order) ? d.sort_order : idx,
  }));
  const { data, error } = await supabase
    .from('vault_domains')
    .insert(rows)
    .select(VAULT_DOMAIN_COLUMNS);
  if (error) return { error: error.message };
  return {
    data: (data || []).map((r, idx) => mapDomainRow(r as Record<string, unknown>, ownerId, idx)),
  };
}

export async function saveVaultDomain(domain: {
  id?: string;
  user_id: string;
  name: string;
  description: string;
  icon: VaultDomainIcon;
  sort_order: number;
}): Promise<{ data?: VaultDomain; error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const payload = {
    owner_id: domain.user_id,
    name: domain.name,
    description: domain.description,
    icon_name: domain.icon,
    sort_order: domain.sort_order,
  };

  if (isUuid(domain.id)) {
    const { data, error } = await supabase
      .from('vault_domains')
      .update(payload)
      .eq('id', domain.id)
      .eq('owner_id', domain.user_id)
      .select(VAULT_DOMAIN_COLUMNS)
      .single();
    if (error) return { error: error.message };
    return {
      data: mapDomainRow(data as Record<string, unknown>, domain.user_id, domain.sort_order),
    };
  }

  const { data, error } = await supabase
    .from('vault_domains')
    .insert(payload)
    .select(VAULT_DOMAIN_COLUMNS)
    .single();
  if (error) return { error: error.message };
  return {
    data: mapDomainRow(data as Record<string, unknown>, domain.user_id, domain.sort_order),
  };
}

export async function reorderVaultDomainsRemote(
  domains: VaultDomain[],
  ownerId: string
): Promise<{ error?: string }> {
  if (!supabase || domains.length === 0) return {};
  const results = await Promise.all(
    domains
      .filter((d) => isUuid(d.id))
      .map((d) =>
        supabase!
          .from('vault_domains')
          .update({
            owner_id: ownerId,
            name: d.name,
            description: d.description,
            icon_name: d.icon,
            sort_order: d.sort_order,
          })
          .eq('id', d.id)
          .eq('owner_id', ownerId)
      )
  );
  const firstErr = results.find((r) => r.error)?.error;
  return firstErr ? { error: firstErr.message } : {};
}

export async function deleteVaultDomainRemote(
  domainId: string,
  userId: string
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  if (!isUuid(domainId)) return {};
  await supabase
    .from('vault_entries')
    .delete()
    .eq('domain_id', domainId)
    .eq('owner_id', userId);
  const { error } = await supabase
    .from('vault_domains')
    .delete()
    .eq('id', domainId)
    .eq('owner_id', userId);
  return error ? { error: error.message } : {};
}

export async function saveVaultEntry(entry: {
  id?: string;
  user_id: string;
  domain_id: string;
  label: string;
  field_key: string;
  field_type: VaultFieldType;
  is_sensitive: boolean;
  iv: string;
  ciphertext: string;
  sort_order: number;
  updated_at?: string;
}): Promise<{ data?: VaultEntryRecord; error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const nowIso = entry.updated_at || new Date().toISOString();
  const payload = {
    owner_id: entry.user_id,
    domain_id: entry.domain_id,
    label: entry.label,
    field_key: entry.field_key,
    field_type: entry.field_type,
    is_sensitive: entry.is_sensitive,
    iv: entry.iv,
    ciphertext: entry.ciphertext,
    sort_order: entry.sort_order,
    updated_at: nowIso,
  };

  if (isUuid(entry.id)) {
    const { data, error } = await supabase
      .from('vault_entries')
      .update(payload)
      .eq('id', entry.id)
      .eq('owner_id', entry.user_id)
      .select(VAULT_ENTRY_COLUMNS)
      .single();
    if (error) return { error: error.message };
    return {
      data: mapEntryRow(data as Record<string, unknown>, entry.user_id, entry.sort_order),
    };
  }

  const { data, error } = await supabase
    .from('vault_entries')
    .insert(payload)
    .select(VAULT_ENTRY_COLUMNS)
    .single();
  if (error) return { error: error.message };
  return {
    data: mapEntryRow(data as Record<string, unknown>, entry.user_id, entry.sort_order),
  };
}

export async function updateVaultEntriesBatch(
  entries: VaultEntryRecord[],
  ownerId: string
): Promise<{ error?: string }> {
  if (!supabase || entries.length === 0) return {};
  const nowIso = new Date().toISOString();
  const results = await Promise.all(
    entries.map((entry) => {
      const payload = {
        owner_id: ownerId,
        domain_id: entry.domain_id,
        label: entry.label,
        field_key: entry.field_key,
        field_type: entry.field_type,
        is_sensitive: entry.is_sensitive,
        iv: entry.iv,
        ciphertext: entry.ciphertext,
        sort_order: entry.sort_order,
        updated_at: entry.updated_at || nowIso,
      };
      if (isUuid(entry.id)) {
        return supabase!
          .from('vault_entries')
          .update(payload)
          .eq('id', entry.id)
          .eq('owner_id', ownerId);
      }
      return supabase!.from('vault_entries').insert(payload);
    })
  );
  const firstErr = results.find((r) => r.error)?.error;
  return firstErr ? { error: firstErr.message } : {};
}

export async function deleteVaultEntryRemote(
  entryId: string,
  userId: string
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  if (!isUuid(entryId)) return {};
  const { error } = await supabase
    .from('vault_entries')
    .delete()
    .eq('id', entryId)
    .eq('owner_id', userId);
  return error ? { error: error.message } : {};
}

export async function insertVaultTemplatesBatch(
  templates: Array<Omit<VaultTemplate, 'id'>>,
  ownerId: string
): Promise<{ data?: VaultTemplate[]; error?: string }> {
  if (!supabase || templates.length === 0) return { data: [] };
  const nowIso = new Date().toISOString();
  const rows = templates.map((t) => ({
    owner_id: ownerId,
    name: t.title,
    category: t.category,
    body_template: t.body,
    updated_at: t.updated_at || nowIso,
  }));
  const { data, error } = await supabase
    .from('vault_templates')
    .insert(rows)
    .select(VAULT_TEMPLATE_COLUMNS);
  if (error) return { error: error.message };
  return {
    data: (data || []).map((r) => mapTemplateRow(r as Record<string, unknown>, ownerId)),
  };
}

export async function saveVaultTemplate(template: {
  id?: string;
  user_id: string;
  title: string;
  category: string;
  body: string;
  updated_at?: string;
}): Promise<{ data?: VaultTemplate; error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  const payload = {
    owner_id: template.user_id,
    name: template.title,
    category: template.category,
    body_template: template.body,
    updated_at: template.updated_at || new Date().toISOString(),
  };

  if (isUuid(template.id)) {
    const { data, error } = await supabase
      .from('vault_templates')
      .update(payload)
      .eq('id', template.id)
      .eq('owner_id', template.user_id)
      .select(VAULT_TEMPLATE_COLUMNS)
      .single();
    if (error) return { error: error.message };
    return { data: mapTemplateRow(data as Record<string, unknown>, template.user_id) };
  }

  const { data, error } = await supabase
    .from('vault_templates')
    .insert(payload)
    .select(VAULT_TEMPLATE_COLUMNS)
    .single();
  if (error) return { error: error.message };
  return { data: mapTemplateRow(data as Record<string, unknown>, template.user_id) };
}

export async function deleteVaultTemplateRemote(
  templateId: string,
  userId: string
): Promise<{ error?: string }> {
  if (!supabase) return { error: 'Chưa cấu hình Supabase.' };
  if (!isUuid(templateId)) return {};
  const { error } = await supabase
    .from('vault_templates')
    .delete()
    .eq('id', templateId)
    .eq('owner_id', userId);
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
    vault_config: bundle.config
      ? {
          owner_id: bundle.config.user_id,
          kdf_salt: bundle.config.salt,
          kdf_iterations: bundle.config.iterations,
          verify_iv: bundle.config.verify_iv,
          verify_ciphertext: bundle.config.verify_ciphertext,
          auto_lock_minutes: bundle.config.auto_lock_minutes,
          updated_at: bundle.config.updated_at,
        }
      : null,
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
