package org.sparc.studycircle.core.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.sparc.studycircle.BuildConfig
import org.sparc.studycircle.core.model.*
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

@Serializable
data class SupabaseAuthSession(
    val userId: String,
    val email: String,
    val accessToken: String,
    val refreshToken: String = ""
)

@Serializable
data class LiveWorkspaceSnapshot(
    val me: UserProfile? = null,
    val peers: List<UserProfile> = emptyList(),
    val books: List<BookItem> = emptyList(),
    val circles: List<StudyCircleGroup> = emptyList(),
    val activeCircleId: String? = null,
    val memberStageByUserId: Map<String, ProgressStage> = emptyMap(),
    val myChapterProgress: Map<Int, ChapterProgressState> = emptyMap(),
    val circleMemberProgress: List<ChapterProgressState> = emptyList(),
    val coAuthorUserIds: Set<String> = emptySet(),
    val pokesToday: List<PokeItem> = emptyList(),
    val activeMuteScope: MuteScope? = null,
    val polls: List<ChapterPoll> = emptyList(),
    val activeDebateThreadId: String? = null,
    val debateComments: List<DebateComment> = emptyList(),
    val messages: List<MemberMessage> = emptyList(),
    val highlights: List<ReadingHighlight> = emptyList(),
    val bookOrders: List<PhysicalBookOrder> = emptyList(),
    val walletHistory: List<WalletTransactionItem> = emptyList(),
    val sessions: List<OnlineSessionItem> = emptyList(),
    val supervisionDeals: List<SupervisionDeal> = emptyList(),
    val appCustomization: AppCustomizationConfig? = null,
    val gamifiedRuns: List<GamifiedRunItem> = emptyList(),
    val quizDuels: List<QuizDuelItem> = emptyList(),
    val publicMemberChapterStages: Map<String, Map<Int, Map<String, ProgressStage>>> = emptyMap(),
    val circleDiscussions: List<CircleDiscussionItem> = emptyList(),
    val facilitatorAlarms: List<FacilitatorAlarmItem> = emptyList(),
    val liveSessionFiles: List<LiveSessionFileItem> = emptyList(),
    val unlockedBookIds: Set<String> = emptySet()
)

class SupabaseRestClient(
    private val defaultBaseUrl: String = BuildConfig.SUPABASE_URL,
    private val defaultAnonKey: String = BuildConfig.SUPABASE_ANON_KEY
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val http = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS)
        .build()

    @Volatile
    var vaultConfig: ApiKeyVaultConfig = ApiKeyVaultConfig()

    @Volatile
    var currentSession: SupabaseAuthSession? = null
        private set

    var onSessionUpdated: (SupabaseAuthSession?) -> Unit = {}

    val activeSupabaseUrl: String
        get() = vaultConfig.customSupabaseUrl.trim().ifBlank { defaultBaseUrl.trim() }

    val activeAnonKey: String
        get() = vaultConfig.customSupabaseAnonKey.trim().ifBlank { defaultAnonKey.trim() }

    val isConfigured: Boolean
        get() = activeSupabaseUrl.isNotBlank() && activeAnonKey.isNotBlank()

    val hasAuthenticatedUser: Boolean
        get() = isConfigured && !currentSession?.userId.isNullOrBlank() && !currentSession?.accessToken.isNullOrBlank()

    fun restoreSession(session: SupabaseAuthSession?) {
        currentSession = session
    }

    fun clearSession() {
        currentSession = null
        onSessionUpdated(null)
    }

    private fun bearerToken(): String =
        currentSession?.accessToken?.takeIf { it.isNotBlank() } ?: activeAnonKey

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    private fun isUuid(value: String): Boolean =
        Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$").matches(value.trim())

    private fun refreshAccessTokenSync(): Boolean {
        val rt = currentSession?.refreshToken?.takeIf { it.isNotBlank() } ?: return false
        return runCatching {
            val payload = buildJsonObject { put("refresh_token", rt) }.toString()
            val req = Request.Builder()
                .url("${activeSupabaseUrl.trimEnd('/')}/auth/v1/token?grant_type=refresh_token")
                .addHeader("apikey", activeAnonKey)
                .post(payload.toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return false
                val obj = json.parseToJsonElement(resp.body?.string() ?: "{}").jsonObject
                val newAccess = obj["access_token"]?.jsonPrimitive?.contentOrNull ?: return false
                val newRefresh = obj["refresh_token"]?.jsonPrimitive?.contentOrNull ?: rt
                val prev = currentSession ?: return false
                val updated = prev.copy(accessToken = newAccess, refreshToken = newRefresh)
                currentSession = updated
                onSessionUpdated(updated)
                true
            }
        }.getOrDefault(false)
    }

    private fun executeAuthed(buildReq: (token: String) -> Request): Pair<Int, String> {
        val firstReq = buildReq(bearerToken())
        http.newCall(firstReq).execute().use { resp ->
            val raw = resp.body?.string() ?: ""
            if (resp.code == 401 && refreshAccessTokenSync()) {
                val retryReq = buildReq(bearerToken())
                http.newCall(retryReq).execute().use { retryResp ->
                    return retryResp.code to (retryResp.body?.string() ?: "")
                }
            }
            return resp.code to raw
        }
    }

    private fun getJsonArray(pathAndQuery: String): JsonArray {
        val url = "${activeSupabaseUrl.trimEnd('/')}/rest/v1/$pathAndQuery"
        val (code, raw) = executeAuthed { token ->
            Request.Builder()
                .url(url)
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $token")
                .get()
                .build()
        }
        if (code !in 200..299 || raw.isBlank()) return JsonArray(emptyList())
        return runCatching { json.parseToJsonElement(raw).jsonArray }.getOrElse { JsonArray(emptyList()) }
    }

    private fun postRpc(rpcName: String, bodyObj: JsonObject): JsonElement {
        val url = "${activeSupabaseUrl.trimEnd('/')}/rest/v1/rpc/$rpcName"
        val (code, raw) = executeAuthed { token ->
            Request.Builder()
                .url(url)
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $token")
                .post(bodyObj.toString().toRequestBody(jsonMedia))
                .build()
        }
        if (code !in 200..299) {
            val msg = runCatching {
                val o = json.parseToJsonElement(raw).jsonObject
                o["message"]?.jsonPrimitive?.contentOrNull ?: o["details"]?.jsonPrimitive?.contentOrNull
            }.getOrNull() ?: "RPC $rpcName HTTP $code"
            error(msg)
        }
        if (raw.isBlank()) return JsonObject(emptyMap())
        return runCatching { json.parseToJsonElement(raw) }.getOrElse { JsonObject(emptyMap()) }
    }

    private fun postOrUpsertTable(
        table: String,
        bodyObj: JsonObject,
        mergeDuplicates: Boolean = false,
        onConflict: String? = null
    ) {
        val query = if (onConflict != null) "?on_conflict=${enc(onConflict)}" else ""
        val url = "${activeSupabaseUrl.trimEnd('/')}/rest/v1/$table$query"
        val prefer = if (mergeDuplicates) "resolution=merge-duplicates,return=minimal" else "return=minimal"
        val (code, raw) = executeAuthed { token ->
            Request.Builder()
                .url(url)
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $token")
                .addHeader("Prefer", prefer)
                .post(bodyObj.toString().toRequestBody(jsonMedia))
                .build()
        }
        if (code !in 200..299) {
            val msg = runCatching {
                json.parseToJsonElement(raw).jsonObject["message"]?.jsonPrimitive?.contentOrNull
            }.getOrNull() ?: "Insert $table HTTP $code"
            error(msg)
        }
    }

    private fun patchTable(tableAndFilter: String, bodyObj: JsonObject) {
        val url = "${activeSupabaseUrl.trimEnd('/')}/rest/v1/$tableAndFilter"
        val (code, raw) = executeAuthed { token ->
            Request.Builder()
                .url(url)
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $token")
                .addHeader("Prefer", "return=minimal")
                .patch(bodyObj.toString().toRequestBody(jsonMedia))
                .build()
        }
        if (code !in 200..299) {
            val msg = runCatching {
                json.parseToJsonElement(raw).jsonObject["message"]?.jsonPrimitive?.contentOrNull
            }.getOrNull() ?: "Patch $tableAndFilter HTTP $code"
            error(msg)
        }
    }

    private fun deleteTable(tableAndFilter: String) {
        val url = "${activeSupabaseUrl.trimEnd('/')}/rest/v1/$tableAndFilter"
        executeAuthed { token ->
            Request.Builder()
                .url(url)
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $token")
                .delete()
                .build()
        }
    }

    // ------------------------------------------------------------------------
    // Authentication (Sign In & Auto-Confirmed Sign Up)
    // ------------------------------------------------------------------------
    suspend fun signInWithEmailPassword(
        email: String,
        password: String
    ): Result<SupabaseAuthSession> = withContext(Dispatchers.IO) {
        runCatching {
            check(isConfigured) { "Server URL not configured" }
            val body = buildJsonObject {
                put("email", email.trim())
                put("password", password)
            }.toString()

            val req = Request.Builder()
                .url("${activeSupabaseUrl.trimEnd('/')}/auth/v1/token?grant_type=password")
                .addHeader("apikey", activeAnonKey)
                .post(body.toRequestBody(jsonMedia))
                .build()

            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) error("ইমেইল বা পাসওয়ার্ড সঠিক নয় (${resp.code})")
                val obj = json.parseToJsonElement(resp.body?.string() ?: "{}").jsonObject
                val userObj = obj["user"]?.jsonObject
                SupabaseAuthSession(
                    userId = userObj?.get("id")?.jsonPrimitive?.content ?: "",
                    email = email.trim(),
                    accessToken = obj["access_token"]?.jsonPrimitive?.content ?: "",
                    refreshToken = obj["refresh_token"]?.jsonPrimitive?.contentOrNull ?: ""
                ).also {
                    currentSession = it
                    onSessionUpdated(it)
                }
            }
        }
    }

    suspend fun signUpWithEmailPassword(
        email: String,
        password: String,
        fullName: String,
        department: String,
        skills: List<String>,
        referralCode: String
    ): Result<SupabaseAuthSession> = withContext(Dispatchers.IO) {
        runCatching {
            check(isConfigured) { "Server URL not configured" }
            if (password.length < 6) {
                error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে (Password must be at least 6 characters)")
            }

            val edgePayload = buildJsonObject {
                put("email", email.trim())
                put("password", password)
                put("name", fullName)
                put("department", department)
                put("skills", JsonArray(skills.map { JsonPrimitive(it) }))
                put("referral_code", referralCode.trim())
            }.toString()

            val edgeReq = Request.Builder()
                .url("${activeSupabaseUrl.trimEnd('/')}/functions/v1/auth-register")
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $activeAnonKey")
                .post(edgePayload.toRequestBody(jsonMedia))
                .build()

            http.newCall(edgeReq).execute().use { edgeResp ->
                val raw = edgeResp.body?.string() ?: "{}"
                if (edgeResp.isSuccessful) {
                    val obj = json.parseToJsonElement(raw).jsonObject
                    val userObj = obj["user"]?.jsonObject
                    val session = SupabaseAuthSession(
                        userId = userObj?.get("id")?.jsonPrimitive?.content ?: "",
                        email = email.trim(),
                        accessToken = obj["access_token"]?.jsonPrimitive?.content ?: "",
                        refreshToken = obj["refresh_token"]?.jsonPrimitive?.contentOrNull ?: ""
                    )
                    currentSession = session
                    onSessionUpdated(session)
                    return@runCatching session
                }
                if (edgeResp.code in 400..499 && edgeResp.code != 404) {
                    val edgeErr = runCatching {
                        json.parseToJsonElement(raw).jsonObject["error"]?.jsonPrimitive?.contentOrNull
                    }.getOrNull() ?: "HTTP ${edgeResp.code}"
                    if (edgeErr.contains("Invalid login credentials", ignoreCase = true) ||
                        edgeErr.contains("already", ignoreCase = true)
                    ) {
                        error("এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে — অনুগ্রহ করে সঠিক পাসওয়ার্ড দিয়ে Sign In করুন (Email already registered).")
                    }
                    error(edgeErr)
                }
            }

            val body = buildJsonObject {
                put("email", email.trim())
                put("password", password)
                put("data", buildJsonObject {
                    put("name", fullName)
                    put("department", department)
                })
            }.toString()

            val req = Request.Builder()
                .url("${activeSupabaseUrl.trimEnd('/')}/auth/v1/signup")
                .addHeader("apikey", activeAnonKey)
                .post(body.toRequestBody(jsonMedia))
                .build()

            val session = http.newCall(req).execute().use { resp ->
                val respBody = resp.body?.string() ?: "{}"
                if (!resp.isSuccessful) {
                    val msg = runCatching {
                        val errObj = json.parseToJsonElement(respBody).jsonObject
                        errObj["msg"]?.jsonPrimitive?.contentOrNull
                            ?: errObj["message"]?.jsonPrimitive?.contentOrNull
                            ?: errObj["error_description"]?.jsonPrimitive?.contentOrNull
                    }.getOrNull() ?: "HTTP ${resp.code}"
                    error("Sign-up failed: $msg")
                }
                val obj = json.parseToJsonElement(respBody).jsonObject
                val userObj = obj["user"]?.jsonObject
                SupabaseAuthSession(
                    userId = userObj?.get("id")?.jsonPrimitive?.content ?: "",
                    email = email.trim(),
                    accessToken = obj["access_token"]?.jsonPrimitive?.content ?: "",
                    refreshToken = obj["refresh_token"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
            currentSession = session
            onSessionUpdated(session)
            session
        }
    }

    // ------------------------------------------------------------------------
    // Full Two-Way Live Snapshot Pull (All Tables, Views & Unlocked Answer Keys)
    // ------------------------------------------------------------------------
    suspend fun fetchLiveWorkspaceSnapshot(
        fallbackBooks: List<BookItem>,
        preferredCircleId: String? = null
    ): Result<LiveWorkspaceSnapshot> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser) { "Not signed into live Server" }
            val myUid = currentSession!!.userId

            // Fast Path: 1-Call Bootstrap RPC (< 350ms instead of 27 sequential HTTP roundtrips!)
            val bootObj: JsonObject? = runCatching {
                postRpc("get_full_workspace_bootstrap_rpc", buildJsonObject {}).jsonObject
            }.getOrNull()

            fun bootArray(key: String, fallbackQuery: () -> JsonArray): JsonArray =
                bootObj?.get(key)?.let { el -> if (el is JsonArray) el else null } ?: fallbackQuery()

            // 1. Profiles
            val profilesArr = bootArray("profiles") {
                getJsonArray("profiles?select=*&order=gamification_points.desc&limit=250")
            }
            val allProfiles = profilesArr.map { parseProfile(it.jsonObject) }
            val profilesById = allProfiles.associateBy { it.id }
            val meProfile = profilesById[myUid]
            val peerProfiles = allProfiles.filter { it.id != myUid }

            // 2. Books, Chapters, Questions & RLS-gated Answer Keys
            val booksArr = bootArray("books") { getJsonArray("books?select=*&order=created_at.asc") }
            val chaptersArr = bootArray("chapters") { getJsonArray("chapters?select=*&order=chapter_no.asc") }
            val questionsArr = bootArray("chapter_questions") { getJsonArray("chapter_questions?select=*&order=question_no.asc&limit=5000") }
            val answerKeysArr = bootArray("chapter_answer_keys") { getJsonArray("chapter_answer_keys?select=*&limit=5000") }

            val answerKeysByQId = answerKeysArr.associate { el ->
                val o = el.jsonObject
                val qid = o["question_id"]?.jsonPrimitive?.content ?: ""
                qid to o
            }

            val questionsByChapterId = questionsArr.map { el ->
                val o = el.jsonObject
                val qid = o["id"]?.jsonPrimitive?.content ?: ""
                val chId = o["chapter_id"]?.jsonPrimitive?.content ?: ""
                val keyObj = answerKeysByQId[qid]
                val correctAns = keyObj?.get("correct_answer")?.let { ca ->
                    if (ca is JsonNull) null else ca.jsonPrimitive.contentOrNull
                }
                val modelPts = keyObj?.get("supervisor_model_points")?.jsonArray
                    ?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
                val rawCat = o["category"]?.jsonPrimitive?.contentOrNull?.lowercase() ?: "mcq"
                val rawOpts = o["options"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
                val effectiveOpts = if (rawCat == "true_false" && rawOpts.isEmpty()) {
                    listOf("True", "False")
                } else {
                    rawOpts
                }

                chId to AssessmentQuestion(
                    id = qid,
                    questionNo = o["question_no"]?.jsonPrimitive?.intOrNull ?: 1,
                    sectionCode = o["section_code"]?.jsonPrimitive?.contentOrNull ?: "C",
                    categoryLabel = rawCat.uppercase(),
                    isAutoScored = o["is_auto_scored"]?.jsonPrimitive?.booleanOrNull ?: true,
                    isGenuinenessCheck = o["is_genuineness_check"]?.jsonPrimitive?.booleanOrNull ?: false,
                    maxMarks = o["max_marks"]?.jsonPrimitive?.intOrNull ?: 1,
                    promptBn = o["prompt_bn"]?.jsonPrimitive?.contentOrNull ?: "",
                    promptEn = o["prompt_en"]?.jsonPrimitive?.contentOrNull ?: "",
                    domain = o["domain"]?.jsonPrimitive?.contentOrNull ?: "Theoretical",
                    difficulty = o["difficulty"]?.jsonPrimitive?.contentOrNull ?: "Moderate",
                    bookPageRef = o["book_page_ref"]?.jsonPrimitive?.contentOrNull ?: "",
                    options = effectiveOpts,
                    lockedCorrectAnswer = correctAns,
                    explanationBn = keyObj?.get("explanation_bn")?.jsonPrimitive?.contentOrNull ?: "",
                    explanationEn = keyObj?.get("explanation_en")?.jsonPrimitive?.contentOrNull ?: "",
                    supervisorModelPoints = modelPts
                )
            }.groupBy({ it.first }, { it.second })

            val fallbackCh1Flash = fallbackBooks.firstOrNull()?.chapters?.firstOrNull()?.flashNotes ?: emptyList()
            val chaptersByBookId = chaptersArr.map { el ->
                val o = el.jsonObject
                val chId = o["id"]?.jsonPrimitive?.content ?: ""
                val bId = o["book_id"]?.jsonPrimitive?.content ?: ""
                val chNo = o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1
                val typeStr = o["type"]?.jsonPrimitive?.contentOrNull ?: "standard"
                val chType = when (typeStr.lowercase()) {
                    "long" -> ChapterType.LONG
                    "short" -> ChapterType.SHORT
                    else -> ChapterType.STANDARD
                }
                val parsedSections = o["sections"]?.jsonArray?.mapIndexed { idx, sEl ->
                    val so = sEl.jsonObject
                    ChapterSection(
                        id = so["id"]?.jsonPrimitive?.contentOrNull ?: "s-${idx + 1}",
                        title = so["title"]?.jsonPrimitive?.contentOrNull ?: "Section ${idx + 1}",
                        pageRange = "",
                        paragraphPreview = emptyList()
                    )
                } ?: emptyList()
                val outcomes = o["learning_outcomes"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
                val liveFlashNotes = o["flash_notes"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull }
                    ?.takeIf { it.isNotEmpty() } ?: fallbackCh1Flash
                val parsedWordCues = runCatching {
                    o["word_timestamps"]?.jsonArray?.mapNotNull { cEl ->
                        val co = cEl.jsonObject
                        val w = co["w"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                        val s = co["s"]?.jsonPrimitive?.longOrNull ?: return@mapNotNull null
                        val e = co["e"]?.jsonPrimitive?.longOrNull ?: (s + 250L)
                        val pIdx = co["p"]?.jsonPrimitive?.intOrNull ?: 0
                        WordTimestampCue(w = w, s = s, e = e, p = pIdx)
                    }
                }.getOrNull() ?: emptyList()
                val rawFullText = o["full_text_content"]?.jsonPrimitive?.contentOrNull ?: ""
                val rawContentMode = o["content_mode"]?.jsonPrimitive?.contentOrNull
                    ?: if (rawFullText.isNotBlank()) "text" else "pdf"

                val pracObj = runCatching { o["practical_task"]?.jsonObject }.getOrNull()
                val pracRubric = pracObj?.get("grading_rubric")?.jsonPrimitive?.contentOrNull ?: ""
                val pracSubType = pracObj?.get("submission_type")?.jsonPrimitive?.contentOrNull ?: ""

                val chQuestions = questionsByChapterId[chId].orEmpty().sortedBy { it.questionNo }
                val rawQuizMode = QuizReleaseMode.fromSql(o["quiz_mode"]?.jsonPrimitive?.contentOrNull)
                val rawAnsPublished = o["answer_key_published"]?.jsonPrimitive?.booleanOrNull ?: false
                val rawPublishIso = o["answer_publish_at"]?.let { el ->
                    if (el is JsonNull) null else el.jsonPrimitive.contentOrNull
                }?.takeIf { it.isNotBlank() }
                val publishEpochMs = rawPublishIso?.let { iso ->
                    runCatching { java.time.Instant.parse(iso).toEpochMilli() }
                        .recoverCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }
                        .getOrNull()
                }
                val publishReadable = publishEpochMs?.let { ms ->
                    runCatching {
                        val zdt = java.time.Instant.ofEpochMilli(ms).atZone(java.time.ZoneId.of("Asia/Dhaka"))
                        java.time.format.DateTimeFormatter.ofPattern("dd MMM yyyy, hh:mm a").format(zdt)
                    }.getOrNull()
                } ?: rawPublishIso.orEmpty()
                val rawTimeLimit = o["quiz_time_limit_minutes"]?.jsonPrimitive?.intOrNull ?: 0
                val rawShuffle = o["shuffle_options"]?.jsonPrimitive?.booleanOrNull ?: false

                bId to ChapterItem(
                    id = chId,
                    bookId = bId,
                    chapterNo = chNo,
                    title = o["title"]?.jsonPrimitive?.contentOrNull ?: "Chapter $chNo",
                    type = chType,
                    totalPages = o["total_pages"]?.jsonPrimitive?.intOrNull ?: 28,
                    defaultReadingMinutes = o["default_reading_minutes"]?.jsonPrimitive?.intOrNull ?: 120,
                    audioSummaryTitle = "বাংলা অডিও সামারি (অধ্যায় $chNo)",
                    audioSummaryUrl = o["audio_summary_url"]?.jsonPrimitive?.contentOrNull ?: "",
                    audioDurationMinutes = ((o["audio_duration_seconds"]?.jsonPrimitive?.intOrNull ?: 360) / 60).coerceAtLeast(1),
                    flashNotes = liveFlashNotes,
                    sections = parsedSections,
                    learningOutcomes = outcomes,
                    questions = chQuestions,
                    writingTaskPrompt = o["writing_task_prompt"]?.jsonPrimitive?.contentOrNull ?: "",
                    minWords = o["writing_min_words"]?.jsonPrimitive?.intOrNull ?: 500,
                    maxWords = o["writing_max_words"]?.jsonPrimitive?.intOrNull ?: 700,
                    contentMode = rawContentMode,
                    fullTextContent = rawFullText,
                    chapterPdfUrl = o["chapter_pdf_url"]?.jsonPrimitive?.contentOrNull ?: "",
                    wordTimestamps = parsedWordCues,
                    practicalRubric = pracRubric,
                    practicalSubmissionType = pracSubType,
                    totalMarks = o["total_marks"]?.jsonPrimitive?.intOrNull ?: chType.totalMarks,
                    passMarks = o["pass_marks"]?.jsonPrimitive?.intOrNull ?: chType.passMarks,
                    quizMode = rawQuizMode,
                    answerKeyPublished = rawAnsPublished,
                    answerPublishAtEpochMs = publishEpochMs,
                    answerPublishAtLabel = publishReadable,
                    quizTimeLimitMinutes = rawTimeLimit,
                    shuffleOptions = rawShuffle,
                    arcadeEnabled = o["arcade_enabled"]?.jsonPrimitive?.booleanOrNull ?: true,
                    printedPages = o["printed_pages"]?.jsonPrimitive?.contentOrNull ?: "",
                    pdfPages = o["pdf_pages"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }.groupBy({ it.first }, { it.second })

            val liveBooks = booksArr.mapNotNull { el ->
                val o = el.jsonObject
                val bId = o["id"]?.jsonPrimitive?.content ?: return@mapNotNull null
                val chList = chaptersByBookId[bId].orEmpty().sortedBy { it.chapterNo }
                BookItem(
                    id = bId,
                    title = o["title"]?.jsonPrimitive?.contentOrNull ?: "Book",
                    subtitle = o["subtitle"]?.jsonPrimitive?.contentOrNull ?: "",
                    author = o["author"]?.jsonPrimitive?.contentOrNull ?: "",
                    category = o["category"]?.jsonPrimitive?.contentOrNull ?: "",
                    coverUrl = o["cover_url"]?.jsonPrimitive?.contentOrNull ?: "",
                    pdfUrl = o["pdf_url"]?.jsonPrimitive?.contentOrNull ?: "",
                    physicalPriceBdt = o["physical_price_bdt"]?.jsonPrimitive?.doubleOrNull ?: 0.0,
                    totalChapters = o["total_chapters"]?.jsonPrimitive?.intOrNull ?: chList.size,
                    isFirstChapterFree = o["is_first_chapter_free"]?.jsonPrimitive?.booleanOrNull ?: true,
                    isFreeBatchEligible = o["is_free_batch_eligible"]?.jsonPrimitive?.booleanOrNull ?: true,
                    batchFeeBdt = o["batch_fee_bdt"]?.jsonPrimitive?.doubleOrNull ?: 250.0,
                    promoBadgeBn = o["promo_badge_bn"]?.jsonPrimitive?.contentOrNull ?: "নতুন ব্যাচে ভর্তি চলছে",
                    promoBadgeEn = o["promo_badge_en"]?.jsonPrimitive?.contentOrNull ?: "New Batch Enrolling",
                    promoHeadlineBn = o["promo_headline_bn"]?.jsonPrimitive?.contentOrNull ?: "",
                    promoHeadlineEn = o["promo_headline_en"]?.jsonPrimitive?.contentOrNull ?: "",
                    minMembersRequired = o["min_members_default"]?.jsonPrimitive?.intOrNull ?: 5,
                    chapters = chList,
                    sourceAttribution = o["source_attribution"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            val bookById = liveBooks.associateBy { it.id }
            val bookTitleById = liveBooks.associate { it.id to it.title }

            // 3. Study Circles, Members, Circle Lead Votes & Mentor Assignments
            val circlesArr = bootArray("study_circles") { getJsonArray("study_circles?select=*&order=created_at.asc") }
            val membersArr = bootArray("study_circle_members") { getJsonArray("study_circle_members?select=*&invite_status=eq.joined") }
            val supVotesArr = bootArray("supervisor_votes") { getJsonArray("supervisor_votes?select=*") }
            val leadVotesArr = bootArray("circle_lead_votes") {
                runCatching { getJsonArray("circle_lead_votes?select=*") }.getOrElse { supVotesArr }
            }

            val memberIdsByCircle = membersArr.mapNotNull { el ->
                val o = el.jsonObject
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["user_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                cid to uid
            }.groupBy({ it.first }, { it.second })

            val votesByCircle = supVotesArr.mapNotNull { el ->
                val o = el.jsonObject
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val voter = o["voter_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val cand = o["candidate_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                cid to (voter to cand)
            }.groupBy({ it.first }, { it.second }).mapValues { (_, list) -> list.toMap() }

            val leadVotesByCircle = leadVotesArr.mapNotNull { el ->
                val o = el.jsonObject
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val voter = o["voter_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val cand = o["candidate_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                cid to (voter to cand)
            }.groupBy({ it.first }, { it.second }).mapValues { (_, list) -> list.toMap() }

            val liveCircles = circlesArr.mapNotNull { el ->
                val o = el.jsonObject
                val cid = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val bid = o["book_id"]?.jsonPrimitive?.contentOrNull ?: liveBooks.firstOrNull()?.id.orEmpty()
                val statusStr = o["status"]?.jsonPrimitive?.contentOrNull ?: "active"
                val assignStr = o["supervisor_assignment_type"]?.jsonPrimitive?.contentOrNull
                val createdBy = o["created_by"]?.jsonPrimitive?.contentOrNull
                StudyCircleGroup(
                    id = cid,
                    name = o["name"]?.jsonPrimitive?.contentOrNull ?: "Study Circle",
                    bookId = bid,
                    bookTitle = bookTitleById[bid] ?: liveBooks.firstOrNull()?.title.orEmpty(),
                    minMembersRequired = o["min_members_required"]?.jsonPrimitive?.intOrNull ?: 5,
                    status = when (statusStr) {
                        "forming" -> CircleStatus.FORMING
                        "completed" -> CircleStatus.COMPLETED
                        else -> CircleStatus.ACTIVE
                    },
                    memberIds = memberIdsByCircle[cid] ?: emptyList(),
                    initiatorId = createdBy,
                    supervisorId = o["supervisor_id"]?.jsonPrimitive?.contentOrNull,
                    supervisorAssignmentType = when (assignStr) {
                        "admin_assigned" -> SupervisorAssignmentType.ADMIN_ASSIGNED
                        "member_voted" -> SupervisorAssignmentType.MEMBER_VOTED
                        else -> null
                    },
                    supervisorVotes = votesByCircle[cid] ?: emptyMap(),
                    circleLeadId = o["circle_lead_id"]?.jsonPrimitive?.contentOrNull ?: createdBy,
                    circleLeadVotes = leadVotesByCircle[cid] ?: (votesByCircle[cid] ?: emptyMap()),
                    currentGroupChapter = o["current_group_chapter"]?.jsonPrimitive?.intOrNull ?: 1,
                    nextSessionAnnounced = o["next_session_announced_at"] != null && o["next_session_announced_at"] !is JsonNull,
                    maxMembers = o["max_members"]?.jsonPrimitive?.intOrNull ?: 25,
                    isPrivate = o["is_private"]?.jsonPrimitive?.booleanOrNull ?: false,
                    inviteCode = o["invite_code"]?.jsonPrimitive?.contentOrNull,
                    sessionScheduleLabel = o["session_schedule_label"]?.jsonPrimitive?.contentOrNull ?: "শুক্রবার রাত ৮:৩০",
                    defaultMeetingUrl = o["default_meeting_url"]?.jsonPrimitive?.contentOrNull ?: "https://meet.jit.si/SPARC_Circle_Live",
                    circleRules = o["circle_rules"]?.jsonPrimitive?.contentOrNull ?: "নিয়মিত অধ্যায় পড়া ও সহপাঠীদের প্রতি শ্রদ্ধাশীল থেকে আলোচনায় অংশ নেওয়া।"
                )
            }

            // Respect preferredCircleId if valid; else prefer a joined circle whose book has exercises!
            val mySelectedCircle = preferredCircleId?.let { pref -> liveCircles.find { it.id == pref } }
                ?: liveCircles.firstOrNull { c ->
                    myUid in c.memberIds && bookById[c.bookId]?.chapters?.any { it.questions.isNotEmpty() } == true
                }
                ?: liveCircles.firstOrNull { c ->
                    bookById[c.bookId]?.chapters?.any { it.questions.isNotEmpty() } == true
                }
                ?: liveCircles.firstOrNull { myUid in it.memberIds }
                ?: liveCircles.firstOrNull()
            val activeCircleId = mySelectedCircle?.id

            // 4. Public Group Progress Stages + Detailed Progress (RLS returns own for Researcher, circle-wide for Mentor/Admin)
            val allPublicProgArr = bootArray("group_chapter_progress_public") {
                if (activeCircleId != null) {
                    runCatching { getJsonArray("group_chapter_progress_public?circle_id=eq.${enc(activeCircleId)}") }
                        .getOrElse { JsonArray(emptyList()) }
                } else JsonArray(emptyList())
            }

            val publicMemberChapterStages = mutableMapOf<String, MutableMap<Int, MutableMap<String, ProgressStage>>>()
            val currentGroupChapterByCircle = liveCircles.associate { it.id to it.currentGroupChapter.coerceAtLeast(1) }
            val activeCircleStageMap = mutableMapOf<String, ProgressStage>()

            allPublicProgArr.forEach { el ->
                val o = el.jsonObject
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val uid = o["user_id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val chNo = (o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1).coerceAtLeast(1)
                val st = parseProgressStage(o["status"]?.jsonPrimitive?.contentOrNull)
                publicMemberChapterStages
                    .getOrPut(cid) { mutableMapOf() }
                    .getOrPut(chNo) { mutableMapOf() }[uid] = st

                if (cid == activeCircleId) {
                    val targetCh = currentGroupChapterByCircle[cid] ?: 1
                    if (chNo == targetCh || !activeCircleStageMap.containsKey(uid)) {
                        activeCircleStageMap[uid] = st
                    }
                }
            }
            val stageMap = activeCircleStageMap.toMap()

            val visibleProgArr = bootArray("chapter_progress") { getJsonArray("chapter_progress?select=*") }
            val visibleWritingArr = bootArray("writing_submissions") { getJsonArray("writing_submissions?select=*") }
            val writingByProgId = visibleWritingArr.associate { el ->
                val o = el.jsonObject
                (o["progress_id"]?.jsonPrimitive?.contentOrNull ?: "") to Triple(
                    o["content"]?.jsonPrimitive?.contentOrNull ?: "",
                    o["supervisor_approved"]?.jsonPrimitive?.booleanOrNull ?: false,
                    o["submission_url"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }
            val visibleSubArr = bootArray("exercise_submissions") { getJsonArray("exercise_submissions?select=*") }
            data class SubEntry(val attempt: Int, val ans: String, val awarded: Int?)
            val latestSubMap = mutableMapOf<Pair<String, String>, SubEntry>()
            visibleSubArr.forEach { el ->
                val o = el.jsonObject
                val pid = o["progress_id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val qid = o["question_id"]?.jsonPrimitive?.contentOrNull ?: return@forEach
                val att = o["attempt_no"]?.jsonPrimitive?.intOrNull ?: 1
                val ans = o["answer_payload"]?.let { ap ->
                    if (ap is JsonPrimitive) ap.content else ap.toString()
                } ?: ""
                val awarded = o["awarded_marks"]?.let { am ->
                    if (am is JsonNull) null else am.jsonPrimitive.intOrNull
                }
                val key = pid to qid
                val prev = latestSubMap[key]
                if (prev == null || prev.attempt <= att) {
                    latestSubMap[key] = SubEntry(att, ans, awarded)
                }
            }
            val answersByProgId = mutableMapOf<String, MutableMap<String, String>>()
            val awardedByProgId = mutableMapOf<String, MutableMap<String, Int>>()
            latestSubMap.forEach { (key, entry) ->
                val (pid, qid) = key
                answersByProgId.getOrPut(pid) { mutableMapOf() }[qid] = entry.ans
                if (entry.awarded != null) {
                    awardedByProgId.getOrPut(pid) { mutableMapOf() }[qid] = entry.awarded
                }
            }

            val allParsedProgress = visibleProgArr.mapNotNull { el ->
                val o = el.jsonObject
                val pid = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["user_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val chNo = o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1
                val parsedStage = parseProgressStage(o["status"]?.jsonPrimitive?.contentOrNull)
                val reattemptDone = o["reattempt_used"]?.jsonPrimitive?.booleanOrNull ?: false
                val openScores = o["open_question_scores"]?.jsonObject?.entries?.mapNotNull { (k, v) ->
                    v.jsonPrimitive.intOrNull?.let { k to it }
                }?.toMap() ?: emptyMap()
                val wrTriple = writingByProgId[pid]
                ChapterProgressState(
                    id = pid,
                    circleId = cid,
                    userId = uid,
                    chapterNo = chNo,
                    stage = parsedStage,
                    dateModifiedCount = o["date_modified_count"]?.jsonPrimitive?.intOrNull ?: 0,
                    targetDays = o["target_days"]?.jsonPrimitive?.intOrNull ?: 8,
                    dailyTargetPages = o["daily_target_pages"]?.jsonPrimitive?.doubleOrNull?.toInt() ?: 4,
                    checkedSectionIds = o["completed_sections"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull }?.toSet() ?: emptySet(),
                    submittedAnswers = answersByProgId[pid] ?: emptyMap(),
                    awardedMarksByQuestion = awardedByProgId[pid] ?: emptyMap(),
                    firstAutoScore = o["first_auto_score"]?.jsonPrimitive?.intOrNull,
                    autoScore = o["auto_score"]?.jsonPrimitive?.intOrNull ?: 0,
                    hoursSinceFirstSubmission = if (!reattemptDone && parsedStage.step >= ProgressStage.EXERCISES_SUBMITTED.step) 48 else 0,
                    reattemptUsed = reattemptDone,
                    supervisorScore = o["supervisor_score"]?.jsonPrimitive?.intOrNull,
                    openQuestionScores = openScores,
                    peerBuddyId = o["peer_buddy_id"]?.jsonPrimitive?.contentOrNull,
                    supervisorOverride = o["supervisor_override"]?.jsonPrimitive?.booleanOrNull ?: false,
                    selfRatings = o["self_ratings"]?.jsonArray?.mapNotNull { it.jsonPrimitive.intOrNull } ?: emptyList(),
                    genuinenessPassed = o["genuineness_passed"]?.jsonPrimitive?.booleanOrNull ?: true,
                    redFlagIndicators = o["red_flag_indicators"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                    needsSupport = o["needs_support"]?.jsonPrimitive?.booleanOrNull ?: false,
                    writingSubmitted = o["writing_task_submitted"]?.jsonPrimitive?.booleanOrNull ?: false,
                    writingContent = wrTriple?.first ?: "",
                    writingSupervisorApproved = wrTriple?.second ?: false,
                    writingSubmissionUrl = wrTriple?.third ?: ""
                )
            }

            val myProgressByCh = allParsedProgress
                .filter { it.userId == myUid && (activeCircleId == null || it.circleId == activeCircleId) }
                .associateBy { it.chapterNo }
            val liveCircleProgress = allParsedProgress.filter { activeCircleId == null || it.circleId == activeCircleId }

            // 5. Pokes & Mute Settings
            val pokesArr = bootArray("pokes") { getJsonArray("pokes?select=*&order=created_at.desc&limit=50") }
            val livePokes = pokesArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val sId = o["sender_id"]?.jsonPrimitive?.contentOrNull ?: ""
                val rId = o["receiver_id"]?.jsonPrimitive?.contentOrNull ?: ""
                val modeStr = o["delivery_mode"]?.jsonPrimitive?.contentOrNull ?: "instant"
                PokeItem(
                    id = id,
                    circleId = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: (activeCircleId ?: ""),
                    chapterNo = o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1,
                    senderId = sId,
                    senderName = profilesById[sId]?.name ?: "Researcher",
                    receiverId = rId,
                    receiverName = profilesById[rId]?.name ?: "Researcher",
                    presetMessage = o["preset_message"]?.jsonPrimitive?.contentOrNull ?: "",
                    quickReply = o["quick_reply"]?.jsonPrimitive?.contentOrNull,
                    deliveryMode = when (modeStr) {
                        "quiet_hours_queued" -> PokeDeliveryMode.QUIET_HOURS_QUEUED
                        "daily_summary" -> PokeDeliveryMode.DAILY_SUMMARY
                        "muted" -> PokeDeliveryMode.MUTED
                        else -> PokeDeliveryMode.INSTANT
                    },
                    dayEpoch = 1L
                )
            }

            val muteArr = if (activeCircleId != null) {
                bootObj?.get("poke_mute_settings")?.let { el ->
                    if (el is JsonArray) {
                        JsonArray(el.filter { it.jsonObject["circle_id"]?.jsonPrimitive?.contentOrNull == activeCircleId })
                    } else null
                } ?: getJsonArray("poke_mute_settings?user_id=eq.${enc(myUid)}&circle_id=eq.${enc(activeCircleId)}")
            } else JsonArray(emptyList())
            val muteScope = muteArr.firstOrNull()?.jsonObject?.get("mute_scope")?.jsonPrimitive?.contentOrNull?.let {
                when (it) {
                    "24h" -> MuteScope.HOURS_24
                    "7d" -> MuteScope.DAYS_7
                    "chapter" -> MuteScope.ENTIRE_CHAPTER
                    else -> null
                }
            }

            // 6. Polls & Debate Threads / Comments
            val pollsArr = bootArray("chapter_polls") { getJsonArray("chapter_polls?select=*&order=created_at.asc") }
            val pollVotesArr = bootArray("chapter_poll_votes") { getJsonArray("chapter_poll_votes?select=*") }
            val votesByPoll = pollVotesArr.mapNotNull { el ->
                val o = el.jsonObject
                val pid = o["poll_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["user_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val opt = o["option_index"]?.jsonPrimitive?.intOrNull ?: 0
                pid to (uid to opt)
            }.groupBy({ it.first }, { it.second }).mapValues { (_, v) -> v.toMap() }

            val livePolls = pollsArr.mapNotNull { el ->
                val o = el.jsonObject
                val pid = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                ChapterPoll(
                    id = pid,
                    circleId = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: (activeCircleId ?: ""),
                    chapterNo = o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1,
                    question = o["question"]?.jsonPrimitive?.contentOrNull ?: "",
                    options = o["options"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                    votesByUser = votesByPoll[pid] ?: emptyMap()
                )
            }

            val threadsArr = bootArray("debate_threads") { getJsonArray("debate_threads?select=*&order=created_at.asc&limit=5") }
            val activeThreadId = threadsArr.firstOrNull()?.jsonObject?.get("id")?.jsonPrimitive?.contentOrNull
            val commentsArr = bootArray("debate_comments") { getJsonArray("debate_comments?select=*&order=created_at.desc&limit=40") }
            val liveDebateComments = commentsArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val aid = o["author_id"]?.jsonPrimitive?.contentOrNull ?: ""
                val stanceRaw = o["stance"]?.jsonPrimitive?.contentOrNull ?: "support"
                DebateComment(
                    id = id,
                    authorName = profilesById[aid]?.name ?: "Researcher",
                    stance = stanceRaw.replaceFirstChar { it.uppercase() },
                    body = o["body"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            // 7. Member Messages, Highlights, Book Orders, Wallet Ledger, Sessions & Supervision Deals
            val msgArr = bootArray("member_messages") { getJsonArray("member_messages?select=*&order=created_at.desc&limit=40") }
            val liveMessages = msgArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val sid = o["sender_id"]?.jsonPrimitive?.contentOrNull ?: ""
                MemberMessage(
                    id = id,
                    senderId = sid,
                    senderName = profilesById[sid]?.name ?: "Researcher",
                    receiverId = o["receiver_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    body = o["body"]?.jsonPrimitive?.contentOrNull ?: "",
                    timestampLabel = o["created_at"]?.jsonPrimitive?.contentOrNull?.take(10) ?: "Live"
                )
            }

            val hlArr = bootArray("reading_highlights") { getJsonArray("reading_highlights?select=*&order=created_at.desc&limit=40") }
            val liveHighlights = hlArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["user_id"]?.jsonPrimitive?.contentOrNull ?: ""
                val visStr = o["visibility"]?.jsonPrimitive?.contentOrNull ?: "private"
                ReadingHighlight(
                    id = id,
                    userId = uid,
                    userName = profilesById[uid]?.name ?: "Researcher",
                    bookId = o["book_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    chapterNo = 1,
                    pageNo = o["page_no"]?.jsonPrimitive?.intOrNull ?: 1,
                    highlightedText = o["highlighted_text"]?.jsonPrimitive?.contentOrNull ?: "",
                    note = o["note_text"]?.jsonPrimitive?.contentOrNull ?: "",
                    isUnderline = o["style"]?.jsonPrimitive?.contentOrNull == "underline",
                    visibility = when (visStr) {
                        "group" -> HighlightVisibility.GROUP
                        "supervisor" -> HighlightVisibility.SUPERVISOR
                        else -> HighlightVisibility.PRIVATE
                    }
                )
            }

            val ordersArr = bootArray("physical_book_orders") { getJsonArray("physical_book_orders?select=*&order=created_at.desc&limit=25") }
            val liveOrders = ordersArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val bid = o["book_id"]?.jsonPrimitive?.contentOrNull ?: ""
                PhysicalBookOrder(
                    id = id,
                    userId = o["user_id"]?.jsonPrimitive?.contentOrNull ?: myUid,
                    bookId = bid,
                    bookTitle = bookTitleById[bid] ?: "SPARC Book",
                    orderMode = (o["order_mode"]?.jsonPrimitive?.contentOrNull ?: "purchase").replaceFirstChar { it.uppercase() },
                    address = o["delivery_address"]?.jsonPrimitive?.contentOrNull ?: "",
                    phone = o["contact_phone"]?.jsonPrimitive?.contentOrNull ?: "",
                    amountBdt = o["amount_bdt"]?.jsonPrimitive?.doubleOrNull ?: 0.0,
                    status = (o["status"]?.jsonPrimitive?.contentOrNull ?: "pending").replaceFirstChar { it.uppercase() }
                )
            }

            val walletArr = bootArray("wallet_transactions") { getJsonArray("wallet_transactions?select=*&order=created_at.desc&limit=30") }
            val liveWallet = walletArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val txType = o["tx_type"]?.jsonPrimitive?.contentOrNull ?: "topup_bkash_pgw"
                val ref = o["manual_trx_id"]?.jsonPrimitive?.contentOrNull
                    ?: o["gateway_ref"]?.jsonPrimitive?.contentOrNull
                    ?: "SPARC-TX"
                WalletTransactionItem(
                    id = id,
                    method = when {
                        txType.contains("manual") -> PaymentMethod.MANUAL_TRX
                        txType.contains("ssl") -> PaymentMethod.SSLCOMMERZ
                        else -> PaymentMethod.BKASH_PGW
                    },
                    amountBdt = o["amount_bdt"]?.jsonPrimitive?.doubleOrNull ?: 0.0,
                    status = (o["status"]?.jsonPrimitive?.contentOrNull ?: "pending").replaceFirstChar { it.uppercase() },
                    reference = ref,
                    description = o["notes"]?.jsonPrimitive?.contentOrNull ?: txType
                )
            }

            val sessionsArr = bootArray("online_sessions") { getJsonArray("online_sessions?select=*&order=scheduled_at.asc&limit=10") }
            val liveSessions = sessionsArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val pUid = o["presenter_user_id"]?.jsonPrimitive?.contentOrNull
                val slideUrl = o["slide_upload_url"]?.jsonPrimitive?.contentOrNull
                OnlineSessionItem(
                    id = id,
                    circleId = o["circle_id"]?.jsonPrimitive?.contentOrNull,
                    chapterNo = o["chapter_no"]?.jsonPrimitive?.intOrNull,
                    partNo = o["part_no"]?.jsonPrimitive?.intOrNull ?: 1,
                    isResearchClinic = o["is_research_clinic"]?.jsonPrimitive?.booleanOrNull ?: false,
                    title = o["title"]?.jsonPrimitive?.contentOrNull ?: "Live Session",
                    scheduleLabel = o["scheduled_at"]?.jsonPrimitive?.contentOrNull?.take(16)?.replace('T', ' ') ?: "Scheduled",
                    durationMinutes = o["duration_minutes"]?.jsonPrimitive?.intOrNull ?: 40,
                    presenterUserId = pUid,
                    presenterName = pUid?.let { profilesById[it]?.name } ?: "SPARC Presenter",
                    hoursUntilSession = 36,
                    slideUploaded = !slideUrl.isNullOrBlank(),
                    slideFileName = slideUrl?.substringAfterLast('/'),
                    slideUrl = slideUrl ?: "",
                    videoProvider = VideoProvider.JITSI_IN_APP,
                    jitsiRoomName = o["jitsi_room_name"]?.jsonPrimitive?.contentOrNull ?: "SPARC_Live_Session",
                    externalMeetingUrl = o["external_meeting_url"]?.jsonPrimitive?.contentOrNull ?: "https://meet.google.com"
                )
            }

            val rgArr = bootArray("research_groups") { getJsonArray("research_groups?select=*&order=created_at.asc&limit=10") }
            val rgMembersArr = bootArray("research_group_members") {
                runCatching { getJsonArray("research_group_members?select=user_id") }.getOrElse { JsonArray(emptyList()) }
            }
            val liveCoAuthorIds = rgMembersArr.mapNotNull { it.jsonObject["user_id"]?.jsonPrimitive?.contentOrNull }.toSet()

            val liveDeals = rgArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val supId = o["supervisor_id"]?.jsonPrimitive?.contentOrNull
                SupervisionDeal(
                    id = id,
                    researchGroupName = o["name"]?.jsonPrimitive?.contentOrNull ?: "Research Team",
                    paperTopic = o["paper_topic"]?.jsonPrimitive?.contentOrNull ?: "",
                    supervisorName = supId?.let { profilesById[it]?.name } ?: "Dr. Nusrat Jahan",
                    agreedSessions = o["agreed_sessions"]?.jsonPrimitive?.intOrNull ?: 4,
                    agreedFeeBdt = o["agreed_fee_bdt"]?.jsonPrimitive?.doubleOrNull ?: 800.0,
                    isPaidViaWallet = o["payment_status"]?.jsonPrimitive?.contentOrNull == "paid_via_wallet"
                )
            }

            val liveAppCustom = bootObj?.get("app_customization")?.let { el ->
                if (el is JsonObject) parseAppCustomization(el) else null
            } ?: run {
                val customArr = getJsonArray("app_customization?id=eq.global&limit=1")
                customArr.firstOrNull()?.jsonObject?.let { parseAppCustomization(it) }
            }

            val runsArr = bootArray("gamified_practice_runs") {
                runCatching { getJsonArray("gamified_practice_runs?select=*&order=created_at.desc&limit=100") }
                    .getOrElse { JsonArray(emptyList()) }
            }
            val liveGamifiedRuns = runsArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["user_id"]?.jsonPrimitive?.contentOrNull ?: ""
                GamifiedRunItem(
                    id = id,
                    userId = uid,
                    userName = profilesById[uid]?.name ?: "গবেষক",
                    circleId = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    chapterId = o["chapter_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    mode = o["mode"]?.jsonPrimitive?.contentOrNull ?: "blitz",
                    correctCount = o["correct_count"]?.jsonPrimitive?.intOrNull ?: 0,
                    totalQuestions = o["total_questions"]?.jsonPrimitive?.intOrNull ?: 0,
                    maxCombo = o["max_combo"]?.jsonPrimitive?.intOrNull ?: 1,
                    heartsLeft = o["hearts_left"]?.jsonPrimitive?.intOrNull ?: 3,
                    durationSeconds = o["duration_seconds"]?.jsonPrimitive?.intOrNull ?: 0,
                    xpAwarded = o["xp_awarded"]?.jsonPrimitive?.intOrNull ?: 0,
                    createdAt = o["created_at"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            val duelsArr = bootArray("quiz_duels") {
                runCatching { getJsonArray("quiz_duels?select=*&order=created_at.desc&limit=50") }
                    .getOrElse { JsonArray(emptyList()) }
            }
            val liveQuizDuels = duelsArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val cid = o["challenger_id"]?.jsonPrimitive?.contentOrNull ?: ""
                val oid = o["opponent_id"]?.jsonPrimitive?.contentOrNull ?: ""
                QuizDuelItem(
                    id = id,
                    circleId = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    chapterId = o["chapter_id"]?.jsonPrimitive?.contentOrNull ?: "",
                    challengerId = cid,
                    challengerName = profilesById[cid]?.name ?: "সহপাঠী",
                    opponentId = oid,
                    opponentName = profilesById[oid]?.name ?: "সহপাঠী",
                    questionIds = o["question_ids"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                    challengerScore = o["challenger_score"]?.jsonPrimitive?.intOrNull ?: 0,
                    challengerTimeSec = o["challenger_time_sec"]?.jsonPrimitive?.intOrNull ?: 0,
                    opponentScore = o["opponent_score"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.intOrNull },
                    opponentTimeSec = o["opponent_time_sec"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.intOrNull },
                    totalQuestions = o["total_questions"]?.jsonPrimitive?.intOrNull ?: 5,
                    status = o["status"]?.jsonPrimitive?.contentOrNull ?: "pending",
                    winnerId = o["winner_id"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.contentOrNull },
                    createdAt = o["created_at"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            val discussionsArr = bootArray("circle_discussions") {
                runCatching { getJsonArray("circle_discussions?select=*&order=is_pinned.desc,created_at.desc&limit=120") }
                    .getOrElse { JsonArray(emptyList()) }
            }
            val liveDiscussions = discussionsArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["author_id"]?.jsonPrimitive?.contentOrNull ?: ""
                val authorProf = profilesById[uid]
                CircleDiscussionItem(
                    id = id,
                    circleId = cid,
                    chapterNo = (o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1).coerceAtLeast(1),
                    parentId = o["parent_id"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.contentOrNull },
                    authorId = uid,
                    authorName = authorProf?.name ?: "গবেষক",
                    authorRole = authorProf?.role?.name?.lowercase() ?: "member",
                    category = o["category"]?.jsonPrimitive?.contentOrNull ?: "general",
                    pageRef = o["page_ref"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.intOrNull },
                    body = o["body"]?.jsonPrimitive?.contentOrNull ?: "",
                    upvotedBy = o["upvoted_by"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                    isPinned = o["is_pinned"]?.jsonPrimitive?.booleanOrNull ?: false,
                    createdAt = o["created_at"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            val alarmsArr = bootArray("facilitator_alarms") {
                runCatching { getJsonArray("facilitator_alarms?select=*&order=created_at.desc&limit=40") }
                    .getOrElse { JsonArray(emptyList()) }
            }
            val liveAlarms = alarmsArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val sid = o["sender_id"]?.jsonPrimitive?.contentOrNull ?: ""
                FacilitatorAlarmItem(
                    id = id,
                    circleId = o["circle_id"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.contentOrNull },
                    senderId = sid,
                    senderName = profilesById[sid]?.name ?: "মেন্টর",
                    title = o["title"]?.jsonPrimitive?.contentOrNull ?: "⏰ Study Batch Alarm",
                    message = o["message"]?.jsonPrimitive?.contentOrNull ?: "",
                    isAlarm = o["is_alarm"]?.jsonPrimitive?.booleanOrNull ?: true,
                    scheduledFor = o["scheduled_for"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.contentOrNull },
                    actionUrl = o["action_url"]?.jsonPrimitive?.contentOrNull ?: "",
                    createdAt = o["created_at"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            val sessionFilesArr = bootArray("live_session_files") {
                runCatching { getJsonArray("live_session_files?select=*&order=created_at.desc&limit=120") }
                    .getOrElse { JsonArray(emptyList()) }
            }
            val liveSessionFiles = sessionFilesArr.mapNotNull { el ->
                val o = el.jsonObject
                val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val cid = o["circle_id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val uid = o["uploader_id"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.contentOrNull }
                LiveSessionFileItem(
                    id = id,
                    sessionId = o["session_id"]?.let { v -> if (v is JsonNull) null else v.jsonPrimitive.contentOrNull },
                    circleId = cid,
                    chapterNo = (o["chapter_no"]?.jsonPrimitive?.intOrNull ?: 1).coerceAtLeast(1),
                    uploaderId = uid,
                    uploaderName = uid?.let { profilesById[it]?.name } ?: "সদস্য",
                    fileName = o["file_name"]?.jsonPrimitive?.contentOrNull ?: "Session_Slide.pdf",
                    fileUrl = o["file_url"]?.jsonPrimitive?.contentOrNull ?: "",
                    fileType = o["file_type"]?.jsonPrimitive?.contentOrNull ?: "pdf",
                    createdAt = o["created_at"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            }

            val unlocksArr = bootArray("user_book_batch_unlocks") {
                runCatching { getJsonArray("user_book_batch_unlocks?select=book_id&user_id=eq.${enc(myUid)}") }
                    .getOrElse { JsonArray(emptyList()) }
            }
            val liveUnlockedBooks = unlocksArr.mapNotNull { el ->
                el.jsonObject["book_id"]?.jsonPrimitive?.contentOrNull
            }.toSet()

            LiveWorkspaceSnapshot(
                me = meProfile,
                peers = peerProfiles,
                books = liveBooks,
                circles = liveCircles,
                activeCircleId = activeCircleId,
                memberStageByUserId = stageMap,
                myChapterProgress = myProgressByCh,
                circleMemberProgress = liveCircleProgress,
                coAuthorUserIds = liveCoAuthorIds,
                pokesToday = livePokes,
                activeMuteScope = muteScope,
                polls = livePolls,
                activeDebateThreadId = activeThreadId,
                debateComments = liveDebateComments,
                messages = liveMessages,
                highlights = liveHighlights,
                bookOrders = liveOrders,
                walletHistory = liveWallet,
                sessions = liveSessions,
                supervisionDeals = liveDeals,
                appCustomization = liveAppCustom,
                gamifiedRuns = liveGamifiedRuns,
                quizDuels = liveQuizDuels,
                publicMemberChapterStages = publicMemberChapterStages.mapValues { (_, byCh) ->
                    byCh.mapValues { (_, byUid) -> byUid.toMap() }
                },
                circleDiscussions = liveDiscussions,
                facilitatorAlarms = liveAlarms,
                liveSessionFiles = liveSessionFiles,
                unlockedBookIds = liveUnlockedBooks
            )
        }
    }

    suspend fun fetchPublicAppCustomization(): Result<AppCustomizationConfig> = withContext(Dispatchers.IO) {
        runCatching {
            check(isConfigured) { "Server not configured" }
            val arr = getJsonArray("app_customization?id=eq.global&limit=1")
            val obj = arr.firstOrNull()?.jsonObject ?: error("No global customization row")
            parseAppCustomization(obj)
        }
    }

    private fun parseAppCustomization(o: JsonObject): AppCustomizationConfig = AppCustomizationConfig(
        appTitle = o["app_title"]?.jsonPrimitive?.contentOrNull ?: "SPARC Study Circle",
        appTaglineBn = o["app_tagline_bn"]?.jsonPrimitive?.contentOrNull ?: "বই পড়তে পড়তে লেখা শেখা",
        appTaglineEn = o["app_tagline_en"]?.jsonPrimitive?.contentOrNull ?: "Learning Academic Writing While Reading",
        splashQuoteBn = o["splash_quote_bn"]?.jsonPrimitive?.contentOrNull ?: "যৌথ পাঠ, গভীর চিন্তা ও একাডেমিক গবেষণার সমন্বিত প্ল্যাটফর্ম",
        splashQuoteEn = o["splash_quote_en"]?.jsonPrimitive?.contentOrNull ?: "Collaborative reading, critical inquiry & scholarly writing",
        announcementBannerBn = o["announcement_banner_bn"]?.jsonPrimitive?.contentOrNull ?: "",
        announcementBannerEn = o["announcement_banner_en"]?.jsonPrimitive?.contentOrNull ?: "",
        showAnnouncementBanner = o["show_announcement_banner"]?.jsonPrimitive?.booleanOrNull ?: true,
        bkashMerchantNumber = o["bkash_merchant_number"]?.jsonPrimitive?.contentOrNull ?: "01700-000000",
        nagadMerchantNumber = o["nagad_merchant_number"]?.jsonPrimitive?.contentOrNull ?: "01800-000000",
        rocketMerchantNumber = o["rocket_merchant_number"]?.jsonPrimitive?.contentOrNull ?: "01900-000000",
        defaultSupervisionFeeBdt = o["default_supervision_fee_bdt"]?.jsonPrimitive?.doubleOrNull ?: 300.0,
        borrowDepositBdt = o["borrow_deposit_bdt"]?.jsonPrimitive?.doubleOrNull ?: 150.0,
        minTopupBdt = o["min_topup_bdt"]?.jsonPrimitive?.doubleOrNull ?: 200.0,
        onlineGatewayEnabled = o["online_gateway_enabled"]?.jsonPrimitive?.booleanOrNull ?: false,
        paymentInstructionsBn = o["payment_instructions_bn"]?.jsonPrimitive?.contentOrNull
            ?: "উপরের নম্বরে সেন্ড মানি / পেমেন্ট করে নিচের ঘরে প্রেরকের নম্বর ও TrxID জমা দিন।",
        paymentInstructionsEn = o["payment_instructions_en"]?.jsonPrimitive?.contentOrNull
            ?: "Send money to the number above, then submit your sender phone number and TrxID below.",
        customJitsiServerUrl = o["custom_jitsi_server_url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
            ?: "https://meet.jit.si",
        aiCoachEnabled = o["ai_coach_enabled"]?.jsonPrimitive?.booleanOrNull ?: true
    )

    private fun parseProfile(o: JsonObject): UserProfile {
        val roleStr = o["role"]?.jsonPrimitive?.contentOrNull ?: "member"
        return UserProfile(
            id = o["id"]?.jsonPrimitive?.content ?: "",
            name = o["name"]?.jsonPrimitive?.content ?: "Researcher",
            department = o["department"]?.jsonPrimitive?.content ?: "General",
            researchInterests = o["research_interests"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
            skills = o["skills"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
            role = runCatching { UserRole.valueOf(roleStr.uppercase()) }.getOrDefault(UserRole.MEMBER),
            rating = o["rating"]?.jsonPrimitive?.doubleOrNull ?: 5.0,
            gamificationPoints = o["gamification_points"]?.jsonPrimitive?.intOrNull ?: 0,
            readingStreakDays = o["reading_streak_days"]?.jsonPrimitive?.intOrNull ?: 0,
            referralCode = o["referral_code"]?.jsonPrimitive?.content ?: "",
            walletBalanceBdt = o["wallet_balance"]?.jsonPrimitive?.doubleOrNull ?: 0.0,
            earnedBadges = o["earned_badges"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
            avatarUrl = o["avatar_url"]?.jsonPrimitive?.contentOrNull ?: "",
            institution = o["institution"]?.jsonPrimitive?.contentOrNull ?: "",
            bio = o["bio"]?.jsonPrimitive?.contentOrNull ?: "",
            dailyReadingGoalMinutes = o["daily_reading_goal_minutes"]?.jsonPrimitive?.intOrNull ?: 30
        )
    }

    private fun parseProgressStage(raw: String?): ProgressStage = when (raw) {
        "Reading Started" -> ProgressStage.READING_STARTED
        "Reading in Progress" -> ProgressStage.READING_IN_PROGRESS
        "Reading Completed" -> ProgressStage.READING_COMPLETED
        "Exercises Submitted" -> ProgressStage.EXERCISES_SUBMITTED
        "Learning Verified" -> ProgressStage.LEARNING_VERIFIED
        else -> ProgressStage.NOT_STARTED
    }

    // ------------------------------------------------------------------------
    // Live Write Operations & Atomic Server RPC Calls
    // ------------------------------------------------------------------------
    suspend fun saveAppCustomizationRemote(config: AppCustomizationConfig): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser) { "Not authenticated" }
            postRpc(
                "upsert_app_customization_rpc",
                buildJsonObject {
                    put("p_app_title", config.appTitle.trim())
                    put("p_app_tagline_bn", config.appTaglineBn.trim())
                    put("p_app_tagline_en", config.appTaglineEn.trim())
                    put("p_splash_quote_bn", config.splashQuoteBn.trim())
                    put("p_splash_quote_en", config.splashQuoteEn.trim())
                    put("p_announcement_bn", config.announcementBannerBn.trim())
                    put("p_announcement_en", config.announcementBannerEn.trim())
                    put("p_show_announcement", config.showAnnouncementBanner)
                    put("p_bkash_number", config.bkashMerchantNumber.trim())
                    put("p_nagad_number", config.nagadMerchantNumber.trim())
                    put("p_rocket_number", config.rocketMerchantNumber.trim())
                    put("p_supervision_fee_bdt", config.defaultSupervisionFeeBdt)
                    put("p_borrow_deposit_bdt", config.borrowDepositBdt)
                    put("p_min_topup_bdt", config.minTopupBdt)
                    put("p_online_gateway_enabled", config.onlineGatewayEnabled)
                    put("p_payment_instructions_bn", config.paymentInstructionsBn.trim())
                    put("p_payment_instructions_en", config.paymentInstructionsEn.trim())
                }
            )
            Unit
        }
    }

    suspend fun updateMyProfileRemote(
        name: String,
        department: String,
        interests: List<String>,
        skills: List<String>,
        referralCode: String,
        avatarUrl: String? = null,
        institution: String? = null,
        bio: String? = null,
        dailyReadingGoalMinutes: Int? = null
    ): Result<Boolean> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser) { "Not authenticated" }
            val uid = currentSession!!.userId
            patchTable(
                "profiles?id=eq.${enc(uid)}",
                buildJsonObject {
                    put("name", name.trim())
                    put("department", department.trim())
                    put("research_interests", JsonArray(interests.map { JsonPrimitive(it) }))
                    put("skills", JsonArray(skills.map { JsonPrimitive(it) }))
                    if (avatarUrl != null) put("avatar_url", avatarUrl.trim())
                    if (institution != null) put("institution", institution.trim())
                    if (bio != null) put("bio", bio.trim())
                    if (dailyReadingGoalMinutes != null) put("daily_reading_goal_minutes", dailyReadingGoalMinutes)
                }
            )
            if (referralCode.isNotBlank()) {
                val res = postRpc(
                    "apply_referral_bonus",
                    buildJsonObject {
                        put("p_new_user_id", uid)
                        put("p_referral_code", referralCode.trim())
                    }
                )
                (res as? JsonPrimitive)?.booleanOrNull ?: false
            } else false
        }
    }

    suspend fun upsertChapterCurriculumRemote(
        bookId: String,
        chapterNo: Int,
        title: String,
        typeCode: String,
        totalPages: Int,
        flashNotes: List<String>,
        learningOutcomes: List<String>,
        writingPrompt: String,
        minWords: Int,
        maxWords: Int
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            val res = postRpc(
                "upsert_chapter_curriculum_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_chapter_no", chapterNo)
                    put("p_title", title.trim())
                    put("p_type", typeCode.lowercase())
                    put("p_total_pages", totalPages)
                    put("p_flash_notes", JsonArray(flashNotes.map { JsonPrimitive(it) }))
                    put("p_learning_outcomes", JsonArray(learningOutcomes.map { JsonPrimitive(it) }))
                    put("p_writing_prompt", writingPrompt.trim())
                    put("p_min_words", minWords)
                    put("p_max_words", maxWords)
                }
            ).jsonObject
            res["chapter_id"]?.jsonPrimitive?.content ?: ""
        }
    }

    suspend fun upsertChapterQuestionRemote(
        bookId: String,
        chapterNo: Int,
        isAutoScored: Boolean,
        sectionCode: String,
        promptBn: String,
        options: List<String>,
        correctAnswer: String,
        explanationBn: String,
        modelPoints: List<String>,
        bookPageRef: String = "",
        promptEn: String = ""
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            val res = postRpc(
                "upsert_chapter_question_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_chapter_no", chapterNo)
                    put("p_is_auto_scored", isAutoScored)
                    put("p_section_code", sectionCode)
                    put("p_prompt_bn", promptBn.trim())
                    put("p_options", JsonArray(options.map { JsonPrimitive(it) }))
                    put("p_correct_answer", correctAnswer.trim())
                    put("p_explanation_bn", explanationBn.trim())
                    put("p_model_points", JsonArray(modelPoints.map { JsonPrimitive(it) }))
                    put("p_book_page_ref", bookPageRef.trim())
                    put("p_prompt_en", promptEn.trim())
                }
            ).jsonObject
            res["question_id"]?.jsonPrimitive?.content ?: ""
        }
    }

    suspend fun sendInviteMessageRemote(receiverId: String, body: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(receiverId))
            val uid = currentSession!!.userId
            postOrUpsertTable(
                "member_messages",
                buildJsonObject {
                    put("sender_id", uid)
                    put("receiver_id", receiverId)
                    put("body", body.trim())
                }
            )
        }
    }

    suspend fun createCircleRemote(
        name: String,
        bookId: String,
        minMembers: Int,
        maxMembers: Int = 25,
        isPrivate: Boolean = false,
        inviteCode: String? = null,
        scheduleLabel: String = "শুক্রবার রাত ৮:৩০",
        meetingUrl: String = "https://meet.jit.si/SPARC_Circle_Live",
        rules: String = ""
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            val res = postRpc(
                "create_custom_circle_rpc",
                buildJsonObject {
                    put("p_name", name.trim())
                    put("p_book_id", bookId)
                    put("p_min_members", minMembers)
                    put("p_max_members", maxMembers)
                    put("p_is_private", isPrivate)
                    if (!inviteCode.isNullOrBlank()) put("p_invite_code", inviteCode.trim())
                    put("p_schedule_label", scheduleLabel.trim())
                    put("p_meeting_url", meetingUrl.trim())
                    put("p_rules", rules.trim())
                }
            ).jsonObject
            res["circle_id"]?.jsonPrimitive?.content ?: ""
        }
    }

    suspend fun updateCircleCustomizationRemote(
        circleId: String,
        name: String,
        minMembers: Int,
        maxMembers: Int,
        isPrivate: Boolean,
        inviteCode: String?,
        scheduleLabel: String,
        meetingUrl: String,
        rules: String,
        currentChapter: Int
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            postRpc(
                "update_circle_customization_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_name", name.trim())
                    put("p_min_members", minMembers)
                    put("p_max_members", maxMembers)
                    put("p_is_private", isPrivate)
                    if (!inviteCode.isNullOrBlank()) put("p_invite_code", inviteCode.trim())
                    put("p_schedule_label", scheduleLabel.trim())
                    put("p_meeting_url", meetingUrl.trim())
                    put("p_rules", rules.trim())
                    put("p_current_chapter", currentChapter)
                }
            )
            Unit
        }
    }

    suspend fun joinCircleRemote(circleId: String, inviteCode: String? = null): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            postRpc(
                "join_circle_with_code_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    if (!inviteCode.isNullOrBlank()) put("p_invite_code", inviteCode.trim())
                }
            )
            Unit
        }
    }

    suspend fun voteSupervisorRemote(circleId: String, candidateId: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId) && isUuid(candidateId))
            val uid = currentSession!!.userId
            postOrUpsertTable(
                table = "supervisor_votes",
                bodyObj = buildJsonObject {
                    put("circle_id", circleId)
                    put("voter_id", uid)
                    put("candidate_id", candidateId)
                },
                mergeDuplicates = true,
                onConflict = "circle_id,voter_id"
            )
        }
    }

    suspend fun sendPokeRemote(
        circleId: String,
        chapterNo: Int,
        receiverId: String,
        presetMessage: String
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId) && isUuid(receiverId))
            val res = postRpc(
                "send_poke",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_chapter_no", chapterNo)
                    put("p_receiver_id", receiverId)
                    put("p_preset_message", presetMessage)
                }
            ).jsonObject
            res["delivery_mode"]?.jsonPrimitive?.contentOrNull ?: "instant"
        }
    }

    suspend fun replyPokeRemote(pokeId: String, quickReply: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(pokeId))
            patchTable(
                "pokes?id=eq.${enc(pokeId)}",
                buildJsonObject {
                    put("quick_reply", quickReply)
                    put("replied_at", java.time.Instant.now().toString())
                }
            )
        }
    }

    suspend fun setPokeMuteRemote(circleId: String, scope: MuteScope?, chapterNo: Int = 1): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            val uid = currentSession!!.userId
            if (scope == null) {
                deleteTable("poke_mute_settings?user_id=eq.${enc(uid)}&circle_id=eq.${enc(circleId)}")
            } else {
                val scopeCode = when (scope) {
                    MuteScope.HOURS_24 -> "24h"
                    MuteScope.DAYS_7 -> "7d"
                    MuteScope.ENTIRE_CHAPTER -> "chapter"
                }
                val until = when (scope) {
                    MuteScope.HOURS_24 -> java.time.Instant.now().plusSeconds(86400).toString()
                    MuteScope.DAYS_7 -> java.time.Instant.now().plusSeconds(86400 * 7).toString()
                    MuteScope.ENTIRE_CHAPTER -> null
                }
                postOrUpsertTable(
                    table = "poke_mute_settings",
                    bodyObj = buildJsonObject {
                        put("user_id", uid)
                        put("circle_id", circleId)
                        put("mute_scope", scopeCode)
                        put("chapter_no", chapterNo)
                        if (until != null) put("muted_until", until)
                    },
                    mergeDuplicates = true,
                    onConflict = "user_id,circle_id"
                )
            }
        }
    }

    suspend fun votePollRemote(pollId: String, optionIndex: Int): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(pollId))
            val uid = currentSession!!.userId
            postOrUpsertTable(
                table = "chapter_poll_votes",
                bodyObj = buildJsonObject {
                    put("poll_id", pollId)
                    put("user_id", uid)
                    put("option_index", optionIndex)
                },
                mergeDuplicates = true,
                onConflict = "poll_id,user_id"
            )
        }
    }

    suspend fun postDebateCommentRemote(threadId: String, stance: String, body: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(threadId))
            val uid = currentSession!!.userId
            val dbStance = when {
                stance.lowercase().contains("counter") -> "counter"
                stance.lowercase().contains("synth") -> "synthesis"
                else -> "support"
            }
            postOrUpsertTable(
                table = "debate_comments",
                bodyObj = buildJsonObject {
                    put("thread_id", threadId)
                    put("author_id", uid)
                    put("stance", dbStance)
                    put("body", body.trim())
                }
            )
        }
    }

    suspend fun saveHighlightAndLogReadingRemote(
        bookId: String,
        chapterId: String,
        pageNo: Int,
        selectedText: String,
        note: String,
        isUnderline: Boolean,
        visibility: HighlightVisibility
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId) && isUuid(chapterId))
            val uid = currentSession!!.userId
            val visCode = when (visibility) {
                HighlightVisibility.GROUP -> "group"
                HighlightVisibility.SUPERVISOR -> "supervisor"
                HighlightVisibility.PRIVATE -> "private"
            }
            postOrUpsertTable(
                table = "reading_highlights",
                bodyObj = buildJsonObject {
                    put("user_id", uid)
                    put("book_id", bookId)
                    put("chapter_id", chapterId)
                    put("page_no", pageNo.coerceAtLeast(1))
                    put("highlighted_text", selectedText.trim())
                    put("note_text", note.trim())
                    put("style", if (isUnderline) "underline" else "highlight")
                    put("visibility", visCode)
                }
            )
            // Log daily reading to trigger trg_update_reading_streak on PostgreSQL
            postOrUpsertTable(
                table = "reading_logs",
                bodyObj = buildJsonObject {
                    put("user_id", uid)
                    put("book_id", bookId)
                    put("chapter_id", chapterId)
                    put("read_date", java.time.LocalDate.now().toString())
                    put("pages_read", 2)
                    put("minutes_spent", 15)
                },
                mergeDuplicates = true,
                onConflict = "user_id,chapter_id,read_date"
            )
        }
    }

    suspend fun upsertChapterStageRemote(
        circleId: String,
        chapterId: String,
        chapterNo: Int,
        statusLabel: String,
        dailyPages: Int? = null,
        targetDays: Int? = null,
        completedSections: Set<String>? = null
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId) && isUuid(chapterId))
            val uid = currentSession!!.userId
            postOrUpsertTable(
                table = "chapter_progress",
                bodyObj = buildJsonObject {
                    put("circle_id", circleId)
                    put("user_id", uid)
                    put("chapter_id", chapterId)
                    put("chapter_no", chapterNo)
                    put("status", statusLabel)
                    if (dailyPages != null) put("daily_target_pages", dailyPages)
                    if (targetDays != null) put("target_days", targetDays)
                    if (completedSections != null) {
                        put("completed_sections", JsonArray(completedSections.map { JsonPrimitive(it) }))
                    }
                    if (statusLabel == "Reading Completed") {
                        put("reading_completed_at", java.time.Instant.now().toString())
                    }
                },
                mergeDuplicates = true,
                onConflict = "circle_id,user_id,chapter_no"
            )
            val arr = getJsonArray("chapter_progress?circle_id=eq.${enc(circleId)}&user_id=eq.${enc(uid)}&chapter_no=eq.$chapterNo")
            arr.firstOrNull()?.jsonObject?.get("id")?.jsonPrimitive?.content ?: ""
        }
    }

    suspend fun submitExercisesRemote(
        progressId: String,
        answers: Map<String, String>,
        isReattempt: Boolean = false
    ): Result<Int> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(progressId))
            val payloadArray = buildJsonArray {
                answers.forEach { (qId, ans) ->
                    if (isUuid(qId)) {
                        add(buildJsonObject {
                            put("question_id", qId)
                            put("answer", ans)
                        })
                    }
                }
            }
            val res = postRpc(
                "submit_chapter_exercises",
                buildJsonObject {
                    put("p_progress_id", progressId)
                    put("p_answers", payloadArray)
                    put("p_is_reattempt", isReattempt)
                }
            ).jsonObject
            res["auto_score"]?.jsonPrimitive?.intOrNull ?: 0
        }
    }

    suspend fun saveSingleQuestionAnswerRemote(
        circleId: String?,
        chapterId: String,
        questionId: String,
        answer: String
    ): Result<String?> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(questionId))
            val res = postRpc(
                "save_single_question_answer_rpc",
                buildJsonObject {
                    if (!circleId.isNullOrBlank() && isUuid(circleId)) {
                        put("p_circle_id", circleId)
                    } else {
                        put("p_circle_id", JsonNull)
                    }
                    if (isUuid(chapterId)) {
                        put("p_chapter_id", chapterId)
                    } else {
                        put("p_chapter_id", JsonNull)
                    }
                    put("p_question_id", questionId)
                    put("p_answer", answer)
                }
            ).jsonObject
            res["progress_id"]?.jsonPrimitive?.contentOrNull
        }
    }

    suspend fun updateSelfRatingsRemote(progressId: String, ratings: List<Int>): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(progressId))
            patchTable(
                "chapter_progress?id=eq.${enc(progressId)}",
                buildJsonObject {
                    put("self_ratings", JsonArray(ratings.map { JsonPrimitive(it) }))
                }
            )
        }
    }

    suspend fun submitWritingTaskRemote(
        circleId: String,
        chapterNo: Int,
        content: String,
        language: String,
        submissionUrl: String = ""
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            val res = postRpc(
                "submit_writing_task_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_chapter_no", chapterNo)
                    put("p_content", content)
                    put("p_language", language)
                    if (submissionUrl.isNotBlank()) {
                        put("p_submission_url", submissionUrl.trim())
                    }
                }
            ).jsonObject
            res["status"]?.jsonPrimitive?.contentOrNull ?: "Exercises Submitted"
        }
    }

    suspend fun uploadSessionSlideRemote(sessionId: String, fileName: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(sessionId))
            patchTable(
                "online_sessions?id=eq.${enc(sessionId)}",
                buildJsonObject {
                    put("slide_upload_url", "https://storage.sparc.org.bd/slides/$fileName")
                    put("slide_uploaded_at", java.time.Instant.now().toString())
                }
            )
        }
    }

    suspend fun topUpWalletRemote(
        method: PaymentMethod,
        amountBdt: Double,
        manualTrxId: String,
        paymentPhone: String = "",
        channel: String = "bKash"
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            val methodCode = when (method) {
                PaymentMethod.MANUAL_TRX -> "manual_trx"
                PaymentMethod.BKASH_PGW -> "bkash_pgw"
                PaymentMethod.SSLCOMMERZ -> "sslcommerz"
            }
            postRpc(
                "topup_wallet_rpc",
                buildJsonObject {
                    put("p_method", methodCode)
                    put("p_amount_bdt", amountBdt)
                    if (method == PaymentMethod.MANUAL_TRX) {
                        put("p_manual_trx_id", manualTrxId.trim())
                        if (paymentPhone.isNotBlank()) put("p_payment_phone", paymentPhone.trim())
                        if (channel.isNotBlank()) put("p_channel", channel.trim())
                    }
                }
            ).jsonObject
        }
    }

    suspend fun placeBookOrderRemote(
        bookId: String,
        mode: String,
        address: String,
        phone: String,
        paymentOption: String = "wallet",
        directTrxId: String = ""
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            postRpc(
                "place_book_order_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_order_mode", mode.lowercase())
                    put("p_address", address.trim())
                    put("p_phone", phone.trim())
                    put("p_payment_option", paymentOption.lowercase())
                    if (directTrxId.isNotBlank()) {
                        put("p_direct_trx_id", directTrxId.trim())
                    }
                }
            ).jsonObject
        }
    }

    suspend fun paySupervisionRemote(groupId: String): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(groupId))
            postRpc(
                "pay_supervision_rpc",
                buildJsonObject { put("p_group_id", groupId) }
            ).jsonObject
        }
    }

    // ------------------------------------------------------------------------
    // Supabase Storage Binary Upload & Cloud PDF / Audio Media RPCs
    // ------------------------------------------------------------------------
    suspend fun uploadBytesToSupabaseStorage(
        bucket: String,
        objectPath: String,
        bytes: ByteArray,
        contentType: String
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser) { "Please sign in first to upload to Server Storage" }
            val cleanBase = activeSupabaseUrl.trimEnd('/')
            val uploadUrl = "$cleanBase/storage/v1/object/$bucket/$objectPath"
            val body = bytes.toRequestBody(contentType.toMediaType())

            val (code, raw) = executeAuthed { token ->
                Request.Builder()
                    .url(uploadUrl)
                    .addHeader("apikey", activeAnonKey)
                    .addHeader("Authorization", "Bearer $token")
                    .addHeader("x-upsert", "true")
                    .post(body)
                    .build()
            }
            if (code !in 200..299) {
                val errMsg = runCatching {
                    json.parseToJsonElement(raw).jsonObject["message"]?.jsonPrimitive?.contentOrNull
                }.getOrNull() ?: "Storage upload HTTP $code"
                error(errMsg)
            }
            "$cleanBase/storage/v1/object/public/$bucket/$objectPath"
        }
    }

    suspend fun attachMediaToBookRemote(
        bookId: String,
        chapterNo: Int,
        pdfUrl: String?,
        audioUrl: String?
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            postRpc(
                "attach_book_and_audio_media_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_chapter_no", chapterNo)
                    if (!pdfUrl.isNullOrBlank()) put("p_pdf_url", pdfUrl)
                    if (!audioUrl.isNullOrBlank()) put("p_audio_url", audioUrl)
                }
            )
            Unit
        }
    }

    suspend fun publishNewBookWithMediaRemote(
        title: String,
        author: String,
        priceBdt: Double,
        pdfUrl: String,
        audioUrl: String?,
        sourceAttribution: String = "",
        permissionDeclared: Boolean = true
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            val res = postRpc(
                "publish_new_book_with_media_rpc",
                buildJsonObject {
                    put("p_title", title.trim())
                    put("p_author", author.trim())
                    put("p_price_bdt", priceBdt)
                    put("p_pdf_url", pdfUrl)
                    if (!audioUrl.isNullOrBlank()) put("p_audio_url", audioUrl)
                    put("p_source_attribution", sourceAttribution.trim())
                    put("p_permission_declared", permissionDeclared)
                }
            ).jsonObject
            res["book_id"]?.jsonPrimitive?.content ?: ""
        }
    }

    suspend fun importExerciseTemplateRemote(
        bookId: String,
        parsed: org.sparc.studycircle.core.domain.ParsedExerciseTemplate,
        replaceQuestions: Boolean = false
    ): Result<Int> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            val qJson = buildJsonArray {
                parsed.questions.forEach { q ->
                    add(
                        buildJsonObject {
                            put("is_auto_scored", q.isAutoScored)
                            put("section_code", q.sectionCode)
                            put("prompt_bn", q.promptBn)
                            if (q.promptEn.isNotBlank()) put("prompt_en", q.promptEn)
                            if (q.bookPageRef.isNotBlank()) put("book_page_ref", q.bookPageRef)
                            put("options", JsonArray(q.options.map { JsonPrimitive(it) }))
                            put("correct_answer", q.correctAnswer)
                            put("explanation_bn", q.explanationBn)
                            put("model_points", JsonArray(q.modelPoints.map { JsonPrimitive(it) }))
                        }
                    )
                }
            }
            val res = postRpc(
                "import_exercise_template_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_chapter_no", parsed.chapterNo)
                    put("p_title", parsed.chapterTitle)
                    put("p_type", parsed.chapterType.name.lowercase())
                    put("p_total_pages", parsed.totalPages)
                    put("p_flash_notes", JsonArray(parsed.flashNotes.map { JsonPrimitive(it) }))
                    put("p_learning_outcomes", JsonArray(parsed.learningOutcomes.map { JsonPrimitive(it) }))
                    put("p_writing_prompt", parsed.writingPrompt)
                    put("p_min_words", parsed.minWords)
                    put("p_max_words", parsed.maxWords)
                    put("p_questions", qJson)
                    put("p_replace_questions", replaceQuestions)
                }
            ).jsonObject
            res["imported_questions"]?.jsonPrimitive?.intOrNull ?: parsed.questions.size
        }
    }

    suspend fun downloadCloudFileToCache(
        remoteUrl: String,
        targetFile: java.io.File
    ): Result<java.io.File> = withContext(Dispatchers.IO) {
        runCatching {
            if (targetFile.exists() && targetFile.length() > 1024L) {
                return@runCatching targetFile
            }
            targetFile.parentFile?.mkdirs()
            val req = Request.Builder().url(remoteUrl).get().build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) error("Download HTTP ${resp.code}")
                val stream = resp.body?.byteStream() ?: error("Empty response stream")
                val tmpFile = java.io.File(targetFile.parentFile, "${targetFile.name}.part")
                stream.use { input ->
                    java.io.FileOutputStream(tmpFile).use { output ->
                        input.copyTo(output)
                    }
                }
                tmpFile.renameTo(targetFile)
                targetFile
            }
        }
    }

    // ------------------------------------------------------------------------
    // AI Writing Coach (Direct Gemini 2.5 Flash Vault Key OR Supabase Edge Fn)
    // ------------------------------------------------------------------------
    suspend fun requestAiWritingFeedback(
        chapterNo: Int,
        prompt: String,
        content: String,
        minWords: Int,
        maxWords: Int,
        language: String = "bn"
    ): Result<AiWritingFeedback> = withContext(Dispatchers.IO) {
        runCatching {
            val words = content.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
            val wordCount = words.size

            check(isConfigured) { "Server not configured" }
            val payload = buildJsonObject {
                put("chapter_no", chapterNo)
                put("prompt", prompt)
                put("content", content)
                put("language", language)
                put("min_words", minWords)
                put("max_words", maxWords)
            }.toString()

            val (code, raw) = executeAuthed { token ->
                Request.Builder()
                    .url("${activeSupabaseUrl.trimEnd('/')}/functions/v1/ai-writing-assistant")
                    .addHeader("apikey", activeAnonKey)
                    .addHeader("Authorization", "Bearer $token")
                    .post(payload.toRequestBody(jsonMedia))
                    .build()
            }
            if (code !in 200..299) error("Edge function HTTP $code")
            val obj: JsonObject = json.parseToJsonElement(raw.ifBlank { "{}" }).jsonObject
            AiWritingFeedback(
                wordCount = obj["word_count"]?.jsonPrimitive?.intOrNull ?: wordCount,
                academicToneScore = obj["academic_tone_score"]?.jsonPrimitive?.intOrNull ?: 82,
                toneFeedback = obj["tone_feedback"]?.jsonPrimitive?.contentOrNull ?: "",
                grammarSuggestions = obj["grammar_feedback"]?.jsonArray
                    ?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                structureSuggestions = obj["structure_feedback"]?.jsonArray
                    ?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
            )
        }
    }

    // ------------------------------------------------------------------------
    // v3.8 Two-Tier Role System, Mentor Grading, Peer Buddy & Admin RPCs
    // ------------------------------------------------------------------------
    suspend fun voteCircleLeadRemote(circleId: String, candidateId: String): Result<String?> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId) && isUuid(candidateId))
            val res = postRpc(
                "vote_circle_lead_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_candidate_id", candidateId)
                }
            ).jsonObject
            res["circle_lead_id"]?.jsonPrimitive?.contentOrNull
        }
    }

    suspend fun assignSessionPresenterRemote(sessionId: String, presenterUserId: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(sessionId) && isUuid(presenterUserId))
            postRpc(
                "assign_session_presenter_rpc",
                buildJsonObject {
                    put("p_session_id", sessionId)
                    put("p_presenter_user_id", presenterUserId)
                }
            )
            Unit
        }
    }

    suspend fun mentorEvaluateAndSupportRemote(
        circleId: String,
        targetUserId: String,
        chapterNo: Int,
        supervisorScore: Int? = null,
        openScores: Map<String, Int>? = null,
        peerBuddyId: String? = null,
        extendDays: Int = 0,
        supervisorOverride: Boolean? = null,
        approveWriting: Boolean? = null
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId) && isUuid(targetUserId))
            postRpc(
                "mentor_evaluate_and_support_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_target_user_id", targetUserId)
                    put("p_chapter_no", chapterNo)
                    if (supervisorScore != null) put("p_supervisor_score", supervisorScore)
                    if (openScores != null) {
                        put("p_open_scores", buildJsonObject {
                            openScores.forEach { (k, v) -> put(k, v) }
                        })
                    }
                    if (!peerBuddyId.isNullOrBlank() && isUuid(peerBuddyId)) {
                        put("p_peer_buddy_id", peerBuddyId)
                    }
                    if (extendDays > 0) put("p_extend_days", extendDays)
                    if (supervisorOverride != null) put("p_supervisor_override", supervisorOverride)
                    if (approveWriting != null) put("p_approve_writing", approveWriting)
                }
            ).jsonObject
        }
    }

    suspend fun adminManageRolesAndOrdersRemote(
        targetUserId: String? = null,
        newRole: UserRole? = null,
        circleId: String? = null,
        mentorId: String? = null,
        minMembers: Int? = null,
        bookOrderId: String? = null,
        bookOrderStatus: String? = null,
        walletTxId: String? = null,
        walletTxStatus: String? = null
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            postRpc(
                "admin_manage_roles_and_orders_rpc",
                buildJsonObject {
                    if (!targetUserId.isNullOrBlank() && isUuid(targetUserId)) put("p_target_user_id", targetUserId)
                    if (newRole != null) put("p_new_role", newRole.name.lowercase())
                    if (!circleId.isNullOrBlank() && isUuid(circleId)) put("p_circle_id", circleId)
                    if (!mentorId.isNullOrBlank() && isUuid(mentorId)) put("p_mentor_id", mentorId)
                    if (minMembers != null) put("p_min_members", minMembers)
                    if (!bookOrderId.isNullOrBlank() && isUuid(bookOrderId)) put("p_book_order_id", bookOrderId)
                    if (!bookOrderStatus.isNullOrBlank()) put("p_book_order_status", bookOrderStatus.lowercase())
                    if (!walletTxId.isNullOrBlank() && isUuid(walletTxId)) put("p_wallet_tx_id", walletTxId)
                    if (!walletTxStatus.isNullOrBlank()) put("p_wallet_tx_status", walletTxStatus.lowercase())
                }
            )
            Unit
        }
    }

    suspend fun switchMyRolePreviewRemote(role: UserRole): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            postRpc(
                "switch_my_role_preview_rpc",
                buildJsonObject {
                    put("p_role", role.name.lowercase())
                }
            )
            Unit
        }
    }

    suspend fun requestPasswordResetRemote(email: String, contactNote: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(isConfigured) { "Server not configured" }
            val url = "${activeSupabaseUrl.trimEnd('/')}/rest/v1/rpc/request_password_reset_rpc"
            val body = buildJsonObject {
                put("p_email", email.trim())
                put("p_contact_note", contactNote.trim())
            }
            val req = Request.Builder()
                .url(url)
                .addHeader("apikey", activeAnonKey)
                .addHeader("Authorization", "Bearer $activeAnonKey")
                .post(body.toString().toRequestBody(jsonMedia))
                .build()
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    val raw = resp.body?.string().orEmpty()
                    val msg = runCatching {
                        json.parseToJsonElement(raw).jsonObject["message"]?.jsonPrimitive?.contentOrNull
                    }.getOrNull() ?: "HTTP ${resp.code}"
                    error(msg)
                }
            }
            // Best-effort standard recover endpoint trigger if SMTP is configured
            runCatching {
                val recReq = Request.Builder()
                    .url("${activeSupabaseUrl.trimEnd('/')}/auth/v1/recover")
                    .addHeader("apikey", activeAnonKey)
                    .post(buildJsonObject { put("email", email.trim()) }.toString().toRequestBody(jsonMedia))
                    .build()
                http.newCall(recReq).execute().close()
            }
            Unit
        }
    }

    suspend fun changeMyPasswordRemote(newPassword: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser) { "Not signed in to live server" }
            val payload = buildJsonObject {
                put("action", "change_my_password")
                put("new_password", newPassword)
            }.toString()
            val (code, raw) = executeAuthed { token ->
                Request.Builder()
                    .url("${activeSupabaseUrl.trimEnd('/')}/functions/v1/auth-register")
                    .addHeader("apikey", activeAnonKey)
                    .addHeader("Authorization", "Bearer $token")
                    .post(payload.toRequestBody(jsonMedia))
                    .build()
            }
            if (code !in 200..299) {
                val errMsg = runCatching {
                    json.parseToJsonElement(raw).jsonObject["error"]?.jsonPrimitive?.contentOrNull
                }.getOrNull() ?: "HTTP $code"
                error(errMsg)
            }
            Unit
        }
    }

    suspend fun deleteMyAccountRemote(): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            postRpc("delete_my_account_rpc", buildJsonObject {})
            Unit
        }
    }

    suspend fun redeemScholarshipCouponRemote(code: String): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            postRpc(
                "redeem_scholarship_coupon_rpc",
                buildJsonObject { put("p_code", code.trim().uppercase()) }
            ).jsonObject
        }
    }

    suspend fun issueOrGetCertificateRemote(
        circleId: String? = null,
        bookId: String? = null,
        title: String? = null
    ): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            val obj = postRpc(
                "issue_or_get_certificate_rpc",
                buildJsonObject {
                    if (!circleId.isNullOrBlank() && isUuid(circleId)) put("p_circle_id", circleId)
                    if (!bookId.isNullOrBlank() && isUuid(bookId)) put("p_book_id", bookId)
                    if (!title.isNullOrBlank()) put("p_title", title.trim())
                }
            ).jsonObject
            obj["certificate_code"]?.jsonPrimitive?.contentOrNull ?: ""
        }
    }

    suspend fun upsertChapterTextAndSyncRemote(
        bookId: String,
        chapterNo: Int,
        title: String? = null,
        contentMode: String = "text",
        fullTextContent: String,
        audioUrl: String? = null,
        audioDurationSeconds: Int? = null,
        wordTimestamps: List<WordTimestampCue> = emptyList()
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            postRpc(
                "upsert_chapter_text_and_sync_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_chapter_no", chapterNo.coerceAtLeast(1))
                    if (!title.isNullOrBlank()) put("p_title", title.trim())
                    put("p_content_mode", contentMode)
                    put("p_full_text_content", fullTextContent)
                    if (!audioUrl.isNullOrBlank()) put("p_audio_url", audioUrl)
                    if (audioDurationSeconds != null && audioDurationSeconds > 0) {
                        put("p_audio_duration_seconds", audioDurationSeconds)
                    }
                    put(
                        "p_word_timestamps",
                        buildJsonArray {
                            wordTimestamps.forEach { c ->
                                add(
                                    buildJsonObject {
                                        put("w", c.w)
                                        put("s", c.s)
                                        put("e", c.e)
                                        put("p", c.p)
                                    }
                                )
                            }
                        }
                    )
                }
            )
            Unit
        }
    }

    suspend fun checkSingleQuestionInstantRemote(
        questionId: String,
        answer: String
    ): Result<InstantQuestionCheckOutcome> = withContext(Dispatchers.IO) {
        runCatching {
            check(isConfigured && isUuid(questionId))
            val obj = postRpc(
                "check_single_question_instant_rpc",
                buildJsonObject {
                    put("p_question_id", questionId)
                    put("p_answer", answer)
                }
            ).jsonObject
            InstantQuestionCheckOutcome(
                locked = obj["locked"]?.jsonPrimitive?.booleanOrNull ?: false,
                isAutoScored = obj["is_auto_scored"]?.jsonPrimitive?.booleanOrNull ?: true,
                isCorrect = obj["is_correct"]?.jsonPrimitive?.booleanOrNull ?: false,
                awardedMarks = obj["awarded_marks"]?.let { el ->
                    if (el is JsonNull) null else el.jsonPrimitive.intOrNull
                },
                maxMarks = obj["max_marks"]?.jsonPrimitive?.intOrNull ?: 1,
                correctAnswer = obj["correct_answer"]?.jsonPrimitive?.contentOrNull ?: "",
                explanationBn = obj["explanation_bn"]?.jsonPrimitive?.contentOrNull ?: "",
                explanationEn = obj["explanation_en"]?.jsonPrimitive?.contentOrNull ?: "",
                modelPoints = obj["model_points"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
            )
        }
    }

    suspend fun setChapterQuizSettingsRemote(
        chapterId: String,
        quizMode: QuizReleaseMode,
        answerKeyPublished: Boolean,
        answerPublishAtIso: String? = null,
        timeLimitMinutes: Int = 0,
        shuffleOptions: Boolean = false,
        arcadeEnabled: Boolean = true
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(chapterId))
            postRpc(
                "set_chapter_quiz_settings_rpc",
                buildJsonObject {
                    put("p_chapter_id", chapterId)
                    put("p_quiz_mode", quizMode.sqlValue)
                    put("p_answer_key_published", answerKeyPublished)
                    if (!answerPublishAtIso.isNullOrBlank()) {
                        put("p_answer_publish_at", answerPublishAtIso.trim())
                    } else {
                        put("p_answer_publish_at", JsonNull)
                    }
                    put("p_time_limit_minutes", timeLimitMinutes.coerceAtLeast(0))
                    put("p_shuffle_options", shuffleOptions)
                    put("p_arcade_enabled", arcadeEnabled)
                }
            )
            Unit
        }
    }

    suspend fun fetchArcadePracticeDeckRemote(chapterId: String): Result<ArcadePracticeDeck> = withContext(Dispatchers.IO) {
        runCatching {
            check(isConfigured && isUuid(chapterId))
            val obj = postRpc(
                "get_arcade_practice_deck_rpc",
                buildJsonObject { put("p_chapter_id", chapterId) }
            ).jsonObject
            val qs = obj["questions"]?.jsonArray?.mapNotNull { el ->
                val o = el.jsonObject
                val qid = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                ArcadePracticeQuestion(
                    id = qid,
                    questionNo = o["question_no"]?.jsonPrimitive?.intOrNull ?: 1,
                    sectionCode = o["section_code"]?.jsonPrimitive?.contentOrNull ?: "A",
                    category = o["category"]?.jsonPrimitive?.contentOrNull?.lowercase() ?: "mcq",
                    maxMarks = o["max_marks"]?.jsonPrimitive?.intOrNull ?: 1,
                    promptBn = o["prompt_bn"]?.jsonPrimitive?.contentOrNull ?: "",
                    promptEn = o["prompt_en"]?.jsonPrimitive?.contentOrNull ?: "",
                    bookPageRef = o["book_page_ref"]?.jsonPrimitive?.contentOrNull ?: "",
                    options = o["options"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                    correctAnswer = o["correct_answer"]?.jsonPrimitive?.contentOrNull ?: "",
                    explanationBn = o["explanation_bn"]?.jsonPrimitive?.contentOrNull ?: ""
                )
            } ?: emptyList()

            ArcadePracticeDeck(
                lockedForExam = obj["locked_for_exam"]?.jsonPrimitive?.booleanOrNull ?: false,
                arcadeEnabled = obj["arcade_enabled"]?.jsonPrimitive?.booleanOrNull ?: true,
                flashNotes = obj["flash_notes"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList(),
                questions = qs
            )
        }
    }

    suspend fun completeGamifiedPracticeRemote(
        chapterId: String,
        circleId: String?,
        mode: String,
        correctCount: Int,
        totalQuestions: Int,
        maxCombo: Int,
        heartsLeft: Int,
        durationSeconds: Int
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(chapterId))
            postRpc(
                "complete_gamified_practice_rpc",
                buildJsonObject {
                    put("p_chapter_id", chapterId)
                    if (!circleId.isNullOrBlank() && isUuid(circleId)) put("p_circle_id", circleId) else put("p_circle_id", JsonNull)
                    put("p_mode", mode)
                    put("p_correct_count", correctCount.coerceAtLeast(0))
                    put("p_total_questions", totalQuestions.coerceAtLeast(0))
                    put("p_max_combo", maxCombo.coerceAtLeast(1))
                    put("p_hearts_left", heartsLeft.coerceAtLeast(0))
                    put("p_duration_seconds", durationSeconds.coerceAtLeast(1))
                }
            ).jsonObject
        }
    }

    suspend fun createQuizDuelRemote(
        chapterId: String,
        opponentId: String,
        circleId: String?,
        questionIds: List<String>,
        challengerScore: Int,
        challengerTimeSec: Int,
        totalQuestions: Int
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(chapterId) && isUuid(opponentId))
            postRpc(
                "create_quiz_duel_rpc",
                buildJsonObject {
                    put("p_chapter_id", chapterId)
                    put("p_opponent_id", opponentId)
                    if (!circleId.isNullOrBlank() && isUuid(circleId)) put("p_circle_id", circleId) else put("p_circle_id", JsonNull)
                    put("p_question_ids", JsonArray(questionIds.map { JsonPrimitive(it) }))
                    put("p_challenger_score", challengerScore.coerceAtLeast(0))
                    put("p_challenger_time_sec", challengerTimeSec.coerceAtLeast(1))
                    put("p_total_questions", totalQuestions.coerceAtLeast(1))
                }
            ).jsonObject
        }
    }

    suspend fun submitQuizDuelResponseRemote(
        duelId: String,
        score: Int,
        timeSec: Int
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(duelId))
            postRpc(
                "submit_quiz_duel_response_rpc",
                buildJsonObject {
                    put("p_duel_id", duelId)
                    put("p_score", score.coerceAtLeast(0))
                    put("p_time_sec", timeSec.coerceAtLeast(1))
                }
            ).jsonObject
        }
    }

    suspend fun evaluateCircleChapterProgressionRemote(
        circleId: String,
        forceUnlock: Boolean = false
    ): Result<Int> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            val obj = postRpc(
                "evaluate_circle_chapter_progression_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_force_unlock", forceUnlock)
                }
            ).jsonObject
            obj["current_group_chapter"]?.jsonPrimitive?.intOrNull ?: 1
        }
    }

    suspend fun manageCircleRolesRemote(
        circleId: String,
        action: String,
        targetUserId: String,
        chapterNo: Int? = null,
        secondaryUserId: String? = null,
        platformRole: String? = null
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId) && isUuid(targetUserId))
            postRpc(
                "manage_circle_roles_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_action", action)
                    put("p_target_user_id", targetUserId)
                    if (chapterNo != null) put("p_chapter_no", chapterNo) else put("p_chapter_no", JsonNull)
                    if (!secondaryUserId.isNullOrBlank() && isUuid(secondaryUserId)) {
                        put("p_secondary_user_id", secondaryUserId)
                    } else {
                        put("p_secondary_user_id", JsonNull)
                    }
                    if (!platformRole.isNullOrBlank()) {
                        put("p_platform_role", platformRole)
                    } else {
                        put("p_platform_role", JsonNull)
                    }
                }
            )
            Unit
        }
    }

    suspend fun upsertLiveSessionSlideRemote(
        circleId: String,
        chapterNo: Int,
        slideUrl: String?,
        presenterUserId: String?,
        title: String?
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            postRpc(
                "upsert_live_session_slide_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_chapter_no", chapterNo.coerceAtLeast(1))
                    if (!slideUrl.isNullOrBlank()) put("p_slide_url", slideUrl.trim()) else put("p_slide_url", JsonNull)
                    if (!presenterUserId.isNullOrBlank() && isUuid(presenterUserId)) {
                        put("p_presenter_user_id", presenterUserId)
                    } else {
                        put("p_presenter_user_id", JsonNull)
                    }
                    if (!title.isNullOrBlank()) put("p_title", title.trim()) else put("p_title", JsonNull)
                }
            ).jsonObject
        }
    }

    suspend fun postCircleDiscussionRemote(
        circleId: String,
        chapterNo: Int,
        body: String,
        category: String = "general",
        pageRef: Int? = null,
        parentId: String? = null
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            postRpc(
                "post_circle_discussion_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_chapter_no", chapterNo.coerceAtLeast(1))
                    put("p_body", body.trim())
                    put("p_category", category)
                    if (pageRef != null && pageRef > 0) put("p_page_ref", pageRef) else put("p_page_ref", JsonNull)
                    if (!parentId.isNullOrBlank() && isUuid(parentId)) {
                        put("p_parent_id", parentId)
                    } else {
                        put("p_parent_id", JsonNull)
                    }
                }
            ).jsonObject
        }
    }

    suspend fun toggleDiscussionPinOrUpvoteRemote(
        postId: String,
        action: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(postId))
            postRpc(
                "toggle_discussion_pin_or_upvote_rpc",
                buildJsonObject {
                    put("p_post_id", postId)
                    put("p_action", action)
                }
            )
            Unit
        }
    }

    suspend fun sendFacilitatorPushAlarmRemote(
        circleId: String?,
        title: String,
        message: String,
        isAlarm: Boolean = true,
        scheduledForIso: String? = null,
        actionUrl: String = ""
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser)
            postRpc(
                "send_facilitator_push_alarm_rpc",
                buildJsonObject {
                    if (!circleId.isNullOrBlank() && isUuid(circleId)) put("p_circle_id", circleId) else put("p_circle_id", JsonNull)
                    put("p_title", title.trim())
                    put("p_message", message.trim())
                    put("p_is_alarm", isAlarm)
                    if (!scheduledForIso.isNullOrBlank()) put("p_scheduled_for", scheduledForIso.trim()) else put("p_scheduled_for", JsonNull)
                    put("p_action_url", actionUrl.trim())
                }
            ).jsonObject
        }
    }

    suspend fun addLiveSessionPdfRemote(
        circleId: String,
        chapterNo: Int,
        fileName: String,
        fileUrl: String,
        fileType: String = "pdf"
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            postRpc(
                "add_live_session_pdf_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    put("p_chapter_no", chapterNo.coerceAtLeast(1))
                    put("p_file_name", fileName.trim())
                    put("p_file_url", fileUrl.trim())
                    put("p_file_type", fileType)
                }
            ).jsonObject
        }
    }

    suspend fun deleteLiveSessionPdfRemote(fileId: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(fileId))
            postRpc(
                "delete_live_session_pdf_rpc",
                buildJsonObject { put("p_file_id", fileId) }
            )
            Unit
        }
    }

    suspend fun joinOrUnlockBookBatchRemote(
        circleId: String,
        inviteCode: String? = null,
        payFromWallet: Boolean = false
    ): Result<JsonObject> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(circleId))
            postRpc(
                "join_or_unlock_book_batch_rpc",
                buildJsonObject {
                    put("p_circle_id", circleId)
                    if (!inviteCode.isNullOrBlank()) put("p_invite_code", inviteCode.trim()) else put("p_invite_code", JsonNull)
                    put("p_pay_from_wallet", payFromWallet)
                }
            ).jsonObject
        }
    }

    suspend fun updateBookCoverRemote(
        bookId: String,
        coverUrl: String,
        batchFeeBdt: Double? = null
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            check(hasAuthenticatedUser && isUuid(bookId))
            postRpc(
                "update_book_cover_and_promo_rpc",
                buildJsonObject {
                    put("p_book_id", bookId)
                    put("p_cover_url", coverUrl.trim())
                    if (batchFeeBdt != null) put("p_batch_fee_bdt", batchFeeBdt) else put("p_batch_fee_bdt", JsonNull)
                }
            )
            Unit
        }
    }
}
