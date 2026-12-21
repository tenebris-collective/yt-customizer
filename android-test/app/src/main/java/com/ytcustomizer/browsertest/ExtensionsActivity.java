package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import org.mozilla.geckoview.WebExtension;
import org.mozilla.geckoview.WebExtensionController;

import java.util.ArrayList;
import java.util.List;

/**
 * The Extensions screen: the app is a browser, so people may add extensions of their own
 * choice from Mozilla's add-on site, like in any browser. The app itself names, offers and
 * recommends none; it only lists what the user added, with a switch, their settings, their
 * popup, and "Remove".
 */
public class ExtensionsActivity extends Activity {
    private LinearLayout list;
    private final Runnable refresh = this::refresh;
    private int dp;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setTitle(R.string.extensions);
        dp = Math.round(getResources().getDisplayMetrics().density);
        Engine.runtime(this);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(16 * dp, 16 * dp, 16 * dp, 16 * dp);

        TextView title = text(getString(R.string.extensions), 22, true);
        root.addView(title);
        TextView intro = text(getString(R.string.extensions_intro), 14, false);
        intro.setPadding(0, 8 * dp, 0, 12 * dp);
        root.addView(intro);
        Button find = new Button(this);
        find.setText(R.string.find_extensions);
        find.setAllCaps(false);
        find.setOnClickListener(v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.ADDON_SITE))
                .setClass(this, MainActivity.class)));
        root.addView(find, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(0, 16 * dp, 0, 0);
        root.addView(list);

        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.addView(root);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        Engine.setFront(this);
        Engine.addListener(refresh);
        refresh();
    }

    @Override
    protected void onPause() {
        Engine.removeListener(refresh);
        Engine.leftFront(this);
        super.onPause();
    }

    private WebExtensionController controller() {
        return Engine.runtime(this).getWebExtensionController();
    }

    private void refresh() {
        controller().list().accept(all -> {
            if (isFinishing() || isDestroyed()) return;
            list.removeAllViews();
            WebExtension ours = null;
            List<WebExtension> others = new ArrayList<>();
            if (all != null) {
                for (WebExtension ext : all) {
                    if (Engine.isOurs(ext)) ours = ext;
                    // Other built-in parts are the engine's own, not extensions of the user.
                    else if (!ext.isBuiltIn) others.add(ext);
                }
            }
            if (ours != null) list.addView(row(ours, true));
            for (WebExtension ext : others) list.addView(row(ext, false));
            if (others.isEmpty()) {
                TextView none = text(getString(R.string.no_extensions), 14, false);
                none.setPadding(0, 16 * dp, 0, 0);
                list.addView(none);
            }
        });
    }

    private View row(WebExtension ext, boolean builtIn) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(0, 12 * dp, 0, 12 * dp);

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        ImageView icon = new ImageView(this);
        top.addView(icon, new LinearLayout.LayoutParams(40 * dp, 40 * dp));
        if (ext.metaData.icon != null) {
            ext.metaData.icon.getBitmap(40 * dp).accept(bmp -> {
                if (bmp != null) icon.setImageBitmap(bmp);
            }, e -> { });
        } else if (builtIn) {
            icon.setImageResource(R.drawable.icon);
        }

        LinearLayout words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        words.setPadding(12 * dp, 0, 8 * dp, 0);
        words.addView(text(AddonPrompts.name(ext), 16, true));
        String version = ext.metaData.version == null ? "" : ext.metaData.version;
        words.addView(text(builtIn ? getString(R.string.built_in, version) : getString(R.string.version, version), 13, false));
        top.addView(words, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        boolean enabled = ext.metaData.enabled;
        if (!builtIn) {
            Switch on = new Switch(this);
            on.setChecked(enabled);
            on.setContentDescription(getString(R.string.on_off));
            on.setOnCheckedChangeListener((b, checked) -> {
                b.setEnabled(false);
                (checked ? controller().enable(ext, WebExtensionController.EnableSource.USER)
                        : controller().disable(ext, WebExtensionController.EnableSource.USER))
                        .accept(x -> refresh(), e -> {
                            Engine.say(this, getString(R.string.failed, String.valueOf(e.getMessage())));
                            refresh();
                        });
            });
            top.addView(on);
        }
        box.addView(top);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setPadding(52 * dp, 4 * dp, 0, 0);
        if (ext.metaData.optionsPageUrl != null && (builtIn || enabled)) {
            buttons.addView(button(R.string.settings, v -> toMain(MainActivity.ACTION_OPTIONS_OF, ext)));
        }
        if (!builtIn && enabled && Engine.action(ext.id) != null) {
            buttons.addView(button(R.string.open, v -> toMain(MainActivity.ACTION_OPEN_POPUP, ext)));
        }
        if (!builtIn) {
            buttons.addView(button(R.string.remove, v -> confirmRemove(ext)));
        }
        if (buttons.getChildCount() > 0) box.addView(buttons);
        return box;
    }

    // The main screen shows extension pages; going there closes this screen.
    private void toMain(String action, WebExtension ext) {
        startActivity(new Intent(action).setClass(this, MainActivity.class)
                .putExtra(MainActivity.EXTRA_KEY, MainActivity.key(this))
                .putExtra(MainActivity.EXTRA_EXTENSION, ext.id));
    }

    private void confirmRemove(WebExtension ext) {
        new AlertDialog.Builder(this)
                .setTitle(getString(R.string.remove_title, AddonPrompts.name(ext)))
                .setMessage(R.string.remove_text)
                .setPositiveButton(R.string.remove, (d, w) -> controller().uninstall(ext).accept(
                        x -> {
                            Engine.forgetAction(ext.id);
                            Engine.say(this, getString(R.string.removed, AddonPrompts.name(ext)));
                            refresh();
                        },
                        e -> Engine.say(this, getString(R.string.failed, String.valueOf(e.getMessage())))))
                .setNegativeButton(R.string.cancel, null)
                .show();
    }

    private TextView text(String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        if (bold) {
            t.setTypeface(Typeface.DEFAULT_BOLD);
            // Names and the heading in the theme's main text colour, not the grey one.
            android.content.res.TypedArray a = obtainStyledAttributes(new int[] {android.R.attr.textColorPrimary});
            t.setTextColor(a.getColor(0, 0xFF000000));
            a.recycle();
        }
        return t;
    }

    private Button button(int label, View.OnClickListener click) {
        Button b = new Button(this, null, android.R.attr.borderlessButtonStyle);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(click);
        return b;
    }
}
