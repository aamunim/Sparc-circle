package org.sparc.studycircle.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.theme.LocalAppLanguage
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.assessment.AssessmentAndSessionScreen
import org.sparc.studycircle.ui.circle.StudyCircleScreen
import org.sparc.studycircle.ui.components.SparcAvatarCircle
import org.sparc.studycircle.ui.library.LibraryAndReaderScreen
import org.sparc.studycircle.ui.me.MeHubScreen
import org.sparc.studycircle.ui.me.MeSection
import org.sparc.studycircle.ui.settings.SparcSettingsScreen
import org.sparc.studycircle.ui.today.TodayScreen
import java.util.Calendar

val LocalSparcFullScreenOverlay = compositionLocalOf<((@Composable () -> Unit)?) -> Unit> { {} }

enum class MainTab(val titleBn: String, val titleEn: String, val icon: ImageVector) {
    TODAY("আজ", "Today", Icons.Default.Home),
    READ("পড়ুন", "Read", Icons.AutoMirrored.Filled.MenuBook),
    CIRCLE("ব্যাচ", "Batch", Icons.Default.Groups),
    PRACTICE("অনুশীলন", "Practice", Icons.Default.School),
    ME("আমি", "Me", Icons.Default.Person);

    fun label(lang: String): String = if (lang == "en") titleEn else titleBn

    companion object {
        fun fromSaved(raw: String?): MainTab = when (raw?.uppercase()?.trim()) {
            "TODAY", "HOME" -> TODAY
            "READ", "LIBRARY" -> READ
            "CIRCLE", "BATCH" -> CIRCLE
            "PRACTICE", "ASSESSMENT" -> PRACTICE
            "ME", "DIRECTORY", "RESEARCH" -> ME
            else -> TODAY
        }
    }
}

@Composable
fun SparcMainScaffold(repository: SparcRepository) {
    val state by repository.state.collectAsState()
    val p = LocalSparcPalette.current
    val lang = LocalAppLanguage.current
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()

    val initialTab = remember(state.uiCustomization.defaultLandingTab) {
        MainTab.fromSaved(state.uiCustomization.defaultLandingTab)
    }
    var currentTab by remember { mutableStateOf(initialTab) }
    var readerInitialSubTab by remember { mutableIntStateOf(0) }
    var readerTargetBookId by remember { mutableStateOf<String?>(null) }
    var isReaderImmersive by remember { mutableStateOf(false) }
    var practiceInitialSubTab by remember { mutableIntStateOf(0) }
    var practiceTriggerTick by remember { mutableIntStateOf(0) }
    var meInitialSection by remember { mutableStateOf(MeSection.HUB) }
    var meTriggerTick by remember { mutableIntStateOf(0) }
    var showSettingsPage by remember { mutableStateOf(false) }
    var fullScreenOverlay by remember { mutableStateOf<(@Composable () -> Unit)?>(null) }

    // Periodic Other-Book Study Batch Spotlight Promo Popup & Notification
    val joinedBookIds = remember(state.circles, state.unlockedBookIds, state.currentUser.id) {
        state.unlockedBookIds + state.circles.filter { state.currentUser.id in it.memberIds }.map { it.bookId }
    }
    val promoBooks = remember(state.books, joinedBookIds) {
        val others = state.books.filter { it.id !in joinedBookIds }
        if (others.isNotEmpty()) others else state.books
    }
    var spotlightPromoIdx by remember { mutableIntStateOf(0) }
    var showSpotlightPromoPopup by remember { mutableStateOf(false) }

    LaunchedEffect(state.isAuthenticated, promoBooks.size) {
        if (state.isAuthenticated && promoBooks.isNotEmpty()) {
            delay(20_000L)
            showSpotlightPromoPopup = true
            while (true) {
                delay(150_000L)
                spotlightPromoIdx = (spotlightPromoIdx + 1) % promoBooks.size
                showSpotlightPromoPopup = true
                val b = promoBooks[spotlightPromoIdx % promoBooks.size]
                val notifTitle = if (lang == "en") "📚 Join Study Batch: ${b.title}" else "📚 নতুন স্টাডি ব্যাচে যোগ দিন: ${b.title}"
                val notifBody = if (lang == "en") {
                    b.promoHeadlineEn.ifBlank { "Read & practice together with mentors in an active Study Batch!" }
                } else {
                    b.promoHeadlineBn.ifBlank { "সহপাঠী ও মেন্টরের সাথে নতুন স্টাডি ব্যাচে যোগ দিয়ে একসাথে বইটি শেষ করুন!" }
                }
                org.sparc.studycircle.core.media.SparcNotificationHelper.dispatchAlert(
                    context = context,
                    title = notifTitle,
                    body = notifBody,
                    enforceQuietHours = state.uiCustomization.quietHoursEnabled
                )
            }
        }
    }

    // Safety heartbeat sync (WebSocket handles sub-second real-time updates; 45s safety check)
    LaunchedEffect(state.isAuthenticated, state.isSupabaseConnected, state.isRealtimeConnected) {
        if (state.isAuthenticated && state.isSupabaseConnected) {
            while (true) {
                delay(if (state.isRealtimeConnected) 45_000L else 15_000L)
                repository.syncFromSupabaseNow(silent = true)
            }
        }
    }

    val isImeVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val hideChrome = isReaderImmersive && currentTab == MainTab.READ
    val localizedUserName = trContent(state.currentUser.name)
    val firstName = remember(localizedUserName, lang) {
        localizedUserName.trim().split(" ").firstOrNull().orEmpty().ifBlank {
            if (lang == "en") "Scholar" else "গবেষক"
        }
    }
    val greeting = remember(lang) {
        val hr = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        when {
            hr < 12 -> if (lang == "en") "Good morning" else "সুপ্রভাত"
            hr < 17 -> if (lang == "en") "Good afternoon" else "শুভ অপরাহ্ণ"
            else -> if (lang == "en") "Good evening" else "শুভ সন্ধ্যা"
        }
    }

    CompositionLocalProvider(LocalSparcFullScreenOverlay provides { fullScreenOverlay = it }) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(p.bg)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .imePadding()
            ) {
                if (!hideChrome) {
                    Surface(
                        color = p.bg,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (currentTab == MainTab.TODAY) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clickable {
                                            meInitialSection = MeSection.HUB
                                            meTriggerTick++
                                            currentTab = MainTab.ME
                                        }
                                ) {
                                    SparcAvatarCircle(
                                        name = localizedUserName,
                                        avatarUrl = state.currentUser.avatarUrl,
                                        size = 36.dp
                                    )
                                    Column {
                                        Text(
                                            text = "$greeting, $firstName",
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = p.text,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = state.currentUser.role.label(lang),
                                            fontSize = 11.5.sp,
                                            color = p.muted,
                                            maxLines = 1
                                        )
                                    }
                                }
                            } else {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text(
                                        text = currentTab.label(lang),
                                        fontSize = 19.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = p.text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (state.isRealtimeConnected) {
                                        Box(
                                            modifier = Modifier
                                                .size(7.dp)
                                                .clip(CircleShape)
                                                .background(p.primary)
                                        )
                                    }
                                }
                            }

                            IconButton(
                                onClick = { scope.launch { repository.syncFromSupabaseNow(silent = false) } }
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Sync,
                                    contentDescription = tr("সিঙ্ক", "Sync"),
                                    tint = if (state.isRealtimeConnected) p.primary else p.muted,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                    }
                    HorizontalDivider(color = p.border.copy(alpha = 0.6f), thickness = 0.5.dp)
                }

                // Transient feedback toast when a user action completes
                state.statusBannerMessage?.let { msg ->
                    Surface(
                        color = p.primarySoft,
                        border = BorderStroke(0.5.dp, p.primary.copy(alpha = 0.35f)),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = msg,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = p.primary,
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(
                                onClick = { repository.dismissBanner() },
                                modifier = Modifier.size(22.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Close,
                                    contentDescription = "Dismiss",
                                    tint = p.primary,
                                    modifier = Modifier.size(15.dp)
                                )
                            }
                        }
                    }
                }

                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    when (currentTab) {
                        MainTab.TODAY -> TodayScreen(
                            state = state,
                            onContinueReading = { bookId ->
                                readerTargetBookId = bookId.takeIf { it.isNotBlank() }
                                readerInitialSubTab = if (bookId.isNotBlank()) 1 else 0
                                currentTab = MainTab.READ
                            },
                            onOpenCircle = { currentTab = MainTab.CIRCLE },
                            onOpenPractice = { openLive ->
                                practiceInitialSubTab = if (openLive) 1 else 0
                                practiceTriggerTick++
                                currentTab = MainTab.PRACTICE
                            },
                            onOpenLeaderboard = {
                                meInitialSection = MeSection.LEADERBOARD
                                meTriggerTick++
                                currentTab = MainTab.ME
                            },
                            onOpenPromoBookBatch = { bookId ->
                                val targetCircle = state.circles.firstOrNull { it.bookId == bookId }
                                if (targetCircle != null) {
                                    repository.selectActiveCircle(targetCircle.id)
                                    currentTab = MainTab.CIRCLE
                                } else {
                                    readerTargetBookId = bookId
                                    readerInitialSubTab = 0
                                    currentTab = MainTab.READ
                                }
                            },
                            onUpdatePersonalAlarm = { cfg ->
                                repository.updatePersonalStudyAlarm(cfg)
                            }
                        )

                        MainTab.READ -> LibraryAndReaderScreen(
                            state = state,
                            repository = repository,
                            initialSubTab = readerInitialSubTab,
                            initialBookId = readerTargetBookId,
                            onImmersiveModeChange = { isReaderImmersive = it },
                            onOpenCircleHub = { currentTab = MainTab.CIRCLE }
                        )

                        MainTab.CIRCLE -> StudyCircleScreen(
                            state = state,
                            repository = repository,
                            onContinueReading = {
                                readerInitialSubTab = 1
                                currentTab = MainTab.READ
                            },
                            onOpenLiveSession = {
                                practiceInitialSubTab = 1
                                practiceTriggerTick++
                                currentTab = MainTab.PRACTICE
                            }
                        )

                        MainTab.PRACTICE -> AssessmentAndSessionScreen(
                            state = state,
                            repository = repository,
                            initialSubTab = practiceInitialSubTab,
                            subTabTriggerTick = practiceTriggerTick
                        )

                        MainTab.ME -> MeHubScreen(
                            state = state,
                            repository = repository,
                            initialSection = meInitialSection,
                            sectionTriggerTick = meTriggerTick
                        )
                    }

                    // Periodic Spotlight Slide-In Promo Card for Other Books' Study Batches
                    val spotBook = promoBooks.getOrNull(spotlightPromoIdx % promoBooks.size.coerceAtLeast(1))
                    if (showSpotlightPromoPopup && spotBook != null && !hideChrome && currentTab != MainTab.PRACTICE) {
                        val isFirstFree = joinedBookIds.isEmpty() && spotBook.isFreeBatchEligible
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = p.card,
                            border = BorderStroke(1.2.dp, p.primary),
                            shadowElevation = 10.dp,
                            modifier = Modifier
                                .align(Alignment.BottomCenter)
                                .padding(horizontal = 14.dp, vertical = 10.dp)
                                .fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                org.sparc.studycircle.ui.components.SparcBookCoverImage(
                                    coverUrl = spotBook.coverUrl,
                                    title = spotBook.title,
                                    author = spotBook.author,
                                    width = 52.dp,
                                    height = 74.dp,
                                    cornerRadius = 8.dp
                                )
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Text(
                                        text = if (isFirstFree) {
                                            tr("🎁 ১ম বইয়ের ব্যাচে ফ্রি অ্যাক্সেস!", "🎁 1st Book Batch FREE!")
                                        } else {
                                            tr(spotBook.promoBadgeBn, spotBook.promoBadgeEn)
                                        },
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = p.primary
                                    )
                                    Text(
                                        text = spotBook.title,
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = p.text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        TextButton(
                                            onClick = {
                                                showSpotlightPromoPopup = false
                                                val targetCircle = state.circles.firstOrNull { it.bookId == spotBook.id }
                                                if (targetCircle != null) {
                                                    repository.selectActiveCircle(targetCircle.id)
                                                }
                                                currentTab = MainTab.CIRCLE
                                            },
                                            contentPadding = PaddingValues(0.dp)
                                        ) {
                                            Text(
                                                tr("ব্যাচে যোগ দিন →", "Join Study Batch →"),
                                                fontSize = 11.5.sp,
                                                fontWeight = FontWeight.ExtraBold,
                                                color = p.primary
                                            )
                                        }
                                    }
                                }
                                IconButton(
                                    onClick = { showSpotlightPromoPopup = false },
                                    modifier = Modifier.size(26.dp)
                                ) {
                                    Icon(Icons.Default.Close, contentDescription = "Close", tint = p.muted, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }

                if (!hideChrome && !isImeVisible) {
                    Surface(
                        color = p.card,
                        border = BorderStroke(0.5.dp, p.border),
                        shadowElevation = if (p.isDark) 0.dp else 6.dp
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .navigationBarsPadding()
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceEvenly,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            MainTab.entries.forEach { tab ->
                                val selected = currentTab == tab
                                Column(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(14.dp))
                                        .background(if (selected) p.primarySoft else Color.Transparent)
                                        .clickable {
                                            if (tab == MainTab.READ) {
                                                readerTargetBookId = null
                                                readerInitialSubTab = 0
                                                isReaderImmersive = false
                                            }
                                            if (tab == MainTab.ME) {
                                                meInitialSection = MeSection.HUB
                                                meTriggerTick++
                                            }
                                            currentTab = tab
                                        }
                                        .padding(vertical = 7.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Icon(
                                        imageVector = tab.icon,
                                        contentDescription = tab.label(lang),
                                        tint = if (selected) p.primary else p.muted,
                                        modifier = Modifier.size(20.dp)
                                    )
                                    Text(
                                        text = tab.label(lang),
                                        fontSize = 10.5.sp,
                                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                        color = if (selected) p.primary else p.muted,
                                        maxLines = 1,
                                        softWrap = false
                                    )
                                }
                            }
                        }
                    }
                }
            }

            AnimatedVisibility(
                visible = showSettingsPage,
                enter = slideInVertically { it / 4 } + fadeIn(),
                exit = slideOutVertically { it / 4 } + fadeOut()
            ) {
                SparcSettingsScreen(
                    state = state,
                    repository = repository,
                    onClose = { showSettingsPage = false },
                    onOpenProfileEdit = {
                        showSettingsPage = false
                        meInitialSection = MeSection.PROFILE_EDIT
                        meTriggerTick++
                        currentTab = MainTab.ME
                    }
                )
            }

            fullScreenOverlay?.let { overlayContent ->
                Box(modifier = Modifier.fillMaxSize().imePadding()) {
                    overlayContent()
                }
            }

            // Facilitator Ringing Push Alarm Full-Attention Dialog
            state.activeRingingAlarm?.let { alarm ->
                AlertDialog(
                    onDismissRequest = { repository.dismissActiveRingingAlarm() },
                    containerColor = p.card,
                    titleContentColor = p.text,
                    textContentColor = p.text,
                    title = {
                        Text(
                            text = "⏰ ${alarm.title}",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 17.sp
                        )
                    },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = tr(
                                    "মেন্টর / ফ্যাসিলিটেটর (${alarm.senderName}) থেকে জরুরি পুশ অ্যালার্ম:",
                                    "Urgent Push Alarm from Facilitator (${alarm.senderName}):"
                                ),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.primary
                            )
                            Text(alarm.message, fontSize = 14.sp, color = p.text)
                        }
                    },
                    confirmButton = {
                        Button(
                            onClick = {
                                val cid = alarm.circleId
                                repository.dismissActiveRingingAlarm()
                                if (!cid.isNullOrBlank()) repository.selectActiveCircle(cid)
                                practiceInitialSubTab = 1
                                practiceTriggerTick++
                                currentTab = MainTab.PRACTICE
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                        ) {
                            Text(tr("🎥 লাইভ সেশনে যান", "🎥 Open Live Session"))
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { repository.dismissActiveRingingAlarm() }) {
                            Text(tr("বন্ধ করুন", "Dismiss"))
                        }
                    }
                )
            }

            // Global 2nd+ Book Study Batch Wallet Unlock Dialog (1st Book Batch Free Policy)
            state.pendingBatchUnlockPrompt?.let { unlock ->
                val canAfford = state.currentUser.walletBalanceBdt >= unlock.feeBdt
                AlertDialog(
                    onDismissRequest = { repository.dismissBatchUnlockPrompt() },
                    containerColor = p.card,
                    titleContentColor = p.text,
                    textContentColor = p.text,
                    title = {
                        Text(
                            text = tr("📚 নতুন বইয়ের স্টাডি ব্যাচ আনলক", "📚 Unlock Additional Book Study Batch"),
                            fontWeight = FontWeight.Bold
                        )
                    },
                    text = {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = tr(unlock.messageBn, unlock.messageEn),
                                fontSize = 13.5.sp,
                                color = p.text
                            )
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = p.cardAlt,
                                border = BorderStroke(1.dp, p.border),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column {
                                        Text(tr("ব্যাচ ফি", "Batch Fee"), fontSize = 11.sp, color = p.muted)
                                        Text("৳${unlock.feeBdt.toInt()}", fontWeight = FontWeight.ExtraBold, color = p.text)
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(tr("ওয়ালেট ব্যালেন্স", "Wallet Balance"), fontSize = 11.sp, color = p.muted)
                                        Text(
                                            "৳${state.currentUser.walletBalanceBdt.toInt()}",
                                            fontWeight = FontWeight.ExtraBold,
                                            color = if (canAfford) p.primary else MaterialTheme.colorScheme.error
                                        )
                                    }
                                }
                            }
                        }
                    },
                    confirmButton = {
                        if (canAfford) {
                            Button(
                                onClick = {
                                    if (repository.unlockSecondBookBatchWithWallet(unlock.circleId, unlock.inviteCode)) {
                                        currentTab = MainTab.CIRCLE
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                            ) {
                                Text(tr("🔓 ৳${unlock.feeBdt.toInt()} দিয়ে আনলক করুন", "🔓 Unlock Batch (৳${unlock.feeBdt.toInt()})"))
                            }
                        } else {
                            Button(
                                onClick = {
                                    repository.dismissBatchUnlockPrompt()
                                    meInitialSection = MeSection.WALLET
                                    meTriggerTick++
                                    currentTab = MainTab.ME
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                            ) {
                                Text(tr("💳 ওয়ালেট টপ-আপ", "💳 Top Up Wallet"))
                            }
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { repository.dismissBatchUnlockPrompt() }) {
                            Text(tr("পরে", "Later"))
                        }
                    }
                )
            }
        }
    }
}
