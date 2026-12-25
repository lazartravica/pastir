package sh.pastir.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps a PC's page alive while the app is off screen (the shed build, BuildConfig.HOLD_IN_BACKGROUND; docs/native-app.md,
 * "A PC behind a sign-in"). Android freezes an app's process minutes after it leaves the screen, and the page's socket
 * and its alerts with it; a PC with no push to carry them (no relay, no FCM) would then go silent exactly where the app
 * exists to listen. A foreground service is what Android exempts from the freeze and the background network rules, and
 * the partial wake lock keeps the CPU, and so the WebView's socket, running with the screen off. Doze still throttles the
 * network on a phone left on a table; the notification offers the battery exemption that lifts it. The service runs
 * between MainActivity.onPause and its next onResume or destruction: the window closed, or Disconnect on the notice,
 * is the hold over. The store build declares no such service and never starts it.
 */
public class HoldService extends Service {
    static final String ACTION_STOP = "sh.pastir.app.HOLD_STOP";
    static final String EXTRA_TITLE = "title";
    static final String CHANNEL = "hold";
    static final int NOTIFICATION_ID = 7317;

    private PowerManager.WakeLock lock;

    static void start(Context context, String title) {
        ContextCompat.startForegroundService(context, new Intent(context, HoldService.class).putExtra(EXTRA_TITLE, title));
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, HoldService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            MainActivity.closeIfOpen();
            stopSelf();
            return START_NOT_STICKY;
        }
        String title = intent == null ? null : intent.getStringExtra(EXTRA_TITLE);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0;
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notice(this, title), type);
        if (lock == null) {
            PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
            lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pastir:page");
            lock.setReferenceCounted(false);
            // twelve hours: longer than a night, shorter than a forgotten phone
            lock.acquire(12 * 60 * 60 * 1000L);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (lock != null && lock.isHeld()) lock.release();
        lock = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    /** The hold's notice: a tap shows the page, Disconnect closes it, and until granted, the battery exemption. */
    static Notification notice(Context context, String title) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL, context.getString(R.string.hold_channel), NotificationManager.IMPORTANCE_LOW);
        channel.setDescription(context.getString(R.string.hold_channel_description));
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        PendingIntent show = PendingIntent.getActivity(context, 7301, MainActivity.showIntent(context), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(context, 7302, new Intent(context, HoldService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(sh.pastir.push.R.drawable.ic_stat_pastir)
            .setContentTitle(title == null || title.isEmpty() ? context.getString(R.string.app_name) : title)
            .setContentText(context.getString(R.string.hold_text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(show)
            .addAction(0, context.getString(R.string.hold_disconnect), stop);
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (power != null && !power.isIgnoringBatteryOptimizations(context.getPackageName())) {
            PendingIntent allow = PendingIntent.getActivity(
                context,
                7303,
                new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + context.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            );
            builder.addAction(0, context.getString(R.string.hold_allow_background), allow);
        }
        return builder.build();
    }
}
