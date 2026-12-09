import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { isNativeApp } from '../utils/apiBase.ts';
import {
  cleanupNativeUpdateCache,
  downloadNativeUpdate,
  fetchLatestAppVersion,
  getInstalledAppInfo,
  installNativeUpdate,
  onNativeUpdateProgress,
  openNativeInstallSettings,
  type ServerAppVersion,
  type UpdateProgressEvent,
} from '../utils/appUpdater.ts';

type UpdateStage =
  | 'idle'
  | 'downloading'
  | 'ready'
  | 'needs_permission'
  | 'installing'
  | 'error';

const DISMISSED_VERSION_KEY = 'splitt_dismissed_update_v';

export function AppUpdateBanner() {
  const [latest, setLatest] = useState<ServerAppVersion | null>(null);
  const [installedVersionName, setInstalledVersionName] = useState<string>('1.0');
  const [stage, setStage] = useState<UpdateStage>('idle');
  const [progress, setProgress] = useState<UpdateProgressEvent>({
    receivedBytes: 0,
    totalBytes: 0,
    percent: 0,
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const startedForVersionRef = useRef<number | null>(null);
  const awaitingSettingsReturnRef = useRef(false);

  const runInstall = useCallback(async (versionCode: number) => {
    setErrorMessage(null);
    setStage('installing');
    try {
      const res = await installNativeUpdate(versionCode);
      if (res.needsPermission) {
        awaitingSettingsReturnRef.current = true;
        setStage('needs_permission');
      } else {
        setStage('ready');
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not launch Android installer.'
      );
      setStage('error');
    }
  }, []);

  const startAutoDownloadAndInstall = useCallback(
    async (target: ServerAppVersion) => {
      setErrorMessage(null);
      setStage('downloading');
      setProgress({
        receivedBytes: 0,
        totalBytes: target.apkSizeBytes || 0,
        percent: 0,
      });

      try {
        const result = await downloadNativeUpdate(target);
        if (!result.ready) {
          throw new Error('Update package did not finish preparing.');
        }

        if (result.canRequestPackageInstalls) {
          await runInstall(target.versionCode);
        } else {
          awaitingSettingsReturnRef.current = true;
          setStage('needs_permission');
        }
      } catch (err: unknown) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to download app update.'
        );
        setStage('error');
      }
    },
    [runInstall]
  );

  useEffect(() => {
    if (!isNativeApp()) return;

    let active = true;
    let progressHandle: { remove: () => Promise<void> } | null = null;

    const setup = async () => {
      progressHandle = await onNativeUpdateProgress((evt) => {
        if (!active) return;
        setProgress(evt);
      }).catch(() => null);

      const [installed, serverVersion] = await Promise.all([
        getInstalledAppInfo(),
        fetchLatestAppVersion(),
      ]);

      if (!active || !installed) return;
      setInstalledVersionName(installed.versionName);

      if (
        !serverVersion ||
        !serverVersion.apkAvailable ||
        serverVersion.versionCode <= installed.versionCode
      ) {
        // Already up-to-date: remove any leftover update APKs to keep storage clean
        await cleanupNativeUpdateCache();
        return;
      }

      try {
        if (
          sessionStorage.getItem(DISMISSED_VERSION_KEY) ===
          String(serverVersion.versionCode)
        ) {
          return;
        }
      } catch {
        // Ignore sessionStorage errors
      }

      setLatest(serverVersion);

      if (startedForVersionRef.current !== serverVersion.versionCode) {
        startedForVersionRef.current = serverVersion.versionCode;
        void startAutoDownloadAndInstall(serverVersion);
      }
    };

    void setup();

    return () => {
      active = false;
      if (progressHandle) {
        void progressHandle.remove();
      }
    };
  }, [startAutoDownloadAndInstall]);

  // Automatically resume installing right after user enables "Allow from this source" in Android Settings
  useEffect(() => {
    if (!isNativeApp() || !latest) return;

    const checkOnResume = async () => {
      if (!awaitingSettingsReturnRef.current) return;
      const info = await getInstalledAppInfo();
      if (info?.canRequestPackageInstalls) {
        awaitingSettingsReturnRef.current = false;
        void runInstall(latest.versionCode);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkOnResume();
      }
    };

    window.addEventListener('focus', checkOnResume);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', checkOnResume);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [latest, runInstall]);

  if (!isNativeApp() || !latest || dismissed || stage === 'idle') {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISSED_VERSION_KEY, String(latest.versionCode));
    } catch {
      // Ignore storage issues
    }
  };

  const handleAllowPermission = async () => {
    awaitingSettingsReturnRef.current = true;
    await openNativeInstallSettings();
  };

  const totalMb =
    (progress.totalBytes || latest.apkSizeBytes) > 0
      ? ((progress.totalBytes || latest.apkSizeBytes) / (1024 * 1024)).toFixed(1)
      : null;
  const receivedMb = (progress.receivedBytes / (1024 * 1024)).toFixed(1);

  return (
    <div
      role="dialog"
      aria-label="Splitt app update"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] inset-x-4 sm:left-auto sm:right-6 sm:w-[380px] z-[60] rounded-[24px] bg-[#14141A] text-white border border-[#BAF93A]/45 shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#BAF93A] text-[#14141A] flex items-center justify-center shrink-0">
            {stage === 'downloading' || stage === 'installing' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : stage === 'needs_permission' ? (
              <ShieldCheck className="w-4 h-4" />
            ) : stage === 'error' ? (
              <AlertCircle className="w-4 h-4" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-display font-bold text-sm truncate">
                Splitt v{latest.versionName} Update
              </p>
              <span className="px-2 py-0.5 rounded-full bg-white/10 text-[#BAF93A] font-mono text-[10px] font-bold shrink-0">
                v{installedVersionName} → v{latest.versionName}
              </span>
            </div>
            <p className="text-[11px] text-white/70 truncate">
              {stage === 'downloading'
                ? totalMb
                  ? `Downloading automatically (${receivedMb} / ${totalMb} MB)`
                  : `Downloading automatically (${receivedMb} MB)`
                : stage === 'needs_permission'
                  ? 'Allow Splitt once to install updates automatically'
                  : stage === 'installing'
                    ? 'Opening Android package installer…'
                    : stage === 'error'
                      ? errorMessage || 'Update download paused'
                      : 'Update downloaded and verified — ready to install'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss update notification"
          className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {stage === 'downloading' && (
        <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#BAF93A] transition-all duration-200"
            style={{ width: `${Math.max(6, progress.percent)}%` }}
          />
        </div>
      )}

      {stage !== 'downloading' && (
        <div className="flex items-center gap-2 pt-0.5">
          {stage === 'needs_permission' ? (
            <button
              type="button"
              onClick={() => void handleAllowPermission()}
              className="flex-1 min-h-[40px] px-4 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Allow &amp; Install</span>
            </button>
          ) : stage === 'error' ? (
            <button
              type="button"
              onClick={() => void startAutoDownloadAndInstall(latest)}
              className="flex-1 min-h-[40px] px-4 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] text-[#14141A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>Retry Update</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void runInstall(latest.versionCode)}
              disabled={stage === 'installing'}
              className="flex-1 min-h-[40px] px-4 rounded-full bg-[#BAF93A] hover:bg-[#aef02b] disabled:opacity-75 text-[#14141A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>Install v{latest.versionName}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-[40px] px-3.5 rounded-full border border-white/15 hover:bg-white/10 text-xs font-semibold text-white/80 transition-colors cursor-pointer"
          >
            Later
          </button>
        </div>
      )}
    </div>
  );
}
