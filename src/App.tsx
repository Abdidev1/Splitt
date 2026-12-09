import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import type { BillRoom } from './types/bill.ts';
import { computeBillSummary, formatMoney } from './utils/splitMath.ts';
import { LandingView, type RecentSplitSummary } from './components/LandingView.tsx';
import { BillWorkspace } from './components/BillWorkspace.tsx';
import { SnapSplitLogo } from './components/SnapSplitLogo.tsx';
import { AppDownloadPage } from './components/AppDownloadPage.tsx';
import { AppUpdateBanner } from './components/AppUpdateBanner.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { getApiUrl, loadLocalBillRoom, saveLocalBillRoom } from './utils/apiBase.ts';

const RECENT_SPLITS_KEY = 'snapsplit_recent_v1';

function extractBillIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/b\/([a-zA-Z0-9_-]{4,24})\/?$/);
  return match ? match[1] : null;
}

function isDownloadPath(pathname: string): boolean {
  return /^\/download\/?$/.test(pathname);
}

function loadRecentSplits(): RecentSplitSummary[] {
  try {
    const raw = localStorage.getItem(RECENT_SPLITS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentSplit(bill: BillRoom): RecentSplitSummary[] {
  const summary = computeBillSummary(bill);
  const entry: RecentSplitSummary = {
    id: bill.id,
    merchantName: bill.merchantName,
    totalLabel: formatMoney(summary.grandTotalCents, bill.currency),
    peopleCount: bill.participants.length,
    updatedAt: bill.updatedAt,
  };
  const existing = loadRecentSplits().filter((item) => item.id !== bill.id);
  const next = [entry, ...existing].slice(0, 6);
  try {
    localStorage.setItem(RECENT_SPLITS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

const THEME_STORAGE_KEY = 'snapsplit_theme_v1';

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === null ? true : saved === 'dark';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const [routeBillId, setRouteBillId] = useState<string | null>(() =>
    extractBillIdFromPath(window.location.pathname)
  );
  const [routeDownload, setRouteDownload] = useState<boolean>(() =>
    isDownloadPath(window.location.pathname)
  );
  const [activeBill, setActiveBill] = useState<BillRoom | null>(null);
  const [loadingBill, setLoadingBill] = useState<boolean>(() =>
    Boolean(extractBillIdFromPath(window.location.pathname))
  );
  const [billError, setBillError] = useState<string | null>(null);
  const [recentSplits, setRecentSplits] = useState<RecentSplitSummary[]>(() =>
    loadRecentSplits()
  );

  // Listen to browser navigation
  useEffect(() => {
    const onPopState = () => {
      const nextId = extractBillIdFromPath(window.location.pathname);
      setRouteBillId(nextId);
      setRouteDownload(isDownloadPath(window.location.pathname));
      if (!nextId) {
        setActiveBill(null);
        setBillError(null);
        setLoadingBill(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load bill whenever routeBillId changes and we don't already have it in state
  useEffect(() => {
    if (!routeBillId) return;
    if (activeBill && activeBill.id === routeBillId) {
      setLoadingBill(false);
      return;
    }

    let cancelled = false;
    setLoadingBill(true);
    setBillError(null);

    const localFirst = routeBillId.startsWith('loc_') ? loadLocalBillRoom(routeBillId) : null;
    if (localFirst) {
      setActiveBill(localFirst);
      setRecentSplits(saveRecentSplit(localFirst));
      setLoadingBill(false);
      return;
    }

    fetch(getApiUrl(`/api/bills/${encodeURIComponent(routeBillId)}`))
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Bill split not found.');
        }
        return data.bill as BillRoom;
      })
      .then((bill) => {
        if (cancelled) return;
        saveLocalBillRoom(bill);
        setActiveBill(bill);
        setRecentSplits(saveRecentSplit(bill));
        setLoadingBill(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const cached = loadLocalBillRoom(routeBillId);
        if (cached) {
          setActiveBill(cached);
          setRecentSplits(saveRecentSplit(cached));
          setLoadingBill(false);
          return;
        }
        setBillError(err instanceof Error ? err.message : 'Unable to open this bill split.');
        setLoadingBill(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routeBillId, activeBill]);

  const navigateToBill = useCallback((bill: BillRoom) => {
    setActiveBill(bill);
    setBillError(null);
    setLoadingBill(false);
    setRouteDownload(false);
    setRouteBillId(bill.id);
    setRecentSplits(saveRecentSplit(bill));
    window.history.pushState({}, '', `/b/${bill.id}`);
  }, []);

  const navigateToExistingId = useCallback((billId: string) => {
    setActiveBill(null);
    setBillError(null);
    setRouteDownload(false);
    setRouteBillId(billId);
    window.history.pushState({}, '', `/b/${billId}`);
  }, []);

  const navigateToDownload = useCallback(() => {
    setRouteBillId(null);
    setActiveBill(null);
    setBillError(null);
    setLoadingBill(false);
    setRouteDownload(true);
    window.history.pushState({}, '', '/download');
  }, []);

  const navigateHome = useCallback(() => {
    setRouteBillId(null);
    setRouteDownload(false);
    setActiveBill(null);
    setBillError(null);
    setLoadingBill(false);
    setRecentSplits(loadRecentSplits());
    window.history.pushState({}, '', '/');
  }, []);

  const handleBillUpdated = useCallback((updated: BillRoom) => {
    saveLocalBillRoom(updated);
    setRecentSplits(saveRecentSplit(updated));
  }, []);

  if (routeBillId) {
    if (loadingBill) {
      return (
        <div className="min-h-screen bg-[#F2F1F7] dark:bg-[#14141A] flex flex-col items-center justify-center p-6 text-center gap-4">
          <SnapSplitLogo />
          <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600 dark:text-slate-300">
            <Loader2 className="w-4 h-4 text-[#5E28D6] dark:text-[#BAF93A] animate-spin" />
            <span>Loading shared bill…</span>
          </div>
        </div>
      );
    }

    if (billError || !activeBill) {
      return (
        <div className="min-h-screen bg-[#F2F1F7] dark:bg-[#14141A] flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md w-full rounded-[28px] border border-black/5 dark:border-[#2B2B36] bg-white dark:bg-[#1D1D25] p-6 space-y-4 shadow-lg">
            <SnapSplitLogo />
            <h1 className="font-display font-bold text-xl text-[#14141A] dark:text-white">
              Bill link unavailable
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {billError || 'This split link may have expired or does not exist.'}
            </p>
            <button
              type="button"
              onClick={navigateHome}
              className="w-full min-h-[48px] px-5 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Start a New Splitt</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <>
        <BillWorkspace
          initialBill={activeBill}
          onBackHome={navigateHome}
          onBillUpdated={handleBillUpdated}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
        <OfflineIndicator />
        <AppUpdateBanner />
      </>
    );
  }

  if (routeDownload) {
    return (
      <>
        <AppDownloadPage
          onBackHome={navigateHome}
          isDark={isDark}
          onToggleTheme={toggleTheme}
        />
        <OfflineIndicator />
        <AppUpdateBanner />
      </>
    );
  }

  return (
    <>
      <LandingView
        onBillCreated={navigateToBill}
        onOpenExisting={navigateToExistingId}
        onOpenDownload={navigateToDownload}
        recentSplits={recentSplits}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />
      <OfflineIndicator />
      <AppUpdateBanner />
    </>
  );
}
