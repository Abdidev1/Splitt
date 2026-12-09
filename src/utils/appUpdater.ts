import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getApiUrl, isNativeApp } from './apiBase.ts';

export interface InstalledAppInfo {
  packageName: string;
  versionCode: number;
  versionName: string;
  canRequestPackageInstalls: boolean;
}

export interface ServerAppVersion {
  versionCode: number;
  versionName: string;
  apkSizeBytes: number;
  apkAvailable: boolean;
  downloadPath: string;
  releaseNotes?: string;
}

export interface UpdateProgressEvent {
  receivedBytes: number;
  totalBytes: number;
  percent: number;
}

interface AppUpdaterPluginInterface {
  getAppInfo(): Promise<InstalledAppInfo>;
  cleanupOldUpdates(): Promise<{ cleaned: boolean }>;
  openInstallSettings(): Promise<{ opened: boolean }>;
  downloadUpdate(options: {
    url: string;
    versionCode: number;
    expectedBytes?: number;
  }): Promise<{
    ready: boolean;
    bytes: number;
    canRequestPackageInstalls: boolean;
  }>;
  installUpdate(options: { versionCode: number }): Promise<{
    launched: boolean;
    needsPermission: boolean;
  }>;
  addListener(
    eventName: 'updateProgress',
    listenerFunc: (event: UpdateProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const NativeAppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');

export async function getInstalledAppInfo(): Promise<InstalledAppInfo | null> {
  if (!isNativeApp()) return null;
  try {
    return await NativeAppUpdater.getAppInfo();
  } catch {
    return null;
  }
}

export async function cleanupNativeUpdateCache(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await NativeAppUpdater.cleanupOldUpdates();
  } catch {
    // Ignore cleanup errors
  }
}

export async function fetchLatestAppVersion(): Promise<ServerAppVersion | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    let usedStaticFallback = false;
    let res = await fetch(getApiUrl(`/api/app-version?t=${Date.now()}`), {
      cache: 'no-store',
      signal: controller.signal,
    });
    const apiCt = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !apiCt.includes('application/json')) {
      res = await fetch(getApiUrl(`/app-version.json?t=${Date.now()}`), {
        cache: 'no-store',
        signal: controller.signal,
      });
      usedStaticFallback = true;
    }
    const finalCt = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !finalCt.includes('application/json')) return null;
    const data = (await res.json()) as Partial<ServerAppVersion>;
    if (typeof data.versionCode !== 'number' || typeof data.versionName !== 'string') {
      return null;
    }
    return {
      versionCode: data.versionCode,
      versionName: data.versionName,
      apkSizeBytes: typeof data.apkSizeBytes === 'number' ? data.apkSizeBytes : 0,
      apkAvailable: Boolean(data.apkAvailable),
      downloadPath: usedStaticFallback ? '/Splitt.apk' : data.downloadPath || '/api/download-apk',
      releaseNotes: data.releaseNotes,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function onNativeUpdateProgress(
  listener: (event: UpdateProgressEvent) => void
): Promise<PluginListenerHandle> {
  return NativeAppUpdater.addListener('updateProgress', listener);
}

export async function downloadNativeUpdate(
  latest: ServerAppVersion
): Promise<{
  ready: boolean;
  bytes: number;
  canRequestPackageInstalls: boolean;
}> {
  const downloadUrl = getApiUrl(latest.downloadPath || '/api/download-apk');
  return NativeAppUpdater.downloadUpdate({
    url: downloadUrl,
    versionCode: latest.versionCode,
    expectedBytes: latest.apkSizeBytes > 0 ? latest.apkSizeBytes : undefined,
  });
}

export async function installNativeUpdate(versionCode: number) {
  return NativeAppUpdater.installUpdate({ versionCode });
}

export async function openNativeInstallSettings() {
  return NativeAppUpdater.openInstallSettings();
}
