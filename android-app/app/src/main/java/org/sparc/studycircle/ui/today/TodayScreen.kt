package org.sparc.studycircle.ui.today

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.media.SparcStudyAlarmScheduler
import org.sparc.studycircle.core.model.PersonalStudyAlarmConfig
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.SparcBookCoverImage
import org.sparc.studycircle.ui.components.SparcScholarlyCard
import org.sparc.studycircle.ui.components.SparcStatTile
import org.sparc.studycircle.ui.components.SparcV5HeroCard

@Composable
fun TodayScreen(
    state: SparcAppState,
    onContinueReading: (bookId: String) -> Unit,
    onOpenCircle: () -> Unit,
    onOpenPractice: (openLive: Boolean) -> Unit,
    onOpenLeaderboard: () -> Unit,
    onOpenPromoBookBatch: (bookId: String) -> Unit = {},
    onUpdatePersonalAlarm: (PersonalStudyAlarmConfig) -> Unit = {}
) {
    val p = LocalSparcPalette.current
    val context = LocalContext.current
    var announcementDismissed by remember { mutableStateOf(false) }

    val activeCircle = remember(state.circles, state.activeCircleId, state.currentUser.id) {
        state.circles.find { it.id == state.activeCircleId }
            ?: state.circles.firstOrNull { state.currentUser.id in it.memberIds }
            ?: state.circles.firstOrNull()
    }

    val activeBook = remember(state.books, activeCircle) {
        activeCircle?.let { c -> state.books.find { it.id == c.bookId } }
            ?: state.books.firstOrNull()
    }

    val joinedBookIds = remember(state.circles, state.unlockedBookIds, state.currentUser.id) {
        state.unlockedBookIds + state.circles.filter { state.currentUser.id in it.memberIds }.map { it.bookId }
    }

    val promoBooks = remember(state.books, joinedBookIds) {
        val unjoined = state.books.filter { it.id !in joinedBookIds }
        if (unjoined.isNotEmpty()) unjoined else state.books.filter { it.id != activeBook?.id }
    }

    var promoSlideIndex by remember { mutableIntStateOf(0) }
    LaunchedEffect(promoBooks.size) {
        if (promoBooks.size > 1) {
            while (true) {
                delay(5500L)
                promoSlideIndex = (promoSlideIndex + 1) % promoBooks.size
            }
        }
    }

    var alarmHour by remember(state.personalAlarm.hour) { mutableIntStateOf(state.personalAlarm.hour) }
    var alarmMin by remember(state.personalAlarm.minute) { mutableIntStateOf(state.personalAlarm.minute) }
    var alarmLabel by remember(state.personalAlarm.label) { mutableStateOf(state.personalAlarm.label) }
    var showAlarmEditor by remember { mutableStateOf(false) }

    val cohortGate = remember(
        activeCircle,
        activeBook,
        state.publicMemberChapterStages,
        state.myChapterProgress,
        state.currentUser
    ) {
        SparcDomainEngine.evaluateCohortGate(
            circle = activeCircle,
            book = activeBook,
            publicMemberChapterStages = state.publicMemberChapterStages,
            myProgress = state.myChapterProgress,
            user = state.currentUser
        )
    }

    val currentChapter = remember(activeBook, cohortGate.currentGroupChapter) {
        activeBook?.chapters?.find { it.chapterNo == cohortGate.currentGroupChapter }
            ?: activeBook?.chapters?.firstOrNull()
    }

    val myProgressFraction = remember(state.myChapterProgress, currentChapter) {
        val chNo = currentChapter?.chapterNo ?: 1
        val step = state.myChapterProgress[chNo]?.stage?.step ?: 1
        ((step - 1).toFloat() / 5f).coerceIn(0f, 1f)
    }

    val nextSession = remember(state.sessions, activeCircle?.id) {
        activeCircle?.let { c -> state.sessions.firstOrNull { it.circleId == c.id } }
            ?: state.sessions.firstOrNull()
    }

    val noticeText = tr(
        state.appCustomization.announcementBannerBn,
        state.appCustomization.announcementBannerEn
    )

    val continueEyebrow = tr("পড়া চালিয়ে যান", "CONTINUE READING")
    val continueCta = tr("পড়া চালিয়ে যান →", "Continue Reading →")
    val emptyLibraryTitle = tr("এখনো কোনো বই নেই", "Your library is waiting")
    val emptyLibraryBody = tr(
        "শুরু করতে Read ট্যাব থেকে আপনার প্রথম বই নির্বাচন করুন।",
        "Open the Read tab to pick or upload your first academic book."
    )
    val browseReadText = tr("বই দেখুন", "Browse Books")
    val cohortLabel = tr("স্টাডি ব্যাচ অগ্রগতি", "Study Batch Progress")
    val streakLabel = tr("পাঠের স্ট্রিক", "Reading Streak")
    val gateMetHint = tr("লক্ষ্য পূর্ণ · পরের অধ্যায় খোলা", "Goal met · Next unlocked")
    val gatePendingHint = tr(
        "${cohortGate.completedMembers}/${cohortGate.totalMembers} জন · ৮০% হলে পরের অধ্যায়",
        "${cohortGate.completedMembers}/${cohortGate.totalMembers} done · Unlocks at 80%"
    )
    val streakUnit = tr("${state.currentUser.readingStreakDays} দিন", "${state.currentUser.readingStreakDays}d")
    val streakHint = tr(
        "${state.currentUser.gamificationPoints} পয়েন্ট · দৈনিক ${state.currentUser.dailyReadingGoalMinutes} মি.",
        "${state.currentUser.gamificationPoints} pts · ${state.currentUser.dailyReadingGoalMinutes}m goal"
    )
    val liveTitle = tr("পরবর্তী লাইভ সেশন", "Next Live Session")
    val liveOpenText = tr("রুম খুলুন", "Open Room")
    val noLiveText = tr(
        "এখনো কোনো লাইভ সেশন নির্ধারিত হয়নি।",
        "No scheduled live session yet."
    )
    val exerciseTitle = tr("আজকের অনুশীলনী", "Today's Exercise")
    val exerciseStartText = tr("অনুশীলন", "Practice")
    val noExerciseText = tr(
        "বই যুক্ত হলে অধ্যায়ের অনুশীলনী এখানে দেখাবে।",
        "Select a book to start chapter exercises."
    )
    val chPrefix = tr("অধ্যায়", "Chapter")

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (state.appCustomization.showAnnouncementBanner && noticeText.isNotBlank() && !announcementDismissed) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = p.accentSoft,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Campaign,
                            contentDescription = null,
                            tint = p.accent,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = noticeText,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Medium,
                            color = p.accentText,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(
                            onClick = { announcementDismissed = true },
                            modifier = Modifier.size(24.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "Dismiss",
                                tint = p.accentText,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }
        }

        item {
            if (activeBook != null) {
                val heroTitle = if (currentChapter != null) {
                    "${trContent(activeBook.title)} — $chPrefix ${currentChapter.chapterNo}"
                } else {
                    trContent(activeBook.title)
                }
                val heroSub = currentChapter?.let { trContent(it.title) } ?: trContent(activeBook.author)
                SparcV5HeroCard(
                    eyebrow = continueEyebrow,
                    title = heroTitle,
                    subtitle = heroSub,
                    progressFraction = myProgressFraction,
                    ctaText = continueCta,
                    onCtaClick = { onContinueReading(activeBook.id) },
                    coverUrl = activeBook.coverUrl,
                    coverAuthor = activeBook.author
                )
            } else {
                SparcScholarlyCard {
                    Text(emptyLibraryTitle, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = p.text)
                    Text(emptyLibraryBody, fontSize = 13.sp, color = p.muted)
                    OutlinedButton(
                        onClick = { onContinueReading("") },
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Text(browseReadText)
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                SparcStatTile(
                    label = cohortLabel,
                    value = "${cohortGate.percent}% / ${cohortGate.thresholdPercent}%",
                    hint = if (cohortGate.gateMet) gateMetHint else gatePendingHint,
                    modifier = Modifier.weight(1f),
                    onClick = onOpenCircle
                )
                SparcStatTile(
                    label = streakLabel,
                    value = streakUnit,
                    hint = streakHint,
                    modifier = Modifier.weight(1f),
                    onClick = onOpenLeaderboard
                )
            }
        }

        // Auto-Sliding Book Study Batches Promotion Banner Carousel
        if (promoBooks.isNotEmpty()) {
            item {
                val promoBook = promoBooks[promoSlideIndex % promoBooks.size]
                val isFirstBatchFree = joinedBookIds.isEmpty() && promoBook.isFreeBatchEligible
                val badgeText = if (isFirstBatchFree) {
                    tr("🎁 ১ম বইয়ের ব্যাচ সম্পূর্ণ ফ্রি!", "🎁 1st Book Study Batch FREE!")
                } else {
                    tr(
                        promoBook.promoBadgeBn.ifBlank { "✨ নতুন স্টাডি ব্যাচে ভর্তি চলছে" },
                        promoBook.promoBadgeEn.ifBlank { "✨ New Study Batch Enrolling" }
                    )
                }
                val headlineText = tr(
                    promoBook.promoHeadlineBn.ifBlank {
                        "সহপাঠী ও মেন্টরের সাথে স্টাডি ব্যাচে যুক্ত হয়ে বইটি শেষ করুন!"
                    },
                    promoBook.promoHeadlineEn.ifBlank {
                        "Join peers & mentors in an active Study Batch for this book!"
                    }
                )

                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = p.card,
                    border = BorderStroke(1.dp, p.primary.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            SparcBookCoverImage(
                                coverUrl = promoBook.coverUrl,
                                title = promoBook.title,
                                author = promoBook.author,
                                width = 62.dp,
                                height = 88.dp,
                                cornerRadius = 10.dp
                            )
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = p.primarySoft
                                ) {
                                    Text(
                                        text = badgeText,
                                        color = p.primarySoftText,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                                Text(
                                    text = promoBook.title,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.5.sp,
                                    color = p.text,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = headlineText,
                                    fontSize = 11.5.sp,
                                    color = p.muted,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                promoBooks.forEachIndexed { idx, _ ->
                                    Box(
                                        modifier = Modifier
                                            .size(if (idx == promoSlideIndex % promoBooks.size) 16.dp else 6.dp, 6.dp)
                                            .clip(CircleShape)
                                            .background(
                                                if (idx == promoSlideIndex % promoBooks.size) p.primary
                                                else p.border
                                            )
                                            .clickable { promoSlideIndex = idx }
                                    )
                                }
                            }
                            Button(
                                onClick = { onOpenPromoBookBatch(promoBook.id) },
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 7.dp)
                            ) {
                                Text(
                                    text = if (isFirstBatchFree) {
                                        tr("ফ্রি ব্যাচে যোগ দিন →", "Join Free Batch →")
                                    } else {
                                        tr("স্টাডি ব্যাচে যোগ দিন →", "Join Study Batch →")
                                    },
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }

        // Personal Study Alarm Set from User's Own Mobile Phone
        item {
            val formattedTime = "%02d:%02d".format(alarmHour, alarmMin)
            val alarmCardTitle = tr("নিজের মোবাইলে ব্যক্তিগত স্টাডি অ্যালার্ম", "Personal Mobile Study Alarm")
            val alarmCardHint = if (state.personalAlarm.enabled) {
                tr("প্রতিদিন $formattedTime-এ অ্যালার্ম সক্রিয় আছে", "Daily study alarm active at $formattedTime")
            } else {
                tr("প্রতিদিনের পড়ার রিমাইন্ডার বা ফোনের ক্লক অ্যালার্ম সেট করুন", "Set a daily reading alarm in-app or in your phone's Clock app")
            }

            SparcScholarlyCard(compact = true) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clickable { showAlarmEditor = !showAlarmEditor },
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.Alarm,
                            contentDescription = null,
                            tint = p.primary,
                            modifier = Modifier.size(22.dp)
                        )
                        Column {
                            Text(alarmCardTitle, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = p.text)
                            Text(alarmCardHint, fontSize = 11.5.sp, color = p.muted)
                        }
                    }
                    Switch(
                        checked = state.personalAlarm.enabled,
                        onCheckedChange = { enabled ->
                            onUpdatePersonalAlarm(
                                PersonalStudyAlarmConfig(
                                    enabled = enabled,
                                    hour = alarmHour,
                                    minute = alarmMin,
                                    label = alarmLabel
                                )
                            )
                        }
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = { showAlarmEditor = !showAlarmEditor },
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("⏰ $formattedTime · ${tr("সময় বদলান", "Adjust Time")}", fontSize = 11.5.sp)
                    }
                    Button(
                        onClick = {
                            SparcStudyAlarmScheduler.openSystemPhoneClockAlarm(
                                context = context,
                                hour = alarmHour,
                                minute = alarmMin,
                                label = alarmLabel
                            )
                        },
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("📲 ফোনের ক্লক অ্যালার্ম", "📲 Set Phone Clock"), fontSize = 11.5.sp)
                    }
                }

                if (showAlarmEditor) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedButton(
                                onClick = { alarmHour = (alarmHour + 23) % 24 },
                                shape = RoundedCornerShape(10.dp)
                            ) { Text("− Hr") }
                            Text(
                                text = "%02d : %02d".format(alarmHour, alarmMin),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 16.sp,
                                color = p.text
                            )
                            OutlinedButton(
                                onClick = { alarmHour = (alarmHour + 1) % 24 },
                                shape = RoundedCornerShape(10.dp)
                            ) { Text("+ Hr") }
                            OutlinedButton(
                                onClick = { alarmMin = (alarmMin + 15) % 60 },
                                shape = RoundedCornerShape(10.dp)
                            ) { Text("+15m") }
                        }
                        OutlinedTextField(
                            value = alarmLabel,
                            onValueChange = { alarmLabel = it },
                            label = { Text(tr("অ্যালার্ম নোট", "Alarm Label")) },
                            singleLine = true,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = {
                                onUpdatePersonalAlarm(
                                    PersonalStudyAlarmConfig(
                                        enabled = true,
                                        hour = alarmHour,
                                        minute = alarmMin,
                                        label = alarmLabel
                                    )
                                )
                                showAlarmEditor = false
                            },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(tr("✓ দৈনিক অ্যালার্ম সংরক্ষণ করুন", "✓ Save Daily Study Alarm"))
                        }
                    }
                }
            }
        }

        item {
            SparcScholarlyCard(compact = true) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(liveTitle, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = p.text)
                        if (nextSession != null) {
                            Text(
                                text = trContent(nextSession.title),
                                fontSize = 13.sp,
                                color = p.text
                            )
                            Text(
                                text = "${trContent(nextSession.scheduleLabel)} · ${trContent(nextSession.presenterName)}",
                                fontSize = 11.5.sp,
                                color = p.muted
                            )
                        } else {
                            Text(noLiveText, fontSize = 12.sp, color = p.muted)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    OutlinedButton(
                        onClick = { onOpenPractice(true) },
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Text(liveOpenText, fontSize = 12.sp)
                    }
                }
            }
        }

        item {
            SparcScholarlyCard(compact = true) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(exerciseTitle, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = p.text)
                        if (currentChapter != null) {
                            Text(
                                text = "$chPrefix ${currentChapter.chapterNo}: ${trContent(currentChapter.title)}",
                                fontSize = 13.sp,
                                color = p.text
                            )
                            Text(
                                text = "${currentChapter.questions.size} questions · ${currentChapter.totalMarks} marks",
                                fontSize = 11.5.sp,
                                color = p.muted
                            )
                        } else {
                            Text(noExerciseText, fontSize = 12.sp, color = p.muted)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    OutlinedButton(
                        onClick = { onOpenPractice(false) },
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Text(exerciseStartText, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}
