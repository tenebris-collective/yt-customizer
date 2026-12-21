package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.net.Uri;

import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.WebExtension;
import org.mozilla.geckoview.WebExtensionController;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Questions and messages around adding extensions: Mozilla's add-on site starts an install
 * with its own button, the engine asks here whether the user agrees to what the extension
 * wants to do, and tells here how it went.
 */
final class AddonPrompts implements WebExtensionController.PromptDelegate,
        WebExtensionController.AddonManagerDelegate {

    // What extension permissions mean, in words (the ones Firefox also explains to users).
    private static final Map<String, Integer> WORDS = new HashMap<>();
    static {
        WORDS.put("bookmarks", R.string.perm_bookmarks);
        WORDS.put("browserSettings", R.string.perm_browser_settings);
        WORDS.put("browsingData", R.string.perm_browsing_data);
        WORDS.put("clipboardRead", R.string.perm_clipboard_read);
        WORDS.put("clipboardWrite", R.string.perm_clipboard_write);
        WORDS.put("declarativeNetRequest", R.string.perm_block_content);
        WORDS.put("declarativeNetRequestWithHostAccess", R.string.perm_block_content);
        WORDS.put("downloads", R.string.perm_downloads);
        WORDS.put("downloads.open", R.string.perm_downloads_open);
        WORDS.put("find", R.string.perm_find);
        WORDS.put("geolocation", R.string.perm_location);
        WORDS.put("history", R.string.perm_history);
        WORDS.put("management", R.string.perm_management);
        WORDS.put("nativeMessaging", R.string.perm_native);
        WORDS.put("notifications", R.string.perm_notifications);
        WORDS.put("pkcs11", R.string.perm_pkcs11);
        WORDS.put("privacy", R.string.perm_privacy);
        WORDS.put("proxy", R.string.perm_proxy);
        WORDS.put("sessions", R.string.perm_sessions);
        WORDS.put("tabs", R.string.perm_tabs);
        WORDS.put("tabHide", R.string.perm_tab_hide);
        WORDS.put("topSites", R.string.perm_top_sites);
        WORDS.put("webNavigation", R.string.perm_web_navigation);
    }

    // ---- questions ----

    @Override
    public GeckoResult<WebExtension.PermissionPromptResponse> onInstallPromptRequest(
            WebExtension ext, String[] permissions, String[] origins, String[] dataCollection) {
        GeckoResult<WebExtension.PermissionPromptResponse> result = new GeckoResult<>();
        Activity a = Engine.front();
        if (a == null) {
            result.complete(new WebExtension.PermissionPromptResponse(false, false, false));
            return result;
        }
        String name = name(ext);
        String text = describe(a, permissions, origins, dataCollection, R.string.install_asks);
        boolean[] answered = {false};
        new AlertDialog.Builder(a)
                .setTitle(a.getString(R.string.install_title, name))
                .setMessage(text)
                .setPositiveButton(R.string.install_add, (d, w) -> {
                    answered[0] = true;
                    result.complete(new WebExtension.PermissionPromptResponse(true, false, false));
                })
                .setNegativeButton(R.string.cancel, null)
                .setOnDismissListener(d -> {
                    if (!answered[0]) result.complete(new WebExtension.PermissionPromptResponse(false, false, false));
                })
                .show();
        return result;
    }

    @Override
    public GeckoResult<AllowOrDeny> onUpdatePrompt(WebExtension ext, String[] permissions,
            String[] origins, String[] dataCollection) {
        Activity a = Engine.front();
        if (a == null) return GeckoResult.deny();
        return ask(a, a.getString(R.string.update_title, name(ext)),
                describe(a, permissions, origins, dataCollection, R.string.update_asks), R.string.update_allow);
    }

    @Override
    public GeckoResult<AllowOrDeny> onOptionalPrompt(WebExtension ext, String[] permissions,
            String[] origins, String[] dataCollection) {
        Activity a = Engine.front();
        if (a == null) return GeckoResult.deny();
        return ask(a, a.getString(R.string.optional_title, name(ext)),
                describe(a, permissions, origins, dataCollection, R.string.optional_asks), R.string.allow);
    }

    private static GeckoResult<AllowOrDeny> ask(Activity a, String title, String text, int yes) {
        GeckoResult<AllowOrDeny> result = new GeckoResult<>();
        boolean[] answered = {false};
        new AlertDialog.Builder(a)
                .setTitle(title)
                .setMessage(text)
                .setPositiveButton(yes, (d, w) -> {
                    answered[0] = true;
                    result.complete(AllowOrDeny.ALLOW);
                })
                .setNegativeButton(R.string.dont_allow, null)
                .setOnDismissListener(d -> {
                    if (!answered[0]) result.complete(AllowOrDeny.DENY);
                })
                .show();
        return result;
    }

    // The list of what the extension wants, one line each.
    static String describe(Context c, String[] permissions, String[] origins, String[] data, int intro) {
        List<String> lines = new ArrayList<>();
        boolean allSites = false;
        List<String> sites = new ArrayList<>();
        if (origins != null) {
            for (String o : origins) {
                String host = siteOf(o);
                if (host == null) allSites = true;
                else if (!sites.contains(host)) sites.add(host);
            }
        }
        if (allSites) lines.add(c.getString(R.string.perm_all_sites));
        else if (sites.size() > 4) lines.add(c.getString(R.string.perm_many_sites, sites.size()));
        else for (String s : sites) lines.add(c.getString(R.string.perm_one_site, s));
        if (permissions != null) {
            for (String p : permissions) {
                Integer word = WORDS.get(p);
                String line = word != null ? c.getString(word) : null;
                if (line != null && !lines.contains(line)) lines.add(line);
            }
        }
        if (data != null) {
            for (String d : data) {
                if (!"none".equals(d)) lines.add(c.getString(R.string.perm_data, d));
            }
        }
        if (lines.isEmpty()) return c.getString(R.string.perm_nothing);
        StringBuilder sb = new StringBuilder(c.getString(intro));
        for (String l : lines) sb.append("\n\u2022 ").append(l);
        return sb.toString();
    }

    // "*://*.example.com/*" -> "example.com"; null means every site.
    private static String siteOf(String origin) {
        if (origin == null || origin.equals("<all_urls>")) return null;
        Uri u = Uri.parse(origin.replace("*://", "https://"));
        String host = u.getHost();
        if (host == null || host.equals("*")) return null;
        return host.startsWith("*.") ? host.substring(2) : host;
    }

    static String name(WebExtension ext) {
        if (ext == null) return "";
        return ext.metaData.name != null ? ext.metaData.name : ext.id;
    }

    // ---- what happened ----

    @Override
    public void onInstalled(WebExtension ext) {
        Engine.setUp(ext);
        // Our own extension is part of the app: the engine reports it as "installed" at
        // every start of a test build, and nobody added anything. Only an extension the
        // user added gets the message.
        Activity a = Engine.front();
        if (a != null && !Engine.isOurs(ext) && !ext.isBuiltIn) Engine.say(a, a.getString(R.string.added, name(ext)));
        Engine.changed();
    }

    @Override
    public void onInstallationFailed(WebExtension ext, WebExtension.InstallException e) {
        Activity a = Engine.front();
        if (a != null) Engine.say(a, a.getString(R.string.add_failed, failure(a, e)));
        Engine.changed();
    }

    @Override
    public void onReady(WebExtension ext) {
        Engine.setUp(ext);
        Engine.changed();
    }

    @Override
    public void onUninstalled(WebExtension ext) {
        Engine.forgetAction(ext.id);
        Engine.changed();
    }

    @Override
    public void onEnabled(WebExtension ext) {
        Engine.changed();
    }

    @Override
    public void onDisabled(WebExtension ext) {
        Engine.changed();
    }

    // The engine's reason, in words where it is a common one.
    static String failure(Context c, Throwable e) {
        if (e instanceof WebExtension.InstallException) {
            int code = ((WebExtension.InstallException) e).code;
            if (code == WebExtension.InstallException.ErrorCodes.ERROR_USER_CANCELED) return c.getString(R.string.fail_cancelled);
            if (code == WebExtension.InstallException.ErrorCodes.ERROR_NETWORK_FAILURE) return c.getString(R.string.fail_network);
            if (code == WebExtension.InstallException.ErrorCodes.ERROR_CORRUPT_FILE) return c.getString(R.string.fail_corrupt);
            if (code == WebExtension.InstallException.ErrorCodes.ERROR_SIGNEDSTATE_REQUIRED) return c.getString(R.string.fail_unsigned);
            if (code == WebExtension.InstallException.ErrorCodes.ERROR_INCOMPATIBLE) return c.getString(R.string.fail_incompatible);
            return c.getString(R.string.fail_code, code);
        }
        return e == null ? "?" : String.valueOf(e.getMessage());
    }
}
