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
    CIRCLE("সার্কেল", "Circle", Icons.Default.Groups),
    PRACTICE("অনুশীলন", "Practice", Icons.Default.School),
    ME("আমি", "Me", Icons.Default.Person);

    fun label(lang: String): String = if (lang == "en") titleEn else titleBn

    companion object {
        fun fromSaved(raw: String?): MainTab = when (raw?.uppercase()?.trim()) {
            "TODAY", "HOME" -> TODAY
            "READ", "LIBRARY" -> READ
            "CIRCLE" -> CIRCLE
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
        }
    }
}
