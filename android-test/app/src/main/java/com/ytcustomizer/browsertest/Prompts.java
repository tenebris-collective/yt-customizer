package com.ytcustomizer.browsertest;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.Dialog;
import android.app.TimePickerDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.MimeTypeMap;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSession.PromptDelegate;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * The questions a page asks (alert, confirm, prompt, a <select> list, a file to upload ...),
 * shown as plain Android dialogs. Every dialog answers the page exactly once, also when it
 * is closed with the back key, so a page never waits for ever. Kinds not handled here get
 * the engine's default answer (the same as "Cancel").
 */
final class Prompts implements PromptDelegate {
    static final int REQUEST_FILE = 2;

    private final Activity activity;
    // The page's file question waiting for the system's file picker.
    private FilePrompt waitingFile;
    private GeckoResult<PromptResponse> waitingFileResult;

    Prompts(Activity activity) {
        this.activity = activity;
    }

    /**
     * One dialog for one prompt. The page's answer is sent once: by a button, or by
     * "dismiss" when the dialog goes away any other way (back key, page closed it).
     */
    private static final class Answer {
        final GeckoResult<PromptResponse> result = new GeckoResult<>();
        final BasePrompt prompt;
        Dialog dialog;

        Answer(BasePrompt prompt) {
            this.prompt = prompt;
        }

        private boolean sent;

        void send(PromptResponse r) {
            if (sent) return;
            sent = true;
            result.complete(r);
        }

        void show(Dialog d) {
            dialog = d;
            d.setOnDismissListener(x -> {
                if (!sent && !prompt.isComplete()) send(prompt.dismiss());
            });
            // The page itself may take its question back (it navigated away, for example).
            prompt.setDelegate(new PromptInstanceDelegate() {
                @Override
                public void onPromptDismiss(BasePrompt p) {
                    if (dialog != null && dialog.isShowing()) dialog.dismiss();
                }
            });
            d.show();
        }
    }

    private boolean gone() {
        return activity.isFinishing() || activity.isDestroyed();
    }

    // A page's dialog names the site it comes from: on YouTube no address shows, and a
    // dialog must not pass for the app's or for another site's.
    private String titleFor(GeckoSession session, String title) {
        if (title != null && !title.isEmpty()) return title;
        String host = Uri.parse(MainActivity.urlOf(session)).getHost();
        return host != null && !host.isEmpty()
                ? activity.getString(R.string.site_says, host) : activity.getString(R.string.page_says);
    }

    @Override
    public GeckoResult<PromptResponse> onAlertPrompt(GeckoSession session, AlertPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        a.show(new AlertDialog.Builder(activity)
                .setTitle(titleFor(session, prompt.title))
                .setMessage(prompt.message)
                .setPositiveButton(android.R.string.ok, null)
                .create());
        return a.result;
    }

    @Override
    public GeckoResult<PromptResponse> onButtonPrompt(GeckoSession session, ButtonPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        a.show(new AlertDialog.Builder(activity)
                .setTitle(titleFor(session, prompt.title))
                .setMessage(prompt.message)
                .setPositiveButton(android.R.string.ok, (d, w) -> a.send(prompt.confirm(ButtonPrompt.Type.POSITIVE)))
                .setNegativeButton(R.string.cancel, (d, w) -> a.send(prompt.confirm(ButtonPrompt.Type.NEGATIVE)))
                .create());
        return a.result;
    }

    @Override
    public GeckoResult<PromptResponse> onTextPrompt(GeckoSession session, TextPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        EditText input = new EditText(activity);
        input.setSingleLine(true);
        if (prompt.defaultValue != null) input.setText(prompt.defaultValue);
        // Typing starts at once: the box has the keyboard, what it holds is selected (so
        // new text takes its place), and the keyboard's "done" is the OK button.
        input.setSelectAllOnFocus(true);
        input.setImeOptions(EditorInfo.IME_ACTION_DONE);
        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(titleFor(session, prompt.title))
                .setMessage(prompt.message)
                .setView(padded(input))
                .setPositiveButton(android.R.string.ok, (d, w) -> a.send(prompt.confirm(input.getText().toString())))
                .setNegativeButton(R.string.cancel, null)
                .create();
        if (dialog.getWindow() != null) {
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        }
        input.setOnEditorActionListener((v, action, event) -> {
            a.send(prompt.confirm(input.getText().toString()));
            dialog.dismiss();
            return true;
        });
        a.show(dialog);
        input.requestFocus();
        return a.result;
    }

    @Override
    public GeckoResult<PromptResponse> onBeforeUnloadPrompt(GeckoSession session, BeforeUnloadPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        a.show(new AlertDialog.Builder(activity)
                .setTitle(R.string.leave_title)
                .setMessage(R.string.leave_text)
                .setPositiveButton(R.string.leave, (d, w) -> a.send(prompt.confirm(AllowOrDeny.ALLOW)))
                .setNegativeButton(R.string.stay, (d, w) -> a.send(prompt.confirm(AllowOrDeny.DENY)))
                .create());
        return a.result;
    }

    @Override
    public GeckoResult<PromptResponse> onRepostConfirmPrompt(GeckoSession session, RepostConfirmPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        a.show(new AlertDialog.Builder(activity)
                .setTitle(R.string.repost_title)
                .setMessage(R.string.repost_text)
                .setPositiveButton(R.string.repost_send, (d, w) -> a.send(prompt.confirm(AllowOrDeny.ALLOW)))
                .setNegativeButton(R.string.cancel, (d, w) -> a.send(prompt.confirm(AllowOrDeny.DENY)))
                .create());
        return a.result;
    }

    // A site that asks for a user name and password itself (not a page with a form).
    @Override
    public GeckoResult<PromptResponse> onAuthPrompt(GeckoSession session, AuthPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        boolean onlyPassword = (prompt.authOptions.flags & AuthPrompt.AuthOptions.Flags.ONLY_PASSWORD) != 0;
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        EditText user = new EditText(activity);
        user.setHint(R.string.auth_user);
        user.setSingleLine(true);
        if (prompt.authOptions.username != null) user.setText(prompt.authOptions.username);
        EditText pass = new EditText(activity);
        pass.setHint(R.string.auth_password);
        pass.setSingleLine(true);
        pass.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        if (!onlyPassword) box.addView(user);
        box.addView(pass);
        String host = Uri.parse(prompt.authOptions.uri == null ? "" : prompt.authOptions.uri).getHost();
        a.show(new AlertDialog.Builder(activity)
                .setTitle(activity.getString(R.string.auth_title, host == null ? "" : host))
                .setMessage(prompt.message)
                .setView(padded(box))
                .setPositiveButton(R.string.auth_sign_in, (d, w) -> a.send(onlyPassword
                        ? prompt.confirm(pass.getText().toString())
                        : prompt.confirm(user.getText().toString(), pass.getText().toString())))
                .setNegativeButton(R.string.cancel, null)
                .create());
        return a.result;
    }

    // ---- lists: <select>, and menus ----

    @Override
    public GeckoResult<PromptResponse> onChoicePrompt(GeckoSession session, ChoicePrompt prompt) {
        if (gone()) return null;
        // Groups (<optgroup>) become a heading line followed by their items.
        List<ChoicePrompt.Choice> rows = new ArrayList<>();
        List<Boolean> headings = new ArrayList<>();
        flatten(prompt.choices, rows, headings);
        if (rows.isEmpty()) return null;
        Answer a = new Answer(prompt);
        AlertDialog.Builder b = new AlertDialog.Builder(activity);
        if (prompt.title != null && !prompt.title.isEmpty()) b.setTitle(prompt.title);
        if (prompt.type == ChoicePrompt.Type.MULTIPLE) {
            String[] labels = new String[rows.size()];
            boolean[] checked = new boolean[rows.size()];
            for (int i = 0; i < rows.size(); i++) {
                labels[i] = rows.get(i).label;
                checked[i] = rows.get(i).selected;
            }
            b.setMultiChoiceItems(labels, checked, (d, i, on) -> {
                ChoicePrompt.Choice c = rows.get(i);
                // Headings and disabled items cannot be picked: undo the tick.
                if (headings.get(i) || c.disabled) {
                    checked[i] = !on;
                    ((AlertDialog) d).getListView().setItemChecked(i, !on);
                } else {
                    checked[i] = on;
                }
            });
            b.setPositiveButton(android.R.string.ok, (d, w) -> {
                List<ChoicePrompt.Choice> picked = new ArrayList<>();
                for (int i = 0; i < rows.size(); i++) if (checked[i] && !headings.get(i)) picked.add(rows.get(i));
                a.send(prompt.confirm(picked.toArray(new ChoicePrompt.Choice[0])));
            });
            b.setNegativeButton(R.string.cancel, null);
        } else {
            ArrayAdapter<ChoicePrompt.Choice> adapter = new ArrayAdapter<ChoicePrompt.Choice>(
                    activity, android.R.layout.simple_list_item_1, rows) {
                @Override
                public boolean isEnabled(int i) {
                    return !headings.get(i) && !rows.get(i).disabled;
                }

                @Override
                public boolean areAllItemsEnabled() {
                    return false;
                }

                @Override
                public View getView(int i, View convert, ViewGroup parent) {
                    TextView v = (TextView) super.getView(i, convert, parent);
                    ChoicePrompt.Choice c = rows.get(i);
                    boolean heading = headings.get(i);
                    v.setText(heading ? c.label : (c.selected ? "\u2713  " : "     ") + c.label);
                    v.setAlpha(heading || c.disabled ? 0.5f : 1f);
                    v.setAllCaps(false);
                    return v;
                }
            };
            b.setAdapter(adapter, (d, i) -> a.send(prompt.confirm(rows.get(i))));
        }
        a.show(b.create());
        return a.result;
    }

    private static void flatten(ChoicePrompt.Choice[] in, List<ChoicePrompt.Choice> rows, List<Boolean> headings) {
        if (in == null) return;
        for (ChoicePrompt.Choice c : in) {
            if (c.separator) continue;
            if (c.items != null) {
                rows.add(c);
                headings.add(true);
                flatten(c.items, rows, headings);
            } else {
                rows.add(c);
                headings.add(false);
            }
        }
    }

    // ---- files to upload: through the system's file picker ----

    @Override
    public GeckoResult<PromptResponse> onFilePrompt(GeckoSession session, FilePrompt prompt) {
        if (gone() || prompt.type == FilePrompt.Type.FOLDER) return null;
        if (waitingFileResult != null && waitingFile != null) waitingFileResult.complete(waitingFile.dismiss());
        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        String[] types = mimeTypes(prompt.mimeTypes);
        if (types.length == 1) {
            pick.setType(types[0]);
        } else {
            pick.setType("*/*");
            if (types.length > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, types);
        }
        if (prompt.type == FilePrompt.Type.MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        GeckoResult<PromptResponse> result = new GeckoResult<>();
        try {
            waitingFile = prompt;
            waitingFileResult = result;
            activity.startActivityForResult(pick, REQUEST_FILE);
        } catch (ActivityNotFoundException e) {
            waitingFile = null;
            waitingFileResult = null;
            return GeckoResult.fromValue(prompt.dismiss());
        }
        return result;
    }

    // The page's "accept" list (".json", "image/*", "application/json") as types the picker
    // understands. Anything not known as a type makes the picker show all files, so a
    // file is never hidden only because the phone names its type differently.
    private static String[] mimeTypes(String[] accept) {
        Set<String> out = new LinkedHashSet<>();
        if (accept == null) return new String[0];
        for (String t : accept) {
            if (t == null || t.isEmpty()) continue;
            String type = t.trim().toLowerCase(Locale.ROOT);
            if (type.startsWith(".")) {
                type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
                if (type == null) return new String[0];
            }
            out.add(type);
        }
        // A saved .json file is often listed as plain text or as "some bytes".
        if (out.contains("application/json")) {
            out.add("text/plain");
            out.add("application/octet-stream");
        }
        return out.toArray(new String[0]);
    }

    /** The answer of the file picker (called by the activity). */
    void onFileResult(int resultCode, Intent data) {
        FilePrompt prompt = waitingFile;
        GeckoResult<PromptResponse> result = waitingFileResult;
        waitingFile = null;
        waitingFileResult = null;
        if (prompt == null || result == null) return;
        List<Uri> uris = new ArrayList<>();
        if (resultCode == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }
        // A picker hands out "content:" addresses. Anything else is not read: a "file:"
        // address could point at this app's own files (the sign-in cookies among them),
        // which would then be sent to the web site.
        uris.removeIf(u -> u == null || !android.content.ContentResolver.SCHEME_CONTENT.equals(u.getScheme()));
        if (uris.isEmpty()) {
            result.complete(prompt.dismiss());
            return;
        }
        // The engine reads only real files, and the picker gives "content:" addresses (the
        // file may even be in the cloud). So each file is first copied into the app's own
        // cache folder, away from the screen's thread.
        android.content.Context app = activity.getApplicationContext();
        android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
        new Thread(() -> {
            List<Uri> files = new ArrayList<>();
            java.io.File dir = new java.io.File(app.getCacheDir(), "uploads");
            deleteAll(dir);
            dir.mkdirs();
            for (int i = 0; i < uris.size(); i++) {
                java.io.File copy = copyToCache(app, uris.get(i), new java.io.File(dir, String.valueOf(i)));
                if (copy != null) files.add(Uri.fromFile(copy));
            }
            ui.post(() -> {
                if (files.isEmpty()) result.complete(prompt.dismiss());
                else if (prompt.type == FilePrompt.Type.MULTIPLE) result.complete(prompt.confirm(app, files.toArray(new Uri[0])));
                else result.complete(prompt.confirm(app, files.get(0)));
            });
        }, "upload").start();
    }

    // The file keeps its name (pages show it, and may check its ending such as ".json").
    private static java.io.File copyToCache(android.content.Context app, Uri uri, java.io.File folder) {
        String name = null;
        try (android.database.Cursor c = app.getContentResolver().query(uri,
                new String[] {android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (RuntimeException e) {
            name = null;
        }
        if (name == null || name.isEmpty()) name = uri.getLastPathSegment();
        if (name == null || name.isEmpty()) name = "file";
        name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        folder.mkdirs();
        java.io.File out = new java.io.File(folder, name);
        try (java.io.InputStream in = app.getContentResolver().openInputStream(uri);
                java.io.OutputStream os = new java.io.FileOutputStream(out)) {
            if (in == null) return null;
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) os.write(buf, 0, n);
            return out;
        } catch (java.io.IOException | RuntimeException e) {
            android.util.Log.w("YTC", "could not read the picked file", e);
            return null;
        }
    }

    private static void deleteAll(java.io.File f) {
        java.io.File[] inside = f.listFiles();
        if (inside != null) for (java.io.File g : inside) deleteAll(g);
        f.delete();
    }

    // ---- colour, date and time ----

    @Override
    public GeckoResult<PromptResponse> onColorPrompt(GeckoSession session, ColorPrompt prompt) {
        if (gone()) return null;
        Answer a = new Answer(prompt);
        EditText input = new EditText(activity);
        input.setSingleLine(true);
        input.setHint("#rrggbb");
        if (prompt.defaultValue != null) input.setText(prompt.defaultValue);
        a.show(new AlertDialog.Builder(activity)
                .setTitle(R.string.color_title)
                .setView(padded(input))
                .setPositiveButton(android.R.string.ok, (d, w) -> {
                    String text = input.getText().toString().trim();
                    try {
                        int c = Color.parseColor(text.startsWith("#") ? text : "#" + text);
                        a.send(prompt.confirm(String.format(Locale.ROOT, "#%06x", c & 0xFFFFFF)));
                    } catch (IllegalArgumentException e) {
                        a.send(prompt.dismiss());
                    }
                })
                .setNegativeButton(R.string.cancel, null)
                .create());
        return a.result;
    }

    @Override
    public GeckoResult<PromptResponse> onDateTimePrompt(GeckoSession session, DateTimePrompt prompt) {
        if (gone()) return null;
        String v = prompt.defaultValue == null ? "" : prompt.defaultValue;
        java.util.Calendar now = java.util.Calendar.getInstance();
        if (prompt.type == DateTimePrompt.Type.DATE) {
            int[] ymd = date(v, now);
            Answer a = new Answer(prompt);
            DatePickerDialog dialog = new DatePickerDialog(activity, (p, y, m, d) ->
                    a.send(prompt.confirm(String.format(Locale.ROOT, "%04d-%02d-%02d", y, m + 1, d))),
                    ymd[0], ymd[1], ymd[2]);
            // "Clear" empties the field, which the picker itself cannot do.
            dialog.setButton(DialogInterface.BUTTON_NEUTRAL, activity.getString(R.string.clear), (d, w) -> a.send(prompt.confirm("")));
            a.show(dialog);
            return a.result;
        }
        if (prompt.type == DateTimePrompt.Type.TIME) {
            int[] hm = time(v, now);
            Answer a = new Answer(prompt);
            TimePickerDialog dialog = new TimePickerDialog(activity, (p, h, m) ->
                    a.send(prompt.confirm(String.format(Locale.ROOT, "%02d:%02d", h, m))),
                    hm[0], hm[1], true);
            dialog.setButton(DialogInterface.BUTTON_NEUTRAL, activity.getString(R.string.clear), (d, w) -> a.send(prompt.confirm("")));
            a.show(dialog);
            return a.result;
        }
        // Month, week, and date with time: no picker here, the page gets "Cancel".
        return null;
    }

    private static int[] date(String v, java.util.Calendar now) {
        try {
            String[] p = v.split("-");
            return new int[] {Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2])};
        } catch (RuntimeException e) {
            return new int[] {now.get(java.util.Calendar.YEAR), now.get(java.util.Calendar.MONTH),
                    now.get(java.util.Calendar.DAY_OF_MONTH)};
        }
    }

    private static int[] time(String v, java.util.Calendar now) {
        try {
            String[] p = v.split(":");
            return new int[] {Integer.parseInt(p[0]), Integer.parseInt(p[1])};
        } catch (RuntimeException e) {
            return new int[] {now.get(java.util.Calendar.HOUR_OF_DAY), now.get(java.util.Calendar.MINUTE)};
        }
    }

    // ---- sharing (the page's "Share" button) ----

    @Override
    public GeckoResult<PromptResponse> onSharePrompt(GeckoSession session, SharePrompt prompt) {
        if (gone()) return null;
        StringBuilder text = new StringBuilder();
        if (prompt.text != null) text.append(prompt.text);
        if (prompt.uri != null) text.append(text.length() > 0 ? "\n" : "").append(prompt.uri);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text.toString());
        if (prompt.title != null) send.putExtra(Intent.EXTRA_SUBJECT, prompt.title);
        try {
            activity.startActivity(Intent.createChooser(send, null));
            return GeckoResult.fromValue(prompt.confirm(SharePrompt.Result.SUCCESS));
        } catch (ActivityNotFoundException e) {
            return GeckoResult.fromValue(prompt.confirm(SharePrompt.Result.FAILURE));
        }
    }

    private View padded(View v) {
        LinearLayout box = new LinearLayout(activity);
        int pad = Math.round(20 * activity.getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(v, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return box;
    }
}
