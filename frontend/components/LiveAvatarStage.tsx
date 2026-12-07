'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    LiveAvatarSession,
    SessionEvent,
    AgentEventsEnum,
} from '@heygen/liveavatar-web-sdk';
import { useMicVAD } from '@ricky0123/vad-react';
import {
    Mic,
    MicOff,
    PhoneOff,
    MessageSquare,
    X,
    Send,
    Sparkles,
    AlertTriangle,
    RotateCcw,
    Video,
} from 'lucide-react';
import {
    createAvatarSession,
    endAvatarSession,
    streamAnanyaCompletion,
    ProviderUnavailableError,
    type AnanyaMetaPayload,
} from '@/lib/api';
import { DeepgramSttClient } from '@/lib/deepgramStt';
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
    const [fsm, setFsm] = useState<InterviewFSMState>('PRE_JOIN');
    const [isMuted, setIsMuted] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
    const [liveInterim, setLiveInterim] = useState('');
    const [committedUtterance, setCommittedUtterance] = useState('');
    const [audioLevel, setAudioLevel] = useState(0);
    const [currentStage, setCurrentStage] = useState(initialStage);
    const [questionNumber, setQuestionNumber] = useState(1);
    const [maxQuestions, setMaxQuestions] = useState(12);
    const [errorState, setErrorState] = useState<{
        title: string;
        message: string;
        missingKeys?: string[];
    } | null>(null);
    const [typedFallback, setTypedFallback] = useState('');
    const [endingSession, setEndingSession] = useState(false);

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const sessionRef = useRef<LiveAvatarSession | null>(null);
    const sessionMetaRef = useRef<{
        sessionId: string | null;
        sessionToken: string | null;
    }>({ sessionId: null, sessionToken: null });
    const micStreamRef = useRef<MediaStream | null>(null);
    const deepgramRef = useRef<DeepgramSttClient | null>(null);
    const completionAbortRef = useRef<AbortController | null>(null);
    const fsmRef = useRef<InterviewFSMState>('PRE_JOIN');
    const currentQuestionOrderRef = useRef<number | undefined>(undefined);
    const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const idleCheckinSentRef = useRef(false);
    const committedTextRef = useRef('');
    const interimTextRef = useRef('');
    const isMutedRef = useRef(false);
    const cleanedUpRef = useRef(false);
    const audioUnlockCtxRef = useRef<AudioContext | null>(null);
    const completionTriggeredRef = useRef(false);

    const transitionFSM = useCallback((next: InterviewFSMState) => {
        setFsm((prev) => {
            if (!canTransitionFSM(prev, next)) {
                return prev;
            }
            fsmRef.current = next;
            return next;
        });
    }, []);

    const appendTranscript = useCallback(
        (speaker: 'ananya' | 'candidate', text: string, stage?: string) => {
            const clean = text.trim();
            if (!clean) return;
            setTranscripts((prev) => [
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
            ]);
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

    // Silero VAD for low-latency (<150ms) acoustic barge-in
    const vad = useMicVAD({
        startOnLoad: false,
        baseAssetPath: '/vad/',
        onnxWASMBasePath: '/vad/',
        model: 'v5',
        positiveSpeechThreshold: 0.65,
        negativeSpeechThreshold: 0.4,
        minSpeechMs: 90,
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
        pauseStream: async () => {
            // Keep underlying MediaStream active for Deepgram STT
        },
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
        onSpeechStart: () => {
            if (isMutedRef.current) return;
            if (fsmRef.current === 'AI_SPEAKING' || fsmRef.current === 'THINKING') {
                // Immediate <150ms barge-in: abort SSE stream + interrupt LiveAvatar speech
                completionAbortRef.current?.abort();
                completionAbortRef.current = null;
                try {
                    sessionRef.current?.interrupt();
                } catch {
                    // Ignore interrupt error if session closed
                }
                deepgramRef.current?.setPaused(false);
                transitionFSM('LISTENING');
            }
            if (idleTimerRef.current) {
                clearTimeout(idleTimerRef.current);
                idleTimerRef.current = null;
            }
        },
    });

    const vadPauseRef = useRef(vad.pause);
    vadPauseRef.current = vad.pause;

    const teardownAll = useCallback(
        (useBeacon: boolean) => {
            if (cleanedUpRef.current) return;
            cleanedUpRef.current = true;
            clearTurnTimers();

            completionAbortRef.current?.abort();
            completionAbortRef.current = null;

            vadPauseRef.current().catch(() => {});

            if (deepgramRef.current) {
                deepgramRef.current.close();
                deepgramRef.current = null;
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
            if (sessionId || sessionToken) {
                void endAvatarSession({ sessionId, sessionToken }, useBeacon);
                sessionMetaRef.current = { sessionId: null, sessionToken: null };
            }
        },
        [clearTurnTimers]
    );

    // Zero-leak teardown on unmount / tab close / mobile pagehide
    useEffect(() => {
        const onPageHide = () => teardownAll(true);
        window.addEventListener('pagehide', onPageHide);
        window.addEventListener('beforeunload', onPageHide);
        return () => {
            window.removeEventListener('pagehide', onPageHide);
            window.removeEventListener('beforeunload', onPageHide);
            teardownAll(false);
        };
    }, [teardownAll]);

    const scheduleIdleCheckIn = useCallback(() => {
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        if (idleCheckinSentRef.current) return;

        idleTimerRef.current = setTimeout(() => {
            if (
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
            try {
                sessionRef.current?.repeat(nudge);
            } catch {
                // Ignore if session disconnected
            }
        }, SMART_PAUSE_IDLE_CHECKIN_MS);
    }, [appendTranscript, currentStage]);

    const runAnanyaTurn = useCallback(
        async (answerText?: string) => {
            clearTurnTimers();
            deepgramRef.current?.setPaused(true);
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
                    },
                    {
                        signal: controller.signal,
                        onMeta: (m) => {
                            streamedMeta = m;
                        },
                    }
                );

                if (controller.signal.aborted) return;

                const finalMeta = meta || streamedMeta;
                if (finalMeta) {
                    if (finalMeta.question_order) {
                        currentQuestionOrderRef.current = finalMeta.question_order;
                        setQuestionNumber(finalMeta.question_order);
                    }
                    if (finalMeta.stage) {
                        setCurrentStage(finalMeta.stage);
                        onStageChange?.(finalMeta.stage);
                    }
                }

                const cleanReply = (spokenText || '').trim();
                if (cleanReply) {
                    appendTranscript('ananya', cleanReply, finalMeta?.stage);
                    idleCheckinSentRef.current = false;
                    if (sessionRef.current) {
                        sessionRef.current.repeat(cleanReply);
                    } else {
                        transitionFSM('LISTENING');
                        deepgramRef.current?.setPaused(false);
                    }
                }

                if (finalMeta?.is_interview_complete && !completionTriggeredRef.current) {
                    completionTriggeredRef.current = true;
                    // Wait briefly for Ananya's closing remarks to play before transitioning
                    setTimeout(() => {
                        transitionFSM('COMPLETED');
                        teardownAll(false);
                        onInterviewComplete(finalMeta.candidate_id || candidateId);
                    }, 4500);
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') {
                    return;
                }
                const message =
                    err instanceof Error
                        ? err.message
                        : 'Unable to reach AI interviewer.';
                setErrorState({
                    title: 'Conversation interrupted',
                    message,
                });
                transitionFSM('ERROR');
                deepgramRef.current?.setPaused(true);
            }
        },
        [
            appendTranscript,
            candidateId,
            clearTurnTimers,
            onInterviewComplete,
            onStageChange,
            secureToken,
            teardownAll,
            transitionFSM,
        ]
    );

    const submitCurrentUtterance = useCallback(() => {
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

    const handleStartInterview = useCallback(async () => {
        setErrorState(null);
        cleanedUpRef.current = false;
        completionTriggeredRef.current = false;
        transitionFSM('CONNECTING');

        // 1. Synchronous click gesture: unlock iOS/Android/Desktop Web Audio + Microphone
        try {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext })
                    .webkitAudioContext;
            if (AudioCtx) {
                const ctx = new AudioCtx();
                await ctx.resume();
                audioUnlockCtxRef.current = ctx;
            }
        } catch {
            // Continue — LiveAvatar video element will still play cleanly
        }

        try {
            if (!micStreamRef.current) {
                micStreamRef.current = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    },
                });
            }
            if (videoRef.current) {
                videoRef.current.muted = false;
                videoRef.current.play().catch(() => {});
            }
        } catch {
            setErrorState({
                title: 'Microphone access required',
                message:
                    'Please allow microphone access in your browser settings to speak with Ananya Sharma.',
            });
            transitionFSM('ERROR');
            return;
        }

        try {
            // 2. Initialize server-side LiveAvatar WebRTC session token
            const avatarSession = await createAvatarSession({
                candidateId,
                secureToken,
            });
            sessionMetaRef.current = {
                sessionId: avatarSession.session_id,
                sessionToken: avatarSession.session_token,
            };
            setMaxQuestions(avatarSession.max_questions || 12);
            if (avatarSession.current_stage) {
                setCurrentStage(avatarSession.current_stage);
                onStageChange?.(avatarSession.current_stage);
            }
            if (avatarSession.question_order) {
                currentQuestionOrderRef.current = avatarSession.question_order;
                setQuestionNumber(avatarSession.question_order);
            }

            // 3. Connect Deepgram Nova-2 (en-IN) STT via short-lived backend grant
            const dg = new DeepgramSttClient({
                stream: micStreamRef.current,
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
                onError: (err) => {
                    setErrorState({
                        title: 'Speech recognition disconnected',
                        message: err.message,
                    });
                },
            });
            deepgramRef.current = dg;
            dg.setPaused(true);
            await dg.connect();

            // 4. Connect HeyGen LiveAvatar WebRTC room & subscribe to avatar lifecycle events
            const session = new LiveAvatarSession(avatarSession.session_token, {
                apiUrl: avatarSession.liveavatar_api_url,
                autoKeepAlive: true,
            });
            sessionRef.current = session;

            session.on(SessionEvent.SESSION_STREAM_READY, () => {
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
                    session.repeat(avatarSession.opening_question);
                } else {
                    void runAnanyaTurn(undefined);
                }
            });

            session.on(AgentEventsEnum.AVATAR_SPEAK_STARTED, () => {
                clearTurnTimers();
                deepgramRef.current?.setPaused(true);
                transitionFSM('AI_SPEAKING');
            });

            session.on(AgentEventsEnum.AVATAR_SPEAK_ENDED, () => {
                if (completionTriggeredRef.current) return;
                transitionFSM('LISTENING');
                deepgramRef.current?.setPaused(isMutedRef.current);
                scheduleIdleCheckIn();
            });

            session.on(SessionEvent.SESSION_DISCONNECTED, () => {
                if (!cleanedUpRef.current && fsmRef.current !== 'COMPLETED') {
                    setErrorState({
                        title: 'Video stream ended',
                        message:
                            'The live interview connection closed. Click Retry Connection to reconnect.',
                    });
                    transitionFSM('ERROR');
                }
            });

            await session.start();
            await vad.start();
        } catch (err) {
            teardownAll(false);
            if (err instanceof ProviderUnavailableError) {
                setErrorState({
                    title: 'Live video provider configuration required',
                    message: err.message,
                    missingKeys: err.missingKeys,
                });
            } else {
                setErrorState({
                    title: 'Unable to start live video session',
                    message:
                        err instanceof Error
                            ? err.message
                            : 'Unexpected connection error.',
                });
            }
            transitionFSM('ERROR');
        }
    }, [
        appendTranscript,
        candidateId,
        clearTurnTimers,
        onStageChange,
        runAnanyaTurn,
        scheduleIdleCheckIn,
        scheduleSmartPause,
        secureToken,
        teardownAll,
        transitionFSM,
        vad,
    ]);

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
            return next;
        });
    }, []);

    const handleEndInterview = useCallback(async () => {
        setEndingSession(true);
        transitionFSM('COMPLETED');
        teardownAll(false);
        if (onFinishEarly) {
            try {
                await onFinishEarly();
            } catch {
                // Report page fallback still runs
            }
        }
        onInterviewComplete(candidateId);
    }, [candidateId, onFinishEarly, onInterviewComplete, teardownAll, transitionFSM]);

    const handleTypedSubmit = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            const text = typedFallback.trim();
            if (!text || fsm === 'THINKING' || fsm === 'COMPLETED') return;
            setTypedFallback('');
            clearTurnTimers();
            if (fsmRef.current === 'AI_SPEAKING') {
                completionAbortRef.current?.abort();
                try {
                    sessionRef.current?.interrupt();
                } catch {
                    // Ignore
                }
            }
            appendTranscript('candidate', text, currentStage);
            void runAnanyaTurn(text);
        },
        [appendTranscript, clearTurnTimers, currentStage, fsm, runAnanyaTurn, typedFallback]
    );

    const activeSpeechCaption = [committedUtterance, liveInterim]
        .filter(Boolean)
        .join(' ');
    const statusLabel = getFSMStatusLabel(fsm);

    return (
        <div className="relative flex flex-col items-center justify-center w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
            {/* Minimalist WebRTC Video Stage */}
            <div className="relative w-full aspect-[4/5] sm:aspect-video rounded-3xl overflow-hidden bg-[#060b16] border border-white/10 shadow-[0_30px_80px_rgba(0,0,0,0.7)]">
                {/* LiveAvatar Remote WebRTC Video Element */}
                <video
                    ref={videoRef}
                    playsInline
                    autoPlay
                    className={`w-full h-full object-cover transition-opacity duration-500 ${
                        fsm === 'PRE_JOIN' || fsm === 'ERROR'
                            ? 'opacity-10'
                            : 'opacity-100'
                    }`}
                />

                {/* Top-left subtle ASHVANCE TECH watermark & Interviewer Name */}
                <div className="absolute top-3 left-3 sm:top-5 sm:left-5 z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/10">
                    <span className="h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]" />
                    <div className="flex flex-col leading-tight">
                        <span className="text-[10px] font-bold tracking-[0.2em] uppercase text-cyan-300">
                            ASHVANCE TECH
                        </span>
                        <span className="text-xs font-medium text-slate-100">
                            Ananya Sharma • Senior Technical Interviewer
                        </span>
                    </div>
                </div>

                {/* Top-right Live Status Pill & Progress */}
                <div className="absolute top-3 right-3 sm:top-5 sm:right-5 z-20 flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/10">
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
                        <span className="h-2 w-2 rounded-full bg-violet-400 animate-pulse" />
                    )}
                    {fsm === 'THINKING' && (
                        <span className="h-2 w-2 rounded-full bg-amber-400 animate-ping" />
                    )}
                    <span className="text-xs font-medium text-slate-100">
                        {statusLabel}
                    </span>
                    <span className="hidden sm:inline text-[11px] font-mono text-slate-400 pl-2 border-l border-white/15">
                        Q{questionNumber}/{maxQuestions}
                    </span>
                </div>

                {/* PRE_JOIN Single-Tap Studio Launch Overlay */}
                {fsm === 'PRE_JOIN' && (
                    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-slate-950/85 via-[#070d1d]/92 to-slate-950/95">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/25 text-cyan-300 text-xs font-medium mb-4">
                            <Video className="w-3.5 h-3.5" />
                            <span>Live WebRTC Video Interview</span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight max-w-lg">
                            Welcome, {candidateName}
                        </h1>
                        <p className="mt-2.5 text-sm sm:text-base text-slate-300 max-w-md">
                            You&apos;re joining <span className="text-white font-medium">Ananya Sharma</span> for your{' '}
                            <span className="text-cyan-300 font-medium">{position}</span> technical interview.
                        </p>
                        <button
                            type="button"
                            onClick={handleStartInterview}
                            className="mt-7 inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-semibold text-sm sm:text-base shadow-[0_12px_35px_rgba(6,182,212,0.35)] transition-all active:scale-95"
                        >
                            <Sparkles className="w-4 h-4" />
                            <span>Start Interview with Ananya</span>
                        </button>
                        <p className="mt-3 text-xs text-slate-400">
                            Enables microphone & live audio in one tap. Speak naturally anytime.
                        </p>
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
                            Negotiating WebRTC media & speech stream
                        </p>
                    </div>
                )}

                {/* ERROR / Unconfigured Provider Overlay */}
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
                        <div className="mt-6 flex items-center gap-3">
                            <button
                                type="button"
                                onClick={handleStartInterview}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-slate-950 font-semibold text-sm hover:bg-slate-200 transition"
                            >
                                <RotateCcw className="w-4 h-4" />
                                <span>Retry Connection</span>
                            </button>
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

                {/* Live Subtitles Pill when Candidate is Speaking */}
                {fsm === 'LISTENING' && activeSpeechCaption && (
                    <div className="absolute bottom-20 left-4 right-4 z-20 flex justify-center pointer-events-none">
                        <div className="max-w-2xl px-4 py-2 rounded-2xl bg-slate-950/75 backdrop-blur-md border border-white/10 text-xs sm:text-sm text-slate-100 text-center shadow-lg">
                            {activeSpeechCaption}
                        </div>
                    </div>
                )}

                {/* Bottom Thumb-Accessible Controls */}
                {fsm !== 'PRE_JOIN' && (
                    <div className="absolute bottom-3 left-0 right-0 z-20 flex items-center justify-center gap-3 px-4">
                        <button
                            type="button"
                            onClick={handleToggleMute}
                            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-medium backdrop-blur-md border transition active:scale-95 ${
                                isMuted
                                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                                    : 'bg-slate-950/75 border-white/15 text-white hover:bg-slate-900/90'
                            }`}
                        >
                            {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                            <span>{isMuted ? 'Muted' : 'Mic On'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setDrawerOpen((v) => !v)}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-medium bg-slate-950/75 border border-white/15 text-white hover:bg-slate-900/90 backdrop-blur-md transition active:scale-95"
                        >
                            <MessageSquare className="w-4 h-4" />
                            <span>Transcript</span>
                            {transcripts.length > 0 && (
                                <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-cyan-500/20 text-cyan-300">
                                    {transcripts.length}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={handleEndInterview}
                            disabled={endingSession}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-rose-600/90 hover:bg-rose-500 text-white border border-rose-400/30 shadow-lg transition active:scale-95 disabled:opacity-60"
                        >
                            <PhoneOff className="w-4 h-4" />
                            <span>{endingSession ? 'Ending...' : 'End Interview'}</span>
                        </button>
                    </div>
                )}

                {/* Collapsible Live Transcript Drawer */}
                {drawerOpen && (
                    <aside className="absolute inset-y-0 right-0 z-40 w-full sm:w-96 bg-slate-950/95 backdrop-blur-xl border-l border-white/10 flex flex-col">
                        <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
                            <div>
                                <h3 className="text-sm font-semibold text-white">
                                    Live Transcript
                                </h3>
                                <p className="text-[11px] text-slate-400">
                                    Stage: {currentStage.replace(/_/g, ' ')}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDrawerOpen(false)}
                                aria-label="Close transcript drawer"
                                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-3">
                            {transcripts.length === 0 ? (
                                <p className="text-xs text-slate-400 text-center py-8">
                                    Conversation transcript will appear here once Ananya greets you.
                                </p>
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
                                        <span className="text-[10px] text-slate-400 mb-1">
                                            {item.speaker === 'ananya' ? 'Ananya Sharma' : candidateName}{' '}
                                            • {item.timestamp}
                                        </span>
                                        <div
                                            className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                                                item.speaker === 'ananya'
                                                    ? 'bg-slate-800/80 text-slate-100 border border-white/10'
                                                    : 'bg-cyan-600/25 text-cyan-50 border border-cyan-400/25'
                                            }`}
                                        >
                                            {item.text}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Optional typed response inside drawer for mic-free accessibility */}
                        <form
                            onSubmit={handleTypedSubmit}
                            className="p-3 border-t border-white/10 flex items-center gap-2"
                        >
                            <input
                                type="text"
                                value={typedFallback}
                                onChange={(e) => setTypedFallback(e.target.value)}
                                placeholder="Type an answer (optional)..."
                                className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                            />
                            <button
                                type="submit"
                                disabled={!typedFallback.trim() || fsm === 'THINKING'}
                                className="p-2 rounded-xl bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40 transition"
                                aria-label="Send typed response"
                            >
                                <Send className="w-4 h-4" />
                            </button>
                        </form>
                    </aside>
                )}
            </div>
        </div>
    );
}
