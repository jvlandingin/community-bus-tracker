package org.communitybustracker.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * The foreground service behind BusWatchPlugin: a notification, a timer and a
 * wake lock, for as long as a rider waits for a bus and two hours at most.
 *
 * Without the notification Android would not let the page run with the screen
 * off, and without the wake lock the timer would sleep with the phone. It
 * never ends without a word while the rider still counts on it: when its time
 * is up, or the page stops answering, it says the alert is off.
 */
public class BusWatchService extends Service {

    static final String START = "org.communitybustracker.app.WATCH";
    private static final String STOP = "org.communitybustracker.app.WATCH_STOP";
    private static final String CHANNEL = "bus-watch";
    private static final int NOTE_ID = 7303;
    private static final int END_NOTE_ID = 7304;
    // A page that has not answered for this long is not there any more.
    private static final long LOST_MS = 3 * 60 * 1000L;

    private static BusWatchService running;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable ticker = this::onTick;
    private PowerManager.WakeLock wakeLock;
    private NotificationCompat.Builder note;
    private String endTitle = "", timeText = "", lostText = "";
    private long every, until, lastBeat;

    static void beat(String text, int seconds) {
        BusWatchService s = running;
        if (s == null || s.note == null) return;
        s.handler.post(() -> s.onBeat(text, seconds));
    }

    static void end(boolean lost) {
        BusWatchService s = running;
        if (s == null) return;
        s.handler.post(() -> s.finish(lost ? s.lostText : null));
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || !START.equals(intent.getAction())) {
            // Stop, tapped on the notification.
            finish(null);
            BusWatchPlugin.stopped();
            return START_NOT_STICKY;
        }
        running = this;
        endTitle = intent.getStringExtra("endTitle");
        timeText = intent.getStringExtra("timeText");
        lostText = intent.getStringExtra("lostText");
        int minutes = Math.max(1, Math.min(180, intent.getIntExtra("minutes", 120)));
        every = seconds(intent.getIntExtra("every", 60));
        lastBeat = SystemClock.elapsedRealtime();
        until = lastBeat + minutes * 60 * 1000L;

        manager().cancel(END_NOTE_ID);
        makeChannel();
        PendingIntent stop = PendingIntent.getService(
            this, 0, new Intent(this, BusWatchService.class).setAction(STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        note = builder(intent.getStringExtra("title"), intent.getStringExtra("text"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, intent.getStringExtra("stop"), stop);
        try {
            ServiceCompat.startForeground(
                this, NOTE_ID, note.build(),
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0
            );
        } catch (Exception e) {
            finish(lostText);
            BusWatchPlugin.stopped();
            return START_NOT_STICKY;
        }

        if (wakeLock == null) {
            PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "fibi:buswatch");
            wakeLock.setReferenceCounted(false);
        }
        // Let go by itself a minute after the end, whatever goes wrong here.
        wakeLock.acquire((minutes + 1) * 60 * 1000L);
        next();
        return START_NOT_STICKY;
    }

    private void onTick() {
        long now = SystemClock.elapsedRealtime();
        if (now >= until) {
            finish(timeText);
            BusWatchPlugin.stopped();
        } else if (now - lastBeat > LOST_MS) {
            finish(lostText);
            BusWatchPlugin.stopped();
        } else {
            BusWatchPlugin.tick();
            next();
        }
    }

    private void onBeat(String text, int seconds) {
        if (note == null) return;
        lastBeat = SystemClock.elapsedRealtime();
        manager().notify(NOTE_ID, words(note, text).build());
        long now = seconds(seconds);
        if (now != every) {
            every = now;
            next();
        }
    }

    private void next() {
        handler.removeCallbacks(ticker);
        handler.postDelayed(ticker, every);
    }

    /** Over. With words, the rider is told the alert is off, and why. */
    private void finish(String why) {
        boolean was = note != null;
        handler.removeCallbacks(ticker);
        note = null;
        if (running == this) running = null;
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        if (was && why != null && !why.isEmpty()) {
            manager().notify(END_NOTE_ID, builder(endTitle, why).setAutoCancel(true).build());
        }
        stopSelf();
    }

    // Swiped away from recent apps: the page goes, so this does.
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        finish(lostText);
        super.onTaskRemoved(rootIntent);
    }

    // Android 15 and later end this kind of service after six hours a day.
    @Override
    public void onTimeout(int startId, int fgsType) {
        finish(timeText);
        BusWatchPlugin.stopped();
    }

    @Override
    public void onDestroy() {
        finish(null);
        super.onDestroy();
    }

    private static long seconds(int s) {
        return Math.max(10, Math.min(120, s)) * 1000L;
    }

    private NotificationManager manager() {
        return (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private void makeChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        // Silent: the alert itself has a channel of its own, made by the page.
        // But not of low importance, which many phones keep off the lock
        // screen, and that is where this one is meant to be read.
        NotificationChannel channel = new NotificationChannel(
            CHANNEL, getString(R.string.bus_watch_channel), NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager().createNotificationChannel(channel);
    }

    private NotificationCompat.Builder words(NotificationCompat.Builder b, String text) {
        return b.setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text));
    }

    private NotificationCompat.Builder builder(String title, String text) {
        Intent open = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return words(
            new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_tracking)
                .setColor(getColor(R.color.colorPrimary))
                .setContentTitle(title)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(PendingIntent.getActivity(
                    this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)),
            text
        );
    }
}
