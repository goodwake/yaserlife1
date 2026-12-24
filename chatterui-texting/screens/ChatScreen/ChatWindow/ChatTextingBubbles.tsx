import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pressable, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import AnimatedEllipsis from '@components/text/AnimatedEllipsis'
import ThemedMarkdown from '@components/text/markdown/ThemedMarkdown'
import { AppSettings } from '@lib/constants/appSettings'
import { useSwipeGeneration } from '@lib/engine/generation/hooks'
import { finishGeneration } from '@lib/engine/generation/lifecycle'
import { getGenerationRuntime } from '@lib/engine/generation/runtime'
import { isActiveGeneration } from '@lib/engine/generation/state'
import { useTextFilter } from '@lib/hooks/TextFilter'
import { useChatBubbleStyle } from '@lib/hooks/useChatBubbleStyle'
import { ChatMessage } from '@lib/state/chat'
import { useChatActionsState } from '@lib/state/components/ChatControls'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { splitTexts, stripThinking, typingDelay, useTextingRevealStore } from '@lib/utils/Texting'

import { useMessageActionAnchor } from './ChatActionAnchor'
import ChatAttachments from './ChatAttachments'
import { useChatEditorStore } from './ChatEditor'
import ChatReasoning from './ChatReasoning'
import ChatSwipes from './ChatSwipes'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

type TextBubbleProps = {
    text: string
    isUser: boolean
    align: 'flex-start' | 'flex-end'
    animate: boolean
    entry?: ChatMessage
    onPress: () => void
    onLongPress: () => void
}

/**
 * One text. Memoised so that while a reply streams, texts already on screen are not drawn
 * (and their markdown parsed) again for every new token.
 */
const TextBubble = memo(function TextBubble({
    text,
    isUser,
    align,
    animate,
    entry,
    onPress,
    onLongPress,
}: TextBubbleProps) {
    const { spacing } = Theme.useTheme()
    const bubbleStyle = useChatBubbleStyle(isUser)
    return (
        <AnimatedPressable
            entering={animate ? FadeIn.duration(200) : undefined}
            onPress={onPress}
            onLongPress={onLongPress}
            style={[bubbleStyle, { alignSelf: align, maxWidth: '100%' }]}>
            <View style={{ paddingHorizontal: spacing.m, paddingVertical: spacing.sm }}>
                <ThemedMarkdown>{text}</ThemedMarkdown>
                {entry && entry.attachments.length > 0 && <ChatAttachments entry={entry} />}
            </View>
        </AnimatedPressable>
    )
})

const continuedFrom = (generationId: number) => {
    try {
        return getGenerationRuntime(generationId).swipeChanges?.resetLength ?? 0
    } catch {
        return 0
    }
}

type ChatTextingBubblesProps = {
    entry: ChatMessage
    isGenerating: boolean
    isLastMessage: boolean
    isGreeting: boolean
}

/**
 * Texting mode: draws one stored reply as several bubbles, one per text (split on blank lines).
 * For a new reply, texts appear one at a time with typing dots in between.
 */
const ChatTextingBubbles: React.FC<ChatTextingBubblesProps> = ({
    entry,
    isGenerating,
    isLastMessage,
    isGreeting,
}) => {
    const { t } = useTranslation()
    const { spacing } = Theme.useTheme()
    const bubbleStyle = useChatBubbleStyle(entry.is_user)
    const anchorRef = useMessageActionAnchor(entry.id)
    const [alternate] = useMMKVBoolean(AppSettings.AlternatingChatMode)
    const [showThinking] = useMMKVBoolean(AppSettings.ShowThinking)
    const swipe = entry.swipes[0]
    const swipeId = swipe?.id ?? -1

    const { setShowOptions } = useChatActionsState(
        useShallow((state) => ({ setShowOptions: state.setActiveIndex }))
    )
    const showEditor = useChatEditorStore((state) => state.show)

    const generation = useSwipeGeneration(swipeId)
    const generatingThis = !!generation && isActiveGeneration(generation) && isGenerating
    const rawText = generation && !generation.persisted ? generation.text : (swipe?.swipe ?? '')
    // On Continue, the text that was already there is never treated as thinking.
    const keepFrom = generation && !generation.persisted ? continuedFrom(generation.id) : 0
    const cleaned = stripThinking(rawText, keepFrom)
    const filtered = useTextFilter(cleaned.text)
    const texts = splitTexts(filtered.result)
    // Thinking never becomes a text bubble. With "Show thinking" on, it sits above the texts,
    // collapsed until tapped.
    const leaked = cleaned.thinking
    const reasoning = showThinking
        ? [generation ? generation.reasoning : swipe?.reasoning?.content, leaked]
              .filter((part) => part?.trim())
              .join('\n\n')
        : ''

    // Only a reply that is generated while this chat is open gets the typing animation.
    const paced = isLastMessage && !entry.is_user
    const [animate, setAnimate] = useState(paced && generatingThis)
    const [revealed, setRevealed] = useState(paced && generatingThis ? 0 : texts.length)
    const wasGenerating = useRef(generatingThis)

    useEffect(() => {
        if (paced && generatingThis && !wasGenerating.current) {
            // A new generation (send, regenerate or follow-up) started on this bubble.
            setAnimate(true)
            setRevealed(0)
        }
        wasGenerating.current = generatingThis
    }, [paced, generatingThis])

    // While streaming, the newest text may still be half written, so it is not shown yet.
    const complete = generatingThis ? Math.max(0, texts.length - 1) : texts.length
    const shown = animate ? Math.min(revealed, complete) : texts.length

    useEffect(() => {
        if (!animate || revealed >= complete) return
        const timer = setTimeout(
            () => setRevealed((value) => value + 1),
            typingDelay(texts[revealed] ?? '')
        )
        return () => clearTimeout(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [animate, revealed, complete])

    const typing = animate && (generatingThis || shown < texts.length)
    const settled = !generatingThis && shown >= texts.length

    const setReveal = useTextingRevealStore((state) => state.set)
    useEffect(() => {
        if (!paced) return
        setReveal({
            chatId: entry.chat_id,
            swipeId: swipeId,
            entryId: entry.id,
            revealed: shown,
            total: texts.length,
            settled: settled,
        })
    }, [paced, swipeId, entry.id, entry.chat_id, shown, texts.length, settled, setReveal])

    useEffect(
        () => () => {
            // Leaving the chat (or this bubble no longer being the newest) ends the reveal.
            const state = useTextingRevealStore.getState()
            if (state.entryId === entry.id) state.set({ settled: true })
        },
        [entry.id, paced]
    )

    const onPress = useCallback(
        () => setShowOptions(isGenerating ? undefined : entry.id, entry),
        [setShowOptions, isGenerating, entry]
    )
    const onLongPress = useCallback(() => {
        if (!isGenerating) showEditor(entry.id)
    }, [showEditor, isGenerating, entry.id])

    if (!swipe) return
    const align: 'flex-start' | 'flex-end' = entry.is_user && alternate ? 'flex-end' : 'flex-start'
    const showSwipe = !entry.is_user && isLastMessage
    const visible = texts.slice(0, shown)

    return (
        <View>
            <Animated.View ref={anchorRef} collapsable={false} style={{ rowGap: 4 }}>
                {reasoning ? (
                    <View style={[bubbleStyle, { alignSelf: 'stretch' }]}>
                        <ChatReasoning content={reasoning} generating={generatingThis} />
                    </View>
                ) : null}
                {visible.map((text, index) => (
                    <TextBubble
                        key={`${swipeId}-${index}`}
                        text={text}
                        isUser={entry.is_user}
                        align={align}
                        animate={animate}
                        entry={index === visible.length - 1 ? entry : undefined}
                        onPress={onPress}
                        onLongPress={onLongPress}
                    />
                ))}
                {visible.length === 0 && !typing && entry.attachments.length > 0 && (
                    <Pressable
                        onPress={onPress}
                        onLongPress={onLongPress}
                        style={[bubbleStyle, { alignSelf: align, padding: spacing.m }]}>
                        <ChatAttachments entry={entry} />
                    </Pressable>
                )}
                {typing && (
                    <Animated.View
                        entering={FadeIn.duration(150)}
                        style={[
                            bubbleStyle,
                            {
                                alignSelf: align,
                                justifyContent: 'center',
                                paddingHorizontal: spacing.l,
                            },
                        ]}>
                        <AnimatedEllipsis />
                    </Animated.View>
                )}
                {generation?.error && !generation.persisted && (
                    <ThemedButton
                        label={t('common.actions.save')}
                        onPress={() => {
                            void finishGeneration(generation.id, 'failed').catch(Logger.stackTrace)
                        }}
                    />
                )}
            </Animated.View>
            {showSwipe && (
                <View style={{ marginTop: 4 }}>
                    <ChatSwipes swipe={swipe} isGenerating={isGenerating} isGreeting={isGreeting} />
                </View>
            )}
        </View>
    )
}

export default ChatTextingBubbles
