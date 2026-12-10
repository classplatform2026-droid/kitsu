import { Menu, Plus } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import type { NavPage } from '../../types/kitsu';

interface TopBarProps {
  onOpenMobileNav?: () => void;
}

const PAGE_TITLES: Record<NavPage, string> = {
  dashboard: 'Dashboard',
  chat: 'AI Chat',
  pc_control: 'PC Control',
  history: 'Chat History',
  memory: 'Memory Manager',
  studio: 'Character Studio',
  voice: 'Voice Studio',
  providers: 'AI Providers',
  settings: 'Settings',
};

export function TopBar({ onOpenMobileNav }: TopBarProps) {
  const { page, createNewChat } = useKitsu();

  return (
    <header className="flex items-center justify-between gap-4 border-b border-[#2C3340] bg-[#161A22] px-4 md:px-6 py-3 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={onOpenMobileNav}
            className="md:hidden rounded-lg border border-[#2C3340] bg-[#1D222B] p-1.5 text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer shrink-0"
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        <h1 className="font-display text-base font-semibold text-[#E8F0FF] whitespace-nowrap truncate">
          {PAGE_TITLES[page]}
        </h1>
      </div>

      <button
        type="button"
        onClick={() => void createNewChat()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-3.5 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Plus className="h-3.5 w-3.5 shrink-0" />
        <span>New Chat</span>
      </button>
    </header>
  );
}
