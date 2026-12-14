package org.sparc.studycircle

import android.app.Application
import android.content.Context
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.sparc.studycircle.core.data.LiveWorkspaceSnapshot
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.data.SupabaseAuthSession
import org.sparc.studycircle.core.media.SparcNotificationHelper
import org.sparc.studycircle.core.model.ApiKeyVaultConfig
import org.sparc.studycircle.core.model.AppCustomizationConfig
import org.sparc.studycircle.core.model.SparcVisualTheme
import org.sparc.studycircle.core.model.UserUiCustomization
import java.io.File
import java.util.concurrent.Executors

class SparcApp : Application() {
    lateinit var repository: SparcRepository
        private set

    private val cacheIoExecutor = Executors.newSingleThreadExecutor()

    override fun onCreate() {
        super.onCreate()
        SparcNotificationHelper.ensureChannel(this)
        val json = Json { ignoreUnknownKeys = true }
        val prefs = getSharedPreferences("sparc_ui_prefs", Context.MODE_PRIVATE)
        val savedTheme = prefs.getString("visual_theme", SparcVisualTheme.CALM_STUDIO.name)
        // v5.0 one-time migration: move everyone onto the Calm Academic Studio look once
        val needsV5Migration = !prefs.getBoolean("v5_calm_studio_migrated", false)
        val initialTheme = if (needsV5Migration) {
            prefs.edit()
                .putString("visual_theme", SparcVisualTheme.CALM_STUDIO.name)
                .putBoolean("v5_calm_studio_migrated", true)
                .apply()
            SparcVisualTheme.CALM_STUDIO
        } else {
            runCatching {
                SparcVisualTheme.valueOf(savedTheme ?: SparcVisualTheme.CALM_STUDIO.name)
            }.getOrDefault(SparcVisualTheme.CALM_STUDIO)
        }

        val isAuthenticated = prefs.getBoolean("is_authenticated", false)
        val savedName = prefs.getString("user_name", null)
        val savedDept = prefs.getString("user_dept", null)
        val savedLang = prefs.getString("app_language", "en") ?: "en"
        // Purge any legacy client-side API key vault from device storage (all keys now live in Admin Server Vault)
        if (prefs.contains("api_key_vault")) {
            prefs.edit().remove("api_key_vault").apply()
        }
        val initialVault = ApiKeyVaultConfig()

        val savedSessionJson = prefs.getString("supabase_auth_session", null)
        val initialSession = savedSessionJson?.let {
            runCatching { json.decodeFromString<SupabaseAuthSession>(it) }.getOrNull()
        }

        val savedAppCustomJson = prefs.getString("app_customization_config", null)
        val initialAppCustom = savedAppCustomJson?.let {
            runCatching { json.decodeFromString<AppCustomizationConfig>(it) }.getOrNull()
        } ?: AppCustomizationConfig()

        val savedUiCustomJson = prefs.getString("user_ui_customization", null)
        val initialUiCustom = (savedUiCustomJson?.let {
            runCatching { json.decodeFromString<UserUiCustomization>(it) }.getOrNull()
        } ?: UserUiCustomization()).let { ui ->
            // v5.0: the app now opens on "Today" — reset the legacy default landing tab once
            if (needsV5Migration) ui.copy(defaultLandingTab = "TODAY") else ui
        }

        val snapshotCacheFile = File(filesDir, "sparc_workspace_cache_v2.json")
        val initialCachedSnapshot = if (isAuthenticated && snapshotCacheFile.exists()) {
            runCatching { json.decodeFromString<LiveWorkspaceSnapshot>(snapshotCacheFile.readText()) }.getOrNull()
        } else {
            null
        }

        val initialPersonalAlarm = org.sparc.studycircle.core.media.SparcStudyAlarmScheduler.loadPersonalAlarm(this)

        repository = SparcRepository(
            initialTheme = initialTheme,
            initialAuthenticated = isAuthenticated,
            initialUserName = savedName,
            initialUserDept = savedDept,
            initialLanguage = savedLang,
            initialApiVault = initialVault,
            initialSession = initialSession,
            initialAppCustomization = initialAppCustom,
            initialUiCustomization = initialUiCustom,
            initialCachedSnapshot = initialCachedSnapshot,
            initialPersonalAlarm = initialPersonalAlarm,
            onPersistTheme = { chosen ->
                prefs.edit().putString("visual_theme", chosen.name).apply()
            },
            onPersistAuth = { authed, name, dept ->
                prefs.edit()
                    .putBoolean("is_authenticated", authed)
                    .putString("user_name", name)
                    .putString("user_dept", dept)
                    .apply()
            },
            onPersistLanguage = { lang ->
                prefs.edit().putString("app_language", lang).apply()
            },
            onPersistApiVault = { _ ->
                prefs.edit().remove("api_key_vault").apply()
            },
            onPersistSession = { sess ->
                val ed = prefs.edit()
                if (sess == null) {
                    ed.remove("supabase_auth_session")
                } else {
                    ed.putString("supabase_auth_session", json.encodeToString(sess))
                }
                ed.apply()
            },
            onPersistAppCustomization = { cfg ->
                prefs.edit().putString("app_customization_config", json.encodeToString(cfg)).apply()
            },
            onPersistUiCustomization = { uiCfg ->
                prefs.edit().putString("user_ui_customization", json.encodeToString(uiCfg)).apply()
            },
            onPersistPersonalAlarm = { alarmCfg ->
                org.sparc.studycircle.core.media.SparcStudyAlarmScheduler.saveAndSchedulePersonalAlarm(
                    this@SparcApp,
                    alarmCfg
                )
            },
            onPersistSnapshot = { snap ->
                cacheIoExecutor.execute {
                    runCatching {
                        if (snap == null) {
                            if (snapshotCacheFile.exists()) snapshotCacheFile.delete()
                        } else {
                            snapshotCacheFile.writeText(json.encodeToString(snap))
                        }
                    }
                }
            },
            onSystemAlert = { title, body ->
                val enforceQuiet = runCatching { repository.state.value.uiCustomization.quietHoursEnabled }.getOrDefault(true)
                SparcNotificationHelper.dispatchAlert(this@SparcApp, title, body, enforceQuietHours = enforceQuiet)
            },
            onFacilitatorAlarm = { alarm ->
                val scheduledMs = alarm.scheduledFor?.takeIf { it.isNotBlank() }?.let { iso ->
                    runCatching { java.time.Instant.parse(iso).toEpochMilli() }
                        .recoverCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }
                        .getOrNull()
                }
                if (scheduledMs != null && scheduledMs > System.currentTimeMillis() + 10_000L) {
                    org.sparc.studycircle.core.media.SparcStudyAlarmScheduler.scheduleFacilitatorPushAlarmAt(
                        context = this@SparcApp,
                        alarmId = alarm.id,
                        triggerAtEpochMs = scheduledMs,
                        title = alarm.title,
                        body = alarm.message
                    )
                } else {
                    SparcNotificationHelper.dispatchFacilitatorAlarm(
                        context = this@SparcApp,
                        title = alarm.title,
                        body = alarm.message
                    )
                }
            }
        )
    }
}
