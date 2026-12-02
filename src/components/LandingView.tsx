import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Loader2,
  Moon,
  Receipt,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import { CameraModal } from './CameraModal.tsx';
import { MetaballButton } from './MetaballButton.tsx';
import { prepareReceiptImage } from '../utils/imagePrep.ts';
import { runLocalReceiptOcr } from '../utils/localReceiptOcr.ts';
import type { BillRoom } from '../types/bill.ts';

export interface RecentSplitSummary {
  id: string;
  merchantName: string;
  totalLabel: string;
  peopleCount: number;
  updatedAt: number;
}

interface LandingViewProps {
  onBillCreated: (bill: BillRoom) => void;
  onOpenExisting: (billId: string) => void;
  recentSplits: RecentSplitSummary[];
  isDark: boolean;
  onToggleTheme: () => void;
}

export function LandingView({
  onBillCreated,
  onOpenExisting,
  recentSplits,
  isDark,
  onToggleTheme,
}: LandingViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  const [scanStatusText, setScanStatusText] = useState('Building your live group split room');

  const processReceiptFile = async (file: File) => {
    setErrorMsg(null);
    setLastFile(file);
    setScanStatusText('Building your live group split room');
    setIsScanning(true);
    const controller = new AbortController();
    scanAbortRef.current = controller;
    const timer = window.setTimeout(() => controller.abort('timeout'), 60_000);

    try {
      const prepared = await prepareReceiptImage(file);
      const bodyStr = JSON.stringify(prepared);

      let shouldFallbackToLocal = false;
      let aiErrorMsg: string | null = null;

      try {
        const res = await fetch('/api/scan-receipt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
          signal: controller.signal,
        });

        const raw = await res.text();
        let data: { bill?: BillRoom; error?: string } = {};
        try {
          data = raw ? (JSON.parse(raw) as { bill?: BillRoom; error?: string }) : {};
        } catch {
          data = {};
        }

        if (res.ok && data.bill) {
          setLastFile(null);
          onBillCreated(data.bill);
          return;
        }

        aiErrorMsg = data.error || 'Could not read receipt photo.';
        // Automatically fall back to offline browser OCR on quota, demand, timeout, or missing-key responses
        if (res.status !== 422 && res.status !== 400) {
          shouldFallbackToLocal = true;
        } else {
          throw new Error(aiErrorMsg);
        }
      } catch (fetchErr: unknown) {
        if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
          throw fetchErr;
        }
        if (aiErrorMsg && !shouldFallbackToLocal) {
          throw fetchErr;
        }
        shouldFallbackToLocal = true;
      }

      if (shouldFallbackToLocal) {
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        setScanStatusText('AI scanner busy — switching to offline browser reader…');
        const parsedBill = await runLocalReceiptOcr(file, (status) => {
          if (!controller.signal.aborted) {
            setScanStatusText(status);
          }
        });

        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        const saveRes = await fetch('/api/bills', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parsedBill }),
          signal: controller.signal,
        });
        const saveData = (await saveRes.json()) as { bill?: BillRoom; error?: string };
        if (!saveRes.ok || !saveData.bill) {
          throw new Error(saveData.error || aiErrorMsg || 'Could not save scanned receipt.');
        }

        setLastFile(null);
        onBillCreated(saveData.bill);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        if (controller.signal.reason === 'timeout') {
          setErrorMsg('Receipt scan took too long and timed out. Tap Retry to try again.');
        }
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to scan that receipt photo. Please try again.'
        );
      }
    } finally {
      window.clearTimeout(timer);
      scanAbortRef.current = null;
      setIsScanning(false);
    }
  };

  const handleCancelScan = () => {
    scanAbortRef.current?.abort('user');
    setIsScanning(false);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processReceiptFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void processReceiptFile(file);
    }
  };

  const handleCreateSample = async () => {
    setErrorMsg(null);
    setIsLoadingSample(true);
    try {
      const res = await fetch('/api/bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: 'sample' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load sample bill.');
      onBillCreated(data.bill as BillRoom);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load sample bill.');
    } finally {
      setIsLoadingSample(false);
    }
  };

  const handleCreateBlank = async () => {
    setErrorMsg(null);
    setIsLoadingSample(true);
    try {
      const res = await fetch('/api/bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: 'blank' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create split.');
      onBillCreated(data.bill as BillRoom);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create split.');
    } finally {
      setIsLoadingSample(false);
    }
  };

  return (
    <div
      className="relative min-h-screen w-full overflow-hidden flex flex-col justify-between bg-[#F4F2FB] dark:bg-[#5E28D6] text-[#14141A] dark:text-white transition-colors"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Sweeping Ambient Background Curves */}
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

      {/* Single Integrated Top Bar (No separate upper line) */}
      <div className="relative z-10 w-full max-w-2xl mx-auto px-5 sm:px-8 pt-6 sm:pt-8 flex items-center justify-between gap-2">
        <a href="/" className="font-display font-bold text-xl sm:text-2xl tracking-tight whitespace-nowrap shrink-0">
          Splitt<span className="text-[#5E28D6] dark:text-[#BAF93A]">.</span>
        </a>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={!isDark}
            className="min-h-[38px] px-3 rounded-full border border-black/10 dark:border-white/25 bg-white/85 dark:bg-white/12 hover:bg-white dark:hover:bg-white/20 text-xs font-semibold text-[#14141A] dark:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 backdrop-blur-md transition-colors cursor-pointer"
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

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isScanning}
            className="min-h-[38px] px-3.5 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            Scan receipt
          </button>

          <button
            type="button"
            onClick={handleCreateSample}
            disabled={isLoadingSample || isScanning}
            className="hidden sm:inline-flex items-center gap-1 min-h-[38px] px-2 text-xs font-semibold text-[#14141A]/80 dark:text-white/90 hover:text-[#5E28D6] dark:hover:text-[#BAF93A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{isLoadingSample ? 'Opening…' : 'Sample Split'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center Floating Cards Visual Showcase */}
      <main className="relative z-10 w-full max-w-2xl mx-auto px-5 sm:px-8 py-6 sm:py-8 flex-1 flex flex-col justify-between gap-6">
        <div className="relative my-auto py-4 min-h-[240px] sm:min-h-[265px] flex items-center justify-center">
          {/* Acid Lime Tilted Card */}
          <div className="relative -rotate-6 -translate-x-10 sm:-translate-x-16 translate-y-6 w-[225px] sm:w-[265px] rounded-[24px] bg-[#BAF93A] text-[#14141A] p-4 sm:p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span className="font-display font-bold text-sm sm:text-base truncate">
                Osteria Verde
              </span>
              <ArrowUpRight className="w-4 h-4 shrink-0" />
            </div>
            <div className="flex items-center gap-1.5 mb-4">
              <span className="px-2.5 py-0.5 rounded-full bg-[#5E28D6] text-white text-[10px] font-bold">
                TAX 8.8%
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#14141A] text-[#BAF93A] text-[10px] font-bold">
                TIP 18%
              </span>
            </div>
            <div className="flex items-center justify-between text-xs font-mono font-bold">
              <span>8 items split</span>
              <span className="w-6 h-6 rounded-full border-2 border-[#5E28D6] border-t-transparent" />
            </div>
          </div>

          {/* Frosted Glass Overlapping Card */}
          <div className="relative z-10 rotate-6 translate-x-2 sm:translate-x-4 -translate-y-2 w-[205px] sm:w-[240px] -ml-14 sm:-ml-12 rounded-[24px] bg-white/75 dark:bg-white/15 backdrop-blur-xl border border-black/10 dark:border-white/25 p-4 sm:p-5 text-[#14141A] dark:text-white shadow-2xl">
            <p className="font-display font-bold text-sm sm:text-base leading-tight">
              4 Friends
              <br />
              $378.09 Total
            </p>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-white/80 mt-1">
              No sign-up needed
            </p>
            <div className="mt-3.5 flex items-center gap-2">
              <div className="flex-1 h-2 rounded-full bg-black/10 dark:bg-white/20 overflow-hidden">
                <div className="w-3/4 h-full rounded-full bg-[#5E28D6] dark:bg-[#BAF93A]" />
              </div>
              <span className="font-mono text-[11px] font-bold">75%</span>
            </div>
          </div>

          {/* Mint Cyan Circular Stamp Badge */}
          <div
            className="absolute left-3 sm:left-16 top-1 sm:top-0 w-[78px] h-[78px] sm:w-[86px] sm:h-[86px] rounded-full bg-[#88F7F4] text-[#14141A] flex items-center justify-center shadow-xl -rotate-12 z-20"
            aria-hidden="true"
          >
            <svg viewBox="0 0 100 100" className="w-full h-full p-1">
              <defs>
                <path
                  id="snapCirclePath"
                  d="M 50, 50 m -34, 0 a 34,34 0 1,1 68,0 a 34,34 0 1,1 -68,0"
                />
              </defs>
              <text
                fill="#14141A"
                fontSize="10.5"
                fontWeight="700"
                letterSpacing="2.1"
              >
                <textPath href="#snapCirclePath">
                  SNAP • SPLITT • SHARE •
                </textPath>
              </text>
              <circle cx="50" cy="50" r="16" fill="none" stroke="#14141A" strokeWidth="1.5" />
              <path
                d="M50 40C50.4 46.2 53.8 49.6 60 50C53.8 50.4 50.4 53.8 50 60C49.6 53.8 46.2 50.4 40 50C46.2 49.6 49.6 46.2 50 40Z"
                fill="#14141A"
              />
            </svg>
          </div>
        </div>

        {/* Bottom Headline & Receipt Actions */}
        <div className="space-y-5 pb-2">
          <h1
            className="font-display font-bold tracking-[-0.03em] text-[#14141A] dark:text-white leading-[1.12]"
            style={{ fontSize: 'clamp(2.2rem, 5vw, 3.25rem)' }}
          >
            Split{' '}
            <span className="inline-flex items-center justify-center px-[0.44em] pt-[0.08em] pb-[0.18em] rounded-full border border-[#14141A]/75 dark:border-white/80 font-medium leading-none align-baseline">
              any bill
            </span>
            <br />
            in{' '}
            <span
              className="inline-flex items-center align-middle mx-1"
              aria-hidden="true"
            >
              <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-[#BAF93A] inline-block" />
              <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-[#88F7F4] -ml-2.5 inline-flex items-center justify-center text-[#14141A] ring-2 ring-[#F4F2FB] dark:ring-[#5E28D6]">
                <Receipt className="w-4 h-4 sm:w-5 sm:h-5" />
              </span>
            </span>{' '}
            10 seconds.
          </h1>

          {/* Dropzone & Primary Actions */}
          <div
            className={`rounded-[28px] border border-dashed p-4 sm:p-5 transition-colors ${
              dragActive
                ? 'border-[#5E28D6] dark:border-[#BAF93A] bg-white dark:bg-black/30'
                : 'border-black/15 dark:border-white/25 bg-white/75 dark:bg-black/18 backdrop-blur-md'
            }`}
          >
            {isScanning ? (
              <div className="py-4 flex flex-col items-center text-center gap-3">
                <div className="w-11 h-11 rounded-full bg-[#BAF93A] text-[#14141A] flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
                <div>
                  <p className="font-display font-bold text-base text-[#14141A] dark:text-white">
                    Reading items, prices & tax…
                  </p>
                  <p className="text-xs text-slate-600 dark:text-white/75 mt-0.5">
                    {scanStatusText}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCancelScan}
                  className="min-h-[36px] px-4 rounded-full border border-black/15 dark:border-white/25 bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-xs font-semibold text-[#14141A] dark:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex-1">
                    <MetaballButton
                      label="Snap or Upload Receipt"
                      icon={<Upload className="w-4 h-4 shrink-0" />}
                      onClick={() => fileInputRef.current?.click()}
                      fullWidth
                      variant="lime"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowCamera(true)}
                    className="h-[54px] px-5 rounded-full bg-[#14141A] hover:bg-black text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Camera className="w-4 h-4 text-[#88F7F4] shrink-0" />
                    <span>Live Camera</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600 dark:text-white/80">
                  <span>Drag & drop JPG, PNG, WebP here</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleCreateBlank}
                      disabled={isLoadingSample}
                      className="font-semibold hover:underline cursor-pointer"
                    >
                      Blank split
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateSample}
                      disabled={isLoadingSample}
                      className="font-bold text-[#5E28D6] dark:text-[#BAF93A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isLoadingSample ? 'Opening…' : 'Try sample bill'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-2xl bg-[#14141A] border border-rose-400/50 px-4 py-3 text-xs sm:text-sm text-rose-200 flex flex-wrap items-center justify-between gap-3"
            >
              <span>{errorMsg}</span>
              {lastFile && !isScanning && (
                <button
                  type="button"
                  onClick={() => void processReceiptFile(lastFile)}
                  className="min-h-[34px] px-3.5 rounded-full bg-[#BAF93A] text-[#14141A] text-xs font-bold hover:bg-[#aef02b] cursor-pointer whitespace-nowrap"
                >
                  Retry Scan
                </button>
              )}
            </div>
          )}

          {recentSplits.length > 0 && (
            <div className="pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-white/70 mb-2">
                Recent Splits
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {recentSplits.slice(0, 2).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onOpenExisting(s.id)}
                    className="min-h-[46px] px-3.5 py-2 rounded-2xl bg-white/80 dark:bg-white/12 hover:bg-white dark:hover:bg-white/20 border border-black/10 dark:border-white/15 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="font-display font-semibold text-xs text-[#14141A] dark:text-white block truncate">
                        {s.merchantName}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-white/70">
                        {s.peopleCount} {s.peopleCount === 1 ? 'person' : 'people'}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#5E28D6] dark:text-[#BAF93A] shrink-0">
                      {s.totalLabel}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>

      {showCamera && (
        <CameraModal
          onCapture={(file) => {
            setShowCamera(false);
            void processReceiptFile(file);
          }}
          onFallbackUpload={() => fileInputRef.current?.click()}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );
}
