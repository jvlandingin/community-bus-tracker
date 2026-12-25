package org.communitybustracker.app;

import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Wakes the page while a rider waits for a bus with the phone locked.
 *
 * It knows nothing about buses, stops or riders. It keeps BusWatchService's
 * notification up, tells the page "tick" every so many seconds, and shows
 * whatever words the page hands it. Asking for the buses, deciding that one
 * is near and ringing are index.html's (the BUS ALERT block), under the
 * website's own tests, like everything else in this app.
 */
@CapacitorPlugin(name = "BusWatch")
public class BusWatchPlugin extends Plugin {

    // The service runs in this process, so it calls straight back here.
    private static BusWatchPlugin page;

    @Override
    public void load() {
        page = this;
    }

    @PluginMethod
    public void start(PluginCall call) {
        Context context = getContext();
        Intent intent = new Intent(context, BusWatchService.class).setAction(BusWatchService.START);
        for (String key : new String[] { "title", "text", "stop", "endTitle", "timeText", "lostText" }) {
            intent.putExtra(key, call.getString(key, ""));
        }
        intent.putExtra("every", call.getInt("every", 60));
        intent.putExtra("minutes", call.getInt("minutes", 120));
        try {
            // Allowed because the page only calls this from a tap, with the
            // app on the screen.
            ContextCompat.startForegroundService(context, intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not start: " + e.getMessage());
        }
    }

    /** The page is alive, and this is what the notification says now. */
    @PluginMethod
    public void beat(PluginCall call) {
        BusWatchService.beat(call.getString("text", ""), call.getInt("every", 60));
        call.resolve();
    }

    /** With lost, the page is going away and the rider is told so. */
    @PluginMethod
    public void stop(PluginCall call) {
        BusWatchService.end(Boolean.TRUE.equals(call.getBoolean("lost", false)));
        call.resolve();
    }

    static void tick() {
        if (page == null) return;
        boolean glimpse = page.freezing();
        // Said first, so the page knows that nobody is really looking.
        page.notifyListeners("tick", new JSObject().put("glimpse", glimpse));
        if (glimpse) page.glimpse();
    }

    // A WebView freezes a page that has been hidden for five minutes: this
    // plugin can still call it, but its timers stop and the answers to its
    // requests are never read. Told that it is on the screen for a moment,
    // once a minute, it starts that count again. Nothing is drawn; the phone
    // stays locked and dark.
    private static final long GLIMPSE_EVERY_MS = 55 * 1000L, GLIMPSE_MS = 2000L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private long glimpsed;

    private boolean freezing() {
        return bridge.getWebView().getWindowVisibility() != View.VISIBLE
            && SystemClock.elapsedRealtime() - glimpsed >= GLIMPSE_EVERY_MS;
    }

    private void glimpse() {
        WebView view = bridge.getWebView();
        glimpsed = SystemClock.elapsedRealtime();
        view.dispatchWindowVisibilityChanged(View.VISIBLE);
        handler.postDelayed(() -> {
            // Unless the rider has opened the app meanwhile.
            if (view.getWindowVisibility() != View.VISIBLE) view.dispatchWindowVisibilityChanged(View.GONE);
        }, GLIMPSE_MS);
    }

    static void stopped() {
        if (page != null) page.notifyListeners("stopped", new JSObject());
    }

    @Override
    protected void handleOnDestroy() {
        // The screen is gone, and the page with it.
        BusWatchService.end(true);
        if (page == this) page = null;
        super.handleOnDestroy();
    }
}
