package org.sparc.studycircle.ui.assessment

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.model.*
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.SparcCrimson
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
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

private fun extractMatchingLeftItems(q: AssessmentQuestion): List<Pair<String, String>> {
    val combined = "${q.promptEn}\n${q.promptBn}"
    val matches = Regex("\\((\\d+)\\)\\s*([^(]+?)(?=\\s*\\(\\d+\\)|$)").findAll(combined)
    val seen = mutableSetOf<String>()
    val items = mutableListOf<Pair<String, String>>()
    for (m in matches) {
        val num = m.groupValues[1]
        val lbl = m.groupValues[2].trim().trimEnd('.', ';', ',')
        if (num.isNotBlank() && lbl.isNotBlank() && seen.add(num)) {
            items += num to lbl
        }
    }
    if (items.size >= 2) return items
    val count = maxOf(q.options.size, q.maxMarks, 4)
    return (1..count).map { idx -> idx.toString() to "বিষয় $idx (Item $idx)" }
}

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
    repository: SparcRepository
) {
    var subTab by remember { mutableIntStateOf(0) }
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

    var selectedChIdx by remember(book.id) {
        mutableIntStateOf(
            book.chapters.indexOfFirst { it.chapterNo == circle.currentGroupChapter }.coerceAtLeast(0)
        )
    }
    val safeChIdx = selectedChIdx.coerceIn(0, (book.chapters.size - 1).coerceAtLeast(0))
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

    Column(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
            SparcSegmentedPills(
                options = listOf(
                    tr("পাঠ অনুশীলনী", "Reading Practice"),
                    tr("লাইভ সেশন", "Live Session"),
                    tr("মেন্টর প্যানেল", "Mentor Panel")
                ),
                selectedIndex = subTab,
                onSelect = { subTab = it }
            )
        }

        when (subTab) {
            0 -> QuizAndCalibrationView(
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
            onDismiss = { activeJitsiSession = null }
        )
    }
}

@Composable
private fun QuizAndCalibrationView(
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
    val isSubmitted = progress.stage.step >= ProgressStage.EXERCISES_SUBMITTED.step
    var reattemptMode by remember(chapter.id, progress.reattemptUsed) { mutableStateOf(false) }

    var draftAnswers by remember(chapter.id, progress.submittedAnswers) {
        mutableStateOf(progress.submittedAnswers)
    }

    val outcomesList = remember(chapter.learningOutcomes) {
        chapter.learningOutcomes.ifEmpty {
            listOf(
                tr("মূল তাত্ত্বিক ধারণা অনুধাবন", "Core theoretical concepts"),
                tr("প্রমাণ ও উদাহরণ বিশ্লেষণ", "Evidence & example analysis"),
                tr("নিজস্ব সমালোচনামূলক মূল্যায়ন", "Independent critical evaluation")
            )
        }
    }

    var loRatings by remember(chapter.id, progress.selfRatings, outcomesList.size) {
        mutableStateOf(
            if (progress.selfRatings.size == outcomesList.size) {
                progress.selfRatings
            } else {
                List(outcomesList.size) { idx -> progress.selfRatings.getOrElse(idx) { 4 } }
            }
        )
    }

    val autoQuestions = remember(chapter.questions) { chapter.questions.filter { it.isAutoScored } }
    val openQuestions = remember(chapter.questions) { chapter.questions.filter { !it.isAutoScored } }
    val autoMaxMarks = remember(autoQuestions) { autoQuestions.sumOf { it.maxMarks } }
    val openMaxMarks = remember(openQuestions) { openQuestions.sumOf { it.maxMarks } }
    val answeredCount = remember(draftAnswers, chapter.questions) {
        chapter.questions.count { !draftAnswers[it.id].isNullOrBlank() }
    }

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
                        val active = idx == selectedChIdx
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) p.primary else p.card,
                            border = BorderStroke(1.dp, if (active) p.primary else p.border),
                            modifier = Modifier.clickable { onSelectChapter(idx) }
                        ) {
                            Text(
                                tr("অধ্যায় ${ch.chapterNo} (${ch.questions.size})", "Ch ${ch.chapterNo} (${ch.questions.size})"),
                                color = if (active) Color.White else p.text,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                            )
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

        // Chapter Score & Summary Card
        item {
            SparcScholarlyCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            tr("অধ্যায় ${chapter.chapterNo}: ${chapter.title}", "Chapter ${chapter.chapterNo}: ${chapter.title}"),
                            style = MaterialTheme.typography.titleMedium,
                            color = p.primary
                        )
                        Text(
                            tr(
                                "মোট প্রশ্ন: ${chapter.questions.size}টি • উত্তর সম্পন্ন: $answeredCount/${chapter.questions.size}",
                                "Questions: ${chapter.questions.size} • Answered: $answeredCount/${chapter.questions.size}"
                            ),
                            fontSize = 12.sp,
                            color = p.muted
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = p.primarySoft
                    ) {
                        Text(
                            tr("পাস ${chapter.passMarks}/${chapter.totalMarks}", "Pass ${chapter.passMarks}/${chapter.totalMarks}"),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = p.primarySoftText,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }

                if (isSubmitted) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = p.cardAlt,
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Text(tr("অটো-স্কোর (A–E)", "Auto Score (A–E)"), fontSize = 11.sp, color = p.muted)
                                Text("${progress.autoScore} / $autoMaxMarks", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = p.primary)
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = p.cardAlt,
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Text(tr("মেন্টর স্কোর (F–J)", "Mentor Score (F–J)"), fontSize = 11.sp, color = p.muted)
                                val supTxt = progress.supervisorScore?.let { "$it / $openMaxMarks" }
                                    ?: tr("অপেক্ষমাণ", "Pending")
                                Text(supTxt, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = p.text)
                            }
                        }
                    }

                    if (!progress.reattemptUsed && autoQuestions.isNotEmpty()) {
                        OutlinedButton(
                            onClick = { reattemptMode = !reattemptMode },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(
                                if (reattemptMode) {
                                    tr("পুনঃচেষ্টা বাতিল করুন", "Cancel Reattempt")
                                } else {
                                    tr("অটো-কুইজ পুনঃচেষ্টা (১ বার সুযোগ)", "Reattempt Auto-Quiz (1 Chance)")
                                },
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.5.sp
                            )
                        }
                    }
                }
            }
        }

        if (chapter.questions.isEmpty()) {
            item {
                SparcScholarlyCard {
                    Text(
                        tr(
                            "এই অধ্যায়ে এখনো কোনো অনুশীলনী প্রশ্ন যোগ করা হয়নি। অন্য অধ্যায় নির্বাচন করুন অথবা পাবলিশ ট্যাব থেকে ব্যবহারিক কাজ জমা দিন।",
                            "No exercise questions added for this chapter yet."
                        ),
                        fontSize = 13.sp,
                        color = p.muted
                    )
                }
            }
        } else {
            // Part I Banner: Auto-Scored Questions (A-E)
            if (autoQuestions.isNotEmpty()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.primarySoft,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                tr(
                                    "⚡ প্রথম ভাগ (অংশ A–E): অটো-মূল্যায়িত প্রশ্ন (${autoQuestions.size}টি)",
                                    "⚡ Part I (Sections A–E): Auto-Scored (${autoQuestions.size})"
                                ),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.5.sp,
                                color = p.primarySoftText
                            )
                            Text(
                                tr("মান: $autoMaxMarks", "Marks: $autoMaxMarks"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp,
                                color = p.primarySoftText
                            )
                        }
                    }
                }

                items(autoQuestions.size, key = { "auto-${autoQuestions[it].id}" }) { idx ->
                    val q = autoQuestions[idx]
                    val locked = isSubmitted && !reattemptMode
                    TemplateExerciseQuestionCard(
                        q = q,
                        currentAnswer = draftAnswers[q.id].orEmpty(),
                        isLocked = locked,
                        isSubmitted = isSubmitted,
                        awardedMarks = progress.awardedMarksByQuestion[q.id],
                        openScore = null,
                        onAnswerChange = { next ->
                            if (!locked) draftAnswers = draftAnswers + (q.id to next)
                        }
                    )
                }
            }

            // Part II Banner: Open / Analytical Questions (F-J)
            if (openQuestions.isNotEmpty()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.accentSoft,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                tr(
                                    "🎓 দ্বিতীয় ভাগ (অংশ F–J): সৃজনশীল ও বিশ্লেষণী প্রশ্ন (${openQuestions.size}টি)",
                                    "🎓 Part II (Sections F–J): Mentor-Graded (${openQuestions.size})"
                                ),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.5.sp,
                                color = p.accentText
                            )
                            Text(
                                tr("মান: $openMaxMarks", "Marks: $openMaxMarks"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp,
                                color = p.accentText
                            )
                        }
                    }
                }

                items(openQuestions.size, key = { "open-${openQuestions[it].id}" }) { idx ->
                    val q = openQuestions[idx]
                    TemplateExerciseQuestionCard(
                        q = q,
                        currentAnswer = draftAnswers[q.id].orEmpty(),
                        isLocked = isSubmitted,
                        isSubmitted = isSubmitted,
                        awardedMarks = null,
                        openScore = progress.openQuestionScores[q.id],
                        onAnswerChange = { next ->
                            if (!isSubmitted) draftAnswers = draftAnswers + (q.id to next)
                        }
                    )
                }
            }
        }

        // Per-Learning-Objective Self-Calibration & Submit Card
        item {
            SparcScholarlyCard {
                Text(
                    tr("⭐ শিখনফল আত্মমূল্যায়ন (LO Self-Calibration)", "⭐ Learning Objective Self-Calibration"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr(
                        "এই অধ্যায়ের প্রতিটি শিখনফল আপনি কতটুকু আয়ত্ত করেছেন (১–৫ তারকা)?",
                        "Rate your confidence on each Learning Objective (1–5 stars):"
                    ),
                    fontSize = 12.sp,
                    color = p.muted
                )

                outcomesList.forEachIndexed { idx, outcome ->
                    val currentStar = loRatings.getOrElse(idx) { 4 }
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.cardAlt,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = outcome,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.text
                            )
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
                    !isSubmitted && chapter.questions.isNotEmpty() -> {
                        SparcPrimaryButton(
                            text = tr("✅ অনুশীলনী জমা দিন ও Answer Key খুলুন", "✅ Submit Exercises & Unlock Answer Key"),
                            onClick = {
                                if (progress.stage.step < ProgressStage.READING_COMPLETED.step) {
                                    repository.declareReadingCompleted(chapter)
                                }
                                repository.submitExercises(chapter, draftAnswers, isReattempt = false)
                                repository.submitSelfRatings(chapter, loRatings)
                            }
                        )
                    }
                    reattemptMode -> {
                        SparcPrimaryButton(
                            text = tr("🔄 পুনঃচেষ্টা জমা দিন (১/১ সুযোগ)", "🔄 Submit Reattempt (1/1 Chance)"),
                            onClick = {
                                repository.submitExercises(chapter, draftAnswers, isReattempt = true)
                                reattemptMode = false
                            }
                        )
                    }
                    else -> {
                        SparcPrimaryButton(
                            text = tr("⭐ শিখনফল রেটিং সংরক্ষণ করুন", "⭐ Save Self-Calibration Ratings"),
                            onClick = {
                                repository.submitSelfRatings(chapter, loRatings)
                            }
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TemplateExerciseQuestionCard(
    q: AssessmentQuestion,
    currentAnswer: String,
    isLocked: Boolean,
    isSubmitted: Boolean,
    awardedMarks: Int?,
    openScore: Int?,
    onAnswerChange: (String) -> Unit
) {
    val p = LocalSparcPalette.current
    val meta = remember(q.id, q.categoryLabel, q.sectionCode, q.options.size) { resolveQuestionMeta(q) }
    val primaryBn = remember(q.id, q.promptBn, q.promptEn, q.bookPageRef) { cleanQuestionPromptBn(q) }
    val showEn = q.promptEn.isNotBlank() && q.promptEn.trim() != primaryBn.trim()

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
                    tr("প্রশ্ন ${q.questionNo}", "Q${q.questionNo}"),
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
            Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                Text(diffBadge, color = p.text, fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            }
            Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                Text(domainBadge, color = p.text, fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            }
            if (q.bookPageRef.isNotBlank()) {
                Surface(shape = RoundedCornerShape(50), color = p.accentSoft) {
                    Text("📖 ${q.bookPageRef}", color = p.accentText, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                }
            }
            Surface(shape = RoundedCornerShape(50), color = p.cardAlt, border = BorderStroke(0.5.dp, p.border)) {
                Text(tr("মান: ${q.maxMarks}", "Marks: ${q.maxMarks}"), color = p.text, fontSize = 10.5.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            }
            if (isSubmitted && q.isAutoScored && awardedMarks != null) {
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
            } else if (isSubmitted && !q.isAutoScored) {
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

        // Bilingual Question Prompt (with live blank preview for Fill-in-the-Blank)
        if (meta.key == "fill_blank") {
            val fillDisplay = currentAnswer.trim().ifBlank { tr(" [ শূন্যস্থান ] ", " [ blank ] ") }
            val annotatedBn = buildAnnotatedString {
                val parts = primaryBn.split(Regex("_{2,}"))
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
            Text(annotatedBn, style = MaterialTheme.typography.titleMedium, color = p.text)
            if (showEn) {
                Text(
                    q.promptEn.replace(Regex("_{2,}"), "[ ${currentAnswer.trim().ifBlank { "____" }} ]"),
                    fontSize = 12.5.sp,
                    color = p.muted
                )
            }
        } else {
            Text(primaryBn, style = MaterialTheme.typography.titleMedium, color = p.text)
            if (showEn) {
                Text(q.promptEn, fontSize = 12.5.sp, color = p.muted)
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
                val leftItems = remember(q.id, q.promptEn, q.promptBn) { extractMatchingLeftItems(q) }
                val rightChoices = remember(q.id, q.options) {
                    (q.options.ifEmpty { listOf("(a)", "(b)", "(c)", "(d)") })
                        .mapIndexed { idx, s -> extractRightChoiceKey(s, idx) }
                }
                val pairMap = remember(currentAnswer) { parseMatchingMap(currentAnswer) }

                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = p.cardAlt,
                    border = BorderStroke(0.5.dp, p.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            tr("ডান কলামের বিকল্পসমূহ:", "Right-column choices:"),
                            fontWeight = FontWeight.Bold,
                            fontSize = 11.5.sp,
                            color = p.primary
                        )
                        rightChoices.forEach { (key, cleanTxt) ->
                            Text("(${key.uppercase()}) $cleanTxt", fontSize = 12.sp, color = p.text)
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    leftItems.forEach { (num, lbl) ->
                        val pickedKey = pairMap[num].orEmpty()
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = p.cardAlt,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    "($num) $lbl",
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 12.5.sp,
                                    color = p.text
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    rightChoices.forEach { (rKey, _) ->
                                        val active = pickedKey == rKey
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = if (active) p.primary else p.card,
                                            border = BorderStroke(1.dp, if (active) p.primary else p.border),
                                            modifier = Modifier
                                                .weight(1f)
                                                .clickable(enabled = !isLocked) {
                                                    val next = pairMap + (num to rKey)
                                                    onAnswerChange(serializeMatchingMap(leftItems, next))
                                                }
                                        ) {
                                            Box(
                                                contentAlignment = Alignment.Center,
                                                modifier = Modifier.padding(vertical = 8.dp)
                                            ) {
                                                Text(
                                                    rKey.uppercase(),
                                                    color = if (active) Color.White else p.text,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    fontSize = 12.sp
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                Text(
                    tr(
                        "আপনার মিলকরণ উত্তর: ${currentAnswer.ifBlank { "এখনো নির্বাচন করা হয়নি" }}",
                        "Your matching pairs: ${currentAnswer.ifBlank { "Not selected yet" }}"
                    ),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = p.primary
                )
            }

            "mcq" -> {
                q.options.forEachIndexed { oIdx, opt ->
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

        // Unlocked Answer Key & Supervisor Model Points
        if (isSubmitted && (!q.lockedCorrectAnswer.isNullOrBlank() || q.explanationBn.isNotBlank() || q.supervisorModelPoints.isNotEmpty())) {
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

@Composable
private fun LiveSessionAndClinicView(
    sessions: List<OnlineSessionItem>,
    circleMembers: List<UserProfile>,
    canAssignPresenter: Boolean,
    repository: SparcRepository,
    onJoinJitsi: (OnlineSessionItem) -> Unit,
    onOpenExternal: (String) -> Unit
) {
    val p = LocalSparcPalette.current
    if (sessions.isEmpty()) {
        val instantSession = OnlineSessionItem(
            id = "instant-live",
            circleId = null,
            chapterNo = 1,
            title = tr("স্টাডি সার্কেল লাইভ রুম", "Study Circle Live Room"),
            scheduleLabel = tr("৪০ মিনিট সেশন", "40 Min Session"),
            presenterName = "",
            hoursUntilSession = 0,
            jitsiRoomName = "SPARC_Circle_Live",
            externalMeetingUrl = "https://meet.jit.si/SPARC_Circle_Live"
        )
        Box(modifier = Modifier.fillMaxSize().padding(16.dp)) {
            SparcScholarlyCard {
                Text(
                    tr("🎥 নির্ধারিত কোনো অনলাইন সেশন নেই", "🎥 No Scheduled Online Session Yet"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr(
                        "সার্কেলের ৮০% সদস্য অনুশীলনী সম্পন্ন করলে স্বয়ংক্রিয়ভাবে সেশন ঘোষিত হবে, অথবা এখনই ইনস্ট্যান্ট লাইভ রুমে যুক্ত হতে পারেন।",
                        "A group session is announced automatically at 80% completion, or you can open an instant live room now."
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.muted
                )
                SparcPrimaryButton(
                    text = tr("📹 ইনস্ট্যান্ট Jitsi লাইভ রুমে জয়েন করুন", "📹 Join Instant Jitsi Live Room"),
                    onClick = { onJoinJitsi(instantSession) }
                )
            }
        }
        return
    }
    val mainSession = sessions.first()
    val clinicSession = sessions.last()

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            SparcScholarlyCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        tr("অনলাইন সেশন (পর্ব ১/২ • ৪০ মি.)", "Online Session (Part 1/2 • 40 Min)"),
                        style = MaterialTheme.typography.titleMedium,
                        color = p.text
                    )
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = p.primarySoft,
                        modifier = Modifier.clickable {
                            repository.uploadSessionSlide(mainSession.id, "CPAR_Ch1_Slides.pdf")
                        }
                    ) {
                        Text(
                            text = if (mainSession.slideUploaded) tr("✓ স্লাইড যাচাইকৃত", "✓ Slides Verified") else tr("+ স্লাইড আপলোড", "+ Upload Slides"),
                            color = p.primarySoftText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                        )
                    }
                }

                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = p.primarySoft,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = "🎤 ${tr("অধ্যায়ের উপস্থাপক (Chapter Presenter)", "Chapter Presenter")}: ${trContent(mainSession.presenterName)}",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.5.sp,
                            color = p.primarySoftText
                        )
                        if (canAssignPresenter && circleMembers.isNotEmpty()) {
                            Text(
                                tr("সার্কেল লিড / মেন্টর কন্ট্রোল — পরবর্তী উপস্থাপক নির্বাচন করুন:", "Circle Lead / Mentor — Rotate Presenter:"),
                                fontSize = 11.sp,
                                color = p.primarySoftText.copy(alpha = 0.85f)
                            )
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(circleMembers.size) { idx ->
                                    val member = circleMembers[idx]
                                    val isCurrent = mainSession.presenterUserId == member.id ||
                                        mainSession.presenterName == member.name
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = if (isCurrent) p.primary else p.card,
                                        modifier = Modifier.clickable {
                                            repository.assignSessionPresenter(mainSession.id, member)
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

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = { onJoinJitsi(mainSession) },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Join Jitsi Video", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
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

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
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
    onDismiss: () -> Unit
) {
    val p = LocalSparcPalette.current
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
                    Text(trContent(session.title), style = MaterialTheme.typography.titleMedium, color = p.text, modifier = Modifier.weight(1f))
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
                        modelPoints = modelPointsRaw.lines()
                    )
                    onDismiss()
                }
            )
            Spacer(Modifier.height(16.dp))
        }
    }
}
