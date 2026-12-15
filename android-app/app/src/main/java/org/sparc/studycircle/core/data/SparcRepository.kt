package org.sparc.studycircle.core.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.model.*
import java.util.UUID

data class SparcAppState(
    val isAuthenticated: Boolean = false,
    val appLanguage: String = "en", // "bn" or "en"
    val visualTheme: SparcVisualTheme = SparcVisualTheme.CALM_STUDIO,
    val appCustomization: AppCustomizationConfig = AppCustomizationConfig(),
    val uiCustomization: UserUiCustomization = UserUiCustomization(),
    val apiVault: ApiKeyVaultConfig = ApiKeyVaultConfig(),
    val isSupabaseConnected: Boolean = false,
    val isRealtimeConnected: Boolean = false,
    val isSyncingLive: Boolean = false,
    val activeCircleId: String? = null,
    val activeDebateThreadId: String? = null,
    val currentUser: UserProfile,
    val directoryMembers: List<UserProfile>,
    val messages: List<MemberMessage>,
    val books: List<BookItem>,
    val highlights: List<ReadingHighlight>,
    val bookOrders: List<PhysicalBookOrder>,
    val circles: List<StudyCircleGroup>,
    val pokesToday: List<PokeItem>,
    val activeMuteScope: MuteScope? = null,
    val polls: List<ChapterPoll>,
    val debateComments: List<DebateComment>,
    val memberStageByUserId: Map<String, ProgressStage>,
    val myChapterProgress: Map<Int, ChapterProgressState>,
    val circleMemberProgress: List<ChapterProgressState> = emptyList(),
    val coAuthorUserIds: Set<String> = emptySet(),
    val sessions: List<OnlineSessionItem>,
    val supervisionDeals: List<SupervisionDeal>,
    val walletHistory: List<WalletTransactionItem>,
    val gamifiedRuns: List<GamifiedRunItem> = emptyList(),
    val quizDuels: List<QuizDuelItem> = emptyList(),
    val publicMemberChapterStages: Map<String, Map<Int, Map<String, ProgressStage>>> = emptyMap(),
    val circleDiscussions: List<CircleDiscussionItem> = emptyList(),
    val facilitatorAlarms: List<FacilitatorAlarmItem> = emptyList(),
    val liveSessionFiles: List<LiveSessionFileItem> = emptyList(),
    val unlockedBookIds: Set<String> = emptySet(),
    val personalAlarm: PersonalStudyAlarmConfig = PersonalStudyAlarmConfig(),
    val activeRingingAlarm: FacilitatorAlarmItem? = null,
    val pendingBatchUnlockPrompt: BatchUnlockPrompt? = null,
    val lastAiFeedback: AiWritingFeedback? = null,
    val issuedCertificateCode: String = "",
    val statusBannerMessage: String? = null
)

class SparcRepository(
    private val supabaseClient: SupabaseRestClient = SupabaseRestClient(),
    initialTheme: SparcVisualTheme = SparcVisualTheme.CALM_STUDIO,
    initialAuthenticated: Boolean = false,
    initialUserName: String? = null,
    initialUserDept: String? = null,
    initialLanguage: String = "en",
    initialApiVault: ApiKeyVaultConfig = ApiKeyVaultConfig(),
    initialSession: SupabaseAuthSession? = null,
    initialAppCustomization: AppCustomizationConfig = AppCustomizationConfig(),
    initialUiCustomization: UserUiCustomization = UserUiCustomization(),
    initialCachedSnapshot: LiveWorkspaceSnapshot? = null,
    initialPersonalAlarm: PersonalStudyAlarmConfig = PersonalStudyAlarmConfig(),
    private val useSeedFixtures: Boolean = false,
    private val onPersistTheme: (SparcVisualTheme) -> Unit = {},
    private val onPersistAuth: (Boolean, String, String) -> Unit = { _, _, _ -> },
    private val onPersistLanguage: (String) -> Unit = {},
    private val onPersistApiVault: (ApiKeyVaultConfig) -> Unit = {},
    private val onPersistSession: (SupabaseAuthSession?) -> Unit = {},
    private val onPersistAppCustomization: (AppCustomizationConfig) -> Unit = {},
    private val onPersistUiCustomization: (UserUiCustomization) -> Unit = {},
    private val onPersistPersonalAlarm: (PersonalStudyAlarmConfig) -> Unit = {},
    private val onPersistSnapshot: (LiveWorkspaceSnapshot?) -> Unit = {},
    private val onSystemAlert: (String, String) -> Unit = { _, _ -> },
    private val onFacilitatorAlarm: (FacilitatorAlarmItem) -> Unit = {}
) {
    private val repoScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile
    private var initialSyncDone = false
    private val syncInFlight = java.util.concurrent.atomic.AtomicBoolean(false)
    @Volatile
    private var pendingResync = false
    private val alertedKeys: MutableSet<String> = java.util.Collections.synchronizedSet(mutableSetOf())

    private val _isBootstrapReady = MutableStateFlow(!initialAuthenticated || initialSession == null)
    val isBootstrapReady: StateFlow<Boolean> = _isBootstrapReady.asStateFlow()

    private val _state = MutableStateFlow(
        (if (useSeedFixtures) createInitialSeededState() else createCleanEmptyState()).let { base ->
            val updatedUser = base.currentUser.copy(
                id = initialSession?.userId?.takeIf { it.isNotBlank() } ?: base.currentUser.id,
                name = initialUserName?.takeIf { it.isNotBlank() } ?: base.currentUser.name,
                department = initialUserDept?.takeIf { it.isNotBlank() } ?: base.currentUser.department
            )
            val hydrated = base.copy(
                isAuthenticated = initialAuthenticated,
                appLanguage = initialLanguage,
                visualTheme = initialTheme,
                appCustomization = initialAppCustomization,
                uiCustomization = initialUiCustomization,
                personalAlarm = initialPersonalAlarm,
                apiVault = initialApiVault,
                isSupabaseConnected = supabaseClient.isConfigured,
                activeCircleId = base.circles.firstOrNull()?.id,
                currentUser = updatedUser
            )
            if (initialAuthenticated && initialCachedSnapshot != null) {
                applySnapshotToState(hydrated, initialCachedSnapshot)
            } else {
                hydrated
            }
        }
    )
    val state: StateFlow<SparcAppState> = _state.asStateFlow()

    private val realtimeSocket = SparcRealtimeSocket(
        scope = repoScope,
        baseUrlProvider = { supabaseClient.activeSupabaseUrl },
        anonKeyProvider = { supabaseClient.activeAnonKey },
        accessTokenProvider = { supabaseClient.currentSession?.accessToken },
        onRemoteChange = {
            repoScope.launch { syncFromSupabaseNow(silent = true) }
        },
        onStatusChanged = { connected ->
            _state.update { it.copy(isRealtimeConnected = connected) }
        }
    )

    init {
        supabaseClient.vaultConfig = initialApiVault
        supabaseClient.onSessionUpdated = { sess -> onPersistSession(sess) }
        if (initialSession != null) {
            supabaseClient.restoreSession(initialSession)
        }
        if (supabaseClient.isConfigured) {
            if (supabaseClient.hasAuthenticatedUser) {
                realtimeSocket.connect()
                repoScope.launch {
                    try {
                        syncFromSupabaseNow(silent = true)
                    } finally {
                        _isBootstrapReady.value = true
                    }
                }
            } else {
                _isBootstrapReady.value = true
                repoScope.launch {
                    supabaseClient.fetchPublicAppCustomization().onSuccess { liveCustom ->
                        onPersistAppCustomization(liveCustom)
                        _state.update { it.copy(appCustomization = liveCustom) }
                    }
                }
            }
        } else {
            _isBootstrapReady.value = true
        }
    }

    private fun applySnapshotToState(
        s: SparcAppState,
        snap: LiveWorkspaceSnapshot,
        bannerOverride: String? = s.statusBannerMessage
    ): SparcAppState {
        val liveMe = snap.me ?: s.currentUser
        val chosenCircleId = s.activeCircleId?.takeIf { id -> snap.circles.any { it.id == id } }
            ?: snap.activeCircleId
            ?: snap.circles.firstOrNull()?.id

        return s.copy(
            isSyncingLive = false,
            isSupabaseConnected = supabaseClient.isConfigured,
            appCustomization = snap.appCustomization ?: s.appCustomization,
            currentUser = liveMe,
            directoryMembers = snap.peers,
            books = snap.books,
            circles = snap.circles,
            activeCircleId = chosenCircleId,
            memberStageByUserId = snap.memberStageByUserId,
            myChapterProgress = snap.myChapterProgress,
            circleMemberProgress = snap.circleMemberProgress,
            coAuthorUserIds = snap.coAuthorUserIds,
            pokesToday = snap.pokesToday,
            activeMuteScope = snap.activeMuteScope,
            polls = snap.polls,
            activeDebateThreadId = snap.activeDebateThreadId,
            debateComments = snap.debateComments,
            messages = snap.messages,
            highlights = snap.highlights,
            bookOrders = snap.bookOrders,
            walletHistory = snap.walletHistory,
            sessions = snap.sessions,
            supervisionDeals = snap.supervisionDeals,
            gamifiedRuns = snap.gamifiedRuns,
            quizDuels = snap.quizDuels,
            publicMemberChapterStages = snap.publicMemberChapterStages,
            circleDiscussions = snap.circleDiscussions,
            facilitatorAlarms = snap.facilitatorAlarms,
            liveSessionFiles = snap.liveSessionFiles,
            unlockedBookIds = snap.unlockedBookIds,
            statusBannerMessage = bannerOverride
        )
    }

    fun onAppForegrounded() {
        if (supabaseClient.hasAuthenticatedUser) {
            realtimeSocket.connect()
            launchRemoteSync { syncFromSupabaseNow(silent = true) }
        }
    }

    private fun msg(bn: String, en: String): String =
        if (_state.value.appLanguage == "en") en else bn

    private fun launchRemoteSync(block: suspend () -> Unit) {
        if (!supabaseClient.hasAuthenticatedUser) return
        repoScope.launch {
            runCatching { block() }.onFailure { err ->
                val detail = err.message?.takeIf { it.isNotBlank() }
                if (detail != null) {
                    _state.update { it.copy(statusBannerMessage = detail) }
                }
            }
        }
    }

    suspend fun syncFromSupabaseNow(silent: Boolean = true) {
        if (!supabaseClient.hasAuthenticatedUser) {
            _isBootstrapReady.value = true
            return
        }
        if (!syncInFlight.compareAndSet(false, true)) {
            pendingResync = true
            return
        }
        try {
            if (!silent) {
                _state.update { it.copy(isSyncingLive = true) }
            }
            val snapRes = supabaseClient.fetchLiveWorkspaceSnapshot(
                fallbackBooks = emptyList(),
                preferredCircleId = _state.value.activeCircleId
            )
            snapRes.onSuccess { snap ->
                onPersistSnapshot(snap)
                val currentSnapshotAlerts = mutableListOf<Triple<String, String, String>>()
                val liveMeSnapshot = snap.me ?: _state.value.currentUser
                val isEn = _state.value.appLanguage == "en"

                if (snap.activeMuteScope == null) {
                    snap.pokesToday.filter { it.receiverId == liveMeSnapshot.id }.forEach { pk ->
                        currentSnapshotAlerts += Triple(
                            "poke:${pk.id}",
                            if (isEn) "👋 ${pk.senderName} sent a reading nudge" else "👋 ${pk.senderName} আপনাকে পোক পাঠিয়েছেন",
                            pk.presetMessage
                        )
                    }
                }
                snap.messages.filter { it.receiverId == liveMeSnapshot.id }.forEach { m ->
                    currentSnapshotAlerts += Triple(
                        "msg:${m.id}",
                        if (isEn) "💬 Message from ${m.senderName}" else "💬 ${m.senderName}-এর বার্তা",
                        m.body
                    )
                }
                snap.quizDuels.filter { it.status == "pending" && it.opponentId == liveMeSnapshot.id }.forEach { d ->
                    currentSnapshotAlerts += Triple(
                        "duel:${d.id}",
                        if (isEn) "⚔️ 1v1 Quiz Duel from ${d.challengerName}" else "⚔️ ${d.challengerName} আপনাকে ১v১ কুইজ ডুয়েল পাঠিয়েছেন!",
                        if (isEn) "Target score: ${d.challengerScore}/${d.totalQuestions} in ${d.challengerTimeSec}s"
                        else "টার্গেট স্কোর: ${d.challengerScore}/${d.totalQuestions} (${d.challengerTimeSec} সেকেন্ড)"
                    )
                }
                snap.walletHistory.filter { it.amountBdt > 0 && it.status.equals("Verified", ignoreCase = true) }.forEach { w ->
                    currentSnapshotAlerts += Triple(
                        "wallet:${w.id}:Verified",
                        if (isEn) "✅ Wallet Credited (+৳${w.amountBdt.toInt()})" else "✅ ওয়ালেট অনুমোদিত (+৳${w.amountBdt.toInt()})",
                        "${w.description} (${w.reference})"
                    )
                }
                snap.myChapterProgress.forEach { (chNo, prog) ->
                    if (prog.supervisorScore != null) {
                        currentSnapshotAlerts += Triple(
                            "grade:$chNo:${prog.supervisorScore}",
                            if (isEn) "🎓 Chapter $chNo Evaluated by Mentor" else "🎓 অধ্যায় $chNo মেন্টর কর্তৃক মূল্যায়িত",
                            if (isEn) "Mentor score: ${prog.supervisorScore}" else "মেন্টর প্রদত্ত নম্বর: ${prog.supervisorScore}"
                        )
                    }
                    if (prog.writingSupervisorApproved) {
                        currentSnapshotAlerts += Triple(
                            "writeok:$chNo",
                            if (isEn) "✍️ Chapter $chNo Writing Approved!" else "✍️ অধ্যায় $chNo রাইটিং অনুমোদিত!",
                            if (isEn) "Your mentor approved your chapter manuscript." else "মানব মেন্টর আপনার অধ্যায়ের লেখাটি অনুমোদন করেছেন।"
                        )
                    }
                    if (!prog.peerBuddyId.isNullOrBlank()) {
                        currentSnapshotAlerts += Triple(
                            "buddy:$chNo:${prog.peerBuddyId}",
                            if (isEn) "🤝 Peer Study Buddy Assigned" else "🤝 সহপাঠী স্টাডি বাডি যুক্ত হয়েছে",
                            if (isEn) "Collaborate on Chapter $chNo!" else "অধ্যায় $chNo একসাথে অনুশীলনের জন্য সহপাঠী বাডি যুক্ত হয়েছে।"
                        )
                    }
                }
                snap.sessions.filter { it.hoursUntilSession in 0..24 }.forEach { sess ->
                    currentSnapshotAlerts += Triple(
                        "sess:${sess.id}",
                        if (isEn) "🎥 Upcoming Session: ${sess.title}" else "🎥 আসন্ন লাইভ সেশন: ${sess.title}",
                        "${sess.scheduleLabel} • ${sess.presenterName}"
                    )
                }

                // Facilitator Push Notifications & Ringing Push Alarms targeting my joined batches (or global)
                val myJoinedCircleIds = snap.circles.filter { liveMeSnapshot.id in it.memberIds }.map { it.id }.toSet()
                var newlyTriggeredAlarm: FacilitatorAlarmItem? = null
                snap.facilitatorAlarms.forEach { alarm ->
                    val relevant = alarm.circleId.isNullOrBlank() || alarm.circleId in myJoinedCircleIds
                    if (!relevant) return@forEach
                    val alarmKey = "fac_alarm:${alarm.id}"
                    if (!alarm.isAlarm) {
                        currentSnapshotAlerts += Triple(alarmKey, alarm.title, alarm.message)
                    } else if (initialSyncDone && alertedKeys.add(alarmKey)) {
                        runCatching { onFacilitatorAlarm(alarm) }
                        val schedMs = alarm.scheduledFor?.takeIf { it.isNotBlank() }?.let { iso ->
                            runCatching { java.time.Instant.parse(iso).toEpochMilli() }
                                .recoverCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }
                                .getOrNull()
                        }
                        if (schedMs == null || schedMs <= System.currentTimeMillis() + 30_000L) {
                            newlyTriggeredAlarm = alarm
                        }
                    } else if (!initialSyncDone) {
                        alertedKeys.add(alarmKey)
                    }
                }

                if (!initialSyncDone) {
                    currentSnapshotAlerts.forEach { (key, _, _) -> alertedKeys.add(key) }
                    initialSyncDone = true
                } else {
                    currentSnapshotAlerts.forEach { (key, title, body) ->
                        if (alertedKeys.add(key)) {
                            runCatching { onSystemAlert(title, body) }
                        }
                    }
                }

                _state.update { s ->
                    val liveMe = snap.me ?: s.currentUser
                    onPersistAuth(s.isAuthenticated, liveMe.name, liveMe.department)
                    snap.appCustomization?.let { onPersistAppCustomization(it) }
                    val banner = if (!silent) {
                        if (s.appLanguage == "en") "✓ Synced with Server" else "✓ সার্ভারের সাথে সিঙ্ক সম্পন্ন হয়েছে"
                    } else s.statusBannerMessage
                    val nextState = applySnapshotToState(s, snap, banner)
                    if (newlyTriggeredAlarm != null) {
                        nextState.copy(activeRingingAlarm = newlyTriggeredAlarm)
                    } else {
                        nextState
                    }
                }
            }.onFailure {
                _state.update { it.copy(isSyncingLive = false) }
            }
        } finally {
            _isBootstrapReady.value = true
            syncInFlight.set(false)
            if (pendingResync) {
                pendingResync = false
                repoScope.launch { syncFromSupabaseNow(silent = true) }
            }
        }
    }

    fun selectActiveCircle(circleId: String) {
        _state.update { it.copy(activeCircleId = circleId) }
        launchRemoteSync { syncFromSupabaseNow(silent = true) }
    }

    fun updateApiVault(newVault: ApiKeyVaultConfig, bannerMsg: String = msg("API Key সংরক্ষিত হয়েছে!", "API Key saved!")) {
        supabaseClient.vaultConfig = newVault
        onPersistApiVault(newVault)
        _state.update {
            it.copy(
                apiVault = newVault,
                isSupabaseConnected = supabaseClient.isConfigured,
                statusBannerMessage = bannerMsg
            )
        }
        launchRemoteSync { syncFromSupabaseNow(silent = true) }
    }

    fun setVisualTheme(theme: SparcVisualTheme) {
        onPersistTheme(theme)
        _state.update {
            it.copy(
                visualTheme = theme,
                statusBannerMessage = if (it.appLanguage == "en") {
                    "Theme switched to: ${theme.titleBn}"
                } else {
                    "থিম পরিবর্তন করা হয়েছে: ${theme.titleBn}"
                }
            )
        }
    }

    /** v5: persist LIGHT / DARK / SYSTEM appearance via the existing UI customization store. */
    fun setThemeMode(mode: String) {
        val normalized = when (mode.uppercase()) {
            "LIGHT", "DARK" -> mode.uppercase()
            else -> "SYSTEM"
        }
        updateUiCustomization(_state.value.uiCustomization.copy(themeMode = normalized))
    }

    fun setAppLanguage(lang: String) {
        onPersistLanguage(lang)
        _state.update {
            it.copy(
                appLanguage = lang,
                statusBannerMessage = if (lang == "en") "Language switched to English" else "ভাষা বাংলা করা হয়েছে"
            )
        }
    }

    suspend fun signInWithEmail(email: String, password: String): Result<Unit> {
        if (email.isBlank() || password.length < 6) {
            return Result.failure(
                IllegalArgumentException(
                    msg(
                        "সঠিক ইমেইল ও কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।",
                        "Please enter a valid email and a password of at least 6 characters."
                    )
                )
            )
        }
        var remoteUserId: String? = null
        if (supabaseClient.isConfigured) {
            val remote = supabaseClient.signInWithEmailPassword(email, password)
            if (remote.isFailure) return Result.failure(remote.exceptionOrNull()!!)
            remoteUserId = remote.getOrNull()?.userId
        }
        val derivedName = email.substringBefore('@')
            .replace('.', ' ')
            .replaceFirstChar { it.uppercase() }
            .ifBlank { _state.value.currentUser.name }

        _state.update { s ->
            val user = s.currentUser.copy(
                id = remoteUserId ?: s.currentUser.id,
                name = derivedName
            )
            onPersistAuth(true, user.name, user.department)
            s.copy(
                isAuthenticated = true,
                currentUser = user,
                statusBannerMessage = if (s.appLanguage == "en") "Welcome back, ${user.name}!" else "স্বাগতম, ${user.name}!"
            )
        }
        if (supabaseClient.hasAuthenticatedUser) {
            realtimeSocket.connect()
            syncFromSupabaseNow(silent = true)
        }
        return Result.success(Unit)
    }

    suspend fun registerResearcher(
        name: String,
        email: String,
        password: String,
        department: String,
        skills: List<String>,
        referralCode: String
    ): Result<Unit> {
        if (name.isBlank() || email.isBlank() || password.length < 6) {
            return Result.failure(
                IllegalArgumentException(
                    msg(
                        "নাম, ইমেইল ও কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।",
                        "Please enter your name, email, and a password of at least 6 characters."
                    )
                )
            )
        }
        val cleanName = name.trim()
        val cleanDept = department.ifBlank { "Sociology" }
        var remoteUserId: String? = null

        if (supabaseClient.isConfigured) {
            val remote = supabaseClient.signUpWithEmailPassword(
                email = email,
                password = password,
                fullName = cleanName,
                department = cleanDept,
                skills = skills,
                referralCode = referralCode
            )
            if (remote.isFailure) return Result.failure(remote.exceptionOrNull()!!)
            remoteUserId = remote.getOrNull()?.userId
        }

        val refBonus = if (referralCode.trim().isNotEmpty()) 50.0 else 0.0
        val newCode = "SPARC-" + cleanName.filter { it.isLetterOrDigit() }.take(6).uppercase().ifBlank { "USER" } + "26"

        _state.update { s ->
            val newUser = s.currentUser.copy(
                id = remoteUserId ?: s.currentUser.id,
                name = cleanName,
                department = cleanDept,
                skills = skills.ifEmpty { s.currentUser.skills },
                referralCode = newCode,
                walletBalanceBdt = if (supabaseClient.isConfigured) refBonus else s.currentUser.walletBalanceBdt + refBonus
            )
            onPersistAuth(true, newUser.name, newUser.department)
            s.copy(
                isAuthenticated = true,
                currentUser = newUser,
                statusBannerMessage = when {
                    refBonus > 0 && s.appLanguage == "en" -> "Account created & +৳50 referral bonus credited!"
                    refBonus > 0 -> "অ্যাকাউন্ট তৈরি হয়েছে এবং +৳৫০ রেফারেল বোনাস যোগ হয়েছে!"
                    s.appLanguage == "en" -> "Welcome $cleanName! Your researcher profile is ready."
                    else -> "স্বাগতম $cleanName! আপনার গবেষক প্রোফাইল প্রস্তুত।"
                }
            )
        }
        if (supabaseClient.hasAuthenticatedUser) {
            realtimeSocket.connect()
            syncFromSupabaseNow(silent = true)
        }
        return Result.success(Unit)
    }

    fun loginInstantDemo() {
        realtimeSocket.disconnect()
        supabaseClient.clearSession()
        onPersistSnapshot(null)
        val u = _state.value.currentUser
        onPersistAuth(true, u.name, u.department)
        _state.update {
            it.copy(
                isAuthenticated = true,
                isRealtimeConnected = false,
                statusBannerMessage = if (it.appLanguage == "en") "Entered Demo Researcher Mode." else "ডেমো গবেষক মোডে প্রবেশ করেছেন।"
            )
        }
    }

    suspend fun changeMyPassword(newPassword: String): Result<Unit> {
        if (newPassword.length < 6) {
            return Result.failure(
                IllegalArgumentException(
                    msg("নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", "New password must be at least 6 characters.")
                )
            )
        }
        if (supabaseClient.hasAuthenticatedUser) {
            val res = supabaseClient.changeMyPasswordRemote(newPassword)
            if (res.isFailure) return res
        }
        _state.update {
            it.copy(
                statusBannerMessage = msg("✓ আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।", "✓ Your password has been updated.")
            )
        }
        return Result.success(Unit)
    }

    fun logout() {
        initialSyncDone = false
        alertedKeys.clear()
        realtimeSocket.disconnect()
        supabaseClient.clearSession()
        onPersistSnapshot(null)
        onPersistAuth(false, "", "")
        _state.update { s ->
            if (useSeedFixtures) {
                s.copy(isAuthenticated = false, isRealtimeConnected = false, statusBannerMessage = null)
            } else {
                createCleanEmptyState().copy(
                    isAuthenticated = false,
                    appLanguage = s.appLanguage,
                    visualTheme = s.visualTheme,
                    appCustomization = s.appCustomization,
                    uiCustomization = s.uiCustomization,
                    apiVault = s.apiVault,
                    isSupabaseConnected = supabaseClient.isConfigured,
                    isRealtimeConnected = false,
                    statusBannerMessage = null
                )
            }
        }
    }

    fun dismissBanner() {
        _state.update { it.copy(statusBannerMessage = null) }
    }

    // Pack 1 & Pack 5: Save Organization Brand/Payment Config & Personal UI Preferences
    fun saveAppCustomization(config: AppCustomizationConfig) {
        onPersistAppCustomization(config)
        _state.update { s ->
            s.copy(
                appCustomization = config,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Brand, notice & payment customization saved!"
                } else {
                    "✓ অ্যাপ ব্র্যান্ডিং, নোটিশ ও পেমেন্ট কনফিগারেশন সংরক্ষিত হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.saveAppCustomizationRemote(config).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun updateUiCustomization(
        newUi: UserUiCustomization,
        bannerBn: String? = null,
        bannerEn: String? = null
    ) {
        onPersistUiCustomization(newUi)
        _state.update { s ->
            val msgText = when {
                s.appLanguage == "en" && bannerEn != null -> bannerEn
                s.appLanguage != "en" && bannerBn != null -> bannerBn
                else -> s.statusBannerMessage
            }
            s.copy(uiCustomization = newUi, statusBannerMessage = msgText)
        }
    }

    // Section 2.1 & Pack 2: Update Onboarding Profile, Bio, Institution, Goal, Interests, Skills & Referral
    fun updateProfileAndReferral(
        name: String,
        department: String,
        interests: List<String>,
        skills: List<String>,
        appliedReferralCode: String,
        institution: String? = null,
        bio: String? = null,
        dailyReadingGoalMinutes: Int? = null,
        avatarUrl: String? = null
    ) {
        _state.update { s ->
            val validReferral = appliedReferralCode.isNotBlank() &&
                !appliedReferralCode.equals(s.currentUser.referralCode, ignoreCase = true) &&
                s.directoryMembers.any { it.referralCode.equals(appliedReferralCode.trim(), ignoreCase = true) }

            val bonusBdt = if (validReferral) 50.0 else 0.0
            val bonusPoints = if (validReferral) 25 else 0
            val updatedUser = s.currentUser.copy(
                name = name.ifBlank { s.currentUser.name },
                department = department.ifBlank { s.currentUser.department },
                researchInterests = interests.ifEmpty { s.currentUser.researchInterests },
                skills = skills.ifEmpty { s.currentUser.skills },
                institution = institution ?: s.currentUser.institution,
                bio = bio ?: s.currentUser.bio,
                dailyReadingGoalMinutes = dailyReadingGoalMinutes ?: s.currentUser.dailyReadingGoalMinutes,
                avatarUrl = avatarUrl ?: s.currentUser.avatarUrl,
                walletBalanceBdt = s.currentUser.walletBalanceBdt + bonusBdt,
                gamificationPoints = s.currentUser.gamificationPoints + bonusPoints
            )
            onPersistAuth(s.isAuthenticated, updatedUser.name, updatedUser.department)
            val updatedHistory = if (validReferral) {
                listOf(
                    WalletTransactionItem(
                        id = UUID.randomUUID().toString(),
                        method = PaymentMethod.MANUAL_TRX,
                        amountBdt = 50.0,
                        status = "Verified",
                        reference = "REF-${appliedReferralCode.uppercase()}",
                        description = if (s.appLanguage == "en") "Referral Bonus (Invite & Earn)" else "রেফারেল বোনাস (Invite & Earn)"
                    )
                ) + s.walletHistory
            } else s.walletHistory

            s.copy(
                currentUser = updatedUser,
                walletHistory = updatedHistory,
                statusBannerMessage = when {
                    validReferral && s.appLanguage == "en" -> "Profile updated & +৳50 referral bonus credited!"
                    validReferral -> "প্রোফাইল আপডেট হয়েছে এবং ৫০ টাকা রেফারেল বোনাস যোগ হয়েছে!"
                    s.appLanguage == "en" -> "Profile, bio & preferences saved successfully."
                    else -> "প্রোফাইল, বায়ো ও দক্ষতা সফলভাবে সংরক্ষিত হয়েছে।"
                }
            )
        }
        launchRemoteSync {
            val u = _state.value.currentUser
            supabaseClient.updateMyProfileRemote(
                name = u.name,
                department = u.department,
                interests = u.researchInterests,
                skills = u.skills,
                referralCode = appliedReferralCode,
                avatarUrl = u.avatarUrl,
                institution = u.institution,
                bio = u.bio,
                dailyReadingGoalMinutes = u.dailyReadingGoalMinutes
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    suspend fun uploadProfileAvatar(
        imageBytes: ByteArray,
        fileName: String,
        localCacheFallbackPath: String = ""
    ): Result<String> {
        if (imageBytes.isEmpty()) {
            return Result.failure(IllegalArgumentException(msg("ছবি পাওয়া যায়নি।", "Empty image selected.")))
        }
        return runCatching {
            val finalUrl = if (supabaseClient.hasAuthenticatedUser) {
                val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "avatar.jpg" }
                val mime = when {
                    safeName.endsWith(".png", true) -> "image/png"
                    safeName.endsWith(".webp", true) -> "image/webp"
                    else -> "image/jpeg"
                }
                val ts = System.currentTimeMillis()
                val cloudUrl = supabaseClient.uploadBytesToSupabaseStorage(
                    bucket = "sparc-avatars",
                    objectPath = "profiles/${_state.value.currentUser.id}_${ts}_$safeName",
                    bytes = imageBytes,
                    contentType = mime
                ).getOrThrow()
                val u = _state.value.currentUser
                supabaseClient.updateMyProfileRemote(
                    name = u.name,
                    department = u.department,
                    interests = u.researchInterests,
                    skills = u.skills,
                    referralCode = "",
                    avatarUrl = cloudUrl,
                    institution = u.institution,
                    bio = u.bio,
                    dailyReadingGoalMinutes = u.dailyReadingGoalMinutes
                ).getOrThrow()
                cloudUrl
            } else {
                localCacheFallbackPath
            }

            _state.update { s ->
                s.copy(
                    currentUser = s.currentUser.copy(avatarUrl = finalUrl),
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "✓ Profile photo updated!"
                    } else {
                        "✓ প্রোফাইল ছবি সফলভাবে আপডেট হয়েছে!"
                    }
                )
            }
            finalUrl
        }
    }

    // Section 2.2: Send Quick Invite / In-App Message (+Gamification Points)
    fun sendInviteMessage(receiver: UserProfile, body: String) {
        if (body.isBlank()) return
        _state.update { s ->
            val msgItem = MemberMessage(
                id = UUID.randomUUID().toString(),
                senderId = s.currentUser.id,
                senderName = s.currentUser.name,
                receiverId = receiver.id,
                body = body.trim(),
                timestampLabel = if (s.appLanguage == "en") "Just now" else "এইমাত্র"
            )
            s.copy(
                messages = listOf(msgItem) + s.messages,
                currentUser = s.currentUser.copy(
                    gamificationPoints = s.currentUser.gamificationPoints + 5
                ),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Invitation sent to ${receiver.name} (+5 pts)!"
                } else {
                    "${receiver.name}-কে আমন্ত্রণ বার্তা পাঠানো হয়েছে (+৫ পয়েন্ট)!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.sendInviteMessageRemote(receiver.id, body).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    // Section 2.3: Wallet Top-Up (Uses Dynamic Customized Min Top-Up)
    fun topUpWallet(
        amountBdt: Double,
        method: PaymentMethod,
        manualTrxId: String = "",
        senderPhone: String = "",
        channel: String = "bKash"
    ) {
        val cfg = _state.value.appCustomization
        val minTopup = cfg.minTopupBdt
        if (amountBdt < minTopup) {
            _state.update {
                it.copy(
                    statusBannerMessage = if (it.appLanguage == "en") {
                        "Minimum top-up is ৳${minTopup.toInt()}."
                    } else {
                        "ন্যূনতম ৳${minTopup.toInt()} টাকা ক্রেডিট লোড করতে হবে।"
                    }
                )
            }
            return
        }
        if (!useSeedFixtures && method != PaymentMethod.MANUAL_TRX && !cfg.onlineGatewayEnabled) {
            _state.update {
                it.copy(
                    statusBannerMessage = if (it.appLanguage == "en") {
                        "Online payment gateway is currently disabled. Please send via bKash/Nagad/Rocket and submit TrxID."
                    } else {
                        "অনলাইন পেমেন্ট গেটওয়ে বর্তমানে বন্ধ আছে। অনুগ্রহ করে bKash/Nagad/Rocket নম্বরে পাঠিয়ে TrxID জমা দিন।"
                    }
                )
            }
            return
        }
        if (method == PaymentMethod.MANUAL_TRX && manualTrxId.trim().length < 5) {
            _state.update {
                it.copy(
                    statusBannerMessage = if (it.appLanguage == "en") "Please enter a valid Transaction ID (TrxID)." else "সঠিক Transaction ID (TrxID) লিখুন।"
                )
            }
            return
        }
        _state.update { s ->
            val allowInstantTestCredit = useSeedFixtures && method != PaymentMethod.MANUAL_TRX
            val ref = if (method != PaymentMethod.MANUAL_TRX) {
                "PGW-${System.currentTimeMillis().toString().takeLast(6)}"
            } else {
                manualTrxId.trim().uppercase()
            }
            val desc = if (method == PaymentMethod.MANUAL_TRX) {
                buildString {
                    append(channel.ifBlank { "bKash" })
                    append(" TrxID")
                    if (senderPhone.isNotBlank()) append(" • ${senderPhone.trim()}")
                }
            } else {
                "${method.label(s.appLanguage)} Top-Up"
            }
            val tx = WalletTransactionItem(
                id = UUID.randomUUID().toString(),
                method = method,
                amountBdt = amountBdt,
                status = if (allowInstantTestCredit) "Verified" else "Pending",
                reference = ref,
                description = desc
            )
            s.copy(
                currentUser = if (allowInstantTestCredit) {
                    s.currentUser.copy(walletBalanceBdt = s.currentUser.walletBalanceBdt + amountBdt)
                } else s.currentUser,
                walletHistory = listOf(tx) + s.walletHistory,
                statusBannerMessage = when {
                    allowInstantTestCredit && s.appLanguage == "en" -> "৳${amountBdt.toInt()} added to your wallet!"
                    allowInstantTestCredit -> "৳${amountBdt.toInt()} ওয়ালেটে যুক্ত হয়েছে!"
                    s.appLanguage == "en" -> "✓ Payment ($ref) submitted as Pending! Balance updates once Admin verifies."
                    else -> "✓ আপনার পেমেন্ট রিকোয়েস্ট ($ref) জমা হয়েছে! অ্যাডমিন যাচাই করলেই ওয়ালেটে ৳${amountBdt.toInt()} যোগ হবে।"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.topUpWalletRemote(
                method = method,
                amountBdt = amountBdt,
                manualTrxId = manualTrxId,
                paymentPhone = senderPhone,
                channel = channel
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    // Section 2.4 & 3.2: Log Reading + Highlight + Streak Update
    fun addHighlightAndLogReading(
        bookId: String,
        chapterNo: Int,
        pageNo: Int,
        selectedText: String,
        note: String,
        isUnderline: Boolean,
        visibility: HighlightVisibility
    ) {
        if (selectedText.isBlank()) return
        val chapterId = _state.value.books.find { it.id == bookId }
            ?.chapters?.find { it.chapterNo == chapterNo }?.id
            ?: _state.value.books.firstOrNull()?.chapters?.firstOrNull()?.id.orEmpty()

        _state.update { s ->
            val hl = ReadingHighlight(
                id = UUID.randomUUID().toString(),
                userId = s.currentUser.id,
                userName = s.currentUser.name,
                bookId = bookId,
                chapterNo = chapterNo,
                pageNo = pageNo,
                highlightedText = selectedText.trim(),
                note = note.trim(),
                isUnderline = isUnderline,
                visibility = visibility
            )
            val (nextStreak, bonus) = SparcDomainEngine.calculateNextStreakAndBonus(
                currentStreakDays = s.currentUser.readingStreakDays,
                readYesterday = true,
                alreadyReadToday = false
            )
            s.copy(
                highlights = listOf(hl) + s.highlights,
                currentUser = s.currentUser.copy(
                    readingStreakDays = nextStreak,
                    gamificationPoints = s.currentUser.gamificationPoints + bonus
                ),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Highlight saved (${visibility.labelEn}) & 🔥 Reading Streak: $nextStreak days!"
                } else {
                    "হাইলাইট সংরক্ষিত (${visibility.labelBn}) এবং 🔥 রিডিং স্ট্রিক $nextStreak দিন!"
                }
            )
        }
        if (chapterId.isNotBlank()) {
            launchRemoteSync {
                supabaseClient.saveHighlightAndLogReadingRemote(
                    bookId = bookId,
                    chapterId = chapterId,
                    pageNo = pageNo,
                    selectedText = selectedText,
                    note = note,
                    isUnderline = isUnderline,
                    visibility = visibility
                ).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    // Section 3.5: Physical Book Order (Supports Wallet, COD, and Direct TrxID)
    fun placePhysicalBookOrder(
        book: BookItem,
        mode: String,
        address: String,
        phone: String,
        paymentOption: String = "wallet",
        directTrxId: String = ""
    ) {
        if (address.isBlank() || phone.isBlank()) {
            _state.update {
                it.copy(
                    statusBannerMessage = if (it.appLanguage == "en") "Please provide your delivery address and phone number." else "ঠিকানা ও ফোন নম্বর প্রদান করুন।"
                )
            }
            return
        }
        val cfg = _state.value.appCustomization
        val cost = if (mode == "Purchase") book.physicalPriceBdt else cfg.borrowDepositBdt
        val payOpt = paymentOption.lowercase()
        if (payOpt == "direct_trx" && directTrxId.trim().length < 5) {
            _state.update {
                it.copy(
                    statusBannerMessage = if (it.appLanguage == "en") "Please enter a valid TrxID for direct payment." else "সরাসরি পেমেন্টের জন্য সঠিক TrxID লিখুন।"
                )
            }
            return
        }
        if (payOpt == "wallet" && cost > 0 && _state.value.currentUser.walletBalanceBdt < cost) {
            _state.update { s ->
                s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "Insufficient wallet balance (requires ৳${cost.toInt()}). Choose Cash on Delivery (COD) or top up first."
                    } else {
                        "ওয়ালেটে পর্যাপ্ত ক্রেডিট নেই (প্রয়োজন ৳${cost.toInt()})। ক্যাশ অন ডেলিভারি (COD) বেছে নিন অথবা ওয়ালেট টপ-আপ করুন।"
                    }
                )
            }
            return
        }
        _state.update { s ->
            val order = PhysicalBookOrder(
                id = UUID.randomUUID().toString(),
                userId = s.currentUser.id,
                bookId = book.id,
                bookTitle = book.title,
                orderMode = mode,
                address = address.trim(),
                phone = phone.trim(),
                amountBdt = cost,
                status = "Pending"
            )
            s.copy(
                currentUser = if (payOpt == "wallet" && cost > 0) {
                    s.currentUser.copy(walletBalanceBdt = s.currentUser.walletBalanceBdt - cost)
                } else s.currentUser,
                bookOrders = listOf(order) + s.bookOrders,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Hardcopy book order placed (${payOpt.uppercase()})!"
                } else {
                    "✓ হার্ডকপি বই অর্ডারের অনুরোধ সফলভাবে জমা হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.placeBookOrderRemote(
                bookId = book.id,
                mode = mode,
                address = address,
                phone = phone,
                paymentOption = payOpt,
                directTrxId = directTrxId
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    // Section 4.1 - 4.2 & Pack 4: Create / Customize / Join Study Circle & Vote Supervisor
    fun createNewStudyCircle(
        name: String,
        book: BookItem,
        minMembers: Int = 5,
        maxMembers: Int = 25,
        isPrivate: Boolean = false,
        inviteCode: String? = null,
        scheduleLabel: String = "শুক্রবার রাত ৮:৩০",
        meetingUrl: String = "https://meet.jit.si/SPARC_Circle_Live",
        rules: String = "নিয়মিত অধ্যায় পড়া ও সহপাঠীদের প্রতি শ্রদ্ধাশীল থেকে আলোচনায় অংশ নেওয়া।"
    ) {
        if (name.isBlank()) return
        val localId = UUID.randomUUID().toString()
        val resolvedCode = if (isPrivate) {
            inviteCode?.trim()?.uppercase()?.ifBlank { null }
                ?: ("SPARC-" + UUID.randomUUID().toString().take(5).uppercase())
        } else null

        _state.update { s ->
            val newCircle = StudyCircleGroup(
                id = localId,
                name = name.trim(),
                bookId = book.id,
                bookTitle = book.title,
                minMembersRequired = minMembers.coerceIn(2, 30),
                maxMembers = maxMembers.coerceAtLeast(minMembers.coerceAtLeast(2)),
                status = CircleStatus.FORMING,
                memberIds = listOf(s.currentUser.id),
                initiatorId = s.currentUser.id,
                circleLeadId = s.currentUser.id,
                isPrivate = isPrivate,
                inviteCode = resolvedCode,
                sessionScheduleLabel = scheduleLabel.ifBlank { "শুক্রবার রাত ৮:৩০" },
                defaultMeetingUrl = meetingUrl.ifBlank { "https://meet.jit.si/SPARC_Circle_Live" },
                circleRules = rules.ifBlank { "নিয়মিত অধ্যায় পড়া ও সহপাঠীদের প্রতি শ্রদ্ধাশীল থেকে আলোচনায় অংশ নেওয়া।" }
            )
            val updatedBadges = if ("Circle Starter" in s.currentUser.earnedBadges) {
                s.currentUser.earnedBadges
            } else {
                s.currentUser.earnedBadges + "Circle Starter"
            }
            val nextUnlocked = if (s.unlockedBookIds.isEmpty()) s.unlockedBookIds + book.id else s.unlockedBookIds
            s.copy(
                circles = s.circles + newCircle,
                activeCircleId = localId,
                unlockedBookIds = nextUnlocked,
                currentUser = s.currentUser.copy(
                    gamificationPoints = s.currentUser.gamificationPoints + 50,
                    earnedBadges = updatedBadges
                ),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "🚀 Started Study Batch: ${name.trim()} (+50 Starter Points!)" + (if (resolvedCode != null) " • Code: $resolvedCode" else "")
                } else {
                    "🚀 নতুন স্টাডি ব্যাচ শুরু হয়েছে: ${name.trim()} (+৫০ স্টার্টার পয়েন্ট!)" + (if (resolvedCode != null) " • কোড: $resolvedCode" else "")
                }
            )
        }
        launchRemoteSync {
            val remoteId = supabaseClient.createCircleRemote(
                name = name,
                bookId = book.id,
                minMembers = minMembers,
                maxMembers = maxMembers,
                isPrivate = isPrivate,
                inviteCode = resolvedCode,
                scheduleLabel = scheduleLabel,
                meetingUrl = meetingUrl,
                rules = rules
            ).getOrThrow()
            if (remoteId.isNotBlank()) {
                _state.update { it.copy(activeCircleId = remoteId) }
            }
            syncFromSupabaseNow(silent = true)
        }
    }

    fun updateStudyCircleCustomization(
        circleId: String,
        name: String,
        minMembers: Int,
        maxMembers: Int,
        isPrivate: Boolean,
        inviteCode: String?,
        scheduleLabel: String,
        meetingUrl: String,
        rules: String,
        currentGroupChapter: Int
    ) {
        val resolvedCode = if (isPrivate) {
            inviteCode?.trim()?.uppercase()?.ifBlank { null }
                ?: ("SPARC-" + UUID.randomUUID().toString().take(5).uppercase())
        } else null

        var finalMin = minMembers.coerceIn(2, 30)
        _state.update { s ->
            val updated = s.circles.map { c ->
                if (c.id != circleId) c else {
                    // Only Admin (SPARC Team) can modify minimum required members; preserve existing otherwise
                    val allowedMin = if (s.currentUser.role.isAdminLike) finalMin else c.minMembersRequired
                    finalMin = allowedMin
                    c.copy(
                        name = name.trim().ifBlank { c.name },
                        minMembersRequired = allowedMin,
                        maxMembers = maxMembers.coerceAtLeast(allowedMin.coerceAtLeast(2)),
                        isPrivate = isPrivate,
                        inviteCode = resolvedCode,
                        sessionScheduleLabel = scheduleLabel.trim().ifBlank { c.sessionScheduleLabel },
                        defaultMeetingUrl = meetingUrl.trim().ifBlank { c.defaultMeetingUrl },
                        circleRules = rules.trim().ifBlank { c.circleRules },
                        currentGroupChapter = currentGroupChapter.coerceAtLeast(1)
                    )
                }
            }
            s.copy(
                circles = updated,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Study batch rules & schedule updated!"
                } else {
                    "✓ স্টাডি ব্যাচের রুলস, শিডিউল ও প্রাইভেসি আপডেট হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.updateCircleCustomizationRemote(
                circleId = circleId,
                name = name,
                minMembers = finalMin,
                maxMembers = maxMembers,
                isPrivate = isPrivate,
                inviteCode = resolvedCode,
                scheduleLabel = scheduleLabel,
                meetingUrl = meetingUrl,
                rules = rules,
                currentChapter = currentGroupChapter
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun dismissBatchUnlockPrompt() {
        _state.update { it.copy(pendingBatchUnlockPrompt = null) }
    }

    fun unlockSecondBookBatchWithWallet(circleId: String, enteredInviteCode: String? = null): Boolean =
        joinStudyCircle(circleId = circleId, enteredInviteCode = enteredInviteCode, payFromWallet = true)

    fun joinStudyCircle(
        circleId: String,
        enteredInviteCode: String? = null,
        payFromWallet: Boolean = false
    ): Boolean {
        val snap = _state.value
        val target = snap.circles.find { it.id == circleId }
        val myUid = snap.currentUser.id
        if (target != null && myUid !in target.memberIds) {
            if (target.isPrivate && !target.inviteCode.isNullOrBlank() &&
                !target.inviteCode.equals(enteredInviteCode?.trim(), ignoreCase = true)
            ) {
                _state.update { s ->
                    s.copy(
                        statusBannerMessage = if (s.appLanguage == "en") {
                            "Invalid Invite Code for private batch."
                        } else {
                            "প্রাইভেট ব্যাচে জয়েন করার সঠিক Invite Code দিন।"
                        }
                    )
                }
                return false
            }
            if (target.memberIds.size >= target.maxMembers) {
                _state.update { s ->
                    s.copy(
                        statusBannerMessage = if (s.appLanguage == "en") {
                            "This study batch has reached its maximum member limit."
                        } else {
                            "এই ব্যাচের সর্বোচ্চ সদস্য সীমা পূর্ণ হয়ে গেছে।"
                        }
                    )
                }
                return false
            }

            // Enforce 1st Book Study Batch FREE + 2nd+ Different Book Study Batch Unlock Policy
            val existingBookIds = snap.unlockedBookIds +
                snap.circles.filter { myUid in it.memberIds }.map { it.bookId }
            val hasBookOrder = snap.bookOrders.any { it.userId == myUid && it.bookId == target.bookId }
            val targetBook = snap.books.find { it.id == target.bookId }
            val feeBdt = (targetBook?.batchFeeBdt ?: 250.0).coerceAtLeast(0.0)
            val isFirstBookFree = existingBookIds.isEmpty() && (targetBook?.isFreeBatchEligible ?: true)
            val alreadyUnlocked = target.bookId in existingBookIds ||
                snap.currentUser.role.isMentorOrAdmin ||
                hasBookOrder ||
                feeBdt <= 0.0

            if (!isFirstBookFree && !alreadyUnlocked) {
                if (!payFromWallet) {
                    val prompt = BatchUnlockPrompt(
                        circleId = target.id,
                        circleName = target.name,
                        bookTitle = target.bookTitle,
                        inviteCode = enteredInviteCode,
                        feeBdt = feeBdt,
                        walletBalanceBdt = snap.currentUser.walletBalanceBdt,
                        messageBn = "আপনার ১ম বইয়ের স্টাডি ব্যাচ ফ্রি অ্যাক্সেসে চালু আছে! \"${target.bookTitle}\" বইয়ের স্টাডি ব্যাচে যুক্ত হতে ওয়ালেট থেকে ৳${feeBdt.toInt()} দিয়ে আনলক করুন।",
                        messageEn = "Your 1st Book Study Batch is FREE! Unlock the Study Batch for \"${target.bookTitle}\" for ৳${feeBdt.toInt()} from your wallet."
                    )
                    _state.update { s ->
                        s.copy(
                            pendingBatchUnlockPrompt = prompt,
                            statusBannerMessage = if (s.appLanguage == "en") prompt.messageEn else prompt.messageBn
                        )
                    }
                    return false
                }
                if (snap.currentUser.walletBalanceBdt < feeBdt) {
                    _state.update { s ->
                        s.copy(
                            statusBannerMessage = if (s.appLanguage == "en") {
                                "Insufficient wallet balance (৳${s.currentUser.walletBalanceBdt.toInt()} / ৳${feeBdt.toInt()}). Please top up your wallet."
                            } else {
                                "ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (৳${s.currentUser.walletBalanceBdt.toInt()} / ৳${feeBdt.toInt()})। ওয়ালেট টপ-আপ করুন।"
                            }
                        )
                    }
                    return false
                }
                // Deduct batch fee locally & record wallet tx
                _state.update { s ->
                    val tx = WalletTransactionItem(
                        id = "tx-batch-${UUID.randomUUID().toString().take(6)}",
                        method = PaymentMethod.MANUAL_TRX,
                        amountBdt = -feeBdt,
                        status = "Verified",
                        reference = "BATCH-UNLOCK",
                        description = "Study Batch Unlock: ${target.bookTitle}"
                    )
                    s.copy(
                        currentUser = s.currentUser.copy(
                            walletBalanceBdt = (s.currentUser.walletBalanceBdt - feeBdt).coerceAtLeast(0.0)
                        ),
                        walletHistory = listOf(tx) + s.walletHistory,
                        unlockedBookIds = s.unlockedBookIds + target.bookId,
                        pendingBatchUnlockPrompt = null
                    )
                }
            } else if (target != null) {
                _state.update { s ->
                    s.copy(
                        unlockedBookIds = s.unlockedBookIds + target.bookId,
                        pendingBatchUnlockPrompt = null
                    )
                }
            }
        }
        addMemberToCircle(circleId, _state.value.currentUser.id)
        val wasFirstFree = snap.unlockedBookIds.isEmpty() &&
            snap.circles.none { myUid in it.memberIds }
        _state.update { s ->
            s.copy(
                activeCircleId = circleId,
                statusBannerMessage = if (wasFirstFree) {
                    if (s.appLanguage == "en") "🎁 Joined! Your 1st Book Study Batch is 100% FREE!"
                    else "🎁 অভিনন্দন! আপনার ১ম বইয়ের স্টাডি ব্যাচে ফ্রি অ্যাক্সেস চালু হয়েছে!"
                } else {
                    if (s.appLanguage == "en") "✓ Joined the Study Batch!" else "✓ স্টাডি ব্যাচে যুক্ত হয়েছেন!"
                }
            )
        }
        launchRemoteSync {
            runCatching {
                supabaseClient.joinOrUnlockBookBatchRemote(
                    circleId = circleId,
                    inviteCode = enteredInviteCode,
                    payFromWallet = payFromWallet
                ).getOrThrow()
            }.onFailure {
                supabaseClient.joinCircleRemote(circleId, enteredInviteCode).getOrThrow()
            }
            syncFromSupabaseNow(silent = true)
        }
        return true
    }

    fun addMemberToCircle(circleId: String, userId: String) {
        _state.update { s ->
            val updatedCircles = s.circles.map { c ->
                if (c.id != circleId || userId in c.memberIds) c else {
                    val grown = c.copy(memberIds = c.memberIds + userId)
                    grown.copy(status = SparcDomainEngine.evaluateCircleActivation(grown))
                }
            }
            s.copy(
                circles = updatedCircles,
                statusBannerMessage = if (s.appLanguage == "en") "Joined the study batch!" else "স্টাডি ব্যাচে যুক্ত হয়েছেন!"
            )
        }
    }

    fun voteForSupervisor(circleId: String, candidateId: String) {
        voteForCircleLead(circleId, candidateId)
    }

    fun voteForCircleLead(circleId: String, candidateId: String) {
        _state.update { s ->
            val updatedCircles = s.circles.map { c ->
                if (c.id != circleId) c else {
                    val votes = c.circleLeadVotes + (s.currentUser.id to candidateId)
                    val withVotes = c.copy(circleLeadVotes = votes)
                    val winner = SparcDomainEngine.resolveElectedCircleLead(withVotes)
                    withVotes.copy(circleLeadId = winner)
                }
            }
            s.copy(
                circles = updatedCircles,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "⭐ Batch Lead vote recorded!"
                } else {
                    "⭐ ব্যাচ লিড নির্বাচনের ভোট সংরক্ষিত হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.voteCircleLeadRemote(circleId, candidateId).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun assignSessionPresenter(sessionId: String, presenter: UserProfile) {
        _state.update { s ->
            s.copy(
                sessions = s.sessions.map { sess ->
                    if (sess.id == sessionId) {
                        sess.copy(presenterUserId = presenter.id, presenterName = presenter.name)
                    } else sess
                },
                statusBannerMessage = if (s.appLanguage == "en") {
                    "🎤 ${presenter.name} assigned as Chapter Presenter!"
                } else {
                    "🎤 ${presenter.name}-কে অধ্যায়ের উপস্থাপক (Presenter) নির্ধারণ করা হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.assignSessionPresenterRemote(sessionId, presenter.id).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun switchMyRolePreview(newRole: UserRole) {
        _state.update { s ->
            val lang = s.appLanguage
            s.copy(
                currentUser = s.currentUser.copy(role = newRole),
                statusBannerMessage = if (lang == "en") {
                    "${newRole.badgeEmoji} Switched active role to: ${newRole.labelEn}"
                } else {
                    "${newRole.badgeEmoji} সক্রিয় রোল পরিবর্তন করা হয়েছে: ${newRole.labelBn}"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.switchMyRolePreviewRemote(newRole).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun mentorEvaluateAndSupport(
        circleId: String,
        targetUserId: String,
        chapter: ChapterItem,
        openScores: Map<String, Int>? = null,
        peerBuddyId: String? = null,
        extendDays: Int = 0,
        manualUnlock: Boolean? = null,
        approveWriting: Boolean? = null
    ) {
        val computedSupScore = openScores?.values?.sum()
        _state.update { s ->
            if (!s.currentUser.role.isMentorOrAdmin &&
                s.circles.find { it.id == circleId }?.supervisorId != s.currentUser.id
            ) {
                return@update s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "Only Mentor or Admin can grade open questions and assign Peer Buddies."
                    } else {
                        "শুধুমাত্র মেন্টর বা অ্যাডমিন নম্বর প্রদান ও Peer Buddy যুক্ত করতে পারেন।"
                    }
                )
            }

            fun updateProg(p: ChapterProgressState): ChapterProgressState {
                val mergedOpen = if (openScores != null) p.openQuestionScores + openScores else p.openQuestionScores
                val nextSupScore = computedSupScore ?: p.supervisorScore ?: 0
                val nextBase = p.copy(
                    supervisorScore = nextSupScore,
                    openQuestionScores = mergedOpen,
                    peerBuddyId = peerBuddyId ?: p.peerBuddyId,
                    expectedCompletionDaysFromToday = p.expectedCompletionDaysFromToday + extendDays,
                    supervisorOverride = manualUnlock ?: p.supervisorOverride,
                    writingSubmitted = if (approveWriting == true) true else p.writingSubmitted,
                    writingSupervisorApproved = approveWriting ?: p.writingSupervisorApproved
                )
                return SparcDomainEngine.evaluateProgressVerification(nextBase, chapter.type)
            }

            val existingPeerList = s.circleMemberProgress
            val foundTarget = existingPeerList.find { it.userId == targetUserId && it.chapterNo == chapter.chapterNo }
            val updatedTarget = updateProg(
                foundTarget ?: ChapterProgressState(
                    id = UUID.randomUUID().toString(),
                    circleId = circleId,
                    userId = targetUserId,
                    chapterNo = chapter.chapterNo,
                    stage = s.memberStageByUserId[targetUserId] ?: ProgressStage.EXERCISES_SUBMITTED,
                    autoScore = 20
                )
            )
            val nextCircleList = existingPeerList
                .filterNot { it.userId == targetUserId && it.chapterNo == chapter.chapterNo } + updatedTarget

            val nextMyMap = if (targetUserId == s.currentUser.id) {
                s.myChapterProgress + (chapter.chapterNo to updatedTarget)
            } else s.myChapterProgress

            s.copy(
                circleMemberProgress = nextCircleList,
                myChapterProgress = nextMyMap,
                memberStageByUserId = s.memberStageByUserId + (targetUserId to updatedTarget.stage),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "🎓 Mentor evaluation & Peer Buddy support saved!"
                } else {
                    "🎓 মেন্টর মূল্যায়ন ও সহপাঠী সাপোর্ট সফলভাবে সংরক্ষিত হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.mentorEvaluateAndSupportRemote(
                circleId = circleId,
                targetUserId = targetUserId,
                chapterNo = chapter.chapterNo,
                supervisorScore = computedSupScore,
                openScores = openScores,
                peerBuddyId = peerBuddyId,
                extendDays = extendDays,
                supervisorOverride = manualUnlock,
                approveWriting = approveWriting
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun adminAssignUserRole(targetUserId: String, newRole: UserRole) {
        _state.update { s ->
            if (!s.currentUser.role.isAdminLike) {
                return@update s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") "Admin permission required." else "শুধুমাত্র অ্যাডমিন রোল পরিবর্তন করতে পারেন।"
                )
            }
            val updatedMe = if (targetUserId == s.currentUser.id) s.currentUser.copy(role = newRole) else s.currentUser
            val updatedDir = s.directoryMembers.map { if (it.id == targetUserId) it.copy(role = newRole) else it }
            s.copy(
                currentUser = updatedMe,
                directoryMembers = updatedDir,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "🛡️ Updated member role to ${newRole.labelEn}!"
                } else {
                    "🛡️ সদস্যের রোল '${newRole.labelBn}' হিসেবে আপডেট করা হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.adminManageRolesAndOrdersRemote(targetUserId = targetUserId, newRole = newRole).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun adminAssignCircleMentorAndMinMembers(circleId: String, mentorId: String?, minMembers: Int?) {
        _state.update { s ->
            if (!s.currentUser.role.isAdminLike) return@update s
            val updatedCircles = s.circles.map { c ->
                if (c.id != circleId) c else {
                    val grown = c.copy(
                        supervisorId = mentorId ?: c.supervisorId,
                        supervisorAssignmentType = if (mentorId != null) SupervisorAssignmentType.ADMIN_ASSIGNED else c.supervisorAssignmentType,
                        minMembersRequired = minMembers?.coerceIn(2, 30) ?: c.minMembersRequired
                    )
                    grown.copy(status = SparcDomainEngine.evaluateCircleActivation(grown))
                }
            }
            s.copy(
                circles = updatedCircles,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "🛡️ Circle Mentor & minimum member threshold updated by Admin!"
                } else {
                    "🛡️ সার্কেলের মেন্টর ও সর্বনিম্ন সদস্য সংখ্যা অ্যাডমিন কর্তৃক আপডেট হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.adminManageRolesAndOrdersRemote(
                circleId = circleId,
                mentorId = mentorId,
                minMembers = minMembers
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun adminUpdateBookOrderStatus(orderId: String, newStatus: String) {
        _state.update { s ->
            if (!s.currentUser.role.isAdminLike) return@update s
            s.copy(
                bookOrders = s.bookOrders.map {
                    if (it.id == orderId) it.copy(status = newStatus.replaceFirstChar { ch -> ch.uppercase() }) else it
                },
                statusBannerMessage = if (s.appLanguage == "en") {
                    "📦 Physical book order marked as $newStatus!"
                } else {
                    "📦 ফিজিক্যাল বইয়ের অর্ডার স্ট্যাটাস '$newStatus' করা হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.adminManageRolesAndOrdersRemote(
                bookOrderId = orderId,
                bookOrderStatus = newStatus
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun adminVerifyWalletTx(txId: String, newStatus: String) {
        _state.update { s ->
            if (!s.currentUser.role.isAdminLike) return@update s
            s.copy(
                walletHistory = s.walletHistory.map {
                    if (it.id == txId) it.copy(status = newStatus.replaceFirstChar { ch -> ch.uppercase() }) else it
                },
                statusBannerMessage = if (s.appLanguage == "en") {
                    "💳 Wallet transaction marked as $newStatus!"
                } else {
                    "💳 ওয়ালেট ট্রানজেকশন '$newStatus' করা হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.adminManageRolesAndOrdersRemote(
                walletTxId = txId,
                walletTxStatus = newStatus
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }


    // Section 4.3: Rate-Limited Poke, Mute & 1-Tap Quick Reply + Poll & Debate
    fun sendPokeToMember(circleId: String, receiver: UserProfile, presetMessage: String, currentDhakaHour: Int = 15) {
        var allowed = false
        _state.update { s ->
            val receiverStage = s.memberStageByUserId[receiver.id] ?: ProgressStage.READING_IN_PROGRESS
            val validation = SparcDomainEngine.validatePoke(
                senderId = s.currentUser.id,
                receiverId = receiver.id,
                receiverStage = receiverStage,
                presetMessage = presetMessage,
                existingPokesToday = s.pokesToday,
                currentHour24Dhaka = currentDhakaHour,
                isReceiverMuted = false,
                allowAnyPeerAndCustomMessage = true
            )
            when (validation) {
                is SparcDomainEngine.PokeValidationResult.Blocked ->
                    s.copy(statusBannerMessage = validation.reasonBn)
                is SparcDomainEngine.PokeValidationResult.Allowed -> {
                    allowed = true
                    val poke = PokeItem(
                        id = UUID.randomUUID().toString(),
                        circleId = circleId,
                        chapterNo = 1,
                        senderId = s.currentUser.id,
                        senderName = s.currentUser.name,
                        receiverId = receiver.id,
                        receiverName = receiver.name,
                        presetMessage = presetMessage,
                        deliveryMode = validation.deliveryMode,
                        dayEpoch = 1L
                    )
                    s.copy(
                        pokesToday = listOf(poke) + s.pokesToday,
                        currentUser = s.currentUser.copy(
                            gamificationPoints = s.currentUser.gamificationPoints + 2
                        ),
                        statusBannerMessage = if (s.appLanguage == "en") {
                            "Motivation sent to ${receiver.name} (${validation.deliveryMode.name})!"
                        } else {
                            "${receiver.name}-কে উৎসাহ বার্তা পাঠানো হয়েছে (${validation.deliveryMode.name})!"
                        }
                    )
                }
            }
        }
        if (allowed) {
            launchRemoteSync {
                supabaseClient.sendPokeRemote(circleId, 1, receiver.id, presetMessage).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    fun replyToPoke(pokeId: String, quickReply: String) {
        if (quickReply !in SparcDomainEngine.QUICK_POKE_REPLIES) return
        _state.update { s ->
            s.copy(
                pokesToday = s.pokesToday.map { if (it.id == pokeId) it.copy(quickReply = quickReply) else it },
                statusBannerMessage = if (s.appLanguage == "en") "Quick reply sent!" else "এক ট্যাপে রিপ্লাই পাঠানো হয়েছে: \"$quickReply\""
            )
        }
        launchRemoteSync {
            supabaseClient.replyPokeRemote(pokeId, quickReply).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun setPokeMuteScope(scope: MuteScope?) {
        val circleId = _state.value.activeCircleId ?: _state.value.circles.firstOrNull()?.id ?: ""
        _state.update {
            it.copy(
                activeMuteScope = scope,
                statusBannerMessage = when {
                    scope == null && it.appLanguage == "en" -> "Poke notifications unmuted."
                    scope == null -> "Poke নোটিফিকেশন আনমিউট করা হয়েছে।"
                    it.appLanguage == "en" -> "Poke muted for ${scope.labelEn}."
                    else -> "Poke ${scope.labelBn}-এর জন্য মিউট করা হয়েছে।"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.setPokeMuteRemote(circleId, scope, 1).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun voteInPoll(pollId: String, optionIndex: Int) {
        _state.update { s ->
            s.copy(
                polls = s.polls.map { p ->
                    if (p.id == pollId) p.copy(votesByUser = p.votesByUser + (s.currentUser.id to optionIndex)) else p
                }
            )
        }
        launchRemoteSync {
            supabaseClient.votePollRemote(pollId, optionIndex).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun postDebateComment(stance: String, body: String) {
        if (body.isBlank()) return
        val threadId = _state.value.activeDebateThreadId ?: "66666666-6666-6666-6666-666666666601"
        _state.update { s ->
            val comment = DebateComment(
                id = UUID.randomUUID().toString(),
                authorName = s.currentUser.name,
                stance = stance,
                body = body.trim()
            )
            s.copy(debateComments = listOf(comment) + s.debateComments)
        }
        launchRemoteSync {
            supabaseClient.postDebateCommentRemote(threadId, stance, body).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    // Section 5: 6-Stage Chapter State Machine Actions
    fun startChapterReading(chapter: ChapterItem, targetDays: Int) {
        val circleId = _state.value.activeCircleId ?: _state.value.circles.firstOrNull()?.id.orEmpty()
        val dailyPages = SparcDomainEngine.calculateDailyPageTarget(chapter.totalPages, targetDays)
        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: ChapterProgressState(
                id = UUID.randomUUID().toString(),
                circleId = circleId,
                userId = s.currentUser.id,
                chapterNo = chapter.chapterNo
            )
            val updated = existing.copy(
                stage = ProgressStage.READING_STARTED,
                targetDays = targetDays,
                dailyTargetPages = dailyPages,
                expectedCompletionDaysFromToday = targetDays
            )
            s.copy(
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to updated),
                memberStageByUserId = s.memberStageByUserId + (s.currentUser.id to updated.stage),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Reading started! $dailyPages pages/day finishes in $targetDays days."
                } else {
                    "পড়া শুরু হয়েছে! প্রতিদিন $dailyPages পৃষ্ঠা পড়লে $targetDays দিনে শেষ হবে।"
                }
            )
        }
        if (circleId.isNotBlank()) {
            launchRemoteSync {
                supabaseClient.upsertChapterStageRemote(
                    circleId = circleId,
                    chapterId = chapter.id,
                    chapterNo = chapter.chapterNo,
                    statusLabel = "Reading Started",
                    dailyPages = dailyPages,
                    targetDays = targetDays
                ).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    fun modifyExpectedDateOnce(chapterNo: Int, newDaysFromToday: Int) {
        _state.update { s ->
            val existing = s.myChapterProgress[chapterNo] ?: return@update s
            if (!SparcDomainEngine.canModifyExpectedDate(existing)) {
                return@update s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "Expected completion date can only be modified once."
                    } else {
                        "সম্ভাব্য শেষের তারিখ সর্বোচ্চ একবারই পরিবর্তন করা যায়।"
                    }
                )
            }
            val updated = existing.copy(
                expectedCompletionDaysFromToday = newDaysFromToday,
                dateModifiedCount = existing.dateModifiedCount + 1
            )
            s.copy(
                myChapterProgress = s.myChapterProgress + (chapterNo to updated),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Expected completion date updated (1/1 change used)."
                } else {
                    "সম্ভাব্য শেষের তারিখ আপডেট করা হয়েছে (১/১ পরিবর্তন ব্যবহৃত)।"
                }
            )
        }
    }

    fun toggleChapterSection(chapter: ChapterItem, sectionId: String) {
        val circleId = _state.value.activeCircleId ?: _state.value.circles.firstOrNull()?.id.orEmpty()
        var nextSections: Set<String> = emptySet()
        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: ChapterProgressState(
                id = UUID.randomUUID().toString(),
                circleId = circleId,
                userId = s.currentUser.id,
                chapterNo = chapter.chapterNo
            )
            val nextSet = if (sectionId in existing.checkedSectionIds) {
                existing.checkedSectionIds - sectionId
            } else {
                existing.checkedSectionIds + sectionId
            }
            nextSections = nextSet
            val nextStage = if (existing.stage.step < ProgressStage.READING_IN_PROGRESS.step && nextSet.isNotEmpty()) {
                ProgressStage.READING_IN_PROGRESS
            } else existing.stage

            val updated = existing.copy(checkedSectionIds = nextSet, stage = nextStage)
            s.copy(
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to updated),
                memberStageByUserId = s.memberStageByUserId + (s.currentUser.id to updated.stage)
            )
        }
        if (circleId.isNotBlank()) {
            launchRemoteSync {
                supabaseClient.upsertChapterStageRemote(
                    circleId = circleId,
                    chapterId = chapter.id,
                    chapterNo = chapter.chapterNo,
                    statusLabel = "Reading in Progress",
                    completedSections = nextSections
                ).getOrThrow()
            }
        }
    }

    fun declareReadingCompleted(chapter: ChapterItem) {
        val circleId = _state.value.activeCircleId ?: _state.value.circles.firstOrNull()?.id.orEmpty()
        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: ChapterProgressState(
                id = UUID.randomUUID().toString(),
                circleId = circleId,
                userId = s.currentUser.id,
                chapterNo = chapter.chapterNo
            )
            val updated = existing.copy(stage = ProgressStage.READING_COMPLETED)
            s.copy(
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to updated),
                memberStageByUserId = s.memberStageByUserId + (s.currentUser.id to updated.stage),
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Congratulations! Chapter exercises are now unlocked."
                } else {
                    "অভিনন্দন! অনুশীলনী (Exercises) এখন আনলক হয়েছে।"
                }
            )
        }
        if (circleId.isNotBlank()) {
            launchRemoteSync {
                supabaseClient.upsertChapterStageRemote(
                    circleId = circleId,
                    chapterId = chapter.id,
                    chapterNo = chapter.chapterNo,
                    statusLabel = "Reading Completed"
                ).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    suspend fun checkQuestionInstant(
        chapter: ChapterItem,
        question: AssessmentQuestion,
        answer: String
    ): InstantQuestionCheckOutcome {
        val currentVal = _state.value
        val myProg = currentVal.myChapterProgress[chapter.chapterNo]
        val hasSubmittedChapter = myProg != null && myProg.stage.step >= ProgressStage.EXERCISES_SUBMITTED.step
        if (!currentVal.currentUser.role.isMentorOrAdmin && (!hasSubmittedChapter || !chapter.isAnswerReleased())) {
            return InstantQuestionCheckOutcome(locked = true)
        }
        val remote = supabaseClient.checkSingleQuestionInstantRemote(question.id, answer).getOrNull()
        if (remote != null) return remote

        if (!question.isAutoScored) {
            return InstantQuestionCheckOutcome(
                locked = false,
                isAutoScored = false,
                isCorrect = true,
                awardedMarks = null,
                maxMarks = question.maxMarks,
                correctAnswer = "",
                explanationBn = question.explanationBn,
                explanationEn = question.explanationEn,
                modelPoints = question.supervisorModelPoints
            )
        }
        val singleAwarded = SparcDomainEngine.gradeAutoQuestions(
            listOf(question),
            mapOf(question.id to answer)
        ).autoScore
        return InstantQuestionCheckOutcome(
            locked = false,
            isAutoScored = true,
            isCorrect = singleAwarded >= question.maxMarks.coerceAtLeast(1),
            awardedMarks = singleAwarded,
            maxMarks = question.maxMarks,
            correctAnswer = question.lockedCorrectAnswer.orEmpty(),
            explanationBn = question.explanationBn,
            explanationEn = question.explanationEn,
            modelPoints = question.supervisorModelPoints
        )
    }

    fun submitSingleQuestionAnswer(
        chapter: ChapterItem,
        question: AssessmentQuestion,
        answer: String
    ) {
        val cleanAnswer = answer.trim()
        if (cleanAnswer.isBlank()) return
        val currentVal = _state.value
        val circleId = currentVal.circles.find { it.id == currentVal.activeCircleId && it.bookId == chapter.bookId }?.id
            ?: currentVal.circles.find { it.bookId == chapter.bookId && currentVal.currentUser.id in it.memberIds }?.id
            ?: currentVal.circles.find { it.bookId == chapter.bookId }?.id
            ?: currentVal.activeCircleId
            ?: currentVal.circles.firstOrNull()?.id.orEmpty()

        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: ChapterProgressState(
                id = UUID.randomUUID().toString(),
                circleId = circleId,
                userId = s.currentUser.id,
                chapterNo = chapter.chapterNo
            )
            val nextStage = if (existing.stage == ProgressStage.NOT_STARTED) {
                ProgressStage.READING_IN_PROGRESS
            } else {
                existing.stage
            }
            val updated = existing.copy(
                stage = nextStage,
                submittedAnswers = existing.submittedAnswers + (question.id to cleanAnswer)
            )
            s.copy(
                activeCircleId = circleId.ifBlank { s.activeCircleId },
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to updated)
            )
        }

        launchRemoteSync {
            supabaseClient.saveSingleQuestionAnswerRemote(
                circleId = circleId,
                chapterId = chapter.id,
                questionId = question.id,
                answer = cleanAnswer
            ).getOrThrow()
        }
    }

    fun updateChapterQuizSettings(
        chapter: ChapterItem,
        quizMode: QuizReleaseMode,
        publishAnswerNow: Boolean,
        publishAtIso: String? = null,
        timeLimitMinutes: Int = chapter.quizTimeLimitMinutes,
        shuffleOptions: Boolean = chapter.shuffleOptions,
        arcadeEnabled: Boolean = chapter.arcadeEnabled
    ) {
        val nextPublished = if (quizMode == QuizReleaseMode.DELAYED_PUBLISH) publishAnswerNow else true
        _state.update { s ->
            val updatedBooks = s.books.map { bk ->
                if (bk.id != chapter.bookId) bk else {
                    bk.copy(
                        chapters = bk.chapters.map { ch ->
                            if (ch.id != chapter.id) ch else {
                                ch.copy(
                                    quizMode = quizMode,
                                    answerKeyPublished = nextPublished,
                                    quizTimeLimitMinutes = timeLimitMinutes.coerceAtLeast(0),
                                    shuffleOptions = shuffleOptions,
                                    arcadeEnabled = arcadeEnabled
                                )
                            }
                        }
                    )
                }
            }
            s.copy(
                books = updatedBooks,
                statusBannerMessage = when {
                    publishAnswerNow && s.appLanguage == "en" ->
                        "🔓 Answer Key & Results published live for Chapter ${chapter.chapterNo}!"
                    publishAnswerNow ->
                        "🔓 অধ্যায় ${chapter.chapterNo}-এর উত্তরপত্র ও ফলাফল সবার জন্য লাইভ পাবলিশ হয়েছে!"
                    s.appLanguage == "en" ->
                        "✓ Quiz mode updated (${quizMode.labelEn})!"
                    else ->
                        "✓ কুইজ মোড আপডেট হয়েছে (${quizMode.labelBn})!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.setChapterQuizSettingsRemote(
                chapterId = chapter.id,
                quizMode = quizMode,
                answerKeyPublished = nextPublished,
                answerPublishAtIso = publishAtIso,
                timeLimitMinutes = timeLimitMinutes,
                shuffleOptions = shuffleOptions,
                arcadeEnabled = arcadeEnabled
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    suspend fun loadArcadeDeck(chapter: ChapterItem): ArcadePracticeDeck {
        if (!chapter.isAnswerReleased()) {
            return ArcadePracticeDeck(
                lockedForExam = true,
                arcadeEnabled = chapter.arcadeEnabled,
                flashNotes = chapter.flashNotes,
                questions = emptyList()
            )
        }
        val remote = supabaseClient.fetchArcadePracticeDeckRemote(chapter.id).getOrNull()
        if (remote != null) return remote

        val fallbackQs = chapter.questions.filter { it.isAutoScored && !it.lockedCorrectAnswer.isNullOrBlank() }.map { q ->
            ArcadePracticeQuestion(
                id = q.id,
                questionNo = q.questionNo,
                sectionCode = q.sectionCode,
                category = q.categoryLabel.lowercase(),
                maxMarks = q.maxMarks,
                promptBn = q.promptBn,
                promptEn = q.promptEn,
                bookPageRef = q.bookPageRef,
                options = q.options,
                correctAnswer = q.lockedCorrectAnswer.orEmpty(),
                explanationBn = q.explanationBn
            )
        }
        return ArcadePracticeDeck(
            lockedForExam = false,
            arcadeEnabled = chapter.arcadeEnabled,
            flashNotes = chapter.flashNotes,
            questions = fallbackQs
        )
    }

    fun completeGamifiedPracticeRun(
        chapter: ChapterItem,
        circleId: String?,
        mode: GamificationMode,
        correctCount: Int,
        totalQuestions: Int,
        maxCombo: Int,
        heartsLeft: Int,
        durationSec: Int
    ) {
        val localXp = (correctCount * 5 + (maxCombo - 1).coerceAtLeast(0) * 3 +
            if (mode == GamificationMode.SURVIVAL && heartsLeft >= 3 && correctCount >= 3) 25 else 0)
            .coerceIn(5, 80)

        _state.update { s ->
            val runItem = GamifiedRunItem(
                id = UUID.randomUUID().toString(),
                userId = s.currentUser.id,
                userName = s.currentUser.name,
                circleId = circleId.orEmpty(),
                chapterId = chapter.id,
                mode = mode.sqlValue,
                correctCount = correctCount,
                totalQuestions = totalQuestions,
                maxCombo = maxCombo,
                heartsLeft = heartsLeft,
                durationSeconds = durationSec,
                xpAwarded = localXp
            )
            s.copy(
                currentUser = s.currentUser.copy(gamificationPoints = s.currentUser.gamificationPoints + localXp),
                gamifiedRuns = listOf(runItem) + s.gamifiedRuns,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "🎉 ${mode.labelEn} complete! +$localXp XP earned!"
                } else {
                    "🎉 ${mode.labelBn} সম্পন্ন! +$localXp XP অর্জিত হয়েছে!"
                }
            )
        }

        launchRemoteSync {
            val res = supabaseClient.completeGamifiedPracticeRemote(
                chapterId = chapter.id,
                circleId = circleId,
                mode = mode.sqlValue,
                correctCount = correctCount,
                totalQuestions = totalQuestions,
                maxCombo = maxCombo,
                heartsLeft = heartsLeft,
                durationSeconds = durationSec
            ).getOrThrow()
            val badge = res["unlocked_badge"]?.jsonPrimitive?.contentOrNull
            val xp = res["xp_awarded"]?.jsonPrimitive?.intOrNull ?: localXp
            if (!badge.isNullOrBlank()) {
                _state.update { st ->
                    st.copy(
                        statusBannerMessage = if (st.appLanguage == "en") {
                            "🏅 New Badge Unlocked: $badge (+$xp XP)!"
                        } else {
                            "🏅 নতুন ব্যাজ আনলক হয়েছে: $badge (+$xp XP)!"
                        }
                    )
                }
            }
            syncFromSupabaseNow(silent = true)
        }
    }

    fun sendPeerQuizDuel(
        chapter: ChapterItem,
        opponent: UserProfile,
        circleId: String?,
        questionIds: List<String>,
        score: Int,
        timeSec: Int,
        totalQuestions: Int
    ) {
        _state.update { s ->
            val duel = QuizDuelItem(
                id = UUID.randomUUID().toString(),
                circleId = circleId.orEmpty(),
                chapterId = chapter.id,
                challengerId = s.currentUser.id,
                challengerName = s.currentUser.name,
                opponentId = opponent.id,
                opponentName = opponent.name,
                questionIds = questionIds,
                challengerScore = score,
                challengerTimeSec = timeSec,
                totalQuestions = totalQuestions,
                status = "pending"
            )
            s.copy(
                currentUser = s.currentUser.copy(gamificationPoints = s.currentUser.gamificationPoints + 10),
                quizDuels = listOf(duel) + s.quizDuels,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "⚔️ 1v1 Quiz Duel sent to ${opponent.name} (+10 XP)!"
                } else {
                    "⚔️ ${opponent.name}-কে ১v১ কুইজ ডুয়েল চ্যালেঞ্জ পাঠানো হয়েছে (+১০ XP)!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.createQuizDuelRemote(
                chapterId = chapter.id,
                opponentId = opponent.id,
                circleId = circleId,
                questionIds = questionIds,
                challengerScore = score,
                challengerTimeSec = timeSec,
                totalQuestions = totalQuestions
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun respondPeerQuizDuel(
        duel: QuizDuelItem,
        score: Int,
        timeSec: Int
    ) {
        val myUid = _state.value.currentUser.id
        val wonLocal = score > duel.challengerScore || (score == duel.challengerScore && timeSec < duel.challengerTimeSec)
        val xpLocal = if (wonLocal) 35 else 15

        _state.update { s ->
            val updatedDuels = s.quizDuels.map { d ->
                if (d.id != duel.id) d else d.copy(
                    opponentScore = score,
                    opponentTimeSec = timeSec,
                    status = "completed",
                    winnerId = if (wonLocal) myUid else duel.challengerId
                )
            }
            s.copy(
                currentUser = s.currentUser.copy(gamificationPoints = s.currentUser.gamificationPoints + xpLocal),
                quizDuels = updatedDuels,
                statusBannerMessage = if (wonLocal) {
                    if (s.appLanguage == "en") "👑 Duel Champion! You beat ${duel.challengerName} (+35 XP)!"
                    else "👑 ডুয়েল চ্যাম্পিয়ন! আপনি ${duel.challengerName}-কে হারিয়ে জয়ী হয়েছেন (+৩৫ XP)!"
                } else {
                    if (s.appLanguage == "en") "⚔️ Duel completed (+15 XP)!"
                    else "⚔️ ডুয়েল সম্পন্ন হয়েছে (+১৫ XP)!"
                }
            )
        }

        launchRemoteSync {
            supabaseClient.submitQuizDuelResponseRemote(
                duelId = duel.id,
                score = score,
                timeSec = timeSec
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun submitExercises(
        chapter: ChapterItem,
        answers: Map<String, String>,
        isReattempt: Boolean = false
    ) {
        val currentVal = _state.value
        val circleId = currentVal.circles.find { it.id == currentVal.activeCircleId && it.bookId == chapter.bookId }?.id
            ?: currentVal.circles.find { it.bookId == chapter.bookId && currentVal.currentUser.id in it.memberIds }?.id
            ?: currentVal.circles.find { it.bookId == chapter.bookId }?.id
            ?: currentVal.activeCircleId
            ?: currentVal.circles.firstOrNull()?.id.orEmpty()

        val releasedNow = chapter.isAnswerReleased()
        var proceedRemote = true
        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: ChapterProgressState(
                id = UUID.randomUUID().toString(),
                circleId = circleId,
                userId = s.currentUser.id,
                chapterNo = chapter.chapterNo
            )
            if (isReattempt && !SparcDomainEngine.canUseAutoScoreReattempt(existing)) {
                proceedRemote = false
                return@update s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "A single auto-scored reattempt is allowed."
                    } else {
                        "অটো-স্কোরড অংশে শুধুমাত্র ১ বার রি-অ্যাটেম্পট করা যাবে।"
                    }
                )
            }
            val autoOutcome = SparcDomainEngine.gradeAutoQuestions(chapter.questions, answers)
            val perQMarks = if (releasedNow) {
                chapter.questions.filter { it.isAutoScored }.associate { q ->
                    q.id to SparcDomainEngine.gradeAutoQuestions(listOf(q), mapOf(q.id to answers[q.id].orEmpty())).autoScore
                }
            } else existing.awardedMarksByQuestion
            val exactAuto = autoOutcome.autoScore
            val baseUpdated = existing.copy(
                stage = if (existing.stage == ProgressStage.LEARNING_VERIFIED) ProgressStage.LEARNING_VERIFIED else ProgressStage.EXERCISES_SUBMITTED,
                submittedAnswers = answers,
                awardedMarksByQuestion = perQMarks,
                firstAutoScore = existing.firstAutoScore ?: exactAuto,
                autoScore = exactAuto,
                hoursSinceFirstSubmission = if (isReattempt) existing.hoursSinceFirstSubmission else 48,
                reattemptUsed = if (isReattempt) true else existing.reattemptUsed,
                supervisorScore = existing.supervisorScore,
                genuinenessPassed = autoOutcome.genuinenessPassed
            )
            val evaluated = SparcDomainEngine.evaluateProgressVerification(baseUpdated, chapter.type)
            s.copy(
                activeCircleId = circleId.ifBlank { s.activeCircleId },
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to evaluated),
                memberStageByUserId = s.memberStageByUserId + (s.currentUser.id to evaluated.stage),
                statusBannerMessage = when {
                    isReattempt && s.appLanguage == "en" -> "✓ Reattempt saved!"
                    isReattempt -> "✓ পুনঃচেষ্টা সফলভাবে সংরক্ষিত হয়েছে!"
                    !releasedNow && s.appLanguage == "en" ->
                        "✓ Answers safely locked & submitted! Results will unlock when published."
                    !releasedNow ->
                        "✓ আপনার উত্তরপত্র নিরাপদে সার্ভারে জমা হয়েছে! নির্ধারিত সময়ে উত্তরপত্র ও ফলাফল প্রকাশিত হবে।"
                    s.appLanguage == "en" -> "✓ Exercises submitted! Answer Key & Scorecard unlocked."
                    else -> "✓ অনুশীলনী জমা হয়েছে! উত্তরপত্র (Answer Key) ও স্কোরকার্ড আনলক হয়েছে।"
                }
            )
        }
        if (proceedRemote && circleId.isNotBlank()) {
            launchRemoteSync {
                val progId = supabaseClient.upsertChapterStageRemote(
                    circleId = circleId,
                    chapterId = chapter.id,
                    chapterNo = chapter.chapterNo,
                    statusLabel = "Reading Completed"
                ).getOrThrow()
                if (progId.isNotBlank()) {
                    supabaseClient.submitExercisesRemote(progId, answers, isReattempt).getOrThrow()
                    // Re-sync pulls the newly RLS-unlocked chapter_answer_keys from PostgreSQL!
                    syncFromSupabaseNow(silent = true)
                }
            }
        }
    }

    fun submitSelfRatings(chapter: ChapterItem, ratings: List<Int>) {
        var progId = ""
        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: return@update s
            progId = existing.id
            val evaluated = SparcDomainEngine.evaluateProgressVerification(
                existing.copy(selfRatings = ratings),
                chapter.type
            )
            s.copy(
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to evaluated),
                memberStageByUserId = s.memberStageByUserId + (s.currentUser.id to evaluated.stage),
                statusBannerMessage = when {
                    evaluated.stage == ProgressStage.LEARNING_VERIFIED && s.appLanguage == "en" ->
                        "🎉 Learning Verified! Next chapter & shareable card unlocked!"
                    evaluated.stage == ProgressStage.LEARNING_VERIFIED ->
                        "🎉 Learning Verified! পরবর্তী অধ্যায় ও শেয়ারেবল সোশ্যাল কার্ড আনলক হয়েছে!"
                    s.appLanguage == "en" ->
                        "Self-rating saved. Complete the writing task to reach Learning Verified."
                    else ->
                        "আত্মমূল্যায়ন সংরক্ষিত হয়েছে। Learning Verified হতে রাইটিং টাস্ক সম্পন্ন করুন।"
                }
            )
        }
        launchRemoteSync {
            if (progId.isNotBlank()) {
                supabaseClient.updateSelfRatingsRemote(progId, ratings).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    fun uploadSessionSlide(sessionId: String, fileName: String) {
        _state.update { s ->
            s.copy(
                sessions = s.sessions.map {
                    if (it.id == sessionId) it.copy(slideUploaded = true, slideFileName = fileName) else it
                },
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Slides ($fileName) attached!"
                } else {
                    "স্লাইড ($fileName) সফলভাবে যুক্ত হয়েছে!"
                }
            )
        }
        launchRemoteSync {
            supabaseClient.uploadSessionSlideRemote(sessionId, fileName).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun evaluateCircleChapterProgression(circleId: String, forceUnlock: Boolean = false) {
        launchRemoteSync {
            val newCh = supabaseClient.evaluateCircleChapterProgressionRemote(circleId, forceUnlock).getOrThrow()
            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(
                    statusBannerMessage = msg(
                        "🔓 ব্যাচের বর্তমান অধ্যায়: অধ্যায় $newCh!",
                        "🔓 Study Batch active chapter updated to Chapter $newCh!"
                    )
                )
            }
        }
    }

    fun manageCircleRole(
        circleId: String,
        action: String,
        targetUserId: String,
        chapterNo: Int? = null,
        secondaryUserId: String? = null,
        platformRole: String? = null
    ) {
        launchRemoteSync {
            supabaseClient.manageCircleRolesRemote(
                circleId = circleId,
                action = action,
                targetUserId = targetUserId,
                chapterNo = chapterNo,
                secondaryUserId = secondaryUserId,
                platformRole = platformRole
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(
                    statusBannerMessage = msg(
                        "🎭 ব্যাচের দায়িত্ব ও রোল আপডেট হয়েছে!",
                        "🎭 Batch role updated successfully!"
                    )
                )
            }
        }
    }

    fun upsertLiveSessionSlide(
        circleId: String,
        chapterNo: Int,
        slideUrl: String?,
        presenterUserId: String?,
        title: String? = null
    ) {
        if (!slideUrl.isNullOrBlank()) {
            val cleanUrl = slideUrl.trim()
            val derivedName = title?.trim()?.takeIf { it.isNotBlank() }
                ?: cleanUrl.substringAfterLast('/').takeIf { it.isNotBlank() }
                ?: "Chapter_${chapterNo}_Slides.pdf"
            _state.update { s ->
                val localFile = LiveSessionFileItem(
                    id = "lsf-${UUID.randomUUID().toString().take(8)}",
                    circleId = circleId,
                    chapterNo = chapterNo,
                    uploaderId = s.currentUser.id,
                    uploaderName = s.currentUser.name,
                    fileName = derivedName,
                    fileUrl = cleanUrl,
                    fileType = if (cleanUrl.endsWith(".pdf", ignoreCase = true)) "pdf" else "link"
                )
                s.copy(liveSessionFiles = listOf(localFile) + s.liveSessionFiles)
            }
        }
        launchRemoteSync {
            supabaseClient.upsertLiveSessionSlideRemote(
                circleId = circleId,
                chapterNo = chapterNo,
                slideUrl = slideUrl,
                presenterUserId = presenterUserId,
                title = title
            ).getOrThrow()
            if (!slideUrl.isNullOrBlank()) {
                val cleanUrl = slideUrl.trim()
                val derivedName = title?.trim()?.takeIf { it.isNotBlank() }
                    ?: cleanUrl.substringAfterLast('/').takeIf { it.isNotBlank() }
                    ?: "Chapter_${chapterNo}_Slides.pdf"
                runCatching {
                    supabaseClient.addLiveSessionPdfRemote(
                        circleId = circleId,
                        chapterNo = chapterNo,
                        fileName = derivedName,
                        fileUrl = cleanUrl,
                        fileType = if (cleanUrl.endsWith(".pdf", ignoreCase = true)) "pdf" else "link"
                    )
                }
            }
            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(
                    statusBannerMessage = msg(
                        "✓ লাইভ সেশনের স্লাইড ও উপস্থাপক সংরক্ষিত হয়েছে!",
                        "✓ Live session slides & presenter saved!"
                    )
                )
            }
        }
    }

    fun uploadSessionSlidePdfAndSave(
        circleId: String,
        chapterNo: Int,
        fileName: String,
        bytes: ByteArray,
        presenterUserId: String? = null
    ) {
        _state.update { s ->
            val localFile = LiveSessionFileItem(
                id = "lsf-local-${UUID.randomUUID().toString().take(8)}",
                circleId = circleId,
                chapterNo = chapterNo,
                uploaderId = s.currentUser.id,
                uploaderName = s.currentUser.name,
                fileName = fileName,
                fileUrl = "",
                fileType = "pdf"
            )
            s.copy(
                liveSessionFiles = listOf(localFile) + s.liveSessionFiles,
                statusBannerMessage = msg(
                    "📤 সেশন পিডিএফ ($fileName) আপলোড হচ্ছে…",
                    "📤 Uploading session PDF ($fileName)…"
                )
            )
        }
        launchRemoteSync {
            val clean = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val path = "session-slides/$circleId/ch${chapterNo}_${System.currentTimeMillis()}_$clean"
            val publicUrl = supabaseClient.uploadBytesToSupabaseStorage(
                bucket = "sparc-books",
                objectPath = path,
                bytes = bytes,
                contentType = "application/pdf"
            ).getOrThrow()
            runCatching {
                supabaseClient.addLiveSessionPdfRemote(
                    circleId = circleId,
                    chapterNo = chapterNo,
                    fileName = fileName,
                    fileUrl = publicUrl,
                    fileType = "pdf"
                ).getOrThrow()
            }.onFailure {
                supabaseClient.upsertLiveSessionSlideRemote(
                    circleId = circleId,
                    chapterNo = chapterNo,
                    slideUrl = publicUrl,
                    presenterUserId = presenterUserId,
                    title = null
                ).getOrThrow()
            }
            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(
                    statusBannerMessage = msg(
                        "✓ PDF ($fileName) লাইভ সেশনে যুক্ত হয়েছে!",
                        "✓ PDF ($fileName) uploaded to Live Session!"
                    )
                )
            }
        }
    }

    fun deleteLiveSessionPdf(fileId: String) {
        _state.update { s ->
            s.copy(
                liveSessionFiles = s.liveSessionFiles.filterNot { it.id == fileId },
                statusBannerMessage = msg("🗑️ সেশন ফাইল সরানো হয়েছে।", "🗑️ Session PDF removed.")
            )
        }
        launchRemoteSync {
            supabaseClient.deleteLiveSessionPdfRemote(fileId).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun sendFacilitatorPushAlarm(
        circleId: String?,
        title: String,
        message: String,
        isAlarm: Boolean = true,
        scheduledForIso: String? = null,
        actionUrl: String = ""
    ) {
        val cleanTitle = title.trim().ifBlank {
            if (isAlarm) "⏰ Study Batch Alarm" else "🔔 Study Batch Alert"
        }
        val cleanBody = message.trim()
        if (cleanBody.isBlank()) return

        val localItem = FacilitatorAlarmItem(
            id = "alarm-${UUID.randomUUID().toString().take(8)}",
            circleId = circleId,
            senderId = _state.value.currentUser.id,
            senderName = _state.value.currentUser.name,
            title = cleanTitle,
            message = cleanBody,
            isAlarm = isAlarm,
            scheduledFor = scheduledForIso,
            actionUrl = actionUrl
        )
        _state.update { s ->
            s.copy(
                facilitatorAlarms = listOf(localItem) + s.facilitatorAlarms,
                statusBannerMessage = if (isAlarm) {
                    msg("⏰ ব্যাচের সকল সদস্যের ফোনে পুশ অ্যালার্ম পাঠানো হয়েছে!", "⏰ Ringing Push Alarm sent to all batch members!")
                } else {
                    msg("🔔 ব্যাচের সকল সদস্যের কাছে পুশ নোটিফিকেশন পাঠানো হয়েছে!", "🔔 Push Notification sent to all batch members!")
                }
            )
        }
        launchRemoteSync {
            supabaseClient.sendFacilitatorPushAlarmRemote(
                circleId = circleId,
                title = cleanTitle,
                message = cleanBody,
                isAlarm = isAlarm,
                scheduledForIso = scheduledForIso,
                actionUrl = actionUrl
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun dismissActiveRingingAlarm() {
        _state.update { it.copy(activeRingingAlarm = null) }
    }

    fun updatePersonalStudyAlarm(config: PersonalStudyAlarmConfig) {
        onPersistPersonalAlarm(config)
        _state.update { s ->
            val timeStr = "%02d:%02d".format(config.hour.coerceIn(0, 23), config.minute.coerceIn(0, 59))
            s.copy(
                personalAlarm = config,
                statusBannerMessage = if (config.enabled) {
                    msg("⏰ ব্যক্তিগত স্টাডি অ্যালার্ম প্রতিদিন $timeStr-এ সেট করা হয়েছে!", "⏰ Personal Study Alarm set for $timeStr daily!")
                } else {
                    msg("🔕 ব্যক্তিগত স্টাডি অ্যালার্ম বন্ধ করা হয়েছে।", "🔕 Personal Study Alarm turned off.")
                }
            )
        }
    }

    fun uploadBookCoverAndSave(bookId: String, fileName: String, bytes: ByteArray, mimeType: String = "image/jpeg") {
        _state.update { s ->
            s.copy(statusBannerMessage = msg("🖼️ বইয়ের কভার ছবি আপলোড হচ্ছে…", "🖼️ Uploading book cover image…"))
        }
        launchRemoteSync {
            val clean = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val path = "covers/${bookId}_${System.currentTimeMillis()}_$clean"
            val publicUrl = supabaseClient.uploadBytesToSupabaseStorage(
                bucket = "sparc-books",
                objectPath = path,
                bytes = bytes,
                contentType = mimeType
            ).getOrThrow()
            supabaseClient.updateBookCoverRemote(bookId = bookId, coverUrl = publicUrl).getOrThrow()
            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(statusBannerMessage = msg("✓ বইয়ের কভার ছবি সংরক্ষিত হয়েছে!", "✓ Book cover image updated!"))
            }
        }
    }

    fun postCircleDiscussion(
        circleId: String,
        chapterNo: Int,
        body: String,
        category: String = "general",
        pageRef: Int? = null,
        parentId: String? = null
    ) {
        val clean = body.trim()
        if (clean.length < 2) return
        launchRemoteSync {
            supabaseClient.postCircleDiscussionRemote(
                circleId = circleId,
                chapterNo = chapterNo,
                body = clean,
                category = category,
                pageRef = pageRef,
                parentId = parentId
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(
                    statusBannerMessage = msg(
                        "💬 আলোচনায় আপনার মতামত যুক্ত হয়েছে!",
                        "💬 Discussion post published!"
                    )
                )
            }
        }
    }

    fun toggleDiscussionAction(postId: String, action: String) {
        launchRemoteSync {
            supabaseClient.toggleDiscussionPinOrUpvoteRemote(postId, action).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    // Section 6.1: Chapter Writing Task + AI Writing Assistant
    suspend fun analyzeWritingWithAi(chapter: ChapterItem, draft: String) {
        val lang = _state.value.appLanguage
        val feedback = supabaseClient.requestAiWritingFeedback(
            chapterNo = chapter.chapterNo,
            prompt = chapter.writingTaskPrompt,
            content = draft,
            minWords = chapter.minWords,
            maxWords = chapter.maxWords,
            language = lang
        ).getOrElse {
            SparcDomainEngine.generateLocalAiWritingFeedback(draft, chapter.minWords, chapter.maxWords)
        }
        _state.update { it.copy(lastAiFeedback = feedback) }
    }

    fun submitChapterWritingTask(chapter: ChapterItem, content: String, submissionUrl: String = "") {
        val wordCount = content.trim().split(Regex("\\s+")).count { it.isNotBlank() }
        val hasValidUrl = submissionUrl.trim().startsWith("http://") || submissionUrl.trim().startsWith("https://")
        if (wordCount < 15 && !hasValidUrl) {
            _state.update {
                it.copy(
                    statusBannerMessage = if (it.appLanguage == "en") {
                        "Please write at least 15 words or attach a Google Drive link."
                    } else {
                        "অনুগ্রহ করে অনুচ্ছেদ লিখুন অথবা বৈধ Google Drive লিংক যুক্ত করুন।"
                    }
                )
            }
            return
        }
        val circleId = _state.value.activeCircleId ?: _state.value.circles.firstOrNull()?.id.orEmpty()
        val lang = _state.value.appLanguage
        _state.update { s ->
            val existing = s.myChapterProgress[chapter.chapterNo] ?: ChapterProgressState(
                id = UUID.randomUUID().toString(),
                circleId = circleId,
                userId = s.currentUser.id,
                chapterNo = chapter.chapterNo
            )
            val updatedBase = existing.copy(
                writingSubmitted = true,
                writingContent = content.trim(),
                writingSubmissionUrl = submissionUrl.trim()
            )
            val evaluated = SparcDomainEngine.evaluateProgressVerification(updatedBase, chapter.type)
            val newBadges = if ("Research Proposal Writer" !in s.currentUser.earnedBadges) {
                s.currentUser.earnedBadges + "Research Proposal Writer"
            } else s.currentUser.earnedBadges

            s.copy(
                myChapterProgress = s.myChapterProgress + (chapter.chapterNo to evaluated),
                memberStageByUserId = s.memberStageByUserId + (s.currentUser.id to evaluated.stage),
                currentUser = s.currentUser.copy(
                    gamificationPoints = s.currentUser.gamificationPoints + 30,
                    earnedBadges = newBadges
                ),
                statusBannerMessage = when {
                    evaluated.stage == ProgressStage.LEARNING_VERIFIED && s.appLanguage == "en" ->
                        "Writing task submitted & chapter promoted to Learning Verified!"
                    evaluated.stage == ProgressStage.LEARNING_VERIFIED ->
                        "রাইটিং টাস্ক জমা হয়েছে এবং অধ্যায়টি 'Learning Verified' হিসেবে উন্নীত হয়েছে!"
                    s.appLanguage == "en" ->
                        "Writing / practical task saved (+30 points)!"
                    else ->
                        "রাইটিং / প্র্যাকটিক্যাল টাস্ক সংরক্ষিত হয়েছে (+৩০ পয়েন্ট)!"
                }
            )
        }
        if (circleId.isNotBlank()) {
            launchRemoteSync {
                supabaseClient.submitWritingTaskRemote(circleId, chapter.chapterNo, content, lang, submissionUrl).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    // Section 6.3: Paid Supervision Wallet Settlement
    fun paySupervisionViaWallet(dealId: String) {
        var proceed = false
        _state.update { s ->
            val deal = s.supervisionDeals.find { it.id == dealId } ?: return@update s
            if (deal.isPaidViaWallet) return@update s
            if (s.currentUser.walletBalanceBdt < deal.agreedFeeBdt) {
                return@update s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "Insufficient wallet balance (requires ৳${deal.agreedFeeBdt.toInt()}). Please top up."
                    } else {
                        "ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (প্রয়োজন ৳${deal.agreedFeeBdt.toInt()})। ওয়ালেট টপ-আপ করুন।"
                    }
                )
            }
            proceed = true
            val tx = WalletTransactionItem(
                id = UUID.randomUUID().toString(),
                method = PaymentMethod.SSLCOMMERZ,
                amountBdt = -deal.agreedFeeBdt,
                status = "Verified",
                reference = "SUP-${deal.id.take(6).uppercase()}",
                description = if (s.appLanguage == "en") "Paid Supervision (${deal.agreedSessions} sessions)" else "পেইড সুপারভিশন ফি (${deal.agreedSessions} সেশন)"
            )
            s.copy(
                currentUser = s.currentUser.copy(
                    walletBalanceBdt = s.currentUser.walletBalanceBdt - deal.agreedFeeBdt
                ),
                supervisionDeals = s.supervisionDeals.map {
                    if (it.id == dealId) it.copy(isPaidViaWallet = true) else it
                },
                walletHistory = listOf(tx) + s.walletHistory,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "Supervision agreement settled via wallet!"
                } else {
                    "পেইড সুপারভিশন চুক্তি চূড়ান্ত এবং ওয়ালেট থেকে পরিশোধ সম্পন্ন!"
                }
            )
        }
        if (proceed) {
            launchRemoteSync {
                supabaseClient.paySupervisionRemote(dealId).getOrThrow()
                syncFromSupabaseNow(silent = true)
            }
        }
    }

    // Section 3.1 - 3.4: Upload Real Book PDF & Bangla MP3 Audio Summary to Supabase Storage
    suspend fun uploadBookPdfAndAudio(
        targetBook: BookItem?,
        isNewBook: Boolean,
        newTitle: String,
        newAuthor: String,
        newPriceBdt: Double,
        chapterNo: Int = 1,
        pdfBytes: ByteArray?,
        pdfFileName: String?,
        audioBytes: ByteArray?,
        audioFileName: String?,
        sourceAttribution: String = "",
        permissionDeclared: Boolean = true,
        exerciseTemplateRaw: String? = null,
        directTextContent: String = "",
        contentMode: String = "pdf",
        subtitleRaw: String = ""
    ): Result<Unit> {
        if (!_state.value.currentUser.role.isMentorOrAdmin) {
            return Result.failure(
                IllegalAccessException(
                    msg(
                        "শুধুমাত্র অ্যাডমিন বা মেন্টর লাইব্রেরি বই ও টেমপ্লেট আপলোড করতে পারেন।",
                        "Only Mentors or Admins can upload library books and exercise templates."
                    )
                )
            )
        }
        val hasDirectText = directTextContent.isNotBlank() || subtitleRaw.isNotBlank()
        if (pdfBytes == null && audioBytes == null && exerciseTemplateRaw.isNullOrBlank() && !hasDirectText) {
            return Result.failure(
                IllegalArgumentException(
                    msg("অনুগ্রহ করে অন্তত টেক্সট, PDF, অডিও বা অনুশীলনী টেমপ্লেট দিন।", "Please provide chapter text, PDF, audio, or an exercise template.")
                )
            )
        }
        if (isNewBook && newTitle.isBlank()) {
            return Result.failure(
                IllegalArgumentException(
                    msg("নতুন বই বা প্রবন্ধের শিরোনাম লিখুন।", "Please enter the book or paper title.")
                )
            )
        }
        if (isNewBook && !permissionDeclared) {
            return Result.failure(
                IllegalArgumentException(
                    msg("কপিরাইট / ওপেন-অ্যাক্সেস পাঠচক্র সম্মতিতে টিক দিন।", "Please confirm copyright / open-access educational permission.")
                )
            )
        }

        val parsedTemplate = if (!exerciseTemplateRaw.isNullOrBlank()) {
            val parseRes = org.sparc.studycircle.core.domain.ExerciseTemplateParser.parse(exerciseTemplateRaw)
            if (parseRes.isFailure) return Result.failure(parseRes.exceptionOrNull()!!)
            parseRes.getOrNull()
        } else null

        val parsedSub = if (subtitleRaw.isNotBlank()) {
            val subRes = runCatching { org.sparc.studycircle.core.domain.WordSyncEngine.parseSubtitleToWordTimestamps(subtitleRaw) }
            if (subRes.isFailure) return Result.failure(subRes.exceptionOrNull()!!)
            subRes.getOrNull()
        } else null

        if (!supabaseClient.hasAuthenticatedUser && (pdfBytes != null || audioBytes != null || hasDirectText)) {
            return Result.failure(
                IllegalStateException(
                    msg(
                        "সার্ভারে বই/টেক্সট আপলোড করতে আগে নিজের ইমেইল দিয়ে লগইন/সাইন-আপ করুন।",
                        "Please sign in with your email account to publish to the Server."
                    )
                )
            )
        }

        return runCatching {
            val ts = System.currentTimeMillis()
            var uploadedPdfUrl: String? = null
            var uploadedAudioUrl: String? = null

            if (pdfBytes != null && pdfBytes.isNotEmpty()) {
                val safePdf = (pdfFileName ?: "book.pdf")
                    .replace(Regex("[^a-zA-Z0-9._-]"), "_")
                    .let { if (it.endsWith(".pdf", true)) it else "$it.pdf" }
                uploadedPdfUrl = supabaseClient.uploadBytesToSupabaseStorage(
                    bucket = "sparc-books",
                    objectPath = "pdfs/${ts}_$safePdf",
                    bytes = pdfBytes,
                    contentType = "application/pdf"
                ).getOrThrow()
            }

            if (audioBytes != null && audioBytes.isNotEmpty()) {
                val rawName = audioFileName ?: "summary.mp3"
                val safeAudio = rawName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                val mime = when {
                    safeAudio.endsWith(".wav", true) -> "audio/wav"
                    safeAudio.endsWith(".ogg", true) -> "audio/ogg"
                    safeAudio.endsWith(".m4a", true) -> "audio/mp4"
                    else -> "audio/mpeg"
                }
                uploadedAudioUrl = supabaseClient.uploadBytesToSupabaseStorage(
                    bucket = "sparc-audio",
                    objectPath = "summaries/${ts}_$safeAudio",
                    bytes = audioBytes,
                    contentType = mime
                ).getOrThrow()
            }

            val resolvedBookId = if (isNewBook) {
                supabaseClient.publishNewBookWithMediaRemote(
                    title = newTitle.trim(),
                    author = newAuthor.trim().ifBlank { "Guest Researcher" },
                    priceBdt = newPriceBdt,
                    pdfUrl = uploadedPdfUrl ?: "",
                    audioUrl = uploadedAudioUrl,
                    sourceAttribution = sourceAttribution,
                    permissionDeclared = permissionDeclared
                ).getOrThrow()
            } else {
                val book = targetBook ?: _state.value.books.firstOrNull()
                    ?: throw IllegalStateException(msg("আগে একটি নতুন বই যোগ করুন।", "Please create a new book first."))
                if (uploadedPdfUrl != null || uploadedAudioUrl != null) {
                    supabaseClient.attachMediaToBookRemote(
                        bookId = book.id,
                        chapterNo = chapterNo.coerceAtLeast(1),
                        pdfUrl = uploadedPdfUrl,
                        audioUrl = uploadedAudioUrl
                    ).getOrThrow()
                }
                book.id
            }

            if (hasDirectText && resolvedBookId.isNotBlank()) {
                val finalText = parsedSub?.first?.takeIf { it.isNotBlank() } ?: directTextContent.trim()
                val estDurationMs = parsedSub?.second?.lastOrNull()?.e
                    ?: (finalText.split(Regex("\\s+")).count { it.isNotBlank() } * 420L).coerceAtLeast(15_000L)
                val finalCues = parsedSub?.second
                    ?: org.sparc.studycircle.core.domain.WordSyncEngine.buildAutoWordTimeline(finalText, estDurationMs)
                val effectiveMode = when {
                    contentMode in listOf("text", "pdf", "hybrid") -> contentMode
                    uploadedPdfUrl != null -> "hybrid"
                    else -> "text"
                }
                supabaseClient.upsertChapterTextAndSyncRemote(
                    bookId = resolvedBookId,
                    chapterNo = chapterNo.coerceAtLeast(1),
                    contentMode = effectiveMode,
                    fullTextContent = finalText,
                    audioUrl = uploadedAudioUrl,
                    audioDurationSeconds = (estDurationMs / 1000L).toInt().coerceAtLeast(10),
                    wordTimestamps = finalCues
                ).getOrThrow()
            }

            if (parsedTemplate != null && resolvedBookId.isNotBlank()) {
                val adjusted = parsedTemplate.copy(chapterNo = chapterNo.coerceAtLeast(parsedTemplate.chapterNo))
                supabaseClient.importExerciseTemplateRemote(
                    bookId = resolvedBookId,
                    parsed = adjusted,
                    replaceQuestions = isNewBook
                ).getOrThrow()
            }

            syncFromSupabaseNow(silent = true)
            _state.update { s ->
                s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "✓ Book text, word-timestamps & media synced to Server!"
                    } else {
                        "✓ বইয়ের টেক্সট, শব্দে-শব্দে টাইমস্ট্যাম্প ও মিডিয়া সার্ভারে আপলোড হয়েছে!"
                    }
                )
            }
        }
    }

    fun saveChapterDirectText(
        bookId: String,
        chapterNo: Int,
        chapterTitle: String,
        contentMode: String = "text",
        fullTextContent: String,
        subtitleRaw: String = ""
    ) {
        if (!_state.value.currentUser.role.isMentorOrAdmin) {
            _state.update {
                it.copy(
                    statusBannerMessage = msg(
                        "শুধুমাত্র অ্যাডমিন বা মেন্টর অধ্যায়ের টেক্সট এডিট করতে পারেন।",
                        "Only Mentors or Admins can edit chapter text."
                    )
                )
            }
            return
        }
        val safeCh = chapterNo.coerceAtLeast(1)
        val parsedSub = if (subtitleRaw.isNotBlank()) {
            runCatching { org.sparc.studycircle.core.domain.WordSyncEngine.parseSubtitleToWordTimestamps(subtitleRaw) }.getOrNull()
        } else null
        val finalText = parsedSub?.first?.takeIf { it.isNotBlank() } ?: fullTextContent.trim()
        val estDurMs = parsedSub?.second?.lastOrNull()?.e
            ?: (finalText.split(Regex("\\s+")).count { it.isNotBlank() } * 420L).coerceAtLeast(15_000L)
        val finalCues = parsedSub?.second
            ?: org.sparc.studycircle.core.domain.WordSyncEngine.buildAutoWordTimeline(finalText, estDurMs)

        _state.update { s ->
            val updatedBooks = s.books.map { b ->
                if (b.id != bookId) b else {
                    val existing = b.chapters.find { it.chapterNo == safeCh }
                    val nextCh = if (existing != null) {
                        existing.copy(
                            title = chapterTitle.ifBlank { existing.title },
                            contentMode = contentMode,
                            fullTextContent = finalText,
                            wordTimestamps = finalCues
                        )
                    } else {
                        ChapterItem(
                            id = UUID.randomUUID().toString(),
                            bookId = b.id,
                            chapterNo = safeCh,
                            title = chapterTitle.ifBlank { "অধ্যায় $safeCh" },
                            type = ChapterType.STANDARD,
                            totalPages = (finalText.split(Regex("\\s+")).size / 250).coerceAtLeast(1),
                            defaultReadingMinutes = 15,
                            audioSummaryTitle = "বাংলা অডিও সামারি (অধ্যায় $safeCh)",
                            audioDurationMinutes = (estDurMs / 60_000L).toInt().coerceAtLeast(1),
                            flashNotes = listOf("অডিওর সাথে মিলিয়ে মূল যুক্তি চিহ্নিত করুন"),
                            sections = emptyList(),
                            learningOutcomes = listOf("পাঠের মূল ধারণা বিশ্লেষণ"),
                            questions = emptyList(),
                            writingTaskPrompt = "এই অধ্যায়ের আলোকে ৪০০–৬০০ শব্দে আপনার বিশ্লেষণ লিখুন।",
                            contentMode = contentMode,
                            fullTextContent = finalText,
                            wordTimestamps = finalCues
                        )
                    }
                    b.copy(
                        totalChapters = maxOf(b.totalChapters, safeCh),
                        chapters = (b.chapters.filter { it.chapterNo != safeCh } + nextCh).sortedBy { it.chapterNo }
                    )
                }
            }
            s.copy(
                books = updatedBooks,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Chapter $safeCh Read-Along text (${finalCues.size} synced words) saved!"
                } else {
                    "✓ অধ্যায় $safeCh-এর Read-Along টেক্সট (${finalCues.size}টি শব্দের টাইমস্ট্যাম্পসহ) সংরক্ষিত হয়েছে!"
                }
            )
        }

        launchRemoteSync {
            supabaseClient.upsertChapterTextAndSyncRemote(
                bookId = bookId,
                chapterNo = safeCh,
                title = chapterTitle.ifBlank { null },
                contentMode = contentMode,
                fullTextContent = finalText,
                audioDurationSeconds = (estDurMs / 1000L).toInt().coerceAtLeast(10),
                wordTimestamps = finalCues
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun importExerciseTemplate(
        bookId: String,
        overrideChapterNo: Int?,
        rawTemplate: String,
        replaceExistingQuestions: Boolean = false
    ): Result<Int> {
        if (!_state.value.currentUser.role.isMentorOrAdmin) {
            return Result.failure(
                IllegalAccessException(
                    msg(
                        "শুধুমাত্র অ্যাডমিন বা মেন্টর অনুশীলনী টেমপ্লেট আপলোড করতে পারেন।",
                        "Only Mentors or Admins can import exercise templates."
                    )
                )
            )
        }
        val parsedRes = org.sparc.studycircle.core.domain.ExerciseTemplateParser.parse(rawTemplate)
        if (parsedRes.isFailure) return Result.failure(parsedRes.exceptionOrNull()!!)
        val baseParsed = parsedRes.getOrThrow()
        val parsed = if (overrideChapterNo != null && overrideChapterNo >= 1) {
            baseParsed.copy(chapterNo = overrideChapterNo)
        } else baseParsed

        _state.update { s ->
            val updatedBooks = s.books.map { b ->
                if (b.id != bookId) b else {
                    val existing = b.chapters.find { it.chapterNo == parsed.chapterNo }
                    val startNo = if (replaceExistingQuestions || existing == null) 0
                    else (existing.questions.maxOfOrNull { it.questionNo } ?: 0)
                    val mappedQs = parsed.questions.mapIndexed { idx, q ->
                        AssessmentQuestion(
                            id = UUID.randomUUID().toString(),
                            questionNo = startNo + idx + 1,
                            sectionCode = q.sectionCode.uppercase().take(1).ifBlank { if (q.isAutoScored) "C" else "H" },
                            categoryLabel = if (q.isAutoScored) "MCQ" else "SCENARIO",
                            isAutoScored = q.isAutoScored,
                            maxMarks = if (q.isAutoScored) 1 else 3,
                            promptBn = q.promptBn,
                            promptEn = q.promptEn,
                            bookPageRef = q.bookPageRef.ifBlank { existing?.defaultPageRefLabel() ?: "pp. 1–${parsed.totalPages.coerceAtLeast(1)}" },
                            options = q.options,
                            lockedCorrectAnswer = if (q.isAutoScored) q.correctAnswer else null,
                            explanationBn = q.explanationBn,
                            supervisorModelPoints = q.modelPoints
                        )
                    }
                    val finalChapter = if (existing != null) {
                        existing.copy(
                            title = parsed.chapterTitle.ifBlank { existing.title },
                            type = parsed.chapterType,
                            totalPages = parsed.totalPages,
                            flashNotes = parsed.flashNotes.ifEmpty { existing.flashNotes },
                            learningOutcomes = parsed.learningOutcomes.ifEmpty { existing.learningOutcomes },
                            writingTaskPrompt = parsed.writingPrompt.ifBlank { existing.writingTaskPrompt },
                            minWords = parsed.minWords,
                            maxWords = parsed.maxWords,
                            questions = if (replaceExistingQuestions) mappedQs.ifEmpty { existing.questions }
                            else existing.questions + mappedQs
                        )
                    } else {
                        ChapterItem(
                            id = UUID.randomUUID().toString(),
                            bookId = b.id,
                            chapterNo = parsed.chapterNo,
                            title = parsed.chapterTitle.ifBlank { "অধ্যায় ${parsed.chapterNo}" },
                            type = parsed.chapterType,
                            totalPages = parsed.totalPages,
                            defaultReadingMinutes = parsed.totalPages * 4,
                            audioSummaryTitle = "বাংলা অডিও সামারি (অধ্যায় ${parsed.chapterNo})",
                            audioDurationMinutes = 6,
                            flashNotes = parsed.flashNotes.ifEmpty { listOf("পাঠের মূল নোট") },
                            sections = listOf(ChapterSection("s-${parsed.chapterNo}-1", "মূল আলোচনা", "1-${parsed.totalPages}", emptyList())),
                            learningOutcomes = parsed.learningOutcomes.ifEmpty { listOf("পাঠের মূল ধারণা বিশ্লেষণ") },
                            questions = mappedQs.ifEmpty { b.chapters.firstOrNull()?.questions.orEmpty() },
                            writingTaskPrompt = parsed.writingPrompt.ifBlank { "এই পাঠের আলোকে বিশ্লেষণমূলক অনুচ্ছেদ লিখুন।" },
                            minWords = parsed.minWords,
                            maxWords = parsed.maxWords
                        )
                    }
                    val mergedChapters = (b.chapters.filter { it.chapterNo != parsed.chapterNo } + finalChapter)
                        .sortedBy { it.chapterNo }
                    b.copy(
                        totalChapters = maxOf(b.totalChapters, parsed.chapterNo),
                        chapters = mergedChapters
                    )
                }
            }
            s.copy(
                books = updatedBooks,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Template imported (${parsed.questions.size} exercises & ${parsed.flashNotes.size} notes)!"
                } else {
                    "✓ টেমপ্লেট থেকে ${parsed.questions.size}টি অনুশীলনী ও ${parsed.flashNotes.size}টি ফ্ল্যাশ নোট যুক্ত হয়েছে!"
                }
            )
        }

        launchRemoteSync {
            supabaseClient.importExerciseTemplateRemote(
                bookId = bookId,
                parsed = parsed,
                replaceQuestions = replaceExistingQuestions
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
        return Result.success(parsed.questions.size)
    }

    fun submitWritingForHumanEvaluation(chapter: ChapterItem, content: String, submissionUrl: String = "") {
        submitChapterWritingTask(chapter, content, submissionUrl)
        val hasValidUrl = submissionUrl.trim().startsWith("http://") || submissionUrl.trim().startsWith("https://")
        if (content.trim().split(Regex("\\s+")).count { it.isNotBlank() } >= 15 || hasValidUrl) {
            _state.update { s ->
                s.copy(
                    statusBannerMessage = if (s.appLanguage == "en") {
                        "✓ Submitted to Human Supervisor/Mentor queue for authentic evaluation!"
                    } else {
                        "✓ আপনার কাজ মানব সুপারভাইজার/মেন্টরের কাছে Evaluate করার জন্য জমা হয়েছে!"
                    }
                )
            }
        }
    }

    suspend fun downloadCloudPdf(pdfUrl: String, targetFile: java.io.File): Result<java.io.File> =
        supabaseClient.downloadCloudFileToCache(pdfUrl, targetFile)

    // Pack 3: In-App Chapter, Flash Notes, Writing Prompt & Quiz Customizer
    fun saveChapterCurriculum(
        bookId: String,
        chapterNo: Int,
        title: String,
        chapterType: ChapterType,
        totalPages: Int,
        flashNotes: List<String>,
        learningOutcomes: List<String>,
        writingPrompt: String,
        minWords: Int,
        maxWords: Int
    ) {
        if (!_state.value.currentUser.role.isMentorOrAdmin) return
        val safeNo = chapterNo.coerceAtLeast(1)
        val safePages = totalPages.coerceAtLeast(1)
        val safeMin = minWords.coerceAtLeast(50)
        val safeMax = maxWords.coerceAtLeast(safeMin + 50)
        val cleanFlash = flashNotes.map { it.trim() }.filter { it.isNotBlank() }
        val cleanOutcomes = learningOutcomes.map { it.trim() }.filter { it.isNotBlank() }

        _state.update { s ->
            val updatedBooks = s.books.map { b ->
                if (b.id != bookId) b else {
                    val existing = b.chapters.find { it.chapterNo == safeNo }
                    val newChapter = if (existing != null) {
                        existing.copy(
                            title = title.trim().ifBlank { existing.title },
                            type = chapterType,
                            totalPages = safePages,
                            flashNotes = cleanFlash.ifEmpty { existing.flashNotes },
                            learningOutcomes = cleanOutcomes.ifEmpty { existing.learningOutcomes },
                            writingTaskPrompt = writingPrompt.trim().ifBlank { existing.writingTaskPrompt },
                            minWords = safeMin,
                            maxWords = safeMax
                        )
                    } else {
                        ChapterItem(
                            id = UUID.randomUUID().toString(),
                            bookId = b.id,
                            chapterNo = safeNo,
                            title = title.trim().ifBlank { "অধ্যায় $safeNo" },
                            type = chapterType,
                            totalPages = safePages,
                            defaultReadingMinutes = safePages * 4,
                            audioSummaryTitle = "বাংলা অডিও সামারি (অধ্যায় $safeNo)",
                            audioDurationMinutes = 6,
                            flashNotes = cleanFlash.ifEmpty { listOf("নতুন অধ্যায়ের মূল নোট") },
                            sections = listOf(ChapterSection("s-$safeNo-1", "মূল আলোচনা", "1-$safePages", emptyList())),
                            learningOutcomes = cleanOutcomes.ifEmpty { listOf("অধ্যায়ের মূল ধারণা বিশ্লেষণ") },
                            questions = b.chapters.firstOrNull()?.questions.orEmpty(),
                            writingTaskPrompt = writingPrompt.trim().ifBlank { "এই অধ্যায়ের আলোকে একাডেমিক অনুচ্ছেদ লিখুন।" },
                            minWords = safeMin,
                            maxWords = safeMax
                        )
                    }
                    val mergedChapters = (b.chapters.filter { it.chapterNo != safeNo } + newChapter)
                        .sortedBy { it.chapterNo }
                    b.copy(
                        totalChapters = maxOf(b.totalChapters, safeNo),
                        chapters = mergedChapters
                    )
                }
            }
            s.copy(
                books = updatedBooks,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Chapter $safeNo curriculum, flash notes & writing task saved!"
                } else {
                    "✓ অধ্যায় $safeNo-এর কারিকুলাম, ফ্ল্যাশ নোটস ও রাইটিং প্রম্পট সংরক্ষিত হয়েছে!"
                }
            )
        }

        launchRemoteSync {
            supabaseClient.upsertChapterCurriculumRemote(
                bookId = bookId,
                chapterNo = safeNo,
                title = title,
                typeCode = chapterType.name.lowercase(),
                totalPages = safePages,
                flashNotes = cleanFlash,
                learningOutcomes = cleanOutcomes,
                writingPrompt = writingPrompt,
                minWords = safeMin,
                maxWords = safeMax
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    fun addCustomChapterQuestion(
        bookId: String,
        chapterNo: Int,
        isAutoScored: Boolean,
        sectionCode: String,
        promptBn: String,
        options: List<String>,
        correctAnswer: String,
        explanationBn: String,
        modelPoints: List<String>,
        bookPageRef: String = ""
    ) {
        if (!_state.value.currentUser.role.isMentorOrAdmin) return
        if (promptBn.isBlank()) return
        val safeNo = chapterNo.coerceAtLeast(1)
        val cleanOpts = options.map { it.trim() }.filter { it.isNotBlank() }
        val cleanPts = modelPoints.map { it.trim() }.filter { it.isNotBlank() }
        val cleanPageRef = bookPageRef.trim()
        val resolvedSec = if (isAutoScored) {
            sectionCode.uppercase().take(1).takeIf { it in listOf("A", "B", "C", "D", "E") } ?: "C"
        } else {
            sectionCode.uppercase().take(1).takeIf { it in listOf("F", "G", "H", "I", "J") } ?: "H"
        }

        _state.update { s ->
            val updatedBooks = s.books.map { b ->
                if (b.id != bookId) b else {
                    val updatedChs = b.chapters.map { ch ->
                        if (ch.chapterNo != safeNo) ch else {
                            val nextNo = (ch.questions.maxOfOrNull { it.questionNo } ?: 0) + 1
                            val mappedCategory = when (resolvedSec) {
                                "A" -> "FILL_BLANK"
                                "B" -> "ONE_WORD"
                                "C" -> "MCQ"
                                "D" -> "TRUE_FALSE"
                                "E" -> "MATCHING"
                                "F" -> "SHORT_ANSWER"
                                "G" -> "COMPARE"
                                "H" -> "SCENARIO"
                                "I" -> "APPLICATION"
                                "J" -> "CRITICAL_THINKING"
                                else -> if (isAutoScored) "MCQ" else "SHORT_ANSWER"
                            }
                            val mappedMarks = when {
                                resolvedSec == "E" -> 4
                                isAutoScored -> 1
                                else -> 3
                            }
                            val effectiveOpts = when {
                                resolvedSec == "D" && cleanOpts.isEmpty() -> listOf("True", "False")
                                isAutoScored -> cleanOpts
                                else -> emptyList()
                            }
                            val q = AssessmentQuestion(
                                id = UUID.randomUUID().toString(),
                                questionNo = nextNo,
                                sectionCode = resolvedSec,
                                categoryLabel = mappedCategory,
                                isAutoScored = isAutoScored,
                                maxMarks = mappedMarks,
                                promptBn = promptBn.trim(),
                                promptEn = promptBn.trim(),
                                bookPageRef = cleanPageRef.ifBlank { ch.defaultPageRefLabel() },
                                options = effectiveOpts,
                                lockedCorrectAnswer = if (isAutoScored) correctAnswer.trim() else null,
                                explanationBn = explanationBn.trim(),
                                supervisorModelPoints = if (!isAutoScored) cleanPts else emptyList()
                            )
                            ch.copy(questions = ch.questions + q)
                        }
                    }
                    b.copy(chapters = updatedChs)
                }
            }
            s.copy(
                books = updatedBooks,
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Custom quiz question [$resolvedSec] added to Chapter $safeNo!"
                } else {
                    "✓ অধ্যায় $safeNo-এ নতুন কাস্টম কুইজ প্রশ্ন [$resolvedSec] যুক্ত হয়েছে!"
                }
            )
        }

        launchRemoteSync {
            supabaseClient.upsertChapterQuestionRemote(
                bookId = bookId,
                chapterNo = safeNo,
                isAutoScored = isAutoScored,
                sectionCode = resolvedSec,
                promptBn = promptBn,
                options = cleanOpts,
                correctAnswer = correctAnswer,
                explanationBn = explanationBn,
                modelPoints = cleanPts,
                bookPageRef = cleanPageRef
            ).getOrThrow()
            syncFromSupabaseNow(silent = true)
        }
    }

    // ------------------------------------------------------------------------
    // v4.0.0: Password Recovery, Account Deletion, Scholarships & Certificates
    // ------------------------------------------------------------------------
    suspend fun requestPasswordReset(email: String, contactNote: String): Result<Unit> {
        val cleanEmail = email.trim()
        if (cleanEmail.isBlank() || !cleanEmail.contains("@")) {
            return Result.failure(
                IllegalArgumentException(
                    msg("সঠিক ইমেইল ঠিকানা লিখুন।", "Please enter a valid email address.")
                )
            )
        }
        if (supabaseClient.isConfigured) {
            val res = supabaseClient.requestPasswordResetRemote(cleanEmail, contactNote)
            if (res.isFailure) return res
        }
        _state.update { s ->
            s.copy(
                statusBannerMessage = if (s.appLanguage == "en") {
                    "✓ Password reset request submitted! Admin will reset and notify you shortly."
                } else {
                    "✓ পাসওয়ার্ড রিসেট অনুরোধ সার্ভারে জমা হয়েছে! অ্যাডমিন যাচাই করে নতুন পাসওয়ার্ড জানিয়ে দেবেন।"
                }
            )
        }
        return Result.success(Unit)
    }

    suspend fun deleteMyAccount(): Result<Unit> {
        if (supabaseClient.hasAuthenticatedUser) {
            val res = supabaseClient.deleteMyAccountRemote()
            if (res.isFailure) return res
        }
        logout()
        return Result.success(Unit)
    }

    fun redeemScholarshipCoupon(code: String) {
        val clean = code.trim().uppercase()
        if (clean.length < 3) {
            _state.update {
                it.copy(
                    statusBannerMessage = msg(
                        "সঠিক স্কলারশিপ / ভাউচার কোড লিখুন।",
                        "Please enter a valid scholarship or voucher code."
                    )
                )
            }
            return
        }
        if (!supabaseClient.hasAuthenticatedUser) {
            _state.update {
                it.copy(
                    statusBannerMessage = msg(
                        "ভাউচার রিডিম করতে লগইন করুন।",
                        "Please sign in to redeem a scholarship voucher."
                    )
                )
            }
            return
        }
        repoScope.launch {
            val res = supabaseClient.redeemScholarshipCouponRemote(clean)
            res.onSuccess { obj ->
                val bonus = obj["bonus_bdt"]?.jsonPrimitive?.doubleOrNull ?: 0.0
                val newBal = obj["new_balance_bdt"]?.jsonPrimitive?.doubleOrNull
                _state.update { s ->
                    s.copy(
                        currentUser = s.currentUser.copy(
                            walletBalanceBdt = newBal ?: (s.currentUser.walletBalanceBdt + bonus)
                        ),
                        statusBannerMessage = if (s.appLanguage == "en") {
                            "🎉 Scholarship code $clean redeemed! +৳${bonus.toInt()} added to your wallet."
                        } else {
                            "🎉 স্কলারশিপ কোড $clean সফলভাবে রিডিম হয়েছে! ওয়ালেটে +৳${bonus.toInt()} যোগ হয়েছে।"
                        }
                    )
                }
                syncFromSupabaseNow(silent = true)
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        statusBannerMessage = err.message ?: msg(
                            "কোডটি বৈধ নয় বা ইতিমধ্যে ব্যবহৃত হয়েছে।",
                            "Invalid or already redeemed coupon code."
                        )
                    )
                }
            }
        }
    }

    fun requestVerifiableCertificate(onReady: (String) -> Unit = {}) {
        val s = _state.value
        val activeCircle = s.circles.find { it.id == s.activeCircleId } ?: s.circles.firstOrNull()
        val activeBook = s.books.find { it.id == activeCircle?.bookId } ?: s.books.firstOrNull()
        val certTitle = activeBook?.title ?: activeCircle?.name ?: "SPARC Academic Study Circle"

        if (!supabaseClient.hasAuthenticatedUser) {
            val fallbackCode = s.issuedCertificateCode.ifBlank {
                "SPARC-" + s.currentUser.id.filter { it.isLetterOrDigit() }.take(8).uppercase().ifBlank { "CERT2026" }
            }
            _state.update { it.copy(issuedCertificateCode = fallbackCode) }
            onReady(fallbackCode)
            return
        }

        repoScope.launch {
            val res = supabaseClient.issueOrGetCertificateRemote(
                circleId = activeCircle?.id,
                bookId = activeBook?.id,
                title = certTitle
            )
            res.onSuccess { code ->
                val resolved = code.ifBlank { "SPARC-VERIFIED" }
                _state.update { curr ->
                    curr.copy(
                        issuedCertificateCode = resolved,
                        statusBannerMessage = if (curr.appLanguage == "en") {
                            "✓ Official Verifiable Certificate issued ($resolved)!"
                        } else {
                            "✓ ভেরিফায়েবল সার্টিফিকেট ইস্যু হয়েছে (কোড: $resolved)!"
                        }
                    )
                }
                onReady(resolved)
            }.onFailure { err ->
                _state.update { curr ->
                    curr.copy(
                        statusBannerMessage = err.message ?: msg(
                            "সার্টিফিকেট ইস্যু করতে অন্তত ১টি অধ্যায় সম্পন্ন করুন।",
                            "Complete at least 1 chapter to issue a verifiable certificate."
                        )
                    )
                }
            }
        }
    }

    companion object {
        fun createCleanEmptyState(): SparcAppState {
            val cleanUser = UserProfile(
                id = "u-guest",
                name = "গবেষক",
                department = "",
                researchInterests = emptyList(),
                skills = emptyList(),
                role = UserRole.MEMBER,
                rating = 5.0,
                gamificationPoints = 0,
                readingStreakDays = 0,
                referralCode = "",
                walletBalanceBdt = 0.0,
                earnedBadges = emptyList()
            )
            return SparcAppState(
                currentUser = cleanUser,
                directoryMembers = emptyList(),
                messages = emptyList(),
                books = emptyList(),
                highlights = emptyList(),
                bookOrders = emptyList(),
                circles = emptyList(),
                pokesToday = emptyList(),
                polls = emptyList(),
                debateComments = emptyList(),
                memberStageByUserId = emptyMap(),
                myChapterProgress = emptyMap(),
                circleMemberProgress = emptyList(),
                coAuthorUserIds = emptySet(),
                sessions = emptyList(),
                supervisionDeals = emptyList(),
                walletHistory = emptyList()
            )
        }

        fun createInitialSeededState(): SparcAppState {
            val me = UserProfile(
                id = "u-me",
                name = "তানভীর আহমেদ",
                department = "Sociology",
                researchInterests = listOf("Action Research", "Higher Education", "Rural Development"),
                skills = listOf("Academic Writing", "Literature Review"),
                role = UserRole.MEMBER,
                rating = 4.9,
                gamificationPoints = 245,
                readingStreakDays = 7,
                referralCode = "SPARC-TANVIR07",
                walletBalanceBdt = 1250.0,
                earnedBadges = listOf("Literature Review Pro", "7-Day Streak Scholar")
            )

            val peers = listOf(
                UserProfile(
                    id = "u-sup-1",
                    name = "ড. নুসরাত জাহান",
                    department = "Education & Research (IER)",
                    researchInterests = listOf("Action Research", "Pedagogy", "Higher Education"),
                    skills = listOf("Data Analysis", "Qualitative Coding", "Academic Writing"),
                    role = UserRole.SUPERVISOR,
                    rating = 5.0,
                    gamificationPoints = 620,
                    readingStreakDays = 15,
                    referralCode = "SPARC-NUSRAT15",
                    earnedBadges = listOf("Certified Supervisor", "Critical Thinker")
                ),
                UserProfile(
                    id = "u-2",
                    name = "ফারহান সাদিক",
                    department = "Sociology",
                    researchInterests = listOf("Action Research", "Rural Development"),
                    skills = listOf("Data Analysis", "Field Survey"),
                    rating = 4.8,
                    gamificationPoints = 310,
                    readingStreakDays = 9,
                    referralCode = "SPARC-FARHAN09",
                    earnedBadges = listOf("Critical Thinker")
                ),
                UserProfile(
                    id = "u-3",
                    name = "মালিহা তাবাসসুম",
                    department = "Anthropology",
                    researchInterests = listOf("Higher Education", "Gender Studies"),
                    skills = listOf("Field Survey", "Ethnography"),
                    rating = 4.7,
                    gamificationPoints = 195,
                    readingStreakDays = 3,
                    referralCode = "SPARC-MALIHA03"
                ),
                UserProfile(
                    id = "u-4",
                    name = "রাফিউজ্জামান খান",
                    department = "Economics",
                    researchInterests = listOf("Rural Development", "Public Policy"),
                    skills = listOf("Data Analysis", "Econometrics"),
                    rating = 4.85,
                    gamificationPoints = 275,
                    readingStreakDays = 6,
                    referralCode = "SPARC-RAFI06"
                ),
                UserProfile(
                    id = "u-5",
                    name = "সাদিয়া ইসলাম",
                    department = "Sociology",
                    researchInterests = listOf("Action Research", "Youth Participation"),
                    skills = listOf("Literature Review", "Presentation"),
                    rating = 4.6,
                    gamificationPoints = 160,
                    readingStreakDays = 2,
                    referralCode = "SPARC-SADIA02"
                )
            )

            val ch1 = ChapterItem(
                id = "ch-1",
                bookId = "book-cpar",
                chapterNo = 1,
                title = "অধ্যায় ১: CPAR-এর পরিচয় ও Practice Architectures",
                type = ChapterType.LONG,
                totalPages = 32,
                defaultReadingMinutes = 150,
                audioSummaryTitle = "বাংলা অডিও সামারি — প্র্যাকটিস আর্কিটেকচার ও CPAR (৬ মিনিট ৩০ সেকেন্ড)",
                audioDurationMinutes = 6,
                flashNotes = listOf(
                    "CPAR-এ গবেষক বাইরে থেকে দর্শক নন; অংশগ্রহণকারীরাই নিজেদের প্র্যাকটিস রূপান্তর করেন।",
                    "Practice Architectures তিনটি মাত্রায় গঠিত: Sayings (ভাষা/চিন্তা), Doings (কাজ/উপকরণ), Relatings (ক্ষমতা/সম্পর্ক)।",
                    "Communicative Space এমন একটি উন্মুক্ত পরিসর যেখানে সবাই নির্ভয়ে সমালোচনামূলক মতামত দিতে পারেন।"
                ),
                sections = listOf(
                    ChapterSection(
                        id = "s1",
                        title = "1.1 Action Research বনাম CPAR",
                        pageRange = "পৃষ্ঠা ১–৮",
                        paragraphPreview = listOf(
                            "Critical Participatory Action Research (CPAR) কেবল কৌশলগত দক্ষতা বাড়ানোর প্রক্রিয়া নয়; বরং শিক্ষা ও সামাজিক অনুশীলনের অন্যায্য, অযৌক্তিক ও অটেকসই দিকগুলো চিহ্নিত করে যৌথভাবে পরিবর্তন আনার একটি গবেষণা দর্শন।",
                            "প্রথাগত গবেষণায় অংশগ্রহণকারীদের 'Subject' হিসেবে দেখা হলেও CPAR-এ তারা খোদ সহ-গবেষক (Co-researchers)।"
                        )
                    ),
                    ChapterSection(
                        id = "s2",
                        title = "1.2 Public Spheres ও Communicative Space",
                        pageRange = "পৃষ্ঠা ৯–১৬",
                        paragraphPreview = listOf(
                            "হাবেরমাসের Communicative Action তত্ত্ব অনুসরণ করে Kemmis দেখিয়েছেন—যেকোনো অর্থবহ পরিবর্তনের শুরু হয় একটি গণতান্ত্রিক সংলাপের পরিসর (Public Sphere) তৈরির মাধ্যমে।"
                        )
                    ),
                    ChapterSection(
                        id = "s3",
                        title = "1.3 Sayings, Doings এবং Relatings",
                        pageRange = "পৃষ্ঠা ১৭–২৪",
                        paragraphPreview = listOf(
                            "যেকোনো সামাজিক বা শ্রেণিকক্ষের অনুশীলন টিকে থাকে তিনটি আন্তঃসম্পর্কিত বিন্যাসের ওপর: সাংস্কৃতিক-ডিসকার্সিভ (Sayings), বস্তুগত-অর্থনৈতিক (Doings) এবং সামাজিক-রাজনৈতিক (Relatings)।"
                        )
                    ),
                    ChapterSection(
                        id = "s4",
                        title = "1.4 Felt-Concern ও Research Site নির্বাচন",
                        pageRange = "পৃষ্ঠা ২৫–৩২",
                        paragraphPreview = listOf(
                            "প্রপোজাল লেখার প্রথম ধাপ হলো নিজের কর্মক্ষেত্র বা পরিচিত প্রতিষ্ঠান থেকে একটি বাস্তব 'Felt-concern' বেছে নেওয়া এবং কারা এতে প্রভাবিত হচ্ছেন তা সুনির্দিষ্ট করা।"
                        )
                    )
                ),
                learningOutcomes = listOf(
                    "LO1: CPAR ও সাধারণ অ্যাকশন রিসার্চের পার্থক্য বিশ্লেষণ করতে পারা",
                    "LO2: Sayings, Doings ও Relatings দিয়ে প্র্যাকটিস ব্যাখ্যা করতে পারা",
                    "LO3: নিজের সাইটের জন্য স্পষ্ট Felt-concern বিবৃতি লিখতে পারা"
                ),
                questions = listOf(
                    AssessmentQuestion(
                        id = "q1",
                        questionNo = 1,
                        sectionCode = "C",
                        categoryLabel = "MCQ (Auto-Scored)",
                        isAutoScored = true,
                        maxMarks = 1,
                        promptBn = "Kemmis et al.-এর মতে প্র্যাকটিসকে ধরে রাখে এমন তিনটি মাত্রা কোনটি?",
                        promptEn = "According to Kemmis et al., what are the three interrelated dimensions that compose a practice?",
                        bookPageRef = "pp. 18–22",
                        options = listOf(
                            "Sayings, Doings, and Relatings",
                            "Inputs, Outputs, and Outcomes",
                            "Sampling, Coding, and Regression"
                        ),
                        lockedCorrectAnswer = "Sayings, Doings, and Relatings",
                        explanationBn = "সাংস্কৃতিক-ডিসকার্সিভ (Sayings), বস্তুগত-অর্থনৈতিক (Doings) এবং সামাজিক-রাজনৈতিক (Relatings) একত্রে প্র্যাকটিস আর্কিটেকচার গঠন করে।"
                    ),
                    AssessmentQuestion(
                        id = "q2",
                        questionNo = 2,
                        sectionCode = "D",
                        categoryLabel = "True/False (Genuineness Check)",
                        isAutoScored = true,
                        isGenuinenessCheck = true,
                        maxMarks = 1,
                        promptBn = "বইয়ের ১ম অধ্যায় অনুযায়ী, CPAR শুধুমাত্র বহিরাগত বিশেষজ্ঞদের দ্বারা পরিচালিত হয়।",
                        promptEn = "According to Chapter 1, CPAR is conducted exclusively by external experts with no role for local participants.",
                        bookPageRef = "pp. 4–8",
                        options = listOf("সত্য (True)", "মিথ্যা (False)"),
                        lockedCorrectAnswer = "মিথ্যা (False)",
                        explanationBn = "CPAR-এ স্থানীয় অংশগ্রহণকারীরাই (Insiders) যৌথভাবে গবেষণা পরিচালনা করেন।"
                    ),
                    AssessmentQuestion(
                        id = "q3",
                        questionNo = 3,
                        sectionCode = "H",
                        categoryLabel = "Scenario Analysis (Supervisor Scored 0–3)",
                        isAutoScored = false,
                        maxMarks = 3,
                        promptBn = "একটি বিভাগে শিক্ষার্থীদের সেমিনারে অংশগ্রহণ কমছে। Sayings, Doings ও Relatings ব্যবহার করে কীভাবে সমস্যাটি বিশ্লেষণ করবেন?",
                        promptEn = "Suppose student participation in departmental seminars is dropping. How would you investigate this using Sayings, Doings, and Relatings?",
                        bookPageRef = "pp. 23–30",
                        supervisorModelPoints = listOf(
                            "১ নম্বর: সেমিনার নিয়ে প্রচলিত ধারণা বা ভাষা (Sayings) চিহ্নিত করা",
                            "১ নম্বর: সময়সূচি ও কক্ষের পরিবেশ (Doings) মূল্যায়ন করা",
                            "১ নম্বর: শিক্ষক-শিক্ষার্থী সংলাপের সংস্কৃতি (Relatings) ব্যাখ্যা করা"
                        )
                    )
                ),
                writingTaskPrompt = "আপনার পরিচিত কোনো শিক্ষা প্রতিষ্ঠান বা সামাজিক ক্ষেত্র থেকে ৫০০–৭০০ শব্দে একটি 'Felt-concern and site statement' লিখুন (৭ম অধ্যায়ে এটি পূর্ণাঙ্গ CPAR প্রপোজালে যুক্ত হবে)।",
                printedPages = "1-32"
            )

            val ch2 = ch1.copy(
                id = "ch-2",
                chapterNo = 2,
                title = "অধ্যায় ২: Reconnaissance ও Communicative Space গঠন",
                type = ChapterType.STANDARD,
                totalPages = 24,
                defaultReadingMinutes = 110,
                printedPages = "33-56",
                writingTaskPrompt = "আপনার নির্বাচিত সাইটের অংশগ্রহণকারীদের নিয়ে ৫০০–৭০০ শব্দে 'Reconnaissance & Public Sphere Plan' তৈরি করুন।"
            )

            val flagshipBook = BookItem(
                id = "book-cpar",
                title = "The Action Research Planner (CPAR)",
                subtitle = "বই পড়তে পড়তে রিসার্চ প্রপোজাল লেখা শিখুন (১ম অধ্যায় ফ্রি)",
                author = "Kemmis, McTaggart & Nixon",
                category = "Action Research & Pedagogy",
                physicalPriceBdt = 450.0,
                totalChapters = 7,
                isFirstChapterFree = true,
                minMembersRequired = 5,
                chapters = listOf(ch1, ch2)
            )

            val secondBook = BookItem(
                id = "book-creswell",
                title = "Research Design: Qualitative, Quantitative & Mixed Methods",
                subtitle = "সামাজিক ও শিক্ষা গবেষণার মেথডোলজি গাইড (১ম অধ্যায় ফ্রি)",
                author = "John W. Creswell",
                category = "Research Methodology",
                physicalPriceBdt = 520.0,
                totalChapters = 10,
                isFirstChapterFree = true,
                minMembersRequired = 10,
                chapters = listOf(
                    ch2.copy(
                        id = "cres-ch1",
                        bookId = "book-creswell",
                        chapterNo = 1,
                        title = "অধ্যায় ১: গবেষণা অ্যাপ্রোচ নির্বাচন ও দার্শনিক ভিত্তি"
                    )
                )
            )

            val circle = StudyCircleGroup(
                id = "circle-cpar-01",
                name = "CPAR ব্যাচ-০১ (সমাজবিজ্ঞান ও শিক্ষা গবেষণা)",
                bookId = flagshipBook.id,
                bookTitle = flagshipBook.title,
                minMembersRequired = 5,
                status = CircleStatus.ACTIVE,
                memberIds = listOf(me.id, "u-sup-1", "u-2", "u-3", "u-4", "u-5"),
                initiatorId = me.id,
                supervisorId = "u-sup-1",
                supervisorAssignmentType = SupervisorAssignmentType.ADMIN_ASSIGNED,
                supervisorVotes = mapOf(me.id to "u-2", "u-3" to "u-2", "u-4" to "u-2"),
                circleLeadId = "u-2",
                circleLeadVotes = mapOf(me.id to "u-2", "u-3" to "u-2", "u-4" to "u-2"),
                currentGroupChapter = 1,
                daysSinceLastSession = 6
            )

            val stageMap = mapOf(
                me.id to ProgressStage.READING_IN_PROGRESS,
                "u-sup-1" to ProgressStage.LEARNING_VERIFIED,
                "u-2" to ProgressStage.EXERCISES_SUBMITTED,
                "u-3" to ProgressStage.EXERCISES_SUBMITTED,
                "u-4" to ProgressStage.LEARNING_VERIFIED,
                "u-5" to ProgressStage.READING_STARTED
            )

            val myCh1Progress = ChapterProgressState(
                id = "prog-ch1-me",
                circleId = circle.id,
                userId = me.id,
                chapterNo = 1,
                stage = ProgressStage.READING_IN_PROGRESS,
                expectedCompletionDaysFromToday = 5,
                targetDays = 8,
                dailyTargetPages = 4,
                checkedSectionIds = setOf("s1", "s2")
            )

            val peerProgressSeed = listOf(
                myCh1Progress,
                ChapterProgressState(
                    id = "prog-ch1-u2",
                    circleId = circle.id,
                    userId = "u-2",
                    chapterNo = 1,
                    stage = ProgressStage.EXERCISES_SUBMITTED,
                    autoScore = 22,
                    submittedAnswers = mapOf(
                        "q3" to "Sayings দিয়ে সেমিনার সংস্কৃতি, Doings দিয়ে সময়সূচি এবং Relatings দিয়ে শিক্ষক-শিক্ষার্থী সমতা বিশ্লেষণ করা যায়।"
                    ),
                    selfRatings = listOf(4, 4, 4),
                    writingSubmitted = true,
                    writingContent = "আমাদের সমাজবিজ্ঞান বিভাগে শিক্ষার্থীদের সেমিনারে অংশগ্রহণ বৃদ্ধির জন্য একটি Communicative Space গঠন জরুরি..."
                ),
                ChapterProgressState(
                    id = "prog-ch1-u5",
                    circleId = circle.id,
                    userId = "u-5",
                    chapterNo = 1,
                    stage = ProgressStage.READING_STARTED,
                    expectedCompletionDaysFromToday = -8,
                    autoScore = 10,
                    supervisorScore = 8,
                    genuinenessPassed = false,
                    redFlagIndicators = listOf(
                        "নির্ধারিত সময়ের চেয়ে ৭ দিনের বেশি দেরি",
                        "মূল্যায়নে ৫০%-এর কম বা রেড-ফ্ল্যাগ নম্বর",
                        "রিডিং-জেনুইননেস প্রশ্নে ভুল উত্তর"
                    ),
                    needsSupport = true,
                    peerBuddyId = "u-4"
                )
            )

            return SparcAppState(
                currentUser = me,
                directoryMembers = peers,
                messages = listOf(
                    MemberMessage(
                        id = "m1",
                        senderId = "u-2",
                        senderName = "ফারহান সাদিক",
                        receiverId = me.id,
                        body = "ভাইয়া, অধ্যায় ১-এর ১.৩ সেকশনটা দারুণ! চলুন শুক্রবারের আগে অনুশীলনী শেষ করি।",
                        timestampLabel = "১০ মিনিট আগে"
                    )
                ),
                books = listOf(flagshipBook, secondBook),
                highlights = listOf(
                    ReadingHighlight(
                        id = "hl-1",
                        userId = me.id,
                        userName = me.name,
                        bookId = flagshipBook.id,
                        chapterNo = 1,
                        pageNo = 18,
                        highlightedText = "Sayings, doings and relatings hang together in the project of a practice.",
                        note = "প্রপোজালের তাত্ত্বিক ফ্রেমওয়ার্কে এটি উদ্ধৃত করব",
                        visibility = HighlightVisibility.GROUP
                    )
                ),
                bookOrders = emptyList(),
                circles = listOf(circle),
                pokesToday = listOf(
                    PokeItem(
                        id = "pk-1",
                        circleId = circle.id,
                        chapterNo = 1,
                        senderId = "u-2",
                        senderName = "ফারহান সাদিক",
                        receiverId = me.id,
                        receiverName = me.name,
                        presetMessage = "চলুন একসাথে অধ্যায়টি শেষ করি।",
                        deliveryMode = PokeDeliveryMode.INSTANT,
                        dayEpoch = 1L
                    )
                ),
                polls = listOf(
                    ChapterPoll(
                        id = "poll-1",
                        circleId = circle.id,
                        chapterNo = 1,
                        question = "বাংলাদেশের বিশ্ববিদ্যালয়ে CPAR বাস্তবায়নে সবচেয়ে বড় বাধা কোনটি বলে মনে করেন?",
                        options = listOf(
                            "শিক্ষক-শিক্ষার্থী ক্ষমতার দূরত্ব (Relatings)",
                            "সময় ও ফান্ডিং সীমাবদ্ধতা (Doings)",
                            "গবেষণা ভীতি ও প্রচলিত মুখস্থ সংস্কৃতি (Sayings)"
                        ),
                        votesByUser = mapOf("u-2" to 0, "u-3" to 2, "u-4" to 1)
                    )
                ),
                debateComments = listOf(
                    DebateComment(
                        id = "deb-1",
                        authorName = "মালিহা তাবাসসুম",
                        stance = "পক্ষে (Support)",
                        body = "ক্লাসরুমে আগে নিরাপদ Communicative Space তৈরি না করলে শিক্ষার্থীরা মন খুলে কথা বলবে না।"
                    )
                ),
                memberStageByUserId = stageMap,
                myChapterProgress = mapOf(1 to myCh1Progress),
                circleMemberProgress = peerProgressSeed,
                coAuthorUserIds = setOf(me.id, "u-2", "u-4"),
                sessions = listOf(
                    OnlineSessionItem(
                        id = "sess-1",
                        circleId = circle.id,
                        chapterNo = 1,
                        partNo = 1,
                        title = "অধ্যায় ১ (পর্ব ১/২): Practice Architectures অনলাইন সেশন",
                        scheduleLabel = "শুক্রবার, রাত ৮:৩০ • ৪০ মিনিট",
                        presenterUserId = me.id,
                        presenterName = me.name,
                        hoursUntilSession = 36,
                        videoProvider = VideoProvider.JITSI_IN_APP,
                        jitsiRoomName = "SPARC_CPAR_Cohort01_Ch1_Part1",
                        externalMeetingUrl = "https://meet.google.com/sparc-cpar-ch1"
                    ),
                    OnlineSessionItem(
                        id = "sess-clinic",
                        circleId = null,
                        chapterNo = null,
                        isResearchClinic = true,
                        title = "মাসিক লাইভ রিসার্চ ক্লিনিক (Live Q&A with Senior Researchers)",
                        scheduleLabel = "মাসের শেষ শনিবার, রাত ৯:০০ • ৬০ মিনিট",
                        durationMinutes = 60,
                        presenterName = "ড. নুসরাত জাহান ও SPARC প্যানেল",
                        hoursUntilSession = 120,
                        videoProvider = VideoProvider.JITSI_IN_APP,
                        jitsiRoomName = "SPARC_Monthly_Research_Clinic",
                        externalMeetingUrl = "https://zoom.us/j/9988776655"
                    )
                ),
                supervisionDeals = listOf(
                    SupervisionDeal(
                        id = "deal-1",
                        researchGroupName = "CPAR Higher-Ed Co-Author Team",
                        paperTopic = "বিশ্ববিদ্যালয় শ্রেণিকক্ষে অংশগ্রহণমূলক মূল্যায়ন সংস্কার",
                        supervisorName = "ড. নুসরাত জাহান",
                        agreedSessions = 4,
                        agreedFeeBdt = 800.0,
                        isPaidViaWallet = false
                    )
                ),
                walletHistory = listOf(
                    WalletTransactionItem(
                        id = "tx-1",
                        method = PaymentMethod.BKASH_PGW,
                        amountBdt = 1000.0,
                        status = "Verified",
                        reference = "BKASH-984120",
                        description = "bKash PGW ক্রেডিট লোড"
                    ),
                    WalletTransactionItem(
                        id = "tx-2",
                        method = PaymentMethod.MANUAL_TRX,
                        amountBdt = 250.0,
                        status = "Verified",
                        reference = "REF-BONUS",
                        description = "রেফারেল ও ওয়েলকাম ক্রেডিট"
                    )
                )
            )
        }
    }
}
