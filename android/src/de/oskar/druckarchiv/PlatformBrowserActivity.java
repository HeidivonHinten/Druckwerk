package de.oskar.druckarchiv;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * In-App-Browser für Modell-Plattformen.
 *
 * Jede Plattform läuft in einem eigenen Android-Prozess mit
 * eigenem WebView-Datenverzeichnis (setDataDirectorySuffix).
 * Dadurch bleiben Cookies, Local Storage und Sitzung pro
 * Plattform getrennt und persistent erhalten. Nutzer meldet
 * sich auf der offiziellen Webseite an. DruckWerk speichert,
 * liest oder protokolliert kein Passwort und keine
 * Zugangsdaten. „Sitzung löschen“ löscht nur die isolierte
 * Sitzung dieser einen Plattform. Kauf-/Login-Schranken
 * bleiben bestehen; Social Login kann vom Anbieter im
 * eingebetteten Browser blockiert werden.
 */
public class PlatformBrowserActivity extends Activity {
    public static final String EXTRA_PLATFORM = "platform";
    public static final String EXTRA_NAME = "name";
    public static final String EXTRA_URL = "url";
    public static final String EXTRA_CLEAR = "clear_session";

    private WebView webView;
    private WebView popupView;
    private FrameLayout webContainer;
    private TextView titleView;
    private Button backButton;
    private Button forwardButton;
    private String platform = "";
    private String platformName = "Plattform";
    private String homeUrl = "";
    private final Set<Long> downloadIds = new HashSet<Long>();
    private final Map<Long, String> downloadNames =
            new HashMap<Long, String>();
    private BroadcastReceiver downloadReceiver;

    /* Pro Plattform eigene Activity (eigener Prozess im Manifest),
       damit das WebView-Datenverzeichnis vor der ersten WebView
       dieses Prozesses gesetzt werden kann. */
    public static class MakerWorldBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() { return "makerworld"; }
    }
    public static class PrintablesBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() { return "printables"; }
    }
    public static class ThingiverseBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() { return "thingiverse"; }
    }
    public static class MyMiniFactoryBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() {
            return "myminifactory";
        }
    }
    public static class Cults3dBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() { return "cults3d"; }
    }
    public static class ThangsBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() { return "thangs"; }
    }
    public static class GrabCadBrowserActivity
            extends PlatformBrowserActivity {
        @Override protected String fixedPlatform() { return "grabcad"; }
    }

    protected String fixedPlatform() { return ""; }

    public static Class<?> activityClassFor(String platform) {
        if ("makerworld".equals(platform)) {
            return MakerWorldBrowserActivity.class;
        }
        if ("printables".equals(platform)) {
            return PrintablesBrowserActivity.class;
        }
        if ("thingiverse".equals(platform)) {
            return ThingiverseBrowserActivity.class;
        }
        if ("myminifactory".equals(platform)) {
            return MyMiniFactoryBrowserActivity.class;
        }
        if ("cults3d".equals(platform)) {
            return Cults3dBrowserActivity.class;
        }
        if ("thangs".equals(platform)) {
            return ThangsBrowserActivity.class;
        }
        if ("grabcad".equals(platform)) {
            return GrabCadBrowserActivity.class;
        }
        return null;
    }

    public static String homeUrlFor(String platform) {
        if ("makerworld".equals(platform)) {
            return "https://makerworld.com/de";
        }
        if ("printables".equals(platform)) {
            return "https://www.printables.com/";
        }
        if ("thingiverse".equals(platform)) {
            return "https://www.thingiverse.com/";
        }
        if ("myminifactory".equals(platform)) {
            return "https://www.myminifactory.com/";
        }
        if ("cults3d".equals(platform)) {
            return "https://cults3d.com/";
        }
        if ("thangs".equals(platform)) {
            return "https://thangs.com/";
        }
        if ("grabcad".equals(platform)) {
            return "https://grabcad.com/library";
        }
        return "";
    }

    public static String[] domainsFor(String platform) {
        if ("makerworld".equals(platform)) {
            /* MakerWorld-Anmeldung läuft über die offizielle
               MakerWorld-/Bambu-Lab-Kontoseite; Drucker und
               Verbindungen bleiben trotzdem Anycubic-only. */
            return new String[]{"makerworld.com", "bambulab.com"};
        }
        if ("printables".equals(platform)) {
            return new String[]{"printables.com", "prusa3d.com"};
        }
        if ("thingiverse".equals(platform)) {
            return new String[]{"thingiverse.com", "makerbot.com"};
        }
        if ("myminifactory".equals(platform)) {
            return new String[]{"myminifactory.com"};
        }
        if ("cults3d".equals(platform)) {
            return new String[]{"cults3d.com"};
        }
        if ("thangs".equals(platform)) {
            return new String[]{"thangs.com"};
        }
        if ("grabcad".equals(platform)) {
            return new String[]{"grabcad.com"};
        }
        return new String[0];
    }

    public static boolean isAllowedInitialUrl(String platform, String url) {
        try {
            Uri uri = Uri.parse(url == null ? "" : url);
            if (!"https".equals(uri.getScheme())) return false;
            String host = uri.getHost() == null ? ""
                    : uri.getHost().toLowerCase(Locale.ROOT);
            for (String domain : domainsFor(platform)) {
                if (host.equals(domain) || host.endsWith("." + domain)) {
                    return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    /* Löscht die isolierte Sitzung dieser Plattform. Läuft im
       eigenen Plattform-Prozess, deshalb trifft removeAllCookies
       nur diese Plattform und keine andere. */
    private void clearOwnSession() {
        try {
            CookieManager cookies = CookieManager.getInstance();
            cookies.removeAllCookies(new ValueCallback<Boolean>() {
                @Override public void onReceiveValue(Boolean value) {
                    CookieManager.getInstance().flush();
                }
            });
            cookies.flush();
        } catch (Exception ignored) {
        }
        try {
            WebStorage.getInstance().deleteAllData();
        } catch (Exception ignored) {
        }
        if (webView != null) {
            webView.clearCache(true);
            webView.clearHistory();
            webView.clearFormData();
        }
        if (popupView != null) closePopup();
    }

    private Button toolButton(String text, View.OnClickListener click) {
        Button button = new Button(this);
        button.setText(text);
        button.setTextSize(15);
        button.setMinHeight(112);
        button.setOnClickListener(click);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        params.setMargins(4, 4, 4, 4);
        button.setLayoutParams(params);
        return button;
    }

    private WebView activeView() {
        return popupView != null ? popupView : webView;
    }

    private void updateNavButtons() {
        WebView view = activeView();
        if (backButton != null) {
            backButton.setEnabled(view != null
                    && (view.canGoBack() || popupView != null));
        }
        if (forwardButton != null) {
            forwardButton.setEnabled(view != null && view.canGoForward());
        }
    }

    private void configure(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        /* Login-Popups (OAuth-Fenster, target=_blank) in derselben
           Plattform-Sitzung öffnen statt ins Leere laufen lassen. */
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            settings.setSafeBrowsingEnabled(true);
        }
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, true);
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView parent, boolean dialog,
                    boolean userGesture, Message resultMsg) {
                if (popupView != null) closePopup();
                WebView popup = new WebView(PlatformBrowserActivity.this);
                popup.setLayoutParams(new FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT));
                configure(popup);
                popupView = popup;
                webContainer.addView(popup);
                WebView.WebViewTransport transport =
                        (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popup);
                resultMsg.sendToTarget();
                updateNavButtons();
                return true;
            }

            @Override
            public void onCloseWindow(WebView window) {
                if (window == popupView) closePopup();
            }
        });
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v,
                    WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? ""
                        : uri.getScheme().toLowerCase(Locale.ROOT);
                if ("https".equals(scheme) || "http".equals(scheme)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String pageUrl,
                    android.graphics.Bitmap favicon) {
                updateNavButtons();
            }

            @Override
            public void onPageFinished(WebView v, String pageUrl) {
                CookieManager.getInstance().flush();
                String title = v.getTitle();
                titleView.setText(platformName
                        + (title == null || title.length() == 0
                        ? " · verbunden bleiben aktiv"
                        : " · " + title));
                updateNavButtons();
            }

            @Override
            public void doUpdateVisitedHistory(WebView v, String pageUrl,
                    boolean isReload) {
                updateNavButtons();
            }
        });
        view.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String downloadUrl,
                    String userAgent, String contentDisposition,
                    String mimeType, long contentLength) {
                startDownload(downloadUrl, userAgent,
                        contentDisposition, mimeType);
            }
        });
    }

    private void closePopup() {
        if (popupView == null) return;
        WebView popup = popupView;
        popupView = null;
        if (webContainer != null) webContainer.removeView(popup);
        popup.stopLoading();
        popup.destroy();
        updateNavButtons();
    }

    private void startDownload(String downloadUrl, String userAgent,
            String contentDisposition, String mimeType) {
        String scheme = "";
        try {
            scheme = Uri.parse(downloadUrl == null ? "" : downloadUrl)
                    .getScheme();
            if (scheme == null) scheme = "";
            scheme = scheme.toLowerCase(Locale.ROOT);
        } catch (Exception ignored) {
        }
        if (!"https".equals(scheme) && !"http".equals(scheme)) {
            /* Blob-/Data-Downloads kann der DownloadManager nicht
               holen. Keine Schranke umgehen: ehrlich melden. */
            Toast.makeText(this,
                    "Diese Datei liefert die Plattform nur im "
                    + "Browser (Blob). Bitte im externen Browser "
                    + "laden und danach „Datei importieren“.",
                    Toast.LENGTH_LONG).show();
            return;
        }
        try {
            String fileName = URLUtil.guessFileName(
                    downloadUrl, contentDisposition, mimeType);
            DownloadManager.Request request =
                    new DownloadManager.Request(Uri.parse(downloadUrl));
            request.setMimeType(mimeType);
            request.setTitle(fileName);
            request.setDescription(platformName
                    + " · danach in DruckWerk importieren");
            request.setNotificationVisibility(
                    DownloadManager.Request
                            .VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS, fileName);
            if (userAgent != null) {
                request.addRequestHeader("User-Agent", userAgent);
            }
            String cookie = CookieManager.getInstance()
                    .getCookie(downloadUrl);
            if (cookie != null && cookie.length() > 0) {
                request.addRequestHeader("Cookie", cookie);
            }
            DownloadManager manager = (DownloadManager)
                    getSystemService(DOWNLOAD_SERVICE);
            long id = manager.enqueue(request);
            downloadIds.add(id);
            downloadNames.put(id, fileName);
            Toast.makeText(this,
                    "Download läuft. Danach fragt DruckWerk, ob "
                    + "die Datei importiert werden soll.",
                    Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Toast.makeText(this,
                    "Download konnte nicht gestartet werden.",
                    Toast.LENGTH_SHORT).show();
        }
    }

    private void registerDownloadReceiver() {
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                long id = intent.getLongExtra(
                        DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (!downloadIds.contains(id)) return;
                downloadIds.remove(id);
                String name = downloadNames.remove(id);
                DownloadManager manager = (DownloadManager)
                        getSystemService(DOWNLOAD_SERVICE);
                Cursor cursor = null;
                try {
                    cursor = manager.query(
                            new DownloadManager.Query().setFilterById(id));
                    if (cursor == null || !cursor.moveToFirst()) return;
                    int status = cursor.getInt(cursor.getColumnIndex(
                            DownloadManager.COLUMN_STATUS));
                    String localUri = cursor.getString(
                            cursor.getColumnIndex(
                                    DownloadManager.COLUMN_LOCAL_URI));
                    String title = cursor.getString(
                            cursor.getColumnIndex(
                                    DownloadManager.COLUMN_TITLE));
                    if (title != null && title.length() > 0) name = title;
                    if (status == DownloadManager.STATUS_SUCCESSFUL
                            && localUri != null) {
                        offerImport(name, localUri);
                    } else {
                        Toast.makeText(PlatformBrowserActivity.this,
                                "Download nicht fertig. Bitte auf der "
                                + "Plattform erneut versuchen.",
                                Toast.LENGTH_LONG).show();
                    }
                } catch (Exception ignored) {
                } finally {
                    if (cursor != null) cursor.close();
                }
            }
        };
        IntentFilter filter = new IntentFilter(
                DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            registerReceiver(downloadReceiver, filter,
                    Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(downloadReceiver, filter);
        }
    }

    private void offerImport(final String name, final String localUri) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
                .setTitle("Download fertig")
                .setMessage((name == null ? "Datei" : name)
                        + "\n\nIn DruckWerk importieren?")
                .setPositiveButton("Importieren",
                        new DialogInterface.OnClickListener() {
                            @Override public void onClick(
                                    DialogInterface dialog, int which) {
                                Intent intent = new Intent(
                                        PlatformBrowserActivity.this,
                                        MainActivity.class);
                                intent.putExtra(
                                        MainActivity.EXTRA_IMPORT_URI,
                                        localUri);
                                intent.addFlags(
                                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                                try {
                                    intent.setData(Uri.parse(localUri));
                                } catch (Exception ignored) {
                                }
                                startActivity(intent);
                                finish();
                            }
                        })
                .setNegativeButton("Später", null)
                .show();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        platform = fixedPlatform();
        if (platform == null || platform.length() == 0) {
            platform = getIntent().getStringExtra(EXTRA_PLATFORM);
        }
        if (platform == null) platform = "";
        platformName = getIntent().getStringExtra(EXTRA_NAME);
        if (platformName == null || platformName.length() == 0) {
            platformName = "Plattform";
        }
        homeUrl = homeUrlFor(platform);
        String url = getIntent().getStringExtra(EXTRA_URL);
        boolean clear = getIntent().getBooleanExtra(EXTRA_CLEAR, false);
        if (clear && (url == null || url.length() == 0)) url = homeUrl;
        if (!isAllowedInitialUrl(platform, url)) {
            Toast.makeText(this, "Adresse nicht erlaubt.",
                    Toast.LENGTH_SHORT).show();
            finish();
            return;
        }

        /* Eigene Sitzung pro Plattform: Datenverzeichnis setzen,
           bevor in diesem Prozess die erste WebView entsteht. */
        try {
            WebView.setDataDirectorySuffix("platform_" + platform);
        } catch (Exception ignored) {
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#f5f3e8"));

        titleView = new TextView(this);
        titleView.setText(platformName
                + " · Anmeldung bleibt in der App gespeichert");
        titleView.setTextSize(17);
        titleView.setTextColor(Color.parseColor("#2e2a22"));
        titleView.setGravity(Gravity.CENTER_VERTICAL);
        titleView.setPadding(24, 18, 24, 8);
        root.addView(titleView);

        TextView hint = new TextView(this);
        hint.setText("Einmal auf der offiziellen Seite anmelden. "
                + "Sitzung bleibt nur für diese Plattform in der "
                + "App. DruckWerk speichert kein Passwort. "
                + "Social Login kann der Anbieter hier blockieren.");
        hint.setTextSize(14);
        hint.setTextColor(Color.parseColor("#5f5545"));
        hint.setPadding(24, 0, 24, 10);
        root.addView(hint);

        LinearLayout tools = new LinearLayout(this);
        tools.setOrientation(LinearLayout.HORIZONTAL);
        tools.setPadding(8, 0, 8, 4);
        backButton = toolButton("‹ Zurück", new View.OnClickListener() {
            @Override public void onClick(View v) {
                WebView view = activeView();
                if (view != null && view.canGoBack()) view.goBack();
                else if (popupView != null) closePopup();
                else finish();
                updateNavButtons();
            }
        });
        tools.addView(backButton);
        forwardButton = toolButton("Weiter ›", new View.OnClickListener() {
            @Override public void onClick(View v) {
                WebView view = activeView();
                if (view != null && view.canGoForward()) view.goForward();
                updateNavButtons();
            }
        });
        tools.addView(forwardButton);
        tools.addView(toolButton("Neu laden", new View.OnClickListener() {
            @Override public void onClick(View v) {
                WebView view = activeView();
                if (view != null) view.reload();
            }
        }));
        tools.addView(toolButton("Sitzung löschen",
                new View.OnClickListener() {
                    @Override public void onClick(View v) {
                        clearOwnSession();
                        if (webView != null) webView.loadUrl(homeUrl);
                        Toast.makeText(PlatformBrowserActivity.this,
                                "Sitzung für " + platformName
                                + " gelöscht. Abmelden auf der "
                                + "Plattform geht dort im Konto.",
                                Toast.LENGTH_LONG).show();
                        updateNavButtons();
                    }
                }));
        tools.addView(toolButton("Fertig", new View.OnClickListener() {
            @Override public void onClick(View v) { finish(); }
        }));
        root.addView(tools);

        webContainer = new FrameLayout(this);
        webContainer.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        configure(webView);
        webContainer.addView(webView);
        root.addView(webContainer);
        setContentView(root);
        registerDownloadReceiver();

        if (clear) {
            clearOwnSession();
            Toast.makeText(this,
                    "Sitzung für " + platformName + " gelöscht.",
                    Toast.LENGTH_SHORT).show();
            webView.loadUrl(homeUrl);
        } else if (savedInstanceState != null
                && webView.restoreState(savedInstanceState) != null) {
            updateNavButtons();
        } else {
            webView.loadUrl(url);
        }
        updateNavButtons();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        WebView view = activeView();
        if (view != null && view.canGoBack()) {
            view.goBack();
            updateNavButtons();
        } else if (popupView != null) {
            closePopup();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (downloadReceiver != null) {
            try {
                unregisterReceiver(downloadReceiver);
            } catch (Exception ignored) {
            }
            downloadReceiver = null;
        }
        closePopup();
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
