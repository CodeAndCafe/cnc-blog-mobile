package com.codeandcafe.blog

import java.util.Locale

/**
 * Thread-safe process-wide state store tracking active Android Chat Bubbles (with LRU
 * non-expanded eviction) and bounded per-conversation message history for [ChatBubbleManager].
 */
internal object ChatBubbleStateStore {

    private const val MAX_TRACKED_CONVERSATIONS = 50

    private val historyLock = Any()
    private val recentMessageHistory = LinkedHashMap<String, ArrayDeque<ChatBubbleManager.HistoryEntry>>()

    private val activeBubblesLock = Any()
    private val activeBubbles = LinkedHashMap<String, ChatBubbleManager.ActiveBubbleRecord>()

    private val plainNotificationsLock = Any()
    private val plainNotifications =
        LinkedHashMap<String, ChatBubbleManager.ActiveBubbleRecord>()

    /** Remembers the latest message shown as a normal (non-bubble) notification. */
    fun trackPlainNotification(record: ChatBubbleManager.ActiveBubbleRecord) {
        val cleanId = record.conversationId.trim()
        if (cleanId.isEmpty()) return
        synchronized(plainNotificationsLock) {
            plainNotifications.remove(cleanId)
            plainNotifications[cleanId] = record.copy(conversationId = cleanId)
            while (plainNotifications.size > MAX_TRACKED_CONVERSATIONS) {
                plainNotifications.remove(plainNotifications.keys.first())
            }
        }
    }

    fun getPlainNotification(conversationId: String): ChatBubbleManager.ActiveBubbleRecord? {
        return synchronized(plainNotificationsLock) { plainNotifications[conversationId.trim()] }
    }

    fun removePlainNotification(conversationId: String): Boolean {
        return synchronized(plainNotificationsLock) {
            plainNotifications.remove(conversationId.trim()) != null
        }
    }

    fun clearPlainNotifications(): List<String> {
        return synchronized(plainNotificationsLock) {
            val keys = ArrayList(plainNotifications.keys)
            plainNotifications.clear()
            keys
        }
    }

    fun trackActiveBubble(
        record: ChatBubbleManager.ActiveBubbleRecord,
        expandedConversationIds: Set<String> = emptySet(),
        maxActive: Int = ChatBubbleManager.MAX_ACTIVE_BUBBLES,
    ): String? {
        val cleanId = record.conversationId.trim()
        if (cleanId.isEmpty()) return null
        val limit = maxActive.coerceAtLeast(1)
        return synchronized(activeBubblesLock) {
            if (activeBubbles.containsKey(cleanId)) {
                activeBubbles.remove(cleanId)
                activeBubbles[cleanId] = record.copy(conversationId = cleanId)
                return@synchronized null
            }
            var evictedId: String? = null
            if (activeBubbles.size >= limit) {
                val candidate = activeBubbles.keys.firstOrNull { it !in expandedConversationIds }
                    ?: activeBubbles.keys.firstOrNull()
                if (candidate != null) {
                    activeBubbles.remove(candidate)
                    evictedId = candidate
                }
            }
            activeBubbles[cleanId] = record.copy(conversationId = cleanId)
            evictedId
        }
    }

    fun updateActiveBubbleRecord(record: ChatBubbleManager.ActiveBubbleRecord): Boolean {
        val cleanId = record.conversationId.trim()
        if (cleanId.isEmpty()) return false
        return synchronized(activeBubblesLock) {
            if (!activeBubbles.containsKey(cleanId)) {
                false
            } else {
                activeBubbles[cleanId] = record.copy(conversationId = cleanId)
                true
            }
        }
    }

    fun getActiveBubbleRecord(conversationId: String): ChatBubbleManager.ActiveBubbleRecord? {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return null
        return synchronized(activeBubblesLock) {
            activeBubbles[cleanId]
        }
    }

    fun isBubbleActive(conversationId: String): Boolean {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return false
        return synchronized(activeBubblesLock) {
            activeBubbles.containsKey(cleanId)
        }
    }

    fun getActiveBubbleIds(): List<String> {
        return synchronized(activeBubblesLock) {
            ArrayList(activeBubbles.keys)
        }
    }

    fun getActiveBubbleIdsJson(): String {
        val ids = getActiveBubbleIds()
        val escaped = ids.joinToString(",") { quoteJsonString(it) }
        return "[$escaped]"
    }

    fun removeActiveBubble(conversationId: String): Boolean {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return false
        return synchronized(activeBubblesLock) {
            activeBubbles.remove(cleanId) != null
        }
    }

    fun clearActiveBubbles(): List<String> {
        return synchronized(activeBubblesLock) {
            val keys = ArrayList(activeBubbles.keys)
            activeBubbles.clear()
            keys
        }
    }

    fun recordMessageHistory(
        conversationId: String,
        senderName: String,
        senderKey: String,
        text: String,
        timestampMs: Long,
    ): List<ChatBubbleManager.HistoryEntry> {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return emptyList()
        val entry = ChatBubbleManager.HistoryEntry(
            senderName = senderName,
            senderKey = senderKey,
            text = text,
            timestampMs = timestampMs,
        )
        return synchronized(historyLock) {
            val deque = recentMessageHistory.remove(cleanId) ?: ArrayDeque()
            val last = deque.lastOrNull()
            val isExactDuplicate = last != null &&
                last.senderName == entry.senderName &&
                last.text == entry.text &&
                last.timestampMs == entry.timestampMs
            if (!isExactDuplicate) {
                deque.addLast(entry)
                while (deque.size > ChatBubbleManager.MAX_HISTORY_MESSAGES_PER_CONVERSATION) {
                    deque.removeFirst()
                }
            }
            if (recentMessageHistory.size >= MAX_TRACKED_CONVERSATIONS) {
                val oldestKey = recentMessageHistory.keys.firstOrNull()
                if (oldestKey != null) {
                    recentMessageHistory.remove(oldestKey)
                }
            }
            recentMessageHistory[cleanId] = deque
            ArrayList(deque)
        }
    }

    fun getMessageHistory(conversationId: String): List<ChatBubbleManager.HistoryEntry> {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return emptyList()
        return synchronized(historyLock) {
            recentMessageHistory[cleanId]?.let { ArrayList(it) } ?: emptyList()
        }
    }

    fun clearMessageHistory(conversationId: String) {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return
        synchronized(historyLock) {
            recentMessageHistory.remove(cleanId)
        }
    }

    fun clearAllMessageHistory(): List<String> {
        return synchronized(historyLock) {
            val keys = ArrayList(recentMessageHistory.keys)
            recentMessageHistory.clear()
            keys
        }
    }

    private fun quoteJsonString(value: String): String {
        val sb = StringBuilder(value.length + 2)
        sb.append('"')
        for (ch in value) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) {
                    sb.append(String.format(Locale.US, "\\u%04x", ch.code))
                } else {
                    sb.append(ch)
                }
            }
        }
        sb.append('"')
        return sb.toString()
    }
}
