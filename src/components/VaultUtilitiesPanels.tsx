import { useCallback, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileText,
  Pin,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useVault } from '../contexts/VaultContext';
import type { VaultEntryDecrypted, VaultTemplate } from '../types/schema';
import { loadDrlLocal } from '../services/drlStorage';
import { DRL_CATEGORY_META } from '../utils/drlCalculator';
import { toFieldKeySlug } from '../utils/vaultCrypto';

interface UtilityPanelProps {
  onShowToast: (message: string) => void;
}

const VN_BANK_PRESETS: Array<{ code: string; name: string }> = [
  { code: 'MB', name: 'MB Bank' },
  { code: 'VCB', name: 'Vietcombank' },
  { code: 'TCB', name: 'Techcombank' },
  { code: 'ACB', name: 'ACB' },
  { code: 'TPB', name: 'TPBank' },
  { code: 'BIDV', name: 'BIDV' },
  { code: 'VPB', name: 'VPBank' },
  { code: 'VIB', name: 'VIB' },
  { code: 'ICB', name: 'VietinBank' },
  { code: 'SHB', name: 'SHB' },
];

function sanitizeBankCode(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
}

function sanitizeAccountNo(raw: string): string {
  return (raw || '').trim().replace(/[^A-Za-z0-9]/g, '').slice(0, 30);
}

// ============================================================================
// 1. QUICK KIT & SEQUENTIAL COPY
// ============================================================================

export function VaultQuickKitPanel({ onShowToast }: UtilityPanelProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const { decryptedEntries, domains, togglePinEntry, copySecretWithAutoClear } = useVault();
  const [seqIndex, setSeqIndex] = useState(0);
  const [copiedIds, setCopiedIds] = useState<string[]>([]);
  const [showPinPicker, setShowPinPicker] = useState(false);

  const domainNameMap = useMemo(
    () => new Map(domains.map((d) => [d.id, d.name])),
    [domains]
  );

  const validEntries = useMemo(
    () => decryptedEntries.filter((e) => !e.decryption_failed),
    [decryptedEntries]
  );

  const pinnedEntries = useMemo(
    () => validEntries.filter((e) => e.is_pinned),
    [validEntries]
  );

  const effectiveList = useMemo(
    () => (pinnedEntries.length > 0 ? pinnedEntries : validEntries.slice(0, 8)),
    [pinnedEntries, validEntries]
  );

  const safeIndex = effectiveList.length > 0 ? seqIndex % effectiveList.length : 0;
  const nextEntry = effectiveList[safeIndex] || null;

  const handleCopyOne = useCallback(
    async (entry: VaultEntryDecrypted, advanceIndex?: number) => {
      const ok = await copySecretWithAutoClear(entry.value);
      if (!ok) {
        onShowToast('Không thể truy cập clipboard lúc này.');
        return;
      }
      setCopiedIds((prev) => (prev.includes(entry.id) ? prev : [...prev, entry.id]));
      if (advanceIndex !== undefined) {
        setSeqIndex(advanceIndex);
      }
      onShowToast(`Đã sao chép "${entry.label}" — tự xóa bộ nhớ tạm sau 30 giây.`);
    },
    [copySecretWithAutoClear, onShowToast]
  );

  const handleSequentialNext = useCallback(() => {
    if (!nextEntry) return;
    const nextIdx = (safeIndex + 1) % effectiveList.length;
    void handleCopyOne(nextEntry, nextIdx);
  }, [nextEntry, safeIndex, effectiveList.length, handleCopyOne]);

  return (
    <div className="space-y-4">
      <div className="bg-[#111111] border border-white/[0.08] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono text-[11px] uppercase tracking-widest text-[#888888]">
            QUICK KIT · SAO CHÉP TUẦN TỰ (SEQUENTIAL COPY)
          </div>
          <p className="text-xs text-[#A1A1AA]">
            {pinnedEntries.length > 0
              ? `Đang hiển thị ${pinnedEntries.length} trường đã ghim.`
              : 'Chưa ghim trường nào — tạm hiển thị các trường đầu tiên trong Kho.'}{' '}
            Mỗi lần sao chép sẽ tự xóa khỏi clipboard sau 30 giây.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPinPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-lg text-[#FFFFFF] cursor-pointer whitespace-nowrap"
          >
            <Pin className="w-3.5 h-3.5" strokeWidth={1.75} />
            {showPinPicker ? 'Đóng chọn trường' : 'Chọn trường ghim'}
          </button>

          {copiedIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCopiedIds([]);
                setSeqIndex(0);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-[#888888] hover:text-white border border-white/[0.08] rounded-lg cursor-pointer"
              title="Đặt lại lượt sao chép tuần tự"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              Đặt lại
            </button>
          )}

          <button
            type="button"
            disabled={!nextEntry}
            onClick={handleSequentialNext}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            <span>
              {nextEntry
                ? `Sao chép tiếp: ${nextEntry.label}`
                : 'Sao chép trường tiếp theo'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {showPinPicker && (
        <div className="bg-[#111111] border border-white/[0.18] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#FFFFFF]">
              Ghim các trường hay điền biểu mẫu nhất
            </span>
            <button
              type="button"
              onClick={() => setShowPinPicker(false)}
              className="text-[#888888] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
          {validEntries.length === 0 ? (
            <p className="text-xs text-[#888888]">Kho chưa có trường dữ liệu nào.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {validEntries.map((ent) => (
                <button
                  key={ent.id}
                  type="button"
                  onClick={() => void togglePinEntry(ent.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs transition-colors cursor-pointer ${
                    ent.is_pinned
                      ? 'bg-[#0099FF] text-white border-white/[0.18]'
                      : 'bg-[#161616] text-[#FFFFFF] border-white/[0.08] hover:border-white/[0.24]'
                  }`}
                >
                  <Pin className="w-3 h-3" strokeWidth={1.75} />
                  <span>{ent.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {effectiveList.length === 0 ? (
        <div className="bg-[#111111] border border-white/[0.08] rounded-xl p-8 text-center text-xs text-[#888888]">
          Thêm thông tin trong tab <strong>Kho dữ liệu</strong> rồi ghim vào Quick Kit để điền nhanh biểu mẫu.
        </div>
      ) : (
        <div className="bg-[#111111] border border-white/[0.08] rounded-xl overflow-hidden divide-y divide-white/[0.06]">
          {effectiveList.map((entry, idx) => {
            const isNext = idx === safeIndex;
            const isDone = copiedIds.includes(entry.id);
            return (
              <div
                key={entry.id}
                className={`px-5 py-3.5 flex items-center justify-between gap-4 transition-colors ${
                  isNext ? 'bg-[#161616]' : 'bg-[#111111]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 border ${
                      isDone
                        ? 'bg-[#0099FF] text-white border-white/[0.18]'
                        : isNext
                          ? 'bg-[#111111] text-[#FFFFFF] border-white/[0.18]'
                          : 'bg-[#161616] text-[#888888] border-white/[0.08]'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" strokeWidth={2} /> : idx + 1}
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#FFFFFF]">{entry.label}</span>
                      <span className="font-mono text-[10px] text-[#888888]">
                        {domainNameMap.get(entry.domain_id) || ''}
                      </span>
                      {isNext && (
                        <span className="font-mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#0099FF] text-white">
                          Tiếp theo
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-xs text-[#A1A1AA] truncate mt-0.5">
                      {entry.is_sensitive ? '••••••••••••' : entry.value}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void handleCopyOne(entry, (idx + 1) % effectiveList.length)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] hover:bg-white/[0.12] hover:text-white rounded-md transition-colors cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Sao chép
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. TEMPLATE ENGINE (Synced with vault_templates)
// ============================================================================

export function VaultTemplateEnginePanel({ onShowToast }: UtilityPanelProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const {
    templates,
    fieldValuesMap,
    decryptedEntries,
    saveTemplate,
    deleteTemplate,
    copySecretWithAutoClear,
  } = useVault();

  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id || '');
  const [editing, setEditing] = useState<{
    id?: string;
    title: string;
    category: string;
    body: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const activeTemplate = useMemo<VaultTemplate | null>(
    () => templates.find((t) => t.id === selectedId) || templates[0] || null,
    [templates, selectedId]
  );

  const availableKeys = useMemo(() => {
    const keys = new Set<string>(Object.keys(fieldValuesMap));
    decryptedEntries.forEach((e) => {
      const k = e.field_key || toFieldKeySlug(e.label);
      if (k) keys.add(k);
    });
    return Array.from(keys);
  }, [fieldValuesMap, decryptedEntries]);

  const currentBody = editing ? editing.body : activeTemplate?.body || '';

  const previewTokens = useMemo(() => {
    const parts: Array<{ type: 'text' | 'filled' | 'missing'; text: string; keyName?: string }> = [];
    const regex = /\{\{([a-zA-Z0-9_]+)\}\}/g;
    let lastIdx = 0;
    let match: RegExpExecArray | null = regex.exec(currentBody);
    while (match !== null) {
      if (match.index > lastIdx) {
        parts.push({ type: 'text', text: currentBody.slice(lastIdx, match.index) });
      }
      const keyName = match[1];
      const resolved = fieldValuesMap[keyName];
      if (resolved) {
        parts.push({ type: 'filled', text: resolved, keyName });
      } else {
        parts.push({ type: 'missing', text: `{{${keyName}}}`, keyName });
      }
      lastIdx = match.index + match[0].length;
      match = regex.exec(currentBody);
    }
    if (lastIdx < currentBody.length) {
      parts.push({ type: 'text', text: currentBody.slice(lastIdx) });
    }
    return parts;
  }, [currentBody, fieldValuesMap]);

  const renderedPlainText = useMemo(
    () => previewTokens.map((p) => p.text).join(''),
    [previewTokens]
  );

  const missingKeys = useMemo(
    () =>
      Array.from(
        new Set(
          previewTokens
            .filter((p) => p.type === 'missing' && p.keyName)
            .map((p) => p.keyName as string)
        )
      ),
    [previewTokens]
  );

  const handleSaveTemplate = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!editing || !editing.title.trim()) return;
      setSaving(true);
      try {
        const res = await saveTemplate(editing);
        if (res.error) {
          onShowToast(`Lỗi lưu mẫu: ${res.error}`);
        } else {
          setEditing(null);
          onShowToast(`Đã lưu mẫu "${editing.title}".`);
        }
      } finally {
        setSaving(false);
      }
    },
    [editing, saveTemplate, onShowToast]
  );

  const handleCopyRendered = useCallback(async () => {
    if (!renderedPlainText.trim()) return;
    const ok = await copySecretWithAutoClear(renderedPlainText);
    if (ok) {
      onShowToast('Đã sao chép văn bản hoàn chỉnh — tự xóa bộ nhớ tạm sau 30 giây.');
    }
  }, [renderedPlainText, copySecretWithAutoClear, onShowToast]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Template List */}
      <div className="lg:col-span-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-widest text-[#888888]">
            MẪU VĂN BẢN ({templates.length})
          </span>
          <button
            type="button"
            onClick={() =>
              setEditing({
                title: '',
                category: 'Email',
                body: 'Kính gửi,\n\nEm là {{ho_ten}} ({{mssv}}).\n',
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#0099FF] text-white rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            Tạo mẫu
          </button>
        </div>

        <div className="bg-[#111111] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06] overflow-hidden">
          {templates.map((tpl) => {
            const isSelected = !editing && activeTemplate?.id === tpl.id;
            return (
              <div
                key={tpl.id}
                className={`px-4 py-3 flex items-center justify-between gap-2 transition-colors ${
                  isSelected ? 'bg-[#0099FF] text-white' : 'hover:bg-white/[0.06] text-[#FFFFFF]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setSelectedId(tpl.id);
                  }}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="text-xs font-semibold truncate">{tpl.title}</div>
                  <div
                    className={`font-mono text-[10px] mt-0.5 ${
                      isSelected ? 'text-white/70' : 'text-[#888888]'
                    }`}
                  >
                    {tpl.category}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void deleteTemplate(tpl.id);
                    onShowToast(`Đã xóa mẫu "${tpl.title}".`);
                  }}
                  aria-label={`Xóa mẫu ${tpl.title}`}
                  className={`p-1 rounded cursor-pointer ${
                    isSelected
                      ? 'text-white/70 hover:text-white'
                      : 'text-[#888888] hover:text-red-400'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Editor & Live Preview */}
      <div className="lg:col-span-8 space-y-4">
        {editing ? (
          <form
            onSubmit={handleSaveTemplate}
            className="bg-[#111111] border border-white/[0.18] rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
              <span className="text-xs font-bold text-[#FFFFFF]">
                {editing.id ? 'Chỉnh sửa mẫu' : 'Tạo mẫu văn bản mới'}
              </span>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-[#888888] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#888888] mb-1">
                  Tên mẫu *
                </label>
                <input
                  type="text"
                  required
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="VD: Email xin thực tập"
                  className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#888888] mb-1">
                  Phân loại
                </label>
                <input
                  type="text"
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                  placeholder="Email / Bio / Nộp bài"
                  className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
                />
              </div>
            </div>

            {/* Quick Variable Insert Chips */}
            <div className="space-y-1.5">
              <div className="text-[11px] text-[#888888]">
                Chèn nhanh biến từ Vault (bấm để thêm vào cuối nội dung):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableKeys.length === 0 ? (
                  <span className="text-[11px] text-[#888888]">
                    Chưa có mã biến — hãy thêm trường trong Kho dữ liệu.
                  </span>
                ) : (
                  availableKeys.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        setEditing((prev) =>
                          prev ? { ...prev, body: `${prev.body}{{${k}}}` } : prev
                        )
                      }
                      className="font-mono text-[11px] px-2 py-0.5 rounded border border-white/[0.08] bg-[#161616] hover:border-white/[0.24] text-[#FFFFFF] cursor-pointer"
                    >
                      {`{{${k}}}`}
                    </button>
                  ))
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#888888] mb-1">
                Nội dung mẫu (dùng cú pháp {`{{field_key}}`})
              </label>
              <textarea
                rows={7}
                required
                value={editing.body}
                onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono leading-relaxed bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-1.5 text-xs text-[#888888] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Đang lưu...' : 'Lưu mẫu'}
              </button>
            </div>
          </form>
        ) : activeTemplate ? (
          <div className="bg-[#111111] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#FFFFFF]">{activeTemplate.title}</h3>
                <p className="text-[11px] text-[#888888]">
                  Xem trước trực tiếp trên RAM — tự thay thế mọi biến {`{{field_key}}`} từ Vault
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setEditing({
                      id: activeTemplate.id,
                      title: activeTemplate.title,
                      category: activeTemplate.category,
                      body: activeTemplate.body,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-[#111111] border border-white/[0.08] hover:border-white/[0.24] rounded-md text-[#FFFFFF] cursor-pointer"
                >
                  Sửa mẫu
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyRendered()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-md cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Sao chép kết quả 1 chạm
                </button>
              </div>
            </div>

            {missingKeys.length > 0 && (
              <div className="px-3.5 py-2.5 rounded-lg border border-dashed border-red-500/50 bg-red-500/10 text-xs text-red-400">
                Chưa có dữ liệu trong Vault cho biến:{' '}
                <span className="font-mono font-semibold">
                  {missingKeys.map((k) => `{{${k}}}`).join(', ')}
                </span>
                . Hãy thêm các trường này trong tab Kho dữ liệu để tự điền.
              </div>
            )}

            <div className="p-4 rounded-lg bg-[#161616] border border-white/[0.08] text-xs leading-relaxed whitespace-pre-wrap text-[#FFFFFF]">
              {previewTokens.map((tok, i) => {
                if (tok.type === 'missing') {
                  return (
                    <span
                      key={i}
                      className="font-mono text-[11px] px-1 py-0.5 rounded border border-dashed border-red-500/50 bg-[#111111] text-red-400"
                      title="Thiếu dữ liệu trong Vault"
                    >
                      {tok.text}
                    </span>
                  );
                }
                if (tok.type === 'filled') {
                  return (
                    <span key={i} className="font-semibold text-[#FFFFFF] underline decoration-[#D4D4D8]">
                      {tok.text}
                    </span>
                  );
                }
                return <span key={i}>{tok.text}</span>;
              })}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ============================================================================
// 3. VIETQR & PUBLIC DIGITAL BUSINESS CARD
// ============================================================================

export function VaultShareVietQrPanel({ onShowToast }: UtilityPanelProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const { fieldValuesMap, decryptedEntries, copySecretWithAutoClear } = useVault();

  const [bankCode, setBankCode] = useState<string>(
    () => sanitizeBankCode(fieldValuesMap.ma_ngan_hang || 'MB') || 'MB'
  );
  const [accountNo, setAccountNo] = useState<string>(
    () => sanitizeAccountNo(fieldValuesMap.so_tai_khoan || '')
  );
  const [accountName, setAccountName] = useState<string>(
    () => (fieldValuesMap.chu_tai_khoan || fieldValuesMap.ho_ten || '').trim()
  );
  const [amount, setAmount] = useState<string>('');
  const [transferMemo, setTransferMemo] = useState<string>('');

  // Public card selected entry IDs (default non-sensitive entries)
  const publicCandidates = useMemo(
    () => decryptedEntries.filter((e) => !e.decryption_failed && e.value.trim().length > 0),
    [decryptedEntries]
  );

  const [selectedCardIds, setSelectedCardIds] = useState<string[]>(() =>
    publicCandidates.filter((e) => !e.is_sensitive).slice(0, 6).map((e) => e.id)
  );

  const safeBank = sanitizeBankCode(bankCode);
  const safeAcc = sanitizeAccountNo(accountNo);
  const safeAmount = amount.replace(/[^0-9]/g, '');

  const vietQrUrl = useMemo(() => {
    if (!safeBank || safeAcc.length < 4) return '';
    const params = new URLSearchParams();
    if (safeAmount) params.set('amount', safeAmount);
    if (transferMemo.trim()) params.set('addInfo', transferMemo.trim());
    if (accountName.trim()) params.set('accountName', accountName.trim());
    const qs = params.toString();
    return `https://img.vietqr.io/image/${encodeURIComponent(safeBank)}-${encodeURIComponent(safeAcc)}-compact2.png${qs ? `?${qs}` : ''}`;
  }, [safeBank, safeAcc, safeAmount, transferMemo, accountName]);

  const cardText = useMemo(() => {
    const chosen = publicCandidates.filter((e) => selectedCardIds.includes(e.id));
    if (chosen.length === 0) return '';
    return chosen.map((e) => `${e.label}: ${e.value}`).join('\n');
  }, [publicCandidates, selectedCardIds]);

  const handleDownloadQr = useCallback(async () => {
    if (!vietQrUrl) return;
    try {
      const resp = await fetch(vietQrUrl);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VietQR_${safeBank}_${safeAcc}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onShowToast('Đã tải ảnh mã VietQR.');
    } catch {
      onShowToast('Trình duyệt chặn tải chéo — hãy nhấp chuột phải vào ảnh QR để lưu.');
    }
  }, [vietQrUrl, safeBank, safeAcc, onShowToast]);

  const handleCopyBankInfo = useCallback(async () => {
    if (!safeAcc) return;
    const text = [
      `Ngân hàng: ${safeBank}`,
      `Số tài khoản: ${safeAcc}`,
      accountName.trim() ? `Chủ tài khoản: ${accountName.trim()}` : '',
      safeAmount ? `Số tiền: ${Number(safeAmount).toLocaleString('vi-VN')} VNĐ` : '',
      transferMemo.trim() ? `Nội dung: ${transferMemo.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await copySecretWithAutoClear(text);
    if (ok) {
      onShowToast('Đã sao chép STK & Ngân hàng — tự xóa bộ nhớ tạm sau 30 giây.');
    }
  }, [safeBank, safeAcc, accountName, safeAmount, transferMemo, copySecretWithAutoClear, onShowToast]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Instant VietQR */}
      <div className="lg:col-span-7 bg-[#111111] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#FFFFFF]" strokeWidth={1.75} />
            <h3 className="text-sm font-bold text-[#FFFFFF]">Tạo mã VietQR tức thì</h3>
          </div>
          <span className="font-mono text-[10px] text-[#888888]">
            Tự nhận diện ma_ngan_hang · so_tai_khoan
          </span>
        </div>

        {/* Quick VN Bank Presets */}
        <div className="flex flex-wrap gap-1.5">
          {VN_BANK_PRESETS.map((b) => (
            <button
              key={b.code}
              type="button"
              onClick={() => setBankCode(b.code)}
              className={`px-2.5 py-1 rounded-full border font-mono text-[11px] transition-colors cursor-pointer ${
                safeBank === b.code
                  ? 'bg-[#0099FF] text-white border-white/[0.18]'
                  : 'bg-[#161616] text-[#FFFFFF] border-white/[0.08] hover:border-white/[0.24]'
              }`}
              title={b.name}
            >
              {b.code}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#888888] mb-1">
              Mã ngân hàng *
            </label>
            <input
              type="text"
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              placeholder="MB, VCB, TCB, ACB..."
              className="w-full px-3 py-2 text-xs font-mono bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#888888] mb-1">
              Số tài khoản *
            </label>
            <input
              type="text"
              value={accountNo}
              onChange={(e) => setAccountNo(e.target.value)}
              placeholder="Nhập số tài khoản..."
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#888888] mb-1">
              Chủ tài khoản
            </label>
            <input
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="NGUYEN VAN A"
              className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#888888] mb-1">
              Số tiền (VNĐ — tùy chọn)
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="VD: 150000"
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#888888] mb-1">
              Nội dung chuyển khoản (tùy chọn)
            </label>
            <input
              type="text"
              value={transferMemo}
              onChange={(e) => setTransferMemo(e.target.value)}
              placeholder="VD: Thanh toan quy lop HK1"
              className="w-full px-3 py-2 text-xs bg-[#161616] border border-white/[0.08] focus:border-[#0099FF]/60 focus:bg-[#1C1C1C] rounded-md focus:outline-none"
            />
          </div>
        </div>

        {vietQrUrl ? (
          <div className="border-t border-white/[0.08] pt-4 flex flex-col sm:flex-row items-center gap-5">
            <div className="p-2.5 bg-[#111111] border border-white/[0.08] rounded-xl shrink-0">
              <img
                src={vietQrUrl}
                alt={`Mã VietQR ${safeBank} ${safeAcc}`}
                className="w-48 h-auto object-contain"
              />
            </div>
            <div className="space-y-3 flex-1 w-full">
              <div className="space-y-1 text-xs">
                <div className="font-mono font-bold text-[#FFFFFF]">
                  {safeBank} · {safeAcc}
                </div>
                {accountName && <div className="text-[#A1A1AA]">{accountName}</div>}
                {safeAmount && (
                  <div className="font-mono tabular-nums font-semibold text-[#FFFFFF]">
                    {Number(safeAmount).toLocaleString('vi-VN')} VNĐ
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadQr()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Tải ảnh QR
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyBankInfo()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#111111] border border-white/[0.18] text-[#FFFFFF] hover:bg-white/[0.12] hover:text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Sao chép STK + Ngân hàng
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-lg bg-[#161616] border border-white/[0.08] text-xs text-[#888888]">
            Nhập <strong>Mã ngân hàng</strong> và <strong>Số tài khoản</strong> (hoặc lưu vào miền <em>Tài chính &amp; Ngân hàng</em> với mã biến <span className="font-mono">ma_ngan_hang</span>, <span className="font-mono">so_tai_khoan</span>) để tạo ảnh VietQR ngay lập tức.
          </div>
        )}
      </div>

      {/* Right: Public Digital Business Card */}
      <div className="lg:col-span-5 bg-[#111111] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="border-b border-white/[0.08] pb-3">
          <h3 className="text-sm font-bold text-[#FFFFFF]">Danh thiếp số (Public Card)</h3>
          <p className="text-[11px] text-[#888888] mt-0.5">
            Chọn các trường không nhạy cảm để ghép nhanh danh thiếp gửi qua tin nhắn.
          </p>
        </div>

        <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
          {publicCandidates.length === 0 ? (
            <p className="text-xs text-[#888888]">Chưa có trường dữ liệu nào trong Vault.</p>
          ) : (
            publicCandidates.map((ent) => {
              const checked = selectedCardIds.includes(ent.id);
              return (
                <label
                  key={ent.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md hover:bg-white/[0.06] text-xs cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedCardIds((prev) => [...prev, ent.id]);
                        } else {
                          setSelectedCardIds((prev) => prev.filter((id) => id !== ent.id));
                        }
                      }}
                      className="accent-[#0099FF]"
                    />
                    <span className="font-medium text-[#FFFFFF] truncate">{ent.label}</span>
                  </span>
                  {ent.is_sensitive && (
                    <span className="font-mono text-[10px] text-[#888888] shrink-0">Nhạy cảm</span>
                  )}
                </label>
              );
            })
          )}
        </div>

        <div className="p-3.5 rounded-lg bg-[#161616] border border-white/[0.08] text-xs font-mono whitespace-pre-wrap text-[#FFFFFF] min-h-[96px]">
          {cardText || 'Chọn ít nhất 1 trường ở trên để tạo danh thiếp.'}
        </div>

        <button
          type="button"
          disabled={!cardText}
          onClick={() => {
            void copySecretWithAutoClear(cardText).then((ok) => {
              if (ok) {
                onShowToast('Đã sao chép Danh thiếp số — tự xóa bộ nhớ tạm sau 30 giây.');
              }
            });
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg cursor-pointer disabled:opacity-40"
        >
          <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
          Sao chép danh thiếp
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// 4. CV / PROFILE BUILDER (With ĐRL 1.1 / 5.1 / 5.2 Highlights & A4 Print)
// ============================================================================

export function VaultCvBuilderPanel({ onShowToast }: UtilityPanelProps) {
  // === 100% React Hooks unconditionally declared at top ===
  const { domains, decryptedEntries, fieldValuesMap, copySecretWithAutoClear } = useVault();
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>(() =>
    domains
      .filter((d) => !/tài chính|ngân hàng|định danh/i.test(d.name))
      .map((d) => d.id)
  );
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [includeDrlHighlights, setIncludeDrlHighlights] = useState(true);

  const drlHighlights = useMemo(() => {
    const drl = loadDrlLocal();
    return drl.activities.filter(
      (a) =>
        !a.is_violation &&
        (a.category_code === '1.1' ||
          a.category_code === '5.1' ||
          a.category_code === '5.2')
    );
  }, []);

  const includedSections = useMemo(() => {
    return domains
      .filter((d) => selectedDomainIds.includes(d.id))
      .map((dom) => ({
        domain: dom,
        entries: decryptedEntries.filter(
          (e) =>
            e.domain_id === dom.id &&
            !e.decryption_failed &&
            e.value.trim().length > 0 &&
            (includeSensitive || !e.is_sensitive)
        ),
      }))
      .filter((sec) => sec.entries.length > 0);
  }, [domains, selectedDomainIds, decryptedEntries, includeSensitive]);

  const fullName = fieldValuesMap.ho_ten || 'Hồ sơ Năng lực Cá nhân';
  const roleLine = fieldValuesMap.vai_tro || fieldValuesMap.lop || 'Sinh viên · Academic & Work OS';
  const contactStrip = [
    fieldValuesMap.email,
    fieldValuesMap.sdt,
    fieldValuesMap.github,
    fieldValuesMap.linkedin,
  ].filter(Boolean);

  const markdownExport = useMemo(() => {
    const lines: string[] = [`# ${fullName}`, `**${roleLine}**`];
    if (contactStrip.length > 0) {
      lines.push(contactStrip.join(' | '));
    }
    lines.push('');

    includedSections.forEach((sec) => {
      lines.push(`## ${sec.domain.name}`);
      sec.entries.forEach((e) => {
        lines.push(`- **${e.label}:** ${e.value}${e.note ? ` *(${e.note})*` : ''}`);
      });
      lines.push('');
    });

    if (includeDrlHighlights && drlHighlights.length > 0) {
      lines.push('## Thành tích Nổi bật (Học thuật · Lãnh đạo · Khen thưởng)');
      drlHighlights.forEach((act) => {
        const meta = DRL_CATEGORY_META[act.category_code];
        lines.push(
          `- **[${meta.shortTitle}]** ${act.title}${act.organizer ? ` — ${act.organizer}` : ''}${act.activity_date ? ` (${act.activity_date})` : ''}`
        );
      });
    }
    return lines.join('\n');
  }, [fullName, roleLine, contactStrip, includedSections, includeDrlHighlights, drlHighlights]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Configuration Controls (Hidden on Print) */}
      <div className="lg:col-span-4 space-y-4 print:hidden">
        <div className="bg-[#111111] border border-white/[0.08] rounded-xl p-5 space-y-4">
          <div className="border-b border-white/[0.08] pb-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#FFFFFF]">
              Cấu hình Lý lịch trích ngang
            </h3>
            <p className="text-[11px] text-[#888888] mt-0.5">
              Dựng cục bộ trên RAM từ Vault &amp; ĐRL Tracker.
            </p>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-medium text-[#888888]">Chọn miền thông tin:</div>
            {domains.map((dom) => {
              const checked = selectedDomainIds.includes(dom.id);
              return (
                <label
                  key={dom.id}
                  className="flex items-center gap-2 text-xs text-[#FFFFFF] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedDomainIds((prev) => [...prev, dom.id]);
                      } else {
                        setSelectedDomainIds((prev) => prev.filter((id) => id !== dom.id));
                      }
                    }}
                    className="accent-[#0099FF]"
                  />
                  <span>{dom.name}</span>
                </label>
              );
            })}
          </div>

          <div className="border-t border-white/[0.08] pt-3 space-y-2.5">
            <label className="flex items-start gap-2 text-xs text-[#FFFFFF] cursor-pointer">
              <input
                type="checkbox"
                checked={includeDrlHighlights}
                onChange={(e) => setIncludeDrlHighlights(e.target.checked)}
                className="accent-[#0099FF] mt-0.5"
              />
              <span>
                <strong>Đính kèm thành tích nổi bật từ ĐRL Tracker</strong>
                <span className="block text-[11px] text-[#888888]">
                  Tự lọc Mục 1.1, 5.1, 5.2 ({drlHighlights.length} mục đã lưu).
                </span>
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-[#888888] cursor-pointer">
              <input
                type="checkbox"
                checked={includeSensitive}
                onChange={(e) => setIncludeSensitive(e.target.checked)}
                className="accent-[#0099FF]"
              />
              <span>Bao gồm cả trường đánh dấu nhạy cảm</span>
            </label>
          </div>

          <div className="border-t border-white/[0.08] pt-3 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0099FF] hover:bg-[#0088EE] text-white rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" strokeWidth={1.75} />
              In / Lưu PDF (A4)
            </button>

            <button
              type="button"
              onClick={() => {
                void copySecretWithAutoClear(markdownExport).then((ok) => {
                  if (ok) {
                    onShowToast('Đã sao chép CV định dạng Markdown — tự xóa bộ nhớ tạm sau 30 giây.');
                  }
                });
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#111111] border border-white/[0.18] text-[#FFFFFF] hover:bg-white/[0.12] hover:text-white rounded-lg transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" strokeWidth={1.75} />
              Sao chép Markdown
            </button>
          </div>
        </div>
      </div>

      {/* Right: Crisp Monochrome A4 Profile Sheet */}
      <div className="lg:col-span-8">
        <article
          id="vault-cv-print-sheet"
          className="bg-white border border-[#111111] rounded-xl p-8 sm:p-10 space-y-6 text-[#111111] print:border-0 print:rounded-none print:p-0"
        >
          {/* CV Header */}
          <header className="border-b-[1.5px] border-[#111111] pb-5 space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111]">
              {fullName}
            </h2>
            <div className="text-sm font-light text-[#52525B]">{roleLine}</div>
            {contactStrip.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#71717A] pt-1">
                {contactStrip.map((c, idx) => (
                  <span key={idx}>{c}</span>
                ))}
              </div>
            )}
          </header>

          {/* Vault Domain Sections */}
          {includedSections.length === 0 && (!includeDrlHighlights || drlHighlights.length === 0) ? (
            <p className="text-xs text-[#71717A]">
              Chưa có trường dữ liệu nào được chọn. Hãy thêm thông tin vào Vault hoặc bật Đính kèm thành tích ĐRL.
            </p>
          ) : (
            <div className="space-y-6">
              {includedSections.map((sec) => (
                <section key={sec.domain.id} className="space-y-2.5">
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#111111] border-b border-[#E4E4E7] pb-1">
                    {sec.domain.name}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                    {sec.entries.map((ent) => (
                      <div key={ent.id} className="text-xs">
                        <span className="text-[#71717A]">{ent.label}: </span>
                        <span className="font-medium text-[#111111] break-words">
                          {ent.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              ))}

              {/* ĐRL Highlights Section */}
              {includeDrlHighlights && drlHighlights.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#111111] border-b border-[#E4E4E7] pb-1">
                    Thành tích Học thuật · Lãnh đạo · Khen thưởng (ĐRL)
                  </h3>
                  <ul className="space-y-2">
                    {drlHighlights.map((act) => (
                      <li
                        key={act.id}
                        className="flex items-start justify-between gap-4 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold text-[#111111]">{act.title}</div>
                          <div className="text-[11px] text-[#71717A]">
                            {DRL_CATEGORY_META[act.category_code].shortTitle}
                            {act.organizer ? ` · ${act.organizer}` : ''}
                          </div>
                        </div>
                        {act.activity_date && (
                          <span className="font-mono text-[11px] tabular-nums text-[#71717A] shrink-0">
                            {act.activity_date}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
