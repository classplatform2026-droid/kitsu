import { useEffect, useState } from 'react';
import { FloatingCompanion } from './components/character/FloatingCompanion';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { CharacterStudioPage } from './pages/CharacterStudio/CharacterStudioPage';
import { ChatPage } from './pages/Chat/ChatPage';
import { DashboardPage } from './pages/Dashboard/DashboardPage';
import { HistoryPage } from './pages/History/HistoryPage';
import { MemoryPage } from './pages/Memory/MemoryPage';
import { PcControlPage } from './pages/PcControl/PcControlPage';
import { ProvidersPage } from './pages/Providers/ProvidersPage';
import { SettingsPage } from './pages/Settings/SettingsPage';
import { VoicePage } from './pages/Voice/VoicePage';
import { KitsuProvider, useKitsu } from './store/KitsuContext';

function MainShell() {
  const { page, floatingOverlayOpen, isLoading } = useKitsu();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#111318] text-[#E8F0FF]">
      <Sidebar mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />

      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <TopBar onOpenMobileNav={() => setMobileNavOpen(true)} />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          {isLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-[#8F9BAD]">
              Loading Kitsu workspace...
            </div>
          ) : (
            <>
              {page === 'dashboard' && <DashboardPage />}
              {page === 'chat' && <ChatPage />}
              {page === 'pc_control' && <PcControlPage />}
              {page === 'history' && <HistoryPage />}
              {page === 'memory' && <MemoryPage />}
              {page === 'studio' && <CharacterStudioPage />}
              {page === 'voice' && <VoicePage />}
              {page === 'providers' && <ProvidersPage />}
              {page === 'settings' && <SettingsPage />}
            </>
          )}
        </main>
      </div>

      {floatingOverlayOpen && <FloatingCompanion mode="overlay" />}
    </div>
  );
}

export default function App() {
  const [isCompanionRoute, setIsCompanionRoute] = useState(
    () => typeof window !== 'undefined' && window.location.hash === '#companion'
  );

  useEffect(() => {
    const onHash = () => setIsCompanionRoute(window.location.hash === '#companion');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <KitsuProvider>
      {isCompanionRoute ? <FloatingCompanion mode="electron-window" /> : <MainShell />}
    </KitsuProvider>
  );
}
