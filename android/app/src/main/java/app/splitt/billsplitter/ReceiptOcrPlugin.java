package app.splitt.billsplitter;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Point;
import android.graphics.Rect;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ReceiptOcr")
public class ReceiptOcrPlugin extends Plugin {
    private static final ExecutorService IO_EXECUTOR = Executors.newSingleThreadExecutor();
    private volatile TextRecognizer recognizer;

    private TextRecognizer getRecognizer() {
        if (recognizer == null) {
            synchronized (this) {
                if (recognizer == null) {
                    recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                }
            }
        }
        return recognizer;
    }

    private static byte[] decodeBase64Png(String rawPayload) {
        String clean = rawPayload == null ? "" : rawPayload.trim();
        int commaIdx = clean.indexOf(',');
        if (clean.startsWith("data:") && commaIdx >= 0) {
            clean = clean.substring(commaIdx + 1);
        }
        return Base64.decode(clean, Base64.DEFAULT);
    }

    private static String sanitizeFileName(String rawName) {
        String name = rawName == null ? "splitt-receipt.png" : rawName.trim();
        name = name.replaceAll("[^a-zA-Z0-9._-]", "-");
        if (name.isEmpty()) {
            name = "splitt-receipt.png";
        }
        if (!name.toLowerCase().endsWith(".png")) {
            name = name + ".png";
        }
        return name;
    }

    @PluginMethod
    public void saveReceiptPng(PluginCall call) {
        final String imageBase64 = call.getString("imageBase64", "");
        if (imageBase64 == null || imageBase64.isEmpty()) {
            call.reject("Missing receipt image data.");
            return;
        }
        final String safeFileName = sanitizeFileName(call.getString("fileName", "splitt-receipt.png"));

        IO_EXECUTOR.execute(() -> {
            try {
                byte[] pngBytes = decodeBase64Png(imageBase64);
                Context context = getContext();
                if (context == null) {
                    call.reject("App context unavailable.");
                    return;
                }

                String savedLocation = "";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = context.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeFileName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "image/png");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Splitt");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        call.reject("Could not create MediaStore entry for receipt image.");
                        return;
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            call.reject("Could not open MediaStore stream.");
                            return;
                        }
                        out.write(pngBytes);
                        out.flush();
                    }
                    values.clear();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    savedLocation = "Pictures/Splitt/" + safeFileName;
                } else {
                    File targetDir = new File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                        "Splitt"
                    );
                    File outFile = null;
                    if (targetDir.exists() || targetDir.mkdirs()) {
                        outFile = new File(targetDir, safeFileName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(pngBytes);
                            fos.flush();
                            savedLocation = "Pictures/Splitt/" + safeFileName;
                        } catch (Exception ignored) {
                            outFile = null;
                        }
                    } else {
                        savedLocation = "";
                    }

                    if (outFile == null) {
                        File fallbackDir = context.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                        if (fallbackDir == null) {
                            fallbackDir = context.getCacheDir();
                        }
                        if (!fallbackDir.exists()) {
                            fallbackDir.mkdirs();
                        }
                        outFile = new File(fallbackDir, safeFileName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(pngBytes);
                            fos.flush();
                        }
                        savedLocation = outFile.getAbsolutePath();
                    }

                    MediaScannerConnection.scanFile(
                        context,
                        new String[] { outFile.getAbsolutePath() },
                        new String[] { "image/png" },
                        null
                    );
                }

                JSObject res = new JSObject();
                res.put("saved", true);
                res.put("fileName", safeFileName);
                res.put("location", savedLocation);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("Failed to save receipt PNG: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void shareReceiptPng(PluginCall call) {
        final String imageBase64 = call.getString("imageBase64", "");
        if (imageBase64 == null || imageBase64.isEmpty()) {
            call.reject("Missing receipt image data.");
            return;
        }
        final String safeFileName = sanitizeFileName(call.getString("fileName", "splitt-receipt.png"));
        final String shareTitle = call.getString("title", "Share Receipt Split");

        IO_EXECUTOR.execute(() -> {
            try {
                byte[] pngBytes = decodeBase64Png(imageBase64);
                Context context = getContext();
                Activity activity = getActivity();
                if (context == null || activity == null) {
                    call.reject("Activity context unavailable.");
                    return;
                }

                File shareDir = new File(context.getCacheDir(), "shared_receipts");
                if (!shareDir.exists()) {
                    shareDir.mkdirs();
                } else {
                    File[] existing = shareDir.listFiles();
                    if (existing != null) {
                        for (File oldFile : existing) {
                            if (oldFile.isFile()) {
                                // Keep cache spotless before writing the fresh share image
                                oldFile.delete();
                            }
                        }
                    }
                }

                File outFile = new File(shareDir, safeFileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(pngBytes);
                    fos.flush();
                }

                Uri contentUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    outFile
                );

                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("image/png");
                sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                sendIntent.setClipData(ClipData.newRawUri("", contentUri));
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(sendIntent, shareTitle);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                activity.runOnUiThread(() -> {
                    try {
                        activity.startActivity(chooser);
                        JSObject res = new JSObject();
                        res.put("shared", true);
                        call.resolve(res);
                    } catch (Exception ex) {
                        call.reject("Could not open share sheet: " + ex.getMessage(), ex);
                    }
                });
            } catch (Exception ex) {
                call.reject("Failed to prepare receipt share: " + ex.getMessage(), ex);
            }
        });
    }

    @PluginMethod
    public void recognizeReceipt(PluginCall call) {
        final String imageBase64 = call.getString("imageBase64", "");
        if (imageBase64 == null || imageBase64.isEmpty()) {
            call.reject("Missing imageBase64 payload.");
            return;
        }

        IO_EXECUTOR.execute(() -> {
            Bitmap bitmap = null;
            try {
                byte[] decodedBytes = Base64.decode(imageBase64, Base64.DEFAULT);
                bitmap = BitmapFactory.decodeByteArray(decodedBytes, 0, decodedBytes.length);
                if (bitmap == null) {
                    call.reject("Could not decode receipt image on device.");
                    return;
                }

                final int imgWidth = bitmap.getWidth();
                final int imgHeight = bitmap.getHeight();
                final Bitmap bitmapToRecycle = bitmap;
                InputImage inputImage = InputImage.fromBitmap(bitmap, 0);

                getRecognizer()
                    .process(inputImage)
                    .addOnSuccessListener(visionText -> {
                        try {
                            JSArray linesArray = new JSArray();
                            for (Text.TextBlock block : visionText.getTextBlocks()) {
                                for (Text.Line line : block.getLines()) {
                                    String lineText = line.getText();
                                    if (lineText == null || lineText.trim().isEmpty()) {
                                        continue;
                                    }
                                    Rect box = line.getBoundingBox();
                                    if (box == null) {
                                        continue;
                                    }
                                    double angleDeg = 0.0;
                                    Point[] corners = line.getCornerPoints();
                                    if (corners != null && corners.length >= 2) {
                                        double dx = corners[1].x - corners[0].x;
                                        double dy = corners[1].y - corners[0].y;
                                        if (Math.hypot(dx, dy) > 4.0) {
                                            angleDeg = Math.toDegrees(Math.atan2(dy, dx));
                                        }
                                    }

                                    JSObject lineObj = new JSObject();
                                    lineObj.put("text", lineText.trim());
                                    lineObj.put("left", box.left);
                                    lineObj.put("top", box.top);
                                    lineObj.put("right", box.right);
                                    lineObj.put("bottom", box.bottom);
                                    lineObj.put("angle", angleDeg);
                                    linesArray.put(lineObj);
                                }
                            }

                            JSObject result = new JSObject();
                            result.put("text", visionText.getText() != null ? visionText.getText() : "");
                            result.put("width", imgWidth);
                            result.put("height", imgHeight);
                            result.put("lines", linesArray);
                            call.resolve(result);
                        } catch (Exception ex) {
                            call.reject("Failed to format OCR output: " + ex.getMessage(), ex);
                        } finally {
                            if (!bitmapToRecycle.isRecycled()) {
                                bitmapToRecycle.recycle();
                            }
                        }
                    })
                    .addOnFailureListener(err -> {
                        if (!bitmapToRecycle.isRecycled()) {
                            bitmapToRecycle.recycle();
                        }
                        call.reject("On-device OCR failed: " + err.getMessage(), err);
                    });
            } catch (Exception ex) {
                if (bitmap != null && !bitmap.isRecycled()) {
                    bitmap.recycle();
                }
                call.reject("Receipt image decode error: " + ex.getMessage(), ex);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (recognizer != null) {
            try {
                recognizer.close();
            } catch (Exception ignored) {}
            recognizer = null;
        }
    }
}
