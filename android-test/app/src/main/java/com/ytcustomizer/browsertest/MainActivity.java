package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.content.pm.ActivityInfo;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSessionSettings;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.OrientationController;
import org.mozilla.geckoview.WebExtension;
import org.mozilla.geckoview.WebResponse;

import java.lang.ref.WeakReference;
import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.WeakHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The main screen: YouTube's mobile site over the whole screen, and a panel for the pages
 * of extensions (settings pages, toolbar popups, tabs they open) shown in its place.
 *
 * Nothing about the engine is changed: it names itself to web sites the way it does in
 * Firefox for Android, and no site is treated in a special way.
 */
public class MainActivity extends Activity {
    private static final String TAG = "YTC";
    // The extension sees "#ytc-start" and knows the app is starting (it may then open the
    // start page the user chose instead of Home).
    private static final String START = "https://m.youtube.com/#ytc-start";
    private static final String YOUTUBE = "https://m.youtube.com/";
    // Mozilla's add-on site in general: the app names no extension of its own choosing.
    static final String ADDON_SITE = "https://addons.mozilla.org/android/";
    private static final int REQUEST_FROM_ENGINE = 1;

    // Our extension's pages may ask the app for these by going to the address.
    private static final String APP_SCHEME = "ytc-app";

    // What other screens and the launcher shortcuts ask for.
    static final String ACTION_SETTINGS = "com.ytcustomizer.action.SETTINGS";
    static final String ACTION_EXTENSIONS = "com.ytcustomizer.action.EXTENSIONS";
    static final String ACTION_OPTIONS_OF = "com.ytcustomizer.action.OPTIONS_OF";
    static final String ACTION_OPEN_POPUP = "com.ytcustomizer.action.OPEN_POPUP";
    static final String EXTRA_EXTENSION = "extension";
    // This screen is open to other apps (for links). The actions above that name an
    // extension are for this app alone, so they must carry a key only this app knows:
    // made once, kept in its own settings.
    static final String EXTRA_KEY = "key";

    static String key(Context context) {
        android.content.SharedPreferences prefs = context.getSharedPreferences("screen", Context.MODE_PRIVATE);
        String key = prefs.getString("key", null);
        if (key == null) {
            key = new java.math.BigInteger(128, new java.security.SecureRandom()).toString(36);
            prefs.edit().putString("key", key).apply();
        }
        return key;
    }

    // Addresses the engine shows itself; everything else belongs to another app.
    private static final List<String> OWN_SCHEMES = Arrays.asList(
            "http", "https", "about", "data", "blob", "javascript", "moz-extension", "resource");
    // A YouTube link in shared text.
    private static final Pattern YOUTUBE_LINK = Pattern.compile(
            "https?://(?:[a-z0-9-]+\\.)?(?:youtube\\.com|youtu\\.be)/\\S*", Pattern.CASE_INSENSITIVE);

    private static WeakReference<MainActivity> sCurrent = new WeakReference<>(null);
    // The address each open page is on (the permission questions name the site).
    private static final Map<GeckoSession, String> sUrls = new WeakHashMap<>();

    private GeckoRuntime runtime;
    private GeckoView page;
    private View strip;
    private TextView address;
    private View panelBar;
    private TextView panelTitle;
    private ProgressBar progress;
    private Prompts prompts;
    private Permissions permissions;

    private GeckoSession main;
    private GeckoSession.SessionState mainState;
    private boolean canGoBack;
    private boolean secure;
    // A load that brings no new page (it turns into a download, or is stopped) must not
    // change what the strip says about the page that is still shown: what was known is
    // kept at the start of a load and put back at its end, unless a page did arrive.
    private boolean secureBefore;
    private boolean loadPending;
    private boolean pageArrived;
    // The site the last report about security was about.
    private String secureHost = "";

    private static String hostOf(String url) {
        String host = url == null ? null : Uri.parse(url).getHost();
        return host == null ? "" : host.toLowerCase(Locale.ROOT);
    }
    private boolean fullScreen;
    private GeckoSession fullScreenOf; // the page that asked for full screen
    // When the main page's process last ended (see pageGone).
    private long lastGone;
    private boolean started; // between onStart and onStop: the screen can be seen
    private boolean goneWhileAway; // the main page's process ended while it could not
    private long createdAt; // when this screen was made
    private static final long GONE_AGAIN_MS = 15_000;
    // File writes, one after the other, away from the screen's thread.
    private static final java.util.concurrent.ExecutorService sDisk = java.util.concurrent.Executors.newSingleThreadExecutor();

    // The panel: an extension's page shown instead of the main page.
    private GeckoSession panel;

    // The engine asked for another screen (a passkey or security-key step) and waits for it.
    private GeckoResult<Intent> waiting;

    static MainActivity current() {
        return sCurrent.get();
    }

    static String urlOf(GeckoSession s) {
        String u = sUrls.get(s);
        return u == null ? "" : u;
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        createdAt = android.os.SystemClock.elapsedRealtime();
        setContentView(R.layout.main);
        // Black bars around the page, also when the phone is set to light mode (the system's
        // white icons would not show on the theme's light colour).
        getWindow().setStatusBarColor(android.graphics.Color.BLACK);
        getWindow().setNavigationBarColor(android.graphics.Color.BLACK);
        sCurrent = new WeakReference<>(this);
        page = findViewById(R.id.page);
        strip = findViewById(R.id.strip);
        address = findViewById(R.id.address);
        panelBar = findViewById(R.id.panel_bar);
        panelTitle = findViewById(R.id.panel_title);
        progress = findViewById(R.id.progress);
        prompts = new Prompts(this);
        permissions = new Permissions(this);

        runtime = Engine.runtime(this);
        // Signing in with a passkey or a security key opens a screen of Android's own.
        runtime.setActivityDelegate(MainActivity::startForEngine);
        runtime.getOrientationController().setDelegate(new OrientationController.OrientationDelegate() {
            // A full-screen video asks to turn the screen (to landscape, mostly).
            @Override
            public GeckoResult<AllowOrDeny> onOrientationLock(int orientation) {
                MainActivity a = current();
                if (a == null) return GeckoResult.deny();
                a.setRequestedOrientation(orientation);
                return GeckoResult.allow();
            }

            @Override
            public void onOrientationUnlock() {
                MainActivity a = current();
                if (a != null) a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            }
        });

        main = newSession(true);
        main.open(runtime);
        page.setSession(main);
        runtime.getWebExtensionController().setTabActive(main, true);

        address.setOnClickListener(v -> main.reload());
        findViewById(R.id.menu).setOnClickListener(this::showMenu);
        findViewById(R.id.panel_close).setOnClickListener(v -> closePanel());
        // The page behind the panel is loaded anew, and the panel gives way to it.
        findViewById(R.id.panel_reload).setOnClickListener(v -> {
            closePanel();
            main.reload();
        });
        addShortcuts();

        // Android closed this screen earlier and now opens it again: back to the same page.
        GeckoSession.SessionState state = null;
        if (saved != null) {
            state = fromText(saved.getString("page"));
            if (state == null) state = readPageState();
        }
        if (saved != null) {
            // The intent is an old one (the one this screen was opened with, or the last
            // it got): it has been acted on, and is not acted on again.
            if (state != null) main.restoreState(state);
            else main.loadUri(START);
        } else if (!handle(getIntent(), true)) {
            main.loadUri(START);
        }
        showChrome();
    }

    // ---- what other apps, the launcher and our other screens ask for ----

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent, false);
    }

    /** Returns true if it put a page into the main view. */
    private boolean handle(Intent intent, boolean fresh) {
        if (intent == null || intent.getAction() == null) return false;
        String id = intent.getStringExtra(EXTRA_EXTENSION);
        String asked = intent.getAction();
        // (Opening this app's settings or its list of extensions harms nothing, whoever
        // asks; the two actions that name an extension need the key.)
        boolean keyed = asked.equals(ACTION_OPTIONS_OF) || asked.equals(ACTION_OPEN_POPUP);
        if (keyed && !key(this).equals(intent.getStringExtra(EXTRA_KEY))) return false;
        switch (asked) {
            case Intent.ACTION_MAIN:
                // The launcher, while the screen has been showing nothing for a while (a
                // page that never came): back to YouTube. On a fresh start the caller does
                // that; and a page that is just being brought back is given its time.
                if (!fresh && panel == null && isBlank(urlOf(main)) && mainState == null
                        && android.os.SystemClock.elapsedRealtime() - createdAt > 8_000) {
                    main.loadUri(START);
                }
                return false;
            case ACTION_SETTINGS:
                openOurSettings();
                return false;
            case ACTION_EXTENSIONS:
                openExtensionsScreen();
                return false;
            case ACTION_OPTIONS_OF:
                withExtension(id, this::openOptions);
                return false;
            case ACTION_OPEN_POPUP:
                withExtension(id, ext -> {
                    WebExtension.Action action = Engine.action(ext.id);
                    if (action != null) action.click();
                });
                return false;
            case Intent.ACTION_VIEW: {
                Uri data = intent.getData();
                if (data == null || data.getScheme() == null) return false;
                String scheme = data.getScheme().toLowerCase(Locale.ROOT);
                if (!scheme.equals("http") && !scheme.equals("https")) return false;
                // Only YouTube's links, as the manifest says. (The list there holds for
                // links that Android hands out; another app can still name this screen
                // itself and send any address.)
                if (!isYouTubeLink(data)) return false;
                closePanel();
                open(data.toString());
                return true;
            }
            case Intent.ACTION_SEND: {
                CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                Matcher m = text == null ? null : YOUTUBE_LINK.matcher(text);
                if (m == null || !m.find()) {
                    // Nothing to open: say so, or the share looks as if it had been lost.
                    Engine.say(this, getString(R.string.no_link_shared));
                    return false;
                }
                closePanel();
                open(m.group());
                return true;
            }
            default:
                return false;
        }
    }

    // A link from outside. (The page's process may have ended while the screen was away,
    // see pageGone: then the new page starts with this address.)
    private void open(String url) {
        if (goneWhileAway) bringBack(url);
        else main.loadUri(url);
    }

    private void withExtension(String id, java.util.function.Consumer<WebExtension> then) {
        if (id == null) return;
        runtime.getWebExtensionController().list().accept(list -> {
            // the answer can come after this screen was closed
            if (list == null || isFinishing() || isDestroyed()) return;
            for (WebExtension ext : list) if (id.equals(ext.id)) then.accept(ext);
        });
    }

    // Long-press on the app's icon: "Settings" and "Extensions".
    private void addShortcuts() {
        ShortcutManager sm = getSystemService(ShortcutManager.class);
        if (sm == null) return;
        Icon icon = Icon.createWithResource(this, R.drawable.icon);
        ShortcutInfo settings = new ShortcutInfo.Builder(this, "settings")
                .setShortLabel(getString(R.string.settings))
                .setIcon(icon)
                .setIntent(new Intent(ACTION_SETTINGS).setClass(this, MainActivity.class).putExtra(EXTRA_KEY, key(this)))
                .build();
        ShortcutInfo extensions = new ShortcutInfo.Builder(this, "extensions")
                .setShortLabel(getString(R.string.extensions))
                .setIcon(icon)
                .setIntent(new Intent(ACTION_EXTENSIONS).setClass(this, MainActivity.class).putExtra(EXTRA_KEY, key(this)))
                .build();
        try {
            sm.setDynamicShortcuts(Arrays.asList(settings, extensions));
        } catch (RuntimeException e) {
            Log.w(TAG, "no shortcuts", e);
        }
    }

    // ---- the pages ----

    private GeckoSession newSession(boolean isMain) {
        GeckoSession s = new GeckoSession(new GeckoSessionSettings.Builder()
                // Out of sight, a video does not go on playing.
                .suspendMediaWhenInactive(true)
                .build());
        s.setNavigationDelegate(new Navigation(isMain));
        s.setProgressDelegate(new Progress(isMain));
        s.setContentDelegate(new Content(isMain));
        s.setPromptDelegate(prompts);
        s.setPermissionDelegate(permissions);
        // Without a history delegate the engine sends no page state (see Progress.onSessionStateChange).
        if (isMain) s.setHistoryDelegate(new GeckoSession.HistoryDelegate() {});
        return s;
    }

    private boolean shown(GeckoSession s) {
        return s != null && page.getSession() == s;
    }

    private final class Navigation implements GeckoSession.NavigationDelegate {
        private final boolean isMain;

        Navigation(boolean isMain) {
            this.isMain = isMain;
        }

        @Override
        public void onLocationChange(GeckoSession s, String location,
                List<GeckoSession.PermissionDelegate.ContentPermission> perms, Boolean hasUserGesture) {
            String before = sUrls.get(s);
            sUrls.put(s, location == null ? "" : location);
            if (isMain && s == main) {
                pageArrived = true;
                // Another site: what was known about the site before says nothing about
                // this one, so no lock until the report about it is here (it may have
                // come first).
                String host = hostOf(location);
                if (!host.equals(hostOf(before)) && !host.equals(secureHost)) secure = false;
                showChrome();
            }
        }

        @Override
        public void onCanGoBack(GeckoSession s, boolean can) {
            if (isMain) canGoBack = can;
        }

        @Override
        public GeckoResult<AllowOrDeny> onLoadRequest(GeckoSession s, LoadRequest request) {
            return loadRequest(s, request, isMain);
        }

        // A link that asks for a new window opens in the main page: there is only one.
        // Only a web address is taken over. The app loads it with its own rights, which an
        // address the page chose ("data:", "javascript:" ...) must not get; and a window
        // opened empty, to be filled by a script, would only leave the page blank.
        @Override
        public GeckoResult<GeckoSession> onNewSession(GeckoSession s, String uri) {
            String lower = uri == null ? "" : uri.toLowerCase(Locale.ROOT);
            if (lower.startsWith("https://") || lower.startsWith("http://")) {
                if (!isMain) closePanel();
                main.loadUri(uri);
            } else if (!isMain && lower.startsWith("moz-extension://")) {
                // an extension's page opening another of its pages: it stays in the panel
                s.loadUri(uri);
            }
            return null;
        }
    }

    private GeckoResult<AllowOrDeny> loadRequest(GeckoSession s, GeckoSession.NavigationDelegate.LoadRequest request, boolean isMain) {
        String uri = request.uri == null ? "" : request.uri;
        Uri u = Uri.parse(uri);
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        if (scheme.equals(APP_SCHEME)) {
            if (Engine.debuggable(this)) Log.d(TAG, "app address " + uri + " from " + request.triggerUri);
            if (fromOurExtension(request.triggerUri)) runOnUiThread(() -> appAddress(u));
            return GeckoResult.deny();
        }
        if (OWN_SCHEMES.contains(scheme)) {
            // A link in an extension's page that leads to a web site opens in the main page.
            if (!isMain && (scheme.equals("http") || scheme.equals("https"))) {
                runOnUiThread(() -> {
                    closePanel();
                    main.loadUri(uri);
                });
                return GeckoResult.deny();
            }
            return GeckoResult.allow();
        }
        // mailto:, tel:, intent: ... belong to other apps, and only a tap may open them.
        if (request.hasUserGesture) runOnUiThread(() -> openOutside(uri));
        return GeckoResult.deny();
    }

    private boolean fromOurExtension(String trigger) {
        WebExtension ours = Engine.ours();
        return trigger != null && ours != null && ours.metaData.baseUrl != null
                && trigger.startsWith(ours.metaData.baseUrl);
    }

    // ytc-app://extensions, ytc-app://updates and ytc-app://settings
    private void appAddress(Uri u) {
        String what = u.getHost() == null ? "" : u.getHost();
        if (what.equals("extensions")) openExtensionsScreen();
        else if (what.equals("updates") && Updates.supported() && !isFinishing()) Updates.show(this);
        else if (what.equals("settings")) openOurSettings();
    }

    private void openOutside(String uri) {
        try {
            Intent intent = uri.startsWith("intent:")
                    ? Intent.parseUri(uri, Intent.URI_INTENT_SCHEME)
                    : new Intent(Intent.ACTION_VIEW, Uri.parse(uri));
            // What a page may not choose: the app that gets the link, rights to this
            // app's data, or how the other app's screen is started.
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.setComponent(null);
            intent.setSelector(null);
            intent.setFlags(intent.getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK);
            intent.setClipData(null);
            String kind = intent.getScheme() == null ? "" : intent.getScheme().toLowerCase(Locale.ROOT);
            if (kind.equals("file") || kind.equals("content")) {
                Engine.say(this, getString(R.string.no_app));
                return;
            }
            try {
                startActivity(intent);
            } catch (ActivityNotFoundException e) {
                // No app for it: an intent: address may name a web page to show instead.
                String fallback = intent.getStringExtra("browser_fallback_url");
                if (fallback != null && (fallback.startsWith("https://") || fallback.startsWith("http://"))) {
                    main.loadUri(fallback);
                } else {
                    Engine.say(this, getString(R.string.no_app));
                }
            } catch (RuntimeException e) {
                // the other app does not let this one start it
                Engine.say(this, getString(R.string.no_app));
            }
        } catch (URISyntaxException e) {
            Engine.say(this, getString(R.string.no_app));
        }
    }

    private final class Progress implements GeckoSession.ProgressDelegate {
        private final boolean isMain;

        Progress(boolean isMain) {
            this.isMain = isMain;
        }

        @Override
        public void onPageStart(GeckoSession s, String pageUrl) {
            if (isMain && s == main) {
                // (A second load that starts before the first has brought its page finds
                // "secure" already set back, so the kept value stays.)
                if (!loadPending || pageArrived) secureBefore = secure;
                loadPending = true;
                pageArrived = false;
                secure = false;
            }
            if (!shown(s)) return;
            progress.setVisibility(View.VISIBLE);
            progress.setProgress(5);
        }

        @Override
        public void onProgressChange(GeckoSession s, int percent) {
            if (!shown(s)) return;
            progress.setProgress(percent);
            if (percent >= 100) progress.setVisibility(View.INVISIBLE);
        }

        @Override
        public void onPageStop(GeckoSession s, boolean success) {
            if (isMain && s == main) {
                if (!pageArrived) {
                    secure = secureBefore;
                    showChrome();
                }
                loadPending = false;
            }
            if (shown(s)) progress.setVisibility(View.INVISIBLE);
        }

        @Override
        public void onSecurityChange(GeckoSession s, SecurityInformation info) {
            if (!isMain || s != main) return;
            pageArrived = true;
            secure = info != null && info.isSecure;
            secureHost = info != null && info.host != null ? info.host.toLowerCase(Locale.ROOT) : "";
            showChrome();
        }

        // Kept, so that the page comes back if Android closes this screen to free memory.
        @Override
        public void onSessionStateChange(GeckoSession s, GeckoSession.SessionState state) {
            if (!isMain) return;
            mainState = state;
            // The engine sends the state late, often after Android has already asked this
            // screen for what to keep; so it also goes into a file.
            writePageState(state);
        }
    }

    private final class Content implements GeckoSession.ContentDelegate {
        private final boolean isMain;

        Content(boolean isMain) {
            this.isMain = isMain;
        }

        // A long press on a link, or on a picture: its address can be copied or shared,
        // as in any browser. (A picture inside a link counts as the link.)
        @Override
        public void onContextMenu(GeckoSession s, int screenX, int screenY, ContextElement element) {
            if (isFinishing() || isDestroyed()) return;
            boolean isLink = element.linkUri != null;
            String address = isLink ? element.linkUri
                    : element.type == ContextElement.TYPE_IMAGE ? element.srcUri : null;
            if (address == null || !(address.startsWith("http://") || address.startsWith("https://"))) return;
            if (linkMenu != null && linkMenu.isShowing()) linkMenu.dismiss();
            // The head names the site first, cut at its start if it is long (as the strip
            // on top does), so that an address made to look like another site's cannot
            // pass for it; the whole address comes under it.
            AlertDialog.Builder menu = new AlertDialog.Builder(MainActivity.this);
            Context themed = menu.getContext();
            LinearLayout head = new LinearLayout(themed);
            head.setOrientation(LinearLayout.VERTICAL);
            int pad = Math.round(24 * getResources().getDisplayMetrics().density);
            head.setPadding(pad, pad * 3 / 4, pad, pad / 4);
            TextView site = new TextView(themed);
            site.setText(siteOf(address));
            site.setTextSize(18);
            site.setTypeface(Typeface.DEFAULT_BOLD);
            site.setSingleLine(true);
            site.setEllipsize(TextUtils.TruncateAt.START);
            TextView whole = new TextView(themed);
            whole.setText(address.length() > 300 ? address.substring(0, 300) + "…" : address);
            whole.setTextSize(13);
            whole.setMaxLines(3);
            whole.setEllipsize(TextUtils.TruncateAt.END);
            head.addView(site);
            head.addView(whole);
            linkMenu = menu
                    .setCustomTitle(head)
                    .setItems(new CharSequence[] {
                            getString(isLink ? R.string.copy_link : R.string.copy_picture_address),
                            getString(R.string.share_address)}, (d, which) -> {
                        if (which == 0) copy(address);
                        else share(address);
                    })
                    .setNegativeButton(R.string.cancel, null)
                    .show();
        }

        @Override
        public void onFullScreen(GeckoSession s, boolean full) {
            if (full) fullScreenOf = s;
            else if (s != fullScreenOf) return; // left already (see leaveFullScreen)
            else fullScreenOf = null;
            setFullScreen(full);
        }

        @Override
        public void onExternalResponse(GeckoSession s, WebResponse response) {
            String from = s == panel ? String.valueOf(panelTitle.getText()) : siteOf(urlOf(s));
            Downloads.save(MainActivity.this, response, from);
        }

        // window.close() in an extension's page closes the panel.
        @Override
        public void onCloseRequest(GeckoSession s) {
            if (s == panel) closePanel();
        }

        @Override
        public void onCrash(GeckoSession s) {
            pageGone(s, true);
        }

        @Override
        public void onKill(GeckoSession s) {
            pageGone(s, false);
        }
    }

    // The engine's page process ended (a crash, or Android needed the memory): start again
    // where the page was. While the screen is out of sight nothing is started: bringing
    // the page back there would take the memory Android has just freed, and the page would
    // be ended once more. It comes back when the screen does (onStart).
    private void pageGone(GeckoSession s, boolean crashed) {
        if (s == panel) {
            closePanel();
            return;
        }
        if (s != main) return;
        if (fullScreenOf == main) {
            fullScreenOf = null;
            setFullScreen(false);
        }
        // A page that crashes again right after it was brought back would do so for ever:
        // the second time YouTube is opened instead, and the page is forgotten. (Only a
        // crash counts: Android taking the memory back says nothing about the page.)
        if (crashed) {
            long now = android.os.SystemClock.elapsedRealtime();
            boolean again = lastGone != 0 && now - lastGone < GONE_AGAIN_MS;
            lastGone = now;
            if (again) {
                mainState = null;
                sDisk.execute(() -> pageStateFile().delete());
            }
        }
        if (started) bringBack(null);
        else goneWhileAway = true;
    }

    // A new main page in place of the one whose process ended: at `url`, or where the old
    // one was, or at YouTube.
    private void bringBack(String url) {
        goneWhileAway = false;
        // A new page process: nothing that was known about the old one's page counts.
        secure = false;
        secureBefore = false;
        loadPending = false;
        pageArrived = false;
        secureHost = "";
        boolean wasShown = shown(main);
        GeckoSession.SessionState state = mainState;
        main.close();
        main = newSession(true);
        main.open(runtime);
        if (wasShown) page.setSession(main);
        runtime.getWebExtensionController().setTabActive(main, true);
        if (url != null) main.loadUri(url);
        else if (state != null) main.restoreState(state);
        else main.loadUri(START);
    }

    // ---- the strip on top ----

    private static boolean isBlank(String url) {
        return url == null || url.isEmpty() || url.equals("about:blank");
    }

    /** The site of an address: its host, or for an address without one its start. */
    static String siteOf(String url) {
        if (url == null) return "";
        String host = Uri.parse(url).getHost();
        if (host != null && !host.isEmpty()) return host;
        // "blob:https://site/..." is a page made by that site: the site is what counts.
        // (Never the address's start as it stands: "blob:https://bank.example.attacker..."
        // cut after 40 letters would read as the bank's.)
        if (url.regionMatches(true, 0, "blob:", 0, 5)) {
            String inner = Uri.parse(url.substring(5)).getHost();
            if (inner != null && !inner.isEmpty()) return inner;
        }
        String scheme = Uri.parse(url).getScheme();
        return scheme == null ? "" : scheme + ":";
    }

    // A link this app takes from outside: the hosts of the manifest's list.
    static boolean isYouTubeLink(Uri u) {
        String host = u.getHost() == null ? "" : u.getHost().toLowerCase(Locale.ROOT);
        return host.equals("youtube.com") || host.endsWith(".youtube.com") || host.equals("youtu.be");
    }

    static boolean isYouTube(String url) {
        Uri u = Uri.parse(url == null ? "" : url);
        String host = u.getHost();
        if (host == null || !"https".equals(u.getScheme())) return false;
        host = host.toLowerCase(Locale.ROOT);
        return host.equals("youtube.com") || host.endsWith(".youtube.com");
    }

    // The strip shows on every site but YouTube, and it shows the site's name alone: so it
    // is always clear who asks for a password. A name too long for the strip is cut at its
    // start, never at its end, which is the part that tells whose site it is.
    private void showChrome() {
        String url = urlOf(main);
        boolean blank = isBlank(url);
        boolean panelOpen = panel != null;
        strip.setVisibility(!fullScreen && !panelOpen && !blank && !isYouTube(url) ? View.VISIBLE : View.GONE);
        panelBar.setVisibility(!fullScreen && panelOpen ? View.VISIBLE : View.GONE);
        Uri u = Uri.parse(url);
        String host = u.getHost();
        if (host == null || host.isEmpty()) {
            address.setText(siteOf(url));
            return;
        }
        address.setText(("https".equals(u.getScheme()) && secure ? "\uD83D\uDD12 " : getString(R.string.not_secure) + " ") + host);
    }

    private void showMenu(View anchor) {
        PopupMenu menu = new PopupMenu(this, anchor);
        menu.getMenu().add(0, 1, 0, R.string.settings);
        menu.getMenu().add(0, 2, 1, R.string.extensions);
        menu.getMenu().add(0, 3, 2, R.string.back_to_youtube);
        menu.getMenu().add(0, 4, 3, R.string.reload);
        if (Updates.supported()) menu.getMenu().add(0, 5, 4, R.string.app_updates);
        menu.setOnMenuItemClickListener(item -> {
            switch (item.getItemId()) {
                case 1: openOurSettings(); return true;
                case 2: openExtensionsScreen(); return true;
                case 3: main.loadUri(YOUTUBE); return true;
                case 4: main.reload(); return true;
                case 5: Updates.show(this); return true;
                default: return false;
            }
        });
        menu.show();
    }

    // ---- the panel ----

    // (Our extension may not be ready yet. What waits for it must not hold on to this
    // screen, which Android can close and open anew in the meantime.)
    void openOurSettings() {
        Engine.withOurs(ext -> {
            MainActivity a = current();
            if (a != null && !a.isFinishing() && !a.isDestroyed()) a.openOptions(ext);
        });
    }

    void openExtensionsScreen() {
        startActivity(new Intent(this, ExtensionsActivity.class));
    }

    /** An extension's settings page. Ours gets "?app": it then shows what only the app has. */
    void openOptions(WebExtension ext) {
        String url = ext.metaData.optionsPageUrl;
        if (url == null) return;
        if (Engine.isOurs(ext)) url += (url.contains("?") ? "&" : "?") + (Updates.supported() ? "app&updates" : "app");
        GeckoSession s = newPanelSession(ext);
        s.open(runtime);
        showPanel(s, ext);
        s.loadUri(url);
    }

    /** A toolbar popup: the engine loads it into the session given back. */
    GeckoSession popupFor(WebExtension ext) {
        GeckoSession s = newPanelSession(ext);
        s.open(runtime);
        showPanel(s, ext);
        return s;
    }

    /**
     * A tab an extension opens. A web page goes into the main page (there is one); an
     * extension's own page into the panel. The engine opens the session given back.
     */
    GeckoSession newTabFor(WebExtension ext, String url) {
        if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
            closePanel();
            main.loadUri(url);
            return null;
        }
        // runtime.openOptionsPage() arrives here (the manifest says "open_in_tab"): our own
        // settings page is opened the app's way, with "?app".
        if (Engine.isOurs(ext) && url != null && url.equals(ext.metaData.optionsPageUrl)) {
            page.post(() -> {
                if (!isFinishing() && !isDestroyed()) openOptions(ext);
            });
            return null;
        }
        GeckoSession s = newPanelSession(ext);
        showWhenOpen(s, ext, 0);
        return s;
    }

    private void showWhenOpen(GeckoSession s, WebExtension ext, int tries) {
        page.post(() -> {
            if (isFinishing() || isDestroyed()) {
                if (s.isOpen()) s.close(); // nobody is left to show it
                return;
            }
            if (s.isOpen()) showPanel(s, ext);
            else if (tries < 50) page.postDelayed(() -> showWhenOpen(s, ext, tries + 1), 20);
        });
    }

    private GeckoSession newPanelSession(WebExtension ext) {
        GeckoSession s = newSession(false);
        // tabs.remove() by the extension closes the panel.
        s.getWebExtensionController().setTabDelegate(ext, new WebExtension.SessionTabDelegate() {
            @Override
            public GeckoResult<AllowOrDeny> onCloseTab(WebExtension source, GeckoSession session) {
                if (session == panel) closePanel();
                return GeckoResult.allow();
            }
        });
        return s;
    }

    private void showPanel(GeckoSession s, WebExtension ext) {
        if (panel != null && panel != s) {
            GeckoSession old = panel;
            panel = null;
            old.close();
        }
        if (fullScreen) leaveFullScreen();
        panel = s;
        panelTitle.setText(AddonPrompts.name(ext));
        page.setSession(s);
        progress.setVisibility(View.INVISIBLE);
        showChrome();
    }

    void closePanel() {
        if (panel == null) return;
        GeckoSession old = panel;
        if (fullScreenOf == old) leaveFullScreen();
        panel = null;
        page.setSession(main);
        old.close();
        progress.setVisibility(View.INVISIBLE);
        showChrome();
    }

    // ---- full screen ----

    // Out of full screen at once, whatever the page does: Back must always work. The page
    // is told; its answer finds nothing left to do.
    private void leaveFullScreen() {
        GeckoSession s = fullScreenOf;
        fullScreenOf = null;
        if (s != null && s.isOpen()) s.exitFullScreen();
        setFullScreen(false);
    }

    @SuppressWarnings("deprecation")
    private void setFullScreen(boolean full) {
        fullScreen = full;
        showChrome();
        if (!full) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            // Android 8 to 10 do not have the newer way below.
            getWindow().getDecorView().setSystemUiVisibility(full
                    ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    : View.SYSTEM_UI_FLAG_VISIBLE);
            return;
        }
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars == null) return;
        if (full) {
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsets.Type.systemBars());
        } else {
            bars.show(WindowInsets.Type.systemBars());
        }
    }

    // ---- the life of the screen ----

    @Override
    protected void onStart() {
        super.onStart();
        started = true;
        Updates.onStart(this);
        if (goneWhileAway) bringBack(null);
        main.setActive(true);
        if (panel != null) panel.setActive(true);
    }

    // Out of sight, the page stops (as in any browser: a video does not go on playing).
    @Override
    protected void onStop() {
        super.onStop();
        started = false;
        Updates.onStop(this);
        main.setActive(false);
        if (panel != null) panel.setActive(false);
    }

    @Override
    protected void onResume() {
        super.onResume();
        Engine.setFront(this);
    }

    @Override
    protected void onPause() {
        Engine.leftFront(this);
        main.flushSessionState();
        super.onPause();
    }

    private java.io.File pageStateFile() {
        return new java.io.File(getFilesDir(), "page-state.json");
    }

    // Written away from the screen's thread (the engine sends a state often), one write
    // after the other, and first under another name so that a write cut short leaves the
    // file of before.
    private void writePageState(GeckoSession.SessionState state) {
        String text = state.toString();
        java.io.File file = pageStateFile();
        sDisk.execute(() -> {
            java.io.File part = new java.io.File(file.getPath() + ".part");
            try (java.io.Writer w = new java.io.OutputStreamWriter(
                    new java.io.FileOutputStream(part), java.nio.charset.StandardCharsets.UTF_8)) {
                w.write(text);
            } catch (java.io.IOException | RuntimeException e) {
                Log.w(TAG, "could not keep the page state", e);
                return;
            }
            if (!part.renameTo(file)) Log.w(TAG, "could not keep the page state");
        });
    }

    private GeckoSession.SessionState readPageState() {
        try {
            byte[] bytes = java.nio.file.Files.readAllBytes(pageStateFile().toPath());
            return fromText(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
        } catch (java.io.IOException | RuntimeException e) {
            return null;
        }
    }

    private static GeckoSession.SessionState fromText(String text) {
        if (text == null || text.isEmpty()) return null;
        try {
            return GeckoSession.SessionState.fromString(text);
        } catch (RuntimeException e) {
            return null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        // As text: GeckoView 162 cannot read its own parcel back (it crashes). A long text
        // stays out: Android limits what a screen may hand over, and the file has it too.
        String text = mainState == null ? null : mainState.toString();
        if (text != null && text.length() < 200_000) out.putString("page", text);
    }

    @Override
    protected void onDestroy() {
        if (sCurrent.get() == this) sCurrent = new WeakReference<>(null);
        Downloads.forget(this);
        if (linkMenu != null && linkMenu.isShowing()) linkMenu.dismiss();
        if (panel != null) panel.close();
        main.close();
        super.onDestroy();
    }

    // The menu of a long press on a link (one at a time; closed with the screen).
    private AlertDialog linkMenu;

    private void copy(String address) {
        ClipboardManager clips = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (clips == null) return;
        try {
            clips.setPrimaryClip(ClipData.newPlainText(getString(R.string.copy_link), address));
        } catch (RuntimeException e) {
            return;
        }
        // (Android 13 and later show a note of their own when something is copied.)
        if (Build.VERSION.SDK_INT < 33) Engine.say(this, getString(R.string.copied));
    }

    private void share(String address) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, address);
        try {
            startActivity(Intent.createChooser(send, null));
        } catch (RuntimeException e) {
            // No app takes shared text, or the address is too long to hand over: nothing
            // to do.
        }
    }

    // Back: leave full screen, else close the panel, else back in the page's history, else
    // leave the app (the page stays as it is for the next time).
    @Override
    public void onBackPressed() {
        if (fullScreen) leaveFullScreen();
        else if (panel != null) closePanel();
        else if (canGoBack) main.goBack();
        else moveTaskToBack(true);
    }

    private static GeckoResult<Intent> startForEngine(PendingIntent intent) {
        GeckoResult<Intent> result = new GeckoResult<>();
        MainActivity activity = sCurrent.get();
        if (activity == null) {
            result.completeExceptionally(new IllegalStateException("the window is closed"));
            return result;
        }
        try {
            activity.waiting = result;
            activity.startIntentSenderForResult(intent.getIntentSender(), REQUEST_FROM_ENGINE, null, 0, 0, 0);
        } catch (IntentSender.SendIntentException e) {
            activity.waiting = null;
            result.completeExceptionally(e);
        }
        return result;
    }

    @Override
    protected void onActivityResult(int request, int resultCode, Intent data) {
        super.onActivityResult(request, resultCode, data);
        if (request == Prompts.REQUEST_FILE) {
            prompts.onFileResult(resultCode, data);
            return;
        }
        if (request != REQUEST_FROM_ENGINE || waiting == null) return;
        GeckoResult<Intent> result = waiting;
        waiting = null;
        if (resultCode == RESULT_OK) result.complete(data);
        else result.completeExceptionally(new RuntimeException("cancelled"));
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] perms, int[] results) {
        super.onRequestPermissionsResult(request, perms, results);
        if (request == Permissions.REQUEST_ANDROID) permissions.onAndroidResult(results);
    }
}
