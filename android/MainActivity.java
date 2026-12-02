package com.myworkspace.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.speech.RecognizerIntent;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;
import java.net.URI;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final int PICK_FILES = 1;
    private static final int DICTATE = 2;
    private static final int BLUE = Color.rgb(11,87,208);
    private WebView web;
    private LinearLayout container;
    private ProgressBar progress;
    private TextView offline;
    private String origin;
    private ValueCallback<Uri[]> pendingFiles;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        origin = getPreferences(MODE_PRIVATE).getString("host", "");
        container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setBackgroundColor(Color.rgb(244,247,252));
        if (Build.VERSION.SDK_INT >= 30) {
            container.setOnApplyWindowInsetsListener((view,insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left,bars.top,bars.right,bars.bottom);
                return insets;
            });
        }
        setContentView(container);
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(12),0,dp(4),0);
        TextView title = new TextView(this);
        title.setText("My Workspace");
        title.setTextSize(17);
        title.setTextColor(BLUE);
        toolbar.addView(title,new LinearLayout.LayoutParams(0,dp(48),1));
        title.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.addView(action("刷新",view -> connect()));
        toolbar.addView(action("主机",view -> chooseHost()));
        container.addView(toolbar);

        progress = new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setVisibility(View.GONE);
        container.addView(progress,new LinearLayout.LayoutParams(-1,dp(3)));
        offline = new TextView(this);
        offline.setGravity(Gravity.CENTER);
        offline.setPadding(dp(24),dp(20),dp(24),dp(20));
        offline.setTextColor(BLUE);
        offline.setTextSize(16);
        offline.setVisibility(View.GONE);
        offline.setOnClickListener(view -> connect());
        container.addView(offline,new LinearLayout.LayoutParams(-1,-2));

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUserAgentString(settings.getUserAgentString()+" MyWorkspaceAndroid/1.0");
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request) {
                Uri url = request.getUrl();
                if (sameOrigin(url)) return false;
                if (request.isForMainFrame() && "myworkspace-android://dictate".equals(url.toString())) {
                    dictate();
                    return true;
                }
                if (request.isForMainFrame() && request.hasGesture() &&
                    ("https".equalsIgnoreCase(url.getScheme()) || "http".equalsIgnoreCase(url.getScheme()))) {
                    launch(new Intent(Intent.ACTION_VIEW,url),"无法打开链接");
                }
                return true;
            }
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error) {
                if (request.isForMainFrame()) showError("无法连接主机，请确认 Tailscale 已连接、电脑已开机。点这里重试。");
            }
            @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 500) {
                    showError("工作台服务暂不可用。点这里重试。");
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view,int value) {
                progress.setProgress(value);
                progress.setVisibility(value < 100 ? View.VISIBLE : View.GONE);
            }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if (!sameOrigin(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) return false;
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = callback;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                picker.setType(types.length == 1 && types[0].contains("/") ? types[0] : "*/*");
                picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(picker,PICK_FILES); }
                catch (android.content.ActivityNotFoundException error) { finishPick(null); toast("无法打开文件选择器"); }
                return true;
            }
        });
        web.setDownloadListener((url,userAgent,disposition,mime,size) ->
            download(url,disposition,mime));
        container.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        if (origin.isEmpty()) chooseHost(); else connect();
    }

    private Button action(String text,View.OnClickListener callback) {
        Button button = new Button(this,null,android.R.attr.borderlessButtonStyle);
        button.setText(text);
        button.setTextColor(BLUE);
        button.setMinWidth(dp(48));
        button.setMinimumWidth(dp(48));
        button.setPadding(dp(5),0,dp(5),0);
        button.setOnClickListener(callback);
        return button;
    }

    private void chooseHost() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("https://电脑名.网络名.ts.net");
        input.setText(origin);
        LinearLayout field = new LinearLayout(this);
        field.setPadding(dp(20),0,dp(20),dp(8));
        field.addView(input,new LinearLayout.LayoutParams(-1,-2));
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("连接电脑工作台")
            .setMessage("手机和电脑先登录同一个 Tailscale 网络，然后输入电脑的 HTTPS 地址。")
            .setView(field).setNegativeButton("取消",null).setPositiveButton("连接",null).create();
        dialog.setOnShowListener(unused -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String next = normalize(input.getText().toString());
            if (next == null) {
                input.setError("请输入完整的 HTTPS 主机地址");
                return;
            }
            boolean changed = !next.equals(origin);
            origin = next;
            getPreferences(MODE_PRIVATE).edit().putString("host",origin).apply();
            dialog.dismiss();
            if (changed) {
                web.stopLoading();
                web.loadUrl(origin+"/");
                hideError();
            } else connect();
        }));
        dialog.show();
    }

    static String normalize(String raw) {
        try {
            URI url = new URI(raw.trim());
            int port = url.getPort();
            if (!"https".equalsIgnoreCase(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null
                || (!url.getPath().isEmpty() && !"/".equals(url.getPath())) || url.getQuery() != null
                || url.getFragment() != null || port == 0 || port > 65535) return null;
            return "https://" + url.getHost().toLowerCase(java.util.Locale.ROOT) + (port > 0 && port != 443 ? ":"+port : "");
        } catch (Exception error) { return null; }
    }

    private boolean sameOrigin(Uri url) {
        if (!"https".equalsIgnoreCase(url.getScheme()) || url.getEncodedUserInfo() != null || url.getHost() == null) return false;
        int port = url.getPort();
        return origin.equals("https://" + url.getHost().toLowerCase(java.util.Locale.ROOT) +
            (port > 0 && port != 443 ? ":"+port : ""));
    }
    private void connect() {
        if (origin.isEmpty()) { chooseHost(); return; }
        hideError();
        String current = web.getUrl();
        if (current != null && sameOrigin(Uri.parse(current))) web.reload();
        else web.loadUrl(origin+"/");
    }
    private void showError(String message) {
        offline.setText(message);
        offline.setVisibility(View.VISIBLE);
        web.setVisibility(View.GONE);
    }
    private void hideError() {
        offline.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
    }
    private void finishPick(Uri[] files) {
        ValueCallback<Uri[]> callback = pendingFiles;
        pendingFiles = null;
        if (callback != null) callback.onReceiveValue(files);
    }
    private void dictate() {
        String current = web.getUrl();
        if (current == null || !sameOrigin(Uri.parse(current))) { toast("请先打开收录页面"); return; }
        web.evaluateJavascript("(()=>{try{return localStorage.getItem('mw-voice-language') || 'zh-CN'}catch{return 'zh-CN'}})()", value -> {
            if (web.getUrl() == null || !sameOrigin(Uri.parse(web.getUrl()))) return;
            String language = "zh-CN";
            try { language = new org.json.JSONArray("["+value+"]").getString(0); } catch (Exception ignored) {}
            if (!language.matches("[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}")) language = "zh-CN";
            startDictation(language);
        });
    }
    private void startDictation(String language) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,language);
        try { startActivityForResult(intent,DICTATE); }
        catch (android.content.ActivityNotFoundException error) { toast("手机没有语音识别服务，可以使用键盘语音输入"); }
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
        super.onActivityResult(requestCode,resultCode,data);
        if (requestCode == PICK_FILES) {
            Uri[] files = WebChromeClient.FileChooserParams.parseResult(resultCode,data);
            if (resultCode == RESULT_OK && data != null && data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i=0;i<files.length;i++) files[i] = data.getClipData().getItemAt(i).getUri();
            }
            if (files != null) for (Uri file : files) {
                if (file == null || !"content".equals(file.getScheme())) { finishPick(null); return; }
            }
            finishPick(files);
        } else if (requestCode == DICTATE && resultCode == RESULT_OK && data != null && web.getUrl() != null
            && sameOrigin(Uri.parse(web.getUrl()))) {
            ArrayList<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (results == null || results.isEmpty()) return;
            web.evaluateJavascript("(()=>{const el=document.querySelector('textarea:focus:not(:disabled)') || document.querySelector('dialog[open] textarea:not(:disabled), #capture-form textarea:not(:disabled), #calendar-plan-form textarea:not(:disabled), #assistant-form textarea:not(:disabled)');"
                +"if(!el)return false;const text="+JSONObject.quote(results.get(0))+";el.focus();"
                +"el.setRangeText(text.slice(0,Math.max(0,(el.maxLength<0?12000:el.maxLength)-el.value.length+el.selectionEnd-el.selectionStart)),el.selectionStart,el.selectionEnd,'end');"
                +"el.dispatchEvent(new Event('input',{bubbles:true}));return true})()",value -> {
                    if (!"true".equals(value)) toast("请先打开收录或编辑页面");
                });
        }
    }

    private void download(String url,String disposition,String mime) {
        Uri uri = Uri.parse(url);
        if (!sameOrigin(uri)) { toast("无法下载此链接"); return; }
        String guessed = URLUtil.guessFileName(url,disposition,mime);
        String name = guessed.replace('/','_').replace('\\','_');
        if (name.equals(".") || name.equals("..")) name = "workspace-download";
        final String file = name;
        new AlertDialog.Builder(this).setTitle("保存到手机下载目录").setMessage(file)
            .setNegativeButton("取消",null).setPositiveButton("下载",(dialog,which) -> {
                try {
                    DownloadManager.Request request = new DownloadManager.Request(uri);
                    String cookies = CookieManager.getInstance().getCookie(url);
                    if (cookies != null) request.addRequestHeader("Cookie",cookies);
                    request.setTitle(file);
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,file);
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    getSystemService(DownloadManager.class).enqueue(request);
                } catch (RuntimeException error) { toast("无法下载附件"); }
            }).show();
    }

    private int dp(int value) { return Math.round(value*getResources().getDisplayMetrics().density); }
    private void toast(String text) { Toast.makeText(this,text,Toast.LENGTH_SHORT).show(); }
    private void launch(Intent intent,String message) {
        try { startActivity(intent); }
        catch (android.content.ActivityNotFoundException error) { toast(message); }
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        finishPick(null);
        container.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
