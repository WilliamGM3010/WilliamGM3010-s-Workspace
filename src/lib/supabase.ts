import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_BUCKETS = {
  DOCUMENTS: 'os-documents',
  PROOFS: 'os-proofs',
} as const;

export interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
  configured: boolean;
}

export function getSupabaseEnvConfig(): SupabaseEnvConfig {
  const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const isValidUrl = /^https?:\/\/.+/i.test(url);
  return {
    url,
    anonKey,
    configured: Boolean(isValidUrl && anonKey),
  };
}

const envConfig = getSupabaseEnvConfig();

export const supabase: SupabaseClient | null = envConfig.configured
  ? createClient(envConfig.url, envConfig.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

export function isSupabaseEnabled(): boolean {
  return supabase !== null;
}

function sanitizeFileName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `file_${Date.now()}`;
}

/**
 * Uploads a File to Supabase Storage (`os-documents` or `os-proofs`)
 * and returns its publicUrl. Returns null if Supabase is not configured or upload fails.
 * Never used for AI Auditor drafts (Zero Retention policy).
 */
export async function uploadToSupabaseStorage(
  bucket: (typeof SUPABASE_BUCKETS)[keyof typeof SUPABASE_BUCKETS],
  folder: string,
  file: File
): Promise<string | null> {
  if (!supabase) return null;
  try {
    const safeName = sanitizeFileName(file.name);
    const uniquePath = `${folder}/${Date.now()}_${safeName}`;
    const { data, error } = await supabase.storage
      .from(bucket)
      .upload(uniquePath, file, {
        cacheControl: '3600',
        upsert: false,
        contentType: file.type || undefined,
      });

    if (error || !data?.path) {
      console.warn(`[Supabase Storage] Upload to "${bucket}" skipped:`, error?.message);
      return null;
    }

    const { data: pub } = supabase.storage.from(bucket).getPublicUrl(data.path);
    return pub?.publicUrl || null;
  } catch (err) {
    console.warn(`[Supabase Storage] Network error uploading to "${bucket}":`, err);
    return null;
  }
}
