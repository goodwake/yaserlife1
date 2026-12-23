import { AppSettings } from '@lib/constants/appSettings'
import type { ChatMessage } from '@lib/state/chat'
import { mmkv } from '@lib/storage/MMKV'

import { TEXTING_SKIP_TOKEN } from './Texting'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "3 hours", "2 days", "a few seconds": rounded the way a person would say it. */
export const describeGap = (ms: number) => {
    const minutes = Math.round(ms / 60000)
    if (minutes < 1) return 'less than a minute'
    if (minutes < 60) return minutes === 1 ? '1 minute' : `${minutes} minutes`
    const hours = Math.round(minutes / 60)
    if (hours < 24) return hours === 1 ? 'about an hour' : `about ${hours} hours`
    const days = Math.round(hours / 24)
    return days === 1 ? 'about a day' : `about ${days} days`
}

const clock = (date: Date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

const describeNow = (now: Date) =>
    `${WEEKDAYS[now.getDay()]}, ${now.toLocaleDateString([], {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    })}, ${clock(now)}`

const sentAt = (message: ChatMessage) => {
    const swipe = message.swipes.find((item) => item.active) ?? message.swipes[0]
    return swipe?.send_date ? new Date(swipe.send_date) : undefined
}

/** Tells the model what time it is now and how long the chat has been quiet. */
const timeRules = (messages: ChatMessage[], userName: string) => {
    const now = new Date()
    const lines = [
        `Right now it is ${describeNow(now)} (the user's local time). ` +
            'Every message in the chat starts with the time it was sent, in square brackets. ' +
            'Notice the time of day and how long the gaps between messages are, and react to them ' +
            'like a person would. Never write those timestamps in your own messages.',
    ]
    const dated = messages.filter((item) => item.id >= 0 && sentAt(item))
    const last = dated.at(-1)
    const lastFromUser = [...dated].reverse().find((item) => item.is_user)
    if (last) {
        const when = sentAt(last)!
        lines.push(
            `The last message before this turn was sent ${describeGap(now.getTime() - when.getTime())} ago, at ${clock(when)}.`
        )
    }
    if (lastFromUser && lastFromUser !== last) {
        const when = sentAt(lastFromUser)!
        lines.push(
            `${userName}'s last message was ${describeGap(now.getTime() - when.getTime())} ago.`
        )
    }
    return lines.join(' ')
}

/** Adds the texting and time rules to the system prompt when those settings are on. */
export const withTextingPrompt = (
    systemPrompt: string,
    characterName: string,
    context: { messages?: ChatMessage[]; userName?: string } = {}
) => {
    const rules: string[] = []
    if (mmkv.getBoolean(AppSettings.TimeAwareness))
        rules.push(timeRules(context.messages ?? [], context.userName ?? 'The user'))
    if (mmkv.getBoolean(AppSettings.TextingMode))
        rules.push(
            `${characterName} is texting in a messaging app. Write like a real person texting: ` +
                'usually 1 to 4 short separate texts per turn, not one long paragraph. ' +
                'Put an empty line between texts; each block becomes its own chat bubble. ' +
                'No narration or actions in asterisks unless the conversation already uses them.'
        )
    if (mmkv.getBoolean(AppSettings.IdleFollowUp))
        rules.push(
            `If the newest message in the chat is already yours, the other person has not answered yet. ` +
                'You may send a short follow-up text, like a person double-texting, only if it fits. ' +
                `If it doesn't fit, reply with exactly ${TEXTING_SKIP_TOKEN} and nothing else.`
        )
    if (!rules.length) return systemPrompt
    return [systemPrompt, ...rules].filter((part) => part.trim()).join('\n\n')
}
