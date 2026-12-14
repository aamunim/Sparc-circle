package org.sparc.studycircle.core.media

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.AlarmClock
import org.sparc.studycircle.core.model.PersonalStudyAlarmConfig
import java.util.Calendar

class SparcStudyAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        when (intent?.action) {
            Intent.ACTION_BOOT_COMPLETED -> {
                val cfg = SparcStudyAlarmScheduler.loadPersonalAlarm(context)
                if (cfg.enabled) {
                    SparcStudyAlarmScheduler.schedulePersonalDailyAlarm(context, cfg)
                }
            }
            SparcStudyAlarmScheduler.ACTION_PERSONAL_STUDY_ALARM -> {
                val cfg = SparcStudyAlarmScheduler.loadPersonalAlarm(context)
                val label = intent.getStringExtra("label")?.takeIf { it.isNotBlank() } ?: cfg.label
                SparcNotificationHelper.dispatchFacilitatorAlarm(
                    context = context,
                    title = "⏰ SPARC Study Alarm",
                    body = label
                )
                // Re-arm for tomorrow at the same hour:minute
                if (cfg.enabled) {
                    SparcStudyAlarmScheduler.schedulePersonalDailyAlarm(context, cfg)
                }
            }
            SparcStudyAlarmScheduler.ACTION_FACILITATOR_PUSH_ALARM -> {
                val title = intent.getStringExtra("title") ?: "⏰ Facilitator Study Alarm"
                val body = intent.getStringExtra("body") ?: "Your Study Batch session is starting!"
                SparcNotificationHelper.dispatchFacilitatorAlarm(
                    context = context,
                    title = title,
                    body = body
                )
            }
        }
    }
}

object SparcStudyAlarmScheduler {
    const val ACTION_PERSONAL_STUDY_ALARM = "org.sparc.studycircle.ACTION_PERSONAL_STUDY_ALARM"
    const val ACTION_FACILITATOR_PUSH_ALARM = "org.sparc.studycircle.ACTION_FACILITATOR_PUSH_ALARM"
    private const val PREF_NAME = "sparc_personal_study_alarm_prefs"
    private const val PERSONAL_REQ_CODE = 5201

    fun loadPersonalAlarm(context: Context): PersonalStudyAlarmConfig {
        val sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        return PersonalStudyAlarmConfig(
            enabled = sp.getBoolean("enabled", false),
            hour = sp.getInt("hour", 20),
            minute = sp.getInt("minute", 30),
            label = sp.getString("label", "Daily Study Batch Reading") ?: "Daily Study Batch Reading"
        )
    }

    fun saveAndSchedulePersonalAlarm(context: Context, config: PersonalStudyAlarmConfig) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean("enabled", config.enabled)
            .putInt("hour", config.hour.coerceIn(0, 23))
            .putInt("minute", config.minute.coerceIn(0, 59))
            .putString("label", config.label.ifBlank { "Daily Study Batch Reading" })
            .apply()

        if (config.enabled) {
            schedulePersonalDailyAlarm(context, config)
        } else {
            cancelPersonalDailyAlarm(context)
        }
    }

    fun schedulePersonalDailyAlarm(context: Context, config: PersonalStudyAlarmConfig) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, SparcStudyAlarmReceiver::class.java).apply {
            action = ACTION_PERSONAL_STUDY_ALARM
            putExtra("label", config.label)
        }
        val pi = PendingIntent.getBroadcast(
            context,
            PERSONAL_REQ_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, config.hour.coerceIn(0, 23))
            set(Calendar.MINUTE, config.minute.coerceIn(0, 59))
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis() + 5_000L) {
                add(Calendar.DAY_OF_YEAR, 1)
            }
        }
        scheduleExactOrFallback(am, cal.timeInMillis, pi)
    }

    fun cancelPersonalDailyAlarm(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, SparcStudyAlarmReceiver::class.java).apply {
            action = ACTION_PERSONAL_STUDY_ALARM
        }
        val pi = PendingIntent.getBroadcast(
            context,
            PERSONAL_REQ_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        runCatching { am.cancel(pi) }
    }

    fun scheduleFacilitatorPushAlarmAt(
        context: Context,
        alarmId: String,
        triggerAtEpochMs: Long,
        title: String,
        body: String
    ) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, SparcStudyAlarmReceiver::class.java).apply {
            action = ACTION_FACILITATOR_PUSH_ALARM
            putExtra("title", title)
            putExtra("body", body)
        }
        val reqCode = (alarmId.hashCode() and 0x7FFFFFFF).coerceAtLeast(6000)
        val pi = PendingIntent.getBroadcast(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        scheduleExactOrFallback(am, triggerAtEpochMs, pi)
    }

    private fun scheduleExactOrFallback(am: AlarmManager, triggerAtMs: Long, pi: PendingIntent) {
        runCatching {
            val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.canScheduleExactAlarms()
            } else {
                true
            }
            if (canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
            }
        }.onFailure {
            runCatching { am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi) }
        }
    }

    /**
     * Opens the user's native mobile Clock app to set a recurring system phone alarm directly.
     */
    fun openSystemPhoneClockAlarm(
        context: Context,
        hour: Int,
        minute: Int,
        label: String
    ): Boolean {
        return runCatching {
            val clockIntent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
                putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
                putExtra(AlarmClock.EXTRA_MESSAGE, label.ifBlank { "SPARC Study Batch Reading" })
                putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(clockIntent)
            true
        }.getOrDefault(false)
    }
}
