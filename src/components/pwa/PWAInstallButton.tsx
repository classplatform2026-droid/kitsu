import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showGuideWhenUnavailable?: boolean;
}

export function PWAInstallButton({
  compact = false,
  showGuideWhenUnavailable = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleAction = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuideModal(true);
  };

  if (!isInstallable && !isIOS && !showGuideWhenUnavailable) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleAction}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact
            ? 'border-[#368BFF]/50 bg-[#223552] px-2.5 py-2 text-xs font-medium text-[#E8F0FF] hover:bg-[#2A4266]'
            : 'border-[#368BFF] bg-[#368BFF] px-4 py-2.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF]'
        }`}
        title={isIOS ? 'Install Kitsu on Home Screen' : 'Install Kitsu App'}
      >
        {isIOS ? <Share className="h-3.5 w-3.5 shrink-0" /> : <Download className="h-3.5 w-3.5 shrink-0" />}
        <span>{isIOS ? 'Install App' : isInstallable ? 'Install App' : 'Install Guide'}</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kitsu-install-guide-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#343B48] bg-[#191D25] p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#343B48] bg-[#222630] text-[#368BFF]">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div>
                  <h3
                    id="kitsu-install-guide-title"
                    className="font-display text-sm font-semibold text-[#E8F0FF]"
                  >
                    Install Kitsu as an App
                  </h3>
                  <p className="text-[11px] text-[#8F9BAD]">
                    Android, Windows, iOS &amp; Desktop
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="rounded-lg p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-xs text-[#E8F0FF] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to launch Kitsu in standalone mode.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-[#E8F0FF] leading-relaxed list-decimal list-inside">
                <li>
                  In Chrome or Edge on Windows/Android, open the browser menu (or address bar install icon).
                </li>
                <li>
                  Select <strong>Install Kitsu AI Companion</strong> or <strong>Add to Home screen</strong>.
                </li>
                <li>
                  Kitsu will open in a dedicated standalone window with offline cache support.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full rounded-lg border border-[#343B48] bg-[#222630] py-2.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#2B3240] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
