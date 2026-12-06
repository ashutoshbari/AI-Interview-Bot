'use client';

import { useEffect, useRef, useState } from 'react';
import { LipSyncEngine } from '@/lib/LipSyncEngine';
import {
    AvatarAnimationController,
    type AvatarGestureState,
} from '@/lib/AvatarAnimationController';
import AvatarRenderer, { type AvatarRendererTelemetry } from './AvatarRenderer';
import type { AvatarAIState } from './FemaleInterviewerAvatar';

export interface ThreeAvatarTelemetry extends AvatarRendererTelemetry {}

export interface ThreeAvatarInterviewerProps {
    aiState: AvatarAIState;
    stage?: string;
    interviewerName?: string;
    userAudioLevel?: number;
    isUserSpeaking?: boolean;
    statusDetail?: string;
    lipSyncEngine?: LipSyncEngine | null;
    animationController?: AvatarAnimationController | null;
    onTelemetry?: (telemetry: ThreeAvatarTelemetry) => void;
}

const STATE_BADGE: Record<AvatarAIState, { label: string; dot: string; statusText: string }> = {
    preparing: {
        label: 'Preparing',
        dot: 'bg-cyan-400 animate-pulse',
        statusText: 'Ananya is preparing the next question...',
    },
    speaking: {
        label: 'Speaking',
        dot: 'bg-purple-400 animate-pulse',
        statusText: 'Ananya is speaking...',
    },
    listening: {
        label: 'Listening',
        dot: 'bg-cyan-400 animate-ping',
        statusText: 'Listening to your response...',
    },
    transcribing: {
        label: 'Capturing',
        dot: 'bg-sky-400 animate-pulse',
        statusText: 'Processing your spoken answer...',
    },
    evaluating: {
        label: 'Evaluating',
        dot: 'bg-indigo-400 animate-pulse',
        statusText: 'Ananya is reviewing your response...',
    },
    thinking: {
        label: 'Thinking',
        dot: 'bg-indigo-400 animate-pulse',
        statusText: 'Formulating next follow-up...',
    },
    recovering: {
        label: 'Reconnecting',
        dot: 'bg-amber-400 animate-pulse',
        statusText: 'Reconnecting audio session...',
    },
    completed: {
        label: 'Completed',
        dot: 'bg-emerald-400',
        statusText: 'Thank you for completing the interview.',
    },
    error: {
        label: 'Notice',
        dot: 'bg-rose-400',
        statusText: 'Please check microphone or audio settings.',
    },
    idle: {
        label: 'Ready',
        dot: 'bg-emerald-400',
        statusText: 'Click Enable Audio & Microphone to start.',
    },
};

function mapAIStateToGesture(aiState: AvatarAIState, stage?: string): AvatarGestureState {
    switch (aiState) {
        case 'speaking':
            if (stage === 'greeting' || stage === 'introduction') return 'GREETING';
            if (stage === 'closing') return 'CLOSING';
            return 'SPEAKING';
        case 'listening':
        case 'transcribing':
            return 'LISTENING';
        case 'preparing':
        case 'evaluating':
        case 'thinking':
            return 'THINKING';
        case 'completed':
            return 'CLOSING';
        case 'idle':
        case 'recovering':
        case 'error':
        default:
            return 'IDLE';
    }
}

export default function ThreeAvatarInterviewer({
    aiState,
    stage,
    interviewerName = 'Ananya Sharma',
    userAudioLevel = 0,
    isUserSpeaking = false,
    statusDetail,
    lipSyncEngine,
    animationController,
    onTelemetry,
}: ThreeAvatarInterviewerProps) {
    const [webglSupported, setWebglSupported] = useState(true);
    const [assetLoading, setAssetLoading] = useState(true);
    const [activeViseme, setActiveViseme] = useState('sil');
    const [speechAmp, setSpeechAmp] = useState(0);

    const lipSyncRef = useRef<LipSyncEngine>(lipSyncEngine ?? new LipSyncEngine());
    if (lipSyncEngine) lipSyncRef.current = lipSyncEngine;

    const animCtrlRef = useRef<AvatarAnimationController>(animationController ?? new AvatarAnimationController());
    if (animationController) animCtrlRef.current = animationController;

    const prevAiStateRef = useRef<AvatarAIState>(aiState);
    useEffect(() => {
        const prev = prevAiStateRef.current;
        prevAiStateRef.current = aiState;
        if (prev !== aiState) {
            if (aiState === 'evaluating' || (prev === 'listening' && aiState === 'preparing')) {
                animCtrlRef.current.triggerTransient('ACKNOWLEDGING', 1500);
            } else if (aiState === 'completed') {
                animCtrlRef.current.triggerTransient('CLOSING', 3500);
            }
        }
    }, [aiState]);

    const badge = STATE_BADGE[aiState] || STATE_BADGE.idle;
    const isSpeaking = aiState === 'speaking';
    const isListening = aiState === 'listening' || aiState === 'transcribing';
    const isPreparing = aiState === 'preparing' || aiState === 'thinking' || aiState === 'evaluating';
    const gestureState = mapAIStateToGesture(aiState, stage);

    if (!webglSupported) {
        return (
            <div className="glass-card rounded-3xl p-6 border border-[var(--border)] bg-[var(--surface)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${badge.dot}`} />
                        <span className="text-sm font-bold text-[var(--text-primary)]">{interviewerName}</span>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-500/15 text-[var(--text-secondary)]">
                        Voice Mode (WebGL Unavailable)
                    </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                    3D WebGL acceleration is disabled on this device. Continuing with full AI voice and live transcript.
                </p>
                <p className="text-xs font-medium text-[var(--primary)]">{statusDetail || badge.statusText}</p>
            </div>
        );
    }

    return (
        <div className="relative rounded-3xl overflow-hidden border border-[var(--border)] shadow-xl bg-slate-950/95">
            <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] min-h-[250px] max-h-[450px]">
                <AvatarRenderer
                    gestureState={gestureState}
                    userAudioLevel={userAudioLevel}
                    isUserSpeaking={isUserSpeaking}
                    lipSyncEngine={lipSyncRef.current}
                    animationController={animCtrlRef.current}
                    onAssetStateChange={({ loading, webglSupported: supported }) => {
                        setAssetLoading(loading);
                        setWebglSupported(supported);
                    }}
                    onTelemetry={(telemetry) => {
                        setActiveViseme(telemetry.activeViseme);
                        setSpeechAmp(telemetry.audioAmplitude);
                        onTelemetry?.(telemetry);
                    }}
                />

                {assetLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 backdrop-blur-sm gap-2.5 pointer-events-none">
                        <div className="w-9 h-9 rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin" />
                        <span className="text-xs font-medium text-slate-200">Initializing Interview Studio...</span>
                    </div>
                )}

                <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 pointer-events-none">
                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-white text-[11px] font-semibold shadow-sm">
                        <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
                        <span>{badge.label}</span>
                    </div>
                </div>

                <div className="absolute top-3 right-3 pointer-events-none">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/15 text-[10px] font-medium text-slate-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        Live Interview
                    </span>
                </div>

                <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent flex flex-wrap items-end justify-between gap-3 pointer-events-none">
                    <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                            <span className="text-sm sm:text-base font-bold text-white tracking-tight">
                                {interviewerName}
                            </span>
                            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/35 border border-indigo-400/30 text-indigo-100">
                                AI Technical Interviewer
                            </span>
                        </div>
                        <p className="text-xs text-slate-200/95 font-medium">
                            {statusDetail || badge.statusText}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15">
                        <div className="flex items-center gap-0.5 h-4">
                            {[0.55, 0.9, 1.0, 0.75, 0.5].map((weight, i) => {
                                const level = isSpeaking
                                    ? Math.max(0.25, speechAmp)
                                    : isListening
                                        ? Math.min(1, userAudioLevel * 1.4)
                                        : isPreparing
                                            ? 0.25
                                            : 0.08;
                                const hPx = Math.max(3, Math.round(level * weight * 15));
                                return (
                                    <span
                                        key={i}
                                        className={`w-1 rounded-full transition-all duration-75 ${
                                            isSpeaking
                                                ? 'bg-purple-400'
                                                : isListening
                                                    ? 'bg-cyan-400'
                                                    : 'bg-slate-400/70'
                                        }`}
                                        style={{ height: `${hPx}px` }}
                                    />
                                );
                            })}
                        </div>
                        <span className="text-[10px] font-mono text-slate-300">
                            {isSpeaking
                                ? `speaking (${activeViseme})`
                                : isListening
                                    ? isUserSpeaking
                                        ? 'mic active'
                                        : 'listening'
                                    : isPreparing
                                        ? 'processing'
                                        : badge.label.toLowerCase()}
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
}
