package org.sparc.studycircle.core.domain

import org.junit.Assert.*
import org.junit.Test
import org.sparc.studycircle.core.model.*

class SparcDomainEngineTest {

    @Test
    fun `daily page target estimator uses ceiling division per Section 3_3 and 7_2`() {
        assertEquals(4, SparcDomainEngine.calculateDailyPageTarget(totalPages = 32, targetDays = 8))
        assertEquals(5, SparcDomainEngine.calculateDailyPageTarget(totalPages = 33, targetDays = 8))
        val (days, pages) = SparcDomainEngine.estimateDaysFromDailyMinutes(
            totalPages = 32,
            defaultReadingMinutes = 150,
            dailyAllocatedMinutes = 30
        )
        assertEquals(5, days)
        assertEquals(7, pages)
    }

    @Test
    fun `group activation trigger transitions forming circle to active at threshold`() {
        val forming = StudyCircleGroup(
            id = "c1",
            name = "Sociology Cohort",
            bookId = "b1",
            bookTitle = "CPAR Planner",
            minMembersRequired = 10,
            status = CircleStatus.FORMING,
            memberIds = (1..9).map { "u-$it" }
        )
        assertEquals(CircleStatus.FORMING, SparcDomainEngine.evaluateCircleActivation(forming))

        val reachedThreshold = forming.copy(memberIds = (1..10).map { "u-$it" })
        assertEquals(CircleStatus.ACTIVE, SparcDomainEngine.evaluateCircleActivation(reachedThreshold))
    }

    @Test
    fun `supervisor election respects admin_assigned override and majority vote`() {
        val circle = StudyCircleGroup(
            id = "c1",
            name = "Circle",
            bookId = "b1",
            bookTitle = "Book",
            minMembersRequired = 4,
            status = CircleStatus.ACTIVE,
            memberIds = listOf("u1", "u2", "u3", "u4"),
            supervisorVotes = mapOf("u1" to "u2", "u3" to "u2", "u4" to "u2")
        )
        val (elected, mode) = SparcDomainEngine.resolveElectedSupervisor(circle)
        assertEquals("u2", elected)
        assertEquals(SupervisorAssignmentType.MEMBER_VOTED, mode)

        val adminAssigned = circle.copy(
            supervisorId = "u-admin-pick",
            supervisorAssignmentType = SupervisorAssignmentType.ADMIN_ASSIGNED
        )
        val (finalSup, finalMode) = SparcDomainEngine.resolveElectedSupervisor(adminAssigned)
        assertEquals("u-admin-pick", finalSup)
        assertEquals(SupervisorAssignmentType.ADMIN_ASSIGNED, finalMode)
    }

    @Test
    fun `poke validator enforces rate limits, quiet hours, daily summary, and submitted lock`() {
        val preset = SparcDomainEngine.PRESET_POKE_MESSAGES.first()

        // 1. Block poking someone who already submitted exercises
        val submittedRes = SparcDomainEngine.validatePoke(
            senderId = "s1",
            receiverId = "r1",
            receiverStage = ProgressStage.EXERCISES_SUBMITTED,
            presetMessage = preset,
            existingPokesToday = emptyList(),
            currentHour24Dhaka = 14,
            isReceiverMuted = false
        )
        assertTrue(submittedRes is SparcDomainEngine.PokeValidationResult.Blocked)

        // 2. Quiet hours (11 PM Dhaka) queues notification instead of instant push
        val quietRes = SparcDomainEngine.validatePoke(
            senderId = "s1",
            receiverId = "r1",
            receiverStage = ProgressStage.READING_IN_PROGRESS,
            presetMessage = preset,
            existingPokesToday = emptyList(),
            currentHour24Dhaka = 23,
            isReceiverMuted = false
        )
        assertEquals(
            SparcDomainEngine.PokeValidationResult.Allowed(PokeDeliveryMode.QUIET_HOURS_QUEUED),
            quietRes
        )

        // 3. Sender max 3 pokes/day blocked on 4th attempt
        val threeSent = (1..3).map { idx ->
            PokeItem("p$idx", "c1", 1, "s1", "S1", "r$idx", "R$idx", preset, null, PokeDeliveryMode.INSTANT, 1L)
        }
        val fourthAttempt = SparcDomainEngine.validatePoke(
            senderId = "s1",
            receiverId = "r4",
            receiverStage = ProgressStage.READING_STARTED,
            presetMessage = preset,
            existingPokesToday = threeSent,
            currentHour24Dhaka = 12,
            isReceiverMuted = false
        )
        assertTrue(fourthAttempt is SparcDomainEngine.PokeValidationResult.Blocked)

        // 4. 4th poke to same receiver from different senders goes to DAILY_SUMMARY
        val threeReceived = (1..3).map { idx ->
            PokeItem("pr$idx", "c1", 1, "s$idx", "S$idx", "r-target", "Target", preset, null, PokeDeliveryMode.INSTANT, 1L)
        }
        val summaryRes = SparcDomainEngine.validatePoke(
            senderId = "s4",
            receiverId = "r-target",
            receiverStage = ProgressStage.READING_STARTED,
            presetMessage = preset,
            existingPokesToday = threeReceived,
            currentHour24Dhaka = 12,
            isReceiverMuted = false
        )
        assertEquals(
            SparcDomainEngine.PokeValidationResult.Allowed(PokeDeliveryMode.DAILY_SUMMARY),
            summaryRes
        )
    }

    @Test
    fun `calibration flags detect over-confident and under-confident learners`() {
        val overConfident = SparcDomainEngine.computeCalibrationFlags(
            selfRatings = listOf(4, 5, 4),
            totalScore = 20, // < 50% of 52
            totalMarks = 52
        )
        assertEquals(listOf(CalibrationFlag.OVER_CONFIDENT), overConfident)

        val underConfident = SparcDomainEngine.computeCalibrationFlags(
            selfRatings = listOf(2, 1, 2),
            totalScore = 45, // >= 80% of 52
            totalMarks = 52
        )
        assertEquals(listOf(CalibrationFlag.UNDER_CONFIDENT), underConfident)
    }

    @Test
    fun `red flag engine marks Needs Support at 3 indicators and unlocks Learning Verified when criteria met`() {
        val struggling = ChapterProgressState(
            id = "p1",
            circleId = "c1",
            userId = "u1",
            chapterNo = 1,
            stage = ProgressStage.EXERCISES_SUBMITTED,
            autoScore = 10,
            supervisorScore = 10, // 20/61 < 31 red-flag marks
            genuinenessPassed = false,
            writingSubmitted = false
        )
        val evaluatedStruggling = SparcDomainEngine.evaluateProgressVerification(
            progress = struggling,
            chapterType = ChapterType.LONG,
            missedWritingAfterDeadline = true
        )
        assertTrue(evaluatedStruggling.needsSupport)
        assertEquals(3, evaluatedStruggling.redFlagIndicators.size)
        assertEquals(ProgressStage.EXERCISES_SUBMITTED, evaluatedStruggling.stage)

        val passing = ChapterProgressState(
            id = "p2",
            circleId = "c1",
            userId = "u2",
            chapterNo = 1,
            stage = ProgressStage.EXERCISES_SUBMITTED,
            autoScore = 22,
            supervisorScore = 18, // 40/61 >= 37 pass marks
            selfRatings = listOf(4, 4, 4),
            genuinenessPassed = true,
            writingSubmitted = true
        )
        val evaluatedPassing = SparcDomainEngine.evaluateProgressVerification(
            progress = passing,
            chapterType = ChapterType.LONG
        )
        assertFalse(evaluatedPassing.needsSupport)
        assertEquals(ProgressStage.LEARNING_VERIFIED, evaluatedPassing.stage)
    }

    @Test
    fun `group session trigger fires at 80 percent completion OR 10 days elapsed`() {
        val stages80 = List(8) { ProgressStage.EXERCISES_SUBMITTED } + List(2) { ProgressStage.READING_IN_PROGRESS }
        val byCompletion = SparcDomainEngine.evaluateGroupSessionTrigger(
            totalMembers = 10,
            memberStages = stages80,
            daysSinceLastSession = 3
        )
        assertTrue(byCompletion.shouldAnnounceNextSession)

        val stages40 = List(4) { ProgressStage.EXERCISES_SUBMITTED } + List(6) { ProgressStage.READING_STARTED }
        val byTenDays = SparcDomainEngine.evaluateGroupSessionTrigger(
            totalMembers = 10,
            memberStages = stages40,
            daysSinceLastSession = 10
        )
        assertTrue(byTenDays.shouldAnnounceNextSession)
    }

    @Test
    fun `48h auto-score reattempt rule blocks early or repeated reattempts`() {
        val base = ChapterProgressState(
            id = "p1",
            circleId = "c1",
            userId = "u1",
            chapterNo = 1,
            stage = ProgressStage.EXERCISES_SUBMITTED,
            hoursSinceFirstSubmission = 24,
            reattemptUsed = false
        )
        assertFalse(SparcDomainEngine.canUseAutoScoreReattempt(base))
        assertTrue(SparcDomainEngine.canUseAutoScoreReattempt(base.copy(hoursSinceFirstSubmission = 48)))
        assertFalse(
            SparcDomainEngine.canUseAutoScoreReattempt(
                base.copy(hoursSinceFirstSubmission = 72, reattemptUsed = true)
            )
        )
    }

    @Test
    fun `repository supports switching and persisting all 3 modern visual UI themes`() {
        var persisted: SparcVisualTheme? = null
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            initialTheme = SparcVisualTheme.COBALT_SAAS,
            onPersistTheme = { persisted = it }
        )
        assertEquals(SparcVisualTheme.COBALT_SAAS, repo.state.value.visualTheme)

        repo.setVisualTheme(SparcVisualTheme.MIDNIGHT_GLASS)
        assertEquals(SparcVisualTheme.MIDNIGHT_GLASS, repo.state.value.visualTheme)
        assertEquals(SparcVisualTheme.MIDNIGHT_GLASS, persisted)

        repo.setVisualTheme(SparcVisualTheme.OCEAN_HERO)
        assertEquals(SparcVisualTheme.OCEAN_HERO, repo.state.value.visualTheme)
        assertEquals(SparcVisualTheme.OCEAN_HERO, persisted)

        repo.setVisualTheme(SparcVisualTheme.CALM_STUDIO)
        assertEquals(SparcVisualTheme.CALM_STUDIO, repo.state.value.visualTheme)
        assertEquals(SparcVisualTheme.CALM_STUDIO, persisted)

        repo.setThemeMode("DARK")
        assertEquals("DARK", repo.state.value.uiCustomization.themeMode)
    }

    @Test
    fun `repository supports researcher registration with referral bonus, language toggle, and logout`() = kotlinx.coroutines.test.runTest {
        var authFlag = false
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            onPersistAuth = { authed, _, _ -> authFlag = authed }
        )
        assertFalse(repo.state.value.isAuthenticated)

        val shortPass = repo.registerResearcher(
            name = "আরিফুল ইসলাম",
            email = "ariful@du.ac.bd",
            password = "123",
            department = "Sociology",
            skills = listOf("Data Analysis"),
            referralCode = ""
        )
        assertTrue(shortPass.isFailure)

        repo.setAppLanguage("en")
        assertEquals("en", repo.state.value.appLanguage)

        val baseWallet = repo.state.value.currentUser.walletBalanceBdt
        val result = repo.registerResearcher(
            name = "Ariful Islam",
            email = "ariful@du.ac.bd",
            password = "secret123",
            department = "Sociology",
            skills = listOf("Data Analysis"),
            referralCode = "SPARC-FARHAN09"
        )
        assertTrue(result.isSuccess)
        assertTrue(repo.state.value.isAuthenticated)
        assertTrue(authFlag)
        assertEquals(baseWallet + 50.0, repo.state.value.currentUser.walletBalanceBdt, 0.01)
        assertTrue(repo.state.value.statusBannerMessage?.contains("Account created") == true)

        repo.logout()
        assertFalse(repo.state.value.isAuthenticated)
        assertFalse(authFlag)
    }

    @Test
    fun `api key vault supports adding, persisting, and removing dynamic api keys`() {
        var savedVault = ApiKeyVaultConfig()
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            onPersistApiVault = { savedVault = it }
        )
        assertEquals("", repo.state.value.apiVault.geminiApiKey)

        repo.updateApiVault(
            ApiKeyVaultConfig(
                geminiApiKey = "AIzaSyTestKey12345",
                bkashMerchantKey = "bkash_test_99"
            )
        )
        assertEquals("AIzaSyTestKey12345", repo.state.value.apiVault.geminiApiKey)
        assertEquals("bkash_test_99", savedVault.bkashMerchantKey)

        // Remove Gemini key while keeping bKash key
        repo.updateApiVault(repo.state.value.apiVault.copy(geminiApiKey = ""))
        assertEquals("", repo.state.value.apiVault.geminiApiKey)
        assertEquals("bkash_test_99", savedVault.bkashMerchantKey)
    }

    @Test
    fun `repository supports creating and switching live study circles and book orders`() {
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )
        val initialCount = repo.state.value.circles.size
        val book = repo.state.value.books.first()

        repo.createNewStudyCircle("IER Cohort-02", book, minMembers = 5)
        assertEquals(initialCount + 1, repo.state.value.circles.size)
        val created = repo.state.value.circles.last()
        assertEquals(created.id, repo.state.value.activeCircleId)

        repo.placePhysicalBookOrder(book, "Purchase", "Nilkhet, Dhaka", "01711000000")
        assertEquals(1, repo.state.value.bookOrders.size)
    }

    @Test
    fun `customization suite supports brand config, accent and reader prefs, rich profile, curriculum quiz builder, and private circle codes`() {
        var persistedBrand: AppCustomizationConfig? = null
        var persistedUi: UserUiCustomization? = null
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true,
            onPersistAppCustomization = { persistedBrand = it },
            onPersistUiCustomization = { persistedUi = it }
        )

        // Pack 1: Brand & Payment Config + Dynamic Min Topup
        repo.saveAppCustomization(
            AppCustomizationConfig(
                appTitle = "DU Research Circle",
                bkashMerchantNumber = "01799-888777",
                minTopupBdt = 300.0
            )
        )
        assertEquals("DU Research Circle", repo.state.value.appCustomization.appTitle)
        assertEquals("01799-888777", persistedBrand?.bkashMerchantNumber)
        val walletBefore = repo.state.value.currentUser.walletBalanceBdt
        repo.topUpWallet(300.0, PaymentMethod.BKASH_PGW)
        assertEquals(walletBefore + 300.0, repo.state.value.currentUser.walletBalanceBdt, 0.01)

        // Pack 1, 2 & 5: Accent Preset, Reader Comfort & Launcher Icon
        repo.updateUiCustomization(
            UserUiCustomization(
                accentPreset = SparcAccentPreset.PURPLE,
                readerFontSizeSp = 20,
                readerPaperTheme = ReaderPaperTheme.AMOLED_NIGHT,
                defaultLandingTab = "LIBRARY",
                launcherIconPreset = LauncherIconPreset.GOLD
            )
        )
        assertEquals(SparcAccentPreset.PURPLE, repo.state.value.uiCustomization.accentPreset)
        assertEquals(20, persistedUi?.readerFontSizeSp)
        assertEquals(LauncherIconPreset.GOLD, persistedUi?.launcherIconPreset)

        // Pack 2: Rich Profile Bio, Institution & Daily Goal
        repo.updateProfileAndReferral(
            name = "তানভীর আহমেদ",
            department = "Sociology",
            interests = listOf("Action Research"),
            skills = listOf("Academic Writing", "NVivo"),
            appliedReferralCode = "",
            institution = "University of Dhaka",
            bio = "Qualitative Action Researcher",
            dailyReadingGoalMinutes = 45
        )
        assertEquals("University of Dhaka", repo.state.value.currentUser.institution)
        assertEquals(45, repo.state.value.currentUser.dailyReadingGoalMinutes)
        assertTrue("NVivo" in repo.state.value.currentUser.skills)

        // Pack 3: In-App Chapter Curriculum & Custom Quiz Question Builder (Mentor/Admin only)
        val book = repo.state.value.books.first()
        repo.saveChapterCurriculum(
            bookId = book.id,
            chapterNo = 3,
            title = "অধ্যায় ৩: ডেটা সংগ্রহ ও ফিল্ড ডায়েরি",
            chapterType = ChapterType.LONG,
            totalPages = 34,
            flashNotes = listOf("ফিল্ড নোট প্রতিদিন লিখতে হবে"),
            learningOutcomes = listOf("ফিল্ড ডায়েরি বিশ্লেষণ"),
            writingPrompt = "৪০০–৬০০ শব্দে আপনার ফিল্ড ডায়েরি প্ল্যান লিখুন।",
            minWords = 400,
            maxWords = 600
        )
        // Researcher (MEMBER) is blocked from authoring curriculum
        assertNull(repo.state.value.books.first { it.id == book.id }.chapters.find { it.chapterNo == 3 })

        repo.switchMyRolePreview(UserRole.SUPERVISOR)
        repo.saveChapterCurriculum(
            bookId = book.id,
            chapterNo = 3,
            title = "অধ্যায় ৩: ডেটা সংগ্রহ ও ফিল্ড ডায়েরি",
            chapterType = ChapterType.LONG,
            totalPages = 34,
            flashNotes = listOf("ফিল্ড নোট প্রতিদিন লিখতে হবে"),
            learningOutcomes = listOf("ফিল্ড ডায়েরি বিশ্লেষণ"),
            writingPrompt = "৪০০–৬০০ শব্দে আপনার ফিল্ড ডায়েরি প্ল্যান লিখুন।",
            minWords = 400,
            maxWords = 600
        )
        val updatedBook = repo.state.value.books.first { it.id == book.id }
        val ch3 = updatedBook.chapters.find { it.chapterNo == 3 }
        assertNotNull(ch3)
        assertEquals(ChapterType.LONG, ch3!!.type)
        assertEquals(600, ch3.maxWords)

        val qCountBefore = ch3.questions.size
        repo.addCustomChapterQuestion(
            bookId = book.id,
            chapterNo = 3,
            isAutoScored = true,
            sectionCode = "C",
            promptBn = "ফিল্ড নোট কখন লেখা সবচেয়ে কার্যকর?",
            options = listOf("মাঠপর্যায়ের কাজ শেষ হওয়ার সাথে সাথেই", "১ মাস পরে"),
            correctAnswer = "মাঠপর্যায়ের কাজ শেষ হওয়ার সাথে সাথেই",
            explanationBn = "তাৎক্ষণিক নোটে পর্যবেক্ষণের সূক্ষ্মতা বজায় থাকে।",
            modelPoints = emptyList()
        )
        val ch3After = repo.state.value.books.first { it.id == book.id }.chapters.first { it.chapterNo == 3 }
        assertEquals(qCountBefore + 1, ch3After.questions.size)
        repo.switchMyRolePreview(UserRole.MEMBER)

        // Pack 4: Private Circle Invite Code Enforcement & Rules Customization
        repo.createNewStudyCircle(
            name = "Private PhD Lab",
            book = book,
            minMembers = 4,
            maxMembers = 12,
            isPrivate = true,
            inviteCode = "PHD-2026",
            scheduleLabel = "শনিবার রাত ৯:০০"
        )
        val privCircle = repo.state.value.circles.last()
        assertTrue(privCircle.isPrivate)
        assertEquals("PHD-2026", privCircle.inviteCode)

        // Simulate peercreated private circle that currentUser has not joined yet
        repo.updateStudyCircleCustomization(
            circleId = privCircle.id,
            name = "Private PhD Lab Updated",
            minMembers = 4,
            maxMembers = 15,
            isPrivate = true,
            inviteCode = "SECRET-77",
            scheduleLabel = "রবিবার রাত ৯:৩০",
            meetingUrl = "https://meet.google.com/phd-lab",
            rules = "সপ্তাহে অন্তত ১টি ড্রাফট রিভিউ করতে হবে।",
            currentGroupChapter = 2
        )
        val updatedCircle = repo.state.value.circles.first { it.id == privCircle.id }
        assertEquals("SECRET-77", updatedCircle.inviteCode)
        assertEquals(2, updatedCircle.currentGroupChapter)
    }

    @Test
    fun `exercise template parser, bulk repository import, human evaluation flow, and v5_0 tab labels work end to end`() {
        assertEquals("আজ", org.sparc.studycircle.ui.MainTab.TODAY.label("bn"))
        assertEquals("Today", org.sparc.studycircle.ui.MainTab.TODAY.label("en"))
        assertEquals("পড়ুন", org.sparc.studycircle.ui.MainTab.READ.label("bn"))
        assertEquals("Read", org.sparc.studycircle.ui.MainTab.READ.label("en"))
        assertEquals("ব্যাচ", org.sparc.studycircle.ui.MainTab.CIRCLE.label("bn"))
        assertEquals("Batch", org.sparc.studycircle.ui.MainTab.CIRCLE.label("en"))
        assertEquals("অনুশীলন", org.sparc.studycircle.ui.MainTab.PRACTICE.label("bn"))
        assertEquals("Practice", org.sparc.studycircle.ui.MainTab.PRACTICE.label("en"))
        assertEquals("আমি", org.sparc.studycircle.ui.MainTab.ME.label("bn"))
        assertEquals("Me", org.sparc.studycircle.ui.MainTab.ME.label("en"))
        assertEquals(org.sparc.studycircle.ui.MainTab.TODAY, org.sparc.studycircle.ui.MainTab.fromSaved(null))

        val sampleBn = ExerciseTemplateParser.generateSampleTemplate("bn")
        val parsed = ExerciseTemplateParser.parse(sampleBn).getOrThrow()
        assertEquals(3, parsed.questions.size)
        assertEquals(2, parsed.flashNotes.size)
        assertTrue(parsed.questions[0].isAutoScored)
        assertFalse(parsed.questions[2].isAutoScored)

        val csvSample = """
            TYPE,SECTION,PROMPT,OPT1,OPT2,OPT3,CORRECT,EXPLANATION
            MCQ,C,গুণগত গবেষণার প্রধান শক্তি কোনটি?,গভীর প্রেক্ষাপট,শুধু সংখ্যা,কোনোটিই নয়,গভীর প্রেক্ষাপট,প্রেক্ষাপট বিশ্লেষণ মূল শক্তি
        """.trimIndent()
        val parsedCsv = ExerciseTemplateParser.parse(csvSample).getOrThrow()
        assertEquals(1, parsedCsv.questions.size)
        assertEquals("গভীর প্রেক্ষাপট", parsedCsv.questions.first().correctAnswer)

        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )
        assertEquals("en", repo.state.value.appLanguage)
        val book = repo.state.value.books.first()
        // Researcher (MEMBER) must be blocked from importing exercise templates
        val blockedRes = repo.importExerciseTemplate(
            bookId = book.id,
            overrideChapterNo = 4,
            rawTemplate = sampleBn,
            replaceExistingQuestions = true
        )
        assertTrue(blockedRes.isFailure)

        // Mentor / Admin can import exercise templates
        repo.switchMyRolePreview(UserRole.SUPERVISOR)
        val importRes = repo.importExerciseTemplate(
            bookId = book.id,
            overrideChapterNo = 4,
            rawTemplate = sampleBn,
            replaceExistingQuestions = true
        )
        assertTrue(importRes.isSuccess)
        val ch4 = repo.state.value.books.first { it.id == book.id }.chapters.find { it.chapterNo == 4 }
        assertNotNull(ch4)
        assertEquals(3, ch4!!.questions.size)

        val longDraft = (1..25).joinToString(" ") { "একাডেমিক" }
        repo.submitWritingForHumanEvaluation(ch4, longDraft)
        assertTrue(repo.state.value.statusBannerMessage?.contains("evaluat", ignoreCase = true) == true)
    }

    @Test
    fun `v3_8 two-tier role system separates Circle Lead from Mentor, awards Host +50 pts, pairs Peer Buddy, and enforces Admin rules`() {
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )

        // 1. Default user is Researcher (MEMBER)
        assertEquals(UserRole.MEMBER, repo.state.value.currentUser.role)
        assertEquals("গবেষক", UserRole.MEMBER.shortLabel("bn"))
        assertEquals("Researcher", UserRole.MEMBER.shortLabel("en"))
        assertEquals("মেন্টর", UserRole.SUPERVISOR.shortLabel("bn"))
        assertEquals("ব্যাচ লিড", UserRole.MODERATOR.shortLabel("bn"))

        // 2. Creating a study circle awards +50 Host points & Circle Initiator badge
        val beforePts = repo.state.value.currentUser.gamificationPoints
        val book = repo.state.value.books.first()
        repo.createNewStudyCircle("Urban Policy Cohort", book, minMembers = 6)
        assertEquals(beforePts + 50, repo.state.value.currentUser.gamificationPoints)
        assertTrue("Circle Starter" in repo.state.value.currentUser.earnedBadges)
        val newCircle = repo.state.value.circles.last()
        assertEquals(repo.state.value.currentUser.id, newCircle.initiatorId)

        // 3. Voting elects Circle Lead WITHOUT overwriting SPARC-assigned Mentor (supervisorId)
        val seededCircle = repo.state.value.circles.first()
        assertEquals("u-sup-1", seededCircle.supervisorId)
        repo.voteForCircleLead(seededCircle.id, "u-3")
        val afterVote = repo.state.value.circles.first()
        assertEquals("u-sup-1", afterVote.supervisorId)
        assertEquals("u-3", afterVote.circleLeadVotes[repo.state.value.currentUser.id])

        // 4. Non-Admin cannot change minMembersRequired on an existing circle
        repo.updateStudyCircleCustomization(
            circleId = seededCircle.id,
            name = seededCircle.name,
            minMembers = 15,
            maxMembers = 25,
            isPrivate = false,
            inviteCode = null,
            scheduleLabel = seededCircle.sessionScheduleLabel,
            meetingUrl = seededCircle.defaultMeetingUrl,
            rules = seededCircle.circleRules,
            currentGroupChapter = 1
        )
        assertEquals(5, repo.state.value.circles.first().minMembersRequired)

        // 5. Switch to Mentor -> grade open question (0-3) & assign Peer Buddy
        repo.switchMyRolePreview(UserRole.SUPERVISOR)
        assertEquals(UserRole.SUPERVISOR, repo.state.value.currentUser.role)
        val ch1 = book.chapters.first()
        repo.mentorEvaluateAndSupport(
            circleId = seededCircle.id,
            targetUserId = "u-5",
            chapter = ch1,
            openScores = mapOf("q3" to 3),
            peerBuddyId = "u-2",
            manualUnlock = true
        )
        val u5Prog = repo.state.value.circleMemberProgress.first { it.userId == "u-5" && it.chapterNo == 1 }
        assertEquals("u-2", u5Prog.peerBuddyId)
        assertEquals(3, u5Prog.supervisorScore)

        // 6. Switch to Admin -> assign Mentor, minMembers & promote user role
        repo.switchMyRolePreview(UserRole.ADMIN)
        repo.adminAssignUserRole("u-2", UserRole.MODERATOR)
        assertEquals(UserRole.MODERATOR, repo.state.value.directoryMembers.first { it.id == "u-2" }.role)
        repo.adminAssignCircleMentorAndMinMembers(seededCircle.id, mentorId = "u-sup-1", minMembers = 12)
        assertEquals(12, repo.state.value.circles.first().minMembersRequired)

        // 7. Resolve dynamic ActivityRoleBadges accurately
        val sess = repo.state.value.sessions.first()
        val farhan = repo.state.value.directoryMembers.first { it.id == "u-2" }
        repo.assignSessionPresenter(sess.id, farhan)
        val farhanBadges = SparcDomainEngine.resolveUserActivityBadges(
            userId = "u-2",
            earnedBadges = farhan.earnedBadges,
            activeCircle = repo.state.value.circles.first(),
            sessions = repo.state.value.sessions,
            coAuthorUserIds = repo.state.value.coAuthorUserIds,
            peerBuddyUserIds = setOf("u-2")
        )
        assertTrue(ActivityRoleBadge.CIRCLE_LEAD in farhanBadges)
        assertTrue(ActivityRoleBadge.CHAPTER_PRESENTER in farhanBadges)
        assertTrue(ActivityRoleBadge.CO_AUTHOR in farhanBadges)
        assertTrue(ActivityRoleBadge.PEER_BUDDY in farhanBadges)
    }

    @Test
    fun `production repository starts completely clean with zero demo users books circles or credits`() {
        val prodRepo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", "")
        )
        val st = prodRepo.state.value
        assertTrue(st.directoryMembers.isEmpty())
        assertTrue(st.books.isEmpty())
        assertTrue(st.circles.isEmpty())
        assertTrue(st.polls.isEmpty())
        assertTrue(st.debateComments.isEmpty())
        assertTrue(st.sessions.isEmpty())
        assertTrue(st.walletHistory.isEmpty())
        assertTrue(st.supervisionDeals.isEmpty())
        assertEquals(0.0, st.currentUser.walletBalanceBdt, 0.001)
        assertEquals(0, st.currentUser.gamificationPoints)

        // Gateway auto-credit is strictly blocked when onlineGatewayEnabled == false
        prodRepo.topUpWallet(500.0, PaymentMethod.BKASH_PGW)
        assertEquals(0.0, prodRepo.state.value.currentUser.walletBalanceBdt, 0.001)
        assertTrue(prodRepo.state.value.walletHistory.isEmpty())

        // Manual TrxID submits as Pending with 0.0 balance until Admin verifies
        prodRepo.topUpWallet(
            amountBdt = 500.0,
            method = PaymentMethod.MANUAL_TRX,
            manualTrxId = "BKH998877",
            senderPhone = "01711223344",
            channel = "bKash"
        )
        assertEquals(0.0, prodRepo.state.value.currentUser.walletBalanceBdt, 0.001)
        assertEquals(1, prodRepo.state.value.walletHistory.size)
        assertEquals("Pending", prodRepo.state.value.walletHistory.first().status)
        assertTrue(prodRepo.state.value.walletHistory.first().description.contains("01711223344"))

        // COD book order works even when wallet balance is 0.0
        val sampleBook = BookItem(
            id = "b-real-1",
            title = "Qualitative Fieldwork Guide",
            subtitle = "",
            author = "SPARC Press",
            category = "Research",
            physicalPriceBdt = 420.0,
            totalChapters = 1,
            isFirstChapterFree = true,
            minMembersRequired = 5,
            chapters = emptyList()
        )
        prodRepo.placePhysicalBookOrder(
            book = sampleBook,
            mode = "Purchase",
            address = "TSC, Dhaka University",
            phone = "01711223344",
            paymentOption = "cod"
        )
        assertEquals(1, prodRepo.state.value.bookOrders.size)
        assertEquals(0.0, prodRepo.state.value.currentUser.walletBalanceBdt, 0.001)
    }

    @Test
    fun `v4 suite validates quiet hours, AI exercise prompt generator, password recovery, account deletion, and verifiable certificates`() = kotlinx.coroutines.runBlocking {
        // 1. Quiet Hours (10 PM - 7 AM)
        assertTrue(org.sparc.studycircle.core.media.SparcNotificationHelper.isQuietHoursNow(java.time.LocalTime.of(22, 0)))
        assertTrue(org.sparc.studycircle.core.media.SparcNotificationHelper.isQuietHoursNow(java.time.LocalTime.of(23, 30)))
        assertTrue(org.sparc.studycircle.core.media.SparcNotificationHelper.isQuietHoursNow(java.time.LocalTime.of(3, 15)))
        assertFalse(org.sparc.studycircle.core.media.SparcNotificationHelper.isQuietHoursNow(java.time.LocalTime.of(7, 0)))
        assertFalse(org.sparc.studycircle.core.media.SparcNotificationHelper.isQuietHoursNow(java.time.LocalTime.of(14, 45)))
        assertFalse(org.sparc.studycircle.core.media.SparcNotificationHelper.isQuietHoursNow(java.time.LocalTime.of(21, 59)))

        // 2. 1-Click AI Exercise Template Prompt Generator
        val bnPrompt = ExerciseTemplateParser.generateAiPrompt("bn", chapterNo = 3, bookTitle = "গবেষণা পদ্ধতি")
        assertTrue(bnPrompt.contains("CHAPTER_NO: 3"))
        assertTrue(bnPrompt.contains("OPT*:"))
        assertTrue(bnPrompt.contains("[OPEN | H]"))

        val enPrompt = ExerciseTemplateParser.generateAiPrompt("en", chapterNo = 2, bookTitle = "Qualitative Inquiry")
        assertTrue(enPrompt.contains("CHAPTER_NO: 2"))
        assertTrue(enPrompt.contains("Qualitative Inquiry"))

        // 3. Password Reset, Verifiable Certificate & Account Deletion
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", "")
        )
        assertTrue(repo.requestPasswordReset("invalid-email", "").isFailure)
        assertTrue(repo.requestPasswordReset("researcher@du.ac.bd", "01711223344").isSuccess)

        repo.registerResearcher(
            name = "Nadia Rahman",
            email = "nadia@du.ac.bd",
            password = "password123",
            department = "Sociology",
            skills = listOf("Academic Writing"),
            referralCode = ""
        )
        assertTrue(repo.state.value.isAuthenticated)

        var callbackCode = ""
        repo.requestVerifiableCertificate { callbackCode = it }
        assertTrue(callbackCode.startsWith("SPARC-"))
        assertEquals(callbackCode, repo.state.value.issuedCertificateCode)

        assertTrue(repo.deleteMyAccount().isSuccess)
        assertFalse(repo.state.value.isAuthenticated)
    }

    @Test
    fun `v4_1 read-along engine builds monotonic word timestamps, parses SRT subtitles, and saves direct text chapters`() {
        val sampleText = """গবেষণা শুরু হয় কৌতূহল থেকে। সমাজকে বোঝার জন্য প্রশ্ন করা জরুরি।

দ্বিতীয় অনুচ্ছেদে আমরা তথ্য সংগ্রহ ও বিশ্লেষণ শিখব।"""

        val autoCues = WordSyncEngine.buildAutoWordTimeline(sampleText, totalDurationMs = 20_000L)
        assertEquals(19, autoCues.size)
        assertEquals(0, autoCues.first().p)
        assertEquals(1, autoCues.last().p)
        assertEquals(0L, autoCues.first().s)
        assertEquals(20_000L, autoCues.last().e)
        for (i in 1 until autoCues.size) {
            assertTrue(autoCues[i].s >= autoCues[i - 1].s)
            assertTrue(autoCues[i].e > autoCues[i].s)
        }

        val midCue = autoCues[7]
        val foundIdx = WordSyncEngine.findActiveWordIndex(autoCues, (midCue.s + midCue.e) / 2)
        assertEquals(7, foundIdx)
        assertEquals("01:05", WordSyncEngine.formatTimestampMs(65_400L))

        val srt = """
1
00:00:01,000 --> 00:00:04,000
বই পড়তে পড়তে লেখা শেখা।

2
00:00:04,500 --> 00:00:08,500
যৌথ পাঠচক্রে গবেষণা অনুশীলন।
""".trimIndent()
        val (parsedText, srtCues) = WordSyncEngine.parseSubtitleToWordTimestamps(srt)
        assertTrue(parsedText.contains("বই পড়তে পড়তে লেখা শেখা।"))
        assertEquals(9, srtCues.size)
        assertEquals(1_000L, srtCues.first().s)
        assertEquals(8_500L, srtCues.last().e)

        // Verify SparcRepository.saveChapterDirectText enforces Mentor/Admin guard
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )
        val bookId = repo.state.value.books.first().id
        val originalText = repo.state.value.books.first { it.id == bookId }.chapters.first { it.chapterNo == 1 }.fullTextContent
        repo.saveChapterDirectText(
            bookId = bookId,
            chapterNo = 1,
            chapterTitle = "অধ্যায় ১: সরাসরি পাঠ",
            contentMode = "text",
            fullTextContent = sampleText
        )
        assertEquals(originalText, repo.state.value.books.first { it.id == bookId }.chapters.first { it.chapterNo == 1 }.fullTextContent)

        repo.switchMyRolePreview(UserRole.SUPERVISOR)
        repo.saveChapterDirectText(
            bookId = bookId,
            chapterNo = 1,
            chapterTitle = "অধ্যায় ১: সরাসরি পাঠ",
            contentMode = "text",
            fullTextContent = sampleText
        )
        val ch1 = repo.state.value.books.first { it.id == bookId }.chapters.first { it.chapterNo == 1 }
        assertEquals("text", ch1.contentMode)
        assertEquals(19, ch1.wordTimestamps.size)
    }

    @Test
    fun `template auto-grader scores fill-blank pipe synonyms, bilingual true-false, mcq letters, and partial-credit matching`() {
        val questions = listOf(
            AssessmentQuestion(
                id = "q-fill",
                questionNo = 3,
                sectionCode = "A",
                categoryLabel = "FILL_BLANK",
                isAutoScored = true,
                isGenuinenessCheck = true,
                maxMarks = 1,
                promptBn = "অন্য থিসিস দেখার সময় __________ বছরের বেশি পুরোনো নয় এমন থিসিস বেছে নিন।",
                lockedCorrectAnswer = "3|three"
            ),
            AssessmentQuestion(
                id = "q-one",
                questionNo = 8,
                sectionCode = "B",
                categoryLabel = "ONE_WORD",
                isAutoScored = true,
                maxMarks = 1,
                promptBn = "স্পষ্ট ধারাবাহিকতাহীন অনুচ্ছেদ বোঝাতে লেখক কোন শব্দ ব্যবহার করেন?",
                lockedCorrectAnswer = "Microgarbling"
            ),
            AssessmentQuestion(
                id = "q-mcq",
                questionNo = 10,
                sectionCode = "C",
                categoryLabel = "MCQ",
                isAutoScored = true,
                maxMarks = 1,
                promptBn = "বিশেষজ্ঞ ছাড়া আর কারা থিসিস পড়েন?",
                options = listOf("The general public", "Journalists", "The project supervisors and the examiners", "Students"),
                lockedCorrectAnswer = "C"
            ),
            AssessmentQuestion(
                id = "q-tf",
                questionNo = 16,
                sectionCode = "D",
                categoryLabel = "TRUE_FALSE",
                isAutoScored = true,
                maxMarks = 1,
                promptBn = "সব থিসিস অনুসরণ করে এমন মানক কাঠামো আছে।",
                options = listOf("True", "False"),
                lockedCorrectAnswer = "False"
            ),
            AssessmentQuestion(
                id = "q-match",
                questionNo = 21,
                sectionCode = "E",
                categoryLabel = "MATCHING",
                isAutoScored = true,
                maxMarks = 4,
                promptBn = "পরীক্ষকের প্রশ্নকে যাচাইয়ের বিষয়ের সঙ্গে মেলান।",
                options = listOf("(a) international", "(b) whole", "(c) critical", "(d) methods"),
                lockedCorrectAnswer = "1-c, 2-d, 3-a, 4-b"
            )
        )

        // 3 out of 4 pairs right in matching -> 3 partial marks + 4 marks from A..D = 7 marks
        val partialOutcome = SparcDomainEngine.gradeAutoQuestions(
            questions = questions,
            submittedAnswers = mapOf(
                "q-fill" to "Three.",
                "q-one" to "microgarbling",
                "q-mcq" to "The project supervisors and the examiners",
                "q-tf" to "মিথ্যা",
                "q-match" to "1-c, 2-d, 3-a, 4-a"
            )
        )
        assertEquals(7, partialOutcome.autoScore)
        assertTrue(partialOutcome.genuinenessPassed)

        // All 4 pairs right + Bengali digit '৩' on fill_blank = full 8 marks
        val fullOutcome = SparcDomainEngine.gradeAutoQuestions(
            questions = questions,
            submittedAnswers = mapOf(
                "q-fill" to "৩",
                "q-one" to "Microgarbling",
                "q-mcq" to "The project supervisors and the examiners",
                "q-tf" to "False",
                "q-match" to "4-b, 1-c, 3-a, 2-d"
            )
        )
        assertEquals(8, fullOutcome.autoScore)
        assertTrue(fullOutcome.genuinenessPassed)
    }

    @Test
    fun `quiz release modes enforce delayed_publish lock until published or scheduled timestamp`() {
        assertEquals(QuizReleaseMode.INSTANT_PER_QUESTION, QuizReleaseMode.fromSql("instant_per_question"))
        assertEquals(QuizReleaseMode.INSTANT_ON_SUBMIT, QuizReleaseMode.fromSql("instant_on_submit"))
        assertEquals(QuizReleaseMode.DELAYED_PUBLISH, QuizReleaseMode.fromSql("delayed_publish"))

        val baseCh = ChapterItem(
            id = "ch-1",
            bookId = "b-1",
            chapterNo = 1,
            title = "Chapter 1",
            type = ChapterType.STANDARD,
            totalPages = 24,
            defaultReadingMinutes = 90,
            audioSummaryTitle = "Audio",
            audioDurationMinutes = 6,
            flashNotes = emptyList(),
            sections = emptyList(),
            learningOutcomes = emptyList(),
            questions = emptyList(),
            writingTaskPrompt = ""
        )

        // Instant modes are always released upon submission
        assertTrue(baseCh.copy(quizMode = QuizReleaseMode.INSTANT_PER_QUESTION, answerKeyPublished = false).isAnswerReleased(1_000L))
        assertTrue(baseCh.copy(quizMode = QuizReleaseMode.INSTANT_ON_SUBMIT, answerKeyPublished = false).isAnswerReleased(1_000L))

        // Delayed publish mode stays locked until manual publish or scheduled timestamp arrives
        val delayedLocked = baseCh.copy(
            quizMode = QuizReleaseMode.DELAYED_PUBLISH,
            answerKeyPublished = false,
            answerPublishAtEpochMs = 50_000L
        )
        assertFalse(delayedLocked.isAnswerReleased(nowMs = 49_999L))
        assertTrue(delayedLocked.isAnswerReleased(nowMs = 50_000L))
        assertTrue(delayedLocked.copy(answerKeyPublished = true, answerPublishAtEpochMs = null).isAnswerReleased(nowMs = 1_000L))
    }

    @Test
    fun `gamification modes expose canonical sql values and chapter arcade toggle defaults to true`() {
        assertEquals(
            listOf("blitz", "survival", "duel", "boss_review", "puzzle", "flashcard"),
            GamificationMode.entries.map { it.sqlValue }
        )
        val ch = ChapterItem(
            id = "ch-gamified",
            bookId = "b-1",
            chapterNo = 1,
            title = "Chapter 1",
            type = ChapterType.STANDARD,
            totalPages = 20,
            defaultReadingMinutes = 60,
            audioSummaryTitle = "Audio",
            audioDurationMinutes = 5,
            flashNotes = listOf("Core note"),
            sections = emptyList(),
            learningOutcomes = emptyList(),
            questions = emptyList(),
            writingTaskPrompt = ""
        )
        assertTrue(ch.arcadeEnabled)
        val lockedDeck = ArcadePracticeDeck(lockedForExam = true, arcadeEnabled = true, flashNotes = ch.flashNotes)
        assertTrue(lockedDeck.lockedForExam)
        assertEquals(0, lockedDeck.questions.size)
        assertEquals(1, lockedDeck.flashNotes.size)
    }

    @Test
    fun `80 percent cohort reading practice gate locks next chapter until 80 pct complete`() {
        val book = BookItem(
            id = "b1",
            title = "CPAR Guide",
            subtitle = "Research Guide",
            author = "Kemmis",
            category = "Research",
            physicalPriceBdt = 350.0,
            totalChapters = 3,
            chapters = listOf(1, 2, 3).map { ch ->
                ChapterItem(
                    id = "c$ch",
                    bookId = "b1",
                    chapterNo = ch,
                    title = "Ch $ch",
                    type = ChapterType.STANDARD,
                    totalPages = 20,
                    defaultReadingMinutes = 60,
                    audioSummaryTitle = "Audio",
                    audioDurationMinutes = 5,
                    flashNotes = listOf("Core note"),
                    sections = emptyList(),
                    learningOutcomes = emptyList(),
                    questions = emptyList(),
                    writingTaskPrompt = ""
                )
            }
        )
        val circle = StudyCircleGroup(
            id = "cir1",
            name = "Alpha Circle",
            bookId = "b1",
            bookTitle = "CPAR Guide",
            minMembersRequired = 5,
            status = CircleStatus.ACTIVE,
            memberIds = listOf("u1", "u2", "u3", "u4", "u5"),
            currentGroupChapter = 1
        )
        val member = UserProfile(
            id = "u1",
            name = "Member 1",
            department = "CS",
            researchInterests = listOf("Action Research"),
            skills = listOf("Qualitative"),
            role = UserRole.MEMBER,
            rating = 4.8,
            gamificationPoints = 100,
            referralCode = "SPARC1",
            bio = ""
        )
        val mentor = member.copy(id = "u_mentor", role = UserRole.SUPERVISOR)

        // 3/5 (60%) submitted -> Chapter 2 locked for members
        val stages60 = mapOf(
            "cir1" to mapOf(
                1 to mapOf(
                    "u1" to ProgressStage.EXERCISES_SUBMITTED,
                    "u2" to ProgressStage.EXERCISES_SUBMITTED,
                    "u3" to ProgressStage.LEARNING_VERIFIED,
                    "u4" to ProgressStage.READING_IN_PROGRESS
                )
            )
        )
        val gate60 = SparcDomainEngine.evaluateCohortGate(circle, book, stages60, emptyMap(), member)
        assertFalse(gate60.gateMet)
        assertEquals(60, gate60.percent)
        assertEquals(1, gate60.maxUnlockedChapterNo)
        assertEquals(listOf("u4", "u5"), gate60.pendingUserIds)

        // Mentor still bypasses lock
        val gateMentor = SparcDomainEngine.evaluateCohortGate(circle, book, stages60, emptyMap(), mentor)
        assertEquals(3, gateMentor.maxUnlockedChapterNo)
        assertTrue(gateMentor.isManagerBypass)

        // 4/5 (80%) submitted -> Chapter 2 unlocked!
        val stages80 = mapOf(
            "cir1" to mapOf(
                1 to mapOf(
                    "u1" to ProgressStage.EXERCISES_SUBMITTED,
                    "u2" to ProgressStage.EXERCISES_SUBMITTED,
                    "u3" to ProgressStage.LEARNING_VERIFIED,
                    "u4" to ProgressStage.EXERCISES_SUBMITTED
                )
            )
        )
        val gate80 = SparcDomainEngine.evaluateCohortGate(circle, book, stages80, emptyMap(), member)
        assertTrue(gate80.gateMet)
        assertEquals(80, gate80.percent)
        assertEquals(2, gate80.maxUnlockedChapterNo)
    }

    @Test
    fun `v5_1 per-question answer submit saves answer without revealing key and blocks researcher content authoring`() = kotlinx.coroutines.runBlocking {
        assertEquals(QuizReleaseMode.INSTANT_ON_SUBMIT, QuizReleaseMode.fromSql(null))

        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )
        assertEquals(UserRole.MEMBER, repo.state.value.currentUser.role)
        val book = repo.state.value.books.first()
        val ch1 = book.chapters.first()
        assertEquals(QuizReleaseMode.INSTANT_ON_SUBMIT, ch1.quizMode)

        // Researcher cannot add custom questions
        val beforeQCount = ch1.questions.size
        repo.addCustomChapterQuestion(
            bookId = book.id,
            chapterNo = ch1.chapterNo,
            isAutoScored = true,
            sectionCode = "C",
            promptBn = "Unauthorized question?",
            options = listOf("A", "B"),
            correctAnswer = "A",
            explanationBn = "",
            modelPoints = emptyList()
        )
        assertEquals(
            beforeQCount,
            repo.state.value.books.first { it.id == book.id }.chapters.first { it.chapterNo == ch1.chapterNo }.questions.size
        )

        // Per-question answer submission stores individual answer without revealing correct answer or marking final chapter submitted
        val q1 = ch1.questions.first()
        val preSubmitCheck = repo.checkQuestionInstant(ch1, q1, "test answer")
        assertTrue(preSubmitCheck.locked)
        assertEquals("", preSubmitCheck.correctAnswer)

        repo.submitSingleQuestionAnswer(ch1, q1, "My saved answer")
        val savedProg = repo.state.value.myChapterProgress[ch1.chapterNo]
        assertNotNull(savedProg)
        assertEquals("My saved answer", savedProg!!.submittedAnswers[q1.id])
        assertTrue(savedProg.stage.step < ProgressStage.EXERCISES_SUBMITTED.step)

        // Still locked until final chapter submission
        val midCheck = repo.checkQuestionInstant(ch1, q1, "My saved answer")
        assertTrue(midCheck.locked)
    }

    @Test
    fun `v5_2 starter badge, any-peer custom poke, facilitator alarm, session pdfs and 2nd book batch unlock`() {
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )

        // Starter terminology
        assertEquals("Starter", ActivityRoleBadge.CIRCLE_INITIATOR.labelEn)

        // Any peer + custom message poke is allowed even after the receiver submitted
        val result = SparcDomainEngine.validatePoke(
            senderId = "u-a",
            receiverId = "u-b",
            receiverStage = ProgressStage.EXERCISES_SUBMITTED,
            presetMessage = "Let's revise chapter 3 together tonight!",
            existingPokesToday = emptyList(),
            currentHour24Dhaka = 14,
            isReceiverMuted = false,
            allowAnyPeerAndCustomMessage = true
        )
        assertTrue(result is SparcDomainEngine.PokeValidationResult.Allowed)

        // Facilitator push alarm is recorded locally
        val circle = repo.state.value.circles.first()
        val beforeAlarms = repo.state.value.facilitatorAlarms.size
        repo.sendFacilitatorPushAlarm(circle.id, "Live in 10 min", "Join the live session now", true, null, "")
        assertEquals(beforeAlarms + 1, repo.state.value.facilitatorAlarms.size)

        // Live session PDF added to multi-file list
        val beforeFiles = repo.state.value.liveSessionFiles.size
        repo.upsertLiveSessionSlide(circle.id, 1, "https://example.org/slides.pdf", null)
        assertTrue(repo.state.value.liveSessionFiles.size > beforeFiles)

        // 2nd different book batch requires wallet unlock
        val myId = repo.state.value.currentUser.id
        val myBookIds = repo.state.value.circles.filter { myId in it.memberIds }.map { it.bookId }.toSet()
        val otherCircle = repo.state.value.circles.firstOrNull {
            myId !in it.memberIds && it.bookId !in myBookIds && !it.isPrivate
        }
        if (myBookIds.isNotEmpty() && otherCircle != null &&
            repo.state.value.bookOrders.none { it.userId == myId && it.bookId == otherCircle.bookId }
        ) {
            val joined = repo.joinStudyCircle(otherCircle.id)
            assertFalse(joined)
            assertNotNull(repo.state.value.pendingBatchUnlockPrompt)
        }
    }

    @Test
    fun `v5_2_1 every exercise question carries bookPageRef, chapter fallback formats printed and PDF pages, and template parser reads PAGE tags`() {
        val repo = org.sparc.studycircle.core.data.SparcRepository(
            supabaseClient = org.sparc.studycircle.core.data.SupabaseRestClient("", ""),
            useSeedFixtures = true
        )
        val ch1 = repo.state.value.books.first().chapters.first()
        assertEquals("pp. 1-32", ch1.defaultPageRefLabel())
        assertTrue(ch1.questions.all { it.bookPageRef.isNotBlank() })

        val withPdf = ch1.copy(printedPages = "17-37", pdfPages = "29-49")
        assertEquals("pp. 17-37 (PDF 29-49)", withPdf.defaultPageRefLabel())

        val rawTpl = """
            CHAPTER_NO: 3
            CHAPTER_TITLE: Mechanics of Writing
            TOTAL_PAGES: 21
            [MCQ | C]
            Q: Which tool manages citations automatically?
            PAGE: pp. 21-23
            OPT*: Zotero / BibTeX
            OPT: Paint
            [OPEN | F | pp. 35-37]
            Q: Explain how to avoid plagiarism.
            POINT: Cite every source
        """.trimIndent()
        val parsed = ExerciseTemplateParser.parse(rawTpl).getOrThrow()
        assertEquals(2, parsed.questions.size)
        assertEquals("pp. 21-23", parsed.questions[0].bookPageRef)
        assertEquals("pp. 35-37", parsed.questions[1].bookPageRef)
    }

    @Test
    fun `v5_3_0 master book xlsx AI prompt includes all 7 SPARC sheets, mandatory Book_Page, bilingual separation, and 3-column matching rules`() {
        val prompt = ExerciseTemplateParser.generateMasterBookXlsxAiPrompt(
            bookTitle = "Research Design",
            author = "John W. Creswell"
        )
        assertTrue(prompt.contains("Research Design"))
        assertTrue(prompt.contains("John W. Creswell"))
        assertTrue(prompt.contains("1_Book_&_Circle_Config"))
        assertTrue(prompt.contains("2_Chapters_&_Settings"))
        assertTrue(prompt.contains("3_Reading_Matrix_&_Slides"))
        assertTrue(prompt.contains("4_Key_Terms_&_Objectives"))
        assertTrue(prompt.contains("5_Exercises_&_Answer_Key"))
        assertTrue(prompt.contains("6_Practical_&_Writing_Tasks"))
        assertTrue(prompt.contains("Book_Page"))
        assertTrue(prompt.contains("Question_EN"))
        assertTrue(prompt.contains("Question_BN"))
        assertTrue(prompt.contains("1-c, 2-d, 3-a, 4-b"))
    }
}

