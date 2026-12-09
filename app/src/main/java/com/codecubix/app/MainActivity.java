package com.codecubix.app;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native shell: folder picking and file reading through the Storage Access Framework.
 * The interface itself lives in assets/ (index.html, app.js, style.css).
 */
public class MainActivity extends Activity {

    private static final int PICK_FOLDER = 1;
    private static final int MAX_BYTES = 2 * 1024 * 1024;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private FrameLayout root;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("codecubix", MODE_PRIVATE);

        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web);
        setContentView(root);
        Insets.apply(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);

        web.setBackgroundColor(Color.TRANSPARENT);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true; // never leave the bundled page
            }
        });
        web.addJavascriptInterface(new Bridge(), "Native");
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onDestroy() {
        io.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.App ? App.back() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FOLDER || resultCode != RESULT_OK || data == null) return;
        Uri tree = data.getData();
        if (tree == null) return;

        // Keep access after restart, and release the previously opened folder.
        String old = prefs.getString("tree", null);
        getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (old != null && !old.equals(tree.toString())) {
            try {
                getContentResolver().releasePersistableUriPermission(
                        Uri.parse(old), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException ignored) {
                // already revoked
            }
        }
        prefs.edit().putString("tree", tree.toString()).apply();
        web.evaluateJavascript("window.App && App.openLastFolder()", null);
    }

    private Uri treeUri() throws IOException {
        String tree = prefs.getString("tree", null);
        if (tree == null) throw new IOException("No folder is open");
        return Uri.parse(tree);
    }

    private JSONArray listChildren(String docId) throws IOException, JSONException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri(), docId);
        String[] columns = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE};
        JSONArray result = new JSONArray();
        try (Cursor c = getContentResolver().query(children, columns, null, null, null)) {
            if (c == null) throw new IOException("Cannot read this folder");
            while (c.moveToNext()) {
                result.put(new JSONObject()
                        .put("id", c.getString(0))
                        .put("name", c.getString(1))
                        .put("dir", Document.MIME_TYPE_DIR.equals(c.getString(2))));
            }
        }
        return result;
    }

    private String readText(String docId) throws IOException {
        Uri file = DocumentsContract.buildDocumentUriUsingTree(treeUri(), docId);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = getContentResolver().openInputStream(file)) {
            if (in == null) throw new IOException("Cannot open this file");
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) != -1) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_BYTES) throw new IOException("File is larger than 2 MB");
            }
        }
        return decode(out.toByteArray());
    }

    private static String decode(byte[] b) throws IOException {
        // Byte order marks: Visual Studio often saves C# files with one.
        if (b.length >= 3 && b[0] == (byte) 0xEF && b[1] == (byte) 0xBB && b[2] == (byte) 0xBF) {
            return new String(b, 3, b.length - 3, StandardCharsets.UTF_8);
        }
        if (b.length >= 2 && ((b[0] == (byte) 0xFF && b[1] == (byte) 0xFE)
                || (b[0] == (byte) 0xFE && b[1] == (byte) 0xFF))) {
            return new String(b, Charset.forName("UTF-16"));
        }
        for (int i = 0; i < Math.min(b.length, 8000); i++) {
            if (b[i] == 0) throw new IOException("This is a binary file and cannot be shown as code");
        }
        return new String(b, StandardCharsets.UTF_8);
    }

    /** Sends an async result back to the page. */
    private void reply(final int requestId, final boolean ok, String payload) {
        final String js = "App.onNative(" + requestId + "," + ok + "," + JSONObject.quote(payload) + ")";
        web.post(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript(js, null);
            }
        });
    }

    /** Methods callable from JavaScript as Native.xxx(). */
    private class Bridge {

        @JavascriptInterface
        public void pickFolder() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_FOLDER);
                    } catch (android.content.ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "No file picker on this device",
                                Toast.LENGTH_LONG).show();
                    }
                }
            });
        }

        /** Returns {"id":..,"name":..} for the saved folder, or "" if there is none. */
        @JavascriptInterface
        public String lastFolder() {
            try {
                Uri tree = treeUri();
                String id = DocumentsContract.getTreeDocumentId(tree);
                Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                try (Cursor c = getContentResolver().query(
                        doc, new String[]{Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
                    if (c == null || !c.moveToFirst()) return "";
                    return new JSONObject().put("id", id).put("name", c.getString(0)).toString();
                }
            } catch (Exception e) {
                return ""; // folder was moved, deleted or access revoked
            }
        }

        @JavascriptInterface
        public void list(final int requestId, final String docId) {
            io.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        reply(requestId, true, listChildren(docId).toString());
                    } catch (Exception e) {
                        reply(requestId, false, String.valueOf(e.getMessage()));
                    }
                }
            });
        }

        @JavascriptInterface
        public void read(final int requestId, final String docId) {
            io.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        reply(requestId, true, readText(docId));
                    } catch (Exception e) {
                        reply(requestId, false, String.valueOf(e.getMessage()));
                    }
                }
            });
        }

        /** Match the system bars to the selected theme. */
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void setBars(final String color, final boolean light) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    int c = Color.parseColor(color);
                    root.setBackgroundColor(c);
                    getWindow().setStatusBarColor(c);
                    getWindow().setNavigationBarColor(c);
                    View decor = getWindow().getDecorView();
                    int dark = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                            | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR; // dark icons
                    int flags = decor.getSystemUiVisibility();
                    decor.setSystemUiVisibility(light ? flags | dark : flags & ~dark);
                }
            });
        }

        /** Locks to landscape, or returns to following the device. */
        @JavascriptInterface
        public void toggleLandscape() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    boolean locked = getRequestedOrientation()
                            == ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
                    setRequestedOrientation(locked
                            ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                            : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    Toast.makeText(MainActivity.this,
                            locked ? "Auto rotate" : "Locked to landscape", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }
}
