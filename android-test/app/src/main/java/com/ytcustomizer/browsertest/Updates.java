package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Scanner;

/**
 * Updates of the app itself. The app does not come from a store, so nobody else brings them.
 *
 * Once a day, on Wi-Fi and while the phone charges, it reads a small file from the project's
 * page on GitHub that names the newest version, downloads that version and installs it, but
 * only while the app is not on the screen. Nothing about the user is sent. Android itself
 * refuses a file that is not signed with the same key as the installed app.
 *
 * From Android 12 on, this works without a question once the user has allowed the app to
 * install apps. Everywhere else the app asks when it is opened. Can be switched off in the menu.
 * Only the app that other people get does this (BuildConfig.UPDATE_URL is empty in the others).
 */
final class Updates {
    private static final String TAG = "YTC";
    private static final String PREFS = "updates";
    private static final String OFF = "off";
    private static final String NEEDS_USER = "needsUser";   // version Android wants the user to confirm
    private static final String ASKED_AT = "askedAt";
    private static final String GOING_ON = "goingOn";       // the user said yes and went to the phone's settings
    private static final int JOB_DAILY = 1;
    private static final int JOB_INSTALL = 2;
    private static final long DAY_MS = 24L * 60 * 60 * 1000;

    /** Whether the main screen can be seen; an update closes the app, so never then. */
    static volatile boolean visible;
    private static volatile boolean busy;

    private Updates() {}

    static boolean supported() {
        return !BuildConfig.UPDATE_URL.isEmpty();
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean on(Context c) {
        return supported() && !prefs(c).getBoolean(OFF, false);
    }

    private static File folder(Context c) {
        File f = new File(c.getNoBackupFilesDir(), "update");
        f.mkdirs();
        return f;
    }

    private static File ready(Context c) {
        return new File(folder(c), "ready.apk");
    }

    /** The waiting file's version, or null: only this app, and only something newer. */
    private static PackageInfo readyVersion(Context c) {
        File f = ready(c);
        if (!f.exists()) return null;
        PackageInfo p = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        if (p != null && c.getPackageName().equals(p.packageName) && p.versionCode > BuildConfig.VERSION_CODE) return p;
        f.delete();
        return null;
    }

    // ---- from the main screen ----

    static void onStart(Activity a) {
        visible = true;
        if (!on(a)) return;
        plan(a);
        boolean goingOn = prefs(a).getBoolean(GOING_ON, false);
        prefs(a).edit().remove(GOING_ON).apply();
        PackageInfo p = readyVersion(a);
        if (p == null) return;
        if (goingOn && a.getPackageManager().canRequestPackageInstalls()) {
            install(a);
            return;
        }
        boolean ask = !silent(a) || prefs(a).getInt(NEEDS_USER, 0) == p.versionCode;
        if (ask && System.currentTimeMillis() - prefs(a).getLong(ASKED_AT, 0) > DAY_MS) ask(a, p.versionName);
    }

    static void onStop(Context c) {
        visible = false;
        if (!on(c) || !silent(c) || !ready(c).exists()) return;
        // A file is waiting: install it once the app has been left for a while.
        c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(JOB_INSTALL, new ComponentName(c, Job.class))
                .setMinimumLatency(10 * 60 * 1000).setOverrideDeadline(6 * 60 * 60 * 1000).build());
    }

    private static boolean silent(Context c) {
        return Build.VERSION.SDK_INT >= 31 && c.getPackageManager().canRequestPackageInstalls();
    }

    private static void plan(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(JOB_DAILY) != null) return;
        s.schedule(new JobInfo.Builder(JOB_DAILY, new ComponentName(c, Job.class))
                .setPeriodic(DAY_MS)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                .setRequiresCharging(true)
                .build());
    }

    private static void ask(Activity a, String version) {
        prefs(a).edit().putLong(ASKED_AT, System.currentTimeMillis()).apply();
        boolean allowed = a.getPackageManager().canRequestPackageInstalls();
        new AlertDialog.Builder(a)
                .setTitle(a.getString(R.string.app_update_title, version))
                .setMessage(allowed ? R.string.app_update_text : R.string.app_update_text_allow)
                .setNegativeButton(R.string.app_update_later, null)
                .setPositiveButton(R.string.app_update_now, (d, w) -> {
                    if (allowed) {
                        install(a);
                        return;
                    }
                    prefs(a).edit().putBoolean(GOING_ON, true).apply();
                    try {
                        a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + a.getPackageName())));
                    } catch (RuntimeException e) {
                        Log.w(TAG, "no screen for that permission", e);
                    }
                })
                .show();
    }

    /** The menu's "Updates": which version this is, look now, on or off. */
    static void show(Activity a) {
        boolean on = on(a);
        new AlertDialog.Builder(a)
                .setTitle(a.getString(R.string.app_updates_title, BuildConfig.VERSION_NAME))
                .setMessage(on ? R.string.app_updates_on : R.string.app_updates_off)
                .setPositiveButton(R.string.app_updates_look, (d, w) -> look(a))
                .setNeutralButton(on ? R.string.app_updates_turn_off : R.string.app_updates_turn_on, (d, w) -> {
                    prefs(a).edit().putBoolean(OFF, on).apply();
                    if (on) {
                        a.getSystemService(JobScheduler.class).cancel(JOB_DAILY);
                        a.getSystemService(JobScheduler.class).cancel(JOB_INSTALL);
                        ready(a).delete();
                    } else plan(a);
                })
                .setNegativeButton(R.string.close, null)
                .show();
    }

    private static void look(Activity a) {
        Context app = a.getApplicationContext();
        Engine.say(a, a.getString(R.string.app_updates_looking));
        new Thread(() -> {
            String problem = null;
            boolean found = false;
            try {
                found = fetch(app, () -> false);
            } catch (Exception e) {
                Log.w(TAG, "looking for an update failed", e);
                problem = app.getString(R.string.app_updates_failed);
            }
            String say = problem != null ? problem : found ? null : app.getString(R.string.app_updates_none);
            new Handler(Looper.getMainLooper()).post(() -> {
                if (say != null) {
                    Engine.say(app, say);
                    return;
                }
                PackageInfo p = readyVersion(app);
                if (p != null && visible && !a.isFinishing() && !a.isDestroyed()) ask(a, p.versionName);
            });
        }, "update").start();
    }

    // ---- finding and downloading ----

    interface Stopped {
        boolean now();
    }

    private static HttpURLConnection open(String address, long from) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        // Android's own name for itself would tell the phone's model.
        c.setRequestProperty("User-Agent", "YT-app");
        c.setRequestProperty("Accept-Encoding", "identity");
        if (from > 0) c.setRequestProperty("Range", "bytes=" + from + "-");
        return c;
    }

    /** True if a newer version waits in ready(). */
    private static boolean fetch(Context c, Stopped stopped) throws Exception {
        synchronized (Updates.class) {
            if (busy) return false;
            busy = true;
        }
        try {
            HttpURLConnection list = open(BuildConfig.UPDATE_URL, 0);
            JSONObject o;
            try {
                if (list.getResponseCode() == 404) return false;
                if (list.getResponseCode() != 200) throw new IOException("answer " + list.getResponseCode());
                try (Scanner s = new Scanner(list.getInputStream(), "UTF-8").useDelimiter("\\A")) {
                    o = new JSONObject(s.next());
                }
            } finally {
                list.disconnect();
            }
            int version = o.getInt("versionCode");
            if (version <= BuildConfig.VERSION_CODE) return false;
            PackageInfo have = readyVersion(c);
            if (have != null && have.versionCode >= version) return true;
            JSONObject file = o.getJSONObject("files").optJSONObject(BuildConfig.ABI);
            if (file == null) return false;
            String url = file.getString("url");
            long size = file.getLong("size");
            String sum = file.getString("sha256");
            if (!url.startsWith(BuildConfig.UPDATE_FROM)) throw new IOException("unexpected address");
            if (size <= 0 || size > 600L << 20) throw new IOException("unexpected size");

            File part = new File(folder(c), "part-" + version);
            for (File f : folder(c).listFiles()) if (!f.equals(part)) f.delete();
            if (part.length() > size) part.delete();
            // Room for the file, and for Android's own copy while it installs.
            if (folder(c).getUsableSpace() < size * 3) throw new IOException("not enough room");
            if (part.length() < size) {
                HttpURLConnection get = open(url, part.length());
                try {
                    int code = get.getResponseCode();
                    if (code != 200 && code != 206) throw new IOException("answer " + code);
                    try (InputStream in = get.getInputStream(); OutputStream out = new FileOutputStream(part, code == 206)) {
                        copy(in, out, size - (code == 206 ? part.length() : 0), stopped);
                    }
                } finally {
                    get.disconnect();
                }
            }
            if (part.length() != size || !sum.equalsIgnoreCase(sha256(part))) {
                part.delete();
                throw new IOException("the file is damaged");
            }
            if (!part.renameTo(ready(c))) throw new IOException("could not keep the file");
            return readyVersion(c) != null;
        } finally {
            busy = false;
        }
    }

    private static void copy(InputStream in, OutputStream out, long most, Stopped stopped) throws IOException {
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) > 0; ) {
            if (stopped.now()) throw new IOException("stopped");
            if ((most -= n) < 0) throw new IOException("longer than it should be");
            out.write(b, 0, n);
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) d.update(b, 0, n);
        }
        StringBuilder s = new StringBuilder();
        for (byte x : d.digest()) s.append(String.format("%02x", x));
        return s.toString();
    }

    // ---- installing ----

    /** Hands the waiting file to Android, which checks its signature. */
    private static void install(Context context) {
        Context c = context.getApplicationContext();
        new Thread(() -> {
            PackageInstaller installer = c.getPackageManager().getPackageInstaller();
            int id = -1;
            try {
                File f = ready(c);
                for (PackageInstaller.SessionInfo old : installer.getMySessions()) installer.abandonSession(old.getSessionId());
                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                p.setAppPackageName(c.getPackageName());
                p.setSize(f.length());
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                id = installer.createSession(p);
                try (PackageInstaller.Session s = installer.openSession(id)) {
                    try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("app", 0, f.length())) {
                        copy(in, out, f.length(), () -> false);
                        s.fsync(out);
                    }
                    Intent back = new Intent(c, Result.class);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    s.commit(PendingIntent.getBroadcast(c, id, back, flags).getIntentSender());
                }
            } catch (Exception e) {
                Log.w(TAG, "the update could not be installed", e);
                if (id >= 0) try {
                    installer.abandonSession(id);
                } catch (RuntimeException ignored) {
                    // already gone
                }
            }
        }, "install").start();
    }

    /** What Android says about an install. After a success this app has been closed already. */
    public static final class Result extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent i) {
            int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
                PackageInfo p = readyVersion(c);
                if (visible && confirm != null) c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                else if (p != null) prefs(c).edit().putInt(NEEDS_USER, p.versionCode).apply();
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                Log.w(TAG, "update not installed: " + status + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                // The user's own "no" keeps the file; anything else is loaded anew next time.
                if (status != PackageInstaller.STATUS_FAILURE_ABORTED) ready(c).delete();
            }
        }
    }

    /** Android starts this at a good moment, also when the app is closed. */
    public static final class Job extends JobService {
        private volatile boolean stop;

        @Override
        public boolean onStartJob(JobParameters params) {
            if (!on(this)) return false;
            new Thread(() -> {
                try {
                    boolean have = params.getJobId() == JOB_INSTALL ? readyVersion(this) != null : fetch(this, () -> stop);
                    if (have && !visible && silent(this)) install(this);
                } catch (Exception e) {
                    Log.w(TAG, "looking for an update failed", e);
                }
                jobFinished(params, false);
            }, "update").start();
            return true;
        }

        @Override
        public boolean onStopJob(JobParameters params) {
            stop = true;
            return true;
        }
    }
}
