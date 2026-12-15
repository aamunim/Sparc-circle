package org.sparc.studycircle.ui.assessment

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.random.Random
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.model.*
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.SparcCrimson
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.circle.CircleDiscussionSection
import org.sparc.studycircle.ui.components.*

private data class QuestionUiMeta(
    val key: String,
    val emoji: String,
    val labelBn: String,
    val labelEn: String,
    val placeholderBn: String,
    val placeholderEn: String
)

private fun resolveQuestionMeta(q: AssessmentQuestion): QuestionUiMeta {
    val raw = q.categoryLabel.trim().lowercase()
    val sec = q.sectionCode.trim().uppercase()
    val kind = when {
        raw.contains("fill") || sec == "A" -> "fill_blank"
        raw.contains("one") || sec == "B" -> "one_word"
        raw.contains("true") || raw.contains("false") || sec == "D" -> "true_false"
        raw.contains("match") || sec == "E" -> "matching"
        raw.contains("mcq") || raw.contains("multiple") || sec == "C" -> "mcq"
        raw.contains("compare") || sec == "G" -> "compare"
        raw.contains("scenario") || raw.contains("case") || sec == "H" -> "scenario"
        raw.contains("applic") || sec == "I" -> "application"
        raw.contains("critical") || sec == "J" -> "critical_thinking"
        q.isAutoScored && q.options.isEmpty() -> "fill_blank"
        q.isAutoScored -> "mcq"
        else -> "short_answer"
    }
    return when (kind) {
        "fill_blank" -> QuestionUiMeta(
            "fill_blank", "✏️", "শূন্যস্থান পূরণ", "Fill in the Blank",
            "শূন্যস্থানের সঠিক শব্দ বা সংখ্যা লিখুন…", "Type the missing word or number…"
        )
        "one_word" -> QuestionUiMeta(
            "one_word", "🔤", "এক কথায় উত্তর", "One Word",
            "এক শব্দে বা সংক্ষিপ্ত পরিভাষায় উত্তর দিন…", "Enter one word or short term…"
        )
        "true_false" -> QuestionUiMeta(
            "true_false", "⚖️", "সত্য / মিথ্যা", "True / False", "", ""
        )
        "matching" -> QuestionUiMeta(
            "matching", "🔗", "মিলকরণ", "Matching",
            "উদাহরণ: 1-c, 2-d, 3-a, 4-b", "Example: 1-c, 2-d, 3-a, 4-b"
        )
        "mcq" -> QuestionUiMeta(
            "mcq", "🔘", "বহুনির্বাচনী (MCQ)", "MCQ", "", ""
        )
        "compare" -> QuestionUiMeta(
            "compare", "⚖️", "তুলনামূলক বিশ্লেষণ", "Compare",
            "তুলনার প্রতিটি মানদণ্ড উল্লেখ করে উত্তর লিখুন…", "Compare across each required dimension…"
        )
        "scenario" -> QuestionUiMeta(
            "scenario", "🧭", "পরিস্থিতিভিত্তিক কেস", "Scenario",
            "বইয়ের যুক্তি ও প্রমাণের আলোকে পরিস্থিতির জবাব দিন…", "Respond to the scenario using evidence from the chapter…"
        )
        "application" -> QuestionUiMeta(
            "application", "🛠️", "প্রায়োগিক অনুশীলন", "Application",
            "বাস্তব কাজে কীভাবে প্রয়োগ করবেন তা লিখুন…", "Explain how you will apply this in practice…"
        )
        "critical_thinking" -> QuestionUiMeta(
            "critical_thinking", "💡", "সমালোচনামূলক চিন্তন", "Critical Thinking",
            "যুক্তিসংগত মতামত, বাস্তবতা ও সমাধানের উপায় লিখুন…", "Share your reasoned view, context, and remedies…"
        )
        else -> QuestionUiMeta(
            "short_answer", "📝", "সংক্ষিপ্ত উত্তর", "Short Answer",
            "পাঠ্যবইয়ের আলোকে সংক্ষিপ্ত ও সুস্পষ্ট উত্তর লিখুন…", "Write a clear, concise analytical answer…"
        )
    }
}

private fun cleanQuestionPromptBn(q: AssessmentQuestion): String {
    var text = q.promptBn.trim()
    if (q.bookPageRef.isNotBlank()) {
        val esc = Regex.escape(q.bookPageRef.trim())
        text = text.replace(Regex("\\s*\\[$esc]\\s*$"), "").trim()
    }
    if (q.promptEn.isNotBlank()) {
        val suffix = "\n(${q.promptEn.trim()})"
        if (text.endsWith(suffix)) {
            text = text.removeSuffix(suffix).trim()
        }
    }
    return text.ifBlank { q.promptEn }
}

private fun parseNumberedItems(source: String): List<Pair<String, String>> {
    if (source.isBlank()) return emptyList()
    val matches = Regex("\\((\\d+)\\)\\s*([^(\\n|]+?)(?=\\s*\\(\\d+\\)|\\s*\\||\\n|$)").findAll(source)
    val seen = mutableSetOf<String>()
    val items = mutableListOf<Pair<String, String>>()
    for (m in matches) {
        val num = m.groupValues[1]
        val lbl = m.groupValues[2].trim().trim('|').trim().trimEnd('.', ';', ',')
        if (num.isNotBlank() && lbl.isNotBlank() && seen.add(num)) {
            items += num to lbl
        }
    }
    return items
}

/** Returns (number, English label, Bengali label) — each language parsed independently. */
private fun extractMatchingLeftItemsBilingual(q: AssessmentQuestion): List<Triple<String, String, String>> {
    val en = parseNumberedItems(q.promptEn)
    val bn = parseNumberedItems(q.promptBn).toMap()
    if (en.size >= 2) return en.map { (n, l) -> Triple(n, l, bn[n].orEmpty().takeIf { it != l }.orEmpty()) }
    val bnList = parseNumberedItems(q.promptBn)
    if (bnList.size >= 2) return bnList.map { (n, l) -> Triple(n, l, "") }
    val count = maxOf(q.options.size, q.maxMarks, 4)
    return (1..count).map { idx -> Triple(idx.toString(), "Item $idx", "বিষয় $idx") }
}

private fun extractMatchingLeftItems(q: AssessmentQuestion): List<Pair<String, String>> =
    extractMatchingLeftItemsBilingual(q).map { (n, en, _) -> n to en }

private fun extractRightChoiceKey(opt: String, idx: Int): Pair<String, String> {
    val m = Regex("^\\(([a-zA-Z])\\)\\s*(.*)$").find(opt.trim())
    return if (m != null) {
        m.groupValues[1].lowercase() to m.groupValues[2].trim()
    } else {
        ('a' + idx).toString() to opt.trim()
    }
}

private fun parseMatchingMap(raw: String): Map<String, String> =
    Regex("(\\d+)\\s*[-:=–>.)]+\\s*([a-zA-Z])")
        .findAll(raw)
        .associate { it.groupValues[1] to it.groupValues[2].lowercase() }

private fun serializeMatchingMap(items: List<Pair<String, String>>, map: Map<String, String>): String =
    items.mapNotNull { (num, _) -> map[num]?.let { "$num-$it" } }.joinToString(", ")

@Composable
fun AssessmentAndSessionScreen(
    state: SparcAppState,
    repository: SparcRepository,
    initialSubTab: Int = 0,
    subTabTriggerTick: Int = 0
) {
    var subTab by remember(initialSubTab, subTabTriggerTick) { mutableIntStateOf(initialSubTab) }
    val context = LocalContext.current
    val p = LocalSparcPalette.current

    val preferredCircle = state.circles.find { it.id == state.activeCircleId }
        ?: state.circles.firstOrNull { c ->
            state.books.find { it.id == c.bookId }?.chapters?.any { it.questions.isNotEmpty() } == true
        }
        ?: state.circles.firstOrNull()

    var selectedBookId by remember(preferredCircle?.bookId, state.books.size) {
        mutableStateOf(
            preferredCircle?.bookId
                ?: state.books.firstOrNull { b -> b.chapters.any { it.questions.isNotEmpty() } }?.id
                ?: state.books.firstOrNull()?.id.orEmpty()
        )
    }

    val book = state.books.find { it.id == selectedBookId }
        ?: state.books.firstOrNull { b -> b.chapters.any { it.questions.isNotEmpty() } }
        ?: state.books.firstOrNull()

    if (book == null || book.chapters.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize().padding(16.dp)) {
            SparcScholarlyCard {
                Text(
                    tr("📝 এখনো কোনো পাঠ অনুশীলনী সক্রিয় নেই", "📝 No Active Guided Reading & Practice Yet"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr(
                        "লাইব্রেরিতে বই ও অধ্যায়ের অনুশীলনী প্রকাশ করলে এখানে তাৎক্ষণিকভাবে দেখা যাবে।",
                        "Publish a book and chapter exercises in the Library to practice here."
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.muted
                )
            }
        }
        return
    }

    val circle = state.circles.find { it.id == state.activeCircleId && it.bookId == book.id }
        ?: state.circles.find { it.bookId == book.id && state.currentUser.id in it.memberIds }
        ?: state.circles.find { it.bookId == book.id }
        ?: preferredCircle
        ?: StudyCircleGroup(
            id = "",
            name = "${book.title} — স্টাডি সার্কেল",
            bookId = book.id,
            bookTitle = book.title,
            minMembersRequired = book.minMembersRequired,
            status = CircleStatus.ACTIVE,
            memberIds = listOf(state.currentUser.id)
        )

    val cohortGate = remember(
        circle,
        book,
        state.publicMemberChapterStages,
        state.myChapterProgress,
        state.currentUser
    ) {
        SparcDomainEngine.evaluateCohortGate(
            circle = circle,
            book = book,
            publicMemberChapterStages = state.publicMemberChapterStages,
            myProgress = state.myChapterProgress,
            user = state.currentUser
        )
    }

    var selectedChIdx by remember(book.id) {
        mutableIntStateOf(
            book.chapters.indexOfFirst { it.chapterNo == circle.currentGroupChapter }.coerceAtLeast(0)
        )
    }
    val rawChIdx = selectedChIdx.coerceIn(0, (book.chapters.size - 1).coerceAtLeast(0))
    val safeChIdx = if (!cohortGate.isManagerBypass && (book.chapters.getOrNull(rawChIdx)?.chapterNo ?: 1) > cohortGate.maxUnlockedChapterNo) {
        book.chapters.indexOfFirst { it.chapterNo <= cohortGate.maxUnlockedChapterNo }.coerceAtLeast(0)
    } else {
        rawChIdx
    }
    val chapter = book.chapters[safeChIdx]
    val progress = state.myChapterProgress[chapter.chapterNo]?.takeIf {
        circle.id.isBlank() || it.circleId == circle.id
    } ?: ChapterProgressState(
        id = "init",
        circleId = circle.id,
        userId = state.currentUser.id,
        chapterNo = chapter.chapterNo
    )

    var activeJitsiSession by remember { mutableStateOf<OnlineSessionItem?>(null) }
    var showAddQuestionSheet by remember { mutableStateOf(false) }
    var showTemplateImportSheet by remember { mutableStateOf(false) }

    val allUsersById = remember(state.currentUser, state.directoryMembers) {
        (listOf(state.currentUser) + state.directoryMembers).associateBy { it.id }
    }
    val canManageCircle = SparcDomainEngine.canUserManageCircle(state.currentUser, circle)
    val showMentorManage = canManageCircle || state.currentUser.role.isMentorOrAdmin
    val maxSubTab = if (showMentorManage) 2 else 1
    val safeSubTab = subTab.coerceIn(0, maxSubTab)

    Column(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
            SparcSegmentedPills(
                options = buildList {
                    add(tr("পাঠ অনুশীলনী", "Reading Practice"))
                    add(tr("লাইভ সেশন", "Live Session"))
                    if (showMentorManage) add(tr("ম্যানেজ", "Manage"))
                },
                selectedIndex = safeSubTab,
                onSelect = { subTab = it }
            )
        }

        when (safeSubTab) {
            0 -> QuizAndCalibrationView(
                state = state,
                circle = circle,
                cohortGate = cohortGate,
                canManageCircle = canManageCircle,
                allBooks = state.books,
                book = book,
                onSelectBook = { chosen ->
                    selectedBookId = chosen.id
                    state.circles.find { it.bookId == chosen.id }?.let { c ->
                        repository.selectActiveCircle(c.id)
                    }
                    selectedChIdx = 0
                },
                selectedChIdx = safeChIdx,
                onSelectChapter = { selectedChIdx = it },
                chapter = chapter,
                progress = progress,
                peerBuddyProfile = progress.peerBuddyId?.let { allUsersById[it] },
                canEditCurriculum = state.currentUser.role.isMentorOrAdmin,
                repository = repository,
                onOpenAddQuestion = { showAddQuestionSheet = true },
                onOpenTemplateImport = { showTemplateImportSheet = true }
            )
            1 -> LiveSessionAndClinicView(
                state = state,
                circle = circle,
                activeChapter = chapter,
                sessions = state.sessions,
                circleMembers = circle.memberIds.mapNotNull { allUsersById[it] }.ifEmpty { listOf(state.currentUser) + state.directoryMembers.take(4) },
                canAssignPresenter = canManageCircle,
                repository = repository,
                onJoinJitsi = { activeJitsiSession = it },
                onOpenExternal = { url ->
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                }
            )
            2 -> MentorGradingAndPeerBuddyView(
                state = state,
                circle = circle,
                chapter = chapter,
                allUsersById = allUsersById,
                repository = repository
            )
        }
    }

    if (showAddQuestionSheet) {
        CustomQuizQuestionBuilderSheet(
            book = book,
            chapter = chapter,
            repository = repository,
            onDismiss = { showAddQuestionSheet = false }
        )
    }

    if (showTemplateImportSheet) {
        ExerciseTemplateImporterSheet(
            book = book,
            initialChapterNo = chapter.chapterNo,
            repository = repository,
            onDismiss = { showTemplateImportSheet = false }
        )
    }

    activeJitsiSession?.let { sess ->
        val jitsiBase = state.appCustomization.customJitsiServerUrl.trim().trimEnd('/').ifBlank { "https://meet.jit.si" }
        InAppJitsiVideoDialog(
            session = sess,
            jitsiBaseUrl = jitsiBase,
            displayName = trContent(state.currentUser.name),
            pdfFiles = state.liveSessionFiles.filter { it.circleId == circle.id && it.chapterNo == chapter.chapterNo },
            onUploadPdfBytes = { fname, bytes ->
                if (circle.id.isNotBlank()) {
                    repository.uploadSessionSlidePdfAndSave(
                        circleId = circle.id,
                        chapterNo = chapter.chapterNo,
                        fileName = fname,
                        bytes = bytes,
                        presenterUserId = sess.presenterUserId
                    )
                }
            },
            onOpenPdf = { url -> runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } },
            onDismiss = { activeJitsiSession = null }
        )
    }
}

private fun formatTimerMmSs(totalSec: Int): String {
    val safe = totalSec.coerceAtLeast(0)
    val m = safe / 60
    val s = safe % 60
    return "${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}"
}

private fun formatCountdownRemaining(diffMs: Long, isEn: Boolean): String {
    if (diffMs <= 0L) return if (isEn) "Unlocking now..." else "এখনই আনলক হচ্ছে..."
    val totalSec = diffMs / 1000L
    val hrs = totalSec / 3600L
    val mins = (totalSec % 3600L) / 60L
    val secs = totalSec % 60L
    return if (isEn) {
        if (hrs > 0) "${hrs}h ${mins}m ${secs}s" else "${mins}m ${secs}s"
    } else {
        if (hrs > 0) "${hrs} ঘণ্টা ${mins} মি. ${secs} সে." else "${mins} মি. ${secs} সে."
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuizAndCalibrationView(
    state: SparcAppState,
    circle: StudyCircleGroup,
    cohortGate: CohortGateStatus,
    canManageCircle: Boolean,
    allBooks: List<BookItem>,
    book: BookItem,
    onSelectBook: (BookItem) -> Unit,
    selectedChIdx: Int,
    onSelectChapter: (Int) -> Unit,
    chapter: ChapterItem,
    progress: ChapterProgressState,
    peerBuddyProfile: UserProfile?,
    canEditCurriculum: Boolean,
    repository: SparcRepository,
    onOpenAddQuestion: () -> Unit,
    onOpenTemplateImport: () -> Unit
) {
    val p = LocalSparcPalette.current
    var cohortLockNotice by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val isSubmitted = progress.stage.step >= ProgressStage.EXERCISES_SUBMITTED.step
    var reattemptMode by remember(chapter.id, progress.reattemptUsed) { mutableStateOf(false) }

    var uiStage by remember(chapter.id, isSubmitted) {
        mutableStateOf(if (isSubmitted) "result" else "launchpad")
    }
    var playerViewMode by remember(chapter.id) { mutableStateOf("card") } // "card" | "sheet"
    var currentQIdx by remember(chapter.id) { mutableIntStateOf(0) }
    var flaggedIds by remember(chapter.id) { mutableStateOf(setOf<String>()) }
    var instantOutcomes by remember(chapter.id) { mutableStateOf(mapOf<String, InstantQuestionCheckOutcome>()) }
    var checkingQuestionId by remember(chapter.id) { mutableStateOf<String?>(null) }
    var showSubmitConfirmCard by remember(chapter.id) { mutableStateOf(false) }
    var resultFilterTab by remember(chapter.id) { mutableIntStateOf(0) } // 0=all, 1=wrong, 2=calibration

    var draftAnswers by remember(chapter.id) {
        mutableStateOf(progress.submittedAnswers)
    }
    var submittedQuestionIds by remember(chapter.id) {
        mutableStateOf(progress.submittedAnswers.filterValues { it.isNotBlank() }.keys)
    }
    LaunchedEffect(progress.submittedAnswers) {
        if (progress.submittedAnswers.isNotEmpty()) {
            draftAnswers = progress.submittedAnswers + draftAnswers.filterValues { it.isNotBlank() }
            submittedQuestionIds = submittedQuestionIds + progress.submittedAnswers.filterValues { it.isNotBlank() }.keys
        }
    }
    val displayNoById = remember(chapter.questions) {
        chapter.questions.mapIndexed { idx, qItem -> qItem.id to (idx + 1) }.toMap()
    }

    var nowEpochMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val isAnswerReleased = chapter.isAnswerReleased(nowEpochMs)

    // Live 1s ticker for Scheduled Release Countdown + Auto-Sync on Release
    var syncedAfterCountdownUnlock by remember(chapter.id) { mutableStateOf(false) }
    LaunchedEffect(chapter.id, chapter.quizMode, chapter.answerKeyPublished, chapter.answerPublishAtEpochMs) {
        while (true) {
            delay(1000L)
            nowEpochMs = System.currentTimeMillis()
            if (chapter.quizMode == QuizReleaseMode.DELAYED_PUBLISH &&
                !chapter.answerKeyPublished &&
                chapter.answerPublishAtEpochMs != null &&
                nowEpochMs >= chapter.answerPublishAtEpochMs &&
                !syncedAfterCountdownUnlock
            ) {
                syncedAfterCountdownUnlock = true
                repository.syncFromSupabaseNow(silent = true)
            }
        }
    }

    // Countdown Timer for Timed Quiz Mode
    var remainingQuizSec by remember(chapter.id, chapter.quizTimeLimitMinutes) {
        mutableIntStateOf(chapter.quizTimeLimitMinutes.coerceAtLeast(0) * 60)
    }
    LaunchedEffect(uiStage, chapter.id, chapter.quizTimeLimitMinutes, isSubmitted, reattemptMode) {
        val activeAttempt = uiStage == "player" && (!isSubmitted || reattemptMode)
        if (activeAttempt && chapter.quizTimeLimitMinutes > 0) {
            while (remainingQuizSec > 0) {
                delay(1000L)
                remainingQuizSec -= 1
            }
            if (remainingQuizSec <= 0 && (!isSubmitted || reattemptMode)) {
                if (!isSubmitted && progress.stage.step < ProgressStage.READING_COMPLETED.step) {
                    repository.declareReadingCompleted(chapter)
                }
                repository.submitExercises(chapter, draftAnswers, isReattempt = reattemptMode)
                reattemptMode = false
                uiStage = "result"
            }
        }
    }

    val defaultOutcomes = listOf(
        tr("মূল তাত্ত্বিক ধারণা অনুধাবন", "Core theoretical concepts"),
        tr("প্রমাণ ও উদাহরণ বিশ্লেষণ", "Evidence & example analysis"),
        tr("নিজস্ব সমালোচনামূলক মূল্যায়ন", "Independent critical evaluation")
    )
    val outcomesList = chapter.learningOutcomes.ifEmpty { defaultOutcomes }

    var loRatings by remember(chapter.id, progress.selfRatings, outcomesList.size) {
        mutableStateOf(
            if (progress.selfRatings.size == outcomesList.size) {
                progress.selfRatings
            } else {
                List(outcomesList.size) { idx -> progress.selfRatings.getOrElse(idx) { 4 } }
            }
        )
    }

    val fallbackSections = listOf(
        ChapterSection("sec-1", tr("প্রথম অংশ: মূল ধারণা ও পটভূমি", "Part 1: Core Concepts & Context"), "", emptyList()),
        ChapterSection("sec-2", tr("দ্বিতীয় অংশ: তাত্ত্বিক কাঠামো ও প্রমাণ", "Part 2: Framework & Evidence"), "", emptyList()),
        ChapterSection("sec-3", tr("তৃতীয় অংশ: বাস্তব প্রয়োগ ও সারসংক্ষেপ", "Part 3: Practical Application & Summary"), "", emptyList())
    )
    val checklistSections = chapter.sections.ifEmpty { fallbackSections }

    val autoQuestions = remember(chapter.questions) { chapter.questions.filter { it.isAutoScored } }
    val openQuestions = remember(chapter.questions) { chapter.questions.filter { !it.isAutoScored } }
    val autoMaxMarks = remember(autoQuestions) { autoQuestions.sumOf { it.maxMarks } }
    val openMaxMarks = remember(openQuestions) { openQuestions.sumOf { it.maxMarks } }
    val answeredCount = remember(draftAnswers, chapter.questions) {
        chapter.questions.count { !draftAnswers[it.id].isNullOrBlank() }
    }

    // Category Counts for Launchpad 6 Pastel Cards
    val catCounts = remember(chapter.questions) {
        var fill = 0
        var oneWord = 0
        var mcq = 0
        var tf = 0
        var match = 0
        var open = 0
        chapter.questions.forEach { q ->
            when (resolveQuestionMeta(q).key) {
                "fill_blank" -> fill++
                "one_word" -> oneWord++
                "mcq" -> mcq++
                "true_false" -> tf++
                "matching" -> match++
                else -> open++
            }
        }
        listOf(fill, oneWord, mcq, tf, match, open)
    }

    val checkedCount = checklistSections.count { it.id in progress.checkedSectionIds }
    val readingDone = progress.stage.step >= ProgressStage.READING_COMPLETED.step ||
        (checklistSections.isNotEmpty() && checkedCount >= checklistSections.size)
    val readinessPct = when {
        isSubmitted -> 1f
        readingDone -> 0.85f + (if (chapter.questions.isNotEmpty()) 0.15f * (answeredCount.toFloat() / chapter.questions.size) else 0.15f)
        checklistSections.isNotEmpty() -> (checkedCount.toFloat() / checklistSections.size.toFloat()).coerceIn(0f, 1f)
        else -> 0.5f
    }

    val isEnLang = tr("bn", "en") == "en"

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Multi-Book Selector (when > 1 book published)
        if (allBooks.size > 1) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(allBooks.size) { bIdx ->
                        val bk = allBooks[bIdx]
                        val picked = bk.id == book.id
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (picked) p.primarySoft else p.card,
                            border = BorderStroke(1.dp, if (picked) p.primary else p.border),
                            modifier = Modifier.clickable { onSelectBook(bk) }
                        ) {
                            Text(
                                text = "📚 ${bk.title}",
                                color = if (picked) p.primarySoftText else p.text,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                            )
                        }
                    }
                }
            }
        }

        // Chapter Selector + Authoring Actions
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                LazyRow(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(book.chapters.size) { idx ->
                        val ch = book.chapters[idx]
                        val locked = !cohortGate.isManagerBypass && ch.chapterNo > cohortGate.maxUnlockedChapterNo
                        val active = idx == selectedChIdx
                        val lockWarning = tr(
                            "🔒 অধ্যায় ${cohortGate.currentGroupChapter}-এ সার্কেলের ${cohortGate.completedMembers}/${cohortGate.totalMembers} জন (${cohortGate.percent}%) রিডিং প্র্যাকটিস শেষ করেছেন। ন্যূনতম ৮০% সম্পন্ন হলে অধ্যায় ${ch.chapterNo} আনলক হবে!",
                            "🔒 ${cohortGate.completedMembers}/${cohortGate.totalMembers} members (${cohortGate.percent}%) finished Ch ${cohortGate.currentGroupChapter} Reading Practice. Ch ${ch.chapterNo} unlocks at 80%."
                        )
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = when {
                                active -> p.primary
                                locked -> p.cardAlt
                                else -> p.card
                            },
                            border = BorderStroke(1.dp, if (active) p.primary else p.border),
                            modifier = Modifier.clickable {
                                if (locked) {
                                    cohortLockNotice = lockWarning
                                } else {
                                    cohortLockNotice = null
                                    onSelectChapter(idx)
                                }
                            }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                if (locked) {
                                    Icon(Icons.Default.Lock, contentDescription = null, tint = p.muted, modifier = Modifier.size(12.dp))
                                }
                                Text(
                                    tr("অধ্যায় ${ch.chapterNo} (${ch.questions.size})", "Ch ${ch.chapterNo} (${ch.questions.size})"),
                                    color = if (active) Color.White else if (locked) p.muted else p.text,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
                if (canEditCurriculum) {
                    Spacer(Modifier.width(6.dp))
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = p.cardAlt,
                        border = BorderStroke(1.dp, p.border),
                        modifier = Modifier.clickable { onOpenTemplateImport() }
                    ) {
                        Text(
                            tr("📋 টেমপ্লেট", "📋 Template"),
                            color = p.text,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp)
                        )
                    }
                    Spacer(Modifier.width(6.dp))
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = p.primarySoft,
                        modifier = Modifier.clickable { onOpenAddQuestion() }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Icon(Icons.Default.AddCircleOutline, contentDescription = null, tint = p.primarySoftText, modifier = Modifier.size(14.dp))
                            Text(tr("+ প্রশ্ন", "+ Add"), color = p.primarySoftText, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        // Cohort 80% Reading Practice Gate Banner
        if (circle.id.isNotBlank()) {
            item {
                SparcScholarlyCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            tr(
                                "📊 ব্যাচ গেট — অধ্যায় ${cohortGate.currentGroupChapter} (${cohortGate.completedMembers}/${cohortGate.totalMembers} জন)",
                                "📊 Batch Gate — Ch ${cohortGate.currentGroupChapter} (${cohortGate.completedMembers}/${cohortGate.totalMembers})"
                            ),
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = p.text
                        )
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = if (cohortGate.gateMet) p.primarySoft else p.accentSoft
                        ) {
                            Text(
                                "${cohortGate.percent}% / ৮০%",
                                color = if (cohortGate.gateMet) p.primarySoftText else p.accentText,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                    LinearProgressIndicator(
                        progress = { (cohortGate.percent / 100f).coerceIn(0f, 1f) },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(7.dp)
                            .clip(RoundedCornerShape(50)),
                        color = if (cohortGate.gateMet) p.primary else p.accent,
                        trackColor = p.border
                    )
                    cohortLockNotice?.let { warn ->
                        Text(warn, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = p.accentText)
                    }
                    if (canManageCircle && !cohortGate.gateMet) {
                        SparcPrimaryButton(
                            text = tr("🔓 পরবর্তী অধ্যায় আনলক করুন (মেন্টর ওভাররাইড)", "🔓 Force Unlock Next Chapter (Mentor)"),
                            onClick = { repository.evaluateCircleChapterProgression(circle.id, forceUnlock = true) }
                        )
                    }
                }
            }
        }

        // Stage Navigation Breadcrumb Pills (Launchpad -> Player -> Result)
        if (chapter.questions.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val stages = buildList {
                        add("launchpad" to tr("🚀 লঞ্চপ্যাড", "🚀 Launchpad"))
                        add("player" to tr("🎯 অনুশীলনী প্লেয়ার", "🎯 Quiz Player"))
                        if (isSubmitted) {
                            add("result" to tr("📊 ফলাফল ও উত্তরপত্র", "📊 Scorecard"))
                        }
                    }
                    stages.forEach { (code, label) ->
                        val active = uiStage == code
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (active) p.primary else p.cardAlt,
                            border = BorderStroke(1.dp, if (active) p.primary else p.border),
                            modifier = Modifier
                                .weight(1f)
                                .clickable { uiStage = code }
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.padding(vertical = 8.dp, horizontal = 6.dp)
                            ) {
                                Text(
                                    text = label,
                                    color = if (active) Color.White else p.text,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            }
        }

        if (peerBuddyProfile != null) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = p.primarySoft,
                    border = BorderStroke(1.dp, p.primary),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text(
                            tr("🤝 আপনার সহপাঠী সঙ্গী (Peer Buddy): ${trContent(peerBuddyProfile.name)}", "🤝 Your Peer Buddy: ${trContent(peerBuddyProfile.name)}"),
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.5.sp,
                            color = p.primarySoftText
                        )
                        Text(
                            tr("মেন্টর আপনার পাঠ সহায়তার জন্য তাকে যুক্ত করেছেন।", "Assigned by your Mentor to support your chapter progress."),
                            fontSize = 11.5.sp,
                            color = p.primarySoftText.copy(alpha = 0.85f)
                        )
                    }
                }
            }
        }

        if (chapter.questions.isEmpty()) {
            item {
                SparcScholarlyCard {
                    Text(
                        tr("অধ্যায় ${chapter.chapterNo}: ${chapter.title}", "Chapter ${chapter.chapterNo}: ${chapter.title}"),
                        style = MaterialTheme.typography.titleMedium,
                        color = p.primary
                    )
                    Text(
                        tr(
                            "এই অধ্যায়ে এখনো কোনো অনুশীলনী প্রশ্ন যোগ করা হয়নি। অন্য অধ্যায় নির্বাচন করুন অথবা টেমপ্লেট থেকে ইমপোর্ট করুন।",
                            "No exercise questions added for this chapter yet."
                        ),
                        fontSize = 13.sp,
                        color = p.muted
                    )
                }
            }
            return@LazyColumn
        }

        // ====================================================================
        // STAGE 1: EXERCISE LAUNCHPAD (MOCKUP 1)
        // ====================================================================
        if (uiStage == "launchpad") {
            item {
                SparcScholarlyCard {
                    // Active Quiz Mode + Timer + Pass Marks Pills
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        val (modeBg, modeFg) = when (chapter.quizMode) {
                            QuizReleaseMode.INSTANT_PER_QUESTION -> Color(0xFFD1FAE5) to Color(0xFF065F46)
                            QuizReleaseMode.INSTANT_ON_SUBMIT -> Color(0xFFDBEAFE) to Color(0xFF1E40AF)
                            QuizReleaseMode.DELAYED_PUBLISH -> Color(0xFFFEF3C7) to Color(0xFF92400E)
                        }
                        Surface(shape = RoundedCornerShape(50), color = modeBg) {
                            Text(
                                text = chapter.quizMode.label(if (isEnLang) "en" else "bn"),
                                color = modeFg,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }
                        Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                            Text(
                                text = if (chapter.quizTimeLimitMinutes > 0) {
                                    tr("⏱ সময়: ${chapter.quizTimeLimitMinutes} মিনিট", "⏱ Time: ${chapter.quizTimeLimitMinutes} min")
                                } else {
                                    tr("⏱ সময়সীমাহীন অনুশীলন", "⏱ Untimed Practice")
                                },
                                color = p.text,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                            )
                        }
                        Surface(shape = RoundedCornerShape(50), color = p.primarySoft) {
                            Text(
                                tr("🎯 পাস ${chapter.passMarks}/${chapter.totalMarks}", "🎯 Pass ${chapter.passMarks}/${chapter.totalMarks}"),
                                color = p.primarySoftText,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                            )
                        }
                    }

                    // Chapter Title + Circular Progress Ring
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                tr("অধ্যায় ${chapter.chapterNo}: ${chapter.title}", "Chapter ${chapter.chapterNo}: ${chapter.title}"),
                                style = MaterialTheme.typography.titleMedium,
                                color = p.text,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                tr(
                                    "মোট ${chapter.questions.size}টি প্রশ্ন • উত্তর দেওয়া হয়েছে $answeredCount/${chapter.questions.size}টি",
                                    "${chapter.questions.size} Questions • Answered $answeredCount/${chapter.questions.size}"
                                ),
                                fontSize = 12.sp,
                                color = p.muted
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(64.dp)) {
                            CircularProgressIndicator(
                                progress = { readinessPct },
                                modifier = Modifier.fillMaxSize(),
                                color = Color(0xFF10B981),
                                trackColor = p.border.copy(alpha = 0.35f),
                                strokeWidth = 6.dp
                            )
                            Text(
                                "${(readinessPct * 100).toInt()}%",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.5.sp,
                                color = p.text
                            )
                        }
                    }

                    // Reading Section Checklist
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = p.cardAlt,
                        border = BorderStroke(1.dp, p.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    tr("📖 পাঠ প্রস্তুতি চেকলিস্ট", "📖 Reading Readiness Checklist"),
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 12.5.sp,
                                    color = p.text
                                )
                                if (!readingDone) {
                                    Text(
                                        tr("✓ সব পড়া সম্পন্ন", "✓ Mark All Read"),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = p.primary,
                                        modifier = Modifier.clickable { repository.declareReadingCompleted(chapter) }
                                    )
                                } else {
                                    Text(
                                        tr("✓ পড়া সম্পন্ন", "✓ Reading Done"),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = Color(0xFF059669)
                                    )
                                }
                            }
                            checklistSections.forEach { sec ->
                                val done = readingDone || sec.id in progress.checkedSectionIds
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { repository.toggleChapterSection(chapter, sec.id) }
                                        .padding(vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Surface(
                                        shape = RoundedCornerShape(6.dp),
                                        color = if (done) Color(0xFF10B981) else p.card,
                                        border = BorderStroke(1.dp, if (done) Color(0xFF10B981) else p.border),
                                        modifier = Modifier.size(20.dp)
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            if (done) {
                                                Text("✓", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold)
                                            }
                                        }
                                    }
                                    Text(
                                        text = trContent(sec.title),
                                        fontSize = 12.sp,
                                        fontWeight = if (done) FontWeight.SemiBold else FontWeight.Normal,
                                        color = if (done) p.text else p.muted
                                    )
                                }
                            }
                        }
                    }

                    // 6 Pastel Category Stat Cards (2x3 Grid)
                    Text(
                        tr("🧩 প্রশ্নের ধরন ও নম্বর বিভাজন", "🧩 Question Categories & Breakdown"),
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 13.sp,
                        color = p.text
                    )
                    val pastelCards = listOf(
                        Triple("✏️", tr("শূন্যস্থান পূরণ", "Fill in Blank"), Triple(catCounts[0], Color(0xFFFEF3C7), Color(0xFF92400E))),
                        Triple("🔤", tr("এক কথায় উত্তর", "One Word"), Triple(catCounts[1], Color(0xFFE0F2FE), Color(0xFF075985))),
                        Triple("🔘", tr("বহুনির্বাচনী MCQ", "Multiple Choice"), Triple(catCounts[2], Color(0xFFEDE9FE), Color(0xFF5B21B6))),
                        Triple("⚖️", tr("সত্য / মিথ্যা", "True / False"), Triple(catCounts[3], Color(0xFFDCFCE7), Color(0xFF166534))),
                        Triple("🔗", tr("মিলকরণ", "Matching Pairs"), Triple(catCounts[4], Color(0xFFFCE7F3), Color(0xFF9D174D))),
                        Triple("💡", tr("বিশ্লেষণী (F–J)", "Analytical (F–J)"), Triple(catCounts[5], Color(0xFFFFEDD5), Color(0xFF9A3412)))
                    )
                    pastelCards.chunked(2).forEach { rowItems ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            rowItems.forEach { (emoji, titleTxt, statTriple) ->
                                val (cnt, bgCol, fgCol) = statTriple
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = bgCol,
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text("$emoji $titleTxt", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = fgCol, maxLines = 1)
                                            Text(
                                                tr("$cnt টি প্রশ্ন", "$cnt Questions"),
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.ExtraBold,
                                                color = fgCol
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Display Mode Switcher (Card Player vs Exam Sheet)
                    Text(
                        tr("🎛️ অনুশীলনী প্রদর্শনের ধরন বেছে নিন:", "🎛️ Choose Exercise Display Style:"),
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp,
                        color = p.muted
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf(
                            "card" to tr("🎯 কার্ড প্লেয়ার (১টি করে)", "🎯 Card Player (1 by 1)"),
                            "sheet" to tr("📄 এক্সাম শিট ভিউ", "📄 Exam Sheet View")
                        ).forEach { (modeKey, modeLbl) ->
                            val selected = playerViewMode == modeKey
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (selected) p.primarySoft else p.cardAlt,
                                border = BorderStroke(1.5.dp, if (selected) p.primary else p.border),
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { playerViewMode = modeKey }
                            ) {
                                Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 10.dp, horizontal = 8.dp)) {
                                    Text(
                                        text = modeLbl,
                                        color = if (selected) p.primarySoftText else p.text,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp
                                    )
                                }
                            }
                        }
                    }

                    // Launch CTA
                    SparcPrimaryButton(
                        text = when {
                            isSubmitted && !reattemptMode ->
                                tr("📊 জমাকৃত উত্তরপত্র ও ফলাফল দেখুন", "📊 View Submitted Receipt & Scorecard")
                            answeredCount > 0 ->
                                tr("▶ অনুশীলনী চালিয়ে যান ($answeredCount/${chapter.questions.size})", "▶ Continue Practice ($answeredCount/${chapter.questions.size})")
                            else ->
                                tr("▶ ইন্টারেক্টিভ অনুশীলনী শুরু করুন", "▶ Start Interactive Exercises")
                        },
                        onClick = {
                            if (isSubmitted && !reattemptMode) {
                                uiStage = "result"
                            } else {
                                if (remainingQuizSec <= 0 && chapter.quizTimeLimitMinutes > 0) {
                                    remainingQuizSec = chapter.quizTimeLimitMinutes * 60
                                }
                                uiStage = "player"
                            }
                        }
                    )
                }
            }
        }

        // ====================================================================
        // STAGE 2: INTERACTIVE CARD PLAYER & EXAM SHEET VIEW (MOCKUP 2)
        // ====================================================================
        if (uiStage == "player") {
            val safeQIdx = currentQIdx.coerceIn(0, (chapter.questions.size - 1).coerceAtLeast(0))
            val activeQuestion = chapter.questions[safeQIdx]
            val lockedInput = isSubmitted && !reattemptMode

            // Sticky Top Bar: Progress, Countdown Timer, View Toggle & Numbered Palette
            item {
                SparcScholarlyCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                tr(
                                    "উত্তর সম্পন্ন: $answeredCount / ${chapter.questions.size}টি",
                                    "Answered: $answeredCount / ${chapter.questions.size}"
                                ),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 13.sp,
                                color = p.text
                            )
                            LinearProgressIndicator(
                                progress = {
                                    (answeredCount.toFloat() / chapter.questions.size.coerceAtLeast(1).toFloat()).coerceIn(0f, 1f)
                                },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 6.dp)
                                    .height(7.dp)
                                    .clip(RoundedCornerShape(50)),
                                color = Color(0xFF10B981),
                                trackColor = p.border.copy(alpha = 0.35f)
                            )
                        }
                        if (chapter.quizTimeLimitMinutes > 0 && !lockedInput) {
                            Spacer(Modifier.width(10.dp))
                            val urgent = remainingQuizSec <= 60
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (urgent) Color(0xFFFEE2E2) else Color(0xFFFEF3C7)
                            ) {
                                Text(
                                    text = "⏱ ${formatTimerMmSs(remainingQuizSec)}",
                                    color = if (urgent) Color(0xFF991B1B) else Color(0xFF92400E),
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 12.5.sp,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = p.cardAlt,
                            border = BorderStroke(1.dp, p.border),
                            modifier = Modifier.clickable {
                                playerViewMode = if (playerViewMode == "card") "sheet" else "card"
                            }
                        ) {
                            Text(
                                text = if (playerViewMode == "card") tr("📄 শিট ভিউ", "📄 Sheet") else tr("🎯 কার্ড ভিউ", "🎯 Card"),
                                color = p.primary,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }

                    // Question Number Palette (1..N sequential — never missing numbers)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(chapter.questions.size) { qIdx ->
                            val qItem = chapter.questions[qIdx]
                            val isCurrent = playerViewMode == "card" && qIdx == safeQIdx
                            val isQSubmitted = qItem.id in submittedQuestionIds
                            val hasAns = !draftAnswers[qItem.id].isNullOrBlank()
                            val isFlagged = qItem.id in flaggedIds
                            val pillBg = when {
                                isCurrent -> p.primary
                                isFlagged -> Color(0xFFFEF3C7)
                                isQSubmitted -> Color(0xFF10B981)
                                hasAns -> Color(0xFFD1FAE5)
                                else -> p.cardAlt
                            }
                            val pillFg = when {
                                isCurrent -> Color.White
                                isFlagged -> Color(0xFF92400E)
                                isQSubmitted -> Color.White
                                hasAns -> Color(0xFF065F46)
                                else -> p.text
                            }
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = pillBg,
                                border = BorderStroke(1.dp, if (isCurrent) p.primary else p.border),
                                modifier = Modifier.clickable {
                                    currentQIdx = qIdx
                                    playerViewMode = "card"
                                }
                            ) {
                                Text(
                                    text = buildString {
                                        append(qIdx + 1)
                                        if (isFlagged) append("🚩")
                                        else if (isQSubmitted && !isCurrent) append("✓")
                                    },
                                    color = pillFg,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.5.sp,
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                }
            }

            if (playerViewMode == "card") {
                item(key = "card-player-${activeQuestion.id}") {
                    val curAns = draftAnswers[activeQuestion.id].orEmpty()
                    val chapterLocked = lockedInput || (reattemptMode && !activeQuestion.isAutoScored)
                    val isIndividuallySubmitted = !chapterLocked && (activeQuestion.id in submittedQuestionIds)
                    TemplateExerciseQuestionCard(
                        q = activeQuestion,
                        displayNo = safeQIdx + 1,
                        chapterFallbackPageRef = chapter.defaultPageRefLabel(),
                        currentAnswer = curAns,
                        isLocked = chapterLocked || isIndividuallySubmitted,
                        showUnlockedKey = isSubmitted && isAnswerReleased && !reattemptMode,
                        awardedMarks = if (isSubmitted && isAnswerReleased && !reattemptMode) progress.awardedMarksByQuestion[activeQuestion.id] else null,
                        openScore = progress.openQuestionScores[activeQuestion.id],
                        shuffleOptions = chapter.shuffleOptions,
                        shuffleSeed = chapter.id.hashCode() + activeQuestion.questionNo,
                        canSubmitIndividual = !chapterLocked,
                        isQuestionSubmitted = isIndividuallySubmitted,
                        onSubmitQuestion = {
                            if (curAns.isNotBlank()) {
                                repository.submitSingleQuestionAnswer(chapter, activeQuestion, curAns)
                                submittedQuestionIds = submittedQuestionIds + activeQuestion.id
                                if (safeQIdx < chapter.questions.lastIndex) {
                                    currentQIdx = safeQIdx + 1
                                }
                            }
                        },
                        onEditSubmittedQuestion = {
                            submittedQuestionIds = submittedQuestionIds - activeQuestion.id
                        },
                        onAnswerChange = { next ->
                            if (!chapterLocked && !isIndividuallySubmitted) {
                                draftAnswers = draftAnswers + (activeQuestion.id to next)
                            }
                        }
                    )
                }

                // Bottom Step-by-Step Navigation Bar: ← পূর্ববর্তী | 🚩 পরে দেখব | পরবর্তী →
                item {
                    val isFlagged = activeQuestion.id in flaggedIds
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { if (safeQIdx > 0) currentQIdx = safeQIdx - 1 },
                            enabled = safeQIdx > 0,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(tr("← পূর্ববর্তী", "← Prev"), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (isFlagged) Color(0xFFFEF3C7) else p.cardAlt,
                            border = BorderStroke(1.dp, if (isFlagged) Color(0xFFF59E0B) else p.border),
                            modifier = Modifier
                                .weight(1f)
                                .clickable {
                                    flaggedIds = if (isFlagged) flaggedIds - activeQuestion.id else flaggedIds + activeQuestion.id
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 11.dp)) {
                                Text(
                                    text = if (isFlagged) tr("🚩 ফ্ল্যাগ করা", "🚩 Flagged") else tr("🚩 পরে দেখব", "🚩 Review Later"),
                                    color = if (isFlagged) Color(0xFF92400E) else p.text,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
                                )
                            }
                        }

                        Button(
                            onClick = {
                                if (safeQIdx < chapter.questions.lastIndex) {
                                    currentQIdx = safeQIdx + 1
                                } else {
                                    showSubmitConfirmCard = true
                                }
                            },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(
                                text = if (safeQIdx < chapter.questions.lastIndex) tr("পরবর্তী →", "Next →") else tr("চূড়ান্ত জমা ✓", "Finish ✓"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            } else {
                // Continuous Exam Sheet Mode
                if (autoQuestions.isNotEmpty()) {
                    item {
                        Surface(shape = RoundedCornerShape(12.dp), color = p.primarySoft, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    tr("⚡ প্রথম ভাগ (A–E): অটো-মূল্যায়িত (${autoQuestions.size}টি)", "⚡ Part I (A–E): Auto-Scored (${autoQuestions.size})"),
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 12.5.sp,
                                    color = p.primarySoftText
                                )
                                Text(tr("মান: $autoMaxMarks", "Marks: $autoMaxMarks"), fontWeight = FontWeight.Bold, fontSize = 12.sp, color = p.primarySoftText)
                            }
                        }
                    }
                    items(autoQuestions.size, key = { "sheet-auto-${autoQuestions[it].id}" }) { idx ->
                        val q = autoQuestions[idx]
                        val curAns = draftAnswers[q.id].orEmpty()
                        val isIndividuallySubmitted = !lockedInput && (q.id in submittedQuestionIds)
                        TemplateExerciseQuestionCard(
                            q = q,
                            displayNo = displayNoById[q.id] ?: q.questionNo,
                            chapterFallbackPageRef = chapter.defaultPageRefLabel(),
                            currentAnswer = curAns,
                            isLocked = lockedInput || isIndividuallySubmitted,
                            showUnlockedKey = isSubmitted && isAnswerReleased && !reattemptMode,
                            awardedMarks = if (isSubmitted && isAnswerReleased && !reattemptMode) progress.awardedMarksByQuestion[q.id] else null,
                            openScore = null,
                            shuffleOptions = chapter.shuffleOptions,
                            shuffleSeed = chapter.id.hashCode() + q.questionNo,
                            canSubmitIndividual = !lockedInput,
                            isQuestionSubmitted = isIndividuallySubmitted,
                            onSubmitQuestion = {
                                if (curAns.isNotBlank()) {
                                    repository.submitSingleQuestionAnswer(chapter, q, curAns)
                                    submittedQuestionIds = submittedQuestionIds + q.id
                                }
                            },
                            onEditSubmittedQuestion = {
                                submittedQuestionIds = submittedQuestionIds - q.id
                            },
                            onAnswerChange = { next ->
                                if (!lockedInput && !isIndividuallySubmitted) {
                                    draftAnswers = draftAnswers + (q.id to next)
                                }
                            }
                        )
                    }
                }

                if (openQuestions.isNotEmpty()) {
                    item {
                        Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    tr("🎓 দ্বিতীয় ভাগ (F–J): বিশ্লেষণী প্রশ্ন (${openQuestions.size}টি)", "🎓 Part II (F–J): Analytical (${openQuestions.size})"),
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 12.5.sp,
                                    color = p.accentText
                                )
                                Text(tr("মান: $openMaxMarks", "Marks: $openMaxMarks"), fontWeight = FontWeight.Bold, fontSize = 12.sp, color = p.accentText)
                            }
                        }
                    }
                    items(openQuestions.size, key = { "sheet-open-${openQuestions[it].id}" }) { idx ->
                        val q = openQuestions[idx]
                        val curAns = draftAnswers[q.id].orEmpty()
                        val isIndividuallySubmitted = !isSubmitted && (q.id in submittedQuestionIds)
                        TemplateExerciseQuestionCard(
                            q = q,
                            displayNo = displayNoById[q.id] ?: q.questionNo,
                            chapterFallbackPageRef = chapter.defaultPageRefLabel(),
                            currentAnswer = curAns,
                            isLocked = isSubmitted || isIndividuallySubmitted,
                            showUnlockedKey = isSubmitted && isAnswerReleased,
                            awardedMarks = null,
                            openScore = progress.openQuestionScores[q.id],
                            shuffleOptions = false,
                            shuffleSeed = 0,
                            canSubmitIndividual = !isSubmitted,
                            isQuestionSubmitted = isIndividuallySubmitted,
                            onSubmitQuestion = {
                                if (curAns.isNotBlank()) {
                                    repository.submitSingleQuestionAnswer(chapter, q, curAns)
                                    submittedQuestionIds = submittedQuestionIds + q.id
                                }
                            },
                            onEditSubmittedQuestion = {
                                submittedQuestionIds = submittedQuestionIds - q.id
                            },
                            onAnswerChange = { next ->
                                if (!isSubmitted && !isIndividuallySubmitted) {
                                    draftAnswers = draftAnswers + (q.id to next)
                                }
                            }
                        )
                    }
                }
            }

            // Final Submit & LO Self-Calibration Card (Always visible in Sheet mode, or on last card / Finish click in Card mode)
            if (playerViewMode == "sheet" || safeQIdx == chapter.questions.lastIndex || showSubmitConfirmCard) {
                item {
                    SparcScholarlyCard {
                        Text(
                            tr("⭐ শিখনফল আত্মমূল্যায়ন ও চূড়ান্ত জমা", "⭐ LO Self-Calibration & Final Submit"),
                            style = MaterialTheme.typography.titleMedium,
                            color = p.text
                        )
                        if (flaggedIds.isNotEmpty()) {
                            Surface(shape = RoundedCornerShape(10.dp), color = Color(0xFFFEF3C7), modifier = Modifier.fillMaxWidth()) {
                                Text(
                                    tr("🚩 আপনি ${flaggedIds.size}টি প্রশ্ন রিভিউয়ের জন্য চিহ্নিত করেছেন।", "🚩 You flagged ${flaggedIds.size} question(s) for review."),
                                    color = Color(0xFF92400E),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(10.dp)
                                )
                            }
                        }
                        outcomesList.forEachIndexed { idx, outcome ->
                            val currentStar = loRatings.getOrElse(idx) { 4 }
                            Surface(shape = RoundedCornerShape(12.dp), color = p.cardAlt, modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(outcome, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.text)
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        (1..5).forEach { star ->
                                            Icon(
                                                imageVector = Icons.Default.Star,
                                                contentDescription = "$star stars",
                                                tint = if (star <= currentStar) Color(0xFFF59E0B) else p.muted.copy(alpha = 0.35f),
                                                modifier = Modifier
                                                    .size(22.dp)
                                                    .clickable {
                                                        val mutable = loRatings.toMutableList()
                                                        if (idx < mutable.size) mutable[idx] = star
                                                        loRatings = mutable
                                                    }
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        when {
                            !isSubmitted -> {
                                SparcPrimaryButton(
                                    text = if (chapter.quizMode == QuizReleaseMode.DELAYED_PUBLISH && !isAnswerReleased) {
                                        tr("🔒 উত্তরপত্র লক ও নিরাপদে জমা দিন ($answeredCount/${chapter.questions.size})", "🔒 Lock & Submit Answers ($answeredCount/${chapter.questions.size})")
                                    } else {
                                        tr("✅ অনুশীলনী জমা দিন ও ফলাফল দেখুন ($answeredCount/${chapter.questions.size})", "✅ Submit Exercises & View Scorecard ($answeredCount/${chapter.questions.size})")
                                    },
                                    onClick = {
                                        if (progress.stage.step < ProgressStage.READING_COMPLETED.step) {
                                            repository.declareReadingCompleted(chapter)
                                        }
                                        repository.submitExercises(chapter, draftAnswers, isReattempt = false)
                                        repository.submitSelfRatings(chapter, loRatings)
                                        uiStage = "result"
                                    }
                                )
                            }
                            reattemptMode -> {
                                SparcPrimaryButton(
                                    text = tr("🔄 পুনঃচেষ্টা জমা দিন (১/১ সুযোগ)", "🔄 Submit Reattempt (1/1 Chance)"),
                                    onClick = {
                                        repository.submitExercises(chapter, draftAnswers, isReattempt = true)
                                        reattemptMode = false
                                        uiStage = "result"
                                    }
                                )
                            }
                            else -> {
                                SparcPrimaryButton(
                                    text = tr("📊 ফলাফল স্ক্রিনে ফিরে যান", "📊 Back to Scorecard"),
                                    onClick = { uiStage = "result" }
                                )
                            }
                        }
                    }
                }
            }
        }

        // ====================================================================
        // STAGE 3: RESULT VIEW — DELAYED LOCK RECEIPT vs VISUAL SCORECARD (MOCKUP 3)
        // ====================================================================
        if (uiStage == "result") {
            if (!isAnswerReleased) {
                // CASE A: DELAYED PUBLISH LOCKED SUBMISSION RECEIPT (Mockup 3 Left)
                item {
                    SparcScholarlyCard(borderColor = Color(0xFFF59E0B)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Surface(
                                shape = CircleShape,
                                color = Color(0xFFFEF3C7),
                                modifier = Modifier.size(52.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text("🛡️", fontSize = 24.sp)
                                }
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    tr("✅ আপনার উত্তরপত্র নিরাপদে জমা হয়েছে!", "✅ Your Answer Sheet is Safely Submitted!"),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = p.text,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                Text(
                                    tr(
                                        "অধ্যায় ${chapter.chapterNo} • মোট জমাকৃত উত্তর: $answeredCount / ${chapter.questions.size}টি",
                                        "Chapter ${chapter.chapterNo} • Submitted Answers: $answeredCount / ${chapter.questions.size}"
                                    ),
                                    fontSize = 12.sp,
                                    color = p.muted
                                )
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = Color(0xFFFFFBEB),
                            border = BorderStroke(1.dp, Color(0xFFFCD34D)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    tr("🔒 উত্তরপত্র ও নম্বর বর্তমানে গোপন রাখা হয়েছে", "🔒 Answer Key & Scores Are Currently Locked"),
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 13.sp,
                                    color = Color(0xFF92400E)
                                )
                                if (chapter.answerPublishAtEpochMs != null) {
                                    val diff = chapter.answerPublishAtEpochMs - nowEpochMs
                                    Text(
                                        tr(
                                            "⏳ উত্তরপত্র ও ফলাফল প্রকাশিত হবে: ${formatCountdownRemaining(diff, false)} (${chapter.answerPublishAtLabel})",
                                            "⏳ Unlocks in: ${formatCountdownRemaining(diff, true)} (${chapter.answerPublishAtLabel})"
                                        ),
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.5.sp,
                                        color = Color(0xFFB45309)
                                    )
                                } else {
                                    Text(
                                        tr(
                                            "মেন্টর বা অ্যাডমিন উত্তরপত্র পাবলিশ করার সাথে সাথেই আপনার অ্যাপে রিয়েল-টাইমে ফলাফল ও সঠিক উত্তর আনলক হয়ে যাবে।",
                                            "Your scorecard and answer key will unlock automatically in real time as soon as the Mentor/Admin publishes results."
                                        ),
                                        fontSize = 12.sp,
                                        color = Color(0xFF92400E)
                                    )
                                }
                            }
                        }
                    }
                }

                // Student's own submitted answers (read-only receipt without leaking answer keys)
                items(chapter.questions.size, key = { "locked-rec-${chapter.questions[it].id}" }) { idx ->
                    val q = chapter.questions[idx]
                    TemplateExerciseQuestionCard(
                        q = q,
                        displayNo = idx + 1,
                        chapterFallbackPageRef = chapter.defaultPageRefLabel(),
                        currentAnswer = draftAnswers[q.id].orEmpty(),
                        isLocked = true,
                        showUnlockedKey = false,
                        awardedMarks = null,
                        openScore = null,
                        shuffleOptions = false,
                        shuffleSeed = 0,
                        canSubmitIndividual = false,
                        isQuestionSubmitted = true,
                        onSubmitQuestion = {},
                        onEditSubmittedQuestion = {},
                        onAnswerChange = {}
                    )
                }
            } else {
                // CASE B: UNLOCKED VISUAL ANALYTICS SCORECARD (Mockup 3 Right)
                val effectiveAwardedByQ = chapter.questions.filter { it.isAutoScored }.associate { q ->
                    val stored = progress.awardedMarksByQuestion[q.id]
                    val computed = stored ?: SparcDomainEngine.gradeAutoQuestions(
                        listOf(q),
                        mapOf(q.id to draftAnswers[q.id].orEmpty())
                    ).autoScore
                    q.id to computed
                }
                val totalAutoEarned = if (progress.autoScore > 0 || effectiveAwardedByQ.values.sum() == 0) {
                    progress.autoScore
                } else {
                    effectiveAwardedByQ.values.sum()
                }
                val autoPct = if (autoMaxMarks > 0) (totalAutoEarned.toFloat() / autoMaxMarks.toFloat()).coerceIn(0f, 1f) else 1f
                val wrongQuestions = chapter.questions.filter { q ->
                    q.isAutoScored && (effectiveAwardedByQ[q.id] ?: 0) < q.maxMarks
                }

                item {
                    SparcScholarlyCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(14.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.size(82.dp)) {
                                CircularProgressIndicator(
                                    progress = { autoPct },
                                    modifier = Modifier.fillMaxSize(),
                                    color = if (autoPct >= 0.6f) Color(0xFF10B981) else Color(0xFFF59E0B),
                                    trackColor = p.border.copy(alpha = 0.35f),
                                    strokeWidth = 8.dp
                                )
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Text(
                                        "${(autoPct * 100).toInt()}%",
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 16.sp,
                                        color = p.text
                                    )
                                    Text(
                                        "$totalAutoEarned/$autoMaxMarks",
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = p.muted
                                    )
                                }
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    tr("🎉 ফলাফল ও উত্তরপত্র আনলক হয়েছে!", "🎉 Scorecard & Answer Key Unlocked!"),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = p.primary,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                Text(
                                    tr(
                                        "অটো-স্কোর (A–E): $totalAutoEarned / $autoMaxMarks • মেন্টর স্কোর (F–J): ${progress.supervisorScore?.let { "$it / $openMaxMarks" } ?: "অপেক্ষমাণ"}",
                                        "Auto (A–E): $totalAutoEarned / $autoMaxMarks • Mentor (F–J): ${progress.supervisorScore?.let { "$it / $openMaxMarks" } ?: "Pending"}"
                                    ),
                                    fontSize = 12.sp,
                                    color = p.text,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }

                        // Horizontal Category Accuracy Bars
                        val groupBars = listOf(
                            Triple(
                                tr("✏️ শূন্যস্থান ও এক কথায় (A–B)", "✏️ Fill & One-Word (A–B)"),
                                autoQuestions.filter { resolveQuestionMeta(it).key in listOf("fill_blank", "one_word") },
                                Color(0xFF2563EB)
                            ),
                            Triple(
                                tr("🔘 MCQ ও সত্য/মিথ্যা (C–D)", "🔘 MCQ & True/False (C–D)"),
                                autoQuestions.filter { resolveQuestionMeta(it).key in listOf("mcq", "true_false") },
                                Color(0xFF7C3AED)
                            ),
                            Triple(
                                tr("🔗 মিলকরণ (E)", "🔗 Matching (E)"),
                                autoQuestions.filter { resolveQuestionMeta(it).key == "matching" },
                                Color(0xFF0D9488)
                            )
                        )
                        groupBars.forEach { (barTitle, qList, barColor) ->
                            if (qList.isNotEmpty()) {
                                val earned = qList.sumOf { effectiveAwardedByQ[it.id] ?: 0 }
                                val max = qList.sumOf { it.maxMarks }.coerceAtLeast(1)
                                val ratio = (earned.toFloat() / max.toFloat()).coerceIn(0f, 1f)
                                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(barTitle, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = p.text)
                                        Text("$earned / $max", fontSize = 11.5.sp, fontWeight = FontWeight.ExtraBold, color = barColor)
                                    }
                                    LinearProgressIndicator(
                                        progress = { ratio },
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(6.dp)
                                            .clip(RoundedCornerShape(50)),
                                        color = barColor,
                                        trackColor = p.border.copy(alpha = 0.3f)
                                    )
                                }
                            }
                        }

                        if (!progress.reattemptUsed && autoQuestions.isNotEmpty()) {
                            OutlinedButton(
                                onClick = {
                                    reattemptMode = true
                                    currentQIdx = 0
                                    uiStage = "player"
                                },
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    tr("অটো-কুইজ পুনঃচেষ্টা করুন (১ বার সুযোগ)", "Reattempt Auto-Quiz (1 Chance)"),
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.5.sp
                                )
                            }
                        }

                        // Result Filter Tabs: সব প্রশ্ন | শুধু ভুল উত্তর | শিখনফল রেটিং
                        SparcSegmentedPills(
                            options = listOf(
                                tr("সব প্রশ্ন (${chapter.questions.size})", "All (${chapter.questions.size})"),
                                tr("শুধু ভুল (${wrongQuestions.size})", "Wrong (${wrongQuestions.size})"),
                                tr("⭐ শিখনফল", "⭐ LO Rating")
                            ),
                            selectedIndex = resultFilterTab,
                            onSelect = { resultFilterTab = it }
                        )
                    }
                }

                when (resultFilterTab) {
                    2 -> {
                        item {
                            SparcScholarlyCard {
                                Text(
                                    tr("⭐ শিখনফল আত্মমূল্যায়ন (LO Self-Calibration)", "⭐ Learning Objective Self-Calibration"),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = p.text
                                )
                                outcomesList.forEachIndexed { idx, outcome ->
                                    val currentStar = loRatings.getOrElse(idx) { 4 }
                                    Surface(shape = RoundedCornerShape(12.dp), color = p.cardAlt, modifier = Modifier.fillMaxWidth()) {
                                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text(outcome, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.text)
                                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                (1..5).forEach { star ->
                                                    Icon(
                                                        imageVector = Icons.Default.Star,
                                                        contentDescription = "$star stars",
                                                        tint = if (star <= currentStar) Color(0xFFF59E0B) else p.muted.copy(alpha = 0.35f),
                                                        modifier = Modifier
                                                            .size(22.dp)
                                                            .clickable {
                                                                val mutable = loRatings.toMutableList()
                                                                if (idx < mutable.size) mutable[idx] = star
                                                                loRatings = mutable
                                                            }
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                                SparcPrimaryButton(
                                    text = tr("⭐ শিখনফল রেটিং সংরক্ষণ করুন", "⭐ Save Self-Calibration Ratings"),
                                    onClick = { repository.submitSelfRatings(chapter, loRatings) }
                                )
                            }
                        }
                    }

                    else -> {
                        val displayList = if (resultFilterTab == 1) wrongQuestions else chapter.questions
                        if (displayList.isEmpty()) {
                            item {
                                SparcScholarlyCard {
                                    Text(
                                        tr("🎉 অভিনন্দন! অটো-স্কোরড অংশে আপনার কোনো ভুল উত্তর নেই!", "🎉 Awesome! You have zero wrong auto-scored answers!"),
                                        fontWeight = FontWeight.Bold,
                                        color = Color(0xFF059669)
                                    )
                                }
                            }
                        } else {
                            items(displayList.size, key = { "res-q-${displayList[it].id}" }) { idx ->
                                val q = displayList[idx]
                                TemplateExerciseQuestionCard(
                                    q = q,
                                    displayNo = displayNoById[q.id] ?: (idx + 1),
                                    chapterFallbackPageRef = chapter.defaultPageRefLabel(),
                                    currentAnswer = draftAnswers[q.id].orEmpty(),
                                    isLocked = true,
                                    showUnlockedKey = true,
                                    awardedMarks = if (q.isAutoScored) effectiveAwardedByQ[q.id] else null,
                                    openScore = progress.openQuestionScores[q.id],
                                    shuffleOptions = false,
                                    shuffleSeed = 0,
                                    canSubmitIndividual = false,
                                    isQuestionSubmitted = true,
                                    onSubmitQuestion = {},
                                    onEditSubmittedQuestion = {},
                                    onAnswerChange = {}
                                )
                            }
                        }
                    }
                }
            }
        }

        if (uiStage == "launchpad" || uiStage == "result") {
            item(key = "gamified-arcade-${chapter.id}") {
                GamifiedPracticeArenaSection(
                    state = state,
                    circle = circle,
                    chapter = chapter,
                    progress = progress,
                    isAnswerReleased = isAnswerReleased,
                    repository = repository
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TemplateExerciseQuestionCard(
    q: AssessmentQuestion,
    displayNo: Int = q.questionNo,
    chapterFallbackPageRef: String = "",
    currentAnswer: String,
    isLocked: Boolean,
    showUnlockedKey: Boolean,
    awardedMarks: Int?,
    openScore: Int?,
    shuffleOptions: Boolean,
    shuffleSeed: Int,
    canSubmitIndividual: Boolean,
    isQuestionSubmitted: Boolean,
    onSubmitQuestion: () -> Unit,
    onEditSubmittedQuestion: () -> Unit,
    onAnswerChange: (String) -> Unit
) {
    val p = LocalSparcPalette.current
    val meta = remember(q.id, q.categoryLabel, q.sectionCode, q.options.size) { resolveQuestionMeta(q) }
    val primaryBn = remember(q.id, q.promptBn, q.promptEn, q.bookPageRef) { cleanQuestionPromptBn(q) }
    val showEn = q.promptEn.isNotBlank() && q.promptEn.trim() != primaryBn.trim()
    val effectivePageRef = remember(q.id, q.bookPageRef, q.promptBn, q.promptEn, chapterFallbackPageRef) {
        val direct = q.bookPageRef.trim()
        if (direct.isNotBlank()) {
            direct
        } else {
            val m = Regex("\\[((?:pp?\\.?|পৃষ্ঠা|পৃ\\.?|PDF)\\s*[^\\[\\]]+)]", RegexOption.IGNORE_CASE)
                .find("${q.promptBn} ${q.promptEn}")
            m?.groupValues?.getOrNull(1)?.trim()?.takeIf { it.isNotBlank() } ?: chapterFallbackPageRef.trim()
        }
    }

    val displayedOptions = remember(q.id, q.options, shuffleOptions, shuffleSeed) {
        if (shuffleOptions && meta.key == "mcq" && q.options.size > 1) {
            q.options.shuffled(Random(shuffleSeed))
        } else {
            q.options
        }
    }

    val diffLower = q.difficulty.lowercase()
    val diffBadge = when {
        diffLower.contains("easy") -> tr("🟢 সহজ", "🟢 Easy")
        diffLower.contains("challeng") || diffLower.contains("hard") -> tr("🔴 কঠিন", "🔴 Challenging")
        else -> tr("🟡 মাঝারি", "🟡 Moderate")
    }
    val domainBadge = if (q.domain.lowercase().contains("prac")) {
        tr("🛠️ প্রায়োগিক", "🛠️ Practical")
    } else {
        tr("📘 তাত্ত্বিক", "📘 Theoretical")
    }

    SparcScholarlyCard {
        // Metadata Chips Row
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Surface(shape = RoundedCornerShape(50), color = Color(0xFF0F172A)) {
                Text(
                    tr("প্রশ্ন $displayNo", "Q$displayNo"),
                    color = Color.White,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                )
            }
            Surface(shape = RoundedCornerShape(50), color = p.primarySoft) {
                Text(
                    "${meta.emoji} ${tr("অংশ ${q.sectionCode} • ${meta.labelBn}", "Sec ${q.sectionCode} • ${meta.labelEn}")}",
                    color = p.primarySoftText,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                )
            }
            if (effectivePageRef.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = p.accentSoft,
                    border = BorderStroke(0.8.dp, p.accentText.copy(alpha = 0.25f))
                ) {
                    Text(
                        "📖 ${tr("বইয়ের পৃষ্ঠা:", "Book Page:")} $effectivePageRef",
                        color = p.accentText,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                    )
                }
            }
            Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                Text(diffBadge, color = p.text, fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            }
            Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                Text(domainBadge, color = p.text, fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            }
            Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                Text(tr("মান: ${q.maxMarks}", "Marks: ${q.maxMarks}"), color = p.text, fontSize = 10.5.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            }
            if (showUnlockedKey && q.isAutoScored && awardedMarks != null) {
                val ok = awardedMarks >= q.maxMarks
                val partial = awardedMarks in 1 until q.maxMarks
                val bg = when {
                    ok -> Color(0xFFD1FAE5)
                    partial -> Color(0xFFFEF3C7)
                    else -> Color(0xFFFEE2E2)
                }
                val fg = when {
                    ok -> Color(0xFF065F46)
                    partial -> Color(0xFF92400E)
                    else -> Color(0xFF991B1B)
                }
                val label = when {
                    ok -> tr("✓ সঠিক (+$awardedMarks/${q.maxMarks})", "✓ Correct (+$awardedMarks/${q.maxMarks})")
                    partial -> tr("⚡ আংশিক (+$awardedMarks/${q.maxMarks})", "⚡ Partial (+$awardedMarks/${q.maxMarks})")
                    else -> tr("✗ ভুল (0/${q.maxMarks})", "✗ Wrong (0/${q.maxMarks})")
                }
                Surface(shape = RoundedCornerShape(50), color = bg) {
                    Text(label, color = fg, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp))
                }
            } else if (showUnlockedKey && !q.isAutoScored) {
                Surface(shape = RoundedCornerShape(50), color = Color(0xFFE0F2FE)) {
                    Text(
                        if (openScore != null) tr("🎓 মেন্টর: $openScore/${q.maxMarks}", "🎓 Mentor: $openScore/${q.maxMarks}")
                        else tr("⏳ মেন্টর মূল্যায়নাধীন", "⏳ Pending Mentor"),
                        color = Color(0xFF075985),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                    )
                }
            }
        }

        // Bilingual Question Prompt — English first (dark, bold), Bengali translation second (muted)
        val enPrompt = q.promptEn.trim()
        val hasEn = enPrompt.isNotBlank()
        val bnMuted = p.muted.copy(alpha = 0.78f)
        if (meta.key == "fill_blank") {
            val fillDisplay = currentAnswer.trim().ifBlank { tr(" [ শূন্যস্থান ] ", " [ blank ] ") }
            val lead = if (hasEn) enPrompt else primaryBn
            val annotatedLead = buildAnnotatedString {
                val parts = lead.split(Regex("_{2,}"))
                parts.forEachIndexed { i, seg ->
                    append(seg)
                    if (i < parts.lastIndex) {
                        withStyle(
                            SpanStyle(
                                color = if (currentAnswer.isNotBlank()) p.primary else Color(0xFFB45309),
                                background = if (currentAnswer.isNotBlank()) p.primarySoft else Color(0xFFFEF3C7),
                                fontWeight = FontWeight.ExtraBold
                            )
                        ) {
                            append(" $fillDisplay ")
                        }
                    }
                }
            }
            Text(annotatedLead, style = MaterialTheme.typography.titleMedium, color = p.text, fontWeight = FontWeight.Bold)
            if (hasEn && showEn) {
                Text(
                    primaryBn.replace(Regex("_{2,}"), "[ ${currentAnswer.trim().ifBlank { "____" }} ]"),
                    fontSize = 12.5.sp,
                    color = bnMuted
                )
            }
        } else {
            Text(
                if (hasEn) enPrompt else primaryBn,
                style = MaterialTheme.typography.titleMedium,
                color = p.text,
                fontWeight = FontWeight.Bold
            )
            if (hasEn && showEn) {
                Text(primaryBn, fontSize = 12.5.sp, color = bnMuted)
            }
        }

        // Question Input Widget for All 10 Template Types
        when (meta.key) {
            "fill_blank" -> {
                OutlinedTextField(
                    value = currentAnswer,
                    onValueChange = onAnswerChange,
                    enabled = !isLocked,
                    singleLine = true,
                    label = { Text(tr("✏️ শূন্যস্থানের শব্দ বা সংখ্যা লিখুন", "✏️ Fill in the missing word/number")) },
                    placeholder = { Text(tr(meta.placeholderBn, meta.placeholderEn)) },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            "one_word" -> {
                OutlinedTextField(
                    value = currentAnswer,
                    onValueChange = onAnswerChange,
                    enabled = !isLocked,
                    singleLine = true,
                    label = { Text(tr("🔤 এক শব্দে উত্তর লিখুন", "🔤 One-word / short term answer")) },
                    placeholder = { Text(tr(meta.placeholderBn, meta.placeholderEn)) },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            "true_false" -> {
                val norm = currentAnswer.trim().lowercase()
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    listOf(
                        "True" to tr("✓ সত্য (True)", "✓ True"),
                        "False" to tr("✗ মিথ্যা (False)", "✗ False")
                    ).forEach { (valCode, label) ->
                        val selected = if (valCode == "True") {
                            norm == "true" || norm == "সত্য"
                        } else {
                            norm == "false" || norm == "মিথ্যা"
                        }
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = if (selected) p.primary else p.cardAlt,
                            border = BorderStroke(1.dp, if (selected) p.primary else p.border),
                            modifier = Modifier
                                .weight(1f)
                                .clickable(enabled = !isLocked) { onAnswerChange(valCode) }
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.padding(vertical = 12.dp, horizontal = 8.dp)
                            ) {
                                Text(
                                    text = label,
                                    color = if (selected) Color.White else p.text,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp
                                )
                            }
                        }
                    }
                }
            }

            "matching" -> {
                val leftItemsBi = remember(q.id, q.promptEn, q.promptBn) { extractMatchingLeftItemsBilingual(q) }
                val leftItems = remember(leftItemsBi) { leftItemsBi.map { it.first to it.second } }
                val rightChoices = remember(q.id, q.options) {
                    (q.options.ifEmpty { listOf("(a)", "(b)", "(c)", "(d)") })
                        .mapIndexed { idx, s -> extractRightChoiceKey(s, idx) }
                }
                val pairMap = remember(currentAnswer) { parseMatchingMap(currentAnswer) }
                val rowCount = maxOf(leftItemsBi.size, rightChoices.size)

                // 3-Column Cross-Matching Table: Column A | Match | Column B
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = p.card,
                    border = BorderStroke(1.dp, p.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(p.primarySoft, RoundedCornerShape(10.dp))
                                .padding(vertical = 6.dp, horizontal = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(tr("কলাম A", "Column A"), modifier = Modifier.weight(0.42f), fontWeight = FontWeight.ExtraBold, fontSize = 11.5.sp, color = p.primarySoftText)
                            Text(tr("মিল", "Match"), modifier = Modifier.weight(0.16f), fontWeight = FontWeight.ExtraBold, fontSize = 11.5.sp, color = p.primarySoftText, textAlign = TextAlign.Center)
                            Text(tr("কলাম B", "Column B"), modifier = Modifier.weight(0.42f), fontWeight = FontWeight.ExtraBold, fontSize = 11.5.sp, color = p.primarySoftText)
                        }
                        for (i in 0 until rowCount) {
                            val left = leftItemsBi.getOrNull(i)
                            val right = rightChoices.getOrNull(i)
                            val pickedKey = left?.let { pairMap[it.first] }.orEmpty()
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(IntrinsicSize.Min),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                // Column A cell
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (left != null) p.cardAlt else Color.Transparent,
                                    border = if (left != null) BorderStroke(1.dp, if (pickedKey.isNotBlank()) p.primary else p.border) else null,
                                    modifier = Modifier.weight(0.42f).fillMaxHeight()
                                ) {
                                    if (left != null) {
                                        Column(modifier = Modifier.padding(8.dp)) {
                                            Text("(${left.first}) ${left.second}", fontWeight = FontWeight.Bold, fontSize = 12.5.sp, color = p.text)
                                            if (left.third.isNotBlank()) {
                                                Text(left.third, fontSize = 11.sp, color = p.muted.copy(alpha = 0.78f))
                                            }
                                        }
                                    }
                                }
                                // Connector / picker cell
                                Box(modifier = Modifier.weight(0.16f), contentAlignment = Alignment.Center) {
                                    if (left != null) {
                                        var menuOpen by remember(q.id, left.first) { mutableStateOf(false) }
                                        Surface(
                                            shape = RoundedCornerShape(50),
                                            color = if (pickedKey.isNotBlank()) p.primary else p.card,
                                            border = BorderStroke(1.dp, if (pickedKey.isNotBlank()) p.primary else p.border),
                                            modifier = Modifier.clickable(enabled = !isLocked) { menuOpen = true }
                                        ) {
                                            Text(
                                                if (pickedKey.isNotBlank()) "→ ${pickedKey.uppercase()}" else "→ ?",
                                                color = if (pickedKey.isNotBlank()) Color.White else p.muted,
                                                fontWeight = FontWeight.ExtraBold,
                                                fontSize = 12.sp,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                                            )
                                        }
                                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                                            rightChoices.forEach { (rKey, rTxt) ->
                                                DropdownMenuItem(
                                                    text = { Text("${rKey.uppercase()}  ·  $rTxt", fontSize = 12.sp, maxLines = 2) },
                                                    onClick = {
                                                        val next = pairMap + (left.first to rKey)
                                                        onAnswerChange(serializeMatchingMap(leftItems, next))
                                                        menuOpen = false
                                                    }
                                                )
                                            }
                                        }
                                    }
                                }
                                // Column B cell
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (right != null) p.primarySoft.copy(alpha = 0.45f) else Color.Transparent,
                                    border = if (right != null) BorderStroke(1.dp, p.primary.copy(alpha = 0.3f)) else null,
                                    modifier = Modifier.weight(0.42f).fillMaxHeight()
                                ) {
                                    if (right != null) {
                                        Row(modifier = Modifier.padding(8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Surface(shape = RoundedCornerShape(6.dp), color = p.primary) {
                                                Text(
                                                    right.first.uppercase(),
                                                    color = Color.White,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    fontSize = 11.sp,
                                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp)
                                                )
                                            }
                                            Text(right.second, fontSize = 12.sp, color = p.text, fontWeight = FontWeight.Medium)
                                        }
                                    }
                                }
                            }
                        }
                        if (pairMap.isNotEmpty()) {
                            Text(
                                tr("✅ আপনার মিল: ", "✅ Your pairs: ") + serializeMatchingMap(leftItems, pairMap).uppercase(),
                                fontSize = 11.5.sp,
                                color = p.primary,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }

            "mcq" -> {
                displayedOptions.forEachIndexed { oIdx, opt ->
                    val letter = ('A' + oIdx)
                    val selected = currentAnswer == opt
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = if (selected) p.primary else p.cardAlt,
                        border = BorderStroke(1.dp, if (selected) p.primary else p.border),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(enabled = !isLocked) { onAnswerChange(opt) }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(24.dp)
                                    .clip(CircleShape)
                                    .background(if (selected) Color.White.copy(alpha = 0.22f) else p.primarySoft),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    "$letter",
                                    color = if (selected) Color.White else p.primarySoftText,
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 11.5.sp
                                )
                            }
                            Text(
                                text = trContent(opt),
                                color = if (selected) Color.White else p.text,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
            }

            else -> {
                OutlinedTextField(
                    value = currentAnswer,
                    onValueChange = onAnswerChange,
                    enabled = !isLocked,
                    minLines = 3,
                    placeholder = { Text(tr(meta.placeholderBn, meta.placeholderEn)) },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        // Per-Question Individual Submit Control (Answer strictly hidden until final release!)
        if (canSubmitIndividual) {
            if (isQuestionSubmitted) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = p.primarySoft,
                    border = BorderStroke(1.dp, p.primary.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = tr("✓ এই প্রশ্নের উত্তর সাবমিট ও সংরক্ষিত (সঠিক উত্তর গোপন)", "✓ Answer submitted & saved (answer key hidden)"),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = p.primarySoftText,
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(Modifier.width(8.dp))
                        Surface(
                            shape = RoundedCornerShape(9.dp),
                            color = p.card,
                            border = BorderStroke(1.dp, p.border),
                            modifier = Modifier.clickable { onEditSubmittedQuestion() }
                        ) {
                            Text(
                                text = tr("✏️ এডিট", "✏️ Edit"),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.text,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                            )
                        }
                    }
                }
            } else {
                Button(
                    onClick = onSubmitQuestion,
                    enabled = currentAnswer.isNotBlank(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = tr("✓ এই প্রশ্নের উত্তর সাবমিট করুন", "✓ Submit Answer"),
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp
                    )
                }
            }
        }

        // Unlocked Answer Key & Supervisor Model Points (Only when showUnlockedKey == true!)
        if (showUnlockedKey && (!q.lockedCorrectAnswer.isNullOrBlank() || q.explanationBn.isNotBlank() || q.supervisorModelPoints.isNotEmpty())) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = p.primarySoft,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    q.lockedCorrectAnswer?.takeIf { it.isNotBlank() }?.let { ans ->
                        Text(
                            tr("✔ সঠিক উত্তর: ${ans.replace("|", " অথবা ")}", "✔ Correct Answer: ${ans.replace("|", " or ")}"),
                            fontWeight = FontWeight.Bold,
                            color = p.primarySoftText
                        )
                    }
                    if (q.explanationBn.isNotBlank()) {
                        Text(q.explanationBn, fontSize = 12.sp, color = p.primarySoftText)
                    }
                    if (q.explanationEn.isNotBlank() && q.explanationEn != q.explanationBn) {
                        Text(q.explanationEn, fontSize = 11.5.sp, color = p.primarySoftText.copy(alpha = 0.85f))
                    }
                    if (q.supervisorModelPoints.isNotEmpty()) {
                        Text(
                            tr("মেন্টর মূল্যায়ন নির্দেশিকা (Model Points):", "Supervisor Model Points:"),
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            color = p.primarySoftText
                        )
                        q.supervisorModelPoints.forEach { pt ->
                            Text("• $pt", fontSize = 12.sp, color = p.primarySoftText)
                        }
                    }
                }
            }
        }
    }
}

private fun normalizeSlideViewerUrlForAndroid(rawUrl: String): String {
    val clean = rawUrl.trim()
    if (clean.isBlank()) return ""
    val gSlidesMatch = Regex("""https://docs\.google\.com/presentation/d/([a-zA-Z0-9_-]+)""").find(clean)
    if (gSlidesMatch != null) {
        return "https://docs.google.com/presentation/d/${gSlidesMatch.groupValues[1]}/embed?start=false&loop=false&delayms=5000"
    }
    val gDriveMatch = Regex("""https://drive\.google\.com/file/d/([a-zA-Z0-9_-]+)""").find(clean)
    if (gDriveMatch != null) {
        return "https://drive.google.com/file/d/${gDriveMatch.groupValues[1]}/preview"
    }
    if (clean.contains(".pdf", ignoreCase = true) || clean.contains("/storage/v1/object/")) {
        val encoded = Uri.encode(clean)
        return "https://docs.google.com/gview?embedded=true&url=$encoded"
    }
    return clean
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun LiveSessionAndClinicView(
    state: SparcAppState,
    circle: StudyCircleGroup,
    activeChapter: ChapterItem,
    sessions: List<OnlineSessionItem>,
    circleMembers: List<UserProfile>,
    canAssignPresenter: Boolean,
    repository: SparcRepository,
    onJoinJitsi: (OnlineSessionItem) -> Unit,
    onOpenExternal: (String) -> Unit
) {
    val p = LocalSparcPalette.current
    val context = LocalContext.current

    val circleSessions = remember(sessions, circle.id) {
        sessions.filter { it.circleId == circle.id }
    }
    val matchedSession = remember(circleSessions, activeChapter.chapterNo) {
        circleSessions.firstOrNull { (it.chapterNo ?: 1) == activeChapter.chapterNo }
            ?: circleSessions.firstOrNull()
    }
    val fallbackPresenterName = circleMembers.firstOrNull { it.id == circle.circleLeadId }?.name
        ?: state.currentUser.name
    val mainSession = matchedSession ?: OnlineSessionItem(
        id = "live-${circle.id.take(8)}-ch${activeChapter.chapterNo}",
        circleId = circle.id.ifBlank { null },
        chapterNo = activeChapter.chapterNo,
        title = "${circle.name} — অধ্যায় ${activeChapter.chapterNo} লাইভ সেশন",
        scheduleLabel = circle.sessionScheduleLabel,
        presenterUserId = circle.circleLeadId ?: state.currentUser.id,
        presenterName = fallbackPresenterName,
        hoursUntilSession = 0,
        slideUploaded = false,
        slideFileName = null,
        slideUrl = "",
        jitsiRoomName = "SPARC_${circle.id.ifBlank { "Cohort" }.take(8)}",
        externalMeetingUrl = circle.defaultMeetingUrl
    )
    val clinicSession = sessions.lastOrNull() ?: mainSession

    var slideUrlInput by remember(activeChapter.chapterNo, mainSession.slideUrl) {
        mutableStateOf("")
    }
    var showSlideViewerDialog by remember { mutableStateOf(false) }

    val slidePdfPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null && circle.id.isNotBlank()) {
            val fileName = runCatching {
                context.contentResolver.query(uri, null, null, null, null)?.use { c ->
                    val idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                    if (c.moveToFirst() && idx >= 0) c.getString(idx) else null
                }
            }.getOrNull() ?: "Slide_Ch${activeChapter.chapterNo}.pdf"
            val bytes = runCatching {
                context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            }.getOrNull()
            if (bytes != null && bytes.isNotEmpty()) {
                repository.uploadSessionSlidePdfAndSave(
                    circleId = circle.id,
                    chapterNo = activeChapter.chapterNo,
                    fileName = fileName,
                    bytes = bytes,
                    presenterUserId = mainSession.presenterUserId
                )
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // 1. Live Video Room Card
        item {
            SparcScholarlyCard {
                Text(
                    tr(
                        "🎥 লাইভ ভিডিও আলোচনা রুম (অধ্যায় ${activeChapter.chapterNo})",
                        "🎥 Live Video Room (Ch ${activeChapter.chapterNo})"
                    ),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    "${circle.sessionScheduleLabel} • ${mainSession.title}",
                    fontSize = 12.sp,
                    color = p.muted
                )
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = { onJoinJitsi(mainSession) },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("Jitsi রুমে জয়েন", "Join Jitsi Video"), fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                    }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.cardAlt,
                        modifier = Modifier
                            .weight(1f)
                            .clickable { onOpenExternal(mainSession.externalMeetingUrl) }
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 11.dp)) {
                            Text("Meet / Zoom ↗", color = p.text, fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                        }
                    }
                }
            }
        }

        // 2. Always-Available Live Session Slide Studio & Viewer
        item {
            SparcScholarlyCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            tr(
                                "📊 লাইভ সেশন স্লাইড স্টুডিও ও ভিউয়ার",
                                "📊 Live Session Slide Studio & Viewer"
                            ),
                            style = MaterialTheme.typography.titleMedium,
                            color = p.text
                        )
                        Text(
                            tr(
                                "🎤 উপস্থাপক: ${trContent(mainSession.presenterName)}",
                                "🎤 Presenter: ${trContent(mainSession.presenterName)}"
                            ),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.primary
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (mainSession.slideUrl.isNotBlank()) p.primarySoft else p.accentSoft
                    ) {
                        Text(
                            text = if (mainSession.slideUrl.isNotBlank()) tr("✓ স্লাইড প্রস্তুত", "✓ Slide Ready") else tr("স্লাইড বাকি", "No Slide Yet"),
                            color = if (mainSession.slideUrl.isNotBlank()) p.primarySoftText else p.accentText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }

                if (mainSession.slideUrl.isNotBlank()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { showSlideViewerDialog = true },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(
                                tr("📺 স্লাইড দেখুন", "📺 View Slides"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = p.cardAlt,
                            border = BorderStroke(1.dp, p.border),
                            modifier = Modifier
                                .weight(1f)
                                .clickable { onOpenExternal(mainSession.slideUrl) }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 10.dp)) {
                                Text(
                                    tr("ব্রাউজারে খুলুন ↗", "Open Browser ↗"),
                                    color = p.text,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp
                                )
                            }
                        }
                    }
                }

                // Upload PDF or Paste Link — open to every joined batch member (v5.2)
                val canUploadSlide = circle.id.isNotBlank() && (
                    canAssignPresenter || state.currentUser.id in circle.memberIds
                    )
                val sessionPdfs = state.liveSessionFiles.filter {
                    it.circleId == circle.id && it.chapterNo == activeChapter.chapterNo
                }
                if (sessionPdfs.isNotEmpty()) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.card,
                        border = BorderStroke(1.dp, p.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                tr("📎 সেশনের PDF ফাইল (${sessionPdfs.size})", "📎 Session PDFs (${sessionPdfs.size})"),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.5.sp,
                                color = p.text
                            )
                            sessionPdfs.forEach { f ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("📄 ${f.fileName}", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = p.text, maxLines = 1)
                                        Text(f.uploaderName, fontSize = 10.5.sp, color = p.muted)
                                    }
                                    TextButton(onClick = {
                                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(f.fileUrl))) }
                                    }) { Text(tr("দেখুন", "View"), fontSize = 11.5.sp, color = p.primary) }
                                    if (f.uploaderId == state.currentUser.id || canAssignPresenter) {
                                        TextButton(onClick = { repository.deleteLiveSessionPdf(f.id) }) {
                                            Text(tr("মুছুন", "Delete"), fontSize = 11.5.sp, color = Color(0xFFB91C1C))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (canUploadSlide) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.cardAlt,
                        border = BorderStroke(1.dp, p.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedTextField(
                                    value = slideUrlInput,
                                    onValueChange = { slideUrlInput = it },
                                    placeholder = {
                                        Text(tr("Google Slides / Canva / PDF লিংক...", "Slides / PDF link..."), fontSize = 12.sp)
                                    },
                                    singleLine = true,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier.weight(1f)
                                )
                                Button(
                                    onClick = {
                                        if (slideUrlInput.isNotBlank()) {
                                            repository.upsertLiveSessionSlide(
                                                circleId = circle.id,
                                                chapterNo = activeChapter.chapterNo,
                                                slideUrl = slideUrlInput.trim(),
                                                presenterUserId = mainSession.presenterUserId
                                            )
                                            slideUrlInput = ""
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                                ) {
                                    Text(tr("সেভ", "Save"), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }

                            SparcPrimaryButton(
                                text = tr("📤 ডিভাইস থেকে Slide PDF আপলোড করুন", "📤 Upload Slide PDF from Device"),
                                onClick = { slidePdfPicker.launch(arrayOf("application/pdf")) }
                            )
                        }
                    }
                }

                // Rotate Chapter Presenter
                if (canAssignPresenter && circleMembers.isNotEmpty() && circle.id.isNotBlank()) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            tr(
                                "ব্যাচ লিড / মেন্টর কন্ট্রোল — অধ্যায় ${activeChapter.chapterNo}-এর উপস্থাপক নির্বাচন করুন:",
                                "Manager Control — Assign Ch ${activeChapter.chapterNo} Presenter:"
                            ),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.muted
                        )
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(circleMembers.size) { idx ->
                                val member = circleMembers[idx]
                                val isCurrent = mainSession.presenterUserId == member.id ||
                                    mainSession.presenterName == member.name
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (isCurrent) p.primary else p.cardAlt,
                                    border = BorderStroke(1.dp, p.border),
                                    modifier = Modifier.clickable {
                                        repository.upsertLiveSessionSlide(
                                            circleId = circle.id,
                                            chapterNo = activeChapter.chapterNo,
                                            slideUrl = null,
                                            presenterUserId = member.id,
                                            title = null
                                        )
                                    }
                                ) {
                                    Text(
                                        text = if (isCurrent) "🎤 ${trContent(member.name).split(" ").first()}" else trContent(member.name).split(" ").first(),
                                        color = if (isCurrent) Color.White else p.text,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Real-Time Group Discussion right inside Live Session Tab
        if (circle.id.isNotBlank()) {
            item {
                CircleDiscussionSection(
                    circle = circle,
                    chapterNo = activeChapter.chapterNo,
                    myUid = state.currentUser.id,
                    canManage = canAssignPresenter,
                    presenterUserId = mainSession.presenterUserId,
                    discussions = state.circleDiscussions,
                    repository = repository
                )
            }
        }

        // 4. Monthly Live Research Clinic
        item {
            SparcScholarlyCard {
                Text(tr("মাসিক লাইভ রিসার্চ ক্লিনিক", "Monthly Live Research Clinic"), style = MaterialTheme.typography.titleMedium, color = p.text)
                Text(
                    tr(
                        "মাসের শেষ শনিবার রাত ৯:০০ • সিনিয়র গবেষক ও মেন্টরদের সাথে সরাসরি Q&A",
                        "Last Saturday of Month, 9:00 PM • Live Q&A with Senior Mentors"
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.muted
                )
                SparcPrimaryButton(
                    text = tr("ক্লিনিকে জয়েন / প্রশ্ন জমা দিন", "Join Clinic / Submit Question"),
                    onClick = { onJoinJitsi(clinicSession) }
                )
            }
        }
    }

    if (showSlideViewerDialog && mainSession.slideUrl.isNotBlank()) {
        val viewerUrl = normalizeSlideViewerUrlForAndroid(mainSession.slideUrl)
        Dialog(
            onDismissRequest = { showSlideViewerDialog = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(10.dp),
                shape = RoundedCornerShape(16.dp),
                color = p.card
            ) {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            tr("📊 সেশন স্লাইড (অধ্যায় ${activeChapter.chapterNo})", "📊 Session Slides (Ch ${activeChapter.chapterNo})"),
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 14.sp,
                            color = p.text,
                            modifier = Modifier.weight(1f)
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { onOpenExternal(mainSession.slideUrl) }) {
                                Text(tr("বাইরে খুলুন ↗", "External ↗"), fontWeight = FontWeight.Bold)
                            }
                            TextButton(onClick = { showSlideViewerDialog = false }) {
                                Text(tr("বন্ধ ✕", "Close ✕"), fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                    AndroidView(
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        factory = { ctx ->
                            WebView(ctx).apply {
                                settings.javaScriptEnabled = true
                                settings.domStorageEnabled = true
                                settings.builtInZoomControls = true
                                settings.displayZoomControls = false
                                webViewClient = WebViewClient()
                                loadUrl(viewerUrl)
                            }
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun MentorGradingAndPeerBuddyView(
    state: SparcAppState,
    circle: StudyCircleGroup,
    chapter: ChapterItem,
    allUsersById: Map<String, UserProfile>,
    repository: SparcRepository
) {
    val p = LocalSparcPalette.current
    val isAuthorizedMentor = state.currentUser.role.isMentorOrAdmin || circle.supervisorId == state.currentUser.id

    if (!isAuthorizedMentor) {
        val myProg = state.myChapterProgress[chapter.chapterNo]
        val myBuddy = myProg?.peerBuddyId?.let { allUsersById[it] }
        val iAmBuddyFor = state.circleMemberProgress
            .filter { it.peerBuddyId == state.currentUser.id }
            .mapNotNull { allUsersById[it.userId] }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                SparcScholarlyCard {
                    Text(
                        tr("🎓 মেন্টর মূল্যায়ন ও সহপাঠী সাপোর্ট স্ট্যাটাস", "🎓 Mentor Evaluation & Peer Buddy Status"),
                        style = MaterialTheme.typography.titleMedium,
                        color = p.primary
                    )
                    Text(
                        tr(
                            "উন্মুক্ত প্রশ্ন (F–J) মূল্যায়ন, রেড-ফ্ল্যাগ পর্যবেক্ষণ এবং Peer Buddy নির্ধারণ শুধুমাত্র SPARC-নিযুক্ত মেন্টর ও অ্যাডমিন পরিচালনা করেন।",
                            "Open-question grading (F–J), Red-Flag monitoring, and Peer Buddy pairing are managed by your SPARC Mentor & Admin."
                        ),
                        fontSize = 12.sp,
                        color = p.muted
                    )
                    val supScoreLabel = myProg?.supervisorScore?.let { "$it" } ?: tr("মূল্যায়নাধীন", "Pending Review")
                    Text(
                        tr("• আপনার বর্তমান মেন্টর স্কোর: $supScoreLabel", "• Your current Mentor score: $supScoreLabel"),
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.5.sp,
                        color = p.text
                    )
                    if (myBuddy != null) {
                        Text(
                            tr("• 🤝 আপনার Peer Buddy: ${trContent(myBuddy.name)}", "• 🤝 Your Peer Buddy: ${trContent(myBuddy.name)}"),
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.5.sp,
                            color = p.primary
                        )
                    }
                    if (iAmBuddyFor.isNotEmpty()) {
                        val buddyNames = iAmBuddyFor.map { trContent(it.name) }.joinToString()
                        Text(
                            tr(
                                "• 🤝 আপনি সহপাঠী সঙ্গী (Peer Buddy) হিসেবে যুক্ত আছেন: $buddyNames",
                                "• 🤝 You are assigned as Peer Buddy for: $buddyNames"
                            ),
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.5.sp,
                            color = p.primary
                        )
                    }
                }
            }
        }
        return
    }

    val openQuestions = remember(chapter.questions) { chapter.questions.filter { !it.isAutoScored } }
    val memberCandidates = remember(circle.memberIds, allUsersById) {
        circle.memberIds.mapNotNull { allUsersById[it] }
            .filter { !it.role.isMentorOrAdmin }
            .ifEmpty { state.directoryMembers }
    }
    var selectedStudentIdx by remember { mutableIntStateOf(0) }
    val safeStudent = memberCandidates.getOrElse(selectedStudentIdx.coerceIn(0, (memberCandidates.size - 1).coerceAtLeast(0))) {
        state.currentUser
    }
    val studentProgress = state.circleMemberProgress.find {
        it.userId == safeStudent.id && it.chapterNo == chapter.chapterNo
    } ?: ChapterProgressState(
        id = "temp-${safeStudent.id}",
        circleId = circle.id,
        userId = safeStudent.id,
        chapterNo = chapter.chapterNo,
        stage = state.memberStageByUserId[safeStudent.id] ?: ProgressStage.READING_IN_PROGRESS,
        autoScore = 0
    )

    var draftOpenScores by remember(safeStudent.id, chapter.id, studentProgress.openQuestionScores) {
        mutableStateOf(
            openQuestions.associate { q ->
                q.id to (studentProgress.openQuestionScores[q.id] ?: 0)
            }
        )
    }
    val aheadPeers = remember(memberCandidates, state.memberStageByUserId, safeStudent.id) {
        memberCandidates.filter { cand ->
            cand.id != safeStudent.id &&
                (state.memberStageByUserId[cand.id]?.step ?: 3) >= ProgressStage.EXERCISES_SUBMITTED.step
        }.ifEmpty { memberCandidates.filter { it.id != safeStudent.id } }
    }
    var selectedBuddyId by remember(safeStudent.id, studentProgress.peerBuddyId) {
        mutableStateOf(studentProgress.peerBuddyId ?: aheadPeers.firstOrNull()?.id)
    }
    val strugglingRows = remember(state.circleMemberProgress) {
        state.circleMemberProgress.filter { it.needsSupport || it.redFlagIndicators.isNotEmpty() || it.calibrationFlags.isNotEmpty() }
    }

    var draftQuizMode by remember(chapter.id, chapter.quizMode) { mutableStateOf(chapter.quizMode) }
    var draftTimerMin by remember(chapter.id, chapter.quizTimeLimitMinutes) { mutableIntStateOf(chapter.quizTimeLimitMinutes) }
    var draftShuffle by remember(chapter.id, chapter.shuffleOptions) { mutableStateOf(chapter.shuffleOptions) }
    var draftArcade by remember(chapter.id, chapter.arcadeEnabled) { mutableStateOf(chapter.arcadeEnabled) }
    val submittedCount = remember(state.circleMemberProgress, chapter.chapterNo) {
        state.circleMemberProgress.count {
            it.chapterNo == chapter.chapterNo && it.stage.step >= ProgressStage.EXERCISES_SUBMITTED.step
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Mockup 4: Quiz Mode & 1-Click Live Answer Key Publish Console
        item {
            SparcScholarlyCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            tr("🎛️ কুইজ মোড ও উত্তরপত্র পাবলিশ কনসোল", "🎛️ Quiz Mode & Answer Key Publish Console"),
                            style = MaterialTheme.typography.titleMedium,
                            color = p.primary,
                            fontWeight = FontWeight.ExtraBold
                        )
                        Text(
                            tr(
                                "অধ্যায় ${chapter.chapterNo} • ব্যাচে জমা দিয়েছে: $submittedCount জন গবেষক",
                                "Ch ${chapter.chapterNo} • Submitted in batch: $submittedCount researcher(s)"
                            ),
                            fontSize = 11.5.sp,
                            color = p.muted
                        )
                    }
                    val releasedNow = chapter.isAnswerReleased()
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = if (releasedNow) Color(0xFFD1FAE5) else Color(0xFFFEF3C7)
                    ) {
                        Text(
                            text = if (releasedNow) tr("🔓 উন্মুক্ত", "🔓 Released") else tr("🔒 লকড", "🔒 Locked"),
                            color = if (releasedNow) Color(0xFF065F46) else Color(0xFF92400E),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                        )
                    }
                }

                // 3 Selectable Quiz Release Mode Cards
                QuizReleaseMode.entries.forEach { mode ->
                    val chosen = draftQuizMode == mode
                    val desc = when (mode) {
                        QuizReleaseMode.INSTANT_PER_QUESTION ->
                            tr("শিক্ষার্থী প্রতি প্রশ্নে সাথে সাথে সঠিক উত্তর ও ব্যাখ্যা যাচাই করতে পারবে।", "Students can check each question immediately during practice.")
                        QuizReleaseMode.INSTANT_ON_SUBMIT ->
                            tr("পুরো অনুশীলনী জমা দেওয়ার সাথে সাথেই নম্বর ও উত্তরপত্র খুলে যাবে।", "Scorecard and answer key unlock right upon final submission.")
                        QuizReleaseMode.DELAYED_PUBLISH ->
                            tr("জমা দেওয়ার পর উত্তর লক থাকবে; মেন্টর পাবলিশ করলেই সবার অ্যাপে আনলক হবে।", "Answers stay locked until Mentor/Admin clicks Publish Live.")
                    }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = if (chosen) p.primarySoft else p.cardAlt,
                        border = BorderStroke(1.5.dp, if (chosen) p.primary else p.border),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { draftQuizMode = mode }
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = "${mode.badgeEmoji} ${tr(mode.labelBn, mode.labelEn)}",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.5.sp,
                                color = if (chosen) p.primarySoftText else p.text
                            )
                            Text(
                                text = desc,
                                fontSize = 11.sp,
                                color = if (chosen) p.primarySoftText.copy(alpha = 0.85f) else p.muted
                            )
                        }
                    }
                }

                // Timer Presets + Shuffle + Arcade Options Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    listOf(0, 15, 25, 40).forEach { mins ->
                        val active = draftTimerMin == mins
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = if (active) p.primary else p.cardAlt,
                            border = BorderStroke(1.dp, if (active) p.primary else p.border),
                            modifier = Modifier.clickable { draftTimerMin = mins }
                        ) {
                            Text(
                                text = if (mins == 0) tr("⏱ ফ্রি", "⏱ Free") else "⏱ ${mins}m",
                                color = if (active) Color.White else p.text,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                            )
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    FilterChip(
                        selected = draftShuffle,
                        onClick = { draftShuffle = !draftShuffle },
                        label = { Text(tr("🔀 শাফল", "🔀 Shuffle"), fontSize = 10.5.sp) }
                    )
                    FilterChip(
                        selected = draftArcade,
                        onClick = { draftArcade = !draftArcade },
                        label = { Text(tr("🎮 আর্কেড", "🎮 Arcade"), fontSize = 10.5.sp) }
                    )
                }

                // Save Quiz Settings vs 1-Click Live Publish Buttons
                if (draftQuizMode == QuizReleaseMode.DELAYED_PUBLISH) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                repository.updateChapterQuizSettings(
                                    chapter = chapter,
                                    quizMode = QuizReleaseMode.DELAYED_PUBLISH,
                                    publishAnswerNow = false,
                                    timeLimitMinutes = draftTimerMin,
                                    shuffleOptions = draftShuffle,
                                    arcadeEnabled = draftArcade
                                )
                            },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(tr("🔒 উত্তর লক রাখুন", "🔒 Keep Locked"), fontWeight = FontWeight.Bold, fontSize = 11.5.sp)
                        }
                        Button(
                            onClick = {
                                repository.updateChapterQuizSettings(
                                    chapter = chapter,
                                    quizMode = QuizReleaseMode.DELAYED_PUBLISH,
                                    publishAnswerNow = true,
                                    timeLimitMinutes = draftTimerMin,
                                    shuffleOptions = draftShuffle,
                                    arcadeEnabled = draftArcade
                                )
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669)),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1.35f)
                        ) {
                            Text(
                                tr("🔓 এখনই উত্তরপত্র পাবলিশ করুন", "🔓 Publish Answers Live"),
                                color = Color.White,
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 11.5.sp
                            )
                        }
                    }
                } else {
                    SparcPrimaryButton(
                        text = tr("💾 কুইজ মোড ও সেটিংস সংরক্ষণ করুন", "💾 Save Quiz Mode & Settings"),
                        onClick = {
                            repository.updateChapterQuizSettings(
                                chapter = chapter,
                                quizMode = draftQuizMode,
                                publishAnswerNow = true,
                                timeLimitMinutes = draftTimerMin,
                                shuffleOptions = draftShuffle,
                                arcadeEnabled = draftArcade
                            )
                        }
                    )
                }
            }
        }

        if (strugglingRows.isNotEmpty()) {
            item {
                SparcScholarlyCard(borderColor = SparcCrimson.copy(alpha = 0.5f)) {
                    Text(
                        tr("🚨 রেড-ফ্ল্যাগ অ্যালার্ট ও Peer Buddy সহায়তা (${strugglingRows.size})", "🚨 Red-Flag Alerts & Peer Buddy Support (${strugglingRows.size})"),
                        style = MaterialTheme.typography.titleMedium,
                        color = SparcCrimson
                    )
                    strugglingRows.forEach { row ->
                        val uName = allUsersById[row.userId]?.name?.let { trContent(it) } ?: "Researcher"
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = p.cardAlt,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("⚠️ $uName", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = SparcCrimson)
                                    val idxInList = memberCandidates.indexOfFirst { it.id == row.userId }
                                    if (idxInList >= 0) {
                                        Text(
                                            tr("মূল্যায়ন করুন ›", "Select ›"),
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = p.primary,
                                            modifier = Modifier.clickable { selectedStudentIdx = idxInList }
                                        )
                                    }
                                }
                                row.redFlagIndicators.forEach { rf ->
                                    Text("• ${trContent(rf)}", fontSize = 11.5.sp, color = p.muted)
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            SparcScholarlyCard {
                Text(
                    tr("🎓 মেন্টর মূল্যায়ন কনসোল (অধ্যায় ${chapter.chapterNo})", "🎓 Mentor Grading Console (Ch ${chapter.chapterNo})"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(memberCandidates.size) { idx ->
                        val m = memberCandidates[idx]
                        val active = idx == selectedStudentIdx
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) p.primary else p.cardAlt,
                            modifier = Modifier.clickable { selectedStudentIdx = idx }
                        ) {
                            Text(
                                trContent(m.name),
                                color = if (active) Color.White else p.text,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                            )
                        }
                    }
                }

                Text(
                    tr(
                        "ধাপ: ${studentProgress.stage.labelBn} • অটো: ${studentProgress.autoScore} • মেন্টর: ${studentProgress.supervisorScore ?: 0} (পাস ${chapter.passMarks}/${chapter.totalMarks})",
                        "Stage: ${studentProgress.stage.labelEn} • Auto: ${studentProgress.autoScore} • Mentor: ${studentProgress.supervisorScore ?: 0} (Pass ${chapter.passMarks}/${chapter.totalMarks})"
                    ),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = p.primary
                )

                openQuestions.forEach { oq ->
                    val ansText = studentProgress.submittedAnswers[oq.id]
                        ?: tr("(এখনো উত্তর জমা দেয়নি)", "(Answer not yet submitted)")
                    val currentMark = draftOpenScores[oq.id] ?: 0
                    val maxM = oq.maxMarks.coerceIn(1, 6)
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.cardAlt,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                "প্রশ্ন ${oq.questionNo} [${oq.sectionCode}] ${cleanQuestionPromptBn(oq)}",
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.5.sp,
                                color = p.text
                            )
                            Text("📝 $ansText", fontSize = 12.sp, color = p.muted)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                (0..maxM).forEach { m ->
                                    val chosen = currentMark == m
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = if (chosen) p.primary else p.card,
                                        border = BorderStroke(1.dp, if (chosen) p.primary else p.border),
                                        modifier = Modifier
                                            .weight(1f)
                                            .clickable { draftOpenScores = draftOpenScores + (oq.id to m) }
                                    ) {
                                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 8.dp)) {
                                            Text("$m/$maxM", color = if (chosen) Color.White else p.text, fontWeight = FontWeight.Bold, fontSize = 11.5.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (studentProgress.writingContent.isNotBlank() || studentProgress.writingSubmissionUrl.isNotBlank()) {
                    Surface(shape = RoundedCornerShape(12.dp), color = p.cardAlt, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(tr("✍️ জমাকৃত রাইটিং / প্র্যাকটিক্যাল টাস্ক:", "✍️ Submitted Writing / Practical:"), fontWeight = FontWeight.Bold, fontSize = 12.sp, color = p.primary)
                            if (studentProgress.writingSubmissionUrl.isNotBlank()) {
                                Text("🔗 ${studentProgress.writingSubmissionUrl}", fontSize = 11.5.sp, color = p.primary)
                            }
                            if (studentProgress.writingContent.isNotBlank()) {
                                Text(studentProgress.writingContent.take(220), fontSize = 11.5.sp, color = p.text)
                            }
                        }
                    }
                }

                if (aheadPeers.isNotEmpty()) {
                    Text(
                        tr("🤝 সহপাঠী সঙ্গী (Peer Buddy) যুক্ত করুন:", "🤝 Assign a Peer Buddy:"),
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.5.sp,
                        color = p.text
                    )
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(aheadPeers.size) { bIdx ->
                            val buddy = aheadPeers[bIdx]
                            val picked = selectedBuddyId == buddy.id
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (picked) p.primarySoft else p.cardAlt,
                                border = BorderStroke(1.dp, if (picked) p.primary else p.border),
                                modifier = Modifier.clickable { selectedBuddyId = buddy.id }
                            ) {
                                Text(
                                    text = "🤝 ${trContent(buddy.name)}",
                                    color = if (picked) p.primarySoftText else p.text,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            repository.mentorEvaluateAndSupport(
                                circleId = circle.id,
                                targetUserId = safeStudent.id,
                                chapter = chapter,
                                extendDays = 3
                            )
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("⏳ +৩ দিন ডেডলাইন", "⏳ +3d Deadline"), fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = {
                            repository.mentorEvaluateAndSupport(
                                circleId = circle.id,
                                targetUserId = safeStudent.id,
                                chapter = chapter,
                                manualUnlock = true,
                                approveWriting = true
                            )
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("🔓 অধ্যায় আনলক", "🔓 Manual Unlock"), fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                }

                SparcPrimaryButton(
                    text = tr("✓ নম্বর, রাইটিং অনুমোদন ও Peer Buddy সেভ করুন", "✓ Save Grades, Writing Approval & Peer Buddy"),
                    onClick = {
                        repository.mentorEvaluateAndSupport(
                            circleId = circle.id,
                            targetUserId = safeStudent.id,
                            chapter = chapter,
                            openScores = draftOpenScores,
                            peerBuddyId = selectedBuddyId,
                            approveWriting = studentProgress.writingSubmitted
                        )
                    }
                )
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun InAppJitsiVideoDialog(
    session: OnlineSessionItem,
    jitsiBaseUrl: String = "https://meet.jit.si",
    displayName: String,
    pdfFiles: List<LiveSessionFileItem> = emptyList(),
    onUploadPdfBytes: (String, ByteArray) -> Unit = { _, _ -> },
    onOpenPdf: (String) -> Unit = {},
    onDismiss: () -> Unit
) {
    val p = LocalSparcPalette.current
    val ctx0 = LocalContext.current
    var pdfMenuOpen by remember { mutableStateOf(false) }
    val roomPdfPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            val fname = runCatching {
                ctx0.contentResolver.query(uri, null, null, null, null)?.use { c ->
                    val idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                    if (c.moveToFirst() && idx >= 0) c.getString(idx) else null
                }
            }.getOrNull() ?: "Session_File.pdf"
            val bytes = runCatching { ctx0.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
            if (bytes != null && bytes.isNotEmpty()) onUploadPdfBytes(fname, bytes)
        }
    }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(modifier = Modifier.fillMaxSize(), color = p.card) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(trContent(session.title), style = MaterialTheme.typography.titleMedium, color = p.text, modifier = Modifier.weight(1f), maxLines = 1)
                    TextButton(onClick = { roomPdfPicker.launch(arrayOf("application/pdf")) }) {
                        Text(tr("📤 PDF", "📤 PDF"), color = p.primary, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    Box {
                        TextButton(onClick = { pdfMenuOpen = true }, enabled = pdfFiles.isNotEmpty()) {
                            Text("📎 ${pdfFiles.size}", color = if (pdfFiles.isNotEmpty()) p.primary else p.muted, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                        DropdownMenu(expanded = pdfMenuOpen, onDismissRequest = { pdfMenuOpen = false }) {
                            pdfFiles.forEach { f ->
                                DropdownMenuItem(
                                    text = { Text("📄 ${f.fileName}", fontSize = 12.sp, maxLines = 1) },
                                    onClick = {
                                        pdfMenuOpen = false
                                        onOpenPdf(f.fileUrl)
                                    }
                                )
                            }
                        }
                    }
                    Button(
                        onClick = onDismiss,
                        colors = ButtonDefaults.buttonColors(containerColor = SparcCrimson)
                    ) {
                        Text(tr("লিভ সেশন", "Leave Session"))
                    }
                }
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.mediaPlaybackRequiresUserGesture = false
                            webViewClient = WebViewClient()
                            webChromeClient = object : WebChromeClient() {
                                override fun onPermissionRequest(request: PermissionRequest?) {
                                    request?.grant(request.resources)
                                }
                            }
                            val encodedName = Uri.encode(displayName)
                            loadUrl("$jitsiBaseUrl/${session.jitsiRoomName}#userInfo.displayName=\"$encodedName\"")
                        }
                    }
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun CustomQuizQuestionBuilderSheet(
    book: BookItem,
    chapter: ChapterItem,
    repository: SparcRepository,
    onDismiss: () -> Unit
) {
    val p = LocalSparcPalette.current
    var isAutoScored by remember { mutableStateOf(true) }
    var sectionCode by remember { mutableStateOf("A") }
    var promptBn by remember { mutableStateOf("") }
    var bookPageRefInput by remember { mutableStateOf(chapter.defaultPageRefLabel()) }
    var opt1 by remember { mutableStateOf("") }
    var opt2 by remember { mutableStateOf("") }
    var opt3 by remember { mutableStateOf("") }
    var opt4 by remember { mutableStateOf("") }
    var correctIdx by remember { mutableIntStateOf(0) }
    var textCorrectAns by remember { mutableStateOf("") }
    var trueFalseAns by remember { mutableStateOf("True") }
    var explanationBn by remember { mutableStateOf("") }
    var modelPointsRaw by remember {
        mutableStateOf("মূল তাত্ত্বিক ধারণা চিহ্নিত করা\nবাস্তব উদাহরণ সংযোগ\nসমালোচনামূলক মূল্যায়ন")
    }

    val autoSections = listOf(
        "A" to tr("A: শূন্যস্থান", "A: Fill Blank"),
        "B" to tr("B: এক কথায়", "B: One Word"),
        "C" to tr("C: MCQ", "C: MCQ"),
        "D" to tr("D: সত্য/মিথ্যা", "D: True/False"),
        "E" to tr("E: মিলকরণ", "E: Matching")
    )
    val openSections = listOf(
        "F" to tr("F: সংক্ষিপ্ত", "F: Short"),
        "G" to tr("G: তুলনা", "G: Compare"),
        "H" to tr("H: কেস", "H: Scenario"),
        "I" to tr("I: প্রয়োগ", "I: Apply"),
        "J" to tr("J: সমালোচনা", "J: Critical")
    )

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = p.card,
        contentColor = p.text,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .heightIn(max = 660.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(
                tr("📝 ১০-ধরনের টেমপ্লেট প্রশ্ন বিল্ডার", "📝 10-Type Template Question Builder"),
                style = MaterialTheme.typography.titleLarge,
                color = p.text
            )
            Text(
                "${book.title} • ${tr("অধ্যায়", "Chapter")} ${chapter.chapterNo}",
                fontSize = 12.sp,
                color = p.primary,
                fontWeight = FontWeight.Bold
            )

            SparcSegmentedPills(
                options = listOf(
                    tr("অটো-স্কোরড (A–E)", "Auto-Scored (A–E)"),
                    tr("সৃজনশীল (F–J)", "Analytical (F–J)")
                ),
                selectedIndex = if (isAutoScored) 0 else 1,
                onSelect = {
                    isAutoScored = (it == 0)
                    sectionCode = if (isAutoScored) "A" else "F"
                }
            )

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                val choices = if (isAutoScored) autoSections else openSections
                choices.forEach { (code, lbl) ->
                    FilterChip(
                        selected = sectionCode == code,
                        onClick = { sectionCode = code },
                        label = { Text(lbl, fontSize = 11.5.sp) }
                    )
                }
            }

            OutlinedTextField(
                value = promptBn,
                onValueChange = { promptBn = it },
                label = {
                    Text(
                        when (sectionCode) {
                            "A" -> tr("প্রশ্ন লিখুন (শূন্যস্থানে __________ দিন)", "Prompt (use __________ for blank)")
                            "E" -> tr("প্রশ্ন লিখুন: (1) ... (2) ... (3) ... (4) ...", "Prompt with (1) ... (2) ... (3) ... (4) ...")
                            else -> tr("প্রশ্ন লিখুন (বাংলা বা ইংরেজি)", "Question Prompt")
                        }
                    )
                },
                minLines = 2,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )

            if (isAutoScored) {
                when (sectionCode) {
                    "A", "B" -> {
                        OutlinedTextField(
                            value = textCorrectAns,
                            onValueChange = { textCorrectAns = it },
                            label = { Text(tr("সঠিক উত্তর (একাধিক হলে | দিয়ে লিখুন, যেমন: 3|three)", "Correct Answer (pipe-separated e.g. 3|three)")) },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    "D" -> {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            listOf("True" to "✓ সত্য (True)", "False" to "✗ মিথ্যা (False)").forEach { (v, l) ->
                                FilterChip(
                                    selected = trueFalseAns == v,
                                    onClick = { trueFalseAns = v },
                                    label = { Text(l) }
                                )
                            }
                        }
                    }
                    "E" -> {
                        listOf(
                            "(a)" to Pair(opt1) { v: String -> opt1 = v },
                            "(b)" to Pair(opt2) { v: String -> opt2 = v },
                            "(c)" to Pair(opt3) { v: String -> opt3 = v },
                            "(d)" to Pair(opt4) { v: String -> opt4 = v }
                        ).forEach { (tag, pair) ->
                            OutlinedTextField(
                                value = pair.first,
                                onValueChange = pair.second,
                                label = { Text(tr("ডান কলাম $tag", "Right Option $tag")) },
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                        OutlinedTextField(
                            value = textCorrectAns,
                            onValueChange = { textCorrectAns = it },
                            label = { Text(tr("সঠিক জোড়া (যেমন: 1-c, 2-d, 3-a, 4-b)", "Correct Pairs (e.g. 1-c, 2-d, 3-a, 4-b)")) },
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    else -> {
                        listOf(
                            Triple(0, opt1) { v: String -> opt1 = v },
                            Triple(1, opt2) { v: String -> opt2 = v },
                            Triple(2, opt3) { v: String -> opt3 = v },
                            Triple(3, opt4) { v: String -> opt4 = v }
                        ).forEach { (idx, value, setter) ->
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                RadioButton(selected = correctIdx == idx, onClick = { correctIdx = idx })
                                OutlinedTextField(
                                    value = value,
                                    onValueChange = setter,
                                    label = { Text(tr("অপশন ${'A' + idx}", "Option ${'A' + idx}")) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            } else {
                OutlinedTextField(
                    value = modelPointsRaw,
                    onValueChange = { modelPointsRaw = it },
                    label = { Text(tr("মেন্টর মডেল পয়েন্টস (প্রতি লাইনে ১টি)", "Supervisor Model Points (1 per line)")) },
                    minLines = 3,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            OutlinedTextField(
                value = bookPageRefInput,
                onValueChange = { bookPageRefInput = it.take(60) },
                label = { Text(tr("📖 বইয়ের পৃষ্ঠা নম্বর (যেমন: p. 18 বা pp. 21-24)", "📖 Book Page Reference (e.g. p. 18 or pp. 21-24)")) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = explanationBn,
                onValueChange = { explanationBn = it },
                label = { Text(tr("Answer Key ব্যাখ্যা (ঐচ্ছিক)", "Answer Key Explanation (Optional)")) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            )

            val canSubmit = promptBn.isNotBlank() && when {
                !isAutoScored -> true
                sectionCode in listOf("A", "B") -> textCorrectAns.isNotBlank()
                sectionCode == "D" -> true
                sectionCode == "E" -> opt1.isNotBlank() && opt2.isNotBlank() && textCorrectAns.isNotBlank()
                else -> opt1.isNotBlank() && opt2.isNotBlank()
            }

            SparcPrimaryButton(
                text = tr("প্রশ্ন যুক্ত ও লাইভ সিঙ্ক করুন", "Add Question & Sync Live"),
                enabled = canSubmit,
                onClick = {
                    val opts = when {
                        !isAutoScored -> emptyList()
                        sectionCode in listOf("A", "B") -> emptyList()
                        sectionCode == "D" -> listOf("True", "False")
                        sectionCode == "E" -> listOf(
                            "(a) ${opt1.removePrefix("(a)").trim()}",
                            "(b) ${opt2.removePrefix("(b)").trim()}",
                            opt3.takeIf { it.isNotBlank() }?.let { "(c) ${it.removePrefix("(c)").trim()}" }.orEmpty(),
                            opt4.takeIf { it.isNotBlank() }?.let { "(d) ${it.removePrefix("(d)").trim()}" }.orEmpty()
                        ).filter { it.isNotBlank() }
                        else -> listOf(opt1, opt2, opt3, opt4).filter { it.isNotBlank() }
                    }
                    val chosenAns = when {
                        !isAutoScored -> ""
                        sectionCode in listOf("A", "B", "E") -> textCorrectAns.trim()
                        sectionCode == "D" -> trueFalseAns
                        else -> opts.getOrElse(correctIdx) { opts.firstOrNull().orEmpty() }
                    }
                    repository.addCustomChapterQuestion(
                        bookId = book.id,
                        chapterNo = chapter.chapterNo,
                        isAutoScored = isAutoScored,
                        sectionCode = sectionCode,
                        promptBn = promptBn,
                        options = opts,
                        correctAnswer = chosenAns,
                        explanationBn = explanationBn,
                        modelPoints = modelPointsRaw.lines(),
                        bookPageRef = bookPageRefInput
                    )
                    onDismiss()
                }
            )
            Spacer(Modifier.height(16.dp))
        }
    }
}
