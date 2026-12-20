import { useEffect, useState } from 'react';
import { ScheduleAlertCenter } from './components/assist/ScheduleAlertCenter';
import { SmartAssistOverlay } from './components/assist/SmartAssistOverlay';
import { FloatingCompanion } from './components/character/FloatingCompanion';
import { CursorHudOverlay, type CursorHudPrefill } from './components/cursor/CursorHudOverlay';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { GlobalPcConfirmModal } from './components/pc/GlobalPcConfirmModal';
import { OfflineBanner } from './components/pwa/OfflineBanner';
import { PhoneMicModal } from './components/voice/PhoneMicModal';
import { CharacterHubPage } from './pages/Character/CharacterHubPage';
import { ChatsHubPage } from './pages/Chats/ChatsHubPage';
import { ConnectPage } from './pages/Connect/ConnectPage';
import { DashboardPage } from './pages/Dashboard/DashboardPage';
import { MemoryPage } from './pages/Memory/MemoryPage';
import { MobileRemotePage } from './pages/MobileRemote/MobileRemotePage';
import { PhoneMicPage } from './pages/PhoneMic/PhoneMicPage';
import { SettingsHubPage } from './pages/Settings/SettingsHubPage';
import { ToolsHubPage } from './pages/Tools/ToolsHubPage';
import { KitsuProvider, useKitsu } from './store/KitsuContext';

function MainShell() {
  const { page, isLoading, floatingOverlayOpen } = useKitsu();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cursorHudOpen, setCursorHudOpen] = useState(false);
  const [cursorHudPrefill, setCursorHudPrefill] = useState<CursorHudPrefill | null>(null);
  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean(window.kitsuDesktop?.isElectron);

  useEffect(() => {
    const onOpenHud = (ev: Event) => {
      const detail = (ev as CustomEvent<CursorHudPrefill | undefined>)?.detail;
      setCursorHudPrefill(detail && typeof detail === 'object' ? detail : null);
      setCursorHudOpen(true);
    };
    const onCloseHud = () => {
      setCursorHudOpen(false);
      setCursorHudPrefill(null);
    };
    window.addEventListener('kitsu:open-cursor-hud', onOpenHud);
    window.addEventListener('kitsu:close-cursor-hud', onCloseHud);
    const unsub = window.kitsuDesktop?.onGlobalCursorHotkey?.(() => {
      setCursorHudPrefill(null);
      setCursorHudOpen(true);
    });
    return () => {
      window.removeEventListener('kitsu:open-cursor-hud', onOpenHud);
      window.removeEventListener('kitsu:close-cursor-hud', onCloseHud);
      unsub?.();
    };
  }, []);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#111318] text-[#E8F0FF]">
      <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <TopBar onOpenMobileNav={() => setMobileNavOpen(true)} />
        <OfflineBanner />
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-2.5 sm:p-3 md:p-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {isLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-[#8F9BAD]">
              Loading Kitsu workspace...
            </div>
          ) : (
            <>
              {page === 'dashboard' && <DashboardPage />}
              {page === 'chats' && <ChatsHubPage />}
              {page === 'tools' && <ToolsHubPage />}
              {page === 'mcp' && <ConnectPage />}
              {page === 'memory' && <MemoryPage />}
              {page === 'character' && <CharacterHubPage />}
              {page === 'settings' && <SettingsHubPage />}
            </>
          )}
        </main>
      </div>

      <ScheduleAlertCenter />
      <SmartAssistOverlay />
      <GlobalPcConfirmModal variant="modal" />
      <CursorHudOverlay
        open={cursorHudOpen}
        prefill={cursorHudPrefill}
        onClose={() => {
          setCursorHudOpen(false);
          setCursorHudPrefill(null);
        }}
      />
      <PhoneMicModal />
      {!isElectronDesktop && floatingOverlayOpen && <FloatingCompanion mode="overlay" />}
    </div>
  );
}

export default function App() {
  const [isPhoneMicRoute] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).has('phone-mic');
  });

  const [isMobileRemoteRoute] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).has('mobile-remote');
  });

  const [isCompanionRoute, setIsCompanionRoute] = useState(
    () => typeof window !== 'undefined' && window.location.hash === '#companion'
  );

  const [isOAuthCallbackForward] = useState(() => {
    if (typeof window === 'undefined') return false;
    return /^\/auth\/mcp\/callback\/?$/.test(window.location.pathname) && Boolean(window.location.search);
  });

  useEffect(() => {
    if (isOAuthCallbackForward) {
      window.location.replace(`/api/mcp/oauth/callback${window.location.search}`);
    }
  }, [isOAuthCallbackForward]);

  useEffect(() => {
    const onHash = () => setIsCompanionRoute(window.location.hash === '#companion');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (isOAuthCallbackForward) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#111318] p-6 text-sm text-[#E8F0FF]">
        Completing MCP OAuth authorization...
      </div>
    );
  }

  if (isPhoneMicRoute) {
    return <PhoneMicPage />;
  }

  if (isMobileRemoteRoute) {
    return <MobileRemotePage />;
  }

  return (
    <KitsuProvider>
      {isCompanionRoute ? <FloatingCompanion mode="electron-window" /> : <MainShell />}
    </KitsuProvider>
  );
}
