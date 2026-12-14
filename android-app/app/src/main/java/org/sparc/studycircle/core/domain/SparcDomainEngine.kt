package org.sparc.studycircle.core.domain

import org.sparc.studycircle.core.model.*
import kotlin.math.ceil
import kotlin.math.max

/**
 * Pure, deterministic domain engine implementing all SPARC Study Circle v2.0 business rules,
 * state transitions, rate limits, grading formulas, calibration flags, and matchmaking logic.
 */
object SparcDomainEngine {

    val PRESET_POKE_MESSAGES = listOf(
        "এগিয়ে চলুন!",
        "পড়া কেমন চলছে?",
        "আমরা আপনার অপেক্ষায়!",
        "চলুন একসাথে অধ্যায়টি শেষ করি।",
        "আপনি পারবেন!"
    )

    val QUICK_POKE_REPLIES = listOf("ধন্যবাদ!", "করছি!")

    val QUICK_INVITE_TEMPLATES = listOf(
        "আমি দ্রুত পড়া শেষ করতে চাই। আপনিও জয়েন করুন এই বইয়ের গ্রুপে।",
        "আমাদের রিসার্চ ইন্টারেস্ট এক! চলুন একসাথে CPAR স্টাডি সার্কেলে যুক্ত হই।",
        "এই বইয়ের ১ম অধ্যায় ফ্রি—চলুন আজই স্টাডি সার্কেল শুরু করি।"
    )

    const val COMPASSIONATE_OVERDUE_MESSAGE = "সময় নিন — আপনার দল আপনার সঙ্গে আছে"

    // ------------------------------------------------------------------------
    // 1. Reading Speed & Daily Page Target Estimator (Section 3.3 & 7.2)
    // ------------------------------------------------------------------------
    fun calculateDailyPageTarget(totalPages: Int, targetDays: Int): Int {
        require(totalPages > 0) { "Total pages must be positive" }
        val safeDays = max(targetDays, 1)
        return ceil(totalPages.toDouble() / safeDays.toDouble()).toInt()
    }

    fun estimateDaysFromDailyMinutes(
        totalPages: Int,
        defaultReadingMinutes: Int,
        dailyAllocatedMinutes: Int
    ): Pair<Int, Int> {
        val safeDailyMinutes = max(dailyAllocatedMinutes, 5)
        val estimatedDays = max(1, ceil(defaultReadingMinutes.toDouble() / safeDailyMinutes.toDouble()).toInt())
        val dailyPages = calculateDailyPageTarget(totalPages, estimatedDays)
        return estimatedDays to dailyPages
    }

    // ------------------------------------------------------------------------
    // 2. Group Activation & Dual Supervisor Voting (Section 4.1 - 4.2 & 7.2)
    // ------------------------------------------------------------------------
    fun evaluateCircleActivation(circle: StudyCircleGroup): CircleStatus {
        if (circle.status == CircleStatus.COMPLETED) return CircleStatus.COMPLETED
        return if (circle.memberIds.distinct().size >= circle.minMembersRequired) {
            CircleStatus.ACTIVE
        } else {
            CircleStatus.FORMING
        }
    }

    fun resolveElectedSupervisor(circle: StudyCircleGroup): Pair<String?, SupervisorAssignmentType?> {
        if (circle.supervisorAssignmentType == SupervisorAssignmentType.ADMIN_ASSIGNED) {
            return circle.supervisorId to SupervisorAssignmentType.ADMIN_ASSIGNED
        }
        val memberCount = circle.memberIds.distinct().size
        if (memberCount == 0 || circle.supervisorVotes.isEmpty()) {
            return circle.supervisorId to circle.supervisorAssignmentType
        }
        val topEntry = circle.supervisorVotes.values
            .groupingBy { it }
            .eachCount()
            .maxByOrNull { it.value }

        return if (topEntry != null && topEntry.value > memberCount / 2) {
            topEntry.key to SupervisorAssignmentType.MEMBER_VOTED
        } else {
            circle.supervisorId to circle.supervisorAssignmentType
        }
    }

    /**
     * Resolves the member-elected Circle Lead (Moderator) completely independently
     * from the SPARC-appointed Mentor (supervisorId).
     */
    fun resolveElectedCircleLead(circle: StudyCircleGroup): String? {
        val memberCount = circle.memberIds.distinct().size
        if (circle.circleLeadVotes.isEmpty()) {
            return circle.circleLeadId
        }
        val topEntry = circle.circleLeadVotes.values
            .groupingBy { it }
            .eachCount()
            .maxByOrNull { it.value } ?: return circle.circleLeadId

        return if (memberCount == 0 || topEntry.value > memberCount / 2 || circle.circleLeadId == null) {
            topEntry.key
        } else {
            circle.circleLeadId
        }
    }

    fun canUserManageCircle(user: UserProfile, circle: StudyCircleGroup): Boolean {
        return user.role.canLeadCircle ||
            circle.circleLeadId == user.id ||
            circle.supervisorId == user.id ||
            circle.initiatorId == user.id
    }

    fun resolveUserActivityBadges(
        userId: String,
        earnedBadges: List<String> = emptyList(),
        activeCircle: StudyCircleGroup? = null,
        sessions: List<OnlineSessionItem> = emptyList(),
        coAuthorUserIds: Set<String> = emptySet(),
        peerBuddyUserIds: Set<String> = emptySet()
    ): List<ActivityRoleBadge> = buildList {
        if (activeCircle?.initiatorId == userId ||
            earnedBadges.any { it.contains("Starter", ignoreCase = true) || it.contains("Initiator", ignoreCase = true) }
        ) {
            add(ActivityRoleBadge.CIRCLE_INITIATOR)
        }
        if (activeCircle?.circleLeadId == userId) {
            add(ActivityRoleBadge.CIRCLE_LEAD)
        }
        if (sessions.any { !it.isResearchClinic && it.presenterUserId == userId }) {
            add(ActivityRoleBadge.CHAPTER_PRESENTER)
        }
        if (userId in coAuthorUserIds) {
            add(ActivityRoleBadge.CO_AUTHOR)
        }
        if (userId in peerBuddyUserIds) {
            add(ActivityRoleBadge.PEER_BUDDY)
        }
    }

    // ------------------------------------------------------------------------
    // 3. Peer Motivation ('Poke') Rate-Limiter & Quiet Hours (Section 4.3)
    // ------------------------------------------------------------------------
    sealed class PokeValidationResult {
        data class Allowed(val deliveryMode: PokeDeliveryMode) : PokeValidationResult()
        data class Blocked(val reasonBn: String) : PokeValidationResult()
    }

    fun validatePoke(
        senderId: String,
        receiverId: String,
        receiverStage: ProgressStage,
        presetMessage: String,
        existingPokesToday: List<PokeItem>,
        currentHour24Dhaka: Int,
        isReceiverMuted: Boolean,
        allowAnyPeerAndCustomMessage: Boolean = false
    ): PokeValidationResult {
        if (senderId == receiverId) {
            return PokeValidationResult.Blocked("নিজেকে Poke পাঠানো যাবে না।")
        }
        if (presetMessage.trim().isEmpty()) {
            return PokeValidationResult.Blocked("একটি উৎসাহমূলক বার্তা লিখুন বা বেছে নিন।")
        }
        if (!allowAnyPeerAndCustomMessage) {
            if (presetMessage !in PRESET_POKE_MESSAGES) {
                return PokeValidationResult.Blocked("শুধুমাত্র নির্ধারিত উৎসাহমূলক বার্তা পাঠানো যাবে।")
            }
            if (receiverStage.step >= ProgressStage.EXERCISES_SUBMITTED.step) {
                return PokeValidationResult.Blocked("এই সদস্য ইতোমধ্যে অনুশীলনী জমা দিয়েছেন।")
            }
        }
        val maxDailyPokes = if (allowAnyPeerAndCustomMessage) 10 else 3
        val senderCountToday = existingPokesToday.count { it.senderId == senderId }
        if (senderCountToday >= maxDailyPokes) {
            return PokeValidationResult.Blocked("আপনি আজকের সর্বোচ্চ Poke সীমা ($maxDailyPokes টি) পূর্ণ করেছেন।")
        }
        if (!allowAnyPeerAndCustomMessage) {
            val alreadyPokedSamePerson = existingPokesToday.any {
                it.senderId == senderId && it.receiverId == receiverId
            }
            if (alreadyPokedSamePerson) {
                return PokeValidationResult.Blocked("একজন সদস্যকে দিনে সর্বোচ্চ ১টি Poke পাঠানো যায়।")
            }
        }

        val receiverInstantCount = existingPokesToday.count {
            it.receiverId == receiverId && it.deliveryMode == PokeDeliveryMode.INSTANT
        }
        val isQuietHours = currentHour24Dhaka >= 22 || currentHour24Dhaka < 7

        val delivery = when {
            isReceiverMuted -> PokeDeliveryMode.MUTED
            isQuietHours -> PokeDeliveryMode.QUIET_HOURS_QUEUED
            receiverInstantCount >= 3 -> PokeDeliveryMode.DAILY_SUMMARY
            else -> PokeDeliveryMode.INSTANT
        }
        return PokeValidationResult.Allowed(delivery)
    }

    // ------------------------------------------------------------------------
    // 4. 6-Stage State Machine, Auto-Grading & 48h Re-Attempt (Section 5)
    // ------------------------------------------------------------------------
    fun canModifyExpectedDate(progress: ChapterProgressState): Boolean =
        progress.dateModifiedCount < 1 && progress.stage.step < ProgressStage.EXERCISES_SUBMITTED.step

    fun isChapterUnlockedForUser(
        book: BookItem,
        chapterNo: Int,
        previousChapterProgress: ChapterProgressState?
    ): Boolean {
        if (chapterNo == 1 && book.isFirstChapterFree) return true
        if (chapterNo == 1) return true
        return previousChapterProgress?.stage == ProgressStage.LEARNING_VERIFIED
    }

    fun canUseAutoScoreReattempt(progress: ChapterProgressState): Boolean {
        return progress.stage == ProgressStage.EXERCISES_SUBMITTED &&
            !progress.reattemptUsed &&
            progress.hoursSinceFirstSubmission >= 48
    }

    data class AutoGradeOutcome(
        val autoScore: Int,
        val genuinenessPassed: Boolean
    )

    private fun normToken(raw: String): String {
        val asciiDigits = raw.map { ch ->
            if (ch in '০'..'৯') ('0' + (ch - '০')) else ch
        }.joinToString("")
        return asciiDigits
            .trim()
            .trim('.', ',', ';', ':', '!', '?', '"', '\'', '(', ')', '[', ']', '{', '}')
            .replace(Regex("\\s+"), " ")
            .lowercase()
    }

    private fun normBool(raw: String): String = when (normToken(raw)) {
        "true", "t", "yes", "1", "সত্য", "হ্যাঁ", "ঠিক", "সত্য true", "✓ সত্য true" -> "true"
        "false", "f", "no", "0", "মিথ্যা", "না", "ভুল", "মিথ্যা false", "✗ মিথ্যা false" -> "false"
        else -> normToken(raw)
    }

    private fun parsePairMap(raw: String): Map<String, String> {
        val ascii = raw.map { ch -> if (ch in '০'..'৯') ('0' + (ch - '০')) else ch }.joinToString("")
        return Regex("([0-9]+)\\s*[-:=–>.)]+\\s*([a-zA-Z])")
            .findAll(ascii)
            .associate { it.groupValues[1] to it.groupValues[2].lowercase() }
    }

    fun gradeAutoQuestions(
        questions: List<AssessmentQuestion>,
        submittedAnswers: Map<String, String>
    ): AutoGradeOutcome {
        var score = 0
        var genuinenessOk = true
        for (q in questions.filter { it.isAutoScored }) {
            val rawGiven = submittedAnswers[q.id]?.trim().orEmpty()
            val expectedRaw = q.lockedCorrectAnswer?.trim()
            var awarded = 0

            if (expectedRaw != null && rawGiven.isNotBlank() && expectedRaw.isNotBlank()) {
                val cat = q.categoryLabel.lowercase()
                if (cat.contains("match")) {
                    val expectedPairs = parsePairMap(expectedRaw)
                    if (expectedPairs.isNotEmpty()) {
                        val givenPairs = parsePairMap(rawGiven)
                        val hits = expectedPairs.count { (k, v) -> givenPairs[k] == v }
                        awarded = kotlin.math.round((hits.toDouble() / expectedPairs.size.toDouble()) * q.maxMarks.coerceAtLeast(1)).toInt()
                    }
                }
                if (awarded == 0) {
                    val normGiven = normToken(rawGiven)
                    val matched = expectedRaw.split('|').any { tok ->
                        val normTok = normToken(tok)
                        if (normTok.isBlank()) return@any false
                        if (normGiven == normTok) return@any true
                        if (cat.contains("true") || cat.contains("false") || q.sectionCode.equals("D", true)) {
                            if (normBool(rawGiven) == normBool(tok)) return@any true
                        }
                        if (normTok.length == 1 && normTok[0] in 'a'..'d') {
                            val idx = normTok[0] - 'a'
                            val optText = q.options.getOrNull(idx)
                            if (optText != null && normGiven == normToken(optText)) return@any true
                        }
                        false
                    }
                    if (matched) awarded = q.maxMarks.coerceAtLeast(1)
                }
            }

            score += awarded
            if (awarded == 0 && q.isGenuinenessCheck) {
                genuinenessOk = false
            }
        }
        return AutoGradeOutcome(autoScore = score, genuinenessPassed = genuinenessOk)
    }

    // ------------------------------------------------------------------------
    // 5. Self-Rating Calibration, Red-Flags & Learning Verification (5.3-5.4)
    // ------------------------------------------------------------------------
    fun computeCalibrationFlags(
        selfRatings: List<Int>,
        totalScore: Int,
        totalMarks: Int
    ): List<CalibrationFlag> {
        if (selfRatings.isEmpty() || totalMarks <= 0) return emptyList()
        val avgRating = selfRatings.average()
        val scorePct = (totalScore.toDouble() / totalMarks.toDouble()) * 100.0
        return buildList {
            if (avgRating >= 4.0 && scorePct < 50.0) add(CalibrationFlag.OVER_CONFIDENT)
            if (avgRating <= 2.0 && scorePct >= 80.0) add(CalibrationFlag.UNDER_CONFIDENT)
        }
    }

    fun evaluateProgressVerification(
        progress: ChapterProgressState,
        chapterType: ChapterType,
        missedWritingAfterDeadline: Boolean = false
    ): ChapterProgressState {
        val totalScore = progress.autoScore + (progress.supervisorScore ?: 0)
        val scorePct = (totalScore.toDouble() / chapterType.totalMarks.toDouble()) * 100.0

        val calibration = computeCalibrationFlags(
            selfRatings = progress.selfRatings,
            totalScore = totalScore,
            totalMarks = chapterType.totalMarks
        )

        val redFlags = buildList {
            if (progress.stage == ProgressStage.NOT_STARTED) {
                add("পড়ার ঘোষণা দেওয়া হয়নি")
            }
            if (progress.expectedCompletionDaysFromToday < -7 &&
                progress.stage.step < ProgressStage.EXERCISES_SUBMITTED.step
            ) {
                add("নির্ধারিত সময়ের চেয়ে ৭ দিনের বেশি দেরি")
            }
            if (progress.stage.step >= ProgressStage.EXERCISES_SUBMITTED.step &&
                progress.supervisorScore != null &&
                (totalScore < chapterType.redFlagMarks || scorePct < 50.0)
            ) {
                add("মূল্যায়নে ৫০%-এর কম বা রেড-ফ্ল্যাগ নম্বর")
            }
            if (!progress.genuinenessPassed) {
                add("রিডিং-জেনুইননেস প্রশ্নে ভুল উত্তর")
            }
            if (missedWritingAfterDeadline && !progress.writingSubmitted) {
                add("রাইটিং টাস্ক মিস হয়েছে")
            }
        }

        val passedMarks = totalScore >= chapterType.passMarks || progress.supervisorOverride
        val nextStage = if (
            progress.stage.step >= ProgressStage.EXERCISES_SUBMITTED.step &&
            passedMarks &&
            progress.selfRatings.isNotEmpty() &&
            progress.writingSubmitted
        ) {
            ProgressStage.LEARNING_VERIFIED
        } else {
            progress.stage
        }

        return progress.copy(
            stage = nextStage,
            calibrationFlags = calibration,
            redFlagIndicators = redFlags,
            needsSupport = redFlags.size >= 3
        )
    }

    // ------------------------------------------------------------------------
    // 6. Group Session Threshold Trigger (>= 80% Submitted OR >= 10 Days)
    // ------------------------------------------------------------------------
    data class GroupSessionThresholdStatus(
        val completionRatePercent: Double,
        val shouldAnnounceNextSession: Boolean,
        val triggerReasonBn: String?
    )

    fun evaluateGroupSessionTrigger(
        totalMembers: Int,
        memberStages: List<ProgressStage>,
        daysSinceLastSession: Int
    ): GroupSessionThresholdStatus {
        if (totalMembers <= 0) {
            return GroupSessionThresholdStatus(0.0, false, null)
        }
        val submittedCount = memberStages.count { it.step >= ProgressStage.EXERCISES_SUBMITTED.step }
        val completionRate = (submittedCount.toDouble() / totalMembers.toDouble()) * 100.0

        return when {
            completionRate >= 80.0 -> GroupSessionThresholdStatus(
                completionRatePercent = completionRate,
                shouldAnnounceNextSession = true,
                triggerReasonBn = "৮০%+ সদস্য অনুশীলনী জমা দিয়েছেন — পরবর্তী সেশন ঘোষিত!"
            )
            daysSinceLastSession >= 10 -> GroupSessionThresholdStatus(
                completionRatePercent = completionRate,
                shouldAnnounceNextSession = true,
                triggerReasonBn = "আগের সেশনের ১০ দিন পূর্ণ হয়েছে — পরবর্তী সেশন ঘোষিত!"
            )
            else -> GroupSessionThresholdStatus(
                completionRatePercent = completionRate,
                shouldAnnounceNextSession = false,
                triggerReasonBn = null
            )
        }
    }

    // ------------------------------------------------------------------------
    // 7. Co-Author Matchmaking & Reading Streak (Section 2.4 & 6.2)
    // ------------------------------------------------------------------------
    fun suggestCoAuthorTeam(
        currentUser: UserProfile,
        allMembers: List<UserProfile>,
        desiredTeamSize: Int = 4
    ): List<CoAuthorCandidate> {
        val myInterests = currentUser.researchInterests.map { it.lowercase() }.toSet()
        val mySkills = currentUser.skills.map { it.lowercase() }.toSet()

        return allMembers
            .filter { it.id != currentUser.id }
            .map { candidate ->
                val shared = candidate.researchInterests.filter { it.lowercase() in myInterests }
                val complementary = candidate.skills.filter { it.lowercase() !in mySkills }
                val score = (shared.size * 15.0) + (complementary.size * 20.0) + (candidate.rating * 5.0)
                CoAuthorCandidate(
                    user = candidate,
                    sharedInterests = shared,
                    complementarySkills = complementary,
                    matchScore = score
                )
            }
            .sortedByDescending { it.matchScore }
            .take(max(desiredTeamSize - 1, 3))
    }

    fun calculateNextStreakAndBonus(
        currentStreakDays: Int,
        readYesterday: Boolean,
        alreadyReadToday: Boolean
    ): Pair<Int, Int> {
        if (alreadyReadToday) return currentStreakDays to 0
        val newStreak = if (readYesterday) currentStreakDays + 1 else 1
        val milestoneBonus = if (newStreak in setOf(3, 7, 15, 30)) newStreak * 5 else 0
        return newStreak to (5 + milestoneBonus)
    }

    fun generateLocalAiWritingFeedback(
        content: String,
        minWords: Int = 500,
        maxWords: Int = 700
    ): AiWritingFeedback {
        val words = content.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
        val count = words.size
        val hasAcademicMarkers = listOf(
            "গবেষণা", "প্রেক্ষাপট", "অংশগ্রহণকারী", "অনুশীলন", "প্রমাণ",
            "practice", "participant", "evidence", "concern", "site"
        ).count { marker -> content.contains(marker, ignoreCase = true) }

        val toneScore = (65 + minOf(hasAcademicMarkers * 6, 28) + if (count >= minWords) 5 else 0)
            .coerceAtMost(98)

        val lengthSuggestion = when {
            count < minWords -> "বর্তমান শব্দসংখ্যা $count; লক্ষ্যমাত্রা পূরণে আরও অন্তত ${minWords - count} শব্দ যোগ করুন।"
            count > maxWords -> "বর্তমান শব্দসংখ্যা $count; নির্ধারিত $maxWords শব্দের সীমায় আনতে পুনরাবৃত্তি কমান।"
            else -> "শব্দসংখ্যা ($count) আদর্শ সীমার ($minWords–$maxWords শব্দ) মধ্যে রয়েছে।"
        }

        return AiWritingFeedback(
            wordCount = count,
            academicToneScore = toneScore,
            toneFeedback = "একাডেমিক ও অংশগ্রহণমূলক গবেষণার (CPAR) ভাষা বজায় রাখুন এবং ব্যক্তিগত অনুমানের বদলে বাস্তব পর্যবেক্ষণ যুক্ত করুন।",
            grammarSuggestions = listOf(
                "দীর্ঘ যৌগিক বাক্যগুলো ছোট ও সুস্পষ্ট বাক্যে ভাগ করুন।",
                "পরিভাষা ব্যবহারের ক্ষেত্রে প্রথমবার পূর্ণরূপ উল্লেখ করুন (যেমন: Critical Participatory Action Research - CPAR)।"
            ),
            structureSuggestions = listOf(
                lengthSuggestion,
                "১ম অংশে Research Site-এর পটভূমি, ২য় অংশে Felt-concern এবং শেষ অংশে স্টেকহোল্ডারদের ভূমিকা সাজিয়ে লিখুন।"
            )
        )
    }

    /**
     * Enforces the 80% Cohort Reading Practice Gate:
     * Members cannot advance beyond circle.currentGroupChapter unless >= 80% of joined cohort members
     * have submitted Reading Practice (EXERCISES_SUBMITTED / LEARNING_VERIFIED), unless user is Mentor/Admin.
     */
    fun evaluateCohortGate(
        circle: StudyCircleGroup?,
        book: BookItem?,
        publicMemberChapterStages: Map<String, Map<Int, Map<String, ProgressStage>>>,
        myProgress: Map<Int, ChapterProgressState>,
        user: UserProfile
    ): CohortGateStatus {
        val isManagerBypass =
            user.role.isMentorOrAdmin ||
                (circle != null && circle.supervisorId == user.id)
        val totalChapters = maxOf(1, book?.chapters?.size ?: 1)

        if (circle == null) {
            val highestCompleted = myProgress.values
                .filter {
                    it.stage == ProgressStage.EXERCISES_SUBMITTED ||
                        it.stage == ProgressStage.LEARNING_VERIFIED
                }
                .maxOfOrNull { it.chapterNo } ?: 0
            val unlocked = if (isManagerBypass) {
                totalChapters
            } else {
                minOf(totalChapters, maxOf(1, highestCompleted + 1))
            }
            return CohortGateStatus(
                circleId = null,
                currentGroupChapter = unlocked,
                maxUnlockedChapterNo = unlocked,
                totalMembers = 1,
                completedMembers = if (highestCompleted > 0) 1 else 0,
                percent = if (highestCompleted > 0) 100 else 0,
                gateMet = true,
                isManagerBypass = isManagerBypass
            )
        }

        val currentCh = circle.currentGroupChapter.coerceIn(1, totalChapters)
        val members = circle.memberIds.ifEmpty { listOf(user.id) }.distinct()
        val stageMap = (publicMemberChapterStages[circle.id]?.get(currentCh) ?: emptyMap()).toMutableMap()
        myProgress[currentCh]?.let { mine ->
            if (mine.circleId == circle.id) {
                stageMap[user.id] = mine.stage
            }
        }

        val completed = mutableListOf<String>()
        val pending = mutableListOf<String>()
        members.forEach { uid ->
            val st = stageMap[uid] ?: ProgressStage.NOT_STARTED
            if (st == ProgressStage.EXERCISES_SUBMITTED || st == ProgressStage.LEARNING_VERIFIED) {
                completed.add(uid)
            } else {
                pending.add(uid)
            }
        }

        val total = members.size
        val pct = if (total > 0) ((completed.size * 100.0) / total).toInt().coerceIn(0, 100) else 0
        val gateMet = total > 0 && (completed.size * 100) >= (total * 80)
        val unlockedByCohort = minOf(totalChapters, if (gateMet) currentCh + 1 else currentCh)

        return CohortGateStatus(
            circleId = circle.id,
            currentGroupChapter = currentCh,
            maxUnlockedChapterNo = if (isManagerBypass) totalChapters else unlockedByCohort,
            totalMembers = total,
            completedMembers = completed.size,
            percent = pct,
            thresholdPercent = 80,
            gateMet = gateMet,
            isManagerBypass = isManagerBypass,
            completedUserIds = completed,
            pendingUserIds = pending
        )
    }
}
