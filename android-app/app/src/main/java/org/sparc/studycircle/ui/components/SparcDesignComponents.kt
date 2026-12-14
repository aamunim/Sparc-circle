package org.sparc.studycircle.ui.components

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.sparc.studycircle.core.model.*
import org.sparc.studycircle.core.theme.*
import java.io.File
import java.net.URL

private val AvatarBitmapCache = LruCache<String, ImageBitmap>(32)

fun applyLauncherIconPreset(context: Context, chosen: LauncherIconPreset) {
    runCatching {
        val pm = context.packageManager
        val pkg = context.packageName
        LauncherIconPreset.entries.forEach { item ->
            val cn = ComponentName(pkg, "$pkg${item.aliasClassSuffix}")
            val newState = if (item == chosen) {
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            } else {
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            }
            pm.setComponentEnabledSetting(cn, newState, PackageManager.DONT_KILL_APP)
        }
    }
}

@Composable
fun SparcScholarlyCard(
    modifier: Modifier = Modifier,
    containerColor: Color? = null,
    borderColor: Color? = null,
    compact: Boolean = false,
    content: @Composable ColumnScope.() -> Unit
) {
    val p = LocalSparcPalette.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(if (compact) 16.dp else SparcTokens.cardRadius),
        color = containerColor ?: p.card,
        border = BorderStroke(0.5.dp, borderColor ?: p.border),
        shadowElevation = if (p.isDark) 0.dp else SparcTokens.softElevation
    ) {
        Column(
            modifier = Modifier.padding(if (compact) 14.dp else SparcTokens.cardPadding),
            verticalArrangement = Arrangement.spacedBy(if (compact) 8.dp else 10.dp),
            content = content
        )
    }
}

@Composable
fun SparcGradientHeroCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    val p = LocalSparcPalette.current
    Box(
        modifier = modifier
            .fillMaxWidth()
            .shadow(elevation = 8.dp, shape = RoundedCornerShape(24.dp))
            .clip(RoundedCornerShape(24.dp))
            .background(p.primaryGradient)
            .padding(18.dp)
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content
        )
    }
}

@Composable
fun SparcCircularGauge(
    percentage: Float,
    centerTopText: String,
    centerSubText: String? = null,
    size: Dp = 74.dp,
    strokeWidth: Dp = 7.dp,
    activeColor: Color? = null
) {
    val p = LocalSparcPalette.current
    val ringColor = activeColor ?: p.primary
    val trackColor = if (p.isDark) Color(0xFF1E293B) else Color(0xFFE2E8F0)

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier.size(size)
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val strokePx = strokeWidth.toPx()
            val arcSize = Size(this.size.width - strokePx, this.size.height - strokePx)
            val topLeft = Offset(strokePx / 2f, strokePx / 2f)

            drawArc(
                color = trackColor,
                startAngle = -90f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokePx, cap = StrokeCap.Round)
            )
            drawArc(
                color = ringColor,
                startAngle = -90f,
                sweepAngle = (percentage.coerceIn(0f, 100f) / 100f) * 360f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokePx, cap = StrokeCap.Round)
            )
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = centerTopText,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 15.sp,
                color = p.text
            )
            if (centerSubText != null) {
                Text(
                    text = centerSubText,
                    fontSize = 10.sp,
                    color = p.muted
                )
            }
        }
    }
}

@Composable
fun SparcSixStageStepper(
    currentStep: Int,
    onLightGradient: Boolean = false,
    modifier: Modifier = Modifier
) {
    val p = LocalSparcPalette.current
    if (onLightGradient) {
        Row(
            modifier = modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            for (step in 1..6) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(6.dp)
                        .clip(RoundedCornerShape(50))
                        .background(
                            if (step <= currentStep) Color.White
                            else Color.White.copy(alpha = 0.28f)
                        )
                )
            }
        }
    } else {
        Row(
            modifier = modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            for (step in 1..6) {
                val active = step <= currentStep
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(if (active) p.primary else p.cardAlt),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = step.toString(),
                        color = if (active) Color.White else p.muted,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
                if (step < 6) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(2.5.dp)
                            .padding(horizontal = 3.dp)
                            .background(if (step < currentStep) p.primary else p.cardAlt)
                    )
                }
            }
        }
    }
}

@Composable
fun SparcSegmentedPills(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    val p = LocalSparcPalette.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = p.card,
        border = BorderStroke(1.dp, p.border)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            options.forEachIndexed { idx, title ->
                val selected = idx == selectedIndex
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (selected) p.primary else Color.Transparent)
                        .clickable { onSelect(idx) }
                        .padding(vertical = 8.dp, horizontal = 4.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = title,
                        color = if (selected) Color.White else p.muted,
                        fontSize = 11.5.sp,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

@Composable
fun SparcAvatarCircle(
    name: String,
    size: Dp = 40.dp,
    bgColor: Color? = null,
    textColor: Color = Color.White,
    avatarUrl: String = "",
    modifier: Modifier = Modifier
) {
    val p = LocalSparcPalette.current
    val initials = name.trim().split(" ")
        .filter { it.isNotBlank() }
        .take(2)
        .joinToString("") { it.first().uppercase() }
        .ifBlank { "SP" }

    var bitmapState by remember(avatarUrl) {
        mutableStateOf(if (avatarUrl.isNotBlank()) AvatarBitmapCache.get(avatarUrl) else null)
    }

    LaunchedEffect(avatarUrl) {
        if (avatarUrl.isNotBlank() && bitmapState == null) {
            val loaded = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes = if (avatarUrl.startsWith("http")) {
                        URL(avatarUrl).openStream().use { it.readBytes() }
                    } else {
                        File(avatarUrl).takeIf { it.exists() }?.readBytes()
                    }
                    bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
                }.getOrNull()
            }
            if (loaded != null) {
                AvatarBitmapCache.put(avatarUrl, loaded)
                bitmapState = loaded
            }
        }
    }

    val shape = RoundedCornerShape((size.value * 0.34f).dp)
    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(bgColor ?: p.primary),
        contentAlignment = Alignment.Center
    ) {
        val bmp = bitmapState
        if (bmp != null) {
            Image(
                bitmap = bmp,
                contentDescription = name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        } else {
            Text(
                text = initials,
                color = textColor,
                fontWeight = FontWeight.ExtraBold,
                fontSize = (size.value * 0.33f).sp
            )
        }
    }
}

@Composable
fun SparcPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true
) {
    val p = LocalSparcPalette.current
    Button(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = p.primary,
            contentColor = Color.White
        ),
        contentPadding = PaddingValues(vertical = 13.dp, horizontal = 20.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        Text(text = text, fontWeight = FontWeight.Bold, fontSize = 14.sp)
    }
}

@Composable
fun SparcAudioWaveformBar(
    title: String,
    currentMs: Long,
    durationMs: Long,
    speedLabel: String,
    isPlaying: Boolean,
    onTogglePlay: () -> Unit,
    onSeekTo: (Long) -> Unit,
    onSkipSeconds: (Int) -> Unit,
    onCycleSpeed: () -> Unit
) {
    val p = LocalSparcPalette.current
    val safeDuration = durationMs.coerceAtLeast(1000L)
    val progressFraction = (currentMs.toFloat() / safeDuration.toFloat()).coerceIn(0f, 1f)

    fun formatMs(ms: Long): String {
        val totalSec = (ms / 1000L).coerceAtLeast(0L)
        val m = totalSec / 60L
        val s = totalSec % 60L
        return "%02d:%02d".format(m, s)
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(p.primaryGradient)
            .padding(horizontal = 16.dp, vertical = 14.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("🎧 $title", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color.White.copy(alpha = 0.20f),
                    modifier = Modifier.clickable { onCycleSpeed() }
                ) {
                    Text(
                        text = speedLabel,
                        color = Color.White,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }
            }

            Slider(
                value = progressFraction,
                onValueChange = { frac -> onSeekTo((frac * safeDuration).toLong()) },
                colors = SliderDefaults.colors(
                    thumbColor = Color.White,
                    activeTrackColor = Color.White,
                    inactiveTrackColor = Color.White.copy(alpha = 0.30f)
                )
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "${formatMs(currentMs)} / ${formatMs(safeDuration)}",
                    color = Color.White.copy(alpha = 0.9f),
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold
                )

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = Color.White.copy(alpha = 0.18f),
                        modifier = Modifier.clickable { onSkipSeconds(-10) }
                    ) {
                        Text("-10s", color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                    }
                    IconButton(
                        onClick = onTogglePlay,
                        modifier = Modifier
                            .size(42.dp)
                            .clip(CircleShape)
                            .background(Color.White)
                    ) {
                        Icon(
                            imageVector = if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                            contentDescription = "Play/Pause Audio Summary",
                            tint = Color(0xFF0F172A)
                        )
                    }
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = Color.White.copy(alpha = 0.18f),
                        modifier = Modifier.clickable { onSkipSeconds(10) }
                    ) {
                        Text("+10s", color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SparcRoleBadgesRow(
    coreRole: UserRole,
    activityBadges: List<ActivityRoleBadge> = emptyList(),
    onLightGradient: Boolean = false
) {
    val p = LocalSparcPalette.current
    val lang = LocalAppLanguage.current
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        val roleBg = when {
            onLightGradient -> Color.White.copy(alpha = 0.22f)
            coreRole.isAdminLike -> Color(0xFFFEF3C7)
            coreRole == UserRole.SUPERVISOR -> p.primarySoft
            coreRole == UserRole.MODERATOR -> p.accentSoft
            else -> p.cardAlt
        }
        val roleText = when {
            onLightGradient -> Color.White
            coreRole.isAdminLike -> Color(0xFF92400E)
            coreRole == UserRole.SUPERVISOR -> p.primarySoftText
            coreRole == UserRole.MODERATOR -> p.accentText
            else -> p.text
        }
        Surface(
            shape = RoundedCornerShape(50),
            color = roleBg,
            border = if (!onLightGradient) BorderStroke(0.8.dp, p.border) else null
        ) {
            Text(
                text = "${coreRole.badgeEmoji} ${coreRole.shortLabel(lang)}",
                color = roleText,
                fontSize = 10.5.sp,
                fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp)
            )
        }

        activityBadges.distinct().forEach { badge ->
            Surface(
                shape = RoundedCornerShape(50),
                color = if (onLightGradient) Color.White.copy(alpha = 0.18f) else p.primarySoft
            ) {
                Text(
                    text = badge.label(lang),
                    color = if (onLightGradient) Color.White else p.primarySoftText,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp)
                )
            }
        }
    }
}

// =============================================================================
// SPARC v5.0 "Calm Academic Studio" Components
// =============================================================================

@Composable
fun SparcV5HeroCard(
    eyebrow: String?,
    title: String,
    subtitle: String?,
    progressFraction: Float? = null,
    ctaText: String,
    onCtaClick: () -> Unit,
    coverUrl: String? = null,
    coverAuthor: String = "",
    modifier: Modifier = Modifier
) {
    val p = LocalSparcPalette.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = p.primary,
        shadowElevation = if (p.isDark) 0.dp else 4.dp
    ) {
        Column(
            modifier = Modifier.padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (coverUrl != null) {
                    SparcBookCoverImage(
                        coverUrl = coverUrl,
                        title = title,
                        author = coverAuthor,
                        width = 66.dp,
                        height = 94.dp,
                        cornerRadius = 10.dp
                    )
                }
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    if (!eyebrow.isNullOrBlank()) {
                        Text(
                            text = eyebrow.uppercase(),
                            color = Color.White.copy(alpha = 0.78f),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            letterSpacing = 0.6.sp
                        )
                    }
                    Text(
                        text = title,
                        color = Color.White,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        lineHeight = 23.sp
                    )
                    if (!subtitle.isNullOrBlank()) {
                        Text(
                            text = subtitle,
                            color = Color.White.copy(alpha = 0.85f),
                            fontSize = 12.5.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
            if (progressFraction != null) {
                LinearProgressIndicator(
                    progress = { progressFraction.coerceIn(0f, 1f) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(50)),
                    color = Color(0xFFF59E0B),
                    trackColor = Color.White.copy(alpha = 0.22f)
                )
            }
            Button(
                onClick = onCtaClick,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color.White,
                    contentColor = Color(0xFF0F5132)
                ),
                contentPadding = PaddingValues(vertical = 11.dp, horizontal = 18.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(text = ctaText, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            }
        }
    }
}

@Composable
fun SparcStatTile(
    label: String,
    value: String,
    hint: String? = null,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null
) {
    val p = LocalSparcPalette.current
    Surface(
        modifier = modifier.let { m -> if (onClick != null) m.clickable { onClick() } else m },
        shape = RoundedCornerShape(SparcTokens.cardRadius),
        color = p.card,
        border = BorderStroke(0.5.dp, p.border),
        shadowElevation = if (p.isDark) 0.dp else SparcTokens.softElevation
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = label,
                fontSize = 11.5.sp,
                color = p.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = value,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = p.text
            )
            if (!hint.isNullOrBlank()) {
                Text(
                    text = hint,
                    fontSize = 11.sp,
                    color = p.muted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@Composable
fun SparcListRowItem(
    icon: ImageVector,
    title: String,
    subtitle: String? = null,
    trailingText: String? = null,
    isDanger: Boolean = false,
    onClick: () -> Unit
) {
    val p = LocalSparcPalette.current
    val tint = if (isDanger) Color(0xFFDC2626) else p.primary
    val iconBg = if (isDanger) Color(0xFFDC2626).copy(alpha = 0.12f) else p.primarySoft

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onClick() }
            .padding(horizontal = 14.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(iconBg),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = tint,
                modifier = Modifier.size(18.dp)
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = if (isDanger) Color(0xFFDC2626) else p.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    text = subtitle,
                    fontSize = 11.5.sp,
                    color = p.muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        if (!trailingText.isNullOrBlank()) {
            Text(
                text = trailingText,
                fontSize = 12.sp,
                color = p.muted,
                fontWeight = FontWeight.Medium
            )
        }
        Icon(
            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = p.muted,
            modifier = Modifier.size(18.dp)
        )
    }
}

@Composable
fun SparcThemeModeSelector(
    currentMode: String,
    onSelectMode: (String) -> Unit
) {
    val options = listOf(
        "LIGHT" to tr("লাইট", "Light"),
        "DARK" to tr("ডার্ক", "Dark"),
        "SYSTEM" to tr("সিস্টেম", "System")
    )
    val selectedIdx = options.indexOfFirst { it.first.equals(currentMode, ignoreCase = true) }
        .let { if (it < 0) 2 else it }

    SparcSegmentedPills(
        options = options.map { it.second },
        selectedIndex = selectedIdx,
        onSelect = { idx -> onSelectMode(options[idx].first) }
    )
}

private val BookCoverBitmapCache = LruCache<String, ImageBitmap>(40)

@Composable
fun SparcBookCoverImage(
    coverUrl: String,
    title: String,
    author: String = "",
    width: Dp = 74.dp,
    height: Dp = 104.dp,
    cornerRadius: Dp = 12.dp,
    modifier: Modifier = Modifier
) {
    val p = LocalSparcPalette.current
    val context = androidx.compose.ui.platform.LocalContext.current
    val cacheKey = remember(coverUrl) { coverUrl.trim() }

    var bitmapState by remember(cacheKey) {
        mutableStateOf(if (cacheKey.isNotBlank()) BookCoverBitmapCache.get(cacheKey) else null)
    }

    LaunchedEffect(cacheKey) {
        if (cacheKey.isNotBlank() && bitmapState == null) {
            val loaded = withContext(Dispatchers.IO) {
                runCatching {
                    val bytes: ByteArray? = when {
                        cacheKey.startsWith("data:image/", ignoreCase = true) && cacheKey.contains(";base64,") -> {
                            val b64 = cacheKey.substringAfter(";base64,")
                            android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
                        }
                        cacheKey.startsWith("http://", ignoreCase = true) ||
                            cacheKey.startsWith("https://", ignoreCase = true) -> {
                            val dir = File(context.cacheDir, "book_covers").apply { mkdirs() }
                            val diskFile = File(dir, "cover_${cacheKey.hashCode().toUInt()}.img")
                            if (diskFile.exists() && diskFile.length() > 128L) {
                                diskFile.readBytes()
                            } else {
                                val downloaded = URL(cacheKey).openConnection().apply {
                                    connectTimeout = 6000
                                    readTimeout = 8000
                                }.getInputStream().use { it.readBytes() }
                                if (downloaded.size > 128) {
                                    runCatching { diskFile.writeBytes(downloaded) }
                                }
                                downloaded
                            }
                        }
                        else -> File(cacheKey).takeIf { it.exists() }?.readBytes()
                    }
                    bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
                }.getOrNull()
            }
            if (loaded != null) {
                BookCoverBitmapCache.put(cacheKey, loaded)
                bitmapState = loaded
            }
        }
    }

    val shape = RoundedCornerShape(cornerRadius)
    Surface(
        modifier = modifier
            .width(width)
            .height(height),
        shape = shape,
        shadowElevation = 3.dp,
        border = BorderStroke(0.8.dp, p.border)
    ) {
        val bmp = bitmapState
        if (bmp != null) {
            Image(
                bitmap = bmp,
                contentDescription = title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        } else {
            // Crisp scholarly book jacket fallback with left spine crease, title & author
            val paletteChoices = listOf(
                androidx.compose.ui.graphics.Brush.linearGradient(
                    listOf(Color(0xFF0F5132), Color(0xFF064E3B))
                ),
                androidx.compose.ui.graphics.Brush.linearGradient(
                    listOf(Color(0xFF1E3A8A), Color(0xFF1E293B))
                ),
                androidx.compose.ui.graphics.Brush.linearGradient(
                    listOf(Color(0xFF7C2D12), Color(0xFF451A03))
                ),
                androidx.compose.ui.graphics.Brush.linearGradient(
                    listOf(Color(0xFF4C1D95), Color(0xFF1E1B4B))
                )
            )
            val jacketBrush = paletteChoices[(title.hashCode() and 0x7FFFFFFF) % paletteChoices.size]
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(jacketBrush)
            ) {
                // Book spine highlight strip
                Box(
                    modifier = Modifier
                        .fillMaxHeight()
                        .width(6.dp)
                        .background(Color.White.copy(alpha = 0.16f))
                )
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(start = 10.dp, end = 6.dp, top = 7.dp, bottom = 7.dp),
                    verticalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "SPARC",
                        color = Color(0xFFFCD34D),
                        fontSize = 7.5.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 1.sp
                    )
                    Text(
                        text = title,
                        color = Color.White,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        lineHeight = 11.5.sp,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (author.isNotBlank()) {
                        Text(
                            text = author,
                            color = Color.White.copy(alpha = 0.8f),
                            fontSize = 7.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

