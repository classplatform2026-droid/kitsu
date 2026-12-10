import { useState } from 'react';
import {
  Brain,
  Cpu,
  Heart,
  History,
  LayoutDashboard,
  MessageSquare,
  Mic,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  PictureInPicture2,
  Settings,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type { NavPage } from '../../types/kitsu';
import { useKitsu } from '../../store/KitsuContext';
import { KitsuCharacter } from '../character/KitsuCharacter';

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'pc_control', label: 'PC Control', icon: Monitor },
  { id: 'history', label: 'History', icon: History },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'studio', label: 'Character', icon: Sparkles },
  { id: 'voice', label: 'Voice', icon: Mic },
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
    relationship,
  } = useKitsu();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kitsu_sidebar_collapsed_v1') === 'true';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('kitsu_sidebar_collapsed_v1', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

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

  const renderSidebar = (isMobile = false) => {
    const isCompact = !isMobile && collapsed;

    return (
      <aside
        className={`flex h-full shrink-0 flex-col border-r border-[#343B48] bg-[#191D25] transition-[width] duration-200 ${
          isCompact ? 'w-[68px]' : 'w-56'
        }`}
      >
        {/* Top: Kitsu Logo & Avatar + Collapse Toggle */}
        <div
          className={`flex items-center border-b border-[#343B48] py-3 ${
            isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-3.5'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#343B48] bg-[#222630] overflow-hidden">
              <KitsuCharacter
                emotion={emotion}
                preferences={{ ...characterPrefs, gentle_floating: 0 }}
                sizePx={30}
              />
            </div>
            {!isCompact && (
              <span className="font-display text-sm font-semibold tracking-tight text-[#E8F0FF] whitespace-nowrap truncate">
                Kitsu
              </span>
            )}
          </div>

          {isMobile && onCloseMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            !isCompact && (
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden md:inline-flex rounded-lg p-1.5 text-[#929DAD] hover:bg-[#222630] hover:text-[#E8F0FF] transition-colors cursor-pointer shrink-0"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        {/* Navigation Links */}
        <nav
          className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2.5"
          aria-label="Primary Navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                title={isCompact ? item.label : undefined}
                className={`flex w-full items-center rounded-lg py-2 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                  isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
                } ${
                  active
                    ? 'bg-[#2B3240] text-[#E8F0FF]'
                    : 'text-[#929DAD] hover:bg-[#222630] hover:text-[#E8F0FF]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-[#368BFF]' : 'text-[#929DAD]'
                  }`}
                />
                {!isCompact && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Bottom: Relationship Level, User Profile & Controls */}
        <div className="border-t border-[#343B48] p-2.5 space-y-2.5">
          {/* Relationship Level */}
          {!isCompact ? (
            <div className="rounded-lg bg-[#222630] border border-[#343B48] px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#E8F0FF]">
                  <Heart className="h-3.5 w-3.5 text-[#368BFF] shrink-0" />
                  <span>Bond Lv. {relationship.level}</span>
                </span>
                <span className="font-mono text-[11px] text-[#929DAD] tabular-nums">
                  {relationship.progressPct}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#2B3240]">
                <div
                  className="h-full rounded-full bg-[#368BFF] transition-[width] duration-300"
                  style={{ width: `${relationship.progressPct}%` }}
                />
              </div>
            </div>
          ) : (
            <div
              className="flex flex-col items-center justify-center rounded-lg bg-[#222630] border border-[#343B48] py-1.5 text-[11px] font-mono text-[#E8F0FF] tabular-nums"
              title={`Relationship Level ${relationship.level} (${relationship.progressPct}%)`}
            >
              <Heart className="h-3.5 w-3.5 text-[#368BFF] mb-0.5" />
              <span>L{relationship.level}</span>
            </div>
          )}

          {/* Floating Kitsu Launcher */}
          <button
            type="button"
            onClick={handleToggleFloating}
            title={floatingOverlayOpen ? 'Hide Floating Kitsu' : 'Floating Kitsu'}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border py-2 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
              isCompact ? 'px-2' : 'px-3'
            } ${
              floatingOverlayOpen
                ? 'border-[#368BFF]/60 bg-[#2B3240] text-[#5BA2FF]'
                : 'border-[#343B48] bg-[#222630] text-[#E8F0FF] hover:bg-[#2B3240]'
            }`}
          >
            <PictureInPicture2 className="h-3.5 w-3.5 shrink-0" />
            {!isCompact && <span>{floatingOverlayOpen ? 'Hide Floating' : 'Floating Kitsu'}</span>}
          </button>

          {/* User Profile & Expand Trigger when collapsed */}
          <div
            className={`flex items-center pt-1 ${
              isCompact ? 'flex-col gap-2' : 'justify-between gap-2 px-1'
            }`}
          >
            <div
              className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              title="Desktop Companion Profile"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#343B48] bg-[#2B3240] text-[#E8F0FF]">
                <User className="h-3.5 w-3.5 text-[#929DAD]" />
              </div>
              {!isCompact && (
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#E8F0FF] truncate">
                    Companion User
                  </div>
                  <div className="text-[11px] text-[#929DAD] truncate">
                    {relationship.title}
                  </div>
                </div>
              )}
            </div>

            {!isMobile && isCompact && (
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden md:inline-flex rounded-lg p-1.5 text-[#929DAD] hover:bg-[#222630] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </aside>
    );
  };

  return (
    <>
      <div className="hidden md:flex h-full shrink-0">{renderSidebar(false)}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderSidebar(true)}</div>
        </div>
      )}
    </>
  );
}
