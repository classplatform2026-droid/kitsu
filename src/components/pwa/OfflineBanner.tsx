import { WifiOff } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';

export function OfflineBanner() {
  const { isOnline, isUsingOfflineCache, pendingOfflineCount } = useKitsu();

  if (isOnline && !isUsingOfflineCache) {
    return null;
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5B74F]/35 bg-[#F5B74F]/10 px-4 py-2 text-xs text-[#F5B74F]"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate sm:whitespace-normal">
          {!isOnline
            ? 'Offline Mode — Cached conversations, memories & settings loaded. AI chat and Live Voice require an internet connection.'
            : 'Using local IndexedDB cache while Kitsu backend is unreachable.'}
        </span>
      </div>
      {pendingOfflineCount > 0 && (
        <span className="font-mono text-[11px] text-[#E8F0FF] shrink-0 tabular-nums">
          {pendingOfflineCount} pending {pendingOfflineCount === 1 ? 'change' : 'changes'}
        </span>
      )}
    </div>
  );
}
