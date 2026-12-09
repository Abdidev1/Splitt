package app.splitt.billsplitter;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final ExecutorService DOWNLOAD_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final int CHUNK_SIZE = 4 * 1024 * 1024;
    private final AtomicBoolean isDownloading = new AtomicBoolean(false);

    private boolean canInstallPackages(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return context.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private File getUpdatesDir(Context context) {
        return new File(context.getCacheDir(), "updates");
    }

    private static boolean hasApkZipHeader(File file) {
        if (!file.exists() || file.length() < 1_000_000L) {
            return false;
        }
        byte[] header = new byte[2];
        try (FileInputStream fis = new FileInputStream(file)) {
            int read = fis.read(header);
            return read == 2 && header[0] == 0x50 && header[1] == 0x4B;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static void deleteDirectoryContents(File dir, File keepFile) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) {
            return;
        }
        File[] files = dir.listFiles();
        if (files == null) {
            return;
        }
        for (File f : files) {
            if (keepFile != null && f.getAbsolutePath().equals(keepFile.getAbsolutePath())) {
                continue;
            }
            if (f.isDirectory()) {
                deleteDirectoryContents(f, null);
            }
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.reject("App context unavailable.");
                return;
            }
            PackageInfo pInfo = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pInfo.getLongVersionCode()
                : (long) pInfo.versionCode;
            String versionName = pInfo.versionName != null ? pInfo.versionName : "1.0";

            JSObject res = new JSObject();
            res.put("packageName", context.getPackageName());
            res.put("versionCode", (int) versionCode);
            res.put("versionName", versionName);
            res.put("canRequestPackageInstalls", canInstallPackages(context));
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Failed to read installed app version: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void cleanupOldUpdates(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                deleteDirectoryContents(getUpdatesDir(context), null);
            }
            JSObject res = new JSObject();
            res.put("cleaned", true);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Cleanup failed: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        Context context = getContext();
        Activity activity = getActivity();
        if (context == null || activity == null) {
            call.reject("Activity unavailable.");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(intent);
                    JSObject res = new JSObject();
                    res.put("opened", true);
                    call.resolve(res);
                } catch (Exception ex) {
                    call.reject("Could not open install settings: " + ex.getMessage(), ex);
                }
            });
        } else {
            JSObject res = new JSObject();
            res.put("opened", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void downloadUpdate(PluginCall call) {
        final String baseUrl = call.getString("url", "");
        final int targetVersionCode = call.getInt("versionCode", 0);
        final long expectedBytesHint = call.getLong("expectedBytes", 0L);

        if (baseUrl == null || (!baseUrl.startsWith("https://") && !baseUrl.startsWith("http://"))) {
            call.reject("Invalid APK download URL.");
            return;
        }

        if (!isDownloading.compareAndSet(false, true)) {
            call.reject("An update download is already in progress.");
            return;
        }

        DOWNLOAD_EXECUTOR.execute(() -> {
            File partFile = null;
            try {
                Context context = getContext();
                if (context == null) {
                    call.reject("App context unavailable.");
                    return;
                }

                File updatesDir = getUpdatesDir(context);
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    call.reject("Could not create update cache folder.");
                    return;
                }

                String fileName = "Splitt-v" + Math.max(0, targetVersionCode) + ".apk";
                File finalFile = new File(updatesDir, fileName);

                // Reuse already-downloaded verified APK for this exact versionCode if size matches
                if (hasApkZipHeader(finalFile) && (expectedBytesHint <= 0 || finalFile.length() == expectedBytesHint)) {
                    deleteDirectoryContents(updatesDir, finalFile);
                    JSObject done = new JSObject();
                    done.put("ready", true);
                    done.put("bytes", finalFile.length());
                    done.put("canRequestPackageInstalls", canInstallPackages(context));
                    call.resolve(done);
                    return;
                }

                deleteDirectoryContents(updatesDir, null);
                partFile = new File(updatesDir, fileName + ".part");
                long offset = 0L;
                long knownTotalBytes = expectedBytesHint;
                long cacheBust = System.currentTimeMillis();
                long lastEmitTime = 0L;
                boolean checkedMagic = false;

                try (FileOutputStream fos = new FileOutputStream(partFile, false)) {
                    while (true) {
                        String sep = baseUrl.contains("?") ? "&" : "?";
                        String chunkUrl = baseUrl + sep + "offset=" + offset + "&limit=" + CHUNK_SIZE + "&t=" + cacheBust;
                        HttpURLConnection conn = (HttpURLConnection) new URL(chunkUrl).openConnection();
                        conn.setRequestMethod("GET");
                        conn.setConnectTimeout(15_000);
                        conn.setReadTimeout(45_000);
                        conn.setInstanceFollowRedirects(true);
                        conn.setRequestProperty("Accept-Encoding", "identity");
                        conn.setRequestProperty("Cache-Control", "no-store");

                        int status = conn.getResponseCode();
                        if (status == HttpURLConnection.HTTP_NO_CONTENT) {
                            conn.disconnect();
                            break;
                        }
                        if (status < 200 || status >= 300) {
                            conn.disconnect();
                            throw new IllegalStateException("Update server returned HTTP " + status);
                        }

                        String headerTotal = conn.getHeaderField("X-APK-Total-Bytes");
                        if (headerTotal != null && !headerTotal.trim().isEmpty()) {
                            try {
                                long parsedTotal = Long.parseLong(headerTotal.trim());
                                if (parsedTotal > 0) {
                                    knownTotalBytes = parsedTotal;
                                }
                            } catch (NumberFormatException ignored) {}
                        }

                        long chunkReceived = 0L;
                        try (InputStream in = new BufferedInputStream(conn.getInputStream())) {
                            byte[] buffer = new byte[32 * 1024];
                            int read;
                            while ((read = in.read(buffer)) != -1) {
                                if (!checkedMagic) {
                                    if (read < 2 || buffer[0] != 0x50 || buffer[1] != 0x4B) {
                                        throw new IllegalStateException("Server did not return a valid Android APK package.");
                                    }
                                    checkedMagic = true;
                                }
                                fos.write(buffer, 0, read);
                                offset += read;
                                chunkReceived += read;

                                long now = System.currentTimeMillis();
                                if (now - lastEmitTime >= 180) {
                                    lastEmitTime = now;
                                    JSObject progress = new JSObject();
                                    progress.put("receivedBytes", offset);
                                    progress.put("totalBytes", knownTotalBytes);
                                    int percent = knownTotalBytes > 0
                                        ? (int) Math.min(99, Math.round((offset * 100.0) / knownTotalBytes))
                                        : 0;
                                    progress.put("percent", percent);
                                    notifyListeners("updateProgress", progress);
                                }
                            }
                        } finally {
                            conn.disconnect();
                        }

                        if (chunkReceived == 0L) {
                            break;
                        }
                        if (knownTotalBytes > 0 && offset >= knownTotalBytes) {
                            break;
                        }
                    }
                    fos.flush();
                }

                if (offset < 1_000_000L || (knownTotalBytes > 0 && offset != knownTotalBytes)) {
                    throw new IllegalStateException("Incomplete APK download (" + offset + " bytes).");
                }

                if (finalFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                }
                if (!partFile.renameTo(finalFile)) {
                    throw new IllegalStateException("Could not finalize downloaded APK file.");
                }
                if (!hasApkZipHeader(finalFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    finalFile.delete();
                    throw new IllegalStateException("Downloaded APK failed verification.");
                }

                JSObject progressDone = new JSObject();
                progressDone.put("receivedBytes", finalFile.length());
                progressDone.put("totalBytes", finalFile.length());
                progressDone.put("percent", 100);
                notifyListeners("updateProgress", progressDone);

                JSObject res = new JSObject();
                res.put("ready", true);
                res.put("bytes", finalFile.length());
                res.put("canRequestPackageInstalls", canInstallPackages(context));
                call.resolve(res);
            } catch (Exception ex) {
                if (partFile != null && partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                call.reject("Update download failed: " + ex.getMessage(), ex);
            } finally {
                isDownloading.set(false);
            }
        });
    }

    @PluginMethod
    public void installUpdate(PluginCall call) {
        final int targetVersionCode = call.getInt("versionCode", 0);
        try {
            Context context = getContext();
            Activity activity = getActivity();
            if (context == null || activity == null) {
                call.reject("Activity unavailable.");
                return;
            }

            if (!canInstallPackages(context)) {
                JSObject res = new JSObject();
                res.put("launched", false);
                res.put("needsPermission", true);
                call.resolve(res);
                return;
            }

            File updatesDir = getUpdatesDir(context);
            File apkFile = new File(updatesDir, "Splitt-v" + Math.max(0, targetVersionCode) + ".apk");
            if (!hasApkZipHeader(apkFile)) {
                File[] files = updatesDir.listFiles();
                apkFile = null;
                if (files != null) {
                    for (File f : files) {
                        if (f.getName().endsWith(".apk") && hasApkZipHeader(f)) {
                            apkFile = f;
                            break;
                        }
                    }
                }
            }

            if (apkFile == null || !apkFile.exists()) {
                call.reject("Update package not found. Please download the update again.");
                return;
            }

            Uri apkUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apkFile
            );

            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(installIntent);
                    JSObject res = new JSObject();
                    res.put("launched", true);
                    res.put("needsPermission", false);
                    call.resolve(res);
                } catch (Exception ex) {
                    call.reject("Could not open Android installer: " + ex.getMessage(), ex);
                }
            });
        } catch (Exception ex) {
            call.reject("Failed to launch installer: " + ex.getMessage(), ex);
        }
    }
}
