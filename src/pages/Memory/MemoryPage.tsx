import { useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type { MemoryCategory, MemoryItem } from '../../types/kitsu';

const CATEGORIES: Array<{ id: MemoryCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'user_preferences', label: 'Preferences' },
  { id: 'important_instructions', label: 'Instructions' },
  { id: 'ongoing_projects', label: 'Projects' },
  { id: 'conversation_facts', label: 'Facts' },
  { id: 'user_approved', label: 'Approved' },
];

export function MemoryPage() {
  const { memories, settings, updateAppSettings, refreshMemories } = useKitsu();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<MemoryItem | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('user_preferences');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [saving, setSaving] = useState(false);

  const openCreateForm = () => {
    setEditing(null);
    setTitle('');
    setCategory('user_preferences');
    setContent('');
    setTags('');
    setShowForm(true);
  };

  const openEditForm = (item: MemoryItem) => {
    setEditing(item);
    setTitle(item.title);
    setCategory(item.category);
    setContent(item.content);
    setTags(item.tags);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await api.updateMemory(editing.id, { title, category, content, tags });
      } else {
        await api.createMemory({ title, category, content, tags });
      }
      setShowForm(false);
      await refreshMemories();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMemory = async (item: MemoryItem) => {
    await api.updateMemory(item.id, { is_enabled: item.is_enabled === 1 ? 0 : 1 });
    await refreshMemories();
  };

  const handleDelete = async (id: string) => {
    await api.deleteMemory(id);
    await refreshMemories();
  };

  const filtered = memories.filter((m) => {
    const matchesCat = categoryFilter === 'all' || m.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      m.title.toLowerCase().includes(q) ||
      m.content.toLowerCase().includes(q) ||
      m.tags.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Top Control Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
        <div>
          <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
            Memory Controls
          </h2>
          <p className="mt-0.5 text-xs text-[#8F9BAD]">
            Only relevant enabled memories are included in AI context to stay private and save tokens.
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
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Memory</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Preferred Coding Language"
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              >
                {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Memory Content</label>
            <textarea
              rows={3}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write what Kitsu should remember (avoid sensitive passwords or secrets)."
              className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Tags (comma separated)</label>
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="typescript, workflow, bangla"
                className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#368BFF] px-5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : editing ? 'Update Memory' : 'Save Memory'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            No memories saved in this filter yet. Add one manually or approve suggestions in AI Chat.
          </div>
        ) : (
          filtered.map((mem) => (
            <div key={mem.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#8F9BAD]">
                  <span className="text-[#5BA2FF]">
                    {CATEGORIES.find((c) => c.id === mem.category)?.label || mem.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={mem.is_enabled ? 'text-[#42C98A]' : 'text-[#8F9BAD]'}>
                    {mem.is_enabled ? 'Active' : 'Disabled'}
                  </span>
                  {mem.tags && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{mem.tags}</span>
                    </>
                  )}
                </div>
                <h3 className="mt-1 font-display text-sm font-semibold text-[#E8F0FF]">
                  {mem.title}
                </h3>
                <p className="mt-1 text-sm text-[#8F9BAD] leading-relaxed">{mem.content}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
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
  );
}
