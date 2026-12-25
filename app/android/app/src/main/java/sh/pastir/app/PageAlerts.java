package sh.pastir.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONException;
import org.json.JSONObject;
import sh.pastir.push.AlertProof;

/**
 * A PC page's alert as the phone's notification (HerdrShellPlugin.notify): the page's own Web Notification, which a
 * WebView has not, for a PC whose alerts no push carries. One per pane (`tag`), the newer replacing the older; a tap
 * opens the app on that pane (MainActivity.openPageAlert), as a push's alert does, with the same proof that the tap
 * is this app's own (MainActivity is exported).
 */
final class PageAlerts {
    static final String ACTION_OPEN = "sh.pastir.app.OPEN_PAGE_ALERT";
    static final String EXTRA_PANE = "pane";
    static final String EXTRA_MACHINE = "machine";
    static final String EXTRA_WORKSPACE = "workspace";
    static final String CHANNEL = "page-alerts";

    private PageAlerts() {}

    static void show(Context context, String title, String body, String tag, String paneId, String machineId, String workspaceId) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, context.getString(R.string.page_alerts_channel), NotificationManager.IMPORTANCE_HIGH));
        Intent open = MainActivity.showIntent(context).setAction(ACTION_OPEN).putExtra(AlertProof.EXTRA, AlertProof.mint(context));
        if (paneId != null && !paneId.isEmpty()) {
            open.putExtra(EXTRA_PANE, paneId).putExtra(EXTRA_MACHINE, machineId == null || machineId.isEmpty() ? "local" : machineId);
            if (workspaceId != null && !workspaceId.isEmpty()) open.putExtra(EXTRA_WORKSPACE, workspaceId);
        }
        int id = (tag == null || tag.isEmpty() ? String.valueOf(System.nanoTime()) : tag).hashCode();
        PendingIntent tap = PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(sh.pastir.push.R.drawable.ic_stat_pastir)
            .setContentTitle(title == null || title.isEmpty() ? context.getString(R.string.app_name) : title)
            .setContentText(body == null ? "" : body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body == null ? "" : body))
            .setAutoCancel(true)
            .setContentIntent(tap)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build();
        try {
            NotificationManagerCompat.from(context).notify(id, notification);
        } catch (SecurityException refused) {
            // the permission was taken back after the check: nothing to show
        }
    }

    /**
     * The pane a tapped alert names, as the page selects it (PCStore.selectionScript's JSON: SELECT_PANE_EVENT in
     * src/lib/notificationTarget.ts), or null for a tap that names none.
     */
    static String selection(Intent intent) {
        String pane = intent.getStringExtra(EXTRA_PANE);
        if (pane == null || pane.isEmpty()) return null;
        try {
            JSONObject selection = new JSONObject()
                .put("type", "select-pane")
                .put("pane_id", pane)
                .put("machine_id", String.valueOf(intent.getStringExtra(EXTRA_MACHINE)))
                .put("view", "chat");
            String workspace = intent.getStringExtra(EXTRA_WORKSPACE);
            if (workspace != null && !workspace.isEmpty()) selection.put("workspace_id", workspace);
            return selection.toString();
        } catch (JSONException never) {
            throw new IllegalStateException(never);
        }
    }

    /** The same pane as a query on the PC's address, for an app that has to open the PC first (PCStore.alertLink's shape). */
    static String query(Intent intent) {
        String pane = intent.getStringExtra(EXTRA_PANE);
        if (pane == null || pane.isEmpty()) return null;
        String workspace = intent.getStringExtra(EXTRA_WORKSPACE);
        return "machine=" + encoded(String.valueOf(intent.getStringExtra(EXTRA_MACHINE)))
            + (workspace == null || workspace.isEmpty() ? "" : "&ws=" + encoded(workspace))
            + "&pane=" + encoded(pane) + "&view=chat";
    }

    private static String encoded(String text) {
        try {
            return java.net.URLEncoder.encode(text, "UTF-8").replace("+", "%20");
        } catch (java.io.UnsupportedEncodingException never) {
            throw new IllegalStateException(never);
        }
    }
}
