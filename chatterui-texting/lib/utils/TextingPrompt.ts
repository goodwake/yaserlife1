import { AppSettings } from '@lib/constants/appSettings'
import { mmkv } from '@lib/storage/MMKV'

import { TEXTING_SKIP_TOKEN } from './Texting'

/** Adds the texting rules to the system prompt when texting mode or follow-ups are on. */
export const withTextingPrompt = (systemPrompt: string, characterName: string) => {
    const rules: string[] = []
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
