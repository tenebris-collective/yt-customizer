package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Log;
import android.webkit.MimeTypeMap;

import org.mozilla.geckoview.WebResponse;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Files a page gives to download (also the settings page's "Save to a file" backup).
 *
 * They go into the phone's public Downloads folder (Android 10 and newer), or on Android 8
 * and 9 into the app's own folder on the phone's storage, so that no storage permission is
 * needed. A short message tells the file's name.
 *
 * Nothing is saved without a yes: a page can start a download by itself, and the question
 * names the file and where it comes from.
 */
final class Downloads {
    private static final String TAG = "YTC";
    private static final Pattern NAME_STAR = Pattern.compile("filename\\*\\s*=\\s*([^']*)'[^']*'([^;]+)", Pattern.CASE_INSENSITIVE);
    private static final Pattern NAME = Pattern.compile("filename\\s*=\\s*\"?([^\";]+)\"?", Pattern.CASE_INSENSITIVE);

    private Downloads() {}

    /** `page`: the site (or extension) whose page the download started on. */
    static void save(Activity activity, WebResponse response, String page) {
        Context app = activity.getApplicationContext();
        String disposition = header(response.headers, "Content-Disposition");
        String type = header(response.headers, "Content-Type");
        if (type != null) type = type.split(";")[0].trim().toLowerCase(Locale.ROOT);
        String name = fileName(disposition, response.uri, type);
        String mime = typeFor(name, type);
        InputStream body = response.body;
        if (body == null) {
            Engine.say(app, app.getString(R.string.download_failed, name));
            return;
        }
        if (activity.isFinishing() || activity.isDestroyed()) {
            close(body);
            return;
        }
        // The file's own site, where its address tells one; else the page it started on.
        Uri address = response.uri == null ? null : Uri.parse(response.uri);
        String from = address != null && address.getHost() != null && address.getScheme() != null
                && address.getScheme().toLowerCase(Locale.ROOT).startsWith("http") ? address.getHost() : page;
        String size = size(app, header(response.headers, "Content-Length"));
        String text = size == null ? app.getString(R.string.download_text, name, from)
                : app.getString(R.string.download_text_size, name, from, size);
        boolean[] yes = {false};
        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.download_title)
                .setMessage(text)
                .setPositiveButton(R.string.save, (d, w) -> yes[0] = true)
                .setNegativeButton(R.string.cancel, null)
                .create();
        dialog.setOwnerActivity(activity);
        dialog.setOnDismissListener(d -> {
            sAsking.remove(dialog);
            if (yes[0]) start(app, name, mime, body);
            else close(body);
        });
        sAsking.add(dialog);
        dialog.show();
    }

    // The questions on the screen now (used on the screen's thread only).
    private static final java.util.List<AlertDialog> sAsking = new java.util.ArrayList<>();

    /** The screen is closing: its open questions go with it, and their files are not saved. */
    static void forget(Activity activity) {
        for (AlertDialog dialog : new java.util.ArrayList<>(sAsking)) {
            if (dialog.getOwnerActivity() == activity) dialog.dismiss();
        }
    }

    private static void close(InputStream body) {
        // Closing can wait for the network too.
        new Thread(() -> {
            try {
                body.close();
            } catch (IOException | RuntimeException ignored) {
                // nothing more to do
            }
        }, "download-cancel").start();
    }

    private static String size(Context app, String length) {
        try {
            long n = length == null ? -1 : Long.parseLong(length.trim());
            return n > 0 ? android.text.format.Formatter.formatShortFileSize(app, n) : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static void start(Context app, String name, String mime, InputStream body) {
        Handler ui = new Handler(Looper.getMainLooper());
        // Reading the body waits for the network: not on the screen's thread.
        new Thread(() -> {
            String saved = null;
            try {
                saved = write(app, name, mime, body);
            } catch (IOException | RuntimeException e) {
                Log.w(TAG, "download failed: " + name, e);
            } finally {
                try {
                    body.close();
                } catch (IOException ignored) {
                    // nothing more to do
                }
            }
            String text = saved != null
                    ? app.getString(R.string.download_done, saved)
                    : app.getString(R.string.download_failed, name);
            ui.post(() -> Engine.say(app, text));
        }, "download").start();
    }

    // Returns the name the file got.
    private static String write(Context app, String name, String mime, InputStream body) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = app.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, mime);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri item = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (item == null) throw new IOException("no place in Downloads");
            try (OutputStream out = resolver.openOutputStream(item)) {
                if (out == null) throw new IOException("cannot write");
                copy(body, out);
            } catch (IOException | RuntimeException e) {
                resolver.delete(item, null, null);
                throw e;
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(item, values, null, null);
            // Android may have changed the name (a file of that name was there already).
            try (android.database.Cursor c = resolver.query(item,
                    new String[] {MediaStore.Downloads.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) return c.getString(0);
            }
            return name;
        }
        File dir = app.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) throw new IOException("no storage");
        dir.mkdirs();
        File file = free(dir, name);
        try (OutputStream out = new FileOutputStream(file)) {
            copy(body, out);
        }
        return file.getName();
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
    }

    // "name.json" is taken: "name (1).json", and so on.
    private static File free(File dir, String name) {
        File f = new File(dir, name);
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; f.exists(); i++) f = new File(dir, base + " (" + i + ")" + ext);
        return f;
    }

    private static String header(Map<String, String> headers, String key) {
        if (headers == null) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(key)) return e.getValue();
        }
        return null;
    }

    // The name the site gave, else the last part of the address, else "download".
    static String fileName(String disposition, String uri, String type) {
        String name = null;
        if (disposition != null) {
            Matcher m = NAME_STAR.matcher(disposition);
            if (m.find()) {
                try {
                    name = URLDecoder.decode(m.group(2).trim(), m.group(1).isEmpty() ? "UTF-8" : m.group(1));
                } catch (Exception e) {
                    name = null;
                }
            }
            if (name == null) {
                m = NAME.matcher(disposition);
                if (m.find()) name = m.group(1).trim();
            }
        }
        if ((name == null || name.isEmpty()) && uri != null && !uri.startsWith("blob:") && !uri.startsWith("data:")) {
            String last = Uri.parse(uri).getLastPathSegment();
            if (last != null) name = last;
        }
        if (name == null || name.isEmpty()) name = "download";
        // No characters that do not show but change how a name reads (they can make
        // "...fdp.apk" look like "...kpa.pdf"). No folders, no characters Android's file
        // names do not allow.
        name = name.replaceAll("[\\p{Cf}\\p{Zl}\\p{Zp}]", "");
        name = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        // No dots or spaces at the end: such a name has no ending to go by, and Android's
        // file store would add one of its own after them.
        name = name.replaceAll("[. ]+$", "");
        if (name.isEmpty()) name = "download";
        if (name.startsWith(".")) name = "_" + name;
        if (name.length() > 120) name = name.substring(name.length() - 120);
        if (!name.contains(".") && type != null) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
            if (ext != null) name = name + "." + ext;
        }
        return name;
    }

    // The type the file is stored under goes by the name the user was shown: where the two
    // do not agree, Android's file store adds an ending of its own ("a.txt" sent as JSON
    // became "a.txt.json"). Only a name without an ending takes the type the site gave.
    private static String typeFor(String name, String type) {
        int dot = name.lastIndexOf('.');
        if (dot > 0 && dot < name.length() - 1) return guessType(name);
        return type != null && !type.isEmpty() ? type : "application/octet-stream";
    }

    private static String guessType(String name) {
        int dot = name.lastIndexOf('.');
        String t = dot >= 0 ? MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT)) : null;
        return t != null ? t : "application/octet-stream";
    }
}
