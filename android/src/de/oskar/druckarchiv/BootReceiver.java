package de.oskar.druckarchiv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Startet den lokalen Server nach Handy-Neustart bzw. App-Update –
 * aber nur, wenn Nutzer das ausdrücklich eingeschaltet hat.
 *
 * Standardmäßig ist der Server aus und Autostart aus: Dann tut
 * dieser Receiver gar nichts (kein Dienst, kein WakeLock, keine
 * Last – wichtig für schwache Handys). Entscheidung als reine
 * Logik in ServerLogic.shouldStartOnBoot (JVM-getestet).
 *
 * Ehrliche Grenze: Xiaomi/MIUI kann Autostart zusätzlich blockieren;
 * dann muss Nutzer Druckarchiv in den Xiaomi-Einstellungen unter
 * „Autostart“ erlauben (Anleitung in den App-Einstellungen).
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        boolean boot = Intent.ACTION_BOOT_COMPLETED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON"
                        .equals(action);
        boolean replaced = Intent.ACTION_MY_PACKAGE_REPLACED
                .equals(action);
        if (!boot && !replaced) return;
        try {
            ServerStore store = new ServerStore(context);
            ServerLogic.Settings settings = store.loadSettings();
            if (!ServerLogic.shouldStartOnBoot(settings,
                    store.hasPin(), replaced)) {
                return;
            }
            LocalServerService.start(context);
        } catch (Exception ignored) {
            // Nie beim Boot crashen; Status/Hinweis steht in den
            // Einstellungen, sobald Nutzer die App öffnet.
        }
    }
}
