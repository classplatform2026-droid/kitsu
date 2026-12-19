import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  Check,
  Database,
  Download,
  GitBranch,
  Layers,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type {
  MemoryCategory,
  MemoryDiagnostics,
  MemoryEvent,
  MemoryItem,
  MemoryLayerType,
  MemoryLink,
  MemoryPermission,
  MemorySummary,
  MemoryTopic,
} from '../../types/kitsu';

type MemoryTab = 'memories' | 'layers' | 'privacy' | 'diagnostics';

const CATEGORIES: Array<{ id: MemoryCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'user_preferences', label: 'Preferences' },
  { id: 'important_instructions', label: 'Instructions' },
  { id: 'ongoing_projects', label: 'Projects' },
  { id: 'conversation_facts', label: 'Facts' },
  { id: 'user_approved', label: 'Approved' },
];

const LAYERS: Array<{ id: MemoryLayerType | 'all'; label: string }> = [
  { id: 'all', label: 'All Layers' },
  { id: 'working', label: 'Working' },
  { id: 'episodic', label: 'Episodic' },
  { id: 'personal', label: 'Personal' },
  { id: 'emotional', label: 'Emotional' },
  { id: 'long_term', label: 'Long-Term' },
];

const SCOPE_LABELS: Record<string, { name: string; desc: string }> = {
  working: { name: 'Working Memory', desc: 'Short-lived active conversation focus (24h TTL).' },
  episodic: { name: 'Episodic Memory', desc: 'Dated conversation moments and events.' },
  personal: { name: 'Personal Memory', desc: 'User preferences, identity, and style.' },
  emotional: { name: 'Emotional Context', desc: 'Situation-specific mood signals (no trait labels).' },
  associative: { name: 'Associative Links', desc: '1-hop memory graph relationships.' },
  long_term: { name: 'Long-Term Memory', desc: 'Goals, ongoing projects, and standing rules.' },
  sensitive_pii: { name: 'Sensitive PII', desc: 'Personal identifiers requiring explicit approval.' },
};

function inferLayerForCategory(category: MemoryCategory): MemoryLayerType {
  switch (category) {
    case 'user_preferences':
      return 'personal';
    case 'conversation_facts':
      return 'episodic';
    case 'important_instructions':
    case 'ongoing_projects':
    case 'user_approved':
    default:
      return 'long_term';
  }
}

export function MemoryPage() {
  const {
    memories,
    settings,
    activeConversationId,
    updateAppSettings,
    refreshMemories,
    setPage,
    setToolsTab,
  } = useKitsu();

  const [tab, setTab] = useState<MemoryTab>('memories');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [layerFilter, setLayerFilter] = useState<MemoryLayerType | 'all'>('all');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('user_preferences');
  const [memoryType, setMemoryType] = useState<MemoryLayerType>('personal');
  const [importance, setImportance] = useState<number>(7);
  const [topic, setTopic] = useState('general');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [layerManuallySet, setLayerManuallySet] = useState(false);
  const [saving, setSaving] = useState(false);

  const formRef = useRef<HTMLFormElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const [links, setLinks] = useState<MemoryLink[]>([]);
  const [events, setEvents] = useState<MemoryEvent[]>([]);
  const [summaries, setSummaries] = useState<MemorySummary[]>([]);
  const [topics, setTopics] = useState<MemoryTopic[]>([]);
  const [permissions, setPermissions] = useState<MemoryPermission[]>([]);
  const [diagnostics, setDiagnostics] = useState<MemoryDiagnostics | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<number>(settings.memory_context_budget ?? 240);

  const [testQuery, setTestQuery] = useState('Remember my ongoing project?');
  const [testResult, setTestResult] = useState<{
    contextText: string;
    selectedMemories: MemoryItem[];
    estimatedTokens: number;
    budgetTokens: number;
    cacheHit: boolean;
    queryType: 'greeting_skip' | 'standard' | 'memory_deep';
  } | null>(null);

  useEffect(() => {
    setBudgetDraft(settings.memory_context_budget ?? 240);
  }, [settings.memory_context_budget]);

  const refreshSubViews = useCallback(async () => {
    try {
      const [layersRes, diagRes] = await Promise.all([
        api.getMemoryLayers(),
        api.getMemoryDiagnostics(),
      ]);
      setLinks(layersRes.links);
      setEvents(layersRes.events);
      setSummaries(layersRes.summaries);
      setTopics(layersRes.topics);
      setPermissions(layersRes.permissions);
      setDiagnostics(diagRes.diagnostics);
    } catch {
      // ignore background fetch errors
    }
  }, []);

  useEffect(() => {
    if (tab !== 'memories') {
      void refreshSubViews();
    }
  }, [tab, refreshSubViews]);

  const openCreateForm = () => {
    const initialCategory: MemoryCategory =
      categoryFilter !== 'all' ? (categoryFilter as MemoryCategory) : 'user_preferences';
    const initialLayer: MemoryLayerType =
      layerFilter !== 'all' ? layerFilter : inferLayerForCategory(initialCategory);

    setEditing(null);
    setFormError(null);
    setTitle('');
    setCategory(initialCategory);
    setMemoryType(initialLayer);
    setLayerManuallySet(layerFilter !== 'all');
    setImportance(7);
    setTopic('general');
    setContent('');
    setTags('');
    setShowForm(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      titleInputRef.current?.focus();
    }, 30);
  };

  const openEditForm = (item: MemoryItem) => {
    setEditing(item);
    setFormError(null);
    setTitle(item.title || '');
    setCategory(item.category);
    setMemoryType(item.memory_type ?? inferLayerForCategory(item.category));
    setLayerManuallySet(true);
    setImportance(item.importance ?? 5);
    setTopic(item.topic || 'general');
    setContent(item.content || '');
    setTags(item.tags || '');
    setShowForm(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      titleInputRef.current?.focus();
    }, 30);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle || !trimmedContent) {
      setFormError('Please enter both a memory title and content.');
      return;
    }

    setSaving(true);
    setFormError(null);
    setActionNotice(null);
    try {
      let savedMemory: MemoryItem;
      if (editing) {
        const res = await api.updateMemory(editing.id, {
          title: trimmedTitle,
          category,
          memory_type: memoryType,
          importance,
          topic: topic.trim() || 'general',
          content: trimmedContent,
          tags: tags.trim(),
        });
        savedMemory = res.memory;
        setActionNotice(`Updated memory "${savedMemory.title}".`);
      } else {
        const res = await api.createMemory({
          title: trimmedTitle,
          category,
          memory_type: memoryType,
          importance,
          topic: topic.trim() || 'general',
          content: trimmedContent,
          tags: tags.trim(),
        });
        savedMemory = res.memory;

        // Ensure newly created memory is never hidden behind mismatched active filters
        if (categoryFilter !== 'all' && categoryFilter !== savedMemory.category) {
          setCategoryFilter('all');
        }
        const savedLayer = savedMemory.memory_type || 'long_term';
        if (layerFilter !== 'all' && layerFilter !== savedLayer) {
          setLayerFilter('all');
        }
        const q = search.trim().toLowerCase();
        if (
          q &&
          !savedMemory.title.toLowerCase().includes(q) &&
          !savedMemory.content.toLowerCase().includes(q) &&
          !(savedMemory.tags || '').toLowerCase().includes(q) &&
          !(savedMemory.topic || '').toLowerCase().includes(q)
        ) {
          setSearch('');
        }

        setActionNotice(
          savedMemory.consent_status === 'pending'
            ? `Saved "${savedMemory.title}" — approval required in the list below.`
            : `Saved new memory "${savedMemory.title}".`
        );
      }

      setShowForm(false);
      await refreshMemories();
      if (tab !== 'memories') await refreshSubViews();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save memory.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMemory = async (item: MemoryItem) => {
    setActionNotice(null);
    try {
      await api.updateMemory(item.id, { is_enabled: item.is_enabled === 1 ? 0 : 1 });
      await refreshMemories();
      if (tab !== 'memories') await refreshSubViews();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to update memory.');
    }
  };

  const handleConsent = async (item: MemoryItem, status: 'approved' | 'rejected') => {
    setActionNotice(null);
    try {
      if (status === 'rejected') {
        await api.deleteMemory(item.id);
      } else {
        await api.updateMemory(item.id, { consent_status: 'approved' });
      }
      await refreshMemories();
      if (tab !== 'memories') await refreshSubViews();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to update memory consent.');
    }
  };

  const handleDelete = async (id: string) => {
    setActionNotice(null);
    try {
      await api.deleteMemory(id);
      await refreshMemories();
      if (tab !== 'memories') await refreshSubViews();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to delete memory.');
    }
  };

  const handleConsolidate = async (runAiBatch: boolean) => {
    setBusyAction(runAiBatch ? 'ai_batch' : 'consolidate');
    setActionNotice(null);
    try {
      const res = await api.consolidateMemories({ runAiBatch });
      const r = res.result;
      setActionNotice(
        `Consolidated: ${r.expired} expired, ${r.merged} merged, ${r.linked} linked, ${r.summariesUpdated} summaries updated${
          runAiBatch ? `, ${r.aiProcessed} queued analyzed (${r.aiSaved} saved)` : ''
        }.`
      );
      await Promise.all([refreshMemories(), refreshSubViews()]);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Consolidation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveConflict = async (
    linkId: string,
    action: 'keep_new' | 'keep_old' | 'dismiss'
  ) => {
    setBusyAction(linkId);
    setActionNotice(null);
    try {
      await api.resolveMemoryConflict(linkId, action);
      await Promise.all([refreshMemories(), refreshSubViews()]);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to resolve conflict.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePermissionToggle = async (
    scope: string,
    field: 'allowed' | 'requires_confirmation',
    nextVal: boolean
  ) => {
    setActionNotice(null);
    try {
      await api.updateMemoryPermission(scope, { [field]: nextVal });
      await refreshSubViews();
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to update permission.');
    }
  };

  const handleApplyBudget = async () => {
    setBusyAction('budget');
    setActionNotice(null);
    try {
      await updateAppSettings({ memory_context_budget: budgetDraft });
      setActionNotice(`Context token budget updated to ${budgetDraft} tokens.`);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to update token budget.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportJson = async () => {
    setBusyAction('export');
    setActionNotice(null);
    try {
      const data = await api.exportMemories();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kitsu-memories-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setActionNotice(`Exported ${data.memories.length} memories to JSON.`);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to export memories.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePurgeAll = async () => {
    setBusyAction('purge');
    setActionNotice(null);
    try {
      const res = await api.clearAllMemories();
      setConfirmPurge(false);
      setActionNotice(`Deleted ${res.deletedCount} memories and cleared local summaries/links.`);
      await Promise.all([refreshMemories(), refreshSubViews()]);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to clear memories.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestRetrieval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testQuery.trim()) return;
    setBusyAction('test_retrieval');
    setActionNotice(null);
    try {
      const res = await api.testMemoryRetrieval(
        testQuery,
        budgetDraft,
        activeConversationId ?? undefined
      );
      setTestResult(res.built);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Failed to test memory retrieval.');
    } finally {
      setBusyAction(null);
    }
  };

  const filtered = memories.filter((m) => {
    const matchesCat = categoryFilter === 'all' || m.category === categoryFilter;
    const matchesLayer = layerFilter === 'all' || (m.memory_type || 'long_term') === layerFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (m.title || '').toLowerCase().includes(q) ||
      (m.content || '').toLowerCase().includes(q) ||
      (m.tags || '').toLowerCase().includes(q) ||
      (m.topic || '').toLowerCase().includes(q);
    return matchesCat && matchesLayer && matchesSearch;
  });

  const conflicts = links.filter((l) => l.relation_type === 'contradicts');

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Top Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
            Local-First Memory System
          </h2>
          <p className="mt-0.5 text-xs text-[#8F9BAD]">
            SQLite FTS5 selective retrieval keeps token context compact ({budgetDraft} token budget).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void updateAppSettings({ memory_enabled: !settings.memory_enabled })}
            className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              settings.memory_enabled
                ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
            }`}
          >
            {settings.memory_enabled ? 'Memory Enabled' : 'Memory Paused'}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateAppSettings({ auto_suggest_memory: !settings.auto_suggest_memory })
            }
            className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              settings.auto_suggest_memory
                ? 'border-[#368BFF]/50 bg-[#223552] text-[#E8F0FF]'
                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
            }`}
          >
            {settings.auto_suggest_memory ? 'Suggestions On' : 'Suggestions Off'}
          </button>

          <button
            type="button"
            onClick={() => {
              setToolsTab('doc_brain');
              setPage('tools');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:border-[#368BFF]/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>PDF & Doc Brain</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('memories');
              openCreateForm();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Memory</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] p-1">
          {[
            { id: 'memories', label: 'Memories', icon: Brain },
            { id: 'layers', label: 'Summaries & Links', icon: GitBranch },
            { id: 'privacy', label: 'Privacy & Budget', icon: Shield },
            { id: 'diagnostics', label: 'Diagnostics', icon: Database },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as MemoryTab)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active ? 'bg-[#223552] text-[#E8F0FF]' : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {actionNotice && (
          <div className="flex items-center gap-2 rounded-lg border border-[#368BFF]/40 bg-[#1D222B] px-3 py-1.5 text-xs text-[#E8F0FF]">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: MEMORIES */}
      {tab === 'memories' && (
        <div className="space-y-4">
          {showForm && (
            <form
              ref={formRef}
              onSubmit={handleSave}
              className="space-y-4 rounded-xl border border-[#368BFF]/50 bg-[#1D222B] p-5"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  {editing ? 'Edit Memory' : 'New Memory'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Title</label>
                  <input
                    ref={titleInputRef}
                    type="text"
                    required
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g., Preferred Coding Language"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCat = e.target.value as MemoryCategory;
                      setCategory(nextCat);
                      if (!editing && !layerManuallySet) {
                        setMemoryType(inferLayerForCategory(nextCat));
                      }
                    }}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  >
                    {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Memory Layer</label>
                  <select
                    value={memoryType}
                    onChange={(e) => {
                      setMemoryType(e.target.value as MemoryLayerType);
                      setLayerManuallySet(true);
                    }}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  >
                    {LAYERS.filter((l) => l.id !== 'all').map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                  Memory Content
                </label>
                <textarea
                  rows={3}
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Write what Kitsu should remember (passwords, API keys, and tokens are blocked automatically)."
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Topic</label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="project, preferences, general"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                    Tags (comma separated)
                  </label>
                  <input
                    type="text"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="typescript, workflow, bangla"
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                      Importance ({importance}/10)
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={importance}
                      onChange={(e) => setImportance(Number(e.target.value))}
                      className="w-full accent-[#368BFF]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-[#368BFF] px-5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {saving ? 'Saving...' : editing ? 'Update' : 'Save'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#161A22] p-1 border border-[#2C3340]">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      categoryFilter === cat.id
                        ? 'bg-[#223552] text-[#E8F0FF]'
                        : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <select
                value={layerFilter}
                onChange={(e) => setLayerFilter(e.target.value as MemoryLayerType | 'all')}
                className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                aria-label="Filter by memory layer"
              >
                {LAYERS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8F9BAD]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search memories..."
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] pl-9 pr-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
              />
            </div>
          </div>

          {/* Memories List */}
          <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] divide-y divide-[#2C3340]">
            {filtered.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#8F9BAD]">
                No memories saved in this filter yet. Add one manually or chat naturally with Kitsu.
              </div>
            ) : (
              filtered.map((mem) => (
                <div key={mem.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#8F9BAD]">
                      <span className="text-[#5BA2FF]">
                        {LAYERS.find((l) => l.id === (mem.memory_type || 'long_term'))?.label ||
                          mem.memory_type}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {CATEGORIES.find((c) => c.id === mem.category)?.label || mem.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Imp {mem.importance ?? 5}/10</span>
                      <span aria-hidden="true">·</span>
                      <span className={mem.is_enabled ? 'text-[#42C98A]' : 'text-[#8F9BAD]'}>
                        {mem.is_enabled ? 'Active' : 'Disabled'}
                      </span>
                      {mem.consent_status === 'pending' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#F5B74F]">Needs Approval</span>
                        </>
                      )}
                      {mem.topic && mem.topic !== 'general' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>#{mem.topic}</span>
                        </>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-sm font-semibold text-[#E8F0FF]">
                      {mem.title}
                    </h3>
                    <p className="mt-1 text-sm text-[#8F9BAD] leading-relaxed">{mem.content}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {mem.consent_status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleConsent(mem, 'approved')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#42C98A]/40 bg-[#42C98A]/10 px-2.5 py-1.5 text-xs text-[#42C98A] hover:bg-[#42C98A]/20 cursor-pointer"
                          title="Approve memory"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleConsent(mem, 'rejected')}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-2.5 py-1.5 text-xs text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                          title="Reject and delete"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleToggleMemory(mem)}
                      className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {mem.is_enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(mem)}
                      className="rounded-lg border border-[#2C3340] bg-[#161A22] p-2 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
                      title="Edit memory"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(mem.id)}
                      className="rounded-lg border border-[#2C3340] bg-[#161A22] p-2 text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer shrink-0"
                      title="Delete memory"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SUMMARIES & LINKS */}
      {tab === 'layers' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Hierarchical Consolidation & Graph
              </h3>
              <p className="text-xs text-[#8F9BAD]">
                Generates compact conversation, topic, and long-term summaries locally using zero AI tokens.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleConsolidate(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'consolidate' ? 'animate-spin' : ''}`} />
              <span>Run Local Consolidation</span>
            </button>
          </div>

          {conflicts.length > 0 && (
            <div className="rounded-xl border border-[#F5B74F]/40 bg-[#1D222B] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F5B74F]">
                <AlertTriangle className="h-4 w-4" />
                <span>Conflicting Memories Detected ({conflicts.length})</span>
              </div>
              <div className="divide-y divide-[#2C3340]">
                {conflicts.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="text-xs text-[#E8F0FF]">
                      <span className="font-medium">{c.source_title || c.source_memory_id.slice(0, 8)}</span>
                      <span className="mx-2 text-[#8F9BAD]">contradicts</span>
                      <span className="font-medium">{c.target_title || c.target_memory_id.slice(0, 8)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction === c.id}
                        onClick={() => void handleResolveConflict(c.id, 'keep_new')}
                        className="rounded-lg border border-[#42C98A]/40 bg-[#42C98A]/10 px-2.5 py-1 text-xs text-[#42C98A] hover:bg-[#42C98A]/20 cursor-pointer"
                      >
                        Keep New
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === c.id}
                        onClick={() => void handleResolveConflict(c.id, 'keep_old')}
                        className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-xs text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
                      >
                        Keep Old
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === c.id}
                        onClick={() => void handleResolveConflict(c.id, 'dismiss')}
                        className="rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                      >
                        Keep Both
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Summaries */}
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#5BA2FF]" />
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  Hierarchical Summaries ({summaries.length})
                </h3>
              </div>
              {summaries.length === 0 ? (
                <p className="text-xs text-[#8F9BAD]">
                  No summaries generated yet. Click "Run Local Consolidation" after chatting.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {summaries.map((s) => (
                    <div key={s.id} className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3">
                      <div className="flex items-center justify-between text-xs text-[#8F9BAD]">
                        <span className="uppercase tracking-wider text-[#5BA2FF]">{s.level}</span>
                        <span className="tabular-nums">~{s.token_estimate} tok</span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-[#E8F0FF]">{s.title}</p>
                      <p className="mt-1 text-xs text-[#8F9BAD] leading-relaxed">{s.summary_text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Associative Links & Topics */}
            <div className="space-y-5">
              <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-[#5BA2FF]" />
                  <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                    Associative Memory Links ({links.length})
                  </h3>
                </div>
                {links.length === 0 ? (
                  <p className="text-xs text-[#8F9BAD]">No associative links created yet.</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {links.slice(0, 20).map((l) => (
                      <div
                        key={l.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 truncate text-[#E8F0FF]">
                          <span>{l.source_title || l.source_memory_id.slice(0, 8)}</span>
                          <span className="mx-1.5 text-[#5BA2FF]">→ {l.relation_type} →</span>
                          <span>{l.target_title || l.target_memory_id.slice(0, 8)}</span>
                        </div>
                        <span className="text-[#8F9BAD] tabular-nums shrink-0">
                          {Math.round(l.strength * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  Active Topics ({topics.filter((t) => t.memory_count > 0).length})
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {topics
                    .filter((t) => t.memory_count > 0)
                    .slice(0, 8)
                    .map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs"
                      >
                        <span className="text-[#E8F0FF] truncate">#{t.slug}</span>
                        <span className="text-[#8F9BAD] tabular-nums">{t.memory_count}</span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>

          {/* Episodic Events Timeline */}
          <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Episodic Events Timeline ({events.length})
            </h3>
            {events.length === 0 ? (
              <p className="text-xs text-[#8F9BAD]">No dated episodic events recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#2C3340]">
                {events.slice(0, 12).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[#5BA2FF] tabular-nums mr-2">{ev.event_date}</span>
                      <span className="text-[#E8F0FF]">{ev.summary}</span>
                    </div>
                    <span className="text-[#8F9BAD] shrink-0">{ev.emotion}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PRIVACY & BUDGET */}
      {tab === 'privacy' && (
        <div className="space-y-5">
          {/* Context Token Budget */}
          <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                  Context Token Budget
                </h3>
                <p className="mt-0.5 text-xs text-[#8F9BAD]">
                  Maximum estimated memory tokens injected per chat prompt (simple greetings always inject 0 tokens).
                </p>
              </div>
              <span className="font-display text-lg font-semibold text-[#5BA2FF] tabular-nums">
                {budgetDraft} tokens
              </span>
            </div>
            <div className="flex items-center gap-4">
              <input
                type="range"
                min={80}
                max={600}
                step={20}
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(Number(e.target.value))}
                className="flex-1 accent-[#368BFF]"
              />
              <button
                type="button"
                disabled={busyAction === 'budget'}
                onClick={() => void handleApplyBudget()}
                className="rounded-lg bg-[#368BFF] px-4 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer shrink-0"
              >
                {busyAction === 'budget' ? 'Applying...' : 'Apply Budget'}
              </button>
            </div>
          </div>

          {/* Per-Scope Privacy Permissions */}
          <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Per-Layer Privacy Permissions
              </h3>
              <p className="mt-0.5 text-xs text-[#8F9BAD]">
                Control which memory layers can be stored or retrieved. API keys, passwords, and auth tokens are always blocked.
              </p>
            </div>

            <div className="divide-y divide-[#2C3340]">
              {permissions.map((perm) => {
                const info = SCOPE_LABELS[perm.scope] || { name: perm.scope, desc: '' };
                return (
                  <div key={perm.scope} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="text-sm font-medium text-[#E8F0FF]">{info.name}</p>
                      <p className="text-xs text-[#8F9BAD]">{info.desc}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handlePermissionToggle(perm.scope, 'allowed', perm.allowed !== 1)
                        }
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          perm.allowed === 1
                            ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                            : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                        }`}
                      >
                        {perm.allowed === 1 ? 'Allowed' : 'Blocked'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handlePermissionToggle(
                            perm.scope,
                            'requires_confirmation',
                            perm.requires_confirmation !== 1
                          )
                        }
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          perm.requires_confirmation === 1
                            ? 'border-[#F5B74F]/50 bg-[#F5B74F]/10 text-[#F5B74F]'
                            : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD]'
                        }`}
                      >
                        {perm.requires_confirmation === 1 ? 'Ask Approval' : 'Auto Save'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Data Export & Full Purge */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Memory Data Portability & Erasure
              </h3>
              <p className="mt-0.5 text-xs text-[#8F9BAD]">
                Export all memories, summaries, links, and events as JSON, or wipe memory storage completely.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={busyAction === 'export'}
                onClick={() => void handleExportJson()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-4 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>

              {!confirmPurge ? (
                <button
                  type="button"
                  onClick={() => setConfirmPurge(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-4 py-2 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/20 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete All Memories</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction === 'purge'}
                    onClick={() => void handlePurgeAll()}
                    className="rounded-lg bg-[#F06D78] px-3.5 py-2 text-xs font-semibold text-[#111318] hover:opacity-90 cursor-pointer"
                  >
                    Confirm Wipe
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(false)}
                    className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: DIAGNOSTICS & RETRIEVAL TESTER */}
      {tab === 'diagnostics' && (
        <div className="space-y-5">
          {/* KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
              <p className="text-xs text-[#8F9BAD]">Stored Memories</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#E8F0FF] tabular-nums">
                {diagnostics?.activeMemories ?? memories.length}
              </p>
              <p className="mt-1 text-xs text-[#8F9BAD] tabular-nums">
                {diagnostics?.totalMemories ?? memories.length} total · {diagnostics?.archivedMemories ?? 0} archived
              </p>
            </div>

            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
              <p className="text-xs text-[#8F9BAD]">Avg Context (Estimated)</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#5BA2FF] tabular-nums">
                {diagnostics?.avgContextTokensEstimated ?? 0} tok
              </p>
              <p className="mt-1 text-xs text-[#8F9BAD] tabular-nums">
                {diagnostics?.avgMemoriesRetrieved ?? 0} items/req · {diagnostics?.retrievalRequests ?? 0} reqs
              </p>
            </div>

            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
              <p className="text-xs text-[#8F9BAD]">Cache Hit Rate</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#42C98A] tabular-nums">
                {diagnostics?.cacheHitRatePct ?? 0}%
              </p>
              <p className="mt-1 text-xs text-[#8F9BAD] tabular-nums">
                ~{diagnostics?.estimatedTokensSaved ?? 0} tokens saved (est.)
              </p>
            </div>

            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
              <p className="text-xs text-[#8F9BAD]">Measured AI Overhead</p>
              <p className="mt-1 font-display text-2xl font-semibold text-[#E8F0FF] tabular-nums">
                {(diagnostics?.measuredPromptTokens ?? 0) + (diagnostics?.measuredCompletionTokens ?? 0)} tok
              </p>
              <p className="mt-1 text-xs text-[#8F9BAD] tabular-nums">
                {diagnostics?.aiExtractionRequests ?? 0} extract · {diagnostics?.aiSummarizationRequests ?? 0} summarize
              </p>
            </div>
          </div>

          {/* Actions & Layer Counts */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Queue & Background Processing
              </h3>
              <p className="text-xs text-[#8F9BAD] tabular-nums">
                Local processed: {diagnostics?.queueProcessedLocal ?? 0} · Queued for optional AI batch:{' '}
                {diagnostics?.queuePending ?? 0} · AI processed: {diagnostics?.queueProcessedAi ?? 0}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleConsolidate(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C3340] bg-[#161A22] px-3.5 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'consolidate' ? 'animate-spin' : ''}`} />
                <span>Run Local Consolidation</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null || (diagnostics?.queuePending ?? 0) === 0}
                onClick={() => void handleConsolidate(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Process AI Batch Queue ({diagnostics?.queuePending ?? 0})</span>
              </button>
            </div>
          </div>

          {/* Live Retrieval Context Tester */}
          <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Live Retrieval & Token Budget Tester
              </h3>
              <p className="mt-0.5 text-xs text-[#8F9BAD]">
                Preview exact FTS5 retrieval and compact prompt injection without calling any AI API.
              </p>
            </div>

            <form onSubmit={handleTestRetrieval} className="flex flex-wrap gap-2.5">
              <input
                type="text"
                value={testQuery}
                onChange={(e) => setTestQuery(e.target.value)}
                placeholder='Try "hi" (0 tokens) vs "what is my project?"'
                className="flex-1 min-w-[220px] rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction === 'test_retrieval'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Test Retrieval</span>
              </button>
            </form>

            {testResult && (
              <div className="space-y-2 rounded-lg border border-[#2C3340] bg-[#111318] p-4">
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#8F9BAD] tabular-nums">
                  <span className="text-[#5BA2FF]">Mode: {testResult.queryType}</span>
                  <span>·</span>
                  <span>
                    Estimated: {testResult.estimatedTokens} / {testResult.budgetTokens} tokens
                  </span>
                  <span>·</span>
                  <span>Selected: {testResult.selectedMemories.length}</span>
                  <span>·</span>
                  <span>Cache: {testResult.cacheHit ? 'HIT' : 'MISS'}</span>
                </div>
                <pre className="whitespace-pre-wrap text-xs text-[#E8F0FF] font-mono leading-relaxed">
                  {testResult.contextText || '(0 tokens injected — skipped unnecessary memory retrieval)'}
                </pre>
              </div>
            )}
          </div>

          {/* Operation Breakdown */}
          {diagnostics && diagnostics.byOperation.length > 0 && (
            <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
                Memory Operations Breakdown
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2C3340] text-[#8F9BAD]">
                      <th className="py-2 pr-4 font-medium">Operation</th>
                      <th className="py-2 pr-4 font-medium">Count</th>
                      <th className="py-2 pr-4 font-medium">Measured Provider Tokens</th>
                      <th className="py-2 font-medium">Est. Context Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2C3340]">
                    {diagnostics.byOperation.map((op) => (
                      <tr key={op.operation} className="text-[#E8F0FF]">
                        <td className="py-2 pr-4 font-mono">{op.operation}</td>
                        <td className="py-2 pr-4 tabular-nums">{op.count}</td>
                        <td className="py-2 pr-4 tabular-nums">{op.measured_tokens}</td>
                        <td className="py-2 tabular-nums">{op.estimated_context_tokens}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
