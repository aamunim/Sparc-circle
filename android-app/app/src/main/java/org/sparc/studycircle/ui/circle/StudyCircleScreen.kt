package org.sparc.studycircle.ui.circle

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.sparc.studycircle.core.data.SparcAppState
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.domain.SparcDomainEngine
import org.sparc.studycircle.core.model.*
import org.sparc.studycircle.core.theme.LocalAppLanguage
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun StudyCircleScreen(
    state: SparcAppState,
    repository: SparcRepository,
    onContinueReading: () -> Unit = {},
    onOpenLiveSession: () -> Unit = {}
) {
    val p = LocalSparcPalette.current
    val lang = LocalAppLanguage.current
    val context = LocalContext.current
    val compact = state.uiCustomization.compactHomeCards

    var subTab by remember { mutableIntStateOf(0) }
    var pokeTarget by remember { mutableStateOf<UserProfile?>(null) }
    var showFacilitatorAlarmDialog by remember { mutableStateOf(false) }
    var showCreateCircleSheet by remember { mutableStateOf(false) }
    var showCustomizeCircleSheet by remember { mutableStateOf(false) }
    var showAdminConsoleSheet by remember { mutableStateOf(false) }
    var privateCircleToJoin by remember { mutableStateOf<StudyCircleGroup?>(null) }

    val circle = state.circles.find { it.id == state.activeCircleId } ?: state.circles.firstOrNull()
    val circleBook = circle?.let { c -> state.books.find { it.id == c.bookId } } ?: state.books.firstOrNull()
    val chapter = circleBook?.let { b ->
        b.chapters.find { it.chapterNo == circle?.currentGroupChapter } ?: b.chapters.firstOrNull()
    }

    if (circle == null || circleBook == null || chapter == null) {
        Box(modifier = Modifier.fillMaxSize().padding(16.dp)) {
            SparcScholarlyCard {
                Text(
                    tr("👥 এখনো কোনো সক্রিয় স্টাডি সার্কেল নেই", "👥 No Active Study Circle Yet"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    if (state.books.isEmpty()) {
                        tr(
                            "আগে লাইব্রেরিতে একটি বই বা প্রবন্ধের PDF যুক্ত করুন, তারপর সেটি নিয়ে নতুন স্টাডি সার্কেল শুরু করুন।",
                            "First upload a book or research PDF in the Library, then start a Study Circle around it."
                        )
                    } else {
                        tr(
                            "লাইব্রেরির যেকোনো বই নির্বাচন করে নতুন স্টাডি সার্কেল গঠন করুন এবং সহপাঠীদের আমন্ত্রণ জানান (+৫০ পয়েন্ট)।",
                            "Create a new Study Circle for any book in the Library and invite fellow researchers (+50 pts)."
                        )
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = p.muted
                )
                SparcPrimaryButton(
                    text = if (state.books.isEmpty()) {
                        tr("📚 লাইব্রেরিতে গিয়ে বই যুক্ত করুন", "📚 Go to Library to Add a Book")
                    } else {
                        tr("➕ নতুন স্টাডি সার্কেল তৈরি করুন (+৫০ পয়েন্ট)", "➕ Create Study Circle (+50 Pts)")
                    },
                    onClick = {
                        if (state.books.isEmpty()) onContinueReading() else showCreateCircleSheet = true
                    }
                )
            }
        }
        if (showCreateCircleSheet && state.books.isNotEmpty()) {
            CircleCustomizationBottomSheet(
                isCreateMode = true,
                isAdmin = state.currentUser.role.isAdminLike,
                books = state.books,
                existingCircle = null,
                onDismiss = { showCreateCircleSheet = false },
                onSaveCreate = { name, book, minM, maxM, priv, code, sched, url, rules ->
                    repository.createNewStudyCircle(
                        name = name,
                        book = book,
                        minMembers = minM,
                        maxMembers = maxM,
                        isPrivate = priv,
                        inviteCode = code,
                        scheduleLabel = sched,
                        meetingUrl = url,
                        rules = rules
                    )
                    showCreateCircleSheet = false
                },
                onSaveUpdate = { _, _, _, _, _, _, _, _, _ -> showCreateCircleSheet = false }
            )
        }
        return
    }

    val myProgress = state.myChapterProgress[chapter.chapterNo]
        ?: ChapterProgressState("p-init", circle.id, state.currentUser.id, chapter.chapterNo)

    val allUsersById = remember(state.currentUser, state.directoryMembers) {
        (listOf(state.currentUser) + state.directoryMembers).associateBy { it.id }
    }
    val circlePeers = circle.memberIds.mapNotNull { allUsersById[it] }
        .filter { it.id != state.currentUser.id }

    val assignedMentorName = circle.supervisorId?.let { allUsersById[it]?.name }
        ?.let { trContent(it) }
        ?: tr("নিয়োগ বাকি", "Unassigned")
    val electedLeadName = circle.circleLeadId?.let { allUsersById[it]?.name }
        ?.let { trContent(it) }
        ?: trContent((circlePeers.firstOrNull() ?: state.currentUser).name)
    val initiatorName = circle.initiatorId?.let { allUsersById[it]?.name }?.let { trContent(it) }
    val canManageCircle = SparcDomainEngine.canUserManageCircle(state.currentUser, circle)
    val peerBuddyUserIds = remember(state.circleMemberProgress) {
        state.circleMemberProgress.mapNotNull { it.peerBuddyId }.toSet()
    }
    val gateBook = remember(state.books, circle.bookId) {
        state.books.find { it.id == circle.bookId } ?: state.books.firstOrNull()
    }
    val cohortGate = remember(
        circle,
        gateBook,
        state.publicMemberChapterStages,
        state.myChapterProgress,
        state.currentUser
    ) {
        SparcDomainEngine.evaluateCohortGate(
            circle = circle,
            book = gateBook,
            publicMemberChapterStages = state.publicMemberChapterStages,
            myProgress = state.myChapterProgress,
            user = state.currentUser
        )
    }
    val activeCircleSession = remember(state.sessions, circle.id, circle.currentGroupChapter) {
        state.sessions.firstOrNull {
            it.circleId == circle.id && (it.chapterNo ?: 1) == circle.currentGroupChapter
        } ?: state.sessions.firstOrNull { it.circleId == circle.id }
    }
    val activePresenterId = activeCircleSession?.presenterUserId

    var showManageCircleSheet by remember { mutableStateOf(false) }
    var debateComment by remember { mutableStateOf("") }
    var selectedStance by remember { mutableStateOf("Support") }

    val canShowManageSheet = canManageCircle || state.currentUser.role.isMentorOrAdmin
    val allCircleMembers = remember(circle.memberIds, allUsersById) {
        circle.memberIds.mapNotNull { allUsersById[it] }
    }
    val pokesSentToday = state.pokesToday.count { it.senderId == state.currentUser.id }
    val remainingPokes = (10 - pokesSentToday).coerceAtLeast(0)
    val safeSubTab = subTab.coerceIn(0, 2)

    Column(modifier = Modifier.fillMaxSize()) {
        // 1. Compact Circle Switcher + New + Manage Trigger
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            items(state.circles, key = { it.id }) { c ->
                val isActive = c.id == circle.id
                val isJoined = state.currentUser.id in c.memberIds
                Surface(
                    shape = RoundedCornerShape(50),
                    color = if (isActive) p.primary else p.card,
                    border = BorderStroke(0.5.dp, if (isActive) p.primary else p.border),
                    modifier = Modifier.clickable {
                        when {
                            isJoined -> repository.selectActiveCircle(c.id)
                            c.isPrivate -> privateCircleToJoin = c
                            else -> repository.joinStudyCircle(c.id)
                        }
                    }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (c.isPrivate) Icons.Default.Lock else Icons.Default.Groups,
                            contentDescription = null,
                            tint = if (isActive) Color.White else p.muted,
                            modifier = Modifier.size(13.dp)
                        )
                        Text(
                            text = if (isJoined) trContent(c.name) else "${trContent(c.name)} · +${tr("যোগ দিন", "Join")}",
                            color = if (isActive) Color.White else p.text,
                            fontSize = 12.sp,
                            fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }

            item {
                Surface(
                    shape = RoundedCornerShape(50),
                    color = p.primarySoft,
                    modifier = Modifier.clickable { showCreateCircleSheet = true }
                ) {
                    Text(
                        text = tr("+ নতুন", "+ New"),
                        color = p.primary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                    )
                }
            }

            if (canShowManageSheet || circle.initiatorId == state.currentUser.id) {
                item {
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = p.accentSoft,
                        modifier = Modifier.clickable { showFacilitatorAlarmDialog = true }
                    ) {
                        Text(
                            text = tr("⏰ পুশ অ্যালার্ম", "⏰ Push Alarm"),
                            color = p.accentText,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                        )
                    }
                }
            }

            if (canShowManageSheet) {
                item {
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = p.card,
                        border = BorderStroke(0.5.dp, p.border),
                        modifier = Modifier.clickable { showManageCircleSheet = true }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Default.Settings,
                                contentDescription = null,
                                tint = p.text,
                                modifier = Modifier.size(13.dp)
                            )
                            Text(
                                text = tr("ম্যানেজ", "Manage"),
                                color = p.text,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }

        // 2. Slim 80% Cohort Gate Bar
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
            SparcScholarlyCard(compact = true) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "${tr("অধ্যায়", "Chapter")} ${circle.currentGroupChapter} · ${trContent(circleBook.title)}",
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = p.text,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = if (cohortGate.gateMet) p.primarySoft else p.cardAlt
                    ) {
                        Text(
                            text = "${cohortGate.percent}% / ${cohortGate.thresholdPercent}%",
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (cohortGate.gateMet) p.primary else p.muted,
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp)
                        )
                    }
                }
                LinearProgressIndicator(
                    progress = { (cohortGate.percent / 100f).coerceIn(0f, 1f) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(50)),
                    color = p.primary,
                    trackColor = p.border
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = if (cohortGate.gateMet) {
                            tr("${cohortGate.completedMembers}/${cohortGate.totalMembers} প্রস্তুত · পরবর্তী অধ্যায় খোলা", "${cohortGate.completedMembers}/${cohortGate.totalMembers} ready · Next chapter unlocked")
                        } else {
                            tr("${cohortGate.completedMembers}/${cohortGate.totalMembers} সম্পন্ন · ৮০% হলে পরের অধ্যায়", "${cohortGate.completedMembers}/${cohortGate.totalMembers} ready · 80% unlocks next")
                        },
                        fontSize = 11.5.sp,
                        color = p.muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    val shareBookTitle = trContent(circleBook.title)
                    val shareHostName = initiatorName ?: trContent(state.currentUser.name)
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                shareCircleInvitePoster(
                                    context = context,
                                    circle = circle,
                                    bookTitle = shareBookTitle,
                                    hostName = shareHostName,
                                    lang = lang
                                )
                            }
                            .padding(horizontal = 6.dp, vertical = 3.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Share,
                            contentDescription = null,
                            tint = p.primary,
                            modifier = Modifier.size(13.dp)
                        )
                        Text(
                            text = tr("আমন্ত্রণ", "Invite"),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.primary
                        )
                    }
                }
            }
        }

        // 3. Single 3-Tab Segmented Navigation
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
            SparcSegmentedPills(
                options = listOf(
                    tr("আলোচনা", "Discussion"),
                    tr("সহপাঠী", "Peers"),
                    tr("পোল ও ডিবেট", "Polls & Debate")
                ),
                selectedIndex = safeSubTab,
                onSelect = { subTab = it }
            )
        }

        // 4. Active Segment Content
        when (safeSubTab) {
            0 -> {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    item {
                        CircleDiscussionSection(
                            circle = circle,
                            chapterNo = circle.currentGroupChapter,
                            myUid = state.currentUser.id,
                            canManage = canManageCircle,
                            presenterUserId = activePresenterId,
                            discussions = state.circleDiscussions,
                            repository = repository
                        )
                    }
                }
            }

            1 -> {
                val incomingPokes = state.pokesToday.filter { it.receiverId == state.currentUser.id }
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (incomingPokes.isNotEmpty()) {
                        item {
                            SparcScholarlyCard(compact = true) {
                                Text(
                                    text = tr("আজকের উৎসাহ বার্তা", "Encouragement Today"),
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = p.text
                                )
                                incomingPokes.take(4).forEach { pk ->
                                    Column(
                                        verticalArrangement = Arrangement.spacedBy(6.dp),
                                        modifier = Modifier.padding(top = 4.dp)
                                    ) {
                                        Text(
                                            text = "${trContent(pk.senderName)}: \"${trContent(pk.presetMessage)}\"",
                                            fontSize = 13.sp,
                                            color = p.text
                                        )
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            SparcDomainEngine.QUICK_POKE_REPLIES.forEach { rep ->
                                                val chosen = pk.quickReply == rep
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = if (chosen) p.primary else p.cardAlt,
                                                    border = BorderStroke(0.5.dp, p.border),
                                                    modifier = Modifier.clickable { repository.replyToPoke(pk.id, rep) }
                                                ) {
                                                    Text(
                                                        text = trContent(rep),
                                                        color = if (chosen) Color.White else p.text,
                                                        fontSize = 11.5.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        Text(
                            text = tr("সার্কেল সদস্য (${allCircleMembers.size})", "Circle Members (${allCircleMembers.size})"),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.muted,
                            modifier = Modifier.padding(horizontal = 2.dp)
                        )
                    }

                    items(allCircleMembers, key = { it.id }) { member ->
                        val isMentor = circle.supervisorId == member.id
                        val isLead = circle.circleLeadId == member.id
                        val isPresenter = activePresenterId == member.id
                        val isHost = circle.initiatorId == member.id
                        val roleBadge = when {
                            isMentor -> tr("🎓 মেন্টর", "🎓 Mentor")
                            isLead -> tr("⭐ লিড", "⭐ Lead")
                            isPresenter -> tr("🎤 উপস্থাপক", "🎤 Presenter")
                            isHost -> tr("🚀 স্টার্টার", "🚀 Starter")
                            else -> null
                        }
                        val chStage = state.publicMemberChapterStages[circle.id]?.get(circle.currentGroupChapter)?.get(member.id)
                            ?: if (member.id == state.currentUser.id) myProgress.stage else ProgressStage.NOT_STARTED

                        SparcScholarlyCard(compact = true) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                SparcAvatarCircle(
                                    name = trContent(member.name),
                                    avatarUrl = member.avatarUrl,
                                    size = 38.dp
                                )
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Text(
                                        text = if (member.id == state.currentUser.id) {
                                            "${trContent(member.name)} (${tr("আপনি", "You")})"
                                        } else {
                                            trContent(member.name)
                                        },
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = p.text,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        if (roleBadge != null) {
                                            Surface(
                                                shape = RoundedCornerShape(50),
                                                color = p.primarySoft
                                            ) {
                                                Text(
                                                    text = roleBadge,
                                                    fontSize = 10.5.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = p.primary,
                                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                                )
                                            }
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(50),
                                            color = p.cardAlt
                                        ) {
                                            Text(
                                                text = chStage.label(lang),
                                                fontSize = 10.5.sp,
                                                color = p.muted,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                            )
                                        }
                                    }
                                }
                                if (member.id != state.currentUser.id) {
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = if (remainingPokes > 0) p.primarySoft else p.cardAlt,
                                        modifier = Modifier.clickable(enabled = remainingPokes > 0) {
                                            pokeTarget = member
                                        }
                                    ) {
                                        Text(
                                            text = tr("উৎসাহ", "Poke"),
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = if (remainingPokes > 0) p.primary else p.muted,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (circlePeers.isNotEmpty()) {
                        item {
                            SparcScholarlyCard(compact = true) {
                                Text(
                                    text = tr("⭐ ব্যাচ লিড নির্বাচন", "⭐ Vote for Batch Lead"),
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = p.text
                                )
                                Text(
                                    text = tr("বর্তমান লিড: $electedLeadName", "Current lead: $electedLeadName"),
                                    fontSize = 12.sp,
                                    color = p.muted
                                )
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    items(circlePeers.take(6), key = { it.id }) { cand ->
                                        val myVote = circle.circleLeadVotes[state.currentUser.id] == cand.id
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = if (myVote) p.primary else p.cardAlt,
                                            modifier = Modifier.clickable {
                                                repository.voteForCircleLead(circle.id, cand.id)
                                            }
                                        ) {
                                            Text(
                                                text = if (myVote) "✓ ${trContent(cand.name).split(" ").first()}" else trContent(cand.name).split(" ").first(),
                                                color = if (myVote) Color.White else p.text,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        SparcScholarlyCard(compact = true) {
                            Text(
                                text = tr("🔕 পোক ও কোয়ায়েট আওয়ার্স মিউট", "🔕 Quiet Hours & Poke Mute"),
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.text
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                MuteScope.entries.forEach { scope ->
                                    val active = state.activeMuteScope == scope
                                    Surface(
                                        shape = RoundedCornerShape(12.dp),
                                        color = if (active) p.primary else p.cardAlt,
                                        modifier = Modifier.clickable {
                                            repository.setPokeMuteScope(if (active) null else scope)
                                        }
                                    ) {
                                        Text(
                                            text = scope.label(lang),
                                            color = if (active) Color.White else p.text,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            else -> {
                val poll = state.polls.firstOrNull()
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    item {
                        SparcScholarlyCard {
                            Text(
                                text = tr("📊 লাইভ ব্যাচ পোল", "📊 Batch Poll"),
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.text
                            )
                            if (poll == null) {
                                Text(
                                    text = tr("এই মুহূর্তে কোনো সক্রিয় পোল নেই।", "No active poll right now."),
                                    fontSize = 13.sp,
                                    color = p.muted
                                )
                            } else {
                                val totalVotes = poll.votesByUser.size.coerceAtLeast(1)
                                Text(
                                    text = trContent(poll.question),
                                    fontSize = 14.sp,
                                    color = p.text,
                                    fontWeight = FontWeight.Medium
                                )
                                poll.options.forEachIndexed { idx, opt ->
                                    val count = poll.votesByUser.values.count { it == idx }
                                    val pct = ((count.toFloat() / totalVotes.toFloat()) * 100).toInt()
                                    val voted = poll.votesByUser[state.currentUser.id] == idx
                                    Surface(
                                        shape = RoundedCornerShape(12.dp),
                                        color = if (voted) p.primarySoft else p.cardAlt,
                                        border = BorderStroke(0.5.dp, if (voted) p.primary else p.border),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable { repository.voteInPoll(poll.id, idx) }
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(10.dp),
                                            verticalArrangement = Arrangement.spacedBy(5.dp)
                                        ) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Text(
                                                    text = if (voted) "✓ ${trContent(opt)}" else trContent(opt),
                                                    fontSize = 13.sp,
                                                    fontWeight = FontWeight.Medium,
                                                    color = p.text,
                                                    modifier = Modifier.weight(1f)
                                                )
                                                Text(
                                                    text = "$pct%",
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = p.primary
                                                )
                                            }
                                            LinearProgressIndicator(
                                                progress = { (pct / 100f).coerceIn(0f, 1f) },
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height(4.dp)
                                                    .clip(RoundedCornerShape(50)),
                                                color = p.primary,
                                                trackColor = p.border
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        SparcScholarlyCard {
                            Text(
                                text = tr("⚖️ একাডেমিক ডিবেট থ্রেড", "⚖️ Academic Debate Thread"),
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.text
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                listOf(
                                    "Support" to tr("পক্ষে", "Support"),
                                    "Counter" to tr("বিপক্ষে", "Counter"),
                                    "Synthesis" to tr("সমন্বয়", "Synthesis")
                                ).forEach { (key, label) ->
                                    val selected = selectedStance == key
                                    Surface(
                                        shape = RoundedCornerShape(50),
                                        color = if (selected) p.primary else p.cardAlt,
                                        modifier = Modifier.clickable { selectedStance = key }
                                    ) {
                                        Text(
                                            text = label,
                                            color = if (selected) Color.White else p.text,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                        )
                                    }
                                }
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedTextField(
                                    value = debateComment,
                                    onValueChange = { debateComment = it },
                                    placeholder = { Text(tr("যুক্তি লিখুন...", "Share your argument...")) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f)
                                )
                                Button(
                                    onClick = {
                                        repository.postDebateComment(selectedStance, debateComment)
                                        debateComment = ""
                                    },
                                    enabled = debateComment.isNotBlank(),
                                    shape = RoundedCornerShape(12.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                                ) {
                                    Text(tr("পোস্ট", "Post"))
                                }
                            }
                            state.debateComments.take(8).forEach { dc ->
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = p.cardAlt,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(3.dp)
                                    ) {
                                        Text(
                                            text = "${trContent(dc.authorName)} · ${dc.stance}",
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = p.primary
                                        )
                                        Text(
                                            text = trContent(dc.body),
                                            fontSize = 13.sp,
                                            color = p.text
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

    if (showManageCircleSheet && canShowManageSheet) {
        ModalBottomSheet(
            onDismissRequest = { showManageCircleSheet = false },
            containerColor = p.card,
            contentColor = p.text,
            shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
        ) {
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .imePadding()
                    .heightIn(max = 640.dp)
                    .padding(horizontal = 18.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(bottom = 24.dp)
            ) {
                item {
                    Text(
                        text = tr("⚙️ সার্কেল ম্যানেজমেন্ট ও রোল", "⚙️ Circle Management & Roles"),
                        style = MaterialTheme.typography.titleLarge,
                        color = p.text
                    )
                    Text(
                        text = tr("মেন্টর: $assignedMentorName · লিড: $electedLeadName", "Mentor: $assignedMentorName · Lead: $electedLeadName"),
                        fontSize = 12.sp,
                        color = p.muted
                    )
                }

                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                showManageCircleSheet = false
                                showCustomizeCircleSheet = true
                            },
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Text(tr("সার্কেল সেটআপ", "Circle Setup"), fontSize = 12.sp)
                        }
                        if (state.currentUser.role.isAdminLike) {
                            OutlinedButton(
                                onClick = {
                                    showManageCircleSheet = false
                                    showAdminConsoleSheet = true
                                },
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(tr("অ্যাডমিন প্যানেল", "Admin Console"), fontSize = 12.sp)
                            }
                        }
                    }
                }

                item {
                    SparcScholarlyCard(compact = true) {
                        Text(
                            text = tr("৬-ধাপ অধ্যায় অগ্রগতি (${myProgress.stage.label(lang)})", "6-Stage Progress (${myProgress.stage.label(lang)})"),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.text
                        )
                        SparcSixStageStepper(currentStep = myProgress.stage.step)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = {
                                    showManageCircleSheet = false
                                    onContinueReading()
                                },
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(tr("পড়ুন", "Open Reader"), fontSize = 12.sp)
                            }
                            OutlinedButton(
                                onClick = {
                                    showManageCircleSheet = false
                                    onOpenLiveSession()
                                },
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(tr("লাইভ সেশন", "Live Room"), fontSize = 12.sp)
                            }
                        }
                    }
                }

                if (canManageCircle || state.currentUser.role.isMentorOrAdmin) {
                    item {
                        SparcPrimaryButton(
                            text = tr("🔓 পরবর্তী অধ্যায় আনলক করুন (মেন্টর ওভাররাইড)", "🔓 Force Unlock Next Chapter"),
                            onClick = {
                                repository.evaluateCircleChapterProgression(circle.id, forceUnlock = true)
                            }
                        )
                    }

                    item {
                        Text(
                            text = tr("সদস্যদের দায়িত্ব ও রোল নির্ধারণ", "Assign Member Roles"),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = p.muted
                        )
                    }

                    items(allCircleMembers, key = { it.id }) { member ->
                        val isLead = circle.circleLeadId == member.id
                        val isPresenter = activePresenterId == member.id
                        val isMentor = circle.supervisorId == member.id
                        val buddyCandidate = allCircleMembers.firstOrNull { it.id != member.id }
                        SparcScholarlyCard(compact = true) {
                            Text(
                                text = trContent(member.name),
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.text
                            )
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (isLead) p.primary else p.cardAlt,
                                    modifier = Modifier.clickable(enabled = !isLead) {
                                        repository.manageCircleRole(circle.id, "assign_circle_lead", member.id, circle.currentGroupChapter)
                                    }
                                ) {
                                    Text(
                                        text = if (isLead) tr("✓ লিড", "✓ Lead") else tr("⭐ লিড", "⭐ Make Lead"),
                                        color = if (isLead) Color.White else p.text,
                                        fontSize = 11.sp,
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                    )
                                }
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (isPresenter) p.primary else p.cardAlt,
                                    modifier = Modifier.clickable(enabled = !isPresenter) {
                                        repository.manageCircleRole(circle.id, "assign_presenter", member.id, circle.currentGroupChapter)
                                    }
                                ) {
                                    Text(
                                        text = if (isPresenter) tr("✓ উপস্থাপক", "✓ Presenter") else tr("🎤 উপস্থাপক", "🎤 Presenter"),
                                        color = if (isPresenter) Color.White else p.text,
                                        fontSize = 11.sp,
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                    )
                                }
                                if (state.currentUser.role.isMentorOrAdmin) {
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = if (isMentor) p.primary else p.cardAlt,
                                        modifier = Modifier.clickable(enabled = !isMentor) {
                                            repository.manageCircleRole(circle.id, "assign_mentor", member.id, circle.currentGroupChapter)
                                        }
                                    ) {
                                        Text(
                                            text = if (isMentor) tr("✓ মেন্টর", "✓ Mentor") else tr("🎓 মেন্টর", "🎓 Mentor"),
                                            color = if (isMentor) Color.White else p.text,
                                            fontSize = 11.sp,
                                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                        )
                                    }
                                }
                                if (buddyCandidate != null) {
                                    val isBuddy = member.id in peerBuddyUserIds
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = if (isBuddy) p.primarySoft else p.cardAlt,
                                        modifier = Modifier.clickable {
                                            repository.manageCircleRole(
                                                circleId = circle.id,
                                                action = "assign_peer_buddy",
                                                targetUserId = member.id,
                                                chapterNo = circle.currentGroupChapter,
                                                secondaryUserId = buddyCandidate.id
                                            )
                                        }
                                    ) {
                                        Text(
                                            text = tr("🤝 পিয়ার বাডি", "🤝 Peer Buddy"),
                                            color = if (isBuddy) p.primary else p.text,
                                            fontSize = 11.sp,
                                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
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

    if (showCreateCircleSheet) {
        CircleCustomizationBottomSheet(
            isCreateMode = true,
            isAdmin = state.currentUser.role.isAdminLike,
            books = state.books,
            existingCircle = null,
            onDismiss = { showCreateCircleSheet = false },
            onSaveCreate = { name, bk, minM, maxM, isPriv, code, sched, url, rules ->
                repository.createNewStudyCircle(
                    name = name,
                    book = bk,
                    minMembers = minM,
                    maxMembers = maxM,
                    isPrivate = isPriv,
                    inviteCode = code,
                    scheduleLabel = sched,
                    meetingUrl = url,
                    rules = rules
                )
                showCreateCircleSheet = false
            },
            onSaveUpdate = { _, _, _, _, _, _, _, _, _ -> }
        )
    }

    if (showCustomizeCircleSheet) {
        CircleCustomizationBottomSheet(
            isCreateMode = false,
            isAdmin = state.currentUser.role.isAdminLike,
            books = state.books,
            existingCircle = circle,
            onDismiss = { showCustomizeCircleSheet = false },
            onSaveCreate = { _, _, _, _, _, _, _, _, _ -> },
            onSaveUpdate = { name, minM, maxM, isPriv, code, sched, url, rules, activeCh ->
                repository.updateStudyCircleCustomization(
                    circleId = circle.id,
                    name = name,
                    minMembers = minM,
                    maxMembers = maxM,
                    isPrivate = isPriv,
                    inviteCode = code,
                    scheduleLabel = sched,
                    meetingUrl = url,
                    rules = rules,
                    currentGroupChapter = activeCh
                )
                showCustomizeCircleSheet = false
            }
        )
    }

    if (showAdminConsoleSheet && state.currentUser.role.isAdminLike) {
        AdminRoleAndCircleControlSheet(
            state = state,
            activeCircle = circle,
            repository = repository,
            onDismiss = { showAdminConsoleSheet = false }
        )
    }

    privateCircleToJoin?.let { targetCircle ->
        var enteredCode by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { privateCircleToJoin = null },
            containerColor = p.card,
            titleContentColor = p.text,
            textContentColor = p.text,
            title = { Text(tr("🔒 প্রাইভেট সার্কেলে জয়েন করুন", "🔒 Join Private Study Circle")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        tr(
                            "\"${targetCircle.name}\"-এ যুক্ত হতে সার্কেলের Invite Code লিখুন:",
                            "Enter the Invite Code to join \"${targetCircle.name}\":"
                        ),
                        fontSize = 12.5.sp,
                        color = p.muted
                    )
                    OutlinedTextField(
                        value = enteredCode,
                        onValueChange = { enteredCode = it.uppercase() },
                        label = { Text("Invite Code (e.g. SPARC-XXXXX)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (repository.joinStudyCircle(targetCircle.id, enteredCode)) {
                            privateCircleToJoin = null
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = p.primary)
                ) {
                    Text(tr("জয়েন করুন", "Join Circle"))
                }
            },
            dismissButton = {
                TextButton(onClick = { privateCircleToJoin = null }) {
                    Text(tr("বাতিল", "Cancel"), color = p.muted)
                }
            }
        )
    }

    pokeTarget?.let { receiver ->
        var customPoke by remember(receiver.id) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { pokeTarget = null },
            containerColor = p.card,
            titleContentColor = p.text,
            textContentColor = p.text,
            title = { Text(tr("👉 ${receiver.name}-কে পোক করুন", "👉 Poke ${trContent(receiver.name)}")) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    SparcDomainEngine.PRESET_POKE_MESSAGES.forEach { msg ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = p.cardAlt,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    repository.sendPokeToMember(circle.id, receiver, msg)
                                    pokeTarget = null
                                }
                        ) {
                            Text(trContent(msg), color = p.text, modifier = Modifier.padding(12.dp), fontWeight = FontWeight.Medium)
                        }
                    }
                    OutlinedTextField(
                        value = customPoke,
                        onValueChange = { customPoke = it.take(140) },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text(tr("✍️ নিজের বার্তা লিখুন", "✍️ Write your own message")) },
                        singleLine = false,
                        maxLines = 3
                    )
                }
            },
            confirmButton = {
                TextButton(
                    enabled = customPoke.isNotBlank(),
                    onClick = {
                        repository.sendPokeToMember(circle.id, receiver, customPoke.trim())
                        pokeTarget = null
                    }
                ) { Text(tr("পাঠান", "Send"), color = p.primary, fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { pokeTarget = null }) { Text(tr("বন্ধ করুন", "Close"), color = p.primary) }
            }
        )
    }

    if (showFacilitatorAlarmDialog) {
        var alarmTitle by remember { mutableStateOf("") }
        var alarmMessage by remember { mutableStateOf("") }
        var ringingAlarm by remember { mutableStateOf(true) }
        var delayMinutes by remember { mutableStateOf(0) }
        AlertDialog(
            onDismissRequest = { showFacilitatorAlarmDialog = false },
            containerColor = p.card,
            titleContentColor = p.text,
            textContentColor = p.text,
            title = { Text(tr("⏰ ব্যাচে পুশ নোটিফিকেশন / অ্যালার্ম", "⏰ Batch Push Notification / Alarm")) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        tr("${trContent(circle.name)} ব্যাচের সকল সদস্যের ফোনে যাবে।", "Goes to every member of ${trContent(circle.name)}."),
                        color = p.muted,
                        fontSize = 12.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = ringingAlarm,
                            onClick = { ringingAlarm = true },
                            label = { Text(tr("🔔 রিংিং অ্যালার্ম", "🔔 Ringing Alarm")) }
                        )
                        FilterChip(
                            selected = !ringingAlarm,
                            onClick = { ringingAlarm = false },
                            label = { Text(tr("📩 সাধারণ পুশ", "📩 Standard Push")) }
                        )
                    }
                    OutlinedTextField(
                        value = alarmTitle,
                        onValueChange = { alarmTitle = it.take(80) },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        label = { Text(tr("শিরোনাম", "Title")) }
                    )
                    OutlinedTextField(
                        value = alarmMessage,
                        onValueChange = { alarmMessage = it.take(300) },
                        modifier = Modifier.fillMaxWidth(),
                        maxLines = 4,
                        label = { Text(tr("বার্তা", "Message")) }
                    )
                    Text(tr("কখন পাঠাবেন?", "When to send?"), fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(0, 15, 60, 180).forEach { m ->
                            FilterChip(
                                selected = delayMinutes == m,
                                onClick = { delayMinutes = m },
                                label = {
                                    Text(
                                        when (m) {
                                            0 -> tr("এখনই", "Now")
                                            60 -> tr("১ ঘণ্টা", "1h")
                                            180 -> tr("৩ ঘণ্টা", "3h")
                                            else -> tr("${m} মি.", "${m}m")
                                        },
                                        fontSize = 11.sp
                                    )
                                }
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = alarmTitle.isNotBlank() && alarmMessage.isNotBlank(),
                    onClick = {
                        val scheduledIso = if (delayMinutes > 0) {
                            java.time.Instant.now().plusSeconds(delayMinutes * 60L).toString()
                        } else null
                        repository.sendFacilitatorPushAlarm(
                            circle.id,
                            alarmTitle.trim(),
                            alarmMessage.trim(),
                            ringingAlarm,
                            scheduledIso,
                            ""
                        )
                        showFacilitatorAlarmDialog = false
                    }
                ) { Text(tr("পাঠান", "Send"), color = p.primary, fontWeight = FontWeight.Bold) }
            },
            dismissButton = {
                TextButton(onClick = { showFacilitatorAlarmDialog = false }) { Text(tr("বাতিল", "Cancel"), color = p.muted) }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun AdminRoleAndCircleControlSheet(
    state: SparcAppState,
    activeCircle: StudyCircleGroup,
    repository: SparcRepository,
    onDismiss: () -> Unit
) {
    val p = LocalSparcPalette.current
    val lang = LocalAppLanguage.current
    var adminTab by remember { mutableIntStateOf(0) } // 0 = Circle Mentor & Min, 1 = User Roles, 2 = Orders & Wallet
    var minMembersDraft by remember(activeCircle.minMembersRequired) { mutableIntStateOf(activeCircle.minMembersRequired) }
    val allMembers = remember(state.currentUser, state.directoryMembers) {
        listOf(state.currentUser) + state.directoryMembers
    }
    val mentorCandidates = remember(allMembers) {
        allMembers.filter { it.role.isMentorOrAdmin }.ifEmpty { allMembers }
    }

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
                .heightIn(max = 650.dp)
                .padding(horizontal = 18.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                tr("🛡️ অ্যাডমিন কন্ট্রোল প্যানেল (SPARC টিম)", "🛡️ Admin Control Panel (SPARC Team)"),
                style = MaterialTheme.typography.titleLarge,
                color = p.text
            )
            SparcSegmentedPills(
                options = listOf(
                    tr("🎓 মেন্টর ও সীমা", "🎓 Mentor & Min"),
                    tr("👥 রোল ম্যানেজার", "👥 User Roles"),
                    tr("📦 অর্ডার ও ওয়ালেট", "📦 Orders & Wallet")
                ),
                selectedIndex = adminTab,
                onSelect = { adminTab = it }
            )

            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 24.dp)
            ) {
                when (adminTab) {
                    0 -> {
                        item {
                            Text(
                                tr("সার্কেল: ${trContent(activeCircle.name)}", "Circle: ${trContent(activeCircle.name)}"),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 13.5.sp,
                                color = p.primary
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(
                                tr("১. SPARC মেন্টর (Supervisor) নিযুক্ত করুন:", "1. Assign SPARC Mentor (Supervisor):"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.5.sp,
                                color = p.text
                            )
                        }
                        items(mentorCandidates, key = { it.id }) { cand ->
                            val isAssigned = activeCircle.supervisorId == cand.id
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = if (isAssigned) p.primarySoft else p.cardAlt,
                                border = BorderStroke(1.dp, if (isAssigned) p.primary else p.border),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        repository.adminAssignCircleMentorAndMinMembers(
                                            circleId = activeCircle.id,
                                            mentorId = cand.id,
                                            minMembers = minMembersDraft
                                        )
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            "${cand.role.badgeEmoji} ${trContent(cand.name)}",
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 13.sp,
                                            color = p.text
                                        )
                                        Text(cand.department, fontSize = 11.5.sp, color = p.muted)
                                    }
                                    Text(
                                        if (isAssigned) tr("✓ নিযুক্ত মেন্টর", "✓ Assigned") else tr("নিযুক্ত করুন", "Assign"),
                                        fontWeight = FontWeight.ExtraBold,
                                        fontSize = 11.5.sp,
                                        color = if (isAssigned) p.primarySoftText else p.primary
                                    )
                                }
                            }
                        }
                        item {
                            Spacer(Modifier.height(6.dp))
                            Text(
                                tr("২. সার্কেলের সর্বনিম্ন সদস্য সংখ্যা: $minMembersDraft জন", "2. Minimum Circle Members: $minMembersDraft"),
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.5.sp,
                                color = p.text
                            )
                            Slider(
                                value = minMembersDraft.toFloat(),
                                onValueChange = { minMembersDraft = it.toInt().coerceIn(2, 25) },
                                valueRange = 2f..25f
                            )
                            SparcPrimaryButton(
                                text = tr("সর্বনিম্ন সদস্য সংখ্যা ($minMembersDraft) সংরক্ষণ করুন", "Save Minimum Members ($minMembersDraft)"),
                                onClick = {
                                    repository.adminAssignCircleMentorAndMinMembers(
                                        circleId = activeCircle.id,
                                        mentorId = null,
                                        minMembers = minMembersDraft
                                    )
                                }
                            )
                        }
                    }
                    1 -> {
                        items(allMembers, key = { it.id }) { member ->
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
                                    Text(
                                        "${member.role.badgeEmoji} ${trContent(member.name)} (${member.department})",
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 13.sp,
                                        color = p.text
                                    )
                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        listOf(
                                            UserRole.MEMBER,
                                            UserRole.MODERATOR,
                                            UserRole.SUPERVISOR,
                                            UserRole.ADMIN
                                        ).forEach { r ->
                                            val active = member.role == r
                                            Surface(
                                                shape = RoundedCornerShape(10.dp),
                                                color = if (active) p.primary else p.card,
                                                border = BorderStroke(1.dp, if (active) p.primary else p.border),
                                                modifier = Modifier.clickable {
                                                    repository.adminAssignUserRole(member.id, r)
                                                }
                                            ) {
                                                Text(
                                                    "${r.badgeEmoji} ${r.shortLabel(lang)}",
                                                    color = if (active) Color.White else p.text,
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    else -> {
                        item {
                            Text(
                                tr("📦 ফিজিক্যাল বইয়ের অর্ডারসমূহ (${state.bookOrders.size})", "📦 Physical Book Orders (${state.bookOrders.size})"),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 13.sp,
                                color = p.primary
                            )
                        }
                        if (state.bookOrders.isEmpty()) {
                            item {
                                Text(tr("বর্তমানে কোনো পেন্ডিং বইয়ের অর্ডার নেই।", "No physical book orders placed yet."), fontSize = 12.sp, color = p.muted)
                            }
                        } else {
                            items(state.bookOrders, key = { it.id }) { ord ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = p.cardAlt,
                                    border = BorderStroke(1.dp, p.border),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text("${ord.bookTitle} (${ord.orderMode} • ৳${ord.amountBdt.toInt()})", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                                        Text("📍 ${ord.address} • 📞 ${ord.phone} • Status: ${ord.status}", fontSize = 11.5.sp, color = p.muted)
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            listOf("approved", "dispatched", "delivered").forEach { st ->
                                                OutlinedButton(
                                                    onClick = { repository.adminUpdateBookOrderStatus(ord.id, st) },
                                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                                ) {
                                                    Text(st.replaceFirstChar { it.uppercase() }, fontSize = 11.sp)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        val pendingTx = state.walletHistory.filter { it.status.equals("Pending", ignoreCase = true) }
                        item {
                            Spacer(Modifier.height(6.dp))
                            Text(
                                tr("💳 ম্যানুয়াল ওয়ালেট TrxID যাচাই (${pendingTx.size})", "💳 Pending Manual Wallet TrxIDs (${pendingTx.size})"),
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 13.sp,
                                color = p.primary
                            )
                        }
                        if (pendingTx.isEmpty()) {
                            item {
                                Text(tr("কোনো পেন্ডিং ওয়ালেট ট্রানজেকশন নেই।", "No pending manual wallet transactions."), fontSize = 12.sp, color = p.muted)
                            }
                        } else {
                            items(pendingTx, key = { it.id }) { tx ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = p.cardAlt,
                                    border = BorderStroke(1.dp, p.border),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(12.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text("৳${tx.amountBdt.toInt()} • ${tx.reference}", fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                                            Text(tx.description, fontSize = 11.sp, color = p.muted)
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Button(
                                                onClick = { repository.adminVerifyWalletTx(tx.id, "verified") },
                                                colors = ButtonDefaults.buttonColors(containerColor = p.primary),
                                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                            ) {
                                                Text(tr("অনুমোদন", "Approve"), fontSize = 11.sp)
                                            }
                                            OutlinedButton(
                                                onClick = { repository.adminVerifyWalletTx(tx.id, "rejected") },
                                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                            ) {
                                                Text(tr("বাতিল", "Reject"), fontSize = 11.sp)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CircleCustomizationBottomSheet(
    isCreateMode: Boolean,
    isAdmin: Boolean = false,
    books: List<BookItem>,
    existingCircle: StudyCircleGroup?,
    onDismiss: () -> Unit,
    onSaveCreate: (String, BookItem, Int, Int, Boolean, String?, String, String, String) -> Unit,
    onSaveUpdate: (String, Int, Int, Boolean, String?, String, String, String, Int) -> Unit
) {
    val p = LocalSparcPalette.current
    var name by remember { mutableStateOf(existingCircle?.name ?: "") }
    var selectedBookIdx by remember { mutableIntStateOf(0) }
    var minMembers by remember { mutableIntStateOf(existingCircle?.minMembersRequired ?: 5) }
    var maxMembers by remember { mutableIntStateOf(existingCircle?.maxMembers ?: 25) }
    var isPrivate by remember { mutableStateOf(existingCircle?.isPrivate ?: false) }
    var inviteCode by remember { mutableStateOf(existingCircle?.inviteCode ?: "") }
    var scheduleLabel by remember { mutableStateOf(existingCircle?.sessionScheduleLabel ?: "শুক্রবার রাত ৮:৩০") }
    var meetingUrl by remember { mutableStateOf(existingCircle?.defaultMeetingUrl ?: "https://meet.jit.si/SPARC_Circle_Live") }
    var rules by remember {
        mutableStateOf(
            existingCircle?.circleRules
                ?: "নিয়মিত অধ্যায় পড়া ও সহপাঠীদের প্রতি শ্রদ্ধাশীল থেকে আলোচনায় অংশ নেওয়া।"
        )
    }
    var activeChapter by remember { mutableIntStateOf(existingCircle?.currentGroupChapter ?: 1) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = p.card,
        contentColor = p.text,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .heightIn(max = 640.dp)
                .padding(horizontal = 18.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            contentPadding = PaddingValues(bottom = 24.dp)
        ) {
            item {
                Text(
                    text = if (isCreateMode) tr("⭕ নতুন স্টাডি সার্কেল তৈরি করুন (+৫০ পয়েন্ট)", "⭕ Create Study Circle (+50 Host Pts)")
                    else tr("⚙️ স্টাডি সার্কেল রুলস ও শিডিউল কাস্টমাইজ করুন", "⚙️ Customize Circle Rules & Schedule"),
                    style = MaterialTheme.typography.titleLarge,
                    color = p.text
                )
            }

            item {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text(tr("সার্কেলের নাম", "Circle Name")) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            if (isCreateMode) {
                item {
                    Text(tr("বই নির্বাচন করুন:", "Select Book:"), fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                    Spacer(Modifier.height(6.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(books.size) { idx ->
                            val bk = books[idx]
                            val sel = selectedBookIdx == idx
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (sel) p.primary else p.cardAlt,
                                modifier = Modifier.clickable { selectedBookIdx = idx }
                            ) {
                                Text(
                                    bk.title.take(28),
                                    color = if (sel) Color.White else p.text,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                                )
                            }
                        }
                    }
                }
            } else {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(tr("গ্রুপের বর্তমান অ্যাক্টিভ অধ্যায়:", "Current Active Chapter:"), fontWeight = FontWeight.Bold, fontSize = 12.5.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedButton(onClick = { activeChapter = (activeChapter - 1).coerceAtLeast(1) }) { Text("-") }
                            Text("$activeChapter", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = p.primary)
                            OutlinedButton(onClick = { activeChapter += 1 }) { Text("+") }
                        }
                    }
                }
            }

            item {
                SparcSegmentedPills(
                    options = listOf(
                        tr("🌐 Public (সবার জন্য উন্মুক্ত)", "🌐 Public Open"),
                        tr("🔒 Private (Invite Code)", "🔒 Private Code")
                    ),
                    selectedIndex = if (isPrivate) 1 else 0,
                    onSelect = { isPrivate = (it == 1) }
                )
                if (isPrivate) {
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = inviteCode,
                        onValueChange = { inviteCode = it.uppercase() },
                        label = { Text(tr("গোপন Invite Code (ফাঁকা রাখলে অটো তৈরি হবে)", "Custom Invite Code (Leave blank to auto-generate)")) },
                        placeholder = { Text("SPARC-2026") },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }

            item {
                Text(
                    tr("সদস্য সীমা: ন্যূনতম $minMembers জন • সর্বোচ্চ $maxMembers জন", "Member Limits: Min $minMembers • Max $maxMembers"),
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.5.sp
                )
                if (isAdmin || isCreateMode) {
                    Slider(
                        value = minMembers.toFloat(),
                        onValueChange = {
                            minMembers = it.toInt().coerceIn(2, 20)
                            if (maxMembers < minMembers) maxMembers = minMembers
                        },
                        valueRange = 2f..20f
                    )
                } else {
                    Text(
                        tr("🛡️ সর্বনিম্ন সদস্য সংখ্যা ($minMembers জন) শুধুমাত্র SPARC অ্যাডমিন পরিবর্তন করতে পারেন।", "🛡️ Minimum required members ($minMembers) is managed by SPARC Admin."),
                        fontSize = 11.sp,
                        color = p.muted
                    )
                }
                Slider(
                    value = maxMembers.toFloat(),
                    onValueChange = { maxMembers = it.toInt().coerceIn(minMembers, 30) },
                    valueRange = 3f..30f
                )
            }

            item {
                OutlinedTextField(
                    value = scheduleLabel,
                    onValueChange = { scheduleLabel = it },
                    label = { Text(tr("সাপ্তাহিক সেশনের দিন ও সময়", "Weekly Session Day & Time")) },
                    placeholder = { Text("প্রতি শুক্রবার রাত ৯:০০") },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            item {
                OutlinedTextField(
                    value = meetingUrl,
                    onValueChange = { meetingUrl = it },
                    label = { Text(tr("ডিফল্ট লাইভ মিটিং লিংক (Jitsi / Meet / Zoom)", "Default Meeting Link (Jitsi / Meet / Zoom)")) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            item {
                OutlinedTextField(
                    value = rules,
                    onValueChange = { rules = it },
                    label = { Text(tr("সার্কেলের নিয়মাবলি ও মটো", "Circle Rules & Motto")) },
                    minLines = 2,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            item {
                SparcPrimaryButton(
                    text = if (isCreateMode) tr("🚀 কাস্টম সার্কেল তৈরি করুন (+৫০ পয়েন্ট)", "🚀 Create Study Circle (+50 Pts)")
                    else tr("সার্কেল সেটিংস সংরক্ষণ করুন", "Save Circle Customization"),
                    enabled = name.isNotBlank() && (!isCreateMode || books.getOrNull(selectedBookIdx) != null),
                    onClick = {
                        if (isCreateMode) {
                            val chosenBook = books.getOrNull(selectedBookIdx) ?: return@SparcPrimaryButton
                            onSaveCreate(
                                name,
                                chosenBook,
                                minMembers,
                                maxMembers,
                                isPrivate,
                                inviteCode.ifBlank { null },
                                scheduleLabel,
                                meetingUrl,
                                rules
                            )
                        } else {
                            onSaveUpdate(
                                name,
                                minMembers,
                                maxMembers,
                                isPrivate,
                                inviteCode.ifBlank { null },
                                scheduleLabel,
                                meetingUrl,
                                rules,
                                activeChapter
                            )
                        }
                    }
                )
            }
        }
    }
}

private fun shareCircleInvitePoster(
    context: android.content.Context,
    circle: StudyCircleGroup,
    bookTitle: String,
    hostName: String,
    lang: String
) {
    val codeLine = if (circle.isPrivate && !circle.inviteCode.isNullOrBlank()) {
        if (lang == "en") "🔑 Private Invite Code: ${circle.inviteCode}" else "🔑 প্রাইভেট ইনভাইট কোড: ${circle.inviteCode}"
    } else {
        if (lang == "en") "🌐 Open Public Study Circle" else "🌐 উন্মুক্ত পাবলিক স্টাডি সার্কেল"
    }
    val caption = if (lang == "en") {
        """📚 Join our SPARC Study Circle!
Circle: ${circle.name}
Book: $bookTitle
Schedule: ${circle.sessionScheduleLabel}
Host: $hostName
$codeLine
Download SPARC Study Circle & join Chapter ${circle.currentGroupChapter}!"""
    } else {
        """📚 আমাদের SPARC স্টাডি সার্কেলে আমন্ত্রণ!
সার্কেল: ${circle.name}
বই: $bookTitle
সেশন সময়সূচি: ${circle.sessionScheduleLabel}
আয়োজনে: $hostName
$codeLine
SPARC Study Circle অ্যাপে যুক্ত হয়ে একসাথে অধ্যায় ${circle.currentGroupChapter} পড়া ও গবেষণা শুরু করুন!"""
    }

    runCatching {
        val bmp = android.graphics.Bitmap.createBitmap(1080, 620, android.graphics.Bitmap.Config.ARGB_8888)
        val canvas = android.graphics.Canvas(bmp)
        val bg = android.graphics.Paint().apply { color = android.graphics.Color.parseColor("#0F172A") }
        canvas.drawRect(0f, 0f, 1080f, 620f, bg)

        val accent = android.graphics.Paint().apply { color = android.graphics.Color.parseColor("#2563EB") }
        canvas.drawRect(0f, 0f, 1080f, 18f, accent)

        val badgePaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#60A5FA")
            textSize = 28f
            isFakeBoldText = true
        }
        val titlePaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            textSize = 46f
            isFakeBoldText = true
        }
        val bodyPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#E2E8F0")
            textSize = 32f
        }
        val codePaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.parseColor("#FCD34D")
            textSize = 34f
            isFakeBoldText = true
        }

        canvas.drawText("SPARC STUDY CIRCLE • INVITATION", 60f, 95f, badgePaint)
        canvas.drawText(circle.name.take(36), 60f, 175f, titlePaint)
        canvas.drawText("📖 ${bookTitle.take(44)}", 60f, 255f, bodyPaint)
        canvas.drawText("🗓️ ${circle.sessionScheduleLabel} • 👥 ${circle.memberIds.size}/${circle.maxMembers}", 60f, 325f, bodyPaint)
        canvas.drawText(codeLine, 60f, 415f, codePaint)
        canvas.drawText("বই পড়তে পড়তে লেখা শেখা • Host: ${hostName.take(28)}", 60f, 540f, bodyPaint)

        val dir = java.io.File(context.cacheDir, "social_cards").apply { mkdirs() }
        val posterFile = java.io.File(dir, "sparc_circle_invite.png")
        java.io.FileOutputStream(posterFile).use { out ->
            bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        }
        val uri = androidx.core.content.FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            posterFile
        )
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, caption)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(shareIntent, "Share Study Circle Invite"))
    }.onFailure {
        val textIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, caption)
        }
        context.startActivity(Intent.createChooser(textIntent, "Share Study Circle Invite"))
    }
}

