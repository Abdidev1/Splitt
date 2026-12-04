import { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { isNativeApp } from '../utils/apiBase.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
  onFallbackClick?: () => void;
  label?: string;
}

export function PWAInstallButton({
  compact = false,
  onFallbackClick,
  label,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = useState(false);

  // Never show install button when running inside the installed standalone PWA or native APK
  if (isInstalled || isNativeApp()) {
    return null;
  }

  // If neither native prompt nor iOS, only render if we have a fallback route (e.g. /download)
  if (!isInstallable && !isIOS && !onFallbackClick) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSModal(true);
    } else if (onFallbackClick) {
      onFallbackClick();
    }
  };

  const buttonText =
    label ||
    (isInstallable ? 'Install App' : isIOS ? 'Add to Home' : 'Get App');

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'min-h-[38px] px-3 rounded-full border border-black/10 dark:border-white/25 bg-white/85 dark:bg-white/12 hover:bg-white dark:hover:bg-white/20 text-xs font-semibold text-[#14141A] dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 backdrop-blur-md transition-colors cursor-pointer'
            : 'min-h-[48px] px-5 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 shadow-sm transition-colors cursor-pointer'
        }
      >
        {isInstallable || !isIOS ? (
          <Download className="w-3.5 h-3.5 text-[#5E28D6] dark:text-[#BAF93A] shrink-0" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-[#5E28D6] dark:text-[#BAF93A] shrink-0" />
        )}
        <span>{buttonText}</span>
      </button>

      {showIOSModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setShowIOSModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-[28px] bg-white dark:bg-[#1D1D25] border border-black/10 dark:border-[#2B2B36] p-6 text-[#14141A] dark:text-white shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="ios-install-title"
                  className="font-display font-bold text-lg"
                >
                  Install Splitt on iPhone
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Add Splitt to your Home Screen for one-tap offline bill splitting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                aria-label="Close install instructions"
                className="w-8 h-8 rounded-full bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-3 text-sm">
              <li className="flex items-center gap-3 p-3 rounded-2xl bg-[#F4F2FB] dark:bg-[#14141A]">
                <span className="w-7 h-7 rounded-full bg-[#5E28D6] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="flex-1 text-xs sm:text-sm">
                  Tap the <Share className="inline w-4 h-4 mx-0.5 text-[#5E28D6] dark:text-[#88F7F4]" />{' '}
                  <strong>Share</strong> button in Safari&apos;s toolbar
                </span>
              </li>
              <li className="flex items-center gap-3 p-3 rounded-2xl bg-[#F4F2FB] dark:bg-[#14141A]">
                <span className="w-7 h-7 rounded-full bg-[#5E28D6] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <span className="flex-1 text-xs sm:text-sm">
                  Scroll down and tap <PlusSquare className="inline w-4 h-4 mx-0.5 text-[#5E28D6] dark:text-[#BAF93A]" />{' '}
                  <strong>Add to Home Screen</strong>
                </span>
              </li>
              <li className="flex items-center gap-3 p-3 rounded-2xl bg-[#F4F2FB] dark:bg-[#14141A]">
                <span className="w-7 h-7 rounded-full bg-[#BAF93A] text-[#14141A] font-bold text-xs flex items-center justify-center shrink-0">
                  3
                </span>
                <span className="flex-1 text-xs sm:text-sm">
                  Tap <strong>Add</strong> — Splitt launches full-screen like a native app
                </span>
              </li>
            </ol>

            {onFallbackClick && (
              <button
                type="button"
                onClick={() => {
                  setShowIOSModal(false);
                  onFallbackClick();
                }}
                className="w-full min-h-[44px] rounded-full border border-black/10 dark:border-white/15 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                Or open App Download page
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
