package org.sparc.studycircle.ui.today

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.SparcScholarlyCard
import org.sparc.studycircle.ui.components.SparcStatTile
import org.sparc.studycircle.ui.components.SparcV5HeroCard

@Composable
fun TodayScreen(
    state: SparcAppState,
    onContinueReading: (bookId: String) -> Unit,
    onOpenCircle: () -> Unit,
    onOpenPractice: (openLive: Boolean) -> Unit,
    onOpenLeaderboard: () -> Unit
) {
    val p = LocalSparcPalette.current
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

    // Precompute translated labels outside LazyColumn scope
    val continueEyebrow = tr("পড়া চালিয়ে যান", "CONTINUE READING")
    val continueCta = tr("পড়া চালিয়ে যান →", "Continue Reading →")
    val emptyLibraryTitle = tr("এখনো কোনো বই নেই", "Your library is waiting")
    val emptyLibraryBody = tr(
        "শুরু করতে Read ট্যাব থেকে আপনার প্রথম বই নির্বাচন করুন।",
        "Open the Read tab to pick or upload your first academic book."
    )
    val browseReadText = tr("বই দেখুন", "Browse Books")
    val cohortLabel = tr("সার্কেল অগ্রগতি", "Circle Cohort")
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
                    onCtaClick = { onContinueReading(activeBook.id) }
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
