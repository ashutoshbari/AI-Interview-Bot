'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    LiveAvatarSession,
    SessionEvent,
    AgentEventsEnum,
} from '@heygen/liveavatar-web-sdk';
import { SimliClient, LogLevel } from 'simli-client';
import { useMicVAD } from '@ricky0123/vad-react';
import {
    Mic,
    MicOff,
    PhoneOff,
    MessageSquare,
    Send,
    Sparkles,
    AlertTriangle,
    RotateCcw,
    Video,
    Square,
    ShieldCheck,
    Clock,
    PanelRightClose,
    PanelRightOpen,
    CheckCircle2,
    AudioLines,
    Volume2,
    Code2,
    PanelLeftClose,
    PanelLeftOpen,
} from 'lucide-react';
import {
    bootstrapAvatarStudio,
    createAvatarSession,
    createSimliSession,
    endAvatarSession,
    getAvatarCapabilities,
    ProviderUnavailableError,
    streamAnanyaCompletion,
    synthesizeTtsWithVisemes,
    transcribeAudio,
    type AnanyaMetaPayload,
    type CodeSubmitResponse,
    type CodingRoundBootstrap,
} from '@/lib/api';
import CodingWorkspace from '@/components/coding/CodingWorkspace';
import { DeepgramSttClient } from '@/lib/deepgramStt';
import { StudioSttClient } from '@/lib/studioSpeech';
import {
    type InterviewFSMState,
    canTransitionFSM,
    getFSMStatusLabel,
} from '@/lib/InterviewFSM';
import {
    analyzePauseTiming,
    SMART_PAUSE_IDLE_CHECKIN_MS,
} from '@/lib/smartPause';

export interface TranscriptEntry {
    id: string;
    speaker: 'ananya' | 'candidate';
    text: string;
    stage?: string;
    timestamp: string;
}

export interface LiveAvatarStageProps {
    candidateId?: number;
    secureToken?: string;
    candidateName: string;
    position?: string;
    initialStage?: string;
    onInterviewComplete: (candidateId?: number) => void;
    onStageChange?: (stage: string) => void;
    onFinishEarly?: () => Promise<void>;
}

const INTERVIEW_STAGES = [
    { key: 'greeting', label: 'Intro' },
    { key: 'resume_based', label: 'Resume' },
    { key: 'project_deep_dive', label: 'Projects' },
    { key: 'core_technical', label: 'Technical' },
    { key: 'problem_solving', label: 'Problem Solving' },
    { key: 'coding', label: 'Coding' },
    { key: 'debugging', label: 'Follow-Up' },
    { key: 'behavioral', label: 'Behavioral' },
    { key: 'closing', label: 'Closing' },
];

function normalizeStageKey(stage: string): string {
    if (stage === 'background') return 'resume_based';
    if (stage === 'technical') return 'core_technical';
    if (stage === 'candidate_questions') return 'closing';
    return stage;
}

const AVATAR_PERSONAS = [
    {
        id: 'a6d08e06-038a-4b32-84ae-b02e0f0f1140',
        label: 'Zahra • Neural Video',
        subtitle: 'Recommended HD WebRTC',
    },
    {
        id: 'f735e62c-dce7-4c0b-8e85-1c7e21774c45',
        label: 'Sara • Neural Video',
        subtitle: 'Warm Conversational WebRTC',
    },
    {
        id: '8b1a04c8-b548-452f-bf7f-04907ea9720f',
        label: 'Lina • Neural Video',
        subtitle: 'Sharp Technical Interviewer',
    },
] as const;

type AvatarPersonaId = (typeof AVATAR_PERSONAS)[number]['id'];

async function decodeBase64AudioToSimliPcm16(
    base64Audio: string,
    sharedCtx?: AudioContext | null
): Promise<{ pcmBytes: Uint8Array; durationMs: number }> {
    const binary = atob(base64Audio);
    const compressed = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        compressed[i] = binary.charCodeAt(i);
    }

    const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
        throw new Error('Web Audio API unavailable');
    }

    const canReuse = Boolean(sharedCtx && sharedCtx.state !== 'closed');
    const decodeCtx = canReuse ? (sharedCtx as AudioContext) : new AudioCtx();
    try {
        const decoded = await decodeCtx.decodeAudioData(compressed.buffer.slice(0));
        const targetRate = 16000;
        const targetSamples = Math.max(1, Math.ceil(decoded.duration * targetRate));
        const offline = new OfflineAudioContext(1, targetSamples, targetRate);
        const src = offline.createBufferSource();
        src.buffer = decoded;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        const rawSamples = rendered.getChannelData(0);

        // Trim leading/trailing dead silence while keeping a 40ms breath pad
        const silenceThresh = 0.008;
        let startIdx = 0;
        while (startIdx < rawSamples.length - 1 && Math.abs(rawSamples[startIdx]) <= silenceThresh) {
            startIdx++;
        }
        let endIdx = rawSamples.length - 1;
        while (endIdx > startIdx && Math.abs(rawSamples[endIdx]) <= silenceThresh) {
            endIdx--;
        }
        const padSamples = 640; // 40ms @ 16kHz
        startIdx = Math.max(0, startIdx - padSamples);
        endIdx = Math.min(rawSamples.length - 1, endIdx + padSamples);
        const trimmed =
            endIdx > startIdx ? rawSamples.subarray(startIdx, endIdx + 1) : rawSamples;

        // Normalize speech level so Simli's lip-sync articulates every syllable crisply
        let peak = 0;
        for (let i = 0; i < trimmed.length; i++) {
            const absVal = Math.abs(trimmed[i]);
            if (absVal > peak) peak = absVal;
        }
        const gain = peak > 0.02 ? Math.min(2.2, 0.86 / peak) : 1.0;
        const fadeSamples = Math.min(96, Math.floor(trimmed.length / 4)); // 6ms anti-click fade

        const int16 = new Int16Array(trimmed.length);
        for (let i = 0; i < trimmed.length; i++) {
            let env = 1.0;
            if (fadeSamples > 0) {
                if (i < fadeSamples) env = i / fadeSamples;
                else if (i >= trimmed.length - fadeSamples) {
                    env = (trimmed.length - 1 - i) / fadeSamples;
                }
            }
            const s = Math.max(-1, Math.min(1, trimmed[i] * gain * env));
            int16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
        }

        return {
            pcmBytes: new Uint8Array(int16.buffer),
            durationMs: Math.max(400, Math.round((trimmed.length / targetRate) * 1000)),
        };
    } finally {
        if (!canReuse) {
            decodeCtx.close().catch(() => {});
        }
    }
}

function encodeFloat32Wav(samples: Float32Array, sampleRate: number = 16000): Blob {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) {
            view.setUint8(offset + i, str.charCodeAt(i));
        }
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    let offset = 44;
    for (let i = 0; i < samples.length; i++, offset += 2) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(offset, s < 0 ? s * 32768 : s * 32767, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
}

function formatElapsed(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function LiveAvatarStage({
    candidateId,
    secureToken,
    candidateName,
    position = 'Software Engineer',
    initialStage = 'greeting',
    onInterviewComplete,
    onStageChange,
    onFinishEarly,
}: LiveAvatarStageProps) {
    const [fsm, setFsm] = useState<InterviewFSMState>('CONNECTING');
    const [activeMode, setActiveMode] = useState<'liveavatar' | 'simli' | 'voice'>('simli');
    const [resolvedPosition, setResolvedPosition] = useState(position);
    const [isMuted, setIsMuted] = useState(false);
    const [chatOpen, setChatOpen] = useState(true);
    const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
    const [liveInterim, setLiveInterim] = useState('');
    const [committedUtterance, setCommittedUtterance] = useState('');
    const [ananyaCaption, setAnanyaCaption] = useState('');
    const [audioLevel, setAudioLevel] = useState(0);
    const [currentStage, setCurrentStage] = useState(initialStage);
    const [questionNumber, setQuestionNumber] = useState(1);
    const [maxQuestions, setMaxQuestions] = useState(12);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [errorState, setErrorState] = useState<{
        title: string;
        message: string;
        missingKeys?: string[];
        allowTextFallback?: boolean;
    } | null>(null);
    const [typedFallback, setTypedFallback] = useState('');
    const [endingSession, setEndingSession] = useState(false);
    const [usingRecorderFallback, setUsingRecorderFallback] = useState(false);
    const [isManualRecording, setIsManualRecording] = useState(false);
    const [transcribingManual, setTranscribingManual] = useState(false);
    const [modeNotice, setModeNotice] = useState<string | null>(null);
    const [selectedPersona, setSelectedPersona] = useState<AvatarPersonaId>('a6d08e06-038a-4b32-84ae-b02e0f0f1140');
    const [audioBlocked, setAudioBlocked] = useState(false);
    const [handsFreeVoiceActive, setHandsFreeVoiceActive] = useState(false);
    const audioBlockedRef = useRef(false);
    const setAudioBlockedSafe = useCallback((blocked: boolean) => {
        audioBlockedRef.current = blocked;
        setAudioBlocked(blocked);
    }, []);

    // Live Coding Round state
    const [codingRound, setCodingRound] = useState<CodingRoundBootstrap | null>(null);
    const [codingOpen, setCodingOpen] = useState(false);
    const [codingNotice, setCodingNotice] = useState<string | null>(null);
    const [mobileCodingView, setMobileCodingView] = useState<'interviewer' | 'code'>('code');
    const [leftCollapsed, setLeftCollapsed] = useState(false);
    const [codingCollapsed, setCodingCollapsed] = useState(false);
    const [splitLeftPct, setSplitLeftPct] = useState(46);
    const codingOpenRef = useRef(false);
    codingOpenRef.current = codingOpen;
    const splitContainerRef = useRef<HTMLDivElement | null>(null);
    const isResizingRef = useRef(false);

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const simliAudioRef = useRef<HTMLAudioElement | null>(null);
    const simliClientRef = useRef<SimliClient | null>(null);
    const simliStreamCancelRef = useRef<(() => void) | null>(null);
    const simliTurnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const simliEchoGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const simliSpeakMinEndAtRef = useRef<number>(0);
    const simliStreamingDoneRef = useRef<boolean>(true);
    const simliTurnActiveRef = useRef<boolean>(false);
    const simliRemainingMsRef = useRef<number>(0);
    const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
    const sessionRef = useRef<LiveAvatarSession | null>(null);
    const sessionMetaRef = useRef<{
        sessionId: string | null;
        sessionToken: string | null;
    }>({ sessionId: null, sessionToken: null });
    const activeModeRef = useRef<'liveavatar' | 'simli' | 'voice'>('simli');
    const selectedPersonaRef = useRef<AvatarPersonaId>('a6d08e06-038a-4b32-84ae-b02e0f0f1140');
    const micStreamRef = useRef<MediaStream | null>(null);
    const deepgramRef = useRef<DeepgramSttClient | null>(null);
    const studioSttRef = useRef<StudioSttClient | null>(null);
    const completionAbortRef = useRef<AbortController | null>(null);
    const ttsAbortRef = useRef<AbortController | null>(null);
    const studioAudioRef = useRef<HTMLAudioElement | null>(null);
    const fsmRef = useRef<InterviewFSMState>('CONNECTING');
    const currentQuestionOrderRef = useRef<number | undefined>(undefined);
    const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const idleCheckinSentRef = useRef(false);
    const committedTextRef = useRef('');
    const interimTextRef = useRef('');
    const isMutedRef = useRef(false);
    const sessionEpochRef = useRef(0);
    const simliAudioWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const simliAudioFallbackActiveRef = useRef<boolean>(false);
    const aiSpeakStartedAtRef = useRef<number>(0);
    const bargeInFramesRef = useRef<number>(0);
    const interruptedByVoiceRef = useRef<boolean>(false);
    const interruptBotNowRef = useRef<() => void>(() => {});
    const lastSpokenTextRef = useRef<string>('');
    const pendingReplayTextRef = useRef<string | null>(null);
    const speakReplyRef = useRef<(text: string) => void>(() => {});
    const audioUnlockCtxRef = useRef<AudioContext | null>(null);
    const pendingAudioUnlockRef = useRef<(() => Promise<void>) | null>(null);
    const completionTriggeredRef = useRef(false);
    const onInterviewCompleteRef = useRef(onInterviewComplete);
    onInterviewCompleteRef.current = onInterviewComplete;
    const onStageChangeRef = useRef(onStageChange);
    onStageChangeRef.current = onStageChange;
    const onFinishEarlyRef = useRef(onFinishEarly);
    onFinishEarlyRef.current = onFinishEarly;
    const runAnanyaTurnRef = useRef<
        (answerText?: string, opts?: { codingCompleted?: boolean; codingSubmissionId?: number }) => Promise<void>
    >(async () => {});

    const transitionFSM = useCallback((next: InterviewFSMState) => {
        if (next === 'AI_SPEAKING' && fsmRef.current !== 'AI_SPEAKING') {
            aiSpeakStartedAtRef.current = performance.now();
            bargeInFramesRef.current = 0;
            interruptedByVoiceRef.current = false;
        }
        setFsm((prev) => {
            if (!canTransitionFSM(prev, next)) {
                return prev;
            }
            fsmRef.current = next;
            return next;
        });
    }, []);

    // Live session timer
    useEffect(() => {
        if (fsm === 'PRE_JOIN' || fsm === 'COMPLETED' || fsm === 'ERROR') return;
        const timer = setInterval(() => {
            setElapsedSeconds((prev) => prev + 1);
        }, 1000);
        return () => clearInterval(timer);
    }, [fsm]);

    // Auto-scroll transcript to newest message
    useEffect(() => {
        if (transcriptScrollRef.current) {
            transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
        }
    }, [transcripts, liveInterim, committedUtterance]);

    const appendTranscript = useCallback(
        (speaker: 'ananya' | 'candidate', text: string, stage?: string) => {
            const clean = text.trim();
            if (!clean) return;
            setTranscripts((prev) => {
                if (
                    prev.length > 0 &&
                    prev[prev.length - 1].speaker === speaker &&
                    prev[prev.length - 1].text === clean
                ) {
                    return prev;
                }
                return [
                    ...prev,
                    {
                        id: `${speaker}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        speaker,
                        text: clean,
                        stage,
                        timestamp: new Date().toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                        }),
                    },
                ];
            });
        },
        []
    );

    const clearTurnTimers = useCallback(() => {
        if (pauseTimerRef.current) {
            clearTimeout(pauseTimerRef.current);
            pauseTimerRef.current = null;
        }
        if (idleTimerRef.current) {
            clearTimeout(idleTimerRef.current);
            idleTimerRef.current = null;
        }
    }, []);

    const setSttPaused = useCallback((paused: boolean) => {
        deepgramRef.current?.setPaused(paused);
        studioSttRef.current?.setPaused(paused);
    }, []);

    const getSimliLkRoom = useCallback((simli: SimliClient | null) => {
        if (!simli) return null;
        return (
            (
                simli as unknown as {
                    connection?: {
                        pc?: {
                            startAudio?: () => Promise<void>;
                            canPlaybackAudio?: boolean;
                            on?: (ev: string, cb: (...args: unknown[]) => void) => void;
                        };
                    };
                }
            )?.connection?.pc ?? null
        );
    }, []);

    const hasLiveSimliAudioStream = useCallback((el: HTMLAudioElement | null): boolean => {
        if (!el) return false;
        const stream = el.srcObject as MediaStream | null;
        if (!stream || typeof stream.getAudioTracks !== 'function') return false;
        const hasLiveTrack = stream
            .getAudioTracks()
            .some((t) => t.readyState === 'live' && t.enabled);
        return hasLiveTrack && !el.paused && !el.muted && el.volume > 0;
    }, []);

    const stopStudioSpeech = useCallback(() => {
        ttsAbortRef.current?.abort();
        ttsAbortRef.current = null;
        pendingAudioUnlockRef.current = null;
        simliTurnActiveRef.current = false;
        simliAudioFallbackActiveRef.current = false;
        if (simliAudioRef.current) {
            simliAudioRef.current.muted = true;
        }
        if (simliAudioWatchdogRef.current) {
            clearTimeout(simliAudioWatchdogRef.current);
            simliAudioWatchdogRef.current = null;
        }
        if (studioAudioRef.current) {
            studioAudioRef.current.onended = null;
            studioAudioRef.current.onerror = null;
            studioAudioRef.current.pause();
            studioAudioRef.current.src = '';
            studioAudioRef.current = null;
        }
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            try {
                window.speechSynthesis.cancel();
            } catch {
                // Ignore
            }
        }
        if (simliStreamCancelRef.current) {
            simliStreamCancelRef.current();
            simliStreamCancelRef.current = null;
        }
        if (simliTurnTimerRef.current) {
            clearTimeout(simliTurnTimerRef.current);
            simliTurnTimerRef.current = null;
        }
        if (simliEchoGuardTimerRef.current) {
            clearTimeout(simliEchoGuardTimerRef.current);
            simliEchoGuardTimerRef.current = null;
        }
        simliStreamingDoneRef.current = true;
        simliRemainingMsRef.current = 0;
        simliSpeakMinEndAtRef.current = 0;
        try {
            simliClientRef.current?.ClearBuffer();
        } catch {
            // Ignore Simli buffer clear error
        }
    }, []);

    const scheduleIdleCheckInRef = useRef<() => void>(() => {});

    const speakInVoiceMode = useCallback(
        async (text: string, epoch: number) => {
            const clean = text.trim();
            if (!clean) {
                transitionFSM('LISTENING');
                setSttPaused(isMutedRef.current);
                scheduleIdleCheckInRef.current();
                return;
            }

            stopStudioSpeech();
            clearTurnTimers();
            lastSpokenTextRef.current = clean;
            setSttPaused(true);
            setAnanyaCaption(clean);
            transitionFSM('AI_SPEAKING');

            const controller = new AbortController();
            ttsAbortRef.current = controller;

            const finishSpeaking = () => {
                if (sessionEpochRef.current !== epoch || completionTriggeredRef.current) return;
                if (fsmRef.current === 'AI_SPEAKING') {
                    simliTurnActiveRef.current = false;
                    transitionFSM('LISTENING');
                    simliEchoGuardTimerRef.current = setTimeout(() => {
                        simliEchoGuardTimerRef.current = null;
                        if (sessionEpochRef.current === epoch && fsmRef.current === 'LISTENING') {
                            setSttPaused(isMutedRef.current);
                            scheduleIdleCheckInRef.current();
                        }
                    }, 220);
                }
            };

            const fallbackBrowserSpeech = () => {
                if (
                    typeof window === 'undefined' ||
                    !('speechSynthesis' in window) ||
                    controller.signal.aborted ||
                    sessionEpochRef.current !== epoch
                ) {
                    finishSpeaking();
                    return;
                }
                try {
                    window.speechSynthesis.cancel();
                    const utter = new SpeechSynthesisUtterance(clean);
                    const voices = window.speechSynthesis.getVoices();
                    const preferred =
                        voices.find((v) => /en-IN/i.test(v.lang) && /female|neerja|heera|raveena/i.test(v.name)) ||
                        voices.find((v) => /en-IN/i.test(v.lang)) ||
                        voices.find((v) => /female|samantha|victoria|karen|zira/i.test(v.name)) ||
                        voices[0];
                    if (preferred) utter.voice = preferred;
                    utter.rate = 0.98;
                    utter.pitch = 1.03;
                    utter.onend = finishSpeaking;
                    utter.onerror = finishSpeaking;
                    window.speechSynthesis.speak(utter);
                } catch {
                    finishSpeaking();
                }
            };

            try {
                const tts = await synthesizeTtsWithVisemes(clean, controller.signal);
                if (controller.signal.aborted || sessionEpochRef.current !== epoch) return;

                if (!tts.audio_base64) {
                    fallbackBrowserSpeech();
                    return;
                }

                const audio = new Audio(`data:${tts.mime_type || 'audio/mpeg'};base64,${tts.audio_base64}`);
                audio.muted = false;
                audio.volume = 1.0;
                studioAudioRef.current = audio;

                audio.onended = finishSpeaking;
                audio.onerror = () => fallbackBrowserSpeech();

                try {
                    if (audioUnlockCtxRef.current && audioUnlockCtxRef.current.state === 'suspended') {
                        await audioUnlockCtxRef.current.resume().catch(() => {});
                    }
                    aiSpeakStartedAtRef.current = performance.now();
                    bargeInFramesRef.current = 0;
                    await audio.play();
                    setAudioBlockedSafe(false);
                    pendingReplayTextRef.current = null;
                } catch (playErr) {
                    const errName = (playErr as Error)?.name || '';
                    if (errName === 'NotAllowedError') {
                        setAudioBlockedSafe(true);
                        pendingReplayTextRef.current = clean;
                        pendingAudioUnlockRef.current = async () => {
                            if (
                                studioAudioRef.current === audio &&
                                !controller.signal.aborted &&
                                sessionEpochRef.current === epoch
                            ) {
                                await audio.play();
                                setAudioBlockedSafe(false);
                                pendingReplayTextRef.current = null;
                            }
                        };
                    } else {
                        fallbackBrowserSpeech();
                    }
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') return;
                fallbackBrowserSpeech();
            }
        },
        [clearTurnTimers, setAudioBlockedSafe, setSttPaused, stopStudioSpeech, transitionFSM]
    );

    const speakInSimliMode = useCallback(
        async (text: string, epoch: number) => {
            const clean = text.trim();
            if (!clean) {
                transitionFSM('LISTENING');
                setSttPaused(isMutedRef.current);
                scheduleIdleCheckInRef.current();
                return;
            }

            stopStudioSpeech();
            clearTurnTimers();
            lastSpokenTextRef.current = clean;
            simliAudioFallbackActiveRef.current = false;
            if (simliAudioRef.current) {
                simliAudioRef.current.muted = false;
                simliAudioRef.current.volume = 1.0;
            }
            setSttPaused(true);
            setAnanyaCaption(clean);
            transitionFSM('AI_SPEAKING');

            const controller = new AbortController();
            ttsAbortRef.current = controller;

            const finishSimliTurn = () => {
                if (sessionEpochRef.current !== epoch || completionTriggeredRef.current) return;
                if (
                    studioAudioRef.current &&
                    !studioAudioRef.current.paused &&
                    !studioAudioRef.current.ended
                ) {
                    return;
                }
                if (simliAudioWatchdogRef.current) {
                    clearTimeout(simliAudioWatchdogRef.current);
                    simliAudioWatchdogRef.current = null;
                }
                if (fsmRef.current === 'AI_SPEAKING') {
                    simliTurnActiveRef.current = false;
                    transitionFSM('LISTENING');
                    simliEchoGuardTimerRef.current = setTimeout(() => {
                        simliEchoGuardTimerRef.current = null;
                        if (sessionEpochRef.current === epoch && fsmRef.current === 'LISTENING') {
                            setSttPaused(isMutedRef.current);
                            scheduleIdleCheckInRef.current();
                        }
                    }, 220);
                }
            };

            try {
                const tts = await synthesizeTtsWithVisemes(clean, controller.signal);
                if (controller.signal.aborted || sessionEpochRef.current !== epoch) return;
                const simli = simliClientRef.current;
                if (!tts.audio_base64 || !simli) {
                    await speakInVoiceMode(clean, epoch);
                    return;
                }

                const { pcmBytes, durationMs } = await decodeBase64AudioToSimliPcm16(
                    tts.audio_base64,
                    audioUnlockCtxRef.current
                );
                if (controller.signal.aborted || sessionEpochRef.current !== epoch) return;

                // Ensure LiveKit WebRTC <audio> element is unmuted & unlocked before streaming
                const lkRoom = getSimliLkRoom(simli);
                const ensureSimliAudioPlaying = async () => {
                    if (audioUnlockCtxRef.current && audioUnlockCtxRef.current.state === 'suspended') {
                        await audioUnlockCtxRef.current.resume().catch(() => {});
                    }
                    try {
                        await lkRoom?.startAudio?.();
                    } catch {
                        // Continue to HTMLAudioElement check
                    }
                    if (simliAudioRef.current && !simliAudioFallbackActiveRef.current) {
                        simliAudioRef.current.muted = false;
                        simliAudioRef.current.volume = 1.0;
                        if (simliAudioRef.current.srcObject) {
                            await simliAudioRef.current.play();
                        }
                    }
                    if (lkRoom?.canPlaybackAudio === false) {
                        throw new DOMException(
                            'LiveKit audio playback blocked by browser autoplay policy',
                            'NotAllowedError'
                        );
                    }
                    setAudioBlockedSafe(false);
                };

                let autoplayBlockedNow = false;
                try {
                    await ensureSimliAudioPlaying();
                } catch (playErr) {
                    if (
                        (playErr as Error)?.name === 'NotAllowedError' ||
                        lkRoom?.canPlaybackAudio === false
                    ) {
                        autoplayBlockedNow = true;
                    }
                }

                if (
                    !autoplayBlockedNow &&
                    typeof navigator !== 'undefined' &&
                    navigator.userActivation &&
                    !navigator.userActivation.hasBeenActive &&
                    audioUnlockCtxRef.current?.state === 'suspended'
                ) {
                    autoplayBlockedNow = true;
                }

                if (autoplayBlockedNow) {
                    setAudioBlockedSafe(true);
                    pendingReplayTextRef.current = clean;
                    pendingAudioUnlockRef.current = ensureSimliAudioPlaying;
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
                    return;
                }
                pendingReplayTextRef.current = null;

                // Fallback watchdog: if Simli LiveKit audio track isn't attached/playing,
                // mute simliAudioRef (zero echo) and play synthesized Edge/Gemini TTS locally.
                const startLocalSimliAudioFallback = async () => {
                    if (
                        controller.signal.aborted ||
                        sessionEpochRef.current !== epoch ||
                        simliAudioFallbackActiveRef.current ||
                        !tts.audio_base64
                    ) {
                        return;
                    }
                    simliAudioFallbackActiveRef.current = true;
                    if (simliAudioRef.current) {
                        simliAudioRef.current.muted = true;
                    }
                    const fallbackAudio = new Audio(
                        `data:${tts.mime_type || 'audio/mpeg'};base64,${tts.audio_base64}`
                    );
                    fallbackAudio.muted = false;
                    fallbackAudio.volume = 1.0;
                    studioAudioRef.current = fallbackAudio;
                    fallbackAudio.onended = () => {
                        if (studioAudioRef.current === fallbackAudio) {
                            studioAudioRef.current = null;
                        }
                        finishSimliTurn();
                    };
                    fallbackAudio.onerror = () => {
                        if (studioAudioRef.current === fallbackAudio) {
                            studioAudioRef.current = null;
                        }
                    };
                    try {
                        await fallbackAudio.play();
                        setAudioBlockedSafe(false);
                        pendingReplayTextRef.current = null;
                    } catch (fbErr) {
                        if ((fbErr as Error)?.name === 'NotAllowedError') {
                            setAudioBlockedSafe(true);
                            pendingReplayTextRef.current = clean;
                            pendingAudioUnlockRef.current = ensureSimliAudioPlaying;
                        }
                    }
                };

                const watchdogDelayMs = hasLiveSimliAudioStream(simliAudioRef.current) ? 1200 : 450;
                simliAudioWatchdogRef.current = setTimeout(() => {
                    simliAudioWatchdogRef.current = null;
                    if (controller.signal.aborted || sessionEpochRef.current !== epoch) return;
                    if (
                        !hasLiveSimliAudioStream(simliAudioRef.current) ||
                        lkRoom?.canPlaybackAudio === false
                    ) {
                        void startLocalSimliAudioFallback();
                    }
                }, watchdogDelayMs);

                let streamStopped = false;
                let paceTimer: ReturnType<typeof setTimeout> | null = null;
                aiSpeakStartedAtRef.current = performance.now();
                bargeInFramesRef.current = 0;
                simliTurnActiveRef.current = true;
                simliStreamingDoneRef.current = false;
                simliRemainingMsRef.current = durationMs;
                simliStreamCancelRef.current = () => {
                    streamStopped = true;
                    simliStreamingDoneRef.current = true;
                    if (paceTimer) {
                        clearTimeout(paceTimer);
                        paceTimer = null;
                    }
                };

                simliSpeakMinEndAtRef.current =
                    performance.now() + Math.max(900, durationMs - 150);

                // Safety timer ensures LISTENING resumes even if WebRTC silent packet drops
                if (simliTurnTimerRef.current) {
                    clearTimeout(simliTurnTimerRef.current);
                }
                simliTurnTimerRef.current = setTimeout(() => {
                    simliTurnTimerRef.current = null;
                    finishSimliTurn();
                }, durationMs + 2400);

                // Drift-compensated PCM16 16kHz mono streaming (~1.1s buffer lead)
                // prevents WebRTC underruns, voice stutter, and lip-sync freezes.
                const CHUNK_BYTES = 6000; // 3000 Int16 samples = 187.5ms
                const BYTES_PER_MS = 32; // 16000 Hz * 2 bytes/sample = 32000 B/s
                const MAX_LEAD_MS = 1800;
                const PACE_MS = 115;
                let offset = 0;
                const prebufferCount = 4; // 750ms smooth initial buffer
                for (let p = 0; p < prebufferCount && offset < pcmBytes.length; p++) {
                    const end = Math.min(offset + CHUNK_BYTES, pcmBytes.length);
                    simli.sendAudioData(pcmBytes.slice(offset, end));
                    offset = end;
                }

                const streamStartAt = performance.now();
                simliRemainingMsRef.current = Math.max(0, durationMs - offset / BYTES_PER_MS);

                if (offset >= pcmBytes.length) {
                    simliStreamingDoneRef.current = true;
                    simliStreamCancelRef.current = null;
                } else {
                    const pushNextChunk = () => {
                        if (
                            streamStopped ||
                            controller.signal.aborted ||
                            sessionEpochRef.current !== epoch
                        ) {
                            return;
                        }
                        if (offset >= pcmBytes.length) {
                            simliStreamingDoneRef.current = true;
                            simliStreamCancelRef.current = null;
                            return;
                        }

                        const elapsedMs = performance.now() - streamStartAt;
                        const sentMs = offset / BYTES_PER_MS;
                        const leadMs = sentMs - elapsedMs;

                        if (leadMs > MAX_LEAD_MS) {
                            paceTimer = setTimeout(pushNextChunk, Math.min(180, leadMs - 1200));
                            return;
                        }

                        const end = Math.min(offset + CHUNK_BYTES, pcmBytes.length);
                        simli.sendAudioData(pcmBytes.slice(offset, end));
                        offset = end;
                        simliRemainingMsRef.current = Math.max(0, durationMs - offset / BYTES_PER_MS);

                        if (offset < pcmBytes.length) {
                            paceTimer = setTimeout(pushNextChunk, PACE_MS);
                        } else {
                            simliStreamingDoneRef.current = true;
                            simliStreamCancelRef.current = null;
                        }
                    };
                    paceTimer = setTimeout(pushNextChunk, PACE_MS);
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') return;
                await speakInVoiceMode(clean, epoch);
            }
        },
        [
            clearTurnTimers,
            getSimliLkRoom,
            hasLiveSimliAudioStream,
            setAudioBlockedSafe,
            setSttPaused,
            speakInVoiceMode,
            stopStudioSpeech,
            transitionFSM,
        ]
    );

    const speakReply = useCallback(
        (text: string) => {
            const clean = text.trim();
            if (!clean) return;
            const epoch = sessionEpochRef.current;
            lastSpokenTextRef.current = clean;
            setAnanyaCaption(clean);
            if (activeModeRef.current === 'liveavatar' && sessionRef.current) {
                try {
                    sessionRef.current.repeat(clean);
                    return;
                } catch {
                    // Fall through to voice fallback
                }
            }
            if (activeModeRef.current === 'simli' && simliClientRef.current) {
                void speakInSimliMode(clean, epoch);
                return;
            }
            void speakInVoiceMode(clean, epoch);
        },
        [speakInSimliMode, speakInVoiceMode]
    );
    speakReplyRef.current = speakReply;

    // Hands-free Silero VAD: continuously listens when fsm === LISTENING and
    // auto-transcribes & submits speech whenever Web Speech yields no words.
    const vad = useMicVAD({
        startOnLoad: false,
        baseAssetPath: '/vad/',
        onnxWASMBasePath: '/vad/',
        model: 'v5',
        positiveSpeechThreshold: 0.65,
        negativeSpeechThreshold: 0.4,
        minSpeechMs: 240,
        redemptionMs: 1200,
        preSpeechPadMs: 240,
        getStream: async () => {
            if (!micStreamRef.current) {
                micStreamRef.current = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    },
                });
            }
            return micStreamRef.current;
        },
        pauseStream: async () => {},
        resumeStream: async () => {
            if (!micStreamRef.current) {
                micStreamRef.current = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    },
                });
            }
            return micStreamRef.current;
        },
        onFrameProcessed: (probs, frame) => {
            if (isMutedRef.current || fsmRef.current !== 'AI_SPEAKING') {
                bargeInFramesRef.current = 0;
                return;
            }
            // Wait 550ms after playback begins so hardware AEC adapts before checking barge-in
            if (performance.now() - aiSpeakStartedAtRef.current < 550) {
                bargeInFramesRef.current = 0;
                return;
            }
            if (probs.isSpeech < 0.78) {
                bargeInFramesRef.current = Math.max(0, bargeInFramesRef.current - 1);
                return;
            }
            let sumSq = 0;
            for (let i = 0; i < frame.length; i++) {
                sumSq += frame[i] * frame[i];
            }
            const rms = Math.sqrt(sumSq / Math.max(1, frame.length));
            if (rms >= 0.025) {
                bargeInFramesRef.current += 1;
                if (bargeInFramesRef.current >= 5) {
                    interruptBotNowRef.current();
                }
            } else {
                bargeInFramesRef.current = Math.max(0, bargeInFramesRef.current - 1);
            }
        },
        onSpeechStart: () => {
            if (isMutedRef.current) return;
            if (fsmRef.current === 'LISTENING') {
                setHandsFreeVoiceActive(true);
                if (idleTimerRef.current) {
                    clearTimeout(idleTimerRef.current);
                    idleTimerRef.current = null;
                }
            }
        },
        onSpeechEnd: async (audioFloat32: Float32Array) => {
            const wasVoiceBargeIn = interruptedByVoiceRef.current;
            interruptedByVoiceRef.current = false;
            setHandsFreeVoiceActive(false);
            if (fsmRef.current !== 'LISTENING' || isMutedRef.current) return;
            if (!audioFloat32 || audioFloat32.length < 4800) return;

            if (wasVoiceBargeIn && pauseTimerRef.current) {
                clearTimeout(pauseTimerRef.current);
                pauseTimerRef.current = null;
            }

            // Give browser Web Speech a brief window to deliver any in-flight transcript
            await new Promise((resolve) => setTimeout(resolve, 320));
            if (fsmRef.current !== 'LISTENING' || isMutedRef.current) return;

            const webSpeechText = [
                committedTextRef.current.trim(),
                interimTextRef.current.trim(),
            ]
                .filter(Boolean)
                .join(' ')
                .trim();

            if (webSpeechText && !wasVoiceBargeIn) return;

            if (wasVoiceBargeIn && pauseTimerRef.current) {
                clearTimeout(pauseTimerRef.current);
                pauseTimerRef.current = null;
            }

            const submitVoiceText = (text: string) => {
                if (pauseTimerRef.current) {
                    clearTimeout(pauseTimerRef.current);
                    pauseTimerRef.current = null;
                }
                committedTextRef.current = '';
                interimTextRef.current = '';
                setCommittedUtterance('');
                setLiveInterim('');
                setTranscripts((prev) => [
                    ...prev,
                    {
                        id: `candidate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        speaker: 'candidate',
                        text,
                        timestamp: new Date().toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                        }),
                    },
                ]);
                void runAnanyaTurnRef.current(text);
            };

            // Compute RMS to ignore soft background clicks
            let sumSq = 0;
            for (let i = 0; i < audioFloat32.length; i++) {
                sumSq += audioFloat32[i] * audioFloat32[i];
            }
            const rms = Math.sqrt(sumSq / audioFloat32.length);
            if (rms < 0.012) {
                if (wasVoiceBargeIn && webSpeechText) {
                    submitVoiceText(webSpeechText);
                }
                return;
            }

            setTranscribingManual(true);
            try {
                const wavBlob = encodeFloat32Wav(audioFloat32, 16000);
                const res = await transcribeAudio(wavBlob);
                const spoken = (res?.text || '').trim() || (wasVoiceBargeIn ? webSpeechText : '');
                if (spoken && fsmRef.current === 'LISTENING') {
                    submitVoiceText(spoken);
                }
            } catch (vadTranscribeErr) {
                console.warn('Hands-free speech transcription skipped:', vadTranscribeErr);
                if (wasVoiceBargeIn && webSpeechText && fsmRef.current === 'LISTENING') {
                    submitVoiceText(webSpeechText);
                }
            } finally {
                setTranscribingManual(false);
            }
        },
    });

    const vadStartRef = useRef(vad.start);
    vadStartRef.current = vad.start;
    const vadPauseRef = useRef(vad.pause);
    vadPauseRef.current = vad.pause;

    const teardownAll = useCallback(
        (useBeacon: boolean) => {
            sessionEpochRef.current += 1;
            clearTurnTimers();
            pendingReplayTextRef.current = null;
            setAudioBlockedSafe(false);

            completionAbortRef.current?.abort();
            completionAbortRef.current = null;
            stopStudioSpeech();

            vadPauseRef.current().catch(() => {});

            if (deepgramRef.current) {
                deepgramRef.current.close();
                deepgramRef.current = null;
            }
            if (studioSttRef.current) {
                studioSttRef.current.close();
                studioSttRef.current = null;
            }

            if (micStreamRef.current) {
                micStreamRef.current.getTracks().forEach((track) => track.stop());
                micStreamRef.current = null;
            }

            if (audioUnlockCtxRef.current) {
                audioUnlockCtxRef.current.close().catch(() => {});
                audioUnlockCtxRef.current = null;
            }

            const { sessionId, sessionToken } = sessionMetaRef.current;
            if (sessionRef.current) {
                if (!useBeacon) {
                    sessionRef.current.stop().catch(() => {});
                }
                sessionRef.current = null;
            }
            if (simliClientRef.current) {
                if (!useBeacon) {
                    simliClientRef.current.stop().catch(() => {});
                }
                simliClientRef.current = null;
            }
            if (sessionId || sessionToken) {
                void endAvatarSession({ sessionId, sessionToken }, useBeacon);
                sessionMetaRef.current = { sessionId: null, sessionToken: null };
            }
        },
        [clearTurnTimers, setAudioBlockedSafe, stopStudioSpeech]
    );

    const scheduleIdleCheckIn = useCallback(() => {
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        if (idleCheckinSentRef.current || codingOpenRef.current) return;

        idleTimerRef.current = setTimeout(() => {
            if (
                codingOpenRef.current ||
                fsmRef.current !== 'LISTENING' ||
                committedTextRef.current.trim() ||
                interimTextRef.current.trim()
            ) {
                return;
            }
            idleCheckinSentRef.current = true;
            const nudge =
                'Take your time — let me know if you want me to rephrase that question.';
            appendTranscript('ananya', nudge, currentStage);
            speakReply(nudge);
        }, SMART_PAUSE_IDLE_CHECKIN_MS);
    }, [appendTranscript, currentStage, speakReply]);

    scheduleIdleCheckInRef.current = scheduleIdleCheckIn;

    const runAnanyaTurn = useCallback(
        async (
            answerText?: string,
            opts?: { codingCompleted?: boolean; codingSubmissionId?: number }
        ) => {
            const epoch = sessionEpochRef.current;
            clearTurnTimers();
            setSttPaused(true);
            stopStudioSpeech();
            transitionFSM('THINKING');

            completionAbortRef.current?.abort();
            const controller = new AbortController();
            completionAbortRef.current = controller;

            let streamedMeta: AnanyaMetaPayload | null = null;
            try {
                const { spokenText, meta } = await streamAnanyaCompletion(
                    {
                        candidateId,
                        secureToken,
                        questionOrder: currentQuestionOrderRef.current,
                        answerText,
                        codingCompleted: opts?.codingCompleted,
                        codingSubmissionId: opts?.codingSubmissionId,
                    },
                    {
                        signal: controller.signal,
                        onMeta: (m) => {
                            streamedMeta = m;
                        },
                    }
                );

                if (controller.signal.aborted || sessionEpochRef.current !== epoch) return;

                const finalMeta = meta || streamedMeta;
                if (finalMeta) {
                    if (finalMeta.question_order) {
                        currentQuestionOrderRef.current = finalMeta.question_order;
                        setQuestionNumber(finalMeta.question_order);
                    }
                    if (finalMeta.stage) {
                        setCurrentStage(finalMeta.stage);
                        onStageChangeRef.current?.(finalMeta.stage);
                    }
                    if (finalMeta.coding_round?.active) {
                        setCodingRound(finalMeta.coding_round);
                        setCodingOpen(true);
                        setCodingCollapsed(false);
                        setLeftCollapsed(false);
                        setMobileCodingView('code');
                    }
                }

                const cleanReply = (spokenText || '').trim();
                if (cleanReply) {
                    appendTranscript('ananya', cleanReply, finalMeta?.stage);
                    idleCheckinSentRef.current = false;
                    speakReply(cleanReply);
                } else {
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
                }

                if (finalMeta?.is_interview_complete && !completionTriggeredRef.current) {
                    completionTriggeredRef.current = true;
                    setTimeout(() => {
                        if (sessionEpochRef.current !== epoch) return;
                        transitionFSM('COMPLETED');
                        teardownAll(false);
                        onInterviewCompleteRef.current(finalMeta.candidate_id || candidateId);
                    }, 5200);
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError' || sessionEpochRef.current !== epoch) return;
                const message =
                    err instanceof Error
                        ? err.message
                        : 'Unable to reach AI interviewer.';
                setErrorState({
                    title: 'Conversation interrupted',
                    message,
                });
                transitionFSM('ERROR');
                setSttPaused(true);
            }
        },
        [
            appendTranscript,
            candidateId,
            clearTurnTimers,
            secureToken,
            setSttPaused,
            speakReply,
            stopStudioSpeech,
            teardownAll,
            transitionFSM,
        ]
    );

    runAnanyaTurnRef.current = runAnanyaTurn;

    const submitCurrentUtterance = useCallback(() => {
        if (pauseTimerRef.current) {
            clearTimeout(pauseTimerRef.current);
            pauseTimerRef.current = null;
        }
        const finalCombined = [
            committedTextRef.current.trim(),
            interimTextRef.current.trim(),
        ]
            .filter(Boolean)
            .join(' ')
            .trim();

        committedTextRef.current = '';
        interimTextRef.current = '';
        setCommittedUtterance('');
        setLiveInterim('');

        if (!finalCombined) {
            scheduleIdleCheckIn();
            return;
        }

        appendTranscript('candidate', finalCombined, currentStage);
        void runAnanyaTurn(finalCombined);
    }, [appendTranscript, currentStage, runAnanyaTurn, scheduleIdleCheckIn]);

    const scheduleSmartPause = useCallback(() => {
        if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
        if (fsmRef.current !== 'LISTENING') return;

        const combined = [
            committedTextRef.current.trim(),
            interimTextRef.current.trim(),
        ]
            .filter(Boolean)
            .join(' ')
            .trim();

        if (!combined) return;

        const { timeoutMs } = analyzePauseTiming(combined);
        pauseTimerRef.current = setTimeout(() => {
            if (fsmRef.current === 'LISTENING') {
                submitCurrentUtterance();
            }
        }, timeoutMs);
    }, [submitCurrentUtterance]);

    const attachStudioSttAndVad = useCallback(
        async (stream: MediaStream | null, epoch: number) => {
            if (sessionEpochRef.current !== epoch) return;
            if (!stream) {
                setChatOpen(true);
                return;
            }
            if (studioSttRef.current) {
                studioSttRef.current.close();
                studioSttRef.current = null;
            }
            const studioStt = new StudioSttClient({
                stream,
                onInterim: (text) => {
                    if (fsmRef.current !== 'LISTENING') return;
                    interimTextRef.current = text;
                    setLiveInterim(text);
                    scheduleSmartPause();
                },
                onFinal: (text) => {
                    if (fsmRef.current !== 'LISTENING') return;
                    const updated = [committedTextRef.current.trim(), text]
                        .filter(Boolean)
                        .join(' ');
                    committedTextRef.current = updated;
                    interimTextRef.current = '';
                    setCommittedUtterance(updated);
                    setLiveInterim('');
                    scheduleSmartPause();
                },
                onAudioLevel: (lvl) => setAudioLevel(lvl),
                onFallbackModeChange: (fallbackActive) => setUsingRecorderFallback(fallbackActive),
            });
            studioSttRef.current = studioStt;
            studioStt.setPaused(true);
            studioStt.start();

            try {
                await vadStartRef.current();
            } catch (vadErr) {
                console.warn('Silero VAD unavailable; continuing with standard STT:', vadErr);
            }
        },
        [scheduleSmartPause]
    );

    const startVoiceOnlySession = useCallback(
        async (stream: MediaStream | null, epoch: number, notice?: string) => {
            if (sessionEpochRef.current !== epoch) return;
            activeModeRef.current = 'voice';
            setActiveMode('voice');
            setModeNotice(notice || null);

            const bootstrap = await bootstrapAvatarStudio({
                candidateId,
                secureToken,
            });
            if (sessionEpochRef.current !== epoch) return;
            if (bootstrap.is_completed) {
                transitionFSM('COMPLETED');
                teardownAll(false);
                onInterviewCompleteRef.current(bootstrap.candidate_id || candidateId);
                return;
            }

            if (bootstrap.position) setResolvedPosition(bootstrap.position);
            setMaxQuestions(bootstrap.max_questions || 12);
            if (bootstrap.current_stage) {
                setCurrentStage(bootstrap.current_stage);
                onStageChangeRef.current?.(bootstrap.current_stage);
            }
            if (bootstrap.question_order) {
                currentQuestionOrderRef.current = bootstrap.question_order;
                setQuestionNumber(bootstrap.question_order);
            }
            if (bootstrap.coding_round?.active) {
                setCodingRound(bootstrap.coding_round);
                setCodingOpen(true);
                setCodingCollapsed(false);
                setMobileCodingView('code');
            }

            await attachStudioSttAndVad(stream, epoch);
            if (sessionEpochRef.current !== epoch) return;

            if (bootstrap.opening_question) {
                appendTranscript(
                    'ananya',
                    bootstrap.opening_question,
                    bootstrap.current_stage
                );
                await speakInVoiceMode(bootstrap.opening_question, epoch);
            } else {
                await runAnanyaTurn(undefined);
            }
        },
        [
            appendTranscript,
            attachStudioSttAndVad,
            candidateId,
            runAnanyaTurn,
            secureToken,
            speakInVoiceMode,
            teardownAll,
            transitionFSM,
        ]
    );

    const connectWithCapabilities = useCallback(
        async (stream: MediaStream | null, epoch: number, notice?: string) => {
            const caps = await getAvatarCapabilities();
            if (sessionEpochRef.current !== epoch) return;

            if (!caps.llm_configured) {
                throw new ProviderUnavailableError(
                    'AI interviewer LLM is not configured on the backend. Set GEMINI_API_KEY.',
                    503,
                    false,
                    ['GEMINI_API_KEY']
                );
            }

            if (!caps.liveavatar_configured && !caps.simli_configured) {
                throw new ProviderUnavailableError(
                    'Real-time human talking-head video requires SIMLI_API_KEY (or LIVEAVATAR_API_KEY) on the backend.',
                    503,
                    false,
                    ['SIMLI_API_KEY']
                );
            }

            if (!caps.liveavatar_configured && caps.simli_configured) {
                let lastSimliErr: unknown = null;
                for (let attempt = 1; attempt <= 2; attempt++) {
                    if (sessionEpochRef.current !== epoch) return;
                    try {
                        activeModeRef.current = 'simli';
                        setActiveMode('simli');
                        setModeNotice(notice || null);

                        const simliData = await createSimliSession({
                            candidateId,
                            secureToken,
                            faceId: selectedPersonaRef.current,
                        });
                        if (sessionEpochRef.current !== epoch) return;

                        if (simliData.is_completed) {
                            transitionFSM('COMPLETED');
                            teardownAll(false);
                            onInterviewCompleteRef.current(simliData.candidate_id || candidateId);
                            return;
                        }
                        if (simliData.position) setResolvedPosition(simliData.position);
                        setMaxQuestions(simliData.max_questions || 12);
                        if (simliData.current_stage) {
                            setCurrentStage(simliData.current_stage);
                            onStageChangeRef.current?.(simliData.current_stage);
                        }
                        if (simliData.question_order) {
                            currentQuestionOrderRef.current = simliData.question_order;
                            setQuestionNumber(simliData.question_order);
                        }
                        if (simliData.coding_round?.active) {
                            setCodingRound(simliData.coding_round);
                            setCodingOpen(true);
                            setCodingCollapsed(false);
                            setMobileCodingView('code');
                        }

                        if (!videoRef.current || !simliAudioRef.current) {
                            throw new Error('Video/audio elements unavailable for Simli WebRTC.');
                        }

                        // Ensure <video> is not display:none so requestVideoFrameCallback fires immediately.
                        videoRef.current.muted = true;
                        videoRef.current.playsInline = true;
                        videoRef.current.play().catch(() => {});

                        const simli = new SimliClient(
                            simliData.session_token,
                            videoRef.current,
                            simliAudioRef.current,
                            null,
                            LogLevel.ERROR,
                            'livekit'
                        );
                        simliClientRef.current = simli;

                        simli.on('speaking', () => {
                            if (sessionEpochRef.current !== epoch || !simliTurnActiveRef.current) {
                                return;
                            }
                            clearTurnTimers();
                            setSttPaused(true);
                            transitionFSM('AI_SPEAKING');
                            if (simliRemainingMsRef.current > 0) {
                                simliSpeakMinEndAtRef.current = Math.max(
                                    simliSpeakMinEndAtRef.current,
                                    performance.now() + Math.max(400, simliRemainingMsRef.current - 150)
                                );
                            }
                        });
                        simli.on('silent', () => {
                            if (
                                sessionEpochRef.current !== epoch ||
                                completionTriggeredRef.current ||
                                !simliStreamingDoneRef.current
                            ) {
                                return;
                            }
                            if (
                                studioAudioRef.current &&
                                !studioAudioRef.current.paused &&
                                !studioAudioRef.current.ended
                            ) {
                                return;
                            }
                            if (performance.now() < simliSpeakMinEndAtRef.current) {
                                return;
                            }
                            if (simliTurnTimerRef.current) {
                                clearTimeout(simliTurnTimerRef.current);
                                simliTurnTimerRef.current = null;
                            }
                            if (fsmRef.current === 'AI_SPEAKING') {
                                simliTurnActiveRef.current = false;
                                transitionFSM('LISTENING');
                                if (simliEchoGuardTimerRef.current) {
                                    clearTimeout(simliEchoGuardTimerRef.current);
                                }
                                simliEchoGuardTimerRef.current = setTimeout(() => {
                                    simliEchoGuardTimerRef.current = null;
                                    if (sessionEpochRef.current === epoch && fsmRef.current === 'LISTENING') {
                                        setSttPaused(isMutedRef.current);
                                        scheduleIdleCheckIn();
                                    }
                                }, 220);
                            }
                        });
                        simli.on('error', (detail: string) => {
                            console.warn('Simli WebRTC error:', detail);
                        });
                        simli.on('stop', () => {
                            if (sessionEpochRef.current !== epoch || completionTriggeredRef.current) {
                                return;
                            }
                            if (simliClientRef.current === simli) {
                                simliClientRef.current = null;
                            }
                            if (fsmRef.current !== 'COMPLETED' && fsmRef.current !== 'ERROR') {
                                setErrorState({
                                    title: 'Live video session ended',
                                    message:
                                        'The live talking-head stream ended (session timeout). Click Retry Live Video to resume.',
                                    allowTextFallback: true,
                                });
                                transitionFSM('ERROR');
                                setSttPaused(true);
                            }
                        });

                        await simli.start();
                        if (sessionEpochRef.current !== epoch) {
                            simli.stop().catch(() => {});
                            return;
                        }

                        const lkRoom = getSimliLkRoom(simli);
                        if (lkRoom) {
                            const unlockSimliAudio = async () => {
                                if (
                                    audioUnlockCtxRef.current &&
                                    audioUnlockCtxRef.current.state === 'suspended'
                                ) {
                                    await audioUnlockCtxRef.current.resume().catch(() => {});
                                }
                                await lkRoom.startAudio?.();
                                if (simliAudioRef.current && !simliAudioFallbackActiveRef.current) {
                                    simliAudioRef.current.muted = false;
                                    simliAudioRef.current.volume = 1.0;
                                    if (simliAudioRef.current.srcObject) {
                                        await simliAudioRef.current.play().catch(() => {});
                                    }
                                }
                                setAudioBlockedSafe(false);
                            };
                            lkRoom.on?.('trackSubscribed', (trackArg) => {
                                const track = trackArg as { kind?: string } | undefined;
                                if (
                                    track?.kind !== 'audio' ||
                                    !simliAudioRef.current ||
                                    simliAudioFallbackActiveRef.current
                                ) {
                                    return;
                                }
                                simliAudioRef.current.muted = false;
                                simliAudioRef.current.volume = 1.0;
                                void Promise.resolve(lkRoom.startAudio?.()).catch(() => {});
                                void simliAudioRef.current.play().catch((err: unknown) => {
                                    if ((err as Error)?.name === 'NotAllowedError') {
                                        setAudioBlockedSafe(true);
                                        pendingAudioUnlockRef.current = unlockSimliAudio;
                                        if (lastSpokenTextRef.current) {
                                            pendingReplayTextRef.current = lastSpokenTextRef.current;
                                        }
                                    }
                                });
                            });
                            lkRoom.on?.('audioPlaybackChanged', (canPlay) => {
                                if (canPlay === false) {
                                    setAudioBlockedSafe(true);
                                    pendingAudioUnlockRef.current = unlockSimliAudio;
                                    if (
                                        fsmRef.current === 'AI_SPEAKING' &&
                                        lastSpokenTextRef.current
                                    ) {
                                        pendingReplayTextRef.current = lastSpokenTextRef.current;
                                    }
                                } else if (canPlay === true) {
                                    setAudioBlockedSafe(false);
                                }
                            });
                            if (lkRoom.canPlaybackAudio === false) {
                                setAudioBlockedSafe(true);
                                pendingAudioUnlockRef.current = unlockSimliAudio;
                            }
                        }

                        await attachStudioSttAndVad(stream, epoch);
                        if (sessionEpochRef.current !== epoch) return;

                        if (simliData.opening_question) {
                            appendTranscript(
                                'ananya',
                                simliData.opening_question,
                                simliData.current_stage
                            );
                            await speakInSimliMode(simliData.opening_question, epoch);
                        } else {
                            await runAnanyaTurn(undefined);
                        }
                        return;
                    } catch (simliErr) {
                        lastSimliErr = simliErr;
                        if (simliClientRef.current) {
                            simliClientRef.current.stop().catch(() => {});
                            simliClientRef.current = null;
                        }
                        if (sessionEpochRef.current !== epoch) return;
                        console.warn(`Simli attempt ${attempt} failed:`, simliErr);
                        if (attempt < 2) {
                            await new Promise((r) => setTimeout(r, 900));
                        }
                    }
                }

                const errMsg =
                    lastSimliErr instanceof Error
                        ? lastSimliErr.message
                        : typeof lastSimliErr === 'string'
                          ? lastSimliErr
                          : 'Could not establish live talking-head video stream.';
                throw new ProviderUnavailableError(
                    `Live talking-head video connection failed (${errMsg}). Click Retry Live Video or continue in Voice-Only mode.`,
                    503,
                    true,
                    []
                );
            }

            try {
                activeModeRef.current = 'liveavatar';
                setActiveMode('liveavatar');

                const avatarSession = await createAvatarSession({
                    candidateId,
                    secureToken,
                });
                if (sessionEpochRef.current !== epoch) return;
                sessionMetaRef.current = {
                    sessionId: avatarSession.session_id,
                    sessionToken: avatarSession.session_token,
                };
                if (avatarSession.position) setResolvedPosition(avatarSession.position);
                setMaxQuestions(avatarSession.max_questions || 12);
                if (avatarSession.current_stage) {
                    setCurrentStage(avatarSession.current_stage);
                    onStageChangeRef.current?.(avatarSession.current_stage);
                }
                if (avatarSession.question_order) {
                    currentQuestionOrderRef.current = avatarSession.question_order;
                    setQuestionNumber(avatarSession.question_order);
                }
                if (avatarSession.coding_round?.active) {
                    setCodingRound(avatarSession.coding_round);
                    setCodingOpen(true);
                    setCodingCollapsed(false);
                    setMobileCodingView('code');
                }

                if (caps.deepgram_configured && stream) {
                    const dg = new DeepgramSttClient({
                        stream,
                        onInterim: (text) => {
                            if (fsmRef.current !== 'LISTENING') return;
                            interimTextRef.current = text;
                            setLiveInterim(text);
                            scheduleSmartPause();
                        },
                        onFinal: (text) => {
                            if (fsmRef.current !== 'LISTENING') return;
                            const updated = [committedTextRef.current.trim(), text]
                                .filter(Boolean)
                                .join(' ');
                            committedTextRef.current = updated;
                            interimTextRef.current = '';
                            setCommittedUtterance(updated);
                            setLiveInterim('');
                            scheduleSmartPause();
                        },
                        onAudioLevel: (lvl) => setAudioLevel(lvl),
                        onError: (err) => console.warn('Deepgram STT warning:', err.message),
                    });
                    deepgramRef.current = dg;
                    dg.setPaused(true);
                    await dg.connect();
                } else {
                    await attachStudioSttAndVad(stream, epoch);
                }
                if (sessionEpochRef.current !== epoch) return;

                const session = new LiveAvatarSession(avatarSession.session_token, {
                    apiUrl: avatarSession.liveavatar_api_url,
                    autoKeepAlive: true,
                });
                sessionRef.current = session;

                session.on(SessionEvent.SESSION_STREAM_READY, () => {
                    if (sessionEpochRef.current !== epoch) return;
                    if (videoRef.current) {
                        session.attach(videoRef.current);
                        videoRef.current.muted = false;
                        videoRef.current.play().catch(() => {});
                    }
                    if (avatarSession.opening_question) {
                        appendTranscript(
                            'ananya',
                            avatarSession.opening_question,
                            avatarSession.current_stage
                        );
                        setAnanyaCaption(avatarSession.opening_question);
                        session.repeat(avatarSession.opening_question);
                    } else {
                        void runAnanyaTurn(undefined);
                    }
                });

                session.on(AgentEventsEnum.AVATAR_SPEAK_STARTED, () => {
                    if (sessionEpochRef.current !== epoch) return;
                    clearTurnTimers();
                    setSttPaused(true);
                    transitionFSM('AI_SPEAKING');
                });

                session.on(AgentEventsEnum.AVATAR_SPEAK_ENDED, () => {
                    if (sessionEpochRef.current !== epoch || completionTriggeredRef.current) return;
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
                    scheduleIdleCheckIn();
                });

                session.on(SessionEvent.SESSION_DISCONNECTED, () => {
                    if (sessionEpochRef.current === epoch && fsmRef.current !== 'COMPLETED') {
                        setErrorState({
                            title: 'Video stream ended',
                            message:
                                'The live interview connection closed. Click Retry Live Video to reconnect.',
                            allowTextFallback: true,
                        });
                        transitionFSM('ERROR');
                    }
                });

                await session.start();
                if (sessionEpochRef.current !== epoch) {
                    session.stop().catch(() => {});
                    return;
                }
                if (stream) {
                    try {
                        await vadStartRef.current();
                    } catch (vadErr) {
                        console.warn('Silero VAD unavailable:', vadErr);
                    }
                }
            } catch (liveErr) {
                if (deepgramRef.current) {
                    deepgramRef.current.close();
                    deepgramRef.current = null;
                }
                if (sessionRef.current) {
                    sessionRef.current.stop().catch(() => {});
                    sessionRef.current = null;
                }
                const { sessionId, sessionToken } = sessionMetaRef.current;
                if (sessionId || sessionToken) {
                    void endAvatarSession({ sessionId, sessionToken }, false);
                    sessionMetaRef.current = { sessionId: null, sessionToken: null };
                }
                if (sessionEpochRef.current !== epoch) return;
                throw liveErr;
            }
        },
        [
            appendTranscript,
            attachStudioSttAndVad,
            candidateId,
            clearTurnTimers,
            getSimliLkRoom,
            runAnanyaTurn,
            scheduleIdleCheckIn,
            scheduleSmartPause,
            secureToken,
            setAudioBlockedSafe,
            setSttPaused,
            speakInSimliMode,
            teardownAll,
            transitionFSM,
        ]
    );

    const handleStartInterview = useCallback(async () => {
        teardownAll(false);
        const epoch = sessionEpochRef.current;
        setErrorState(null);
        setModeNotice(null);
        completionTriggeredRef.current = false;
        activeModeRef.current = 'simli';
        setActiveMode('simli');
        transitionFSM('CONNECTING');

        try {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext })
                    .webkitAudioContext;
            if (AudioCtx) {
                const ctx = new AudioCtx();
                await ctx.resume().catch(() => {});
                if (sessionEpochRef.current !== epoch) {
                    ctx.close().catch(() => {});
                    return;
                }
                audioUnlockCtxRef.current = ctx;
            }
        } catch {
            // Continue
        }

        let streamForSession: MediaStream | null = micStreamRef.current;
        if (!streamForSession) {
            try {
                streamForSession = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    },
                });
                if (sessionEpochRef.current !== epoch) {
                    streamForSession.getTracks().forEach((t) => t.stop());
                    return;
                }
                micStreamRef.current = streamForSession;
            } catch {
                if (sessionEpochRef.current !== epoch) return;
                // Auto-start cleanly in text+voice mode even if mic isn't granted yet
                streamForSession = null;
            }
        }

        try {
            await connectWithCapabilities(
                streamForSession,
                epoch,
                streamForSession
                    ? undefined
                    : 'Microphone access not granted — Ananya speaks automatically; allow mic or type your reply.'
            );
        } catch (err) {
            if (sessionEpochRef.current !== epoch) return;
            teardownAll(false);
            if (err instanceof ProviderUnavailableError) {
                setErrorState({
                    title: err.missingKeys.length > 0 ? 'Live video setup required' : 'Live video connection interrupted',
                    message: err.message,
                    missingKeys: err.missingKeys,
                    allowTextFallback: true,
                });
            } else {
                setErrorState({
                    title: 'Unable to start live video session',
                    message:
                        err instanceof Error
                            ? err.message
                            : 'Unexpected connection error.',
                    allowTextFallback: true,
                });
            }
            transitionFSM('ERROR');
        }
    }, [connectWithCapabilities, teardownAll, transitionFSM]);

    const handleSwitchPersona = useCallback(
        (personaId: AvatarPersonaId) => {
            if (personaId === selectedPersonaRef.current) return;
            selectedPersonaRef.current = personaId;
            setSelectedPersona(personaId);
            void handleStartInterview();
        },
        [handleStartInterview]
    );

    const handleStartRef = useRef(handleStartInterview);
    handleStartRef.current = handleStartInterview;
    const teardownRef = useRef(teardownAll);
    teardownRef.current = teardownAll;

    // StrictMode-safe auto-start on mount & clean teardown on unmount
    useEffect(() => {
        const onPageHide = () => teardownRef.current(true);
        window.addEventListener('pagehide', onPageHide);
        window.addEventListener('beforeunload', onPageHide);
        void handleStartRef.current();
        return () => {
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('beforeunload', onPageHide);
            teardownRef.current(false);
        };
    }, []);

    const unlockAndReplayAudio = useCallback(async () => {
        if (audioUnlockCtxRef.current && audioUnlockCtxRef.current.state === 'suspended') {
            await audioUnlockCtxRef.current.resume().catch(() => {});
        }
        const lkRoom = getSimliLkRoom(simliClientRef.current);
        try {
            await lkRoom?.startAudio?.();
        } catch {
            // Ignore LiveKit unlock error
        }
        const fn = pendingAudioUnlockRef.current;
        if (fn) {
            await fn().catch(() => {});
            pendingAudioUnlockRef.current = null;
        }
        setAudioBlockedSafe(false);
        const replayText = pendingReplayTextRef.current;
        if (replayText) {
            pendingReplayTextRef.current = null;
            speakReplyRef.current(replayText);
        }
    }, [getSimliLkRoom, setAudioBlockedSafe]);

    const handleReplayAnanyaVoice = useCallback(async () => {
        const textToSpeak = (lastSpokenTextRef.current || ananyaCaption || '').trim();
        if (!textToSpeak || fsmRef.current === 'THINKING') return;
        pendingReplayTextRef.current = textToSpeak;
        await unlockAndReplayAudio();
    }, [ananyaCaption, unlockAndReplayAudio]);

    // Automatically unlock HTMLAudio / LiveKit WebRTC playback on the first user gesture
    useEffect(() => {
        if (!audioBlocked) return;
        const unlock = () => {
            void unlockAndReplayAudio();
        };
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
        return () => {
            window.removeEventListener('pointerdown', unlock);
            window.removeEventListener('keydown', unlock);
        };
    }, [audioBlocked, unlockAndReplayAudio]);

    const handleStartTextOnly = useCallback(async () => {
        teardownAll(false);
        const epoch = sessionEpochRef.current;
        setErrorState(null);
        completionTriggeredRef.current = false;
        transitionFSM('CONNECTING');
        try {
            let streamForSession: MediaStream | null = micStreamRef.current;
            if (!streamForSession) {
                try {
                    streamForSession = await navigator.mediaDevices.getUserMedia({
                        audio: {
                            echoCancellation: true,
                            noiseSuppression: true,
                            autoGainControl: true,
                        },
                    });
                    if (sessionEpochRef.current !== epoch) {
                        streamForSession.getTracks().forEach((t) => t.stop());
                        return;
                    }
                    micStreamRef.current = streamForSession;
                } catch {
                    streamForSession = null;
                }
            }
            await startVoiceOnlySession(
                streamForSession,
                epoch,
                'Voice-only studio active — speak naturally or type your reply on the right.'
            );
        } catch (err) {
            if (sessionEpochRef.current !== epoch) return;
            teardownAll(false);
            setErrorState({
                title: 'Unable to start interview session',
                message: err instanceof Error ? err.message : 'Unexpected connection error.',
            });
            transitionFSM('ERROR');
        }
    }, [startVoiceOnlySession, teardownAll, transitionFSM]);

    const handleToggleMute = useCallback(() => {
        setIsMuted((prev) => {
            const next = !prev;
            isMutedRef.current = next;
            if (micStreamRef.current) {
                micStreamRef.current.getAudioTracks().forEach((t) => {
                    t.enabled = !next;
                });
            }
            deepgramRef.current?.setMuted(next);
            studioSttRef.current?.setMuted(next);
            return next;
        });
    }, []);

    const triggerInterrupt = useCallback(
        (byVoice: boolean = false) => {
            if (fsmRef.current !== 'AI_SPEAKING') return;
            bargeInFramesRef.current = 0;
            interruptedByVoiceRef.current = byVoice;
            clearTurnTimers();
            pendingReplayTextRef.current = null;
            completionAbortRef.current?.abort();
            completionAbortRef.current = null;
            stopStudioSpeech();
            try {
                sessionRef.current?.interrupt();
            } catch {
                // Ignore
            }
            transitionFSM('LISTENING');
            setSttPaused(isMutedRef.current);
            if (byVoice) {
                setHandsFreeVoiceActive(true);
            } else {
                scheduleIdleCheckIn();
            }
        },
        [clearTurnTimers, scheduleIdleCheckIn, setSttPaused, stopStudioSpeech, transitionFSM]
    );

    const handleInterruptToSpeak = useCallback(() => {
        triggerInterrupt(false);
    }, [triggerInterrupt]);

    interruptBotNowRef.current = () => {
        triggerInterrupt(true);
    };

    const handleToggleManualRecording = useCallback(async () => {
        const stt = studioSttRef.current;
        if (!stt) return;
        if (!isManualRecording) {
            if (stt.startManualRecording()) {
                setIsManualRecording(true);
            }
        } else {
            setIsManualRecording(false);
            setTranscribingManual(true);
            try {
                const text = await stt.stopManualRecordingAndTranscribe();
                if (text) {
                    appendTranscript('candidate', text, currentStage);
                    void runAnanyaTurn(text);
                }
            } catch (err) {
                console.warn('Manual audio transcription failed:', err);
            } finally {
                setTranscribingManual(false);
            }
        }
    }, [appendTranscript, currentStage, isManualRecording, runAnanyaTurn]);

    const handleEndInterview = useCallback(async () => {
        setEndingSession(true);
        const pendingDraft = [
            typedFallback.trim(),
            committedTextRef.current.trim(),
            interimTextRef.current.trim(),
        ]
            .filter(Boolean)
            .join(' ')
            .trim();

        committedTextRef.current = '';
        interimTextRef.current = '';
        setCommittedUtterance('');
        setLiveInterim('');
        setTypedFallback('');

        transitionFSM('COMPLETED');
        teardownAll(false);

        // Save any unsent draft answer before generating the final report
        if (pendingDraft) {
            try {
                await streamAnanyaCompletion(
                    {
                        candidateId,
                        secureToken,
                        questionOrder: currentQuestionOrderRef.current,
                        answerText: pendingDraft,
                    },
                    {}
                );
            } catch {
                // Continue to finish flow even if final turn fails
            }
        }

        if (onFinishEarlyRef.current) {
            try {
                await onFinishEarlyRef.current();
            } catch {
                // Report page fallback still runs
            }
        }
        onInterviewCompleteRef.current(candidateId);
    }, [candidateId, secureToken, teardownAll, transitionFSM, typedFallback]);

    const sendUserResponse = useCallback(
        (rawText: string) => {
            const text = rawText.trim();
            if (!text || fsmRef.current === 'THINKING' || fsmRef.current === 'COMPLETED') return;
            clearTurnTimers();
            if (fsmRef.current === 'AI_SPEAKING') {
                pendingReplayTextRef.current = null;
                completionAbortRef.current?.abort();
                stopStudioSpeech();
                try {
                    sessionRef.current?.interrupt();
                } catch {
                    // Ignore
                }
            }
            appendTranscript('candidate', text, currentStage);
            void runAnanyaTurn(text);
        },
        [appendTranscript, clearTurnTimers, currentStage, runAnanyaTurn, stopStudioSpeech]
    );

    const handleTypedSubmit = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            if (!typedFallback.trim()) return;
            const val = typedFallback;
            setTypedFallback('');
            sendUserResponse(val);
        },
        [sendUserResponse, typedFallback]
    );

    const handleCodingSubmitted = useCallback(
        (res: CodeSubmitResponse) => {
            const summaryLine = `[Submitted ${res.language.toUpperCase()} solution for ${res.problem_title} — ${res.passed_cases}/${res.total_cases} test cases passed]`;
            appendTranscript('candidate', summaryLine, 'coding');
            setCodingNotice(
                res.message ||
                    'Your coding solution has been submitted successfully. Let\'s continue with the interview.'
            );
            setTimeout(() => {
                setCodingOpen(false);
                setCodingRound(null);
                setLeftCollapsed(false);
                setCodingCollapsed(false);
                setChatOpen(true);
                void runAnanyaTurnRef.current(undefined, {
                    codingCompleted: true,
                    codingSubmissionId: res.submission_id,
                });
            }, 950);
            setTimeout(() => setCodingNotice(null), 7000);
        },
        [appendTranscript]
    );

    const handleFallbackSkipCoding = useCallback(() => {
        setCodingOpen(false);
        setCodingRound(null);
        setLeftCollapsed(false);
        setCodingCollapsed(false);
        setCodingNotice('Coding sandbox skipped due to service issue. Continuing interview...');
        void runAnanyaTurnRef.current(
            'I encountered an issue with the coding sandbox and would like to proceed to the next interview question.'
        );
        setTimeout(() => setCodingNotice(null), 5000);
    }, []);

    // Desktop split-screen resize drag handler
    useEffect(() => {
        const onMouseMove = (e: MouseEvent) => {
            if (!isResizingRef.current || !splitContainerRef.current) return;
            const rect = splitContainerRef.current.getBoundingClientRect();
            if (rect.width <= 0) return;
            const pct = ((e.clientX - rect.left) / rect.width) * 100;
            setSplitLeftPct(Math.max(32, Math.min(62, Math.round(pct))));
        };
        const onMouseUp = () => {
            isResizingRef.current = false;
        };
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, []);

    const activeSpeechCaption = [committedUtterance, liveInterim]
        .filter(Boolean)
        .join(' ');
    const statusLabel = getFSMStatusLabel(fsm);
    const normalizedStage = normalizeStageKey(currentStage);
    const activeStageIdx = Math.max(
        0,
        INTERVIEW_STAGES.findIndex((s) => s.key === normalizedStage)
    );
    const progressPercent = Math.min(100, Math.round((questionNumber / Math.max(1, maxQuestions)) * 100));
    const isSplitCoding = Boolean(codingOpen && codingRound);

    return (
        <div
            className={`w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 space-y-4 overflow-x-hidden ${
                isSplitCoding ? 'max-w-[1440px]' : 'max-w-7xl'
            }`}
        >
            {/* 4-Step Pipeline Indicator Bar (consistent with /verify and /report) */}
            <div className="glass-panel rounded-full p-2 max-w-4xl mx-auto hidden sm:flex items-center justify-between gap-2 border border-[var(--border)]">
                <div className="flex-1 px-4 py-1.5 rounded-full text-center text-xs font-bold text-emerald-500 flex items-center justify-center gap-2">
                    <span className="font-mono">01</span>
                    <span>Upload Resume ✓</span>
                </div>
                <div className="flex-1 px-4 py-1.5 rounded-full text-center text-xs font-bold text-emerald-500 flex items-center justify-center gap-2">
                    <span className="font-mono">02</span>
                    <span>Verify OTP ✓</span>
                </div>
                <div className="flex-1 px-4 py-1.5 rounded-full text-center text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-lg shadow-purple-500/30 flex items-center justify-center gap-2">
                    <span className="font-mono">03</span>
                    <span>AI Interview</span>
                </div>
                <div className="flex-1 px-4 py-1.5 rounded-full text-center text-xs font-bold text-[var(--text-muted)] flex items-center justify-center gap-2">
                    <span className="font-mono">04</span>
                    <span>Scorecard</span>
                </div>
            </div>

            {/* Post-Submission Confirmation Toast / Banner */}
            {codingNotice && (
                <div className="max-w-4xl mx-auto px-4 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-lg">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span>{codingNotice}</span>
                </div>
            )}

            {/* Mobile View Switcher + Desktop Panel Collapse Controls during Coding Round */}
            {isSplitCoding && (
                <div className="flex flex-wrap items-center justify-between gap-2 glass-card px-3 py-2 border border-[var(--border)]">
                    <div className="flex lg:hidden items-center gap-1.5 w-full sm:w-auto">
                        <button
                            type="button"
                            onClick={() => setMobileCodingView('interviewer')}
                            className={`flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                                mobileCodingView === 'interviewer'
                                    ? 'bg-indigo-600 text-white shadow'
                                    : 'bg-[var(--surface-secondary)] text-[var(--text-secondary)]'
                            }`}
                        >
                            Interviewer &amp; Chat
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileCodingView('code')}
                            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                                mobileCodingView === 'code'
                                    ? 'bg-gradient-to-r from-cyan-500 to-indigo-600 text-white shadow'
                                    : 'bg-[var(--surface-secondary)] text-[var(--text-secondary)]'
                            }`}
                        >
                            <Code2 className="w-3.5 h-3.5" />
                            <span>Code Editor</span>
                        </button>
                    </div>

                    <div className="hidden lg:flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <Code2 className="w-4 h-4 text-cyan-400" />
                        <span className="font-semibold text-[var(--text-primary)]">
                            Integrated Live Coding Round
                        </span>
                        <span>• Drag divider to resize panels</span>
                    </div>

                    <div className="hidden lg:flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                setLeftCollapsed((v) => !v);
                                if (codingCollapsed) setCodingCollapsed(false);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] hover:border-cyan-400/40"
                        >
                            {leftCollapsed ? <PanelLeftOpen className="w-3.5 h-3.5" /> : <PanelLeftClose className="w-3.5 h-3.5" />}
                            <span>{leftCollapsed ? 'Show Ananya' : 'Collapse Ananya'}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setCodingCollapsed((v) => !v);
                                if (leftCollapsed) setLeftCollapsed(false);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] hover:border-cyan-400/40"
                        >
                            {codingCollapsed ? <PanelRightOpen className="w-3.5 h-3.5" /> : <PanelRightClose className="w-3.5 h-3.5" />}
                            <span>{codingCollapsed ? 'Show Code Editor' : 'Collapse Code'}</span>
                        </button>
                    </div>
                </div>
            )}

            {/* Side-by-Side Unobstructed Studio Workspace / Split-Screen Coding Workspace */}
            <div
                ref={splitContainerRef}
                className={
                    isSplitCoding
                        ? 'flex flex-col lg:flex-row gap-4 items-stretch min-w-0'
                        : 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start min-w-0'
                }
            >
                {/* LEFT COLUMN: Ananya Video Stage + Controls + 9-Stage Pipeline */}
                <div
                    key="interviewer-pane"
                    style={
                        isSplitCoding && !leftCollapsed && !codingCollapsed
                            ? { flexBasis: `${splitLeftPct}%` }
                            : undefined
                    }
                    className={`min-w-0 space-y-4 ${
                        isSplitCoding
                            ? leftCollapsed
                                ? 'lg:hidden w-full'
                                : codingCollapsed
                                  ? 'w-full'
                                  : 'w-full lg:shrink-0'
                            : chatOpen
                              ? 'lg:col-span-7'
                              : 'lg:col-span-12'
                    }`}
                >
                    {/* Live Neural Talking-Head Video Viewport (compact on mobile when Code tab active) */}
                    <div
                        className={`relative w-full rounded-3xl overflow-hidden bg-[#060b16] border border-white/10 shadow-[0_24px_70px_rgba(0,0,0,0.65)] ${
                            isSplitCoding && mobileCodingView === 'code'
                                ? 'h-40 sm:h-48 lg:h-auto lg:aspect-video'
                                : 'aspect-video'
                        }`}
                    >
                        <video
                            ref={videoRef}
                            playsInline
                            autoPlay
                            className={`w-full h-full object-cover object-center transition-opacity duration-500 ${
                                activeMode === 'voice'
                                    ? 'opacity-0 pointer-events-none'
                                    : fsm === 'PRE_JOIN' || fsm === 'ERROR'
                                      ? 'opacity-20'
                                      : 'opacity-100'
                            }`}
                        />
                        <audio ref={simliAudioRef} autoPlay playsInline className="sr-only" />
                        {activeMode === 'voice' && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#070d1d] via-[#0b1630] to-[#060b16] px-6 text-center">
                                <div className="relative flex items-center justify-center">
                                    <span
                                        className={`absolute h-32 w-32 rounded-full border border-cyan-400/25 ${
                                            fsm === 'AI_SPEAKING' ? 'animate-ping' : ''
                                        }`}
                                    />
                                    <span
                                        className={`absolute h-24 w-24 rounded-full border border-indigo-400/35 ${
                                            fsm === 'AI_SPEAKING' ? 'animate-pulse' : ''
                                        }`}
                                    />
                                    <div className="relative h-20 w-20 rounded-full bg-gradient-to-tr from-cyan-500/25 to-indigo-500/30 border border-cyan-300/40 flex items-center justify-center shadow-[0_0_40px_rgba(34,211,238,0.28)]">
                                        <AudioLines
                                            className={`w-8 h-8 text-cyan-300 ${
                                                fsm === 'AI_SPEAKING' ? 'animate-pulse' : ''
                                            }`}
                                        />
                                    </div>
                                </div>
                                <p className="mt-5 text-sm font-semibold text-white">
                                    Ananya Sharma • Voice Interview Studio
                                </p>
                                <p className="mt-1 text-xs text-slate-400 max-w-sm">
                                    {modeNotice || 'Neural voice session active'}
                                </p>
                            </div>
                        )}

                        {/* Top-left Brand & Interviewer Badge */}
                        <div className="absolute top-3 left-3 sm:top-4 sm:left-4 z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/10">
                            <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
                            <div className="flex flex-col leading-tight">
                                <span className="text-[10px] font-bold tracking-[0.18em] uppercase text-cyan-300">
                                    ASHVANCE TECH
                                </span>
                                <span className="text-xs font-medium text-slate-100">
                                    Ananya Sharma • Senior Technical Interviewer
                                </span>
                            </div>
                        </div>

                        {/* Top-right Live Status Pill + Timer + Question Counter */}
                        <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-20 flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/10">
                            {fsm === 'LISTENING' && (
                                <div className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                                    {[0.55, 0.9, 0.7, 1].map((mult, idx) => (
                                        <span
                                            key={idx}
                                            className="w-0.5 rounded-full bg-emerald-400 transition-all duration-100"
                                            style={{
                                                height: `${Math.max(
                                                    25,
                                                    Math.min(100, audioLevel * 100 * mult)
                                                )}%`,
                                            }}
                                        />
                                    ))}
                                </div>
                            )}
                            {fsm === 'AI_SPEAKING' && (
                                <AudioLines className="w-3.5 h-3.5 text-cyan-300 animate-pulse" />
                            )}
                            {fsm === 'THINKING' && (
                                <span className="h-2 w-2 rounded-full bg-amber-400 animate-ping" />
                            )}
                            <span className="text-xs font-medium text-slate-100">
                                {statusLabel}
                            </span>
                            <span className="hidden sm:inline text-[11px] font-mono text-slate-300 pl-2 border-l border-white/15">
                                Q{questionNumber}/{maxQuestions}
                            </span>
                            <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300 pl-2 border-l border-white/15">
                                <Clock className="w-3 h-3" />
                                {formatElapsed(elapsedSeconds)}
                            </span>
                        </div>

                        {/* Live subtitles stay outside the video frame so Ananya's face & lip-sync remain 100% unobstructed */}

                        {/* Unobtrusive One-Tap Voice Unlocker if browser blocked autoplay before interaction */}
                        {audioBlocked && (
                            <button
                                type="button"
                                onClick={() => {
                                    if (!pendingReplayTextRef.current && lastSpokenTextRef.current) {
                                        pendingReplayTextRef.current = lastSpokenTextRef.current;
                                    }
                                    void unlockAndReplayAudio();
                                }}
                                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs sm:text-sm shadow-lg animate-bounce cursor-pointer"
                            >
                                <Volume2 className="w-4 h-4" />
                                <span>Tap to enable Ananya&apos;s voice</span>
                            </button>
                        )}

                        {/* PRE_JOIN Launch Overlay */}
                        {fsm === 'PRE_JOIN' && (
                            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-slate-950/80 via-[#070d1d]/85 to-slate-950/92 backdrop-blur-[2px]">
                                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-xs font-medium mb-3">
                                    <Video className="w-3.5 h-3.5" />
                                    <span>Live AI Voice &amp; Lip-Sync Studio</span>
                                </div>
                                <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight max-w-lg">
                                    Welcome, {candidateName}
                                </h1>
                                <p className="mt-2 text-sm text-slate-300 max-w-md">
                                    Connecting <span className="text-white font-semibold">Ananya Sharma</span> for your{' '}
                                    <span className="text-cyan-300 font-semibold">{resolvedPosition}</span> interview...
                                </p>
                                <button
                                    type="button"
                                    onClick={handleStartInterview}
                                    className="mt-5 inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-semibold text-sm sm:text-base shadow-[0_12px_35px_rgba(6,182,212,0.35)] transition-all active:scale-95"
                                >
                                    <Sparkles className="w-4 h-4" />
                                    <span>Start Interview with Ananya</span>
                                </button>
                            </div>
                        )}

                        {/* CONNECTING Overlay */}
                        {fsm === 'CONNECTING' && (
                            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 bg-slate-950/80 backdrop-blur-sm">
                                <div className="h-11 w-11 rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin mb-4" />
                                <p className="text-base font-medium text-white">
                                    Connecting to Ananya Sharma...
                                </p>
                                <p className="text-xs text-slate-400 mt-1">
                                    Initializing AI interviewer &amp; lip-sync voice stream
                                </p>
                            </div>
                        )}

                        {/* ERROR Overlay */}
                        {fsm === 'ERROR' && errorState && (
                            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-slate-950/90 backdrop-blur-md">
                                <div className="h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 mb-4">
                                    <AlertTriangle className="w-6 h-6" />
                                </div>
                                <h2 className="text-lg sm:text-xl font-semibold text-white">
                                    {errorState.title}
                                </h2>
                                <p className="mt-2 text-sm text-slate-300 max-w-md">
                                    {errorState.message}
                                </p>
                                {errorState.missingKeys && errorState.missingKeys.length > 0 && (
                                    <div className="mt-3 px-3.5 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-xs font-mono text-cyan-300">
                                        Required backend env: {errorState.missingKeys.join(', ')}
                                    </div>
                                )}
                                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                                    <button
                                        type="button"
                                        onClick={handleStartInterview}
                                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-slate-950 font-semibold text-sm hover:bg-slate-200 transition"
                                    >
                                        <RotateCcw className="w-4 h-4" />
                                        <span>Retry Live Video</span>
                                    </button>
                                    {errorState.allowTextFallback && (
                                        <button
                                            type="button"
                                            onClick={handleStartTextOnly}
                                            className="px-4 py-2.5 rounded-full bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 text-sm font-medium hover:bg-cyan-500/30 transition"
                                        >
                                            Continue Voice-Only
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => transitionFSM('PRE_JOIN')}
                                        className="px-4 py-2.5 rounded-full bg-white/10 text-slate-200 text-sm hover:bg-white/15 transition"
                                    >
                                        Back
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Dedicated Control Bar & Progression (collapsed on mobile Code tab so editor sits right below Ananya's compact video) */}
                    <div className={isSplitCoding && mobileCodingView === 'code' ? 'hidden lg:block space-y-4' : 'space-y-4'}>
                    {fsm !== 'PRE_JOIN' && (
                        <>
                            {(fsm === 'AI_SPEAKING' && ananyaCaption) ||
                            (fsm === 'LISTENING' && activeSpeechCaption) ? (
                                <div className="glass-card px-4 py-2.5 border border-[var(--border)] flex items-center justify-between gap-3 text-xs sm:text-sm">
                                    {fsm === 'AI_SPEAKING' && ananyaCaption ? (
                                        <p className="text-[var(--text-primary)] leading-snug">
                                            <span className="text-cyan-500 font-semibold mr-1.5">
                                                Ananya:
                                            </span>
                                            {ananyaCaption}
                                        </p>
                                    ) : (
                                        <div className="w-full flex items-center justify-between gap-3">
                                            <p className="text-[var(--text-primary)] leading-snug">
                                                <span className="text-emerald-500 font-semibold mr-1.5">
                                                    You:
                                                </span>
                                                {activeSpeechCaption}
                                            </p>
                                            <button
                                                type="button"
                                                onClick={submitCurrentUtterance}
                                                className="shrink-0 px-3 py-1 rounded-full bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 transition"
                                            >
                                                Send
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ) : null}
                            <div className="glass-card p-3 sm:p-3.5 border border-[var(--border)] flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleToggleMute}
                                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold border transition active:scale-95 ${
                                        isMuted
                                            ? 'bg-amber-500/15 border-amber-400/40 text-amber-400'
                                            : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)] hover:border-cyan-400/40'
                                    }`}
                                >
                                    {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-emerald-400" />}
                                    <span>{isMuted ? 'Muted' : 'Mic On'}</span>
                                </button>

                                {fsm === 'LISTENING' && !isMuted && Boolean(micStreamRef.current) && (
                                    <span
                                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold border transition ${
                                            transcribingManual
                                                ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-400'
                                                : handsFreeVoiceActive
                                                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-400 animate-pulse'
                                                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                        }`}
                                    >
                                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                                        <span>
                                            {transcribingManual
                                                ? 'Processing your answer...'
                                                : handsFreeVoiceActive
                                                  ? 'Hearing you speak...'
                                                  : 'Hands-Free Mic Always On'}
                                        </span>
                                    </span>
                                )}

                                {usingRecorderFallback &&
                                    fsm === 'LISTENING' &&
                                    !isMuted &&
                                    Boolean(micStreamRef.current) &&
                                    isManualRecording && (
                                        <button
                                            type="button"
                                            onClick={handleToggleManualRecording}
                                            disabled={transcribingManual}
                                            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold border bg-rose-500 border-rose-400 text-white animate-pulse"
                                        >
                                            <Square className="w-3.5 h-3.5" />
                                            <span>Stop &amp; Send</span>
                                        </button>
                                    )}

                                {fsm === 'AI_SPEAKING' && (
                                    <button
                                        type="button"
                                        onClick={handleInterruptToSpeak}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition active:scale-95"
                                    >
                                        <Mic className="w-3.5 h-3.5" />
                                        <span>Answer Now</span>
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center gap-2">
                                {Boolean(ananyaCaption) && fsm !== 'CONNECTING' && fsm !== 'COMPLETED' && (
                                    <button
                                        type="button"
                                        onClick={() => void handleReplayAnanyaVoice()}
                                        disabled={fsm === 'THINKING'}
                                        title="Replay Ananya's current voice response"
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] hover:border-cyan-400/50 transition disabled:opacity-50"
                                    >
                                        <Volume2 className="w-4 h-4 text-cyan-400" />
                                        <span className="hidden sm:inline">Replay Voice</span>
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => setChatOpen((v) => !v)}
                                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-primary)] hover:border-cyan-400/40 transition"
                                >
                                    {chatOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
                                    <span>{chatOpen ? 'Hide Chat' : 'Show Chat'}</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={handleEndInterview}
                                    disabled={endingSession}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-lg transition active:scale-95 disabled:opacity-60"
                                >
                                    <PhoneOff className="w-4 h-4" />
                                    <span>{endingSession ? 'Ending...' : 'End Interview'}</span>
                                </button>
                            </div>
                        </div>
                        </>
                    )}

                    {/* Compact Desktop Coding Clarification Input & Recent Transcript */}
                    {isSplitCoding && (
                        <div className="hidden lg:block glass-card p-3 border border-[var(--border)] space-y-2">
                            {ananyaCaption && (
                                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                    <strong className="text-cyan-400">Ananya:</strong> {ananyaCaption}
                                </p>
                            )}
                            <form onSubmit={handleTypedSubmit} className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={typedFallback}
                                    onChange={(e) => setTypedFallback(e.target.value)}
                                    disabled={fsm === 'PRE_JOIN' || fsm === 'COMPLETED'}
                                    placeholder="Ask Ananya a clarification while coding..."
                                    className="flex-1 px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-cyan-400"
                                />
                                <button
                                    type="submit"
                                    disabled={!typedFallback.trim() || fsm === 'THINKING'}
                                    className="p-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white disabled:opacity-40"
                                    aria-label="Ask Ananya while coding"
                                >
                                    <Send className="w-3.5 h-3.5" />
                                </button>
                            </form>
                        </div>
                    )}

                    {/* 9-Stage Interview Progress & Session Telemetry Card (fills blank space meaningfully) */}
                    <div className="glass-card p-4 border border-[var(--border)] space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--secondary)]">
                                    Interview Progression
                                </span>
                                <span className="text-xs font-semibold text-[var(--text-primary)]">
                                    • {INTERVIEW_STAGES[activeStageIdx]?.label || currentStage.replace(/_/g, ' ')}
                                </span>
                            </div>
                            <span className="text-xs font-mono font-bold text-[var(--text-secondary)]">
                                Question {questionNumber} of {maxQuestions} ({progressPercent}%)
                            </span>
                        </div>

                        <div className="w-full h-1.5 rounded-full bg-[var(--surface-secondary)] overflow-hidden">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-purple-500 transition-all duration-500"
                                style={{ width: `${progressPercent}%` }}
                            />
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5">
                            {INTERVIEW_STAGES.map((st, idx) => {
                                const done = idx < activeStageIdx || fsm === 'COMPLETED';
                                const active = idx === activeStageIdx && fsm !== 'COMPLETED';
                                return (
                                    <div
                                        key={st.key}
                                        className={`px-2 py-1.5 rounded-xl border text-[10px] font-semibold flex items-center justify-center gap-1 transition-all ${
                                            active
                                                ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-300 shadow-sm'
                                                : done
                                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                                  : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-muted)] opacity-75'
                                        }`}
                                    >
                                        {done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                                        <span className="truncate">{st.label}</span>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Session Telemetry Footer */}
                        <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[var(--text-secondary)]">
                            <div className="flex flex-wrap items-center gap-3">
                                <span>
                                    Candidate: <strong className="text-[var(--text-primary)]">{candidateName}</strong>
                                </span>
                                <span className="text-[var(--text-muted)]">•</span>
                                <span>
                                    Role: <strong className="text-[var(--text-primary)]">{resolvedPosition}</strong>
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Proctoring Active
                                </span>
                                <span className="text-[var(--text-muted)]">•</span>
                                <label className="inline-flex items-center gap-1.5">
                                    <span className="text-[var(--text-muted)]">Avatar:</span>
                                    <select
                                        aria-label="Interviewer avatar"
                                        value={selectedPersona}
                                        onChange={(e) => handleSwitchPersona(e.target.value as AvatarPersonaId)}
                                        className="bg-[var(--surface-secondary)] border border-[var(--border)] rounded-lg px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] focus:outline-none focus:border-cyan-400"
                                    >
                                        {AVATAR_PERSONAS.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                        </div>
                    </div>
                    </div>
                </div>

                {/* RIGHT COLUMN: Side-by-Side Live Conversation & Quick-Answer Panel (never hides face!) */}
                {chatOpen && (!isSplitCoding || mobileCodingView === 'interviewer') && (
                    <aside
                        key="chat-pane"
                        className={`${
                            isSplitCoding
                                ? 'w-full lg:hidden'
                                : 'lg:col-span-5'
                        } glass-card border border-[var(--border)] flex flex-col h-[460px] lg:h-[620px] overflow-hidden shadow-2xl min-w-0`}
                    >
                        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border)] bg-[var(--surface-secondary)]/60">
                            <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-400">
                                    <MessageSquare className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                                        Live Interview Conversation
                                    </h3>
                                    <p className="text-[11px] text-[var(--text-secondary)]">
                                        Stage: {currentStage.replace(/_/g, ' ')} • {transcripts.length} messages
                                    </p>
                                </div>
                            </div>
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/25">
                                {fsm === 'PRE_JOIN' ? 'READY' : 'LIVE'}
                            </span>
                        </div>

                        <div
                            ref={transcriptScrollRef}
                            className="flex-1 overflow-y-auto p-4 space-y-3"
                        >
                            {transcripts.length === 0 ? (
                                <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
                                    <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-400/25 flex items-center justify-center text-indigo-400">
                                        <Sparkles className="w-5 h-5" />
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                                            Starting Your Interview
                                        </p>
                                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-xs">
                                            Connecting automatically with <strong>Hands-Free Mic Always On</strong>. Spoken answers and text replies will appear here side by side.
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                transcripts.map((item) => (
                                    <div
                                        key={item.id}
                                        className={`flex flex-col ${
                                            item.speaker === 'candidate'
                                                ? 'items-end'
                                                : 'items-start'
                                        }`}
                                    >
                                        <span className="text-[10px] font-medium text-[var(--text-muted)] mb-1">
                                            {item.speaker === 'ananya' ? 'Ananya Sharma' : candidateName}{' '}
                                            • {item.timestamp}
                                        </span>
                                        <div
                                            className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                                                item.speaker === 'ananya'
                                                    ? 'bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border)]'
                                                    : 'bg-gradient-to-r from-indigo-600/85 to-cyan-600/85 text-white shadow-sm'
                                            }`}
                                        >
                                            {item.text}
                                        </div>
                                    </div>
                                ))
                            )}

                            {fsm === 'THINKING' && (
                                <div className="flex items-start gap-2 text-xs text-[var(--text-secondary)] animate-pulse">
                                    <span className="px-3 py-2 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border)]">
                                        Ananya is reviewing your answer...
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Quick Clarification Chips when Listening */}
                        {fsm !== 'PRE_JOIN' && fsm !== 'COMPLETED' && (
                            <div className="px-3 pt-2 flex flex-wrap gap-1.5 border-t border-[var(--border)] bg-[var(--surface-secondary)]/30">
                                {['Could you repeat that?', 'Can you clarify the question?'].map((chip) => (
                                    <button
                                        key={chip}
                                        type="button"
                                        disabled={fsm === 'THINKING'}
                                        onClick={() => sendUserResponse(chip)}
                                        className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--surface-secondary)] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-cyan-400/40 transition disabled:opacity-40"
                                    >
                                        {chip}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* Typed Response Box */}
                        <form
                            onSubmit={handleTypedSubmit}
                            className="p-3 border-t border-[var(--border)] flex items-center gap-2 bg-[var(--surface-card)]"
                        >
                            <input
                                type="text"
                                value={typedFallback}
                                onChange={(e) => setTypedFallback(e.target.value)}
                                disabled={fsm === 'PRE_JOIN' || fsm === 'COMPLETED'}
                                placeholder={
                                    fsm === 'PRE_JOIN'
                                        ? 'Start interview to respond...'
                                        : 'Type an answer or clarification...'
                                }
                                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-cyan-400 disabled:opacity-50"
                            />
                            <button
                                type="submit"
                                disabled={!typedFallback.trim() || fsm === 'THINKING' || fsm === 'PRE_JOIN' || fsm === 'COMPLETED'}
                                className="p-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-white hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-40 transition"
                                aria-label="Send typed response"
                            >
                                <Send className="w-4 h-4" />
                            </button>
                        </form>
                    </aside>
                )}

                {/* Desktop Resizable Splitter Handle */}
                {isSplitCoding && !leftCollapsed && !codingCollapsed && (
                    <div
                        role="separator"
                        aria-orientation="vertical"
                        aria-label="Resize interviewer and coding panels"
                        onMouseDown={() => {
                            isResizingRef.current = true;
                        }}
                        className="hidden lg:flex w-2 shrink-0 cursor-col-resize items-center justify-center group select-none"
                    >
                        <div className="w-1 h-24 rounded-full bg-[var(--border)] group-hover:bg-cyan-400 transition-colors" />
                    </div>
                )}

                {/* RIGHT SPLIT PANE: Integrated Online Coding Workspace */}
                {isSplitCoding && codingRound && !codingCollapsed && (
                    <div
                        key="coding-pane"
                        className={`min-w-0 flex-1 ${
                            mobileCodingView === 'code' ? 'block' : 'hidden lg:block'
                        }`}
                    >
                        <CodingWorkspace
                            candidateId={candidateId}
                            secureToken={secureToken}
                            codingRound={codingRound}
                            onSubmitted={handleCodingSubmitted}
                            onFallbackSkip={handleFallbackSkipCoding}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
