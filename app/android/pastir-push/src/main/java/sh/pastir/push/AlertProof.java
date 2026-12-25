package sh.pastir.push;

import android.content.Context;
import android.content.Intent;

/**
 * Tells the tap of an alert this app showed from another app's intent. MainActivity is exported, so
 * any app can send it PastirMessagingService.ACTION_OPEN_ALERT with any extras; only this app's own
 * PendingIntents carry its proof (PushStore.alertProof) in EXTRA.
 */
public final class AlertProof {
    public static final String EXTRA = "sh.pastir.push.proof";

    private AlertProof() {}

    public static boolean own(Context context, Intent intent) {
        return PushStore.provesAlert(context, intent.getStringExtra(EXTRA));
    }

    /** The proof for a PendingIntent this app makes (a push's alert here, a page's alert in the app: PageAlerts). */
    public static String mint(Context context) {
        return PushStore.alertProof(context);
    }
}
