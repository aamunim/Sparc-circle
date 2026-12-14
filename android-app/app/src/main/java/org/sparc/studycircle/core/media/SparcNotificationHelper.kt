package org.sparc.studycircle.core.media

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.sparc.studycircle.MainActivity
import org.sparc.studycircle.R
import java.time.LocalTime
import java.util.concurrent.atomic.AtomicInteger

object SparcNotificationHelper {
    private const val CHANNEL_ID = "sparc_academic_alerts"
    private const val CHANNEL_ALARM_ID = "sparc_facilitator_alarms"
    private val nextId = AtomicInteger(2001)

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "SPARC Study Batch Alerts",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Pokes, Study Batch Invites, Mentor Evaluations, Wallet Updates & Live Sessions"
            }
            nm?.createNotificationChannel(channel)

            val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val alarmChannel = NotificationChannel(
                CHANNEL_ALARM_ID,
                "SPARC Study & Facilitator Alarms",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "High-priority ringing alarms from Facilitators/Mentors and Personal Study Alarms"
                enableVibration(true)
                vibrationPattern = longArrayOf(0L, 600L, 300L, 700L, 300L, 800L)
                setSound(alarmUri, audioAttrs)
            }
            nm?.createNotificationChannel(alarmChannel)
        }
    }

    /** Respects 10:00 PM – 7:00 AM Quiet Hours per SPARC academic etiquette. */
    fun isQuietHoursNow(now: LocalTime = LocalTime.now()): Boolean =
        now.hour >= 22 || now.hour < 7

    fun dispatchAlert(context: Context, title: String, body: String, enforceQuietHours: Boolean = true) {
        if (enforceQuietHours && isQuietHoursNow()) return
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(nextId.getAndIncrement(), notification)
        }
    }

    /**
     * Dispatches a high-priority ringing alarm notification (Facilitator Push Alarm or Personal Study Alarm).
     * Intentionally bypasses quiet hours so scheduled study/live-session alarms always ring reliably.
     */
    fun dispatchFacilitatorAlarm(context: Context, title: String, body: String) {
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            context,
            77,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        val notification = NotificationCompat.Builder(context, CHANNEL_ALARM_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setSound(alarmUri)
            .setVibrate(longArrayOf(0L, 600L, 300L, 700L, 300L, 800L))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setFullScreenIntent(pi, true)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(nextId.getAndIncrement(), notification)
        }
    }
}
