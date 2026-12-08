package org.sparc.studycircle.ui.research

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import kotlinx.coroutines.launch
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.model.*
import org.sparc.studycircle.core.theme.LocalAppLanguage
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.*
import java.io.File
import java.io.FileOutputStream

@Composable
fun ResearchAndWalletScreen(
    state: SparcAppState,
    repository: SparcRepository,
    initialSubTab: Int = 0,
    hideTopPills: Boolean = false
) {
    var subTab by remember(initialSubTab) { mutableIntStateOf(initialSubTab) }

    Column(modifier = Modifier.fillMaxSize()) {
        if (!hideTopPills) {
            Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                SparcSegmentedPills(
                    options = listOf(
                        tr("ড্রাফট ও পাবলিশ", "Draft & Publish"),
                        tr("ক্রেডিট ওয়ালেট", "Credit Wallet"),
                        tr("পডিয়াম ও সার্টিফিকেট", "Podium & Cert")
                    ),
                    selectedIndex = subTab,
                    onSelect = { subTab = it }
                )
            }
        }

        when (subTab) {
            0 -> AiWritingAndCoAuthorView(state = state, repository = repository)
            1 -> CreditWalletAndSupervisionView(state = state, repository = repository)
            2 -> StreakLeaderboardAndCertificateView(state = state, repository = repository)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AiWritingAndCoAuthorView(
    state: SparcAppState,
    repository: SparcRepository
) {
    val p = LocalSparcPalette.current
    val lang = LocalAppLanguage.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val activeBook = state.books.firstOrNull()
    val chapter = activeBook?.chapters?.firstOrNull()
    if (activeBook == null || chapter == null) {
        Box(modifier = Modifier.fillMaxSize().padding(16.dp)) {
            SparcScholarlyCard {
                Text(
                    tr("✍️ এখনো কোনো রাইটিং অধ্যায় সক্রিয় নেই", "✍️ No Active Writing Chapter Yet"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr(
                        "একাডেমিক রাইটিং ও পাবলিশ পাইপলাইন শুরু করতে আগে লাইব্রেরিতে একটি বই ও অধ্যায় যুক্ত করুন।",
                        "Publish a book and chapter in the Library first to begin your scholarly writing pipeline."
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.muted
                )
            }
        }
        return
    }

    val autosavePrefs = remember(context) {
        context.getSharedPreferences("sparc_draft_autosave", Context.MODE_PRIVATE)
    }
    var selectedChapterNo by remember(activeBook.id) { mutableIntStateOf(chapter.chapterNo) }
    val selectedChapter = activeBook.chapters.find { it.chapterNo == selectedChapterNo } ?: chapter
    val progress = state.myChapterProgress[selectedChapter.chapterNo]
    val draftPrefKey = "${state.currentUser.id}_${activeBook.id}_ch_${selectedChapter.chapterNo}"

    var draft by remember(draftPrefKey, progress?.writingContent, lang) {
        val serverDraft = progress?.writingContent.orEmpty()
        val cachedDraft = autosavePrefs.getString(draftPrefKey, "").orEmpty()
        mutableStateOf(serverDraft.ifBlank { cachedDraft })
    }
    var submissionUrl by remember(draftPrefKey, progress?.writingSubmissionUrl) {
        mutableStateOf(progress?.writingSubmissionUrl.orEmpty())
    }
    var autoSavedLabel by remember(draftPrefKey) { mutableStateOf(false) }
    var showAiWarningDialog by remember { mutableStateOf(false) }

    // Pack 5: Local Auto-Save every 5 seconds so zero words are ever lost offline
    LaunchedEffect(draft, draftPrefKey) {
        if (draft.isNotBlank()) {
            kotlinx.coroutines.delay(5000L)
            autosavePrefs.edit().putString(draftPrefKey, draft).apply()
            autoSavedLabel = true
        }
    }

    val wordCount = remember(draft) { draft.trim().split(Regex("\\s+")).count { it.isNotBlank() } }
    val displayWords = wordCount
    val toneScore = state.lastAiFeedback?.academicToneScore ?: 0

    val coAuthors = remember(state.currentUser, state.directoryMembers) {
        SparcDomainEngine.suggestCoAuthorTeam(state.currentUser, state.directoryMembers, desiredTeamSize = 4)
    }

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
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "PUBLISH PIPELINE • CH ${selectedChapter.chapterNo}/${activeBook.totalChapters.coerceAtLeast(activeBook.chapters.size)}",
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = p.muted
                        )
                        Text(trContent(selectedChapter.title), style = MaterialTheme.typography.titleLarge, color = p.text)
                        if (selectedChapter.writingTaskPrompt.isNotBlank()) {
                            Text(trContent(selectedChapter.writingTaskPrompt), fontSize = 11.5.sp, color = p.muted)
                        }
                        if (selectedChapter.practicalRubric.isNotBlank()) {
                            Text(
                                tr("মূল্যায়ন রুব্রিক: ", "Rubric: ") + selectedChapter.practicalRubric,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.primary
                            )
                        }
                    }
                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Surface(shape = RoundedCornerShape(10.dp), color = p.primarySoft) {
                            Text(
                                "$displayWords / ${selectedChapter.maxWords}w",
                                color = p.primarySoftText,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                            )
                        }
                        if (autoSavedLabel) {
                            Text(
                                tr("💾 অটো-সেভড ✓", "💾 Auto-saved ✓"),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.primary
                            )
                        }
                    }
                }

                if (activeBook.chapters.size > 1) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        activeBook.chapters.sortedBy { it.chapterNo }.forEach { ch ->
                            val isSel = ch.chapterNo == selectedChapter.chapterNo
                            val hasText = !state.myChapterProgress[ch.chapterNo]?.writingContent.isNullOrBlank() ||
                                !autosavePrefs.getString("${state.currentUser.id}_${activeBook.id}_ch_${ch.chapterNo}", "").isNullOrBlank()
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (isSel) p.primary else p.cardAlt,
                                border = BorderStroke(1.dp, if (isSel) p.primary else p.border),
                                modifier = Modifier.clickable { selectedChapterNo = ch.chapterNo }
                            ) {
                                Text(
                                    text = "Ch ${ch.chapterNo}" + if (hasText) " ✓" else "",
                                    color = if (isSel) Color.White else p.text,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                )
                            }
                        }
                    }
                }

                // Gemini AI Writing Coach Card
                Surface(shape = RoundedCornerShape(16.dp), color = p.cardAlt) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        SparcCircularGauge(
                            percentage = toneScore.toFloat(),
                            centerTopText = "$toneScore",
                            centerSubText = "TONE",
                            size = 64.dp,
                            strokeWidth = 6.dp
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                tr("👤 মানব মেন্টর মূল্যায়ন ও প্রাথমিক AI সহায়তা", "👤 Human Mentor Evaluation & AI Draft Hint"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = p.text
                            )
                            val liveTone = state.lastAiFeedback?.toneFeedback?.takeIf { it.isNotBlank() }
                            if (liveTone != null) {
                                Text("• $liveTone", fontSize = 12.sp, color = p.muted)
                            } else {
                                Text(
                                    tr("• সেরা ফলাফলের জন্য আপনার লেখাটি সুপারভাইজার / মানুষের কাছে Evaluate করতে জমা দিন", "• For authentic scholarly quality, submit your draft to a human mentor for evaluation"),
                                    fontSize = 12.sp,
                                    color = p.muted
                                )
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = draft,
                    onValueChange = {
                        draft = it
                        autoSavedLabel = false
                    },
                    minLines = 4,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = submissionUrl,
                    onValueChange = { submissionUrl = it },
                    singleLine = true,
                    label = {
                        Text(
                            tr(
                                "🔗 Google Drive / প্র্যাকটিক্যাল লিংক (ঐচ্ছিক / গণিত-ভিডিও-অডিওর জন্য)",
                                "🔗 Google Drive / Practical Link (Optional / PDF-Video-Audio)"
                            ),
                            fontSize = 11.5.sp
                        )
                    },
                    placeholder = { Text("https://drive.google.com/...", fontSize = 12.sp) },
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = p.primarySoft,
                        modifier = Modifier
                            .weight(0.95f)
                            .clickable { showAiWarningDialog = true }
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(vertical = 12.dp, horizontal = 6.dp)) {
                            Text(tr("AI ফিডব্যাক নিন", "Get AI Feedback"), color = p.primarySoftText, fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                        }
                    }
                    Button(
                        onClick = {
                            autosavePrefs.edit().putString(draftPrefKey, draft).apply()
                            autoSavedLabel = true
                            repository.submitWritingForHumanEvaluation(selectedChapter, draft, submissionUrl)
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                        modifier = Modifier.weight(1.25f)
                    ) {
                        Text(tr("👤 Evaluate-এর জন্য জমা দিন", "👤 Submit for Human Eval"), fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                    }
                }
            }
        }

        // Pack 3: Full Paper Compiler (Chapters 1..N -> Complete Proposal / Working Paper Export)
        item {
            SparcScholarlyCard {
                Text(
                    tr("📑 পূর্ণাঙ্গ প্রপোজাল / পেপার কম্পাইলার (Full Paper Export)", "📑 Full Research Proposal / Paper Compiler"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr(
                        "সকল অধ্যায়ে আপনার লেখা রাইটিং টাস্ক ও লোকাল ড্রাফট একত্র করে ১ ক্লিকে সাজানো পাণ্ডুলিপি (.md / টেক্সট) হিসেবে ডাউনলোড বা শেয়ার করুন।",
                        "Compile all your chapter writing tasks & saved drafts into a formatted research manuscript (.md) in 1 tap."
                    ),
                    fontSize = 12.sp,
                    color = p.muted
                )
                SparcPrimaryButton(
                    text = tr("📥 পূর্ণাঙ্গ গবেষণাপত্র এক্সপোর্ট ও শেয়ার করুন", "📥 Compile & Export Full Manuscript"),
                    onClick = {
                        exportCompiledResearchManuscript(
                            context = context,
                            state = state,
                            book = activeBook,
                            autosavePrefs = autosavePrefs,
                            coAuthorNames = coAuthors.map { it.user.name },
                            lang = lang
                        )
                    }
                )
            }
        }

        item {
            SparcScholarlyCard {
                Text(
                    tr("✍️ স্মার্ট সহ-লেখক (Co-Author) ম্যাচমেকিং (৪ সদস্যের টিম)", "✍️ Smart Co-Author Matchmaking (4-Member Team)"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    coAuthors.forEachIndexed { idx, c ->
                        val skillLabel = c.complementarySkills.firstOrNull() ?: "Research"
                        val firstName = trContent(c.user.name).split(" ").first()
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (idx % 2 == 0) p.primarySoft else p.accentSoft
                        ) {
                            Text(
                                text = "✍️ $firstName (${tr("সহ-লেখক", "Co-Author")}) • $skillLabel",
                                color = if (idx % 2 == 0) p.primarySoftText else p.accentText,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                            )
                        }
                    }
                }
            }
        }
    }

    if (showAiWarningDialog) {
        AlertDialog(
            onDismissRequest = { showAiWarningDialog = false },
            containerColor = p.card,
            titleContentColor = p.text,
            textContentColor = p.text,
            title = {
                Text(
                    tr("⚠️ এআই (AI) ব্যবহারে সতর্কতা", "⚠️ AI Feedback Caution"),
                    fontWeight = FontWeight.ExtraBold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Surface(shape = RoundedCornerShape(12.dp), color = p.accentSoft) {
                        Text(
                            text = tr(
                                "এআই ভুল করতে পারে বা আপনার গবেষণার মানবিক ও একাডেমিক প্রেক্ষাপট পুরোপুরি নাও বুঝতে পারে। মানসম্মত লেখার জন্য মানুষের (সুপারভাইজার / মেন্টর) কাছে Evaluate-এর জন্য জমা দেওয়াই সবচেয়ে উত্তম।",
                                "AI can make mistakes or miss the deeper academic and human context of your research. Submitting your work to a human mentor/supervisor for evaluation is strongly recommended."
                            ),
                            color = p.accentText,
                            fontSize = 13.sp,
                            lineHeight = 19.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(12.dp)
                        )
                    }

                    SparcPrimaryButton(
                        text = tr("👤 মানুষের কাছে Evaluate-এর জন্য জমা দিন", "👤 Submit to Human Mentor for Evaluation"),
                        onClick = {
                            showAiWarningDialog = false
                            repository.submitWritingForHumanEvaluation(selectedChapter, draft)
                        }
                    )

                    OutlinedButton(
                        onClick = {
                            showAiWarningDialog = false
                            scope.launch { repository.analyzeWritingWithAi(selectedChapter, draft) }
                        },
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, p.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            tr("🤖 তবুও প্রাথমিক AI মতামত দেখুন", "🤖 Still View Preliminary AI Hint"),
                            color = p.muted,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 12.5.sp
                        )
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { showAiWarningDialog = false }) {
                    Text(tr("বন্ধ করুন", "Close"), color = p.muted)
                }
            }
        )
    }
}

@Composable
private fun CreditWalletAndSupervisionView(
    state: SparcAppState,
    repository: SparcRepository
) {
    val p = LocalSparcPalette.current
    val lang = LocalAppLanguage.current
    val context = LocalContext.current
    val cfg = state.appCustomization
    val minTop = cfg.minTopupBdt.toInt().coerceAtLeast(50)
    val presetAmts = remember(minTop) { listOf(minTop, minTop * 2, (minTop * 5).coerceAtLeast(1000)) }
    var amountText by remember(minTop) { mutableStateOf(minTop.toString()) }
    var selectedMethod by remember(cfg.onlineGatewayEnabled) {
        mutableStateOf(if (cfg.onlineGatewayEnabled) PaymentMethod.BKASH_PGW else PaymentMethod.MANUAL_TRX)
    }
    var selectedChannel by remember { mutableStateOf("bKash") }
    var senderPhoneInput by remember { mutableStateOf("") }
    var trxIdInput by remember { mutableStateOf("") }
    var couponCodeInput by remember { mutableStateOf("") }

    val parsedAmount = amountText.toIntOrNull() ?: minTop

    fun copyNumber(label: String, number: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        cm?.setPrimaryClip(ClipData.newPlainText(label, number))
        Toast.makeText(
            context,
            if (lang == "en") "$label number copied: $number" else "$label নম্বর কপি হয়েছে: $number",
            Toast.LENGTH_SHORT
        ).show()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Digital Pass Style Gradient Wallet Card
        item {
            SparcGradientHeroCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(cfg.appTitle.uppercase(), color = Color.White.copy(alpha = 0.85f), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Text("BDT PASS", color = Color.White.copy(alpha = 0.85f), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
                Text(
                    text = "৳ ${state.currentUser.walletBalanceBdt.toInt()}.00",
                    color = Color.White,
                    fontSize = 28.sp,
                    fontWeight = FontWeight.ExtraBold
                )
                Text(
                    text = tr(
                        "হার্ডকপি বই ও লাইভ মানব মেন্টর সুপারভিশন ফি পরিশোধের জন্য",
                        "For physical hardcopy books & live human Mentor supervision"
                    ),
                    color = Color.White.copy(alpha = 0.9f),
                    fontSize = 11.5.sp
                )
                if (state.currentUser.referralCode.isNotBlank()) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color.White.copy(alpha = 0.18f)
                    ) {
                        Text(
                            text = tr(
                                "রেফারেল কোড: ${state.currentUser.referralCode} (+৳৫০ বোনাস)",
                                "Referral Code: ${state.currentUser.referralCode} (+৳50 Bonus)"
                            ),
                            color = Color.White,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                        )
                    }
                }
            }
        }

        // Pack 4: Scholarship & Discount Voucher Redeemer Card
        item {
            SparcScholarlyCard {
                Text(
                    tr("🎟️ স্কলারশিপ ও ডিসকাউন্ট ভাউচার কোড", "🎟️ Scholarship & Discount Voucher"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr(
                        "SPARC ওয়ার্কশপ বা ফেলোশিপ থেকে পাওয়া ভাউচার কোড (যেমন SPARC50, FELLOW100) রিডিম করে ওয়ালেট বোনাস নিন:",
                        "Redeem an official SPARC workshop or fellowship voucher code to credit your wallet:"
                    ),
                    fontSize = 11.5.sp,
                    color = p.muted
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = couponCodeInput,
                        onValueChange = { couponCodeInput = it.uppercase() },
                        label = { Text(tr("ভাউচার কোড", "Voucher Code")) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            repository.redeemScholarshipCoupon(couponCodeInput)
                            couponCodeInput = ""
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                    ) {
                        Text(tr("রিডিম", "Redeem"), fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        item {
            SparcScholarlyCard {
                Text(
                    tr("ক্রেডিট টপ-আপ করুন (ন্যূনতম ৳$minTop)", "Top Up Wallet Credits (Min ৳$minTop)"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    presetAmts.forEach { amt ->
                        val active = parsedAmount == amt
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (active) p.primary else p.cardAlt,
                            modifier = Modifier
                                .weight(1f)
                                .clickable { amountText = amt.toString() }
                        ) {
                            Text(
                                text = "৳$amt",
                                color = if (active) Color.White else p.text,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(vertical = 10.dp)
                            )
                        }
                    }
                }

                OutlinedTextField(
                    value = amountText,
                    onValueChange = { amountText = it.filter { ch -> ch.isDigit() } },
                    label = { Text(tr("টাকার পরিমাণ (৳)", "Amount in BDT (৳)")) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                if (cfg.onlineGatewayEnabled) {
                    PaymentMethod.entries.forEach { pm ->
                        val active = selectedMethod == pm
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (active) p.primarySoft else p.cardAlt,
                            border = BorderStroke(1.dp, if (active) p.primary else p.border),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { selectedMethod = pm }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                RadioButton(selected = active, onClick = { selectedMethod = pm })
                                Spacer(Modifier.width(6.dp))
                                Text(pm.label(lang), fontWeight = FontWeight.SemiBold, color = p.text)
                            }
                        }
                    }
                }

                if (!cfg.onlineGatewayEnabled || selectedMethod == PaymentMethod.MANUAL_TRX) {
                    val channels = listOf(
                        "bKash" to cfg.bkashMerchantNumber,
                        "Nagad" to cfg.nagadMerchantNumber,
                        "Rocket" to cfg.rocketMerchantNumber
                    )
                    Text(
                        text = if (lang == "en") cfg.paymentInstructionsEn else cfg.paymentInstructionsBn,
                        fontSize = 12.sp,
                        color = p.muted
                    )
                    channels.forEach { (chName, chNum) ->
                        val isPicked = selectedChannel == chName
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (isPicked) p.primarySoft else p.cardAlt,
                            border = BorderStroke(1.dp, if (isPicked) p.primary else p.border),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { selectedChannel = chName }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    RadioButton(selected = isPicked, onClick = { selectedChannel = chName })
                                    Column {
                                        Text(chName, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = p.text)
                                        Text(chNum, fontSize = 12.sp, color = p.primary, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = p.accentSoft,
                                    modifier = Modifier.clickable { copyNumber(chName, chNum) }
                                ) {
                                    Text(
                                        tr("📋 কপি", "📋 Copy"),
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = p.accentText,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                    )
                                }
                            }
                        }
                    }

                    OutlinedTextField(
                        value = senderPhoneInput,
                        onValueChange = { senderPhoneInput = it },
                        label = { Text(tr("যে নম্বর থেকে পাঠিয়েছেন (প্রেরকের নম্বর)", "Sender Phone Number")) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = trxIdInput,
                        onValueChange = { trxIdInput = it },
                        label = { Text("$selectedChannel Transaction ID (TrxID)") },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                SparcPrimaryButton(
                    text = if (!cfg.onlineGatewayEnabled || selectedMethod == PaymentMethod.MANUAL_TRX) {
                        tr("✓ ৳$parsedAmount পেমেন্ট তথ্য জমা দিন (যাচাইয়ের জন্য)", "✓ Submit ৳$parsedAmount TrxID for Verification")
                    } else {
                        tr("৳$parsedAmount অনলাইন পেমেন্ট করুন", "Pay ৳$parsedAmount Online")
                    },
                    onClick = {
                        val effectiveMethod = if (cfg.onlineGatewayEnabled) selectedMethod else PaymentMethod.MANUAL_TRX
                        repository.topUpWallet(
                            amountBdt = parsedAmount.toDouble(),
                            method = effectiveMethod,
                            manualTrxId = trxIdInput,
                            senderPhone = senderPhoneInput,
                            channel = selectedChannel
                        )
                        trxIdInput = ""
                    }
                )
            }
        }

        val deal = state.supervisionDeals.firstOrNull()
        if (deal != null) {
            item {
                SparcScholarlyCard {
                    Text(tr("পেইড সুপারভিশন ও নেগোসিয়েশন", "Paid Supervision & Negotiation"), style = MaterialTheme.typography.titleMedium, color = p.text)
                    Text(
                        "${deal.researchGroupName} • ${tr("সুপারভাইজার", "Supervisor")}: ${trContent(deal.supervisorName)}",
                        color = p.muted,
                        fontSize = 12.5.sp
                    )
                    Text(
                        tr(
                            "${deal.agreedSessions} সেশন চূড়ান্ত • চুক্তি ফি: ৳${deal.agreedFeeBdt.toInt()} (স্ট্যান্ডার্ড হার: ৳${cfg.defaultSupervisionFeeBdt.toInt()}/সেশন)",
                            "${deal.agreedSessions} sessions • Fee: ৳${deal.agreedFeeBdt.toInt()} (Base rate: ৳${cfg.defaultSupervisionFeeBdt.toInt()}/session)"
                        ),
                        fontWeight = FontWeight.Bold,
                        color = p.text
                    )
                    SparcPrimaryButton(
                        text = if (deal.isPaidViaWallet) {
                            tr("✓ ওয়ালেট থেকে পরিশোধিত", "✓ Settled via Wallet")
                        } else {
                            tr("ওয়ালেট ক্রেডিট থেকে পরিশোধ করুন", "Pay via Wallet Credits")
                        },
                        enabled = !deal.isPaidViaWallet,
                        onClick = { repository.paySupervisionViaWallet(deal.id) }
                    )
                }
            }
        }

        if (state.bookOrders.isNotEmpty()) {
            item {
                SparcScholarlyCard {
                    Text(tr("📚 হার্ডকপি বুক অর্ডার স্ট্যাটাস", "📚 Hardcopy Book Orders"), style = MaterialTheme.typography.titleMedium, color = p.text)
                    state.bookOrders.take(5).forEach { ord ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(ord.bookTitle.take(32), fontWeight = FontWeight.Bold, fontSize = 12.5.sp, color = p.text)
                                Text("${ord.orderMode} • ${ord.phone}", fontSize = 11.sp, color = p.muted)
                            }
                            Surface(shape = RoundedCornerShape(8.dp), color = p.accentSoft) {
                                Text(
                                    ord.status,
                                    color = p.accentText,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }
                    }
                }
            }
        }

        item {
            SparcScholarlyCard {
                Text(tr("💳 লাইভ ওয়ালেট ট্রানজেকশন লেজার", "💳 Live Wallet Ledger"), style = MaterialTheme.typography.titleMedium, color = p.text)
                if (state.walletHistory.isEmpty()) {
                    Text(
                        tr("এখনো কোনো ওয়ালেট লেনদেন হয়নি।", "No wallet transactions yet."),
                        fontSize = 12.5.sp,
                        color = p.muted
                    )
                }
                state.walletHistory.take(8).forEach { tx ->
                    val isCredit = tx.amountBdt >= 0
                    val isVerified = tx.status.equals("Verified", ignoreCase = true)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(tx.reference, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, color = p.text)
                            Text("${tx.status} • ${tx.description}", fontSize = 11.sp, color = p.muted)
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = if (isCredit) "+৳${tx.amountBdt.toInt()}" else "-৳${(-tx.amountBdt).toInt()}",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 13.sp,
                                color = if (isCredit) p.primary else p.accentText
                            )
                            if (isVerified) {
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = p.primarySoft,
                                    modifier = Modifier.clickable {
                                        shareOfficialWalletReceipt(
                                            context = context,
                                            userName = state.currentUser.name,
                                            tx = tx
                                        )
                                    }
                                ) {
                                    Text(
                                        tr("🧾 রিসিট", "🧾 Receipt"),
                                        color = p.primarySoftText,
                                        fontSize = 10.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StreakLeaderboardAndCertificateView(
    state: SparcAppState,
    repository: SparcRepository
) {
    val p = LocalSparcPalette.current
    val context = LocalContext.current
    val ranked = remember(state.currentUser, state.directoryMembers) {
        (listOf(state.currentUser) + state.directoryMembers)
            .sortedByDescending { it.gamificationPoints }
    }

    // Pack 2: University & Department Leaderboard Aggregation
    val campusRanks = remember(state.currentUser, state.directoryMembers) {
        (listOf(state.currentUser) + state.directoryMembers)
            .mapNotNull { u ->
                val label = listOf(u.institution.trim(), u.department.trim())
                    .filter { it.isNotBlank() }
                    .joinToString(" • ")
                if (label.isBlank()) null else label to u.gamificationPoints
            }
            .groupBy({ it.first }, { it.second })
            .map { (campus, pts) -> Triple(campus, pts.size, pts.sum()) }
            .sortedByDescending { it.third }
            .take(5)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Researcher of the Month 3-Card Podium
        item {
            SparcScholarlyCard {
                Text(tr("Researcher of the Month পডিয়াম", "Researcher of the Month Podium"), style = MaterialTheme.typography.titleMedium, color = p.text)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val second = ranked.getOrNull(1)
                    val first = ranked.getOrNull(0)
                    val third = ranked.getOrNull(2)

                    if (second != null) {
                        PodiumTile("#2 ${trContent(second.name).split(" ").first()}", "${second.gamificationPoints} pts", p.cardAlt, p.text, Modifier.weight(1f))
                    }
                    if (first != null) {
                        Box(
                            modifier = Modifier
                                .weight(1.1f)
                                .clip(RoundedCornerShape(14.dp))
                                .background(p.primaryGradient)
                                .padding(vertical = 14.dp, horizontal = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("#1 ${trContent(first.name).split(" ").first()}", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                                Text("${first.gamificationPoints} pts", color = Color.White.copy(alpha = 0.85f), fontSize = 11.sp)
                            }
                        }
                    }
                    if (third != null) {
                        PodiumTile("#3 ${trContent(third.name).split(" ").first()}", "${third.gamificationPoints} pts", p.accentSoft, p.accentText, Modifier.weight(1f))
                    }
                }
            }
        }

        // Pack 2: University & Department Leaderboard Card
        item {
            SparcScholarlyCard {
                Text(
                    tr("🏛️ বিশ্ববিদ্যালয় ও বিভাগভিত্তিক র‍্যাংকিং", "🏛️ University & Department Leaderboard"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                if (campusRanks.isEmpty()) {
                    Text(
                        tr(
                            "প্রোফাইলে আপনার বিশ্ববিদ্যালয় ও বিভাগের নাম যুক্ত করলে ক্যাম্পাস লিডারবোর্ডে র‍্যাংক দেখা যাবে।",
                            "Add your university and department in your profile to appear on the Campus Leaderboard."
                        ),
                        fontSize = 12.sp,
                        color = p.muted
                    )
                } else {
                    campusRanks.forEachIndexed { idx, (campusName, memberCount, totalPts) ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (idx == 0) p.primarySoft else p.cardAlt
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 9.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        "#${idx + 1} $campusName",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.5.sp,
                                        color = if (idx == 0) p.primarySoftText else p.text
                                    )
                                    Text(
                                        tr("$memberCount জন গবেষক সক্রিয়", "$memberCount active researchers"),
                                        fontSize = 11.sp,
                                        color = p.muted
                                    )
                                }
                                Text(
                                    "$totalPts pts",
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 13.sp,
                                    color = p.primary
                                )
                            }
                        }
                    }
                }
            }
        }

        // Streak Milestones
        item {
            SparcScholarlyCard {
                Text(
                    tr(
                        "🔥 রিডিং স্ট্রিক মাইলফলক: ${state.currentUser.readingStreakDays} দিন সক্রিয়",
                        "🔥 Reading Streak Milestones: ${state.currentUser.readingStreakDays} Days Active"
                    ),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PodiumTile(tr("৩ দিন", "3 Days"), tr("সম্পন্ন ✓", "Done ✓"), p.primarySoft, p.primarySoftText, Modifier.weight(1f))
                    PodiumTile(tr("৭ দিন", "7 Days"), tr("আনলকড 🔥", "Unlocked 🔥"), p.accentSoft, p.accentText, Modifier.weight(1f))
                    PodiumTile(tr("১৫ দিন", "15 Days"), tr("লক্ষ্যমাত্রা", "Target"), p.cardAlt, p.muted, Modifier.weight(1f))
                }
            }
        }

        // Pack 3: Verifiable Completion Certificate & Social Share Card
        item {
            SparcScholarlyCard {
                Text(
                    tr("🏅 ভেরিফায়েবল সার্টিফিকেট (QR / Code Verified)", "🏅 Verifiable Completion Certificate"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = p.cardAlt,
                    border = BorderStroke(1.5.dp, p.primary)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text("SPARC VERIFIED CERTIFICATE", fontSize = 10.sp, fontWeight = FontWeight.Bold, color = p.primary)
                        Text(trContent(state.currentUser.name), style = MaterialTheme.typography.titleLarge, color = p.text)
                        Text(
                            text = if (state.issuedCertificateCode.isNotBlank()) {
                                tr("ভেরিফিকেশন কোড: ${state.issuedCertificateCode}", "Verification Code: ${state.issuedCertificateCode}")
                            } else {
                                tr("সার্ভার থেকে ভেরিফিকেশন কোড জেনারেট করতে নিচের বাটনে ট্যাপ করুন", "Tap below to issue your official verification code")
                            },
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (state.issuedCertificateCode.isNotBlank()) p.primary else p.muted,
                            textAlign = TextAlign.Center
                        )
                    }
                }

                SparcPrimaryButton(
                    text = if (state.issuedCertificateCode.isBlank()) {
                        tr("✅ ভেরিফায়েবল সার্টিফিকেট ইস্যু করুন", "✅ Issue Official Verifiable Certificate")
                    } else {
                        tr("📤 ভেরিফায়েবল সার্টিফিকেট শেয়ার করুন (${state.issuedCertificateCode})", "📤 Share Verifiable Certificate (${state.issuedCertificateCode})")
                    },
                    onClick = {
                        if (state.issuedCertificateCode.isBlank()) {
                            repository.requestVerifiableCertificate { issuedCode ->
                                shareBrandedProgressCard(
                                    context = context,
                                    researcherName = state.currentUser.name,
                                    streakDays = state.currentUser.readingStreakDays,
                                    badges = state.currentUser.earnedBadges,
                                    certificateCode = issuedCode
                                )
                            }
                        } else {
                            shareBrandedProgressCard(
                                context = context,
                                researcherName = state.currentUser.name,
                                streakDays = state.currentUser.readingStreakDays,
                                badges = state.currentUser.earnedBadges,
                                certificateCode = state.issuedCertificateCode
                            )
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun PodiumTile(
    top: String,
    sub: String,
    bg: Color,
    fg: Color,
    modifier: Modifier = Modifier
) {
    Surface(shape = RoundedCornerShape(14.dp), color = bg, modifier = modifier) {
        Column(
            modifier = Modifier.padding(vertical = 12.dp, horizontal = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(top, color = fg, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, maxLines = 1)
            Text(sub, color = fg.copy(alpha = 0.85f), fontSize = 11.sp, maxLines = 1)
        }
    }
}

private fun exportCompiledResearchManuscript(
    context: Context,
    state: SparcAppState,
    book: BookItem,
    autosavePrefs: android.content.SharedPreferences,
    coAuthorNames: List<String>,
    lang: String
) {
    val sb = StringBuilder()
    sb.appendLine("# ${book.title}")
    sb.appendLine("## SPARC Study Circle — Compiled Research Proposal / Working Paper")
    sb.appendLine("- **Author:** ${state.currentUser.name} (${state.currentUser.department.ifBlank { "Researcher" }})")
    if (state.currentUser.institution.isNotBlank()) {
        sb.appendLine("- **Institution:** ${state.currentUser.institution}")
    }
    if (coAuthorNames.isNotEmpty()) {
        sb.appendLine("- **Suggested Co-Authors:** ${coAuthorNames.joinToString(", ")}")
    }
    sb.appendLine()
    sb.appendLine("---")
    sb.appendLine()

    var includedSections = 0
    book.chapters.sortedBy { it.chapterNo }.forEach { ch ->
        val prog = state.myChapterProgress[ch.chapterNo]
        val localSaved = autosavePrefs.getString("${state.currentUser.id}_${book.id}_ch_${ch.chapterNo}", "").orEmpty()
        val body = prog?.writingContent?.takeIf { it.isNotBlank() } ?: localSaved
        sb.appendLine("### Chapter ${ch.chapterNo}: ${ch.title}")
        if (ch.writingTaskPrompt.isNotBlank()) {
            sb.appendLine("> **Prompt:** ${ch.writingTaskPrompt}")
            sb.appendLine()
        }
        if (body.isNotBlank()) {
            includedSections += 1
            sb.appendLine(body.trim())
            if (prog?.writingSupervisorApproved == true) {
                sb.appendLine()
                sb.appendLine("*[✓ Verified & Approved by Human Mentor]*")
            }
        } else {
            sb.appendLine("*(Draft not yet written for this chapter)*")
        }
        sb.appendLine()
    }

    val manuscriptText = sb.toString()
    runCatching {
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, "SPARC_Manuscript_${book.id.take(8)}.md")
        file.writeText(manuscriptText, Charsets.UTF_8)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/markdown"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "SPARC Research Manuscript — ${book.title}")
            putExtra(Intent.EXTRA_TEXT, manuscriptText)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(
            Intent.createChooser(
                shareIntent,
                if (lang == "en") "Export Manuscript ($includedSections sections)" else "গবেষণাপত্র এক্সপোর্ট করুন ($includedSections অধ্যায়)"
            )
        )
    }
}

private fun shareOfficialWalletReceipt(
    context: Context,
    userName: String,
    tx: WalletTransactionItem
) {
    runCatching {
        val bmp = Bitmap.createBitmap(960, 540, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawRect(0f, 0f, 960f, 540f, Paint().apply { color = android.graphics.Color.parseColor("#0F172A") })
        canvas.drawRect(0f, 0f, 960f, 16f, Paint().apply { color = android.graphics.Color.parseColor("#10B981") })

        val headPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#34D399")
            textSize = 28f
            isFakeBoldText = true
        }
        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            textSize = 44f
            isFakeBoldText = true
        }
        val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#E2E8F0")
            textSize = 28f
        }
        val amtLabel = if (tx.amountBdt >= 0) "+BDT ${tx.amountBdt.toInt()}" else "-BDT ${(-tx.amountBdt).toInt()}"
        canvas.drawText("SPARC STUDY CIRCLE • OFFICIAL RECEIPT", 56f, 88f, headPaint)
        canvas.drawText("$amtLabel  [VERIFIED]", 56f, 175f, titlePaint)
        canvas.drawText("Member: $userName", 56f, 255f, subPaint)
        canvas.drawText("Reference: ${tx.reference}", 56f, 320f, subPaint)
        canvas.drawText("Details: ${tx.description.take(48)}", 56f, 385f, subPaint)
        canvas.drawText("Issued by SPARC Finance & Admin Desk", 56f, 475f, headPaint)

        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val receiptFile = File(dir, "sparc_receipt_${tx.id.take(8)}.png")
        FileOutputStream(receiptFile).use { out ->
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", receiptFile)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, "SPARC Official Receipt • Ref: ${tx.reference} • Amount: $amtLabel (${tx.status})")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, "Share Official SPARC Receipt"))
    }
}

private fun shareBrandedProgressCard(
    context: Context,
    researcherName: String,
    streakDays: Int,
    badges: List<String>,
    certificateCode: String = ""
) {
    runCatching {
        val bmp = Bitmap.createBitmap(1080, 600, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val bgPaint = Paint().apply { color = android.graphics.Color.parseColor("#1D4ED8") }
        canvas.drawRect(0f, 0f, 1080f, 600f, bgPaint)

        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            textSize = 44f
            isFakeBoldText = true
        }
        val subPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#DBEAFE")
            textSize = 30f
        }
        val codePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#FDE68A")
            textSize = 32f
            isFakeBoldText = true
        }
        canvas.drawText("SPARC Study Circle — Verified Certificate", 60f, 105f, titlePaint)
        canvas.drawText(researcherName, 60f, 195f, titlePaint)
        canvas.drawText("Reading Streak: $streakDays Days | Badges: ${badges.joinToString(", ").ifBlank { "Scholar" }}", 60f, 280f, subPaint)
        if (certificateCode.isNotBlank()) {
            canvas.drawText("Certificate Verification Code: $certificateCode", 60f, 370f, codePaint)
        }
        canvas.drawText("বই পড়তে পড়তে লেখা শেখা • Verify at SPARC Portal /verify", 60f, 510f, subPaint)

        val dir = File(context.cacheDir, "social_cards").apply { mkdirs() }
        val cardFile = File(dir, "sparc_progress_card.png")
        FileOutputStream(cardFile).use { out ->
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", cardFile)
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(
                Intent.EXTRA_TEXT,
                "SPARC Study Circle ভেরিফায়েবল সার্টিফিকেট! 🏅 কোড: $certificateCode • 🔥 $streakDays দিনের রিডিং স্ট্রিক। #SPARC"
            )
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, "Share SPARC Certificate"))
    }
}

