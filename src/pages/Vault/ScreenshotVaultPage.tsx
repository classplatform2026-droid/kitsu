import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ExternalLink,
  FileImage,
  FolderSearch,
  Image as ImageIcon,
  Loader2,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type { VaultCategory, VaultItem, VaultScanStats } from '../../types/kitsu';

const CATEGORY_TABS: Array<{ id: VaultCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'receipt', label: 'Receipts & Bills' },
  { id: 'routine', label: 'Routines' },
  { id: 'screenshot', label: 'Screenshots' },
  { id: 'document', label: 'Documents' },
  { id: 'note', label: 'Notes' },
];

const DATE_FILTERS: Array<{ id: 'all' | 'today' | '7d' | '30d'; label: string }> = [
  { id: 'all', label: 'All Dates' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
];

const SAMPLE_QUERIES = [
  'গত সপ্তাহের বিদ্যুৎ বিল',
  'ক্লাস রুটিন',
  'bKash রশিদ',
  'আজকের স্ক্রিনশট',
];

const CATEGORY_LABELS: Record<VaultCategory, string> = {
  receipt: 'Receipt / Bill',
  routine: 'Routine',
  screenshot: 'Screenshot',
  document: 'Document',
  note: 'Note',
  other: 'Image',
};

const TAGGED_BY_LABELS: Record<VaultItem['tagged_by'], string> = {
  local: 'Local Classifier',
  ocr: 'Local OCR',
  gemini_vision: 'AI Vision',
  manual: 'Edited',
};

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDisplayDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });
}

function isSafeVaultImageUrl(url: string | undefined): url is string {
  return typeof url === 'string' && url.startsWith('/api/vault/items/');
}

function VaultThumbnail({
  item,
  className = '',
  contain = false,
}: {
  item: VaultItem;
  className?: string;
  contain?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [item.id, item.image_url]);

  if (failed || !isSafeVaultImageUrl(item.image_url) || item.file_exists === false) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 bg-[#111318] px-3 text-center text-[#8F9BAD] ${className}`}
      >
        <FileImage className="h-6 w-6 text-[#5BA2FF]/60" />
        <span className="max-w-full truncate text-[11px]">{item.file_name}</span>
      </div>
    );
  }

  return (
    <img
      src={item.image_url}
      alt={item.title || item.file_name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${contain ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
}

export function ScreenshotVaultPage() {
  const { settings, updateAppSettings } = useKitsu();

  const [items, setItems] = useState<VaultItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [scanStats, setScanStats] = useState<VaultScanStats | null>(null);
  const [dateRangeLabel, setDateRangeLabel] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<VaultCategory | 'all'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');

  const [isLoading, setIsLoading] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [aiTaggingId, setAiTaggingId] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Lightbox / Detail editor state
  const [selectedItem, setSelectedItem] = useState<VaultItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<VaultCategory>('screenshot');
  const [editMerchant, setEditMerchant] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDocDate, setEditDocDate] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showWatchedFolders, setShowWatchedFolders] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const autoScanEnabled = settings.vault_auto_scan_enabled !== false;
  const aiTaggingEnabled = settings.vault_ai_tagging_enabled !== false;

  const loadVaultItems = useCallback(
    async (opts?: {
      q?: string;
      category?: VaultCategory | 'all';
      dateFilter?: 'all' | 'today' | '7d' | '30d';
    }) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const q = opts?.q !== undefined ? opts.q : appliedQuery;
        const category = opts?.category !== undefined ? opts.category : categoryFilter;
        const df = opts?.dateFilter !== undefined ? opts.dateFilter : dateFilter;
        const res = await api.listVaultItems({
          q: q.trim() || undefined,
          category,
          dateFilter: df,
          limit: 60,
        });
        setItems(res.items || []);
        setTotalCount(typeof res.totalCount === 'number' ? res.totalCount : res.items.length);
        setDateRangeLabel(res.dateRangeLabel || null);
        if (res.stats) setScanStats(res.stats);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load Photo Vault.');
      } finally {
        setIsLoading(false);
      }
    },
    [appliedQuery, categoryFilter, dateFilter]
  );

  useEffect(() => {
    void loadVaultItems();
  }, [loadVaultItems]);

  useEffect(() => {
    if (!statusMsg) return;
    const timer = window.setTimeout(() => setStatusMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusMsg]);

  const openInspector = (item: VaultItem) => {
    setSelectedItem(item);
    setEditTitle(item.title || '');
    setEditCategory(item.category);
    setEditMerchant(item.merchant_or_entity || '');
    setEditAmount(item.amount_text || '');
    setEditDocDate(item.document_date || '');
    setEditTags((item.tags || []).join(', '));
    setEditSummary(item.summary || '');
    setConfirmDeleteId(null);
  };

  const handleScanFolders = async () => {
    if (isScanning) return;
    setIsScanning(true);
    setErrorMsg(null);
    try {
      const res = await api.scanVaultFolders({
        runAiTagging: aiTaggingEnabled,
        runLocalOcr: true,
        maxAiTags: 3,
      });
      setScanStats(res.stats);
      setStatusMsg(
        `Scanned ${res.stats.scannedFiles} files · ${res.stats.newlyIndexed} newly indexed${res.stats.aiTagged > 0 ? ` · ${res.stats.aiTagged} AI tagged` : ''}.`
      );
      await loadVaultItems();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Folder scan failed.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleImageFileUpload = async (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Only PNG, JPEG, or WebP images are supported in the Vault.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg('Image is too large (max 8 MB).');
      return;
    }

    setIsUploading(true);
    setErrorMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const imageBase64 = btoa(binary);
      const res = await api.uploadVaultImage({
        imageBase64,
        mimeType: file.type,
        originalName: file.name,
        runAiTagging: aiTaggingEnabled,
      });
      setStatusMsg(`Added "${res.item.title}" to Photo Vault.`);
      await loadVaultItems();
      openInspector(res.item);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload image to Vault.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput.trim());
  };

  const handleRunAiTag = async (item: VaultItem) => {
    setAiTaggingId(item.id);
    setErrorMsg(null);
    try {
      const res = await api.tagVaultItemAi(item.id);
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      if (selectedItem?.id === item.id) {
        openInspector(res.item);
      }
      setStatusMsg(`AI Vision updated tags for "${res.item.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI tagging failed.');
    } finally {
      setAiTaggingId(null);
    }
  };

  const handleTogglePin = async (item: VaultItem) => {
    const nextPinned = item.is_pinned !== 1;
    try {
      const res = await api.updateVaultItem(item.id, { is_pinned: nextPinned });
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      if (selectedItem?.id === item.id) {
        setSelectedItem(res.item);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update pin status.');
    }
  };

  const handleSaveInspector = async () => {
    if (!selectedItem) return;
    setIsSavingEdit(true);
    setErrorMsg(null);
    try {
      const parsedTags = editTags
        .split(/[,|\n]/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await api.updateVaultItem(selectedItem.id, {
        title: editTitle.trim() || selectedItem.file_name,
        category: editCategory,
        merchant_or_entity: editMerchant.trim(),
        amount_text: editAmount.trim(),
        document_date: editDocDate.trim() || null,
        tags: parsedTags,
        summary: editSummary.trim(),
      });
      setItems((prev) => prev.map((it) => (it.id === selectedItem.id ? res.item : it)));
      setSelectedItem(res.item);
      setStatusMsg('Vault item details saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    setErrorMsg(null);
    try {
      await api.deleteVaultItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
      setTotalCount((c) => Math.max(0, c - 1));
      if (selectedItem?.id === id) setSelectedItem(null);
      setConfirmDeleteId(null);
      setStatusMsg('Removed item from Photo Vault.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete item.');
    }
  };

  const handleOpenInOs = async (id: string) => {
    setErrorMsg(null);
    try {
      await api.openVaultItemInOs(id);
      setStatusMsg('Opened image on your PC.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open file on OS.');
    }
  };

  return (
    <div
      className={`space-y-5 rounded-xl transition-colors ${
        isDraggingFile ? 'ring-2 ring-[#368BFF]/70 bg-[#223552]/10 p-2 -m-2' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingFile(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) void handleImageFileUpload(dropped);
      }}
    >
      {/* Header Panel */}
      <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[#5BA2FF] shrink-0" />
              <h1 className="font-display text-lg font-semibold text-[#E8F0FF]">
                Smart Screenshot &amp; Receipt Vault
              </h1>
            </div>
            <p className="text-xs text-[#929DAD] max-w-2xl">
              Automatically indexes PC screenshots, utility bills, class routines, and receipts — ask in Bangla, Banglish, or English to pull them right up.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageFileUpload(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5BA2FF]" />
              ) : (
                <Upload className="h-3.5 w-3.5 text-[#5BA2FF]" />
              )}
              <span>{isUploading ? 'Uploading...' : 'Upload Image'}</span>
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={() => void handleScanFolders()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isScanning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{isScanning ? 'Scanning...' : 'Scan PC Folders'}</span>
            </button>
          </div>
        </div>

        {/* Search Form */}
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:min-w-[220px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8F9BAD]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder='Search e.g. "গত সপ্তাহের বিদ্যুৎ বিল", "class routine", "bKash 1200"...'
              className="w-full rounded-lg border border-[#2C3340] bg-[#111318] py-2 pl-9 pr-8 text-xs text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
            />
            {(searchInput || appliedQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedQuery('');
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="rounded-lg border border-[#368BFF]/50 bg-[#223552] px-4 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#2A4266] cursor-pointer whitespace-nowrap shrink-0"
          >
            Search Vault
          </button>
        </form>

        {/* Quick Sample Query Buttons + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#8F9BAD] mr-1">Try:</span>
            {SAMPLE_QUERIES.map((sq) => (
              <button
                key={sq}
                type="button"
                onClick={() => {
                  setSearchInput(sq);
                  setAppliedQuery(sq);
                }}
                className="rounded-md border border-[#2C3340] bg-[#1D222B] px-2.5 py-1 text-[11px] text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
              >
                {sq}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                void updateAppSettings({ vault_auto_scan_enabled: !autoScanEnabled })
              }
              className="inline-flex items-center gap-1.5 text-[11px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
            >
              <span>Auto-Scan:</span>
              <span className={autoScanEnabled ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}>
                {autoScanEnabled ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                void updateAppSettings({ vault_ai_tagging_enabled: !aiTaggingEnabled })
              }
              className="inline-flex items-center gap-1.5 text-[11px] text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
            >
              <span>AI Vision Tagging:</span>
              <span className={aiTaggingEnabled ? 'text-[#42C98A] font-medium' : 'text-[#8F9BAD]'}>
                {aiTaggingEnabled ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowWatchedFolders((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-[#5BA2FF] hover:underline cursor-pointer whitespace-nowrap"
            >
              <FolderSearch className="h-3 w-3" />
              <span>Watched Folders</span>
            </button>
          </div>
        </div>

        {showWatchedFolders && scanStats && (
          <div className="rounded-lg border border-[#2C3340] bg-[#111318] p-3 text-[11px] text-[#929DAD] space-y-1">
            <div className="font-medium text-[#E8F0FF]">
              Watched PC Folders ({scanStats.watchedFolders.length}) · Add custom paths in Settings → Approved Folders
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[10.5px]">
              {scanStats.watchedFolders.map((folder) => (
                <div key={folder} className="truncate">
                  {folder}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#2C3340] bg-[#161A22] p-1">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                categoryFilter === tab.id
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-[#2C3340] bg-[#161A22] p-1">
            <Calendar className="ml-2 h-3.5 w-3.5 text-[#8F9BAD]" />
            {DATE_FILTERS.map((df) => (
              <button
                key={df.id}
                type="button"
                onClick={() => setDateFilter(df.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  dateFilter === df.id
                    ? 'bg-[#223552] text-[#E8F0FF]'
                    : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                }`}
              >
                {df.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-[#8F9BAD] tabular-nums">
            {items.length} shown · {totalCount} indexed
            {dateRangeLabel ? ` · ${dateRangeLabel}` : ''}
          </span>
        </div>
      </div>

      {/* Notices */}
      {statusMsg && (
        <div className="rounded-xl border border-[#42C98A]/40 bg-[#42C98A]/10 px-4 py-2.5 text-xs text-[#42C98A]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-[#F06D78]/40 bg-[#F06D78]/10 px-4 py-2.5 text-xs text-[#F06D78]">
          {errorMsg}
        </div>
      )}

      {/* Results Area */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="h-64 rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden"
            >
              <div className="h-36 bg-[#161A22]" />
              <div className="p-3.5 space-y-2">
                <div className="h-3.5 w-2/3 rounded bg-[#2C3340]/60" />
                <div className="h-3 w-full rounded bg-[#2C3340]/40" />
                <div className="h-3 w-1/2 rounded bg-[#2C3340]/30" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#2C3340] bg-[#161A22] px-6 py-14 text-center">
          <ImageIcon className="h-8 w-8 text-[#5BA2FF]/70 mb-3" />
          <p className="text-sm font-medium text-[#E8F0FF]">
            {appliedQuery
              ? `No screenshots or bills matched "${appliedQuery}"`
              : 'Your Photo Vault is ready'}
          </p>
          <p className="mt-1 max-w-md text-xs text-[#929DAD]">
            {appliedQuery
              ? 'Try clearing filters, scanning your PC folders, or uploading the receipt/routine image here.'
              : 'Drop any screenshot, utility bill, or class routine anywhere on this page—or click Scan PC Folders to index your existing screenshots.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {appliedQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedQuery('');
                  setCategoryFilter('all');
                  setDateFilter('all');
                }}
                className="rounded-lg border border-[#2C3340] bg-[#1D222B] px-3.5 py-2 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
              >
                Reset Search &amp; Filters
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#1D222B] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-[#5BA2FF]" />
              <span>Upload Screenshot / Bill</span>
            </button>
            <button
              type="button"
              onClick={() => void handleScanFolders()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Scan PC Folders</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const displayDate = formatDisplayDate(item.document_date || item.captured_at);
            const metaParts = [
              CATEGORY_LABELS[item.category] || 'Image',
              item.merchant_or_entity || null,
              item.amount_text || null,
              displayDate || null,
            ].filter(Boolean);

            return (
              <article
                key={item.id}
                className="group flex flex-col rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden transition-colors hover:border-[#368BFF]/70"
              >
                <button
                  type="button"
                  onClick={() => openInspector(item)}
                  className="relative h-40 w-full overflow-hidden bg-[#111318] text-left cursor-pointer focus:outline-none"
                >
                  <VaultThumbnail item={item} className="h-full w-full" />
                </button>

                <div className="flex flex-1 flex-col justify-between p-3.5 gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openInspector(item)}
                        className="text-left text-sm font-medium text-[#E8F0FF] hover:text-[#5BA2FF] line-clamp-1 cursor-pointer"
                      >
                        {item.title || item.file_name}
                      </button>
                      {item.is_pinned === 1 && (
                        <Pin className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0 mt-0.5" />
                      )}
                    </div>

                    {item.summary && (
                      <p className="text-xs text-[#929DAD] line-clamp-2">{item.summary}</p>
                    )}

                    <div className="text-[11px] text-[#8F9BAD] tabular-nums truncate">
                      {metaParts.join(' · ')}
                    </div>

                    <div className="text-[11px] text-[#8F9BAD]/80 tabular-nums truncate">
                      {TAGGED_BY_LABELS[item.tagged_by]} · {formatFileSize(item.size_bytes)}
                      {item.tags.length > 0 ? ` · ${item.tags.slice(0, 3).join(', ')}` : ''}
                    </div>

                    {item.match_reason && (
                      <div className="text-[11px] text-[#5BA2FF] truncate">
                        {item.match_reason}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#2C3340] pt-2 text-[11px] text-[#8F9BAD]">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => openInspector(item)}
                        className="hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(item)}
                        className="hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                      >
                        {item.is_pinned === 1 ? 'Unpin' : 'Pin'}
                      </button>
                      {item.tagged_by !== 'gemini_vision' && (
                        <button
                          type="button"
                          disabled={aiTaggingId === item.id}
                          onClick={() => void handleRunAiTag(item)}
                          className="inline-flex items-center gap-1 text-[#5BA2FF] hover:text-[#E8F0FF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>{aiTaggingId === item.id ? 'Tagging...' : 'AI Tag'}</span>
                        </button>
                      )}
                    </div>

                    {item.file_exists !== false && (
                      <button
                        type="button"
                        onClick={() => void handleOpenInOs(item.id)}
                        className="inline-flex items-center gap-1 hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap"
                        title="Open original file on PC"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Detail / Lightbox Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#2C3340] bg-[#161A22]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#2C3340] px-4 py-3">
              <div className="min-w-0">
                <h2 className="truncate font-display text-sm font-semibold text-[#E8F0FF]">
                  {selectedItem.title || selectedItem.file_name}
                </h2>
                <p className="truncate text-[11px] text-[#8F9BAD] tabular-nums">
                  {selectedItem.file_name} · {selectedItem.width}×{selectedItem.height} ·{' '}
                  {formatFileSize(selectedItem.size_bytes)} · {TAGGED_BY_LABELS[selectedItem.tagged_by]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close preview"
                className="rounded-lg border border-[#2C3340] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid flex-1 grid-cols-1 overflow-y-auto md:grid-cols-2">
              {/* Large Image Side */}
              <div className="flex flex-col items-center justify-between border-b border-[#2C3340] bg-[#111318] p-4 md:border-b-0 md:border-r">
                <div className="flex w-full flex-1 items-center justify-center min-h-[240px]">
                  <VaultThumbnail
                    item={selectedItem}
                    contain
                    className="max-h-[58vh] w-full rounded-lg"
                  />
                </div>
                <div className="mt-3 flex w-full flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(selectedItem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#1D222B] px-2.5 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                    >
                      {selectedItem.is_pinned === 1 ? (
                        <PinOff className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      ) : (
                        <Pin className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      )}
                      <span>{selectedItem.is_pinned === 1 ? 'Unpin' : 'Pin'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={aiTaggingId === selectedItem.id}
                      onClick={() => void handleRunAiTag(selectedItem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#368BFF]/50 bg-[#223552] px-2.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#2A4266] disabled:opacity-50 cursor-pointer"
                    >
                      {aiTaggingId === selectedItem.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      )}
                      <span>AI Deep Tag</span>
                    </button>
                  </div>

                  {selectedItem.file_exists !== false && (
                    <button
                      type="button"
                      onClick={() => void handleOpenInOs(selectedItem.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#1D222B] px-2.5 py-1.5 text-xs text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      <span>Open on PC</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Editable Metadata Side */}
              <div className="space-y-3 p-4 text-xs">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">
                      Category
                    </label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as VaultCategory)}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    >
                      <option value="receipt">Receipt / Bill</option>
                      <option value="routine">Class / Exam Routine</option>
                      <option value="screenshot">Screenshot</option>
                      <option value="document">Document / ID</option>
                      <option value="note">Note</option>
                      <option value="other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">
                      Document Date
                    </label>
                    <input
                      type="date"
                      value={editDocDate}
                      onChange={(e) => setEditDocDate(e.target.value)}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">
                      Merchant / Provider
                    </label>
                    <input
                      type="text"
                      value={editMerchant}
                      onChange={(e) => setEditMerchant(e.target.value)}
                      placeholder="DESCO, bKash, University..."
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">
                      Amount
                    </label>
                    <input
                      type="text"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      placeholder="৳ 1,450"
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">
                    Search Tags (comma-separated, English or বাংলা)
                  </label>
                  <input
                    type="text"
                    value={editTags}
                    onChange={(e) => setEditTags(e.target.value)}
                    placeholder="electricity, বিদ্যুৎ বিল, desco"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#8F9BAD]">
                    Summary
                  </label>
                  <textarea
                    rows={2}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>

                {selectedItem.extracted_text && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[#8F9BAD]">
                      Extracted Text
                    </div>
                    <div className="max-h-24 overflow-y-auto rounded-lg border border-[#2C3340] bg-[#111318] p-2.5 text-[11px] text-[#929DAD] whitespace-pre-wrap">
                      {selectedItem.extracted_text}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2C3340] pt-3">
                  {confirmDeleteId === selectedItem.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDeleteItem(selectedItem.id)}
                        className="rounded-lg bg-[#F06D78] px-3 py-1.5 text-xs font-semibold text-[#111318] cursor-pointer"
                      >
                        Confirm Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-[#2C3340] px-2.5 py-1.5 text-xs text-[#8F9BAD] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedItem.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] px-2.5 py-1.5 text-xs text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove from Vault</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isSavingEdit}
                    onClick={() => void handleSaveInspector()}
                    className="rounded-lg bg-[#368BFF] px-4 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
                  >
                    {isSavingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
