import { useEffect, useState } from 'react';
import { Check, MessageSquare, Pencil, Search, Trash2, X } from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type { Conversation } from '../../types/kitsu';

export function HistoryPage() {
  const { openConversationInChat, refreshConversations } = useKitsu();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Conversation[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadHistory = async (query?: string) => {
    setLoading(true);
    try {
      const res = await api.listConversations(query);
      setItems(res.conversations);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadHistory(search);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [search]);

  const handleRename = async (id: string) => {
    if (!editTitle.trim()) return;
    await api.renameConversation(id, editTitle.trim());
    setEditingId(null);
    await loadHistory(search);
    await refreshConversations();
  };

  const handleDelete = async (id: string) => {
    await api.deleteConversation(id);
    setConfirmDeleteId(null);
    await loadHistory(search);
    await refreshConversations();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2C3340] bg-[#1D222B] p-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
            Saved Conversations
          </h2>
          <p className="text-xs text-[#8F9BAD]">
            Search, rename, restore, or remove past conversations stored locally.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8F9BAD]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search titles or messages..."
            className="w-full rounded-lg border border-[#2C3340] bg-[#111318] pl-9 pr-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
          />
        </div>
      </div>

      <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#8F9BAD]">Loading conversations...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#8F9BAD]">
            No matching conversations found.
          </div>
        ) : (
          <div className="divide-y divide-[#2C3340]">
            {items.map((conv) => (
              <div
                key={conv.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 hover:bg-[#252B37]/40 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  {editingId === conv.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleRename(conv.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        className="min-w-0 flex-1 max-w-md rounded-lg border border-[#368BFF] bg-[#111318] px-3 py-1.5 text-sm text-[#E8F0FF] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRename(conv.id)}
                        className="rounded-lg bg-[#42C98A] p-1.5 text-[#111318] cursor-pointer shrink-0"
                        title="Save title"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-[#2C3340] p-1.5 text-[#8F9BAD] cursor-pointer shrink-0"
                        title="Cancel"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => openConversationInChat(conv.id)}
                        className="block max-w-full truncate text-left font-display text-sm font-semibold text-[#E8F0FF] hover:text-[#5BA2FF] transition-colors cursor-pointer"
                      >
                        {conv.title}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8F9BAD]">
                        <span className="tabular-nums">{conv.message_count ?? 0} messages</span>
                        <span aria-hidden="true">·</span>
                        <span>Mood: {conv.emotion_summary}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Updated {new Date(conv.updated_at).toLocaleDateString()}
                        </span>
                      </div>
                      {conv.last_message_preview && (
                        <p className="mt-1.5 text-xs text-[#8F9BAD] truncate max-w-2xl">
                          {conv.last_message_preview}
                        </p>
                      )}
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openConversationInChat(conv.id)}
                    className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#223552] border border-[#368BFF]/40 px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#368BFF] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                    <span>Restore</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(conv.id);
                      setEditTitle(conv.title);
                    }}
                    className="inline-flex min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] p-2 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
                    title="Rename conversation"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>

                  {confirmDeleteId === conv.id ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleDelete(conv.id)}
                        className="min-h-[40px] sm:min-h-0 rounded-lg bg-[#F06D78] px-2.5 py-1.5 text-xs font-semibold text-[#111318] cursor-pointer whitespace-nowrap"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[40px] sm:min-h-0 rounded-lg border border-[#2C3340] px-2 py-1.5 text-xs text-[#8F9BAD] cursor-pointer whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(conv.id)}
                      className="inline-flex min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] p-2 text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer shrink-0"
                      title="Delete conversation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
