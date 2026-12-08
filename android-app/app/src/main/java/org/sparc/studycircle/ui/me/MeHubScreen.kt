package org.sparc.studycircle.ui.me

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.SparcAvatarCircle
import org.sparc.studycircle.ui.components.SparcListRowItem
import org.sparc.studycircle.ui.components.SparcScholarlyCard
import org.sparc.studycircle.ui.components.SparcSegmentedPills
import org.sparc.studycircle.ui.components.SparcThemeModeSelector
import org.sparc.studycircle.ui.onboarding.OnboardingAndDirectoryScreen
import org.sparc.studycircle.ui.research.ResearchAndWalletScreen
import org.sparc.studycircle.ui.settings.SparcSettingsScreen

enum class MeSection {
    HUB,
    RESEARCH,
    WALLET,
    LEADERBOARD,
    DIRECTORY,
    PROFILE_EDIT,
    SETTINGS
}

@Composable
fun MeHubScreen(
    state: SparcAppState,
    repository: SparcRepository,
    initialSection: MeSection = MeSection.HUB,
    sectionTriggerTick: Int = 0
) {
    val p = LocalSparcPalette.current
    val scope = rememberCoroutineScope()
    var section by remember(initialSection, sectionTriggerTick) { mutableStateOf(initialSection) }

    if (section != MeSection.HUB) {
        BackHandler { section = MeSection.HUB }

        if (section == MeSection.SETTINGS) {
            SparcSettingsScreen(
                state = state,
                repository = repository,
                onClose = { section = MeSection.HUB },
                onOpenProfileEdit = { section = MeSection.PROFILE_EDIT }
            )
            return
        }

        val subTitle = when (section) {
            MeSection.RESEARCH -> tr("গবেষণা স্টুডিও", "Research Studio")
            MeSection.WALLET -> tr("ক্রেডিট ওয়ালেট", "Credit Wallet")
            MeSection.LEADERBOARD -> tr("লিডারবোর্ড ও সার্টিফিকেট", "Leaderboard & Certificates")
            MeSection.DIRECTORY -> tr("সদস্য ডিরেক্টরি", "Member Directory")
            MeSection.PROFILE_EDIT -> tr("একাডেমিক প্রোফাইল", "Academic Profile")
            MeSection.SETTINGS -> tr("সেটিংস", "Settings")
            MeSection.HUB -> ""
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(p.bg)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = p.card,
                    modifier = Modifier.clickable { section = MeSection.HUB }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = p.text,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(tr("আমি", "Me"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.text)
                    }
                }
                Text(
                    text = subTitle,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = p.text
                )
            }

            Box(modifier = Modifier.weight(1f)) {
                when (section) {
                    MeSection.RESEARCH -> ResearchAndWalletScreen(
                        state = state,
                        repository = repository,
                        initialSubTab = 0,
                        hideTopPills = true
                    )
                    MeSection.WALLET -> ResearchAndWalletScreen(
                        state = state,
                        repository = repository,
                        initialSubTab = 1,
                        hideTopPills = true
                    )
                    MeSection.LEADERBOARD -> ResearchAndWalletScreen(
                        state = state,
                        repository = repository,
                        initialSubTab = 2,
                        hideTopPills = true
                    )
                    MeSection.DIRECTORY -> OnboardingAndDirectoryScreen(
                        state = state,
                        repository = repository,
                        initialSubTab = 0,
                        hideTopPills = true
                    )
                    MeSection.PROFILE_EDIT -> OnboardingAndDirectoryScreen(
                        state = state,
                        repository = repository,
                        initialSubTab = 1,
                        hideTopPills = true
                    )
                    else -> Unit
                }
            }
        }
        return
    }

    // HUB VIEW — clean summary + controls + list rows
    val displayName = trContent(state.currentUser.name)
    val user = state.currentUser

    val themeTitle = tr("অ্যাপিয়ারেন্স ও ভাষা", "Appearance & Language")
    val langLabel = tr("ভাষা", "Language")
    val researchTitle = tr("গবেষণা স্টুডিও", "Research Studio")
    val researchSub = tr("AI কোচ, সহ-লেখক ও প্রবন্ধ প্রকাশ", "AI Coach, co-authors & drafts")
    val leaderTitle = tr("লিডারবোর্ড ও সার্টিফিকেট", "Leaderboard & Certificates")
    val leaderSub = tr("${user.gamificationPoints} পয়েন্ট · ${user.readingStreakDays}d স্ট্রিক", "${user.gamificationPoints} pts · ${user.readingStreakDays}d streak")
    val walletTitle = tr("ক্রেডিট ওয়ালেট ও বই অর্ডার", "Credit Wallet & Book Orders")
    val walletSub = tr("ব্যালেন্স", "Balance")
    val dirTitle = tr("সদস্য ডিরেক্টরি ও বার্তা", "Member Directory & Messages")
    val dirSub = tr("${state.directoryMembers.size} জন সদস্য", "${state.directoryMembers.size} members")
    val profileTitle = tr("প্রোফাইল সম্পাদনা", "Edit Profile")
    val profileSub = trContent(user.department)
    val settingsTitle = tr("সেটিংস, রিডার ও নিরাপত্তা", "Settings, Reader & Security")
    val settingsSub = tr("ফন্ট, পাসওয়ার্ড ও অ্যাকাউন্ট", "Reader defaults, password & account")
    val syncTitle = tr("সার্ভারের সাথে সিঙ্ক করুন", "Sync with Server")
    val syncSub = if (state.isRealtimeConnected) tr("রিয়েল-টাইম যুক্ত", "Real-time connected") else tr("ম্যানুয়াল সিঙ্ক", "Tap to sync now")

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Profile card
        item {
            SparcScholarlyCard {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    SparcAvatarCircle(
                        name = displayName,
                        avatarUrl = user.avatarUrl,
                        size = 54.dp
                    )
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = displayName,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = p.text
                        )
                        Text(
                            text = "${user.role.shortLabel(state.appLanguage)} · ${trContent(user.department)}",
                            fontSize = 12.5.sp,
                            color = p.muted
                        )
                        Text(
                            text = "${user.gamificationPoints} pts · ${user.readingStreakDays}d · ৳${user.walletBalanceBdt.toInt()}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.primary
                        )
                    }
                }
            }
        }

        // Theme & Language controls
        item {
            SparcScholarlyCard {
                Text(themeTitle, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = p.text)
                SparcThemeModeSelector(
                    currentMode = state.uiCustomization.themeMode,
                    onSelectMode = { repository.setThemeMode(it) }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.6f))
                Text(langLabel, fontSize = 12.sp, color = p.muted, fontWeight = FontWeight.Medium)
                SparcSegmentedPills(
                    options = listOf("English", "বাংলা"),
                    selectedIndex = if (state.appLanguage == "bn") 1 else 0,
                    onSelect = { idx -> repository.setAppLanguage(if (idx == 1) "bn" else "en") }
                )
            }
        }

        // Clean Navigation List Card
        item {
            SparcScholarlyCard(compact = true) {
                SparcListRowItem(
                    icon = Icons.Default.EditNote,
                    title = researchTitle,
                    subtitle = researchSub,
                    onClick = { section = MeSection.RESEARCH }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.5f))
                SparcListRowItem(
                    icon = Icons.Default.EmojiEvents,
                    title = leaderTitle,
                    subtitle = leaderSub,
                    onClick = { section = MeSection.LEADERBOARD }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.5f))
                SparcListRowItem(
                    icon = Icons.Default.AccountBalanceWallet,
                    title = walletTitle,
                    subtitle = walletSub,
                    trailingText = "৳${user.walletBalanceBdt.toInt()}",
                    onClick = { section = MeSection.WALLET }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.5f))
                SparcListRowItem(
                    icon = Icons.Default.Groups,
                    title = dirTitle,
                    subtitle = dirSub,
                    onClick = { section = MeSection.DIRECTORY }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.5f))
                SparcListRowItem(
                    icon = Icons.Default.Person,
                    title = profileTitle,
                    subtitle = profileSub,
                    onClick = { section = MeSection.PROFILE_EDIT }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.5f))
                SparcListRowItem(
                    icon = Icons.Default.Settings,
                    title = settingsTitle,
                    subtitle = settingsSub,
                    onClick = { section = MeSection.SETTINGS }
                )
                HorizontalDivider(color = p.border.copy(alpha = 0.5f))
                SparcListRowItem(
                    icon = Icons.Default.Sync,
                    title = syncTitle,
                    subtitle = syncSub,
                    onClick = { scope.launch { repository.syncFromSupabaseNow(silent = false) } }
                )
            }
        }
    }
}
