import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'

import { AppSettings } from '@lib/constants/appSettings'
import { useChatGenerating } from '@lib/engine/generation/hooks'
import { canStartGeneration } from '@lib/engine/generation/scheduler'
import { sendFollowUp } from '@lib/engine/Texting'
import { useAppModeStore } from '@lib/state/AppMode'
import { Chats } from '@lib/state/chat'
import { useChatInputTextStore } from '@lib/state/components/ChatInput'
import { Logger } from '@lib/state/Logger'
import { useTextingRevealStore } from '@lib/utils/Texting'

/** Most texts the character may send in a row before it waits for the user. */
const MAX_TEXTS_IN_A_ROW = 3

/** Chats where the character chose to stay quiet; cleared once the user writes again. */
const quietChats = new Set<number>()

/** Messages from the character since the user's last message, or -1 if the user never wrote. */
const trailingCharacterMessages = (chatId: number) => {
    const ids = Chats.db.live.messageIds(chatId).sync() ?? []
    let count = 0
    for (const { id } of ids) {
        const message = Chats.db.live.message(id).sync()
        if (!message) continue
        if (message.is_user) return count
        count++
        if (count > MAX_TEXTS_IN_A_ROW) return count
    }
    return -1
}

/**
 * Idle follow-up: while the chat is open and the user hasn't answered for a while,
 * the character may text again on its own (or answer [skip] and stay quiet).
 */
export const useIdleFollowUp = (chatId: number, updatedAt: unknown) => {
    const [enabled] = useMMKVBoolean(AppSettings.IdleFollowUp)
    const generating = useChatGenerating(chatId)
    const draft = useChatInputTextStore((state) => state.text.trim().length > 0)
    const revealing = useTextingRevealStore((state) => !state.settled && state.chatId === chatId)
    const [active, setActive] = useState(AppState.currentState === 'active')

    useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) =>
            setActive(state === 'active')
        )
        return () => subscription.remove()
    }, [])

    useEffect(() => {
        if (!enabled || !active || generating || draft || revealing) return
        const trailing = trailingCharacterMessages(chatId)
        if (trailing === 0) quietChats.delete(chatId)
        if (quietChats.has(chatId)) return
        if (trailing < 1 || trailing >= MAX_TEXTS_IN_A_ROW) return
        // First follow-up after 1.5 to 3 minutes, the next one after twice that.
        const delay = (90 + Math.random() * 90) * 1000 * trailing
        const timer = setTimeout(() => {
            const mode = useAppModeStore.getState().appMode
            if (!canStartGeneration(chatId, mode)) return
            void sendFollowUp(chatId)
                .then((sent) => {
                    if (!sent) quietChats.add(chatId)
                })
                .catch(Logger.stackTrace)
        }, delay)
        return () => clearTimeout(timer)
    }, [enabled, active, generating, draft, revealing, chatId, updatedAt])
}
