import { abortGeneration } from '@lib/engine/generation/runtime'
import { generationForChat, useGenerationState } from '@lib/engine/generation/state'
import { submitMessage } from '@lib/engine/Inference'
import { Chats } from '@lib/state/chat'
import { Logger } from '@lib/state/Logger'
import {
    joinTexts,
    splitTexts,
    TEXTING_SKIP_TOKEN,
    useTextingRevealStore,
} from '@lib/utils/Texting'

const waitForIdle = (chatId: number, timeoutMs = 10000) =>
    new Promise<void>((resolve) => {
        if (!generationForChat(chatId)) return resolve()
        const timer = setTimeout(() => {
            unsubscribe()
            resolve()
        }, timeoutMs)
        const unsubscribe = useGenerationState.subscribe(() => {
            if (generationForChat(chatId)) return
            clearTimeout(timer)
            unsubscribe()
            resolve()
        })
    })

/**
 * The user texted while the character was still "typing": stop the reply and keep only the
 * texts that were already on screen, as if the character got cut off.
 */
export const interruptReply = async (chatId: number) => {
    const reveal = useTextingRevealStore.getState()
    const ours = !reveal.settled && reveal.chatId === chatId
    const pendingSwipe = ours ? reveal.swipeId : undefined
    const pendingEntry = ours ? reveal.entryId : undefined
    const keep = reveal.revealed
    if (generationForChat(chatId)) {
        await abortGeneration(chatId)
        await waitForIdle(chatId)
    }
    if (pendingSwipe === undefined || pendingEntry === undefined) return
    try {
        const swipe = Chats.db.query.swipe(pendingSwipe)
        if (!swipe) return
        const kept = splitTexts(swipe.swipe).slice(0, keep)
        const attachments = Chats.db.query.messageAttachments(pendingEntry)
        if (kept.length === 0 && attachments.length === 0) {
            Chats.actions.deleteMessage(pendingEntry)
        } else {
            const reasoning = Chats.db.query.reasoning(pendingSwipe)?.content ?? ''
            await Chats.actions.editSwipe(pendingSwipe, { text: joinTexts(kept), reasoning })
        }
    } catch (error) {
        Logger.warn('Could not trim the interrupted reply')
        Logger.warn(error)
    } finally {
        useTextingRevealStore.getState().set({ settled: true })
    }
}

/** The character texts again on its own, without a new user message. */
export const sendFollowUp = async (chatId: number) => {
    const accepted = await submitMessage(chatId, { text: '' })
    if (!accepted) return false
    // messageIds is ordered newest first, so this is the follow-up just created.
    const followUpId = Chats.db.live.messageIds(chatId).sync()?.[0]?.id
    await waitForIdle(chatId, 120000)
    if (followUpId === undefined) return true
    try {
        // The model may answer with the skip token (or nothing) to stay quiet: remove it.
        const swipe = Chats.db.live.activeSwipe(followUpId).sync()
        if (!swipe) return false
        const text = swipe.swipe.trim()
        if (!text || text.toLowerCase() === TEXTING_SKIP_TOKEN) {
            Chats.actions.deleteMessage(followUpId)
            return false
        }
    } catch (error) {
        Logger.warn(error)
    }
    return true
}
