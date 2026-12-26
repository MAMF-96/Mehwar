package app.mihwar;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import java.io.IOException;

/** Keeps the server alive while the user works in the browser. */
public final class ServerService extends Service {
    private static final String STOP = "stop";
    private static LocalServer server;

    /** False when another app uses the port. */
    static synchronized boolean start(android.content.Context context) {
        if (server == null) {
            android.content.res.AssetManager assets = context.getApplicationContext().getAssets();
            try {
                server = new LocalServer(path -> assets.open("www/" + path));
            } catch (IOException e) {
                return false;
            }
        }
        context.startForegroundService(new Intent(context, ServerService.class));
        return true;
    }

    private static synchronized void stopServer() {
        if (server != null) server.stop();
        server = null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("server", getString(R.string.channel), NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(
                this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(
                this, 1, new Intent(this, ServerService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        startForeground(1, new Notification.Builder(this, "server")
                .setSmallIcon(R.drawable.mark)
                .setContentTitle(getString(R.string.running))
                .setContentText(LocalServer.ADDRESS)
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, getString(R.string.stop), stop).build())
                .build());
        // After Android closed the app to free memory, it starts the service again without an intent.
        if ((intent != null && STOP.equals(intent.getAction())) || (intent == null && !start(this))) {
            stopServer();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopServer();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
