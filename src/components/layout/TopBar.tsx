import { Menu, Mic, MicOff, PhoneOff, Plus } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import type { NavPage } from '../../types/kitsu';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { GlobalVoiceCommandButton } from '../voice/GlobalVoiceCommandButton';

interface TopBarProps {
  onOpenMobileNav?: () => void;
}

const PAGE_TITLES: Record<NavPage, string> = {
  dashboard: 'Dashboard',
  chats: 'Chats',
  tools: 'Tools',
  mcp: 'Connect',
  memory: 'Memory',
  character: 'Character',
  settings: 'Settings',
};

export function TopBar({ onOpenMobileNav }: TopBarProps) {
  const {
    page,
    createNewChat,
    isLiveVoiceActive,
    liveVoiceState,
    isMicMuted,
    toggleLiveMute,
    endLiveConversation,
    isOnline,
  } = useKitsu();

  const liveLabel = isMicMuted
    ? 'Live · Muted'
    : liveVoiceState === 'speaking'
      ? 'Live · Speaking'
      : liveVoiceState === 'thinking'
        ? 'Live · Thinking'
        : liveVoiceState === 'interrupted'
          ? 'Live · Listening'
          : liveVoiceState === 'connecting'
            ? 'Live · Connecting'
            : 'Live · Listening';

  return (
    <header className="flex items-center justify-between gap-3 border-b border-[#2C3340] bg-[#161A22] px-3.5 md:px-6 py-2.5 md:py-3 pt-[max(0.625rem,env(safe-area-inset-top))] shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={onOpenMobileNav}
            className="md:hidden inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer shrink-0"
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        <h1 className="font-display text-base font-semibold text-[#E8F0FF] whitespace-nowrap truncate">
          {PAGE_TITLES[page]}
        </h1>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isLiveVoiceActive && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleLiveMute}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                isMicMuted
                  ? 'border-[#EAB308]/60 bg-[#EAB308]/10 text-[#EAB308]'
                  : 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
              }`}
              title={isMicMuted ? 'Unmute live microphone' : 'Mute live microphone'}
            >
              {isMicMuted ? <MicOff className="h-3.5 w-3.5 shrink-0" /> : <Mic className="h-3.5 w-3.5 shrink-0" />}
              <span className="hidden sm:inline">{liveLabel}</span>
            </button>
            <button
              type="button"
              onClick={endLiveConversation}
              className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg border border-[#F06D78]/50 bg-[#F06D78]/15 px-2.5 py-2 text-xs font-medium text-[#F06D78] hover:bg-[#F06D78]/25 whitespace-nowrap shrink-0 cursor-pointer"
              title="End Live Voice Conversation"
            >
              <PhoneOff className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">End Live</span>
            </button>
          </div>
        )}

        <GlobalVoiceCommandButton />
        <PWAInstallButton compact />

        <button
          type="button"
          onClick={() => void createNewChat()}
          disabled={!isOnline}
          title={!isOnline ? 'Creating new AI chats requires an internet connection' : 'Start a new chat'}
          aria-label="New Chat"
          className="inline-flex min-h-[40px] md:min-h-0 items-center gap-1.5 rounded-lg bg-[#368BFF] px-2.5 min-[380px]:px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden min-[380px]:inline">New Chat</span>
        </button>
      </div>
    </header>
  );
}
