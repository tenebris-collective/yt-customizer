package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.pm.PackageManager;
import android.net.Uri;

import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSession.PermissionDelegate;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;

/**
 * What a site may use.
 *
 * Allowed without a question: protected video (DRM), keeping its data (persistent storage),
 * and starting a video by itself (YouTube's "next video" must be able to start).
 * Asked, naming the site, with "Don't allow" as the default: camera, microphone, location,
 * and a frame asking for its cookies. Android's own permission question (camera,
 * location ...) comes only after the user said yes here.
 * Not allowed: notifications (this app has no way to show a site's notifications, so a
 * yes would promise something that never comes).
 */
final class Permissions implements PermissionDelegate {
    static final int REQUEST_ANDROID = 3;
    // The engine asks in two steps (Android permission, then the site's permission, in either
    // order). A "yes" given in the first step counts for the second if that asks the same
    // thing for the same site and comes this soon. It counts for nothing else: not for
    // another permission, and not for another site.
    private static final long YES_COUNTS_MS = 20_000;

    private static final class Yes {
        final String site;
        final int what;
        final long at = System.currentTimeMillis();

        Yes(String site, int what) {
            this.site = site;
            this.what = what;
        }
    }

    private final Activity activity;
    private final Map<GeckoSession, Yes> lastYes = new WeakHashMap<>();
    private Callback waitingAndroid;

    Permissions(Activity activity) {
        this.activity = activity;
    }

    // A yes counts once: for the one second step that belongs to it.
    private boolean saidYesJustNow(GeckoSession s, String site, int what) {
        Yes yes = lastYes.remove(s);
        return yes != null && yes.what == what && yes.site.equals(site)
                && System.currentTimeMillis() - yes.at < YES_COUNTS_MS;
    }

    private static String site(String uri) {
        return MainActivity.siteOf(uri);
    }

    private interface Answer {
        void given(boolean yes);
    }

    // The question, naming the site. Only a tap on "Allow" is a yes. `twoSteps`: the engine
    // may ask the same thing once more (see above), and the yes is kept for that.
    private void ask(GeckoSession session, String site, int what, boolean twoSteps, Answer answer) {
        if (activity.isFinishing() || activity.isDestroyed()) {
            answer.given(false);
            return;
        }
        boolean[] yes = {false};
        new AlertDialog.Builder(activity)
                .setTitle(activity.getString(R.string.perm_ask_title, site))
                .setMessage(activity.getString(what))
                .setPositiveButton(R.string.allow, (d, w) -> {
                    yes[0] = true;
                    if (twoSteps) lastYes.put(session, new Yes(site, what));
                })
                .setNegativeButton(R.string.dont_allow, null)
                .setOnDismissListener(d -> answer.given(yes[0]))
                .show();
    }

    @Override
    public GeckoResult<Integer> onContentPermissionRequest(GeckoSession session, ContentPermission perm) {
        int allow = ContentPermission.VALUE_ALLOW;
        int deny = ContentPermission.VALUE_DENY;
        switch (perm.permission) {
            case PERMISSION_MEDIA_KEY_SYSTEM_ACCESS:
            case PERMISSION_PERSISTENT_STORAGE:
            case PERMISSION_AUTOPLAY_AUDIBLE:
            case PERMISSION_AUTOPLAY_INAUDIBLE:
                return GeckoResult.fromValue(allow);
            case PERMISSION_GEOLOCATION:
                return askContent(session, perm, R.string.perm_ask_location);
            case PERMISSION_STORAGE_ACCESS:
                return askContent(session, perm, R.string.perm_ask_cookies);
            default:
                return GeckoResult.fromValue(deny);
        }
    }

    private GeckoResult<Integer> askContent(GeckoSession session, ContentPermission perm, int what) {
        String site = site(perm.thirdPartyOrigin != null && perm.permission == PERMISSION_STORAGE_ACCESS
                ? perm.thirdPartyOrigin : perm.uri);
        // Only the location has a second step (Android's own permission).
        boolean twoSteps = perm.permission == PERMISSION_GEOLOCATION;
        if (twoSteps && saidYesJustNow(session, site, what)) return GeckoResult.fromValue(ContentPermission.VALUE_ALLOW);
        GeckoResult<Integer> result = new GeckoResult<>();
        ask(session, site, what, twoSteps, yes -> result.complete(yes ? ContentPermission.VALUE_ALLOW : ContentPermission.VALUE_DENY));
        return result;
    }

    @Override
    public void onMediaPermissionRequest(GeckoSession session, String uri, MediaSource[] video,
            MediaSource[] audio, MediaCallback callback) {
        // Android said no (or the user did, one step earlier): those devices are not offered,
        // so the user is not asked a second time.
        MediaSource cam = allowedByAndroid(android.Manifest.permission.CAMERA) ? first(video) : null;
        MediaSource mic = allowedByAndroid(android.Manifest.permission.RECORD_AUDIO) ? first(audio) : null;
        if (cam == null && mic == null) {
            callback.reject();
            return;
        }
        Runnable grant = () -> callback.grant(cam, mic);
        int what = cam != null && mic != null ? R.string.perm_ask_camera_mic
                : cam != null ? R.string.perm_ask_camera : R.string.perm_ask_mic;
        if (saidYesJustNow(session, site(uri), what)) {
            grant.run();
            return;
        }
        ask(session, site(uri), what, true, yes -> {
            if (yes) grant.run();
            else callback.reject();
        });
    }

    private boolean allowedByAndroid(String permission) {
        return activity.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    // The camera or microphone itself; screen sharing is not offered.
    private static MediaSource first(MediaSource[] sources) {
        if (sources == null) return null;
        for (MediaSource s : sources) {
            if (s.source == MediaSource.SOURCE_CAMERA || s.source == MediaSource.SOURCE_MICROPHONE) return s;
        }
        return null;
    }

    @Override
    public void onAndroidPermissionsRequest(GeckoSession session, String[] permissions, Callback callback) {
        if (permissions == null || permissions.length == 0) {
            callback.grant();
            return;
        }
        Runnable request = () -> {
            List<String> missing = new ArrayList<>();
            for (String p : permissions) {
                if (activity.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
            }
            if (missing.isEmpty()) {
                callback.grant();
                return;
            }
            if (waitingAndroid != null) waitingAndroid.reject();
            waitingAndroid = callback;
            activity.requestPermissions(missing.toArray(new String[0]), REQUEST_ANDROID);
        };
        String page = MainActivity.urlOf(session);
        int what = whatFor(permissions);
        if (saidYesJustNow(session, site(page), what)) {
            request.run();
            return;
        }
        ask(session, site(page), what, true, yes -> {
            if (yes) request.run();
            else callback.reject();
        });
    }

    private static int whatFor(String[] permissions) {
        boolean cam = false, mic = false, loc = false;
        for (String p : permissions) {
            if (p.endsWith("CAMERA")) cam = true;
            else if (p.endsWith("RECORD_AUDIO")) mic = true;
            else if (p.contains("LOCATION")) loc = true;
        }
        if (cam && mic) return R.string.perm_ask_camera_mic;
        if (cam) return R.string.perm_ask_camera;
        if (mic) return R.string.perm_ask_mic;
        if (loc) return R.string.perm_ask_location;
        return R.string.perm_ask_other;
    }

    /** Android's answer (called by the activity). */
    void onAndroidResult(int[] results) {
        Callback c = waitingAndroid;
        waitingAndroid = null;
        if (c == null) return;
        boolean all = results.length > 0;
        for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) all = false;
        if (all) c.grant();
        else c.reject();
    }
}
