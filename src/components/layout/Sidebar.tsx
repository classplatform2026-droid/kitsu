import {
  Brain,
  Cpu,
  History,
  LayoutDashboard,
  MessageSquare,
  Mic,
  PictureInPicture2,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import type { NavPage } from '../../types/kitsu';
import { useKitsu } from '../../store/KitsuContext';
import { KitsuCharacter } from '../character/KitsuCharacter';

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'history', label: 'Chat History', icon: History },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'studio', label: 'Character Studio', icon: Sparkles },
  { id: 'voice', label: 'Voice Studio', icon: Mic },
  { id: 'providers', label: 'AI Providers', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ mobileOpen = false, onCloseMobile }: SidebarProps) {
  const {
    page,
    setPage,
    emotion,
    characterPrefs,
    floatingOverlayOpen,
    setFloatingOverlayOpen,
  } = useKitsu();

  const handleToggleFloating = () => {
    if (window.kitsuDesktop?.isElectron) {
      window.kitsuDesktop.toggleCompanion?.();
    } else {
      setFloatingOverlayOpen(!floatingOverlayOpen);
    }
    onCloseMobile?.();
  };

  const handleNavClick = (id: NavPage) => {
    setPage(id);
    onCloseMobile?.();
  };

  const sidebarContent = (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-[#2C3340] bg-[#161A22]">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between gap-3 border-b border-[#2C3340] px-4 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1D222B] border border-[#2C3340] overflow-hidden">
            <KitsuCharacter
              emotion={emotion}
              preferences={{ ...characterPrefs, gentle_floating: 0 }}
              sizePx={34}
            />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold tracking-tight text-[#E8F0FF] whitespace-nowrap">
              Kitsu
            </div>
            <div className="text-[11px] text-[#8F9BAD] truncate">Desktop Assistant</div>
          </div>
        </div>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden rounded-lg p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF]'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#5BA2FF]' : 'text-[#8F9BAD]'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Floating Companion Launcher */}
      <div className="border-t border-[#2C3340] p-3">
        <button
          type="button"
          onClick={handleToggleFloating}
          className={`flex w-full items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
            floatingOverlayOpen
              ? 'bg-[#223552] text-[#5BA2FF] border border-[#368BFF]/40'
              : 'bg-[#1D222B] text-[#E8F0FF] border border-[#2C3340] hover:bg-[#252B37]'
          }`}
        >
          <PictureInPicture2 className="h-3.5 w-3.5 shrink-0" />
          <span>{floatingOverlayOpen ? 'Hide Floating Kitsu' : 'Floating Kitsu'}</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden md:flex h-full shrink-0">{sidebarContent}</div>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
