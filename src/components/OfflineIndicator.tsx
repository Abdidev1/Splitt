import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#14141A] text-white border border-[#BAF93A]/40 shadow-xl flex items-center gap-2 text-xs font-semibold whitespace-nowrap"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#BAF93A] shrink-0" />
      <span>Offline mode — browser OCR &amp; cached splits active</span>
    </div>
  );
}
