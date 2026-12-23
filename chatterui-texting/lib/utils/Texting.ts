import { create } from 'zustand'

// Texting mode: one stored reply is drawn as several chat bubbles, split on blank lines.
// The saved message stays whole, so history, swipes, regenerate and TTS are unchanged.

export const TEXTING_SKIP_TOKEN = '[skip]'

// With time awareness, the model sees "[Tue Dec 23 2026 7:34:12 AM]" before each message and
// sometimes copies it into its reply. Those copies are removed.
const ECHOED_TIMESTAMP =
    /^[ \t]*\[(Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*[ ,][^\]\n]{0,40}\][ \t]*\n?/gim
export const stripTimestamps = (text: string) => text.replace(ECHOED_TIMESTAMP, '')

const OPEN_TAG = /<(think|thinking|seed:think)\b[^>]*>/i
const CLOSE_TAG = /<\/(think|thinking|seed:think)>/i

/**
 * Pulls model thinking out of reply text, for models (like DeepSeek reasoners) whose thinking
 * leaks into the answer: whole <think>...</think> blocks, a reply that starts inside thinking
 * and only has the closing tag, and an opening tag still waiting for its close while streaming.
 */
export const stripThinking = (
    input: string,
    /** Text before this point was already there (Continue), so it is never treated as thinking. */
    from = 0
): { text: string; thinking: string } => {
    const kept = (input ?? '').slice(0, from)
    let text = (input ?? '').slice(from)
    const thinking: string[] = []
    // Starts inside thinking: everything before an orphan closing tag is thinking.
    const close = text.match(CLOSE_TAG)
    const open = text.match(OPEN_TAG)
    if (close?.index !== undefined && (open?.index === undefined || open.index > close.index)) {
        thinking.push(text.slice(0, close.index))
        text = text.slice(close.index + close[0].length)
    }
    // Complete blocks, and a final unclosed block.
    for (;;) {
        const start = text.match(OPEN_TAG)
        if (start?.index === undefined) break
        const rest = text.slice(start.index + start[0].length)
        const end = rest.match(CLOSE_TAG)
        if (end?.index === undefined) {
            thinking.push(rest)
            text = text.slice(0, start.index)
            break
        }
        thinking.push(rest.slice(0, end.index))
        text = text.slice(0, start.index) + rest.slice(end.index + end[0].length)
    }
    return {
        text: stripTimestamps(kept + text).trim(),
        thinking: thinking
            .map((part) => part.trim())
            .filter(Boolean)
            .join('\n\n'),
    }
}

const isSkip = (text: string) => text.trim().toLowerCase() === TEXTING_SKIP_TOKEN

/** Split text into separate texts on blank lines, never inside a ``` code block. */
export const splitTexts = (text: string): string[] => {
    const parts: string[] = []
    let current: string[] = []
    let inFence = false
    const push = () => {
        const joined = current.join('\n').trim()
        if (joined && !isSkip(joined)) parts.push(joined)
        current = []
    }
    for (const line of stripThinking(text).text.split('\n')) {
        if (line.trim().startsWith('```')) inFence = !inFence
        if (!inFence && line.trim() === '') {
            push()
            continue
        }
        current.push(line)
    }
    push()
    return parts
}

/** Joins texts back the way they are stored. */
export const joinTexts = (texts: string[]) => texts.join('\n\n')

/** How long the "typing" dots show before a text appears, in ms. */
export const typingDelay = (text: string) => Math.min(3500, Math.max(700, 300 + text.length * 30))

type RevealState = {
    /** The reply whose texts are still being revealed one by one, if any. */
    chatId?: number
    swipeId?: number
    entryId?: number
    revealed: number
    total: number
    /** True once every text of the newest reply is on screen and nothing is generating. */
    settled: boolean
    set: (changes: Partial<Omit<RevealState, 'set'>>) => void
}

export const useTextingRevealStore = create<RevealState>()((set) => ({
    chatId: undefined,
    swipeId: undefined,
    entryId: undefined,
    revealed: 0,
    total: 0,
    settled: true,
    set: (changes) => set(changes),
}))
