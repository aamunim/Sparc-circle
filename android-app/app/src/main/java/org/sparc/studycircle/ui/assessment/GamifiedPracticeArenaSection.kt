package org.sparc.studycircle.ui.assessment

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.model.*
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.SparcPrimaryButton
import org.sparc.studycircle.ui.components.SparcScholarlyCard

private fun normArcadeToken(raw: String): String {
    val ascii = raw.map { ch ->
        if (ch in '০'..'৯') ('0' + (ch - '০')) else ch
    }.joinToString("")
    return ascii
        .trim()
        .trim('.', ',', ';', ':', '!', '?', '"', '\'', '(', ')', '[', ']', '{', '}')
        .replace(Regex("\\s+"), " ")
        .lowercase()
}

private fun normArcadeBool(raw: String): String = when (normArcadeToken(raw)) {
    "true", "t", "yes", "1", "সত্য", "হ্যাঁ", "ঠিক", "সত্য true" -> "true"
    "false", "f", "no", "0", "মিথ্যা", "না", "ভুল", "মিথ্যা false" -> "false"
    else -> normArcadeToken(raw)
}

private fun isArcadeChoiceCorrect(q: ArcadePracticeQuestion, givenRaw: String): Boolean {
    val given = normArcadeToken(givenRaw)
    if (given.isBlank() || q.correctAnswer.isBlank()) return false

    if (q.category.contains("match")) {
        fun pairs(s: String): Map<String, String> {
            val ascii = s.map { ch -> if (ch in '০'..'৯') ('0' + (ch - '০')) else ch }.joinToString("")
            return Regex("([0-9]+)\\s*[-:=–>.)]+\\s*([a-zA-Z])")
                .findAll(ascii)
                .associate { it.groupValues[1] to it.groupValues[2].lowercase() }
        }
        val exp = pairs(q.correctAnswer)
        if (exp.isNotEmpty()) {
            val got = pairs(givenRaw)
            return exp.all { (k, v) -> got[k] == v }
        }
    }

    for (tok in q.correctAnswer.split("|")) {
        val nt = normArcadeToken(tok)
        if (nt.isBlank()) continue
        if (given == nt) return true
        if (q.category.contains("true") && normArcadeBool(givenRaw) == normArcadeBool(tok)) {
            return true
        }
        if (nt in listOf("a", "b", "c", "d") && q.options.isNotEmpty()) {
            val idx = nt[0] - 'a'
            if (idx in q.options.indices && given == normArcadeToken(q.options[idx])) {
                return true
            }
        }
    }
    return false
}

private fun buildArcadePlayableChoices(
    q: ArcadePracticeQuestion,
    pool: List<ArcadePracticeQuestion>
): List<String> {
    if (q.category.contains("true")) {
        return listOf("সত্য (True)", "মিথ্যা (False)")
    }
    if (q.options.size >= 2 && !q.category.contains("match")) {
        return q.options
    }
    if (q.category.contains("match")) {
        val clean = q.correctAnswer.trim().ifBlank { "1-a, 2-b, 3-c, 4-d" }
        return listOf(clean, "1-a, 2-b, 3-c, 4-d", "1-d, 2-c, 3-b, 4-a", "1-b, 2-d, 3-a, 4-c").distinct()
    }
    val primary = q.correctAnswer.split("|").firstOrNull()?.trim().orEmpty().ifBlank { "সঠিক উত্তর" }
    val distractors = pool
        .filter { it.id != q.id && it.correctAnswer.isNotBlank() }
        .mapNotNull { it.correctAnswer.split("|").firstOrNull()?.trim() }
        .filter { normArcadeToken(it) != normArcadeToken(primary) }
    val fallbacks = listOf("তাত্ত্বিক কাঠামো", "গুণগত পদ্ধতি", "৩", "৫", "প্রাথমিক উপাত্ত", "সমালোচনামূলক")
    val merged = (distractors + fallbacks)
        .filter { normArcadeToken(it) != normArcadeToken(primary) }
        .distinctBy { normArcadeToken(it) }
    val picks = listOf(primary) + merged.take(3)
    return picks.sortedBy { (it.length * 17 + q.questionNo * 31) % 13 }
}

private data class ArcadeFlashcard(
    val id: String,
    val tagBn: String,
    val tagEn: String,
    val front: String,
    val back: String
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun GamifiedPracticeArenaSection(
    state: SparcAppState,
    circle: StudyCircleGroup,
    chapter: ChapterItem,
    progress: ChapterProgressState,
    isAnswerReleased: Boolean,
    repository: SparcRepository
) {
    if (!chapter.arcadeEnabled) return

    val p = LocalSparcPalette.current
    val scope = rememberCoroutineScope()

    var activeMode by remember(chapter.id) { mutableStateOf<GamificationMode?>(null) }
    var loadingDeck by remember(chapter.id) { mutableStateOf(false) }
    var deckQuestions by remember(chapter.id) { mutableStateOf<List<ArcadePracticeQuestion>>(emptyList()) }
    var playQueue by remember(chapter.id) { mutableStateOf<List<ArcadePracticeQuestion>>(emptyList()) }

    var qIdx by remember(chapter.id) { mutableIntStateOf(0) }
    var correctCount by remember(chapter.id) { mutableIntStateOf(0) }
    var combo by remember(chapter.id) { mutableIntStateOf(1) }
    var maxCombo by remember(chapter.id) { mutableIntStateOf(1) }
    var hearts by remember(chapter.id) { mutableIntStateOf(3) }
    var timerSec by remember(chapter.id) { mutableIntStateOf(60) }
    var elapsedSec by remember(chapter.id) { mutableIntStateOf(0) }
    var finished by remember(chapter.id) { mutableStateOf(false) }

    // Lifelines (1 per run)
    var usedHint by remember(chapter.id) { mutableStateOf(false) }
    var usedFifty by remember(chapter.id) { mutableStateOf(false) }
    var usedFreeze by remember(chapter.id) { mutableStateOf(false) }
    var hintMessage by remember(chapter.id) { mutableStateOf("") }
    var hiddenChoices by remember(chapter.id) { mutableStateOf<Set<String>>(emptySet()) }
    var lastFeedback by remember(chapter.id) { mutableStateOf<Pair<Boolean, String>?>(null) }

    // 1v1 Peer Duel State
    val circlePeers = remember(circle.memberIds, state.directoryMembers, state.currentUser.id) {
        val idSet = circle.memberIds.toSet()
        val matching = state.directoryMembers.filter { it.id != state.currentUser.id && (idSet.isEmpty() || it.id in idSet) }
        matching.ifEmpty { state.directoryMembers.filter { it.id != state.currentUser.id }.take(10) }
    }
    var selectedOpponentId by remember(chapter.id, circlePeers.size) {
        mutableStateOf(circlePeers.firstOrNull()?.id.orEmpty())
    }
    var respondingDuel by remember(chapter.id) { mutableStateOf<QuizDuelItem?>(null) }
    var duelPickingPeer by remember(chapter.id) { mutableStateOf(true) }

    // Flashcard State
    var flashIdx by remember(chapter.id) { mutableIntStateOf(0) }
    var flipped by remember(chapter.id) { mutableStateOf(false) }
    var masteredFlashIds by remember(chapter.id) { mutableStateOf<Set<String>>(emptySet()) }

    val flashcards = remember(chapter.id, chapter.flashNotes, chapter.learningOutcomes, deckQuestions, isAnswerReleased) {
        buildList {
            chapter.flashNotes.forEachIndexed { idx, note ->
                add(
                    ArcadeFlashcard(
                        id = "fn-$idx",
                        tagBn = "📌 মূল ধারণা নোট #${idx + 1}",
                        tagEn = "📌 Key Note #${idx + 1}",
                        front = "অধ্যায় ${chapter.chapterNo}-এর মূল তাত্ত্বিক সূত্র #${idx + 1}",
                        back = note
                    )
                )
            }
            if (isAnswerReleased) {
                deckQuestions.take(8).forEach { q ->
                    if (q.correctAnswer.isNotBlank()) {
                        add(
                            ArcadeFlashcard(
                                id = "fq-${q.id}",
                                tagBn = "⚡ কুইজ রিভিশন • প্রশ্ন ${q.questionNo}",
                                tagEn = "⚡ Quiz Flashcard • Q${q.questionNo}",
                                front = q.promptBn,
                                back = "✔ ${q.correctAnswer.replace("|", " / ")}" +
                                    if (q.explanationBn.isNotBlank()) "\n💡 ${q.explanationBn}" else ""
                            )
                        )
                    }
                }
            }
            if (isEmpty()) {
                chapter.learningOutcomes.forEachIndexed { idx, lo ->
                    add(
                        ArcadeFlashcard(
                            id = "lo-$idx",
                            tagBn = "🎯 শিখনফল #${idx + 1}",
                            tagEn = "🎯 Learning Outcome #${idx + 1}",
                            front = "শিখনফল #${idx + 1} নিজের ভাষায় মনে করুন",
                            back = lo
                        )
                    )
                }
            }
        }
    }

    val pendingIncomingDuels = remember(state.quizDuels, state.currentUser.id, chapter.id) {
        state.quizDuels.filter {
            it.status == "pending" && it.opponentId == state.currentUser.id && it.chapterId == chapter.id
        }
    }

    val chapterTopRuns = remember(state.gamifiedRuns, chapter.id) {
        state.gamifiedRuns
            .filter { it.chapterId == chapter.id }
            .groupBy { it.userId }
            .mapValues { (_, list) -> list.maxByOrNull { it.xpAwarded }!! }
            .values
            .sortedByDescending { it.xpAwarded }
            .take(3)
    }

    val coopQuestXp = remember(state.gamifiedRuns, circle.id, circle.memberIds) {
        val mSet = circle.memberIds.toSet()
        state.gamifiedRuns
            .filter { circle.id.isBlank() || it.circleId == circle.id || it.userId in mSet }
            .sumOf { it.xpAwarded }
    }
    val coopGoalXp = (circle.memberIds.size.coerceAtLeast(3) * 60).coerceAtLeast(300)
    val coopRatio = (coopQuestXp.toFloat() / coopGoalXp.toFloat()).coerceIn(0f, 1f)

    fun finishCurrentRun(finalCorrect: Int, finalTotal: Int, finalMaxCombo: Int, finalHearts: Int, finalSec: Int) {
        if (finished || activeMode == null) return
        finished = true
        val mode = activeMode!!
        if (mode == GamificationMode.DUEL) {
            val incoming = respondingDuel
            if (incoming != null) {
                repository.respondPeerQuizDuel(incoming, finalCorrect, finalSec.coerceAtLeast(1))
            } else {
                val peer = circlePeers.find { it.id == selectedOpponentId }
                if (peer != null) {
                    repository.sendPeerQuizDuel(
                        chapter = chapter,
                        opponent = peer,
                        circleId = circle.id.ifBlank { null },
                        questionIds = playQueue.map { it.id },
                        score = finalCorrect,
                        timeSec = finalSec.coerceAtLeast(1),
                        totalQuestions = finalTotal
                    )
                }
            }
        } else {
            repository.completeGamifiedPracticeRun(
                chapter = chapter,
                circleId = circle.id.ifBlank { null },
                mode = mode,
                correctCount = finalCorrect,
                totalQuestions = finalTotal,
                maxCombo = finalMaxCombo,
                heartsLeft = finalHearts,
                durationSec = finalSec.coerceAtLeast(1)
            )
        }
    }

    // Live 1-second Ticker for Blitz Countdown & Duel Stopwatch
    LaunchedEffect(activeMode, finished, duelPickingPeer) {
        val m = activeMode ?: return@LaunchedEffect
        if (m == GamificationMode.FLASHCARD || finished) return@LaunchedEffect
        if (m == GamificationMode.DUEL && duelPickingPeer) return@LaunchedEffect

        while (!finished) {
            delay(1000L)
            elapsedSec += 1
            if (m == GamificationMode.BLITZ) {
                if (timerSec <= 1) {
                    timerSec = 0
                    finishCurrentRun(correctCount, qIdx.coerceAtLeast(1), maxCombo, hearts, elapsedSec)
                    break
                } else {
                    timerSec -= 1
                }
            }
        }
    }

    fun startMode(mode: GamificationMode, incomingDuel: QuizDuelItem? = null) {
        if (mode == GamificationMode.FLASHCARD) {
            activeMode = GamificationMode.FLASHCARD
            flashIdx = 0
            flipped = false
            masteredFlashIds = emptySet()
            finished = false
            elapsedSec = 0
            return
        }
        if (!isAnswerReleased) return

        loadingDeck = true
        scope.launch {
            val deck = repository.loadArcadeDeck(chapter)
            loadingDeck = false
            val validQs = deck.questions.filter { it.correctAnswer.isNotBlank() }
            deckQuestions = validQs
            if (validQs.isEmpty()) return@launch

            val queue = when (mode) {
                GamificationMode.BOSS_REVIEW -> {
                    val wrongSet = progress.awardedMarksByQuestion
                        .filter { (qid, marks) ->
                            val orig = chapter.questions.find { it.id == qid }
                            orig != null && orig.isAutoScored && marks < orig.maxMarks
                        }
                        .keys
                    val wrongQs = validQs.filter { it.id in wrongSet }
                    wrongQs.ifEmpty { validQs.take(8) }
                }
                GamificationMode.PUZZLE -> {
                    val puz = validQs.filter {
                        it.category.contains("fill") || it.category.contains("one") || it.category.contains("match")
                    }
                    if (puz.size >= 2) puz else validQs
                }
                GamificationMode.DUEL -> {
                    if (incomingDuel != null) {
                        val mapById = validQs.associateBy { it.id }
                        val exact = incomingDuel.questionIds.mapNotNull { mapById[it] }
                        respondingDuel = incomingDuel
                        duelPickingPeer = false
                        exact.ifEmpty { validQs.take(5) }
                    } else {
                        respondingDuel = null
                        duelPickingPeer = true
                        validQs.shuffled().take(5)
                    }
                }
                else -> validQs.shuffled()
            }

            playQueue = queue
            qIdx = 0
            correctCount = 0
            combo = 1
            maxCombo = 1
            hearts = 3
            timerSec = 60
            elapsedSec = 0
            finished = false
            usedHint = false
            usedFifty = false
            usedFreeze = false
            hintMessage = ""
            hiddenChoices = emptySet()
            lastFeedback = null
            activeMode = mode
        }
    }

    // Scholar League Badge
    val pts = state.currentUser.gamificationPoints
    val (leagueEmoji, leagueName) = when {
        pts >= 800 -> "💎" to tr("ডায়মন্ড স্কলার", "Diamond Scholar")
        pts >= 400 -> "🥇" to tr("গোল্ড গবেষক", "Gold Researcher")
        pts >= 150 -> "🥈" to tr("সিলভার বিশ্লেষক", "Silver Analyst")
        else -> "🥉" to tr("ব্রোঞ্জ পাঠক", "Bronze Reader")
    }

    // ========================================================================
    // ACTIVE GAMEPLAY ARENA CARD
    // ========================================================================
    if (activeMode != null) {
        val mode = activeMode!!
        SparcScholarlyCard(borderColor = p.primary) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = tr("← আর্কেড হাবে ফিরুন", "← Back to Arcade"),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = p.primary,
                    modifier = Modifier.clickable {
                        activeMode = null
                        respondingDuel = null
                    }
                )

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (mode == GamificationMode.BLITZ) {
                        Surface(
                            shape = RoundedCornerShape(50),
                            color = if (timerSec <= 12) Color(0xFFFEE2E2) else Color(0xFFFEF3C7)
                        ) {
                            Text(
                                "⏱ ${timerSec}s",
                                color = if (timerSec <= 12) Color(0xFF991B1B) else Color(0xFF92400E),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                            )
                        }
                    }
                    if (mode == GamificationMode.SURVIVAL) {
                        Text(
                            text = "❤️".repeat(hearts) + "🤍".repeat((3 - hearts).coerceAtLeast(0)),
                            fontSize = 13.sp
                        )
                    }
                    if (mode != GamificationMode.FLASHCARD) {
                        Surface(shape = RoundedCornerShape(50), color = Color(0xFFD1FAE5)) {
                            Text(
                                "🔥 ${combo}x",
                                color = Color(0xFF065F46),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                    }
                }
            }

            if (mode == GamificationMode.FLASHCARD) {
                if (flashcards.isEmpty()) {
                    Text(tr("এই অধ্যায়ে এখনো কোনো ফ্ল্যাশকার্ড নোটস নেই।", "No flashcards available yet."), fontSize = 12.sp, color = p.muted)
                } else if (finished) {
                    Text(
                        tr("🃏✨ ফ্ল্যাশকার্ড রিভিশন সম্পন্ন! (${masteredFlashIds.size}/${flashcards.size})", "🃏✨ Flashcard Review Complete! (${masteredFlashIds.size}/${flashcards.size})"),
                        style = MaterialTheme.typography.titleMedium,
                        color = p.primary,
                        fontWeight = FontWeight.ExtraBold
                    )
                    SparcPrimaryButton(
                        text = tr("🔄 আবার অনুশীলন করুন", "🔄 Practice Again"),
                        onClick = { startMode(GamificationMode.FLASHCARD) }
                    )
                } else {
                    val safeFlash = flashcards[flashIdx.coerceIn(0, flashcards.lastIndex)]
                    Text(
                        tr("কার্ড ${flashIdx + 1}/${flashcards.size} • আয়ত্ত: ${masteredFlashIds.size}টি", "Card ${flashIdx + 1}/${flashcards.size} • Mastered: ${masteredFlashIds.size}"),
                        fontSize = 11.5.sp,
                        color = p.muted,
                        fontWeight = FontWeight.Bold
                    )
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = p.cardAlt,
                        border = BorderStroke(1.5.dp, p.primary),
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 150.dp)
                            .clickable { flipped = !flipped }
                    ) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = if (flipped) tr("💡 উত্তর ও ব্যাখ্যা", "💡 Answer & Insight") else tr(safeFlash.tagBn, safeFlash.tagEn),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = p.primary
                            )
                            Text(
                                text = if (flipped) safeFlash.back else safeFlash.front,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.text,
                                textAlign = TextAlign.Center
                            )
                            Text(
                                text = tr("কার্ডে ট্যাপ করে ফ্লিপ করুন ↻", "Tap card to flip ↻"),
                                fontSize = 11.sp,
                                color = p.muted
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                flipped = false
                                if (flashIdx + 1 < flashcards.size) flashIdx += 1
                                else finishCurrentRun(masteredFlashIds.size, flashcards.size, 1, 3, elapsedSec + 5)
                            },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(tr("🔄 আবার দেখব", "🔄 Review Later"), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                        Button(
                            onClick = {
                                val nextSet = masteredFlashIds + safeFlash.id
                                masteredFlashIds = nextSet
                                flipped = false
                                if (flashIdx + 1 < flashcards.size) flashIdx += 1
                                else finishCurrentRun(nextSet.size, flashcards.size, 2, 3, elapsedSec + 5)
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(tr("✓ আয়ত্ত হয়েছে", "✓ Got It"), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
            } else if (mode == GamificationMode.DUEL && duelPickingPeer) {
                Text(
                    tr("⚔️ ১-বনাম-১ সহপাঠী কুইজ ডুয়েল (${playQueue.size}টি প্রশ্ন)", "⚔️ 1v1 Peer Quiz Duel (${playQueue.size} Questions)"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text,
                    fontWeight = FontWeight.ExtraBold
                )
                if (circlePeers.isEmpty()) {
                    Text(tr("আপনার স্টাডি সার্কেলে এখনো অন্য সহপাঠী যুক্ত হননি।", "No classmates in your Study Circle yet."), fontSize = 12.sp, color = p.muted)
                } else {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(circlePeers.size) { idx ->
                            val peer = circlePeers[idx]
                            val picked = peer.id == selectedOpponentId
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (picked) p.primarySoft else p.cardAlt,
                                border = BorderStroke(1.5.dp, if (picked) p.primary else p.border),
                                modifier = Modifier.clickable { selectedOpponentId = peer.id }
                            ) {
                                Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                                    Text(
                                        trContent(peer.name),
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 12.sp,
                                        color = if (picked) p.primarySoftText else p.text
                                    )
                                    Text(
                                        "${peer.gamificationPoints} XP",
                                        fontSize = 10.5.sp,
                                        color = if (picked) p.primarySoftText else p.muted
                                    )
                                }
                            }
                        }
                    }
                    SparcPrimaryButton(
                        text = tr("⚔️ ডুয়েল স্প্রিন্ট শুরু করুন", "⚔️ Start Duel Sprint"),
                        enabled = selectedOpponentId.isNotBlank(),
                        onClick = { duelPickingPeer = false }
                    )
                }
            } else if (finished) {
                Text(
                    text = when {
                        mode == GamificationMode.SURVIVAL && hearts == 0 ->
                            tr("💔 হার্ট শেষ হয়েছে — চমৎকার চেষ্টা!", "💔 Out of Hearts — Great Effort!")
                        mode == GamificationMode.BOSS_REVIEW ->
                            tr("👾 অভিনন্দন! মিসটেক রিভিশন বস পরাজিত!", "👾 Mistake Boss Defeated!")
                        else ->
                            tr("🏆 অভিনন্দন! গেমিফাইড রাউন্ড সম্পন্ন!", "🏆 Awesome! Gamified Round Complete!")
                    },
                    style = MaterialTheme.typography.titleMedium,
                    color = p.primary,
                    fontWeight = FontWeight.ExtraBold
                )
                Text(
                    tr(
                        "সঠিক উত্তর: $correctCount • সর্বোচ্চ কম্বো: 🔥 ${maxCombo}x • সময়: ${elapsedSec}s",
                        "Correct: $correctCount • Max Combo: 🔥 ${maxCombo}x • Time: ${elapsedSec}s"
                    ),
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = p.text
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { activeMode = null },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("আর্কেড হাব", "Arcade Hub"), fontWeight = FontWeight.Bold)
                    }
                    Button(
                        onClick = { startMode(mode) },
                        colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("🔄 আবার খেলুন", "🔄 Play Again"), fontWeight = FontWeight.Bold)
                    }
                }
            } else if (playQueue.isNotEmpty()) {
                val curQ = playQueue[qIdx.coerceIn(0, playQueue.lastIndex)]
                val choices = remember(curQ.id, deckQuestions.size) {
                    buildArcadePlayableChoices(curQ, deckQuestions)
                }

                if (mode == GamificationMode.BOSS_REVIEW) {
                    val bossHp = ((playQueue.size - correctCount).toFloat() / playQueue.size.coerceAtLeast(1).toFloat()).coerceIn(0f, 1f)
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(tr("👾 রিভিশন বস HP", "👾 Revision Boss HP"), fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = Color(0xFF991B1B))
                            Text("${(bossHp * 100).toInt()}%", fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = Color(0xFF991B1B))
                        }
                        LinearProgressIndicator(
                            progress = { bossHp },
                            modifier = Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(50)),
                            color = Color(0xFFE11D48),
                            trackColor = Color(0xFFFEE2E2)
                        )
                    }
                }

                respondingDuel?.let { rd ->
                    Surface(shape = RoundedCornerShape(10.dp), color = Color(0xFFEEF2FF), modifier = Modifier.fillMaxWidth()) {
                        Text(
                            tr(
                                "⚔️ ${rd.challengerName}-এর টার্গেট: ${rd.challengerScore}/${rd.totalQuestions} (${rd.challengerTimeSec}s)",
                                "⚔️ ${rd.challengerName}'s target: ${rd.challengerScore}/${rd.totalQuestions} (${rd.challengerTimeSec}s)"
                            ),
                            color = Color(0xFF312E81),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(8.dp)
                        )
                    }
                }

                val arenaPageRef = curQ.bookPageRef.trim().ifBlank { chapter.defaultPageRefLabel() }
                if (arenaPageRef.isNotBlank()) {
                    Surface(shape = RoundedCornerShape(50), color = p.accentSoft) {
                        Text(
                            text = "📖 ${tr("বইয়ের পৃষ্ঠা:", "Book Page:")} $arenaPageRef",
                            color = p.accentText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }

                val leadArenaPrompt = curQ.promptEn.trim().ifBlank { curQ.promptBn.trim() }
                Text(
                    text = leadArenaPrompt,
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text,
                    fontWeight = FontWeight.ExtraBold
                )
                if (curQ.promptEn.isNotBlank() && curQ.promptBn.isNotBlank() && curQ.promptEn.trim() != curQ.promptBn.trim()) {
                    Text(
                        text = curQ.promptBn.trim(),
                        fontSize = 12.5.sp,
                        color = p.muted.copy(alpha = 0.78f)
                    )
                }

                if (hintMessage.isNotBlank()) {
                    Surface(shape = RoundedCornerShape(10.dp), color = Color(0xFFFEF3C7), modifier = Modifier.fillMaxWidth()) {
                        Text(
                            hintMessage,
                            color = Color(0xFF92400E),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(8.dp)
                        )
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    choices.forEach { choice ->
                        val eliminated = choice in hiddenChoices
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = if (eliminated) p.cardAlt.copy(alpha = 0.4f) else p.cardAlt,
                            border = BorderStroke(1.dp, p.border),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable(enabled = !eliminated) {
                                    val cleanVal = if (curQ.category.contains("true")) {
                                        if (choice.startsWith("সত্য")) "True" else "False"
                                    } else choice
                                    val ok = isArcadeChoiceCorrect(curQ, cleanVal)
                                    val nextCorrect = if (ok) correctCount + 1 else correctCount
                                    val nextCombo = if (ok) combo + 1 else 1
                                    val nextMax = maxOf(maxCombo, nextCombo)
                                    val nextHearts = if (!ok && mode == GamificationMode.SURVIVAL) (hearts - 1).coerceAtLeast(0) else hearts

                                    correctCount = nextCorrect
                                    combo = nextCombo
                                    maxCombo = nextMax
                                    hearts = nextHearts
                                    hintMessage = ""
                                    hiddenChoices = emptySet()

                                    if (ok && mode == GamificationMode.BLITZ && nextCombo % 3 == 0) {
                                        timerSec += 3
                                        lastFeedback = true to "🔥 ${nextCombo}x কম্বো! +3s বোনাস!"
                                    } else {
                                        lastFeedback = ok to (if (ok) "✓ সঠিক উত্তর!" else "✗ সঠিক: ${curQ.correctAnswer.split("|").first()}")
                                    }

                                    if (mode == GamificationMode.SURVIVAL && nextHearts <= 0) {
                                        finishCurrentRun(nextCorrect, playQueue.size, nextMax, 0, elapsedSec + 1)
                                    } else if (qIdx + 1 >= playQueue.size) {
                                        if (mode == GamificationMode.BLITZ) {
                                            playQueue = playQueue.shuffled()
                                            qIdx = 0
                                        } else {
                                            finishCurrentRun(nextCorrect, playQueue.size, nextMax, nextHearts, elapsedSec + 1)
                                        }
                                    } else {
                                        qIdx += 1
                                    }
                                }
                        ) {
                            Text(
                                text = choice,
                                color = if (eliminated) p.muted.copy(alpha = 0.4f) else p.text,
                                textDecoration = if (eliminated) TextDecoration.LineThrough else TextDecoration.None,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.5.sp,
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp)
                            )
                        }
                    }
                }

                lastFeedback?.let { (ok, fbTxt) ->
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = if (ok) Color(0xFFD1FAE5) else Color(0xFFFEE2E2),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            fbTxt,
                            color = if (ok) Color(0xFF065F46) else Color(0xFF991B1B),
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 11.5.sp,
                            modifier = Modifier.padding(8.dp)
                        )
                    }
                }

                // 3 Academic Power-Ups Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    val cluePrefix = tr("💡 সূত্র:", "💡 Hint:")
                    OutlinedButton(
                        onClick = {
                            usedHint = true
                            val firstCh = curQ.correctAnswer.trim().take(1)
                            val pg = if (curQ.bookPageRef.isNotBlank()) "[${curQ.bookPageRef}] " else ""
                            hintMessage = "$cluePrefix $pg\"$firstCh...\""
                        },
                        enabled = !usedHint,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(tr("💡 হিন্ট", "💡 Hint"), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    OutlinedButton(
                        onClick = {
                            usedFifty = true
                            val wrongs = choices.filter { !isArcadeChoiceCorrect(curQ, it) }.take(2).toSet()
                            hiddenChoices = wrongs
                        },
                        enabled = !usedFifty,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("✂️ ৫০:৫০", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    if (mode == GamificationMode.BLITZ) {
                        OutlinedButton(
                            onClick = {
                                usedFreeze = true
                                timerSec += 15
                            },
                            enabled = !usedFreeze,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text("❄️ +15s", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
        return
    }

    // ========================================================================
    // LAUNCHPAD GAMIFICATION ARCADE HUB CARD
    // ========================================================================
    SparcScholarlyCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    tr("🎮 গেমিফাইড পাঠ অনুশীলন আর্কেড", "🎮 Gamified Practice Arcade"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.primary,
                    fontWeight = FontWeight.ExtraBold
                )
                Text(
                    tr(
                        "খেলার ছলে রিভিশন, ১v১ সহপাঠী ডুয়েল ও সার্কেল কোয়েস্ট",
                        "Blitz, 3-Hearts, 1v1 Peer Duels & Study Circle Quests"
                    ),
                    fontSize = 11.5.sp,
                    color = p.muted
                )
            }
            Surface(shape = RoundedCornerShape(50), color = Color(0xFFFEF3C7)) {
                Text(
                    "$leagueEmoji $leagueName",
                    color = Color(0xFF92400E),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                )
            }
        }

        // Incoming 1v1 Duel Challenge Alert
        if (pendingIncomingDuels.isNotEmpty() && isAnswerReleased) {
            val topDuel = pendingIncomingDuels.first()
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = Color(0xFFEEF2FF),
                border = BorderStroke(1.dp, Color(0xFF818CF8)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            tr(
                                "⚔️ ${trContent(topDuel.challengerName)} আপনাকে ডুয়েল পাঠিয়েছেন!",
                                "⚔️ ${trContent(topDuel.challengerName)} challenged you!"
                            ),
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp,
                            color = Color(0xFF312E81)
                        )
                        Text(
                            tr(
                                "টার্গেট স্কোর: ${topDuel.challengerScore}/${topDuel.totalQuestions} (${topDuel.challengerTimeSec}s)",
                                "Target: ${topDuel.challengerScore}/${topDuel.totalQuestions} (${topDuel.challengerTimeSec}s)"
                            ),
                            fontSize = 11.sp,
                            color = Color(0xFF4338CA)
                        )
                    }
                    Button(
                        onClick = { startMode(GamificationMode.DUEL, topDuel) },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4F46E5)),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(tr("গ্রহণ করুন", "Accept"), fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        if (!isAnswerReleased) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = Color(0xFFFFFBEB),
                border = BorderStroke(1.dp, Color(0xFFFCD34D)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    tr(
                        "🛡️ পরীক্ষা মোডে উত্তরপত্র পাবলিশ হওয়ার আগ পর্যন্ত শুধু ‘🃏 ৩ডি ফ্লিপ ফ্ল্যাশকার্ড’ খোলা আছে; ফলাফল প্রকাশিত হলেই সব কুইজ গেম আনলক হবে!",
                        "🛡️ During locked Exam Mode, 3D Flashcards remain open; quiz games unlock right after results publish!"
                    ),
                    color = Color(0xFF92400E),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(10.dp)
                )
            }
        }

        // 6 Gamification Mode Cards (2x3 Grid)
        val arcadeCards = listOf(
            Triple(GamificationMode.BLITZ, Color(0xFFFEF3C7) to Color(0xFF92400E), tr("৬০ সেকেন্ড স্পিড রান", "60s Speed Run")),
            Triple(GamificationMode.SURVIVAL, Color(0xFFFFE4E6) to Color(0xFF9F1239), tr("❤️❤️❤️ নির্ভুল পাঠ", "❤️❤️❤️ 3 Lives")),
            Triple(GamificationMode.DUEL, Color(0xFFE0E7FF) to Color(0xFF3730A3), tr("সহপাঠীকে চ্যালেঞ্জ", "Challenge Peer")),
            Triple(GamificationMode.BOSS_REVIEW, Color(0xFFF3E8FF) to Color(0xFF6B21A8), tr("ভুল প্রশ্নের বস যুদ্ধ", "Mistake Boss HP")),
            Triple(GamificationMode.PUZZLE, Color(0xFFCCFBF1) to Color(0xFF115E59), tr("শব্দ-টাইলস ও মিলকরণ", "Tap Tiles & Pairs")),
            Triple(GamificationMode.FLASHCARD, Color(0xFFD1FAE5) to Color(0xFF065F46), tr("নোটস মেমোরি ডেক", "Safe Study Deck"))
        )

        arcadeCards.chunked(2).forEach { pair ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                pair.forEach { (m, colors, subTxt) ->
                    val (bg, fg) = colors
                    val locked = !isAnswerReleased && m != GamificationMode.FLASHCARD
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = if (locked) p.cardAlt else bg,
                        border = BorderStroke(1.dp, if (locked) p.border else fg.copy(alpha = 0.25f)),
                        modifier = Modifier
                            .weight(1f)
                            .clickable(enabled = !locked && !loadingDeck) { startMode(m) }
                    ) {
                        Column(
                            modifier = Modifier.padding(11.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            Text(
                                text = "${m.emoji} ${tr(m.labelBn, m.labelEn)}",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 12.sp,
                                color = if (locked) p.muted else fg,
                                maxLines = 1
                            )
                            Text(
                                text = if (locked) tr("🔒 পরীক্ষা লকড", "🔒 Exam Locked") else subTxt,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (locked) p.muted else fg.copy(alpha = 0.85f),
                                maxLines = 1
                            )
                        }
                    }
                }
            }
        }

        // Mode 6: Study Circle Co-op Quest Progress Bar + Chapter Top-3 Arcade Scholars
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = p.cardAlt,
            border = BorderStroke(1.dp, p.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        tr("🤝 সার্কেল সাপ্তাহিক কো-অপ কোয়েস্ট", "🤝 Circle Weekly Co-op Quest"),
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 12.sp,
                        color = p.text
                    )
                    Text(
                        "$coopQuestXp / $coopGoalXp XP",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 11.5.sp,
                        color = p.primary
                    )
                }
                LinearProgressIndicator(
                    progress = { coopRatio },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(7.dp)
                        .clip(RoundedCornerShape(50)),
                    color = Color(0xFF10B981),
                    trackColor = p.border.copy(alpha = 0.35f)
                )
                if (chapterTopRuns.isNotEmpty()) {
                    val leaders = chapterTopRuns.mapIndexed { idx, r ->
                        val medal = when (idx) {
                            0 -> "🥇"
                            1 -> "🥈"
                            else -> "🥉"
                        }
                        "$medal ${trContent(r.userName)} (+${r.xpAwarded})"
                    }.joinToString(" • ")
                    Text(
                        leaders,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = p.muted
                    )
                }
            }
        }
    }
}
