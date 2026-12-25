import { History, MessageSquare } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import { ChatPage } from '../Chat/ChatPage';
import { HistoryPage } from '../History/HistoryPage';

export function ChatsHubPage() {
  const { chatsTab, setChatsTab, conversations } = useKitsu();

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Unified Chats Hub Segmented Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto no-scrollbar">
          <div
            className="inline-flex items-center gap-1 rounded-xl border border-[#2C3340] bg-[#161A22] p-1"
            role="tablist"
            aria-label="Chats sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chatsTab === 'chat'}
              onClick={() => setChatsTab('chat')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chatsTab === 'chat'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Active Chat</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={chatsTab === 'history'}
              onClick={() => setChatsTab('history')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chatsTab === 'history'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <History className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Chat History</span>
              <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
                {conversations.length}
              </span>
            </button>
          </div>
        </div>

        <div className="text-xs text-[#8F9BAD] tabular-nums">
          {conversations.length} saved conversation{conversations.length === 1 ? '' : 's'}
        </div>
      </div>

      {chatsTab === 'chat' ? <ChatPage /> : <HistoryPage />}
    </div>
  );
}
