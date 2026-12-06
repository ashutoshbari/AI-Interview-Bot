import type { AvatarAIState } from '@/components/FemaleInterviewerAvatar';
import type { AvatarGestureState } from './AvatarAnimationController';

export type InterviewState =
    | 'PREPARING'
    | 'SPEAKING'
    | 'LISTENING'
    | 'TRANSCRIBING'
    | 'EVALUATING'
    | 'THINKING'
    | 'READY'
    | 'COMPLETED'
    | 'ERROR'
    | 'RECOVERING';

const STATE_TO_AVATAR: Record<InterviewState, AvatarAIState> = {
    PREPARING: 'preparing',
    SPEAKING: 'speaking',
    LISTENING: 'listening',
    TRANSCRIBING: 'transcribing',
    EVALUATING: 'evaluating',
    THINKING: 'thinking',
    READY: 'idle',
    COMPLETED: 'completed',
    ERROR: 'error',
    RECOVERING: 'recovering',
};

const STATE_LABELS: Record<InterviewState, string> = {
    PREPARING: 'Ananya is preparing the question...',
    SPEAKING: 'Ananya is speaking...',
    LISTENING: 'Listening — Speak freely when ready',
    TRANSCRIBING: 'Processing your spoken answer...',
    EVALUATING: 'Ananya is reviewing your response...',
    THINKING: 'Preparing the next follow-up...',
    READY: 'Click Enable Audio & Microphone to begin',
    COMPLETED: 'Interview complete — generating your report',
    ERROR: 'Attention required — please check connection or microphone',
    RECOVERING: 'Reconnecting your AI interviewer...',
};

export function toAvatarAIState(state: InterviewState): AvatarAIState {
    return STATE_TO_AVATAR[state] ?? 'idle';
}

export function getInterviewStatusText(state: InterviewState): string {
    return STATE_LABELS[state] ?? 'Ready';
}

export function toGestureForInterviewState(state: InterviewState, stage?: string): AvatarGestureState {
    switch (state) {
        case 'SPEAKING':
            if (stage === 'greeting' || stage === 'introduction') return 'GREETING';
            if (stage === 'closing') return 'CLOSING';
            return 'SPEAKING';
        case 'LISTENING':
        case 'TRANSCRIBING':
            return 'LISTENING';
        case 'PREPARING':
        case 'EVALUATING':
        case 'THINKING':
            return 'THINKING';
        case 'COMPLETED':
            return 'CLOSING';
        case 'READY':
        case 'ERROR':
        case 'RECOVERING':
        default:
            return 'IDLE';
    }
}

export class InterviewStateManager {
    private current: InterviewState = 'PREPARING';

    public getState(): InterviewState {
        return this.current;
    }

    public transition(next: InterviewState): InterviewState {
        this.current = next;
        return this.current;
    }

    public isCapturingVoice(): boolean {
        return this.current === 'LISTENING';
    }

    public isBusy(): boolean {
        return (
            this.current === 'PREPARING' ||
            this.current === 'TRANSCRIBING' ||
            this.current === 'EVALUATING' ||
            this.current === 'THINKING'
        );
    }
}
