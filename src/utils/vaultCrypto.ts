import type { VaultDecryptedPayload } from '../types/schema';

export const VAULT_VERIFY_SENTINEL = 'OS_VAULT_VERIFIED_V1';
export const DEFAULT_PBKDF2_ITERATIONS = 250_000;

function ensureSubtleCrypto(): SubtleCrypto {
  if (typeof window === 'undefined' || !window.crypto || !window.crypto.subtle) {
    throw new Error('Trình duyệt không hỗ trợ Web Crypto API (yêu cầu HTTPS hoặc localhost).');
  }
  return window.crypto.subtle;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob((b64 || '').trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Generates a cryptographically strong 16-byte random salt encoded as Base64.
 */
export function generateSalt(): string {
  const salt = new Uint8Array(16);
  window.crypto.getRandomValues(salt);
  return uint8ToBase64(salt);
}

/**
 * Derives a non-extractable AES-256-GCM CryptoKey from Master Passphrase + Salt via PBKDF2-SHA256.
 */
export async function deriveVaultKey(
  passphrase: string,
  saltBase64: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const subtle = ensureSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const saltBytes = base64ToUint8(saltBase64);
  const safeIterations = Math.max(100_000, Math.floor(iterations || DEFAULT_PBKDF2_ITERATIONS));

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(saltBytes),
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false, // extractable: false — key cannot be exported from Web Crypto
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a Vault entry payload using AES-256-GCM with a fresh random 12-byte IV per save.
 */
export async function encryptVaultPayload(
  key: CryptoKey,
  data: VaultDecryptedPayload
): Promise<{ iv: string; ciphertext: string }> {
  const subtle = ensureSubtleCrypto();
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);

  const payloadJson = JSON.stringify({
    value: data.value ?? '',
    note: data.note ?? '',
    expiry_date: data.expiry_date ?? '',
    is_pinned: Boolean(data.is_pinned),
  });
  const encoded = new TextEncoder().encode(payloadJson);

  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded
  );

  return {
    iv: uint8ToBase64(iv),
    ciphertext: uint8ToBase64(new Uint8Array(encryptedBuf)),
  };
}

/**
 * Decrypts an AES-256-GCM ciphertext back into { value, note, expiry_date, is_pinned }.
 * Throws an error if the key is incorrect or ciphertext was tampered with.
 */
export async function decryptVaultPayload(
  key: CryptoKey,
  ivBase64: string,
  ciphertextBase64: string
): Promise<VaultDecryptedPayload> {
  const subtle = ensureSubtleCrypto();
  const ivBytes = base64ToUint8(ivBase64);
  const cipherBytes = base64ToUint8(ciphertextBase64);

  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(ivBytes) },
    key,
    toArrayBuffer(cipherBytes)
  );

  const decoded = new TextDecoder().decode(plainBuf);
  const parsed = JSON.parse(decoded) as Partial<VaultDecryptedPayload>;
  return {
    value: typeof parsed.value === 'string' ? parsed.value : '',
    note: typeof parsed.note === 'string' ? parsed.note : '',
    expiry_date: typeof parsed.expiry_date === 'string' ? parsed.expiry_date : '',
    is_pinned: Boolean(parsed.is_pinned),
  };
}

/**
 * Encrypts the fixed verification sentinel string for vault_config storage.
 */
export async function encryptVerificationSentinel(
  key: CryptoKey
): Promise<{ verify_iv: string; verify_ciphertext: string }> {
  const subtle = ensureSubtleCrypto();
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(VAULT_VERIFY_SENTINEL);
  const buf = await subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, encoded);
  return {
    verify_iv: uint8ToBase64(iv),
    verify_ciphertext: uint8ToBase64(new Uint8Array(buf)),
  };
}

/**
 * Verifies that a derived CryptoKey matches the stored verification sentinel.
 */
export async function verifyVaultKey(
  key: CryptoKey,
  verifyIvBase64: string,
  verifyCiphertextBase64: string
): Promise<boolean> {
  try {
    const subtle = ensureSubtleCrypto();
    const ivBytes = base64ToUint8(verifyIvBase64);
    const cipherBytes = base64ToUint8(verifyCiphertextBase64);
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(ivBytes) },
      key,
      toArrayBuffer(cipherBytes)
    );
    const decoded = new TextDecoder().decode(plainBuf);
    return decoded === VAULT_VERIFY_SENTINEL;
  } catch {
    return false;
  }
}

/**
 * Evaluates passphrase strength on a 0..4 monochrome scale.
 */
export function evaluatePassphraseStrength(passphrase: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
} {
  const p = passphrase || '';
  if (p.length === 0) return { score: 0, label: 'Chưa nhập' };
  if (p.length < 8) return { score: 1, label: 'Quá ngắn (cần ≥ 8 ký tự)' };

  let points = 1;
  if (p.length >= 12) points += 1;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) points += 1;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) points += 1;
  else if (/\d/.test(p) || /[^A-Za-z0-9]/.test(p)) points += 0.5;

  const score = Math.min(4, Math.max(1, Math.round(points))) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: 'Yếu',
    2: 'Trung bình',
    3: 'Khá mạnh',
    4: 'Rất mạnh',
  };
  return { score, label: labels[score] };
}

/**
 * Converts a Vietnamese field label into a clean snake_case field_key variable.
 * Recognizes common Vietnamese academic/personal field aliases for ergonomic templates.
 */
export function toFieldKeySlug(label: string): string {
  const stripped = (label || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s_]+/g, ' ')
    .trim();

  if (!stripped) return '';

  const exactAliases: Array<{ pattern: RegExp; key: string }> = [
    { pattern: /^(ho\s+va\s+ten|ho\s+ten|ten\s+day\s+du|full\s*name)$/, key: 'ho_ten' },
    { pattern: /^(mssv|ma\s+so\s+sinh\s+vien|ma\s+sinh\s+vien|student\s*id)$/, key: 'mssv' },
    { pattern: /^(email|email\s+ca\s+nhan|email\s+truong|dia\s+chi\s+email)$/, key: 'email' },
    { pattern: /^(sdt|so\s+dien\s+thoai|dien\s+thoai|phone)$/, key: 'sdt' },
    { pattern: /^(stk|so\s+tai\s+khoan|so\s+tai\s+khoan\s+ngan\s+hang)$/, key: 'so_tai_khoan' },
    { pattern: /^(ma\s+ngan\s+hang|ngan\s+hang|ten\s+ngan\s+hang|bank)$/, key: 'ma_ngan_hang' },
    { pattern: /^(chu\s+tai\s+khoan|ten\s+chu\s+tai\s+khoan)$/, key: 'chu_tai_khoan' },
    { pattern: /^(link\s+github|github|tai\s+khoan\s+github)$/, key: 'github' },
    { pattern: /^(link\s+linkedin|linkedin)$/, key: 'linkedin' },
    { pattern: /^(lop|lop\s+hanh\s+chinh|lop\s+sinh\s+hoat)$/, key: 'lop' },
    { pattern: /^(vai\s+tro|chuc\s+vu|nghe\s+nghiep)$/, key: 'vai_tro' },
    { pattern: /^(cccd|cmnd|so\s+cccd|can\s+cuoc\s+cong\s+dan)$/, key: 'cccd' },
  ];

  for (const alias of exactAliases) {
    if (alias.pattern.test(stripped)) {
      return alias.key;
    }
  }

  return stripped
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
}

/**
 * Strips Vietnamese diacritics and spaces for clean file naming (e.g. "Bùi Gia Minh" -> "BuiGiaMinh").
 */
export function toNoAccentCompact(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '');
}
