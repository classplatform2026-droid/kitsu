import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderInput,
  History,
  Loader2,
  RefreshCw,
  Search,
  Send,
  StickyNote,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type {
  DocBrainAskMode,
  DocBrainChunk,
  DocBrainDocument,
  DocBrainFileType,
  DocBrainQaRecord,
  DocBrainStats,
} from '../../types/kitsu';

const ACCEPT_ATTR =
  '.pdf,.docx,.txt,.md,.markdown,.csv,.json,.ts,.tsx,.js,.jsx,.py,.java,.c,.cpp,.h,.cs,.go,.rs,.sql,.html,.htm,.xml,.yaml,.yml,.log';

const ASK_MODES: Array<{
  id: DocBrainAskMode;
  label: string;
  defaultPrompt: string;
}> = [
  { id: 'qa', label: 'Ask Q&A', defaultPrompt: '' },
  {
    id: 'summary',
    label: 'Summarize',
    defaultPrompt: 'এই ডকুমেন্টের মূল বিষয়বস্তু, গুরুত্বপূর্ণ পয়েন্ট ও ফর্মুলাগুলো বাংলায় সুন্দরভাবে সারসংক্ষেপ করো।',
  },
  {
    id: 'exam_questions',
    label: 'Exam Q&A',
    defaultPrompt: 'এই ডকুমেন্ট থেকে পরীক্ষার জন্য ৫টি সবচেয়ে গুরুত্বপূর্ণ প্রশ্ন ও সংক্ষিপ্ত উত্তর তৈরি করো।',
  },
  {
    id: 'action_items',
    label: 'Action Items',
    defaultPrompt: 'এই ডকুমেন্ট থেকে করণীয় কাজ, ডেডলাইন এবং মূল সিদ্ধান্তগুলো তালিকা করে দাও।',
  },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function DocTypeIcon({ type }: { type: DocBrainFileType }) {
  switch (type) {
    case 'code':
    case 'json':
      return <FileCode2 className="h-4 w-4 text-[#5BA2FF] shrink-0" />;
    case 'csv':
      return <FileSpreadsheet className="h-4 w-4 text-[#42C98A] shrink-0" />;
    case 'pdf':
      return <BookOpen className="h-4 w-4 text-[#F06D78] shrink-0" />;
    default:
      return <FileText className="h-4 w-4 text-[#A9C7F5] shrink-0" />;
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function DocBrainPanel() {
  const { addStickyNote, setEmotion } = useKitsu();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<DocBrainDocument[]>([]);
  const [stats, setStats] = useState<DocBrainStats>({
    totalDocuments: 0,
    totalPages: 0,
    totalChunks: 0,
    totalWords: 0,
    totalSizeBytes: 0,
  });
  const [history, setHistory] = useState<DocBrainQaRecord[]>([]);
  const [safeFolders, setSafeFolders] = useState<Array<{ label: string; path: string }>>([]);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [inspectDocId, setInspectDocId] = useState<string | null>(null);
  const [inspectedChunks, setInspectedChunks] = useState<DocBrainChunk[]>([]);
  const [isLoadingChunks, setIsLoadingChunks] = useState(false);

  const [docSearch, setDocSearch] = useState('');
  const [inputMode, setInputMode] = useState<'upload' | 'paste' | 'folder'>('upload');
  const [isDragging, setIsDragging] = useState(false);

  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [selectedFolderPath, setSelectedFolderPath] = useState('');

  const [askMode, setAskMode] = useState<DocBrainAskMode>('qa');
  const [question, setQuestion] = useState('');
  const [activeQa, setActiveQa] = useState<DocBrainQaRecord | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isIngesting, setIsIngesting] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.getDocBrainOverview();
      setDocuments(data.documents || []);
      setStats(
        data.stats || {
          totalDocuments: 0,
          totalPages: 0,
          totalChunks: 0,
          totalWords: 0,
          totalSizeBytes: 0,
        }
      );
      setHistory(data.history || []);
      setSafeFolders(data.safeFolders || []);
      if (data.safeFolders?.length && !selectedFolderPath) {
        setSelectedFolderPath(data.safeFolders[0].path);
      }
      if (data.history?.length) {
        setActiveQa((prev) => prev || data.history[0]);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Document Brain.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedFolderPath]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredDocuments = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        d.fileType.toLowerCase().includes(q)
    );
  }, [documents, docSearch]);

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) || null,
    [documents, selectedDocId]
  );

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || isIngesting) return;

    setIsIngesting(true);
    setErrorMsg(null);
    setNotice(null);

    let addedCount = 0;
    let dupCount = 0;
    const errors: string[] = [];

    try {
      for (const file of files) {
        try {
          const base64Data = await fileToBase64(file);
          const res = await api.uploadDocBrainDocument({
            fileName: file.name,
            base64Data,
          });
          if (res.duplicate) {
            dupCount += 1;
          } else {
            addedCount += 1;
          }
        } catch (err) {
          errors.push(`${file.name}: ${err instanceof Error ? err.message : 'failed'}`);
        }
      }

      await loadOverview();
      if (addedCount > 0) {
        setEmotion('happy', { durationMs: 3000 });
        setNotice(
          `${addedCount}টি ডকুমেন্ট লোকাল ব্রেইনে ইনডেক্স হয়েছে${dupCount > 0 ? ` (${dupCount}টি আগেই ছিল)` : ''}।`
        );
      } else if (dupCount > 0) {
        setNotice(`${dupCount}টি ডকুমেন্ট আগেই ইনডেক্স করা আছে।`);
      }
      if (errors.length > 0) {
        setErrorMsg(errors.slice(0, 2).join(' · '));
      }
    } finally {
      setIsIngesting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleIngestPastedNote = async () => {
    const text = pasteContent.trim();
    if (!text || isIngesting) return;

    setIsIngesting(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const cleanTitle = pasteTitle.trim() || 'Pasted Study Note';
      const res = await api.uploadDocBrainDocument({
        fileName: `${cleanTitle.replace(/[^a-zA-Z0-9\u0980-\u09FF_-]+/g, '_').slice(0, 50) || 'note'}.md`,
        title: cleanTitle,
        textContent: text,
      });
      await loadOverview();
      setPasteTitle('');
      setPasteContent('');
      setSelectedDocId(res.document.id);
      setNotice(
        res.duplicate
          ? 'এই লেখাটি আগেই ডকুমেন্ট ব্রেইনে সেভ করা আছে।'
          : `"${res.document.title}" সফলভাবে ইনডেক্স হয়েছে (${res.document.chunkCount}টি অংশ)।`
      );
      setEmotion('happy', { durationMs: 2500 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setIsIngesting(false);
    }
  };

  const handleImportFolder = async () => {
    if (!selectedFolderPath || isIngesting) return;
    setIsIngesting(true);
    setErrorMsg(null);
    setNotice(null);

    try {
      const res = await api.importDocBrainFolder(selectedFolderPath);
      const r = res.result;
      await loadOverview();
      setNotice(
        `${r.scannedFiles}টি সাপোর্টেড ফাইল স্ক্যান করা হয়েছে: ${r.indexedCount}টি নতুন ইনডেক্স, ${r.skippedDuplicates}টি ডুপ্লিকেট বাদ।`
      );
      if (r.failedFiles.length > 0) {
        setErrorMsg(
          `${r.failedFiles.length}টি ফাইল পড়া যায়নি (যেমন: ${r.failedFiles[0].fileName})।`
        );
      }
      if (r.indexedCount > 0) {
        setEmotion('excited', { durationMs: 3000 });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Folder import failed.');
    } finally {
      setIsIngesting(false);
    }
  };

  const handleInspectDocument = async (docId: string) => {
    if (inspectDocId === docId) {
      setInspectDocId(null);
      setInspectedChunks([]);
      return;
    }
    setInspectDocId(docId);
    setIsLoadingChunks(true);
    try {
      const data = await api.getDocBrainDocument(docId);
      setInspectedChunks(data.chunks || []);
    } catch {
      setInspectedChunks([]);
    } finally {
      setIsLoadingChunks(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    setErrorMsg(null);
    try {
      await api.deleteDocBrainDocument(docId);
      if (selectedDocId === docId) setSelectedDocId(null);
      if (inspectDocId === docId) {
        setInspectDocId(null);
        setInspectedChunks([]);
      }
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete document.');
    }
  };

  const handleAsk = async (overridePrompt?: string, overrideMode?: DocBrainAskMode) => {
    const modeToUse = overrideMode ?? askMode;
    const q = (overridePrompt ?? question).trim();
    if (!q || isAsking) return;

    setIsAsking(true);
    setErrorMsg(null);
    setNotice(null);
    setEmotion('thinking', { durationMs: 3000 });

    try {
      const res = await api.askDocBrain({
        question: q,
        documentIds: selectedDocId ? [selectedDocId] : undefined,
        mode: modeToUse,
      });
      setActiveQa(res.record);
      setHistory((prev) => [res.record, ...prev.filter((item) => item.id !== res.record.id)]);
      if (!overridePrompt) setQuestion('');
      setEmotion('happy', { durationMs: 3500 });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to answer question.');
    } finally {
      setIsAsking(false);
    }
  };

  const handleDeleteQa = async (qaId: string) => {
    try {
      await api.deleteDocBrainQa(qaId);
      setHistory((prev) => {
        const next = prev.filter((item) => item.id !== qaId);
        if (activeQa?.id === qaId) {
          setActiveQa(next[0] || null);
        }
        return next;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete history entry.');
    }
  };

  const handleCopyAnswer = async (record: DocBrainQaRecord) => {
    try {
      await navigator.clipboard.writeText(record.answer);
      setCopiedId(record.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveToNote = (record: DocBrainQaRecord) => {
    const sourceLine = record.citations
      .slice(0, 3)
      .map((c) => `${c.documentTitle} (p.${c.pageNumber})`)
      .join(', ');
    addStickyNote(
      `Doc Brain · ${record.question.slice(0, 80)}\n${record.answer}${sourceLine ? `\n\nSources: ${sourceLine}` : ''}`,
      'emerald'
    );
    setSavedNoteId(record.id);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Inline Alerts */}
      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#F06D78]/45 bg-[#1B171B] px-4 py-2.5 text-xs text-[#F5B5BC]">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#42C98A]/40 bg-[#141E1B] px-4 py-2.5 text-xs text-[#A7EBC8]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Left Column: Document Ingestion + Indexed Library */}
        <div className="flex flex-col gap-5 lg:col-span-5 min-w-0">
          {/* Ingestion Panel */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#5BA2FF]" />
                <h2 className="font-display text-base font-semibold text-[#E8F0FF] tracking-tight">
                  Local Doc & PDF Brain
                </h2>
              </div>

              <div className="max-w-full overflow-x-auto no-scrollbar">
                <div
                  className="inline-flex items-center rounded-lg border border-[#2C3340] bg-[#11151C] p-0.5 text-[11px]"
                  role="tablist"
                  aria-label="Add document method"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'upload'}
                    onClick={() => setInputMode('upload')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      inputMode === 'upload'
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'paste'}
                    onClick={() => setInputMode('paste')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      inputMode === 'paste'
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    Paste Note
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'folder'}
                    onClick={() => setInputMode('folder')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      inputMode === 'folder'
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                  PC Folder
                  </button>
                </div>
              </div>
            </div>

            <p className="mt-1.5 text-xs text-[#8F9BAD]">
              PDF বই, ক্লাস নোট, DOCX, টেক্সট বা কোড ফাইল লোকাল SQLite-এ ইনডেক্স করে পেজ নম্বরসহ প্রশ্ন-উত্তর পাও।
            </p>

            {/* Upload Dropzone */}
            {inputMode === 'upload' && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files?.length) {
                    void handleUploadFiles(e.dataTransfer.files);
                  }
                }}
                className={`mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
                  isDragging
                    ? 'border-[#368BFF] bg-[#1C283B]'
                    : 'border-[#343D4D] bg-[#11151C] hover:border-[#49566B]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT_ATTR}
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void handleUploadFiles(e.target.files);
                    }
                  }}
                  className="hidden"
                />
                {isIngesting ? (
                  <Loader2 className="h-6 w-6 animate-spin text-[#5BA2FF]" />
                ) : (
                  <Upload className="h-6 w-6 text-[#5BA2FF]" />
                )}
                <p className="mt-2.5 text-xs font-medium text-[#E8F0FF]">
                  {isIngesting
                    ? 'ডকুমেন্ট পার্স ও ইনডেক্স করা হচ্ছে...'
                    : 'PDF, DOCX, TXT, MD বা কোড ফাইল এখানে ড্রপ করো'}
                </p>
                <p className="mt-1 text-[11px] text-[#8F9BAD]">
                  সর্বোচ্চ ১৫ MB · সবকিছু তোমার পিসিতেই লোকাল সেভ থাকে
                </p>
                <button
                  type="button"
                  disabled={isIngesting}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-1.5 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Browse Files
                </button>
              </div>
            )}

            {/* Paste Text / Study Note */}
            {inputMode === 'paste' && (
              <div className="mt-4 space-y-2.5">
                <input
                  type="text"
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="নোটের শিরোনাম (যেমন: Physics Chapter 4 Formulas)"
                  className="w-full rounded-lg border border-[#2C3340] bg-[#11151C] px-3 py-2 text-xs text-[#E8F0FF] placeholder-[#657286] focus:border-[#368BFF] focus:outline-none"
                />
                <textarea
                  rows={5}
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
                  placeholder="যেকোনো ক্লাস নোট, আর্টিকেল বা কোড পেস্ট করো..."
                  className="w-full resize-none rounded-lg border border-[#2C3340] bg-[#11151C] px-3 py-2.5 text-xs text-[#E8F0FF] placeholder-[#657286] focus:border-[#368BFF] focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!pasteContent.trim() || isIngesting}
                    onClick={() => void handleIngestPastedNote()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2B7AE8] disabled:opacity-45 transition-colors cursor-pointer"
                  >
                    {isIngesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <StickyNote className="h-3.5 w-3.5" />
                    )}
                    <span>Index Note</span>
                  </button>
                </div>
              </div>
            )}

            {/* Local Safe Folder Import */}
            {inputMode === 'folder' && (
              <div className="mt-4 space-y-3">
                <p className="text-[11px] text-[#8F9BAD]">
                  অনুমোদিত ফোল্ডার থেকে PDF, DOCX, Markdown ও টেক্সট ফাইল এক ক্লিকে স্ক্যান করে ইনডেক্স করো।
                </p>
                {safeFolders.length === 0 ? (
                  <p className="text-xs text-[#8F9BAD]">কোনো অনুমোদিত ফোল্ডার পাওয়া যায়নি।</p>
                ) : (
                  <>
                    <select
                      value={selectedFolderPath}
                      onChange={(e) => setSelectedFolderPath(e.target.value)}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#11151C] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    >
                      {safeFolders.map((f) => (
                        <option key={f.path} value={f.path}>
                          {f.label} ({f.path})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedFolderPath || isIngesting}
                      onClick={() => void handleImportFolder()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#2C3340] bg-[#11151C] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {isIngesting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#5BA2FF]" />
                      ) : (
                        <FolderInput className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      )}
                      <span>Scan & Index Folder</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Indexed Library */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E8F0FF]">
                Indexed Library
              </h3>
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="rounded-md p-1 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                title="Refresh documents"
                aria-label="Refresh documents"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Unboxed Corpus Metrics */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-[#8F9BAD]">
              <span>{stats.totalDocuments} docs</span>
              <span>·</span>
              <span>{stats.totalPages} pages</span>
              <span>·</span>
              <span>{stats.totalChunks} chunks</span>
              <span>·</span>
              <span>{formatBytes(stats.totalSizeBytes)}</span>
            </div>

            {/* Search Filter */}
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F7B8F]" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="ডকুমেন্ট খুঁজো..."
                className="w-full rounded-lg border border-[#2C3340] bg-[#11151C] py-1.5 pl-8 pr-3 text-xs text-[#E8F0FF] placeholder-[#657286] focus:border-[#368BFF] focus:outline-none"
              />
            </div>

            {/* Scope Reset Button when filtered to one doc */}
            {selectedDoc && (
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#A9C7F5]">
                <span className="truncate">Focused: {selectedDoc.title}</span>
                <button
                  type="button"
                  onClick={() => setSelectedDocId(null)}
                  className="ml-2 shrink-0 text-[#8F9BAD] hover:text-[#E8F0FF] underline cursor-pointer"
                >
                  Search all docs
                </button>
              </div>
            )}

            {/* Document Rows */}
            {isLoading && documents.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#8F9BAD]">
                <Loader2 className="h-4 w-4 animate-spin text-[#5BA2FF]" />
                <span>Loading library...</span>
              </div>
            ) : filteredDocuments.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#8F9BAD]">
                {documents.length === 0
                  ? 'এখনো কোনো PDF বা ডকুমেন্ট যোগ করা হয়নি। উপরে ফাইল ড্রপ করো বা নোট পেস্ট করো।'
                  : 'সার্চের সাথে মিলে এমন কোনো ডকুমেন্ট নেই।'}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[#252C38] max-h-[420px] overflow-y-auto">
                {filteredDocuments.map((doc) => {
                  const isSelected = selectedDocId === doc.id;
                  const isInspecting = inspectDocId === doc.id;

                  return (
                    <li key={doc.id} className="py-2.5 first:pt-1 last:pb-1">
                      <div
                        className={`rounded-lg px-2.5 py-2 transition-colors ${
                          isSelected ? 'bg-[#223552]/75' : 'hover:bg-[#1D222B]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedDocId((prev) => (prev === doc.id ? null : doc.id))
                            }
                            className="flex min-w-0 flex-1 items-start gap-2.5 text-left cursor-pointer"
                          >
                            <div className="mt-0.5">
                              <DocTypeIcon type={doc.fileType} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-[#E8F0FF]">
                                {doc.title}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[11px] tabular-nums text-[#8F9BAD]">
                                <span className="uppercase">{doc.fileType}</span>
                                <span>·</span>
                                <span>{doc.pageCount}p</span>
                                <span>·</span>
                                <span>{doc.wordCount.toLocaleString()} words</span>
                                <span>·</span>
                                <span>{formatShortDate(doc.createdAt)}</span>
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleInspectDocument(doc.id)}
                              className="rounded-md px-2 py-1 text-[11px] text-[#8F9BAD] hover:bg-[#161A22] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                            >
                              {isInspecting ? 'Hide' : 'Preview'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDocument(doc.id)}
                              className="rounded-md p-1 text-[#6F7B8F] hover:bg-[#161A22] hover:text-[#F06D78] transition-colors cursor-pointer"
                              title="Remove document"
                              aria-label={`Remove ${doc.title}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Inline Page Preview Drawer */}
                        {isInspecting && (
                          <div className="mt-2.5 border-t border-[#252C38] pt-2.5">
                            {isLoadingChunks ? (
                              <div className="flex items-center gap-1.5 text-[11px] text-[#8F9BAD]">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                <span>Loading indexed pages...</span>
                              </div>
                            ) : (
                              <div className="max-h-44 space-y-2 overflow-y-auto pr-1 text-[11px] text-[#BCC8DC]">
                                {inspectedChunks.slice(0, 6).map((ch) => (
                                  <div key={ch.id} className="space-y-0.5">
                                    <div className="font-mono text-[10px] text-[#5BA2FF]">
                                      Page {ch.pageNumber} · Chunk {ch.chunkIndex + 1}
                                    </div>
                                    <p className="line-clamp-3 leading-relaxed text-[#A5B2C6]">
                                      {ch.content}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right Column: Knowledge Q&A Console + Grounded Citations + History */}
        <div className="flex flex-col gap-5 lg:col-span-7 min-w-0">
          {/* Ask Console */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#E8F0FF] tracking-tight">
                  Ask Your Documents
                </h2>
                <div className="mt-0.5 text-xs text-[#8F9BAD]">
                  Scope:{' '}
                  <span className="text-[#E8F0FF]">
                    {selectedDoc ? selectedDoc.title : `All Indexed Documents (${documents.length})`}
                  </span>
                </div>
              </div>

              {/* Interactive Study Mode Controls */}
              <div
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#2C3340] bg-[#11151C] p-0.5 text-[11px]"
                role="group"
                aria-label="Question mode"
              >
                {ASK_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setAskMode(m.id);
                      if (m.defaultPrompt && !question.trim()) {
                        setQuestion(m.defaultPrompt);
                      }
                    }}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      askMode === m.id
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="kitsu-doc-brain-question" className="sr-only">
                Ask a question about your documents
              </label>
              <textarea
                id="kitsu-doc-brain-question"
                rows={3}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleAsk();
                  }
                }}
                placeholder="যেমন: চ্যাপ্টার ৪-এর মেইন ফর্মুলাগুলো কী? অথবা আমার রিজিউমে কোন কোন প্রজেক্ট আছে?"
                className="w-full resize-none rounded-xl border border-[#2C3340] bg-[#11151C] px-3.5 py-3 text-sm text-[#E8F0FF] placeholder-[#657286] focus:border-[#368BFF] focus:outline-none"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {documents.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={isAsking}
                      onClick={() =>
                        void handleAsk(
                          'এই ডকুমেন্টের মূল পয়েন্টগুলো বাংলায় সংক্ষেপে সাজিয়ে দাও।',
                          'summary'
                        )
                      }
                      className="rounded-lg border border-[#2C3340] bg-[#11151C] px-2.5 py-1.5 text-[11px] text-[#C7D3E6] hover:border-[#368BFF]/60 hover:text-[#E8F0FF] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      1-Click Summary
                    </button>
                    <button
                      type="button"
                      disabled={isAsking}
                      onClick={() =>
                        void handleAsk(
                          'এই ডকুমেন্ট থেকে পরীক্ষার জন্য ৫টি সম্ভাব্য প্রশ্ন ও উত্তর তৈরি করো।',
                          'exam_questions'
                        )
                      }
                      className="rounded-lg border border-[#2C3340] bg-[#11151C] px-2.5 py-1.5 text-[11px] text-[#C7D3E6] hover:border-[#368BFF]/60 hover:text-[#E8F0FF] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      Generate Exam Q&A
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                disabled={!question.trim() || documents.length === 0 || isAsking}
                onClick={() => void handleAsk()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-medium text-white hover:bg-[#2B7AE8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {isAsking ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Searching...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    <span>Ask Docs</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Grounded Answer & Citations */}
          <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-5">
            {!activeQa ? (
              <div className="py-10 text-center">
                <BookOpen className="mx-auto h-7 w-7 text-[#5BA2FF]/70" />
                <h3 className="mt-3 text-sm font-medium text-[#E8F0FF]">
                  তোমার ব্যক্তিগত ডকুমেন্ট থেকে সরাসরি উত্তর পাও
                </h3>
                <p className="mx-auto mt-1 max-w-md text-xs text-[#8F9BAD]">
                  বাম পাশে PDF, DOCX, নোট বা কোড ফাইল যোগ করে উপরে যেকোনো প্রশ্ন করো। Kitsu
                  সঠিক ফাইলের নাম ও পেজ নম্বর উল্লেখ করে উত্তর দেবে।
                </p>
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#252C38] pb-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#E8F0FF]">{activeQa.question}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 font-mono text-[11px] tabular-nums text-[#8F9BAD]">
                      <span
                        className={
                          activeQa.answerSource === 'ai' ? 'text-[#42C98A]' : 'text-[#5BA2FF]'
                        }
                      >
                        {activeQa.answerSource === 'ai'
                          ? 'AI Grounded Answer'
                          : 'Offline Local Match'}
                      </span>
                      <span>·</span>
                      <span>{activeQa.citations.length} cited passages</span>
                      <span>·</span>
                      <span>{formatShortDate(activeQa.createdAt)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyAnswer(activeQa)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#11151C] px-2.5 py-1.5 text-[11px] font-medium text-[#C7D3E6] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                    >
                      {copiedId === activeQa.id ? (
                        <Check className="h-3 w-3 text-[#42C98A]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedId === activeQa.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savedNoteId === activeQa.id}
                      onClick={() => handleSaveToNote(activeQa)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#11151C] px-2.5 py-1.5 text-[11px] font-medium text-[#C7D3E6] hover:text-[#E8F0FF] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="h-3 w-3 text-[#5BA2FF]" />
                      <span>{savedNoteId === activeQa.id ? 'Saved' : 'Save Note'}</span>
                    </button>
                  </div>
                </div>

                {/* Safe Markdown Answer */}
                <div className="prose prose-invert prose-sm mt-4 max-w-none text-[13px] leading-relaxed text-[#DDE7F6] prose-headings:text-[#E8F0FF] prose-strong:text-[#E8F0FF] prose-code:text-[#A9C7F5]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{activeQa.answer}</ReactMarkdown>
                </div>

                {/* Cited Source Passages */}
                {activeQa.citations.length > 0 && (
                  <div className="mt-5 border-t border-[#252C38] pt-4">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[#8F9BAD]">
                      Cited Sources ({activeQa.citations.length})
                    </h4>
                    <ol className="mt-2.5 divide-y divide-[#252C38]">
                      {activeQa.citations.map((cit, idx) => (
                        <li key={`${cit.chunkId}-${idx}`} className="py-2.5 first:pt-1 last:pb-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                            <span className="font-medium text-[#E8F0FF]">
                              {String(idx + 1).padStart(2, '0')}. {cit.documentTitle}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[#5BA2FF]">
                              Page {cit.pageNumber} · {cit.fileName}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-[#9AA7BC]">
                            {cit.excerpt}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Recent Q&A History */}
          {history.length > 0 && (
            <section className="rounded-xl border border-[#2C3340] bg-[#161A22] p-4">
              <div className="flex items-center gap-2 border-b border-[#252C38] pb-2.5">
                <History className="h-4 w-4 text-[#5BA2FF]" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E8F0FF]">
                  Recent Q&A History
                </h3>
              </div>

              <ul className="mt-2 divide-y divide-[#252C38] max-h-56 overflow-y-auto">
                {history.map((item) => {
                  const selected = activeQa?.id === item.id;
                  return (
                    <li key={item.id} className="py-1.5 first:pt-1 last:pb-0">
                      <div
                        className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 transition-colors ${
                          selected ? 'bg-[#223552]/70' : 'hover:bg-[#1D222B]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveQa(item)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="truncate text-xs text-[#E8F0FF]">{item.question}</div>
                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8F9BAD]">
                            {item.citations.length} citations · {formatShortDate(item.createdAt)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteQa(item.id)}
                          className="rounded-md p-1 text-[#6F7B8F] hover:text-[#F06D78] transition-colors cursor-pointer shrink-0"
                          title="Delete Q&A"
                          aria-label="Delete Q&A"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
