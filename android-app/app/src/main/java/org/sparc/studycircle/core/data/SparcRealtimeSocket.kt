package org.sparc.studycircle.core.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Lightweight Phoenix Channels v1 WebSocket listener for instant real-time
 * database change push (`postgres_changes` on `public` schema).
 *
 * Whenever any live table changes on the server (new book/chapter, wallet approval,
 * mentor grading, peer poke, debate comment, direct message), triggers a 500ms
 * debounced workspace refresh without polling!
 */
class SparcRealtimeSocket(
    private val scope: CoroutineScope,
    private val baseUrlProvider: () -> String,
    private val anonKeyProvider: () -> String,
    private val accessTokenProvider: () -> String?,
    private val onRemoteChange: () -> Unit,
    private val onStatusChanged: (Boolean) -> Unit = {}
) {
    private val wsHttp = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS) // Keep WebSocket stream open indefinitely
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var socket: WebSocket? = null
    private var heartbeatJob: Job? = null
    private var reconnectJob: Job? = null
    private var debounceJob: Job? = null
    private val refCounter = AtomicInteger(1)
    private val shouldStayConnected = AtomicBoolean(false)
    private var retryAttempt = 0

    fun connect() {
        shouldStayConnected.set(true)
        if (socket != null) return
        openSocketInternal()
    }

    fun disconnect() {
        shouldStayConnected.set(false)
        reconnectJob?.cancel()
        heartbeatJob?.cancel()
        debounceJob?.cancel()
        socket?.close(1000, "Client closed")
        socket = null
        onStatusChanged(false)
    }

    private fun openSocketInternal() {
        val rawBase = baseUrlProvider().trim().trimEnd('/')
        val anonKey = anonKeyProvider().trim()
        if (rawBase.isBlank() || anonKey.isBlank() || !shouldStayConnected.get()) return

        val wsBase = when {
            rawBase.startsWith("https://", ignoreCase = true) -> "wss://" + rawBase.substring(8)
            rawBase.startsWith("http://", ignoreCase = true) -> "ws://" + rawBase.substring(7)
            else -> "wss://$rawBase"
        }
        val wsUrl = "$wsBase/realtime/v1/websocket?apikey=$anonKey&vsn=1.0.0"

        val req = Request.Builder().url(wsUrl).build()
        socket = wsHttp.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                retryAttempt = 0
                onStatusChanged(true)
                sendJoinPayload(webSocket)
                startHeartbeatLoop(webSocket)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (text.contains("\"postgres_changes\"") ||
                    text.contains("\"INSERT\"") ||
                    text.contains("\"UPDATE\"") ||
                    text.contains("\"DELETE\"")
                ) {
                    scheduleDebouncedRefresh()
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                handleDisconnect()
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                handleDisconnect()
            }
        })
    }

    private fun sendJoinPayload(ws: WebSocket) {
        val token = accessTokenProvider()?.takeIf { it.isNotBlank() } ?: anonKeyProvider().trim()
        val ref = refCounter.getAndIncrement().toString()
        val joinMsg = buildJsonObject {
            put("topic", "realtime:public")
            put("event", "phx_join")
            put("ref", ref)
            put(
                "payload",
                buildJsonObject {
                    put(
                        "config",
                        buildJsonObject {
                            put(
                                "postgres_changes",
                                JsonArray(
                                    listOf(
                                        buildJsonObject {
                                            put("event", "*")
                                            put("schema", "public")
                                        }
                                    )
                                )
                            )
                        }
                    )
                    put("access_token", JsonPrimitive(token))
                }
            )
        }.toString()
        ws.send(joinMsg)
    }

    private fun startHeartbeatLoop(ws: WebSocket) {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            while (isActive && shouldStayConnected.get()) {
                delay(25_000L)
                val hb = buildJsonObject {
                    put("topic", "phoenix")
                    put("event", "heartbeat")
                    put("payload", buildJsonObject {})
                    put("ref", refCounter.getAndIncrement().toString())
                }.toString()
                if (!ws.send(hb)) break
            }
        }
    }

    private fun scheduleDebouncedRefresh() {
        debounceJob?.cancel()
        debounceJob = scope.launch {
            delay(500L)
            onRemoteChange()
        }
    }

    private fun handleDisconnect() {
        heartbeatJob?.cancel()
        socket = null
        onStatusChanged(false)
        if (!shouldStayConnected.get()) return
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            val backoffMs = when (retryAttempt++) {
                0 -> 2_500L
                1 -> 5_000L
                else -> 12_000L
            }
            delay(backoffMs)
            if (shouldStayConnected.get()) {
                openSocketInternal()
            }
        }
    }
}
