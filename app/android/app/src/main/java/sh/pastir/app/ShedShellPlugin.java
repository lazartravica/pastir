package sh.pastir.app;

import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * HerdrShell as the shed build registers it (BuildConfig.HOLD_IN_BACKGROUND): the same plugin with one more method,
 * whose presence in the plugin's headers tells the page that this app shows the page's own alerts (HerdrShell.notify)
 * and has no push of its own to carry them — no relay, no FCM — so the page counts its alerts as on once the app may
 * notify, and never asks the push plugin for a subscription it cannot make (src/lib/notifications.ts pageAlertsOnly,
 * src/lib/push.ts). The method itself answers nothing: the header is the message.
 */
@CapacitorPlugin(name = "HerdrShell", permissions = { @com.getcapacitor.annotation.Permission(alias = "camera", strings = { android.Manifest.permission.CAMERA }) })
public class ShedShellPlugin extends HerdrShellPlugin {
    @PluginMethod
    public void pageAlertsOnly(PluginCall call) {
        call.resolve();
    }
}
