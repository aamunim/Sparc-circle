package org.sparc.studycircle.ui.circle

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.sparc.studycircle.core.data.SparcRepository
import org.sparc.studycircle.core.model.CircleDiscussionItem
import org.sparc.studycircle.core.model.StudyCircleGroup
import org.sparc.studycircle.core.theme.LocalSparcPalette
import org.sparc.studycircle.core.theme.tr
import org.sparc.studycircle.core.theme.trContent
import org.sparc.studycircle.ui.components.SparcPrimaryButton
import org.sparc.studycircle.ui.components.SparcScholarlyCard

@Composable
fun CircleDiscussionSection(
    circle: StudyCircleGroup,
    chapterNo: Int,
    myUid: String,
    canManage: Boolean,
    presenterUserId: String?,
    discussions: List<CircleDiscussionItem>,
    repository: SparcRepository
) {
    val p = LocalSparcPalette.current
    var filterChapterOnly by remember { mutableStateOf(true) }
    var filterCategory by remember { mutableStateOf("all") }
    var category by remember { mutableStateOf("general") }
    var pageRefText by remember { mutableStateOf("") }
    var draftBody by remember { mutableStateOf("") }
    var replyTarget by remember { mutableStateOf<CircleDiscussionItem?>(null) }

    val filteredTop = remember(discussions, circle.id, chapterNo, filterChapterOnly, filterCategory) {
        discussions
            .filter { post ->
                post.circleId == circle.id &&
                    post.parentId == null &&
                    (!filterChapterOnly || post.chapterNo == chapterNo) &&
                    (filterCategory == "all" || post.category == filterCategory)
            }
            .sortedWith(compareByDescending<CircleDiscussionItem> { it.isPinned }.thenByDescending { it.createdAt })
    }

    val repliesByParent = remember(discussions, circle.id) {
        discussions
            .filter { it.circleId == circle.id && it.parentId != null }
            .groupBy { it.parentId!! }
            .mapValues { (_, list) -> list.sortedBy { it.createdAt } }
    }

    SparcScholarlyCard {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    tr("💬 গ্রুপ ডিসকাশন ও প্রশ্নোত্তর", "💬 Group Discussion & Q&A"),
                    style = MaterialTheme.typography.titleMedium,
                    color = p.text
                )
                Text(
                    tr("অধ্যায় $chapterNo • রিয়েল-টাইম সহপাঠী আলোচনা", "Chapter $chapterNo • Real-Time Circle Thread"),
                    fontSize = 11.5.sp,
                    color = p.muted
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (filterChapterOnly) p.primary else p.cardAlt,
                    modifier = Modifier.clickable { filterChapterOnly = true }
                ) {
                    Text(
                        tr("অধ্যায় $chapterNo", "Ch $chapterNo"),
                        color = if (filterChapterOnly) Color.White else p.text,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                    )
                }
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (!filterChapterOnly) p.primary else p.cardAlt,
                    modifier = Modifier.clickable { filterChapterOnly = false }
                ) {
                    Text(
                        tr("সকল", "All"),
                        color = if (!filterChapterOnly) Color.White else p.text,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                    )
                }
            }
        }

        // Category Filter
        val filterCats = listOf(
            "all" to tr("সব", "All"),
            "general" to tr("💬 আলোচনা", "💬 General"),
            "question" to tr("❓ প্রশ্ন", "❓ Question"),
            "takeaway" to tr("💡 মূল পয়েন্ট", "💡 Takeaway"),
            "announcement" to tr("📢 ঘোষণা", "📢 Notice")
        )
        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            items(filterCats.size) { idx ->
                val (key, label) = filterCats[idx]
                val selected = filterCategory == key
                Surface(
                    shape = RoundedCornerShape(50),
                    color = if (selected) p.text else p.cardAlt,
                    border = BorderStroke(1.dp, p.border),
                    modifier = Modifier.clickable { filterCategory = key }
                ) {
                    Text(
                        text = label,
                        color = if (selected) p.card else p.text,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                    )
                }
            }
        }

        // Composer
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = p.cardAlt,
            border = BorderStroke(1.dp, p.border),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                replyTarget?.let { rep ->
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = p.primarySoft,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = tr("↩️ ${trContent(rep.authorName)}-কে উত্তর দিচ্ছেন", "↩️ Replying to ${trContent(rep.authorName)}"),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.primarySoftText
                            )
                            Text(
                                text = tr("বাতিল ✕", "Cancel ✕"),
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = p.primary,
                                modifier = Modifier.clickable { replyTarget = null }
                            )
                        }
                    }
                }

                val composeCats = buildList {
                    add("general" to tr("💬 আলোচনা", "💬 Discuss"))
                    add("question" to tr("❓ প্রশ্ন", "❓ Question"))
                    add("takeaway" to tr("💡 মূল পয়েন্ট", "💡 Takeaway"))
                    if (canManage) add("announcement" to tr("📢 ঘোষণা", "📢 Notice"))
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(composeCats.size) { idx ->
                        val (key, label) = composeCats[idx]
                        val picked = category == key
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = if (picked) p.primary else p.card,
                            border = BorderStroke(1.dp, if (picked) p.primary else p.border),
                            modifier = Modifier.clickable { category = key }
                        ) {
                            Text(
                                label,
                                color = if (picked) Color.White else p.text,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                            )
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = pageRefText,
                        onValueChange = { s -> pageRefText = s.filter { it.isDigit() }.take(4) },
                        placeholder = { Text(tr("📖 পৃ. নং", "📖 Pg#"), fontSize = 12.sp) },
                        singleLine = true,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.width(96.dp)
                    )
                    OutlinedTextField(
                        value = draftBody,
                        onValueChange = { draftBody = it },
                        placeholder = {
                            Text(
                                tr("প্রশ্ন, মতামত বা পয়েন্ট লিখুন...", "Share a question, insight, or note..."),
                                fontSize = 12.sp
                            )
                        },
                        maxLines = 3,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.weight(1f)
                    )
                }

                SparcPrimaryButton(
                    text = if (replyTarget != null) tr("উত্তর পাঠান ↩️", "Send Reply ↩️") else tr("আলোচনায় পোস্ট করুন 🚀", "Post Discussion 🚀"),
                    onClick = {
                        if (draftBody.isNotBlank()) {
                            repository.postCircleDiscussion(
                                circleId = circle.id,
                                chapterNo = chapterNo,
                                body = draftBody.trim(),
                                category = category,
                                pageRef = pageRefText.toIntOrNull(),
                                parentId = replyTarget?.id
                            )
                            draftBody = ""
                            pageRefText = ""
                            replyTarget = null
                        }
                    }
                )
            }
        }

        if (filteredTop.isEmpty()) {
            Text(
                tr(
                    "এই অধ্যায়ে এখনো কোনো আলোচনা পোস্ট নেই — প্রথম মতামতটি লিখুন!",
                    "No discussion posts for this chapter yet — start the conversation!"
                ),
                fontSize = 12.sp,
                color = p.muted
            )
        } else {
            filteredTop.take(12).forEach { post ->
                val isLiked = myUid in post.upvotedBy
                val replies = repliesByParent[post.id] ?: emptyList()
                val roleEmoji = when {
                    post.authorRole == "admin" -> "🛡️ অ্যাডমিন"
                    circle.supervisorId == post.authorId || post.authorRole == "supervisor" -> "🎓 মেন্টর"
                    circle.circleLeadId == post.authorId -> "⭐ লিড"
                    presenterUserId == post.authorId -> "🎤 উপস্থাপক"
                    post.authorRole == "researcher" -> "🔬 গবেষক"
                    else -> "🚀 উদ্যোক্তা"
                }
                val catTag = when (post.category) {
                    "question" -> "❓ প্রশ্ন"
                    "takeaway" -> "💡 মূল পয়েন্ট"
                    "announcement" -> "📢 ঘোষণা"
                    else -> "💬 আলোচনা"
                }
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = if (post.isPinned) p.accentSoft.copy(alpha = 0.35f) else p.card,
                    border = BorderStroke(1.dp, if (post.isPinned) p.accent else p.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "${if (post.isPinned) "📌 " else ""}${trContent(post.authorName)} • $roleEmoji",
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp,
                                color = p.text,
                                modifier = Modifier.weight(1f)
                            )
                            Text(
                                text = buildString {
                                    append(catTag)
                                    post.pageRef?.let { append(" • 📖 পৃ.$it") }
                                },
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = p.primary
                            )
                        }
                        Text(post.body, fontSize = 12.5.sp, color = p.text)
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = if (isLiked) p.primary else p.cardAlt,
                                modifier = Modifier.clickable {
                                    repository.toggleDiscussionAction(post.id, "upvote")
                                }
                            ) {
                                Text(
                                    "👍 ${post.upvotedBy.size}",
                                    color = if (isLiked) Color.White else p.text,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = p.cardAlt,
                                modifier = Modifier.clickable { replyTarget = post }
                            ) {
                                Text(
                                    tr("↩️ উত্তর (${replies.size})", "↩️ Reply (${replies.size})"),
                                    color = p.text,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                            if (canManage) {
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = p.accentSoft,
                                    modifier = Modifier.clickable {
                                        repository.toggleDiscussionAction(post.id, "pin")
                                    }
                                ) {
                                    Text(
                                        if (post.isPinned) tr("📌 আনপিন", "📌 Unpin") else tr("📌 পিন", "📌 Pin"),
                                        color = p.accentText,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                }
                            }
                            if (post.authorId == myUid || canManage) {
                                Text(
                                    tr("🗑️", "🗑️"),
                                    fontSize = 12.sp,
                                    modifier = Modifier.clickable {
                                        repository.toggleDiscussionAction(post.id, "delete")
                                    }
                                )
                            }
                        }

                        if (replies.isNotEmpty()) {
                            Column(
                                modifier = Modifier.padding(start = 12.dp, top = 4.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                replies.forEach { rep ->
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = p.cardAlt,
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Column(
                                            modifier = Modifier.padding(8.dp),
                                            verticalArrangement = Arrangement.spacedBy(2.dp)
                                        ) {
                                            Text(
                                                "↳ ${trContent(rep.authorName)}",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = p.primary
                                            )
                                            Text(rep.body, fontSize = 11.5.sp, color = p.text)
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
