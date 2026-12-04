import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  Moon,
  PlusSquare,
  Share,
  Smartphone,
  Sun,
  WifiOff,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface AppDownloadPageProps {
  onBackHome: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function AppDownloadPage({
  onBackHome,
  isDark,
  onToggleTheme,
}: AppDownloadPageProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [downloading, setDownloading] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleDownloadApk = async () => {
    setDownloading(true);
    setDownloadError(null);
    setDownloadSuccess(null);
    setProgressLabel('Starting download…');

    try {
      let bytes: Uint8Array;
      const cacheBust = Date.now();
      const res = await fetch(`/api/download-apk?t=${cacheBust}`, {
        cache: 'no-store',
        credentials: 'include',
      });

      if (res.status === 400 || res.status === 413) {
        // Proxy capped single response size; download in 8 MB slices seamlessly
        const CHUNK_SIZE = 8 * 1024 * 1024;
        const parts: Uint8Array[] = [];
        let offset = 0;
        let totalBytes = 0;
        while (true) {
          const partRes = await fetch(
            `/api/download-apk?offset=${offset}&limit=${CHUNK_SIZE}`,
            { cache: 'no-store', credentials: 'include' }
          );
          if (partRes.status === 204) break;
          if (!partRes.ok) {
            throw new Error(`Server returned ${partRes.status}. Please refresh and try again.`);
          }
          if (!totalBytes) {
            totalBytes = Number(partRes.headers.get('x-apk-total-bytes') || '0');
          }
          const slice = new Uint8Array(await partRes.arrayBuffer());
          if (slice.byteLength === 0) break;
          parts.push(slice);
          offset += slice.byteLength;
          const mb = (offset / (1024 * 1024)).toFixed(1);
          if (totalBytes > 0) {
            const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
            setProgressLabel(`Downloading ${mb} / ${totalMb} MB…`);
          } else {
            setProgressLabel(`Downloading ${mb} MB…`);
          }
          if (totalBytes > 0 && offset >= totalBytes) break;
        }
        bytes = new Uint8Array(offset);
        let pos = 0;
        for (const p of parts) {
          bytes.set(p, pos);
          pos += p.byteLength;
        }
      } else {
        if (!res.ok) {
          throw new Error(`Server returned ${res.status}. Please refresh and try again.`);
        }

        const contentLength = Number(res.headers.get('content-length') || '0');
        const reader = res.body?.getReader();

        if (reader) {
          const chunks: Uint8Array[] = [];
          let received = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              const mb = (received / (1024 * 1024)).toFixed(1);
              if (contentLength > 0) {
                const totalMb = (contentLength / (1024 * 1024)).toFixed(1);
                setProgressLabel(`Downloading ${mb} / ${totalMb} MB…`);
              } else {
                setProgressLabel(`Downloading ${mb} MB…`);
              }
            }
          }
          bytes = new Uint8Array(received);
          let offset = 0;
          for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
          }
        } else {
          const buf = await res.arrayBuffer();
          bytes = new Uint8Array(buf);
        }
      }

      // Verify valid APK ZIP magic header ("PK" = 0x50, 0x4B) and full binary size (>1 MB)
      if (bytes.byteLength < 1_000_000 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        throw new Error(
          'Your browser returned a login or web page instead of the APK binary. Open the app signed in on Chrome first, then download Splitt.apk.'
        );
      }

      const exactBuffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer;
      const blob = new Blob([exactBuffer], {
        type: 'application/vnd.android.package-archive',
      });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'Splitt.apk';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      const finalMb = (bytes.byteLength / (1024 * 1024)).toFixed(1);
      setDownloadSuccess(`Saved Splitt.apk (${finalMb} MB). Tap it in your Downloads to install.`);
    } catch (err: unknown) {
      setDownloadError(
        err instanceof Error ? err.message : 'Failed to download Splitt.apk.'
      );
    } finally {
      setDownloading(false);
      setProgressLabel(null);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#F4F2FB] dark:bg-[#5E28D6] text-[#14141A] dark:text-white transition-colors">
      {/* Ambient Background Curves */}
      <svg
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full opacity-75 dark:opacity-55"
      >
        <path
          d="M-120 260 C220 40, 740 80, 1080 340 C1340 540, 760 700, 320 560 C-40 440, 420 120, 1280 180"
          stroke={isDark ? '#4B1CC0' : '#E6E0FA'}
          strokeWidth="135"
          strokeLinecap="round"
        />
        <path
          d="M-80 780 C340 600, 820 680, 1520 520"
          stroke={isDark ? '#4B1CC0' : '#EAE4FC'}
          strokeWidth="110"
          strokeLinecap="round"
        />
      </svg>

      {/* Top Navigation */}
      <header className="relative z-10 w-full max-w-3xl mx-auto px-5 sm:px-8 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:pt-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackHome}
            aria-label="Back to Splitt home"
            className="w-10 h-10 rounded-full border border-black/10 dark:border-white/25 bg-white/85 dark:bg-white/12 hover:bg-white dark:hover:bg-white/20 flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="font-display font-bold text-xl sm:text-2xl tracking-tight cursor-pointer"
          >
            Splitt<span className="text-[#5E28D6] dark:text-[#BAF93A]">.</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-pressed={!isDark}
          className="min-h-[38px] px-3 rounded-full border border-black/10 dark:border-white/25 bg-white/85 dark:bg-white/12 hover:bg-white dark:hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-md transition-colors cursor-pointer"
        >
          {isDark ? (
            <>
              <Sun className="w-3.5 h-3.5 text-[#BAF93A]" />
              <span>Light</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-[#5E28D6]" />
              <span>Dark</span>
            </>
          )}
        </button>
      </header>

      <main className="relative z-10 w-full max-w-3xl mx-auto px-5 sm:px-8 py-8 sm:py-10 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#88F7F4] text-[#14141A] text-xs font-bold">
            <Smartphone className="w-3.5 h-3.5" />
            <span>Android APK &amp; Mobile App</span>
          </span>
          <h1 className="font-display font-bold text-3xl sm:text-4xl tracking-tight">
            Download Splitt App
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-white/80 max-w-xl">
            Download the native Android <code className="font-mono font-bold">Splitt.apk</code> installer to run Splitt directly on your phone, or install it on iPhone and desktop.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Option 1: Verified Android APK Download */}
          <div className="rounded-[28px] bg-[#BAF93A] text-[#14141A] p-6 flex flex-col justify-between gap-5 shadow-xl">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full bg-[#14141A] text-[#BAF93A] text-[11px] font-bold">
                  ANDROID APK
                </span>
                <Smartphone className="w-4 h-4" />
              </div>

              <h2 className="font-display font-bold text-xl">
                Download Splitt.apk
              </h2>
              <p className="text-xs sm:text-sm text-[#14141A]/85 leading-relaxed">
                Installable Android app (<code className="font-mono font-bold">app.splitt.billsplitter</code>, Android 6.0+) with receipt camera, offline OCR, bill splitting, and PNG export.
              </p>

              <ol className="rounded-2xl bg-black/8 p-3.5 space-y-1.5 text-xs text-[#14141A]/90">
                <li>1. Tap <strong>Download Splitt.apk</strong> below</li>
                <li>2. Open the downloaded <code className="font-mono font-bold">Splitt.apk</code> file on Android</li>
                <li>3. Allow &ldquo;Install unknown apps&rdquo; if asked, then tap <strong>Install</strong></li>
              </ol>

              {downloadSuccess && (
                <div className="rounded-2xl bg-[#14141A] text-[#BAF93A] p-3 flex items-start gap-2 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{downloadSuccess}</span>
                </div>
              )}

              {downloadError && (
                <div className="rounded-2xl bg-rose-950 text-rose-100 p-3 flex items-start gap-2 text-xs font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                  <span>{downloadError}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleDownloadApk()}
                disabled={downloading}
                className="w-full min-h-[50px] px-5 rounded-full bg-[#14141A] hover:bg-black disabled:opacity-75 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-md cursor-pointer"
              >
                {downloading ? (
                  <>
                    <Loader2 className="w-4 h-4 text-[#BAF93A] animate-spin" />
                    <span>{progressLabel || 'Downloading…'}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 text-[#BAF93A]" />
                    <span>Download Splitt.apk</span>
                  </>
                )}
              </button>

              <a
                href="/api/download-apk"
                download="Splitt.apk"
                className="block text-center text-[11px] font-semibold text-[#14141A]/80 hover:underline py-1"
              >
                Direct link fallback (/api/download-apk)
              </a>
            </div>
          </div>

          {/* Option 2: Direct Browser / iOS App Install */}
          <div className="rounded-[28px] bg-white/85 dark:bg-[#1D1D25]/92 border border-black/10 dark:border-white/15 backdrop-blur-xl p-6 flex flex-col justify-between gap-5 shadow-xl">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full bg-[#5E28D6] text-white text-[11px] font-bold">
                  IPHONE &amp; DESKTOP
                </span>
                <WifiOff className="w-4 h-4 text-[#5E28D6] dark:text-[#88F7F4]" />
              </div>

              <h2 className="font-display font-bold text-xl">
                Install Instant App
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                On iPhone, iPad, Windows, or Mac, add Splitt straight to your Home Screen or dock with full-screen mode and offline caching.
              </p>

              {isInstalled ? (
                <div className="rounded-2xl bg-[#BAF93A]/20 border border-[#BAF93A] p-3.5 flex items-center gap-2.5 text-xs font-semibold text-[#14141A] dark:text-[#BAF93A]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Splitt is already installed on this device.</span>
                </div>
              ) : isIOS ? (
                <div className="rounded-2xl bg-[#F4F2FB] dark:bg-[#14141A] p-4 space-y-2 text-xs text-slate-700 dark:text-slate-200">
                  <p className="font-bold">On iPhone / iPad (Safari):</p>
                  <p className="flex items-center gap-1.5">
                    <span>1. Tap</span>
                    <Share className="w-3.5 h-3.5 text-[#5E28D6] dark:text-[#88F7F4]" />
                    <strong>Share</strong> in Safari&apos;s toolbar
                  </p>
                  <p className="flex items-center gap-1.5">
                    <span>2. Tap</span>
                    <PlusSquare className="w-3.5 h-3.5 text-[#5E28D6] dark:text-[#BAF93A]" />
                    <strong>Add to Home Screen</strong>
                  </p>
                </div>
              ) : !isInstallable ? (
                <div className="rounded-2xl bg-[#F4F2FB] dark:bg-[#14141A] p-4 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                  <p className="font-bold">On Desktop Chrome / Edge:</p>
                  <p>
                    Click the install icon in the address bar or open the browser menu and select{' '}
                    <strong>Install Splitt</strong>.
                  </p>
                </div>
              ) : null}
            </div>

            {isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={() => void install()}
                className="w-full min-h-[48px] px-5 rounded-full bg-[#5E28D6] hover:bg-[#5220C4] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#BAF93A]" />
                <span>Install Splitt App</span>
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
