/**
 * Strict Finite State Machine for LiveAvatar WebRTC Interview Sessions
 */

export type InterviewFSMState =
    | 'PRE_JOIN'
    | 'CONNECTING'
    | 'AI_SPEAKING'
    | 'LISTENING'
    | 'THINKING'
    | 'COMPLETED'
    | 'ERROR';

const ALLOWED_TRANSITIONS: Record<InterviewFSMState, InterviewFSMState[]> = {
    PRE_JOIN: ['CONNECTING', 'ERROR'],
    CONNECTING: ['AI_SPEAKING', 'LISTENING', 'ERROR', 'PRE_JOIN'],
    AI_SPEAKING: ['LISTENING', 'THINKING', 'COMPLETED', 'ERROR', 'PRE_JOIN'],
    LISTENING: ['THINKING', 'AI_SPEAKING', 'COMPLETED', 'ERROR', 'PRE_JOIN'],
    THINKING: ['AI_SPEAKING', 'LISTENING', 'COMPLETED', 'ERROR', 'PRE_JOIN'],
    COMPLETED: ['PRE_JOIN'],
    ERROR: ['PRE_JOIN', 'CONNECTING'],
};

export function canTransitionFSM(from: InterviewFSMState, to: InterviewFSMState): boolean {
    if (from === to) return true;
    return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function getFSMStatusLabel(state: InterviewFSMState): string {
    switch (state) {
        case 'PRE_JOIN':
            return 'Ready to connect';
        case 'CONNECTING':
            return 'Connecting to Ananya Sharma...';
        case 'AI_SPEAKING':
            return 'Ananya is speaking';
        case 'LISTENING':
            return 'Listening...';
        case 'THINKING':
            return 'Ananya is thinking...';
        case 'COMPLETED':
            return 'Interview completed';
        case 'ERROR':
            return 'Connection interrupted';
    }
}
