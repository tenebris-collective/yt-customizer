package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.util.Log;
import android.widget.Toast;

import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.WebExtension;
import org.mozilla.geckoview.WebExtensionController;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * The browser engine and the extensions, shared by all screens of the app.
 *
 * The engine can be started only once in the life of the app's process, so everything here
 * is static. Screens come and go; what an extension asks for (open a tab, show its popup)
 * is passed to the main screen if it is there.
 */
final class Engine {
    private static final String TAG = "YTC";

    // Our own extension is part of the app (copied into assets/extension/ by the build, see
    // app/build.gradle). The id is the one the build writes into its manifest.
    static final String OUR_ID = "{5b0e7c2a-9d14-4f63-8a1e-3c7b2f90d6a4}";
    private static final String OUR_URI = "resource://android/assets/extension/";

    // Updates of extensions the user added are looked for at most once a day.
    private static final long UPDATE_EVERY_MS = 24L * 60 * 60 * 1000;
    private static final String PREFS = "engine";
    private static final String LAST_UPDATE_CHECK = "lastUpdateCheck";

    private static GeckoRuntime sRuntime;
    private static WebExtension sOurs;
    private static final List<Consumer<WebExtension>> sWaitingForOurs = new ArrayList<>();
    // The toolbar button ("action") each extension has defined, by extension id.
    private static final Map<String, WebExtension.Action> sActions = new HashMap<>();
    // Screens that want to know when the list of extensions changes.
    private static final List<Runnable> sListeners = new ArrayList<>();
    // The screen in front, for dialogs that do not belong to one page (install questions).
    private static WeakReference<Activity> sFront = new WeakReference<>(null);

    private Engine() {}

    static boolean debuggable(Context context) {
        return (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    static GeckoRuntime runtime(Context context) {
        if (sRuntime != null) return sRuntime;
        Context app = context.getApplicationContext();
        boolean debug = debuggable(app);
        // Only a test build can be looked into from a computer (tools/gv.mjs), and only
        // there does the page's console go to the Android log. The real app as built for a
        // phone is never one of those, also while it is still a debug build: a computer
        // joined by cable could otherwise run script in its pages, signed in as they are.
        // (BuildConfig.DEVTOOLS: see app/build.gradle.)
        boolean devtools = debug && BuildConfig.DEVTOOLS;
        GeckoRuntimeSettings settings = new GeckoRuntimeSettings.Builder()
                .remoteDebuggingEnabled(devtools)
                .consoleOutput(devtools)
                // Mozilla's add-on site can then install add-ons with its own button.
                .extensionsWebAPIEnabled(true)
                // Pages are light or dark as the phone is.
                .preferredColorScheme(GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM)
                .build();
        sRuntime = GeckoRuntime.create(app, settings);

        WebExtensionController controller = sRuntime.getWebExtensionController();
        AddonPrompts prompts = new AddonPrompts();
        controller.setPromptDelegate(prompts);
        controller.setAddonManagerDelegate(prompts);
        installOurs(app, controller, debug);
        return sRuntime;
    }

    // A test build installs the extension again on every start, so each new build is picked
    // up even when its version number did not change. The real app installs it only when the
    // version in the app is new.
    private static void installOurs(Context app, WebExtensionController controller, boolean debug) {
        GeckoResult<WebExtension> installing = debug
                ? controller.installBuiltIn(OUR_URI)
                : controller.ensureBuiltIn(OUR_URI, OUR_ID);
        installing.accept(ext -> {
            sOurs = ext;
            setUp(ext);
            List<Consumer<WebExtension>> waiting = new ArrayList<>(sWaitingForOurs);
            sWaitingForOurs.clear();
            for (Consumer<WebExtension> c : waiting) c.accept(ext);
            changed();
            setUpOthers(app);
        }, e -> {
            Log.e(TAG, "the built-in extension could not be installed", e);
            setUpOthers(app);
        });
    }

    // Extensions the user added earlier: hook them up and, once a day, look for updates.
    private static void setUpOthers(Context app) {
        sRuntime.getWebExtensionController().list().accept(list -> {
            if (list == null) return;
            List<WebExtension> others = new ArrayList<>();
            for (WebExtension ext : list) {
                if (isOurs(ext)) continue;
                setUp(ext);
                if (!ext.isBuiltIn) others.add(ext);
            }
            changed();
            SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            long now = System.currentTimeMillis();
            if (others.isEmpty() || now - prefs.getLong(LAST_UPDATE_CHECK, 0) < UPDATE_EVERY_MS) return;
            prefs.edit().putLong(LAST_UPDATE_CHECK, now).apply();
            for (WebExtension ext : others) {
                sRuntime.getWebExtensionController().update(ext).accept(updated -> {
                    if (updated != null) setUp(updated);
                }, e -> Log.w(TAG, "update failed: " + ext.id, e));
            }
        }, e -> Log.e(TAG, "could not list the extensions", e));
    }

    static boolean isOurs(WebExtension ext) {
        return ext != null && OUR_ID.equals(ext.id);
    }

    /** Runs now if our extension is ready, else as soon as it is. */
    static void withOurs(Consumer<WebExtension> then) {
        if (sOurs != null) then.accept(sOurs);
        else sWaitingForOurs.add(then);
    }

    static WebExtension ours() {
        return sOurs;
    }

    static WebExtension.Action action(String extensionId) {
        return sActions.get(extensionId);
    }

    /** Things an extension may ask the app for: new tabs, its settings page, its popup. */
    static void setUp(WebExtension ext) {
        ext.setTabDelegate(new WebExtension.TabDelegate() {
            @Override
            public GeckoResult<GeckoSession> onNewTab(WebExtension source, WebExtension.CreateTabDetails details) {
                MainActivity main = MainActivity.current();
                if (main == null) return GeckoResult.fromValue(null);
                return GeckoResult.fromValue(main.newTabFor(source, details.url));
            }

            @Override
            public void onOpenOptionsPage(WebExtension source) {
                MainActivity main = MainActivity.current();
                if (main != null) main.openOptions(source);
            }
        });
        ext.setActionDelegate(new WebExtension.ActionDelegate() {
            @Override
            public void onBrowserAction(WebExtension source, GeckoSession session, WebExtension.Action action) {
                // Without a session this is the extension's default button.
                if (session == null) sActions.put(source.id, action);
            }

            @Override
            public GeckoResult<GeckoSession> onTogglePopup(WebExtension source, WebExtension.Action action) {
                return popup(source);
            }

            @Override
            public GeckoResult<GeckoSession> onOpenPopup(WebExtension source, WebExtension.Action action) {
                return popup(source);
            }
        });
    }

    private static GeckoResult<GeckoSession> popup(WebExtension source) {
        MainActivity main = MainActivity.current();
        if (main == null) return GeckoResult.fromValue(null);
        return GeckoResult.fromValue(main.popupFor(source));
    }

    // ---- the list of extensions, for the Extensions screen ----

    static void addListener(Runnable r) {
        sListeners.add(r);
    }

    static void removeListener(Runnable r) {
        sListeners.remove(r);
    }

    static void changed() {
        for (Runnable r : new ArrayList<>(sListeners)) r.run();
    }

    static void forgetAction(String extensionId) {
        sActions.remove(extensionId);
    }

    // ---- the screen in front ----

    static void setFront(Activity a) {
        sFront = new WeakReference<>(a);
    }

    static void leftFront(Activity a) {
        if (sFront.get() == a) sFront = new WeakReference<>(null);
    }

    static Activity front() {
        Activity a = sFront.get();
        return a == null || a.isFinishing() || a.isDestroyed() ? null : a;
    }

    static void say(Context context, String text) {
        Toast.makeText(context.getApplicationContext(), text, Toast.LENGTH_SHORT).show();
    }
}
