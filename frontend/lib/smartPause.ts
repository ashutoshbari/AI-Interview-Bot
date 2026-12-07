/**
 * Smart Pause Detection for Live Conversational Turn-Taking
 *
 * Avoids interrupting candidates mid-thought:
 * - Trailing incomplete connectors ("and", "so", "actually", "let me think", "because", "um", "uh") -> 2800ms
 * - Complete sentences / punctuation -> 1400ms
 * - Extended silence before speaking -> 15000ms gentle check-in
 */

export const SMART_PAUSE_COMPLETE_MS = 1400;
export const SMART_PAUSE_MID_THOUGHT_MS = 2800;
export const SMART_PAUSE_IDLE_CHECKIN_MS = 15000;

const MID_THOUGHT_ENDINGS = [
    'let me think',
    'give me a second',
    'for example',
    'such as',
    'kind of',
    'sort of',
    'i mean',
    'you know',
    'and',
    'so',
    'actually',
    'because',
    'but',
    'or',
    'um',
    'uh',
    'hmm',
    'well',
    'like',
    'basically',
    'meaning',
    'which',
    'where',
    'when',
    'while',
    'then',
];

export interface PauseAnalysis {
    isMidThought: boolean;
    timeoutMs: number;
    wordCount: number;
}

export function analyzePauseTiming(transcript: string): PauseAnalysis {
    const cleaned = (transcript || '').trim();
    const words = cleaned.split(/\s+/).filter(Boolean);
    const wordCount = words.length;

    if (!cleaned) {
        return { isMidThought: false, timeoutMs: SMART_PAUSE_COMPLETE_MS, wordCount: 0 };
    }

    const lowerNoEndPunct = cleaned.toLowerCase().replace(/[,:;\-]+$/, '').trim();
    const endedWithSentenceStop = /[.?!]$/.test(cleaned);

    const endsWithConnector = MID_THOUGHT_ENDINGS.some((phrase) => {
        if (lowerNoEndPunct === phrase) return true;
        return lowerNoEndPunct.endsWith(` ${phrase}`);
    });

    const tooShortWithoutSentenceStop = wordCount < 4 && !endedWithSentenceStop;
    const isMidThought = endsWithConnector || tooShortWithoutSentenceStop;

    return {
        isMidThought,
        timeoutMs: isMidThought ? SMART_PAUSE_MID_THOUGHT_MS : SMART_PAUSE_COMPLETE_MS,
        wordCount,
    };
}
