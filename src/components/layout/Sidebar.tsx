import { useState } from 'react';
import {
  Brain,
  Heart,
  LayoutDashboard,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PictureInPicture2,
  Plug,
  Settings,
  Sparkles,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type { NavPage } from '../../types/kitsu';
import { useKitsu } from '../../store/KitsuContext';
import { KitsuCharacter } from '../character/KitsuCharacter';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: Array<{
  id: NavPage;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', subtitle: 'Home & stage', icon: LayoutDashboard },
  { id: 'chats', label: 'Chats', subtitle: 'AI & history', icon: MessageSquare },
  { id: 'tools', label: 'Tools', subtitle: 'AI Agent, PC & tasks', icon: Wrench },
  { id: 'mcp', label: 'Connect', subtitle: 'Apps & devices', icon: Plug },
  { id: 'memory', label: 'Memory', subtitle: 'Knowledge', icon: Brain },
  { id: 'character', label: 'Character', subtitle: 'Look & voice', icon: Sparkles },
  { id: 'settings', label: 'Settings', subtitle: 'API & backup', icon: Settings },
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
    companionMood,
    conversations,
    memories,
    tasks,
    mcpServers,
  } = useKitsu();

  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean(window.kitsuDesktop?.isElectron);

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

  const pendingTasksCount = tasks.filter((t) => !t.done).length;

  const connectedMcpCount = mcpServers.filter((s) => s.status === 'connected').length;

  const getCountHint = (id: NavPage): number | null => {
    if (id === 'chats' && conversations.length > 0) return conversations.length;
    if (id === 'tools' && pendingTasksCount > 0) return pendingTasksCount;
    if (id === 'mcp' && connectedMcpCount > 0) return connectedMcpCount;
    if (id === 'memory' && memories.length > 0) return memories.length;
    return null;
  };

  const renderSidebar = (isMobile = false) => {
    const isCompact = !isMobile && collapsed;

    return (
      <aside
        className={`flex h-full shrink-0 flex-col border-r border-[#2C3340] bg-[#161A22] transition-[width] duration-200 ${
          isCompact ? 'w-[70px]' : isMobile ? 'w-[264px] max-w-[82vw]' : 'w-60'
        }`}
      >
        {/* Top: Kitsu Brand + Collapse Toggle */}
        <div
          className={`flex items-center border-b border-[#2C3340] py-3.5 ${
            isCompact ? 'justify-center px-2' : 'justify-between gap-2 px-4'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden">
              <KitsuCharacter
                emotion={emotion}
                preferences={{ ...characterPrefs, gentle_floating: 0 }}
                sizePx={34}
              />
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold tracking-tight text-[#E8F0FF] whitespace-nowrap truncate">
                  Kitsu
                </div>
                <div className="text-[11px] text-[#8F9BAD] whitespace-nowrap truncate">
                  AI Companion
                </div>
              </div>
            )}
          </div>

          {isMobile && onCloseMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-1.5 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] cursor-pointer shrink-0"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            !isCompact && (
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden md:inline-flex rounded-lg p-1.5 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] transition-colors cursor-pointer shrink-0"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        {/* 6 Primary Navigation Items */}
        <nav
          className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4"
          aria-label="Primary Navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            const countHint = getCountHint(item.id);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                title={isCompact ? `${item.label} · ${item.subtitle}` : undefined}
                className={`group flex w-full items-center rounded-xl py-2.5 text-left transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                  isMobile ? 'min-h-[44px]' : ''
                } ${
                  isCompact ? 'justify-center px-2' : 'justify-between gap-2.5 px-3'
                } ${
                  active
                    ? 'bg-[#223552] text-[#E8F0FF]'
                    : 'text-[#929DAD] hover:bg-[#1D222B] hover:text-[#E8F0FF]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      active ? 'text-[#5BA2FF]' : 'text-[#8F9BAD] group-hover:text-[#E8F0FF]'
                    }`}
                  />
                  {!isCompact && (
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium leading-tight truncate">
                        {item.label}
                      </span>
                      <span
                        className={`block text-[11px] leading-tight mt-0.5 truncate ${
                          active ? 'text-[#A9C7F5]' : 'text-[#6F7B8F]'
                        }`}
                      >
                        {item.subtitle}
                      </span>
                    </span>
                  )}
                </span>

                {!isCompact && countHint !== null && (
                  <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums shrink-0">
                    {countHint}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Compact Companion Footer */}
        <div className={`border-t border-[#2C3340] p-3 space-y-2.5 ${isMobile ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]' : ''}`}>
          {!isCompact ? (
            <div className="rounded-xl bg-[#1D222B] border border-[#2C3340] px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#E8F0FF]">
                  <Heart className="h-3.5 w-3.5 text-[#368BFF] shrink-0" />
                  <span>Bond Lv. {relationship.level}</span>
                </span>
                <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
                  {relationship.progressPct}%
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#2B3240]">
                <div
                  className="h-full rounded-full bg-[#368BFF] transition-[width] duration-300"
                  style={{ width: `${relationship.progressPct}%` }}
                />
              </div>
              {companionMood && (
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#8F9BAD]">
                  <span className="truncate">{companionMood.bondTierBangla}</span>
                  <span
                    className={
                      companionMood.isAngry
                        ? 'text-[#F06D78]'
                        : companionMood.isSulky
                          ? 'text-[#F5B14C]'
                          : 'text-[#5BA2FF]'
                    }
                  >
                    {companionMood.moodLabelBangla}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div
              className="flex flex-col items-center justify-center rounded-xl bg-[#1D222B] border border-[#2C3340] py-1.5 text-[11px] font-mono text-[#E8F0FF] tabular-nums"
              title={`Relationship Level ${relationship.level} (${relationship.progressPct}%)`}
            >
              <Heart className="h-3.5 w-3.5 text-[#368BFF] mb-0.5" />
              <span>L{relationship.level}</span>
            </div>
          )}

          {!isCompact && (
            <div className="flex">
              <PWAInstallButton />
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleFloating}
            title={
              floatingOverlayOpen
                ? isElectronDesktop
                  ? 'Hide Desktop Floating Kitsu'
                  : 'Hide Floating Kitsu'
                : isElectronDesktop
                  ? 'Desktop Floating Kitsu'
                  : 'Show Floating Kitsu'
            }
            className={`flex w-full items-center justify-center gap-2 rounded-xl border py-2 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
              isCompact ? 'px-2' : 'px-3'
            } ${
              floatingOverlayOpen
                ? 'border-[#368BFF]/60 bg-[#223552] text-[#5BA2FF]'
                : 'border-[#2C3340] bg-[#1D222B] text-[#E8F0FF] hover:bg-[#252B37]'
            }`}
          >
            <PictureInPicture2 className="h-3.5 w-3.5 shrink-0" />
            {!isCompact && <span>{floatingOverlayOpen ? 'Hide Floating' : 'Floating Kitsu'}</span>}
          </button>

          <div
            className={`flex items-center pt-0.5 ${
              isCompact ? 'flex-col gap-2' : 'justify-between gap-2 px-1'
            }`}
          >
            <div
              className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}
              title="Companion Profile"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#2C3340] bg-[#1D222B] text-[#E8F0FF]">
                <User className="h-3.5 w-3.5 text-[#8F9BAD]" />
              </div>
              {!isCompact && (
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#E8F0FF] truncate">
                    Companion User
                  </div>
                  <div className="text-[11px] text-[#8F9BAD] truncate">
                    {relationship.title}
                  </div>
                </div>
              )}
            </div>

            {!isMobile && isCompact && (
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden md:inline-flex rounded-lg p-1.5 text-[#8F9BAD] hover:bg-[#1D222B] hover:text-[#E8F0FF] transition-colors cursor-pointer"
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
