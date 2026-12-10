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
    type AnanyaMetaPayload,
    type TtsVisemeEvent,
} from '@/lib/api';
import { DeepgramSttClient } from '@/lib/deepgramStt';
import { StudioSttClient } from '@/lib/studioSpeech';
import StudioInterviewerCanvas, {
    VISEME_SHAPES,
    type VisemeTargetFrame,
} from '@/components/StudioInterviewerCanvas';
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
    { key: 'background', label: 'Background' },
    { key: 'project_deep_dive', label: 'Projects' },
    { key: 'technical', label: 'Technical' },
    { key: 'problem_solving', label: 'Problem Solving' },
    { key: 'behavioral', label: 'Behavioral' },
    { key: 'candidate_questions', label: 'Closing' },
];

const AVATAR_PERSONAS = [
    {
        id: 'a6d08e06-038a-4b32-84ae-b02e0f0f1140',
        label: 'Zahra • Neural Video',
        subtitle: 'Recommended Free HD WebRTC',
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
    {
        id: 'studio-indian',
        label: 'Ananya • Indian Portrait',
        subtitle: '100% Indian Avatar • Zero Lag',
    },
] as const;

type AvatarPersonaId = (typeof AVATAR_PERSONAS)[number]['id'];

async function decodeBase64AudioToSimliPcm16(
    base64Audio: string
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

    const decodeCtx = new AudioCtx();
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
        const floatSamples = rendered.getChannelData(0);

        const int16 = new Int16Array(floatSamples.length);
        for (let i = 0; i < floatSamples.length; i++) {
            const s = Math.max(-1, Math.min(1, floatSamples[i]));
            int16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
        }

        return {
            pcmBytes: new Uint8Array(int16.buffer),
            durationMs: Math.max(400, Math.round(decoded.duration * 1000)),
        };
    } finally {
        decodeCtx.close().catch(() => {});
    }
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
    const [fsm, setFsm] = useState<InterviewFSMState>('PRE_JOIN');
    const [activeMode, setActiveMode] = useState<'liveavatar' | 'simli' | 'studio'>('studio');
    const [resolvedPosition, setResolvedPosition] = useState(position);
    const [isMuted, setIsMuted] = useState(false);
    const [chatOpen, setChatOpen] = useState(true);
    const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
    const [liveInterim, setLiveInterim] = useState('');
    const [committedUtterance, setCommittedUtterance] = useState('');
    const [ananyaCaption, setAnanyaCaption] = useState('');
    const [audioLevel, setAudioLevel] = useState(0);
    const [visemeFrame, setVisemeFrame] = useState<VisemeTargetFrame | null>(null);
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

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const simliAudioRef = useRef<HTMLAudioElement | null>(null);
    const simliClientRef = useRef<SimliClient | null>(null);
    const simliStreamCancelRef = useRef<(() => void) | null>(null);
    const simliTurnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const simliSpeakMinEndAtRef = useRef<number>(0);
    const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
    const sessionRef = useRef<LiveAvatarSession | null>(null);
    const sessionMetaRef = useRef<{
        sessionId: string | null;
        sessionToken: string | null;
    }>({ sessionId: null, sessionToken: null });
    const activeModeRef = useRef<'liveavatar' | 'simli' | 'studio'>('studio');
    const micStreamRef = useRef<MediaStream | null>(null);
    const deepgramRef = useRef<DeepgramSttClient | null>(null);
    const studioSttRef = useRef<StudioSttClient | null>(null);
    const completionAbortRef = useRef<AbortController | null>(null);
    const ttsAbortRef = useRef<AbortController | null>(null);
    const studioAudioRef = useRef<HTMLAudioElement | null>(null);
    const studioAnalyserRef = useRef<AnalyserNode | null>(null);
    const studioMediaSrcRef = useRef<MediaElementAudioSourceNode | null>(null);
    const visemeRafRef = useRef<number | null>(null);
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

    const setSttPaused = useCallback((paused: boolean) => {
        deepgramRef.current?.setPaused(paused);
        studioSttRef.current?.setPaused(paused);
    }, []);

    const stopStudioSpeech = useCallback(() => {
        ttsAbortRef.current?.abort();
        ttsAbortRef.current = null;
        if (visemeRafRef.current !== null) {
            cancelAnimationFrame(visemeRafRef.current);
            visemeRafRef.current = null;
        }
        if (studioMediaSrcRef.current) {
            try {
                studioMediaSrcRef.current.disconnect();
            } catch {
                // Ignore
            }
            studioMediaSrcRef.current = null;
        }
        studioAnalyserRef.current = null;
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
        simliSpeakMinEndAtRef.current = 0;
        try {
            simliClientRef.current?.ClearBuffer();
        } catch {
            // Ignore Simli buffer clear error
        }
        setVisemeFrame(null);
    }, []);

    const scheduleIdleCheckInRef = useRef<() => void>(() => {});

    const speakInStudioMode = useCallback(
        async (text: string) => {
            const clean = text.trim();
            if (!clean) {
                transitionFSM('LISTENING');
                setSttPaused(isMutedRef.current);
                scheduleIdleCheckInRef.current();
                return;
            }

            stopStudioSpeech();
            clearTurnTimers();
            setSttPaused(true);
            setAnanyaCaption(clean);
            transitionFSM('AI_SPEAKING');

            const controller = new AbortController();
            ttsAbortRef.current = controller;

            const finishSpeaking = () => {
                if (visemeRafRef.current !== null) {
                    cancelAnimationFrame(visemeRafRef.current);
                    visemeRafRef.current = null;
                }
                setVisemeFrame(null);
                if (cleanedUpRef.current || completionTriggeredRef.current) return;
                if (fsmRef.current === 'AI_SPEAKING') {
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
                    scheduleIdleCheckInRef.current();
                }
            };

            const fallbackBrowserSpeech = () => {
                if (
                    typeof window === 'undefined' ||
                    !('speechSynthesis' in window) ||
                    controller.signal.aborted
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
                    utter.pitch = 1.04;

                    const shapeKeys = ['aa', 'E', 'ih', 'oh', 'DD', 'SS', 'PP', 'ou'];
                    let syllableIdx = 0;
                    utter.onboundary = () => {
                        syllableIdx++;
                    };

                    const pulseLoop = (now: number) => {
                        if (fsmRef.current !== 'AI_SPEAKING' || controller.signal.aborted) return;
                        const wave = Math.abs(Math.sin(now / 95));
                        const shapeKey = shapeKeys[(Math.floor(now / 130) + syllableIdx) % shapeKeys.length];
                        const base = VISEME_SHAPES[shapeKey] || VISEME_SHAPES.aa;
                        setVisemeFrame({
                            jawOpen: base.jawOpen * (0.55 + wave * 0.45),
                            lipWidth: base.lipWidth,
                            lipRound: base.lipRound,
                            lipPress: base.lipPress,
                            teethVisible: base.teethVisible,
                            amplitude: 0.35 + wave * 0.55,
                            viseme: shapeKey,
                        });
                        visemeRafRef.current = requestAnimationFrame(pulseLoop);
                    };
                    visemeRafRef.current = requestAnimationFrame(pulseLoop);

                    utter.onend = finishSpeaking;
                    utter.onerror = finishSpeaking;
                    window.speechSynthesis.speak(utter);
                } catch {
                    finishSpeaking();
                }
            };

            try {
                const tts = await synthesizeTtsWithVisemes(clean, controller.signal);
                if (controller.signal.aborted || cleanedUpRef.current) return;

                if (!tts.audio_base64) {
                    fallbackBrowserSpeech();
                    return;
                }

                const audio = new Audio(`data:${tts.mime_type || 'audio/mpeg'};base64,${tts.audio_base64}`);
                studioAudioRef.current = audio;

                // Optional Web Audio analyser for real-time acoustic amplitude modulation
                let freqBuf: Uint8Array<ArrayBuffer> | null = null;
                try {
                    const ctx = audioUnlockCtxRef.current;
                    if (ctx && ctx.state !== 'closed') {
                        if (ctx.state === 'suspended') {
                            await ctx.resume();
                        }
                        const src = ctx.createMediaElementSource(audio);
                        const analyser = ctx.createAnalyser();
                        analyser.fftSize = 128;
                        src.connect(analyser);
                        analyser.connect(ctx.destination);
                        studioMediaSrcRef.current = src;
                        studioAnalyserRef.current = analyser;
                        freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
                    }
                } catch {
                    // Fallback to viseme energy timeline if MediaElementSource cannot attach
                    studioAnalyserRef.current = null;
                }

                const visemes: TtsVisemeEvent[] = Array.isArray(tts.visemes) ? tts.visemes : [];
                let visemeIdx = 0;

                const animateVisemes = () => {
                    if (
                        cleanedUpRef.current ||
                        controller.signal.aborted ||
                        studioAudioRef.current !== audio ||
                        audio.paused
                    ) {
                        return;
                    }
                    const elapsedMs = audio.currentTime * 1000;
                    while (
                        visemeIdx + 1 < visemes.length &&
                        visemes[visemeIdx + 1].time_ms <= elapsedMs
                    ) {
                        visemeIdx++;
                    }

                    // Measure live acoustic amplitude from AudioContext if attached
                    let liveAmp = -1;
                    if (studioAnalyserRef.current && freqBuf) {
                        studioAnalyserRef.current.getByteTimeDomainData(freqBuf);
                        let sum = 0;
                        for (let i = 0; i < freqBuf.length; i++) {
                            const v = (freqBuf[i] - 128) / 128;
                            sum += v * v;
                        }
                        liveAmp = Math.min(1, Math.sqrt(sum / freqBuf.length) * 3.8);
                    }

                    const active = visemes[visemeIdx];
                    const inWindow =
                        active &&
                        elapsedMs >= active.time_ms &&
                        elapsedMs <= active.time_ms + active.duration_ms;

                    const shape = inWindow
                        ? VISEME_SHAPES[active.viseme] || VISEME_SHAPES.aa
                        : VISEME_SHAPES.sil;

                    const amp = liveAmp >= 0 ? Math.max(liveAmp, shape.amp * 0.45) : shape.amp;
                    const jawMod = liveAmp >= 0 ? 0.45 + liveAmp * 0.75 : 1.0;

                    setVisemeFrame({
                        jawOpen: Math.min(1, shape.jawOpen * jawMod),
                        lipWidth: shape.lipWidth,
                        lipRound: shape.lipRound,
                        lipPress: shape.lipPress,
                        teethVisible: shape.teethVisible,
                        amplitude: amp,
                        viseme: inWindow ? active.viseme : 'sil',
                    });

                    visemeRafRef.current = requestAnimationFrame(animateVisemes);
                };

                audio.onended = finishSpeaking;
                audio.onerror = () => fallbackBrowserSpeech();

                try {
                    await audio.play();
                    visemeRafRef.current = requestAnimationFrame(animateVisemes);
                } catch {
                    fallbackBrowserSpeech();
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') return;
                fallbackBrowserSpeech();
            }
        },
        [clearTurnTimers, setSttPaused, stopStudioSpeech, transitionFSM]
    );

    const speakInSimliMode = useCallback(
        async (text: string) => {
            const clean = text.trim();
            if (!clean) {
                transitionFSM('LISTENING');
                setSttPaused(isMutedRef.current);
                scheduleIdleCheckInRef.current();
                return;
            }

            stopStudioSpeech();
            clearTurnTimers();
            setSttPaused(true);
            setAnanyaCaption(clean);
            transitionFSM('AI_SPEAKING');

            const controller = new AbortController();
            ttsAbortRef.current = controller;

            const finishSimliTurn = () => {
                if (cleanedUpRef.current || completionTriggeredRef.current) return;
                if (fsmRef.current === 'AI_SPEAKING') {
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
                    scheduleIdleCheckInRef.current();
                }
            };

            try {
                const tts = await synthesizeTtsWithVisemes(clean, controller.signal);
                if (controller.signal.aborted || cleanedUpRef.current) return;
                const simli = simliClientRef.current;
                if (!tts.audio_base64 || !simli) {
                    await speakInStudioMode(clean);
                    return;
                }

                const { pcmBytes, durationMs } = await decodeBase64AudioToSimliPcm16(
                    tts.audio_base64
                );
                if (controller.signal.aborted || cleanedUpRef.current) return;

                let streamStopped = false;
                let paceTimer: ReturnType<typeof setTimeout> | null = null;
                simliStreamCancelRef.current = () => {
                    streamStopped = true;
                    if (paceTimer) {
                        clearTimeout(paceTimer);
                        paceTimer = null;
                    }
                };

                simliSpeakMinEndAtRef.current =
                    performance.now() + Math.max(1200, durationMs - 300);

                // Safety timer ensures LISTENING resumes even if WebRTC silent packet drops
                if (simliTurnTimerRef.current) {
                    clearTimeout(simliTurnTimerRef.current);
                }
                simliTurnTimerRef.current = setTimeout(() => {
                    simliTurnTimerRef.current = null;
                    finishSimliTurn();
                }, durationMs + 1600);

                // Direct PCM16 16kHz mono streaming with 3-chunk prebuffer eliminates
                // AudioWorklet 1x jitter, lag, and silence gaps.
                const CHUNK_BYTES = 6000; // 3000 Int16 samples = 187.5ms per packet
                let offset = 0;
                const prebufferCount = 3;
                for (let p = 0; p < prebufferCount && offset < pcmBytes.length; p++) {
                    const end = Math.min(offset + CHUNK_BYTES, pcmBytes.length);
                    simli.sendAudioData(pcmBytes.slice(offset, end));
                    offset = end;
                }

                const pushNextChunk = () => {
                    if (streamStopped || controller.signal.aborted || cleanedUpRef.current) {
                        return;
                    }
                    if (offset >= pcmBytes.length) {
                        simliStreamCancelRef.current = null;
                        return;
                    }
                    const end = Math.min(offset + CHUNK_BYTES, pcmBytes.length);
                    simli.sendAudioData(pcmBytes.slice(offset, end));
                    offset = end;
                    if (offset < pcmBytes.length) {
                        paceTimer = setTimeout(pushNextChunk, 160);
                    } else {
                        simliStreamCancelRef.current = null;
                    }
                };

                if (offset < pcmBytes.length) {
                    paceTimer = setTimeout(pushNextChunk, 160);
                } else {
                    simliStreamCancelRef.current = null;
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') return;
                await speakInStudioMode(clean);
            }
        },
        [clearTurnTimers, setSttPaused, speakInStudioMode, stopStudioSpeech, transitionFSM]
    );

    const speakReply = useCallback(
        (text: string) => {
            const clean = text.trim();
            if (!clean) return;
            setAnanyaCaption(clean);
            if (activeModeRef.current === 'liveavatar' && sessionRef.current) {
                try {
                    sessionRef.current.repeat(clean);
                    return;
                } catch {
                    // Fall through to Studio TTS
                }
            }
            if (activeModeRef.current === 'simli' && simliClientRef.current) {
                void speakInSimliMode(clean);
                return;
            }
            void speakInStudioMode(clean);
        },
        [speakInSimliMode, speakInStudioMode]
    );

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
        onSpeechStart: () => {
            if (isMutedRef.current) return;
            // Only clear idle timer during LISTENING so speaker echo during AI_SPEAKING
            // never aborts Gemini thinking or cuts Ananya off mid-sentence.
            if (fsmRef.current === 'LISTENING' && idleTimerRef.current) {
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
        [clearTurnTimers, stopStudioSpeech]
    );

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
            speakReply(nudge);
        }, SMART_PAUSE_IDLE_CHECKIN_MS);
    }, [appendTranscript, currentStage, speakReply]);

    scheduleIdleCheckInRef.current = scheduleIdleCheckIn;

    const runAnanyaTurn = useCallback(
        async (answerText?: string) => {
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
                    speakReply(cleanReply);
                } else {
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
                }

                if (finalMeta?.is_interview_complete && !completionTriggeredRef.current) {
                    completionTriggeredRef.current = true;
                    setTimeout(() => {
                        transitionFSM('COMPLETED');
                        teardownAll(false);
                        onInterviewComplete(finalMeta.candidate_id || candidateId);
                    }, 5200);
                }
            } catch (err) {
                if ((err as Error)?.name === 'AbortError') return;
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
            onInterviewComplete,
            onStageChange,
            secureToken,
            setSttPaused,
            speakReply,
            stopStudioSpeech,
            teardownAll,
            transitionFSM,
        ]
    );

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
        async (stream: MediaStream | null) => {
            if (!stream) {
                setChatOpen(true);
                return;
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
                await vad.start();
            } catch (vadErr) {
                console.warn('Silero VAD unavailable; continuing with standard STT:', vadErr);
            }
        },
        [scheduleSmartPause, vad]
    );

    const startStudioSession = useCallback(
        async (stream: MediaStream | null, notice?: string) => {
            activeModeRef.current = 'studio';
            setActiveMode('studio');
            setModeNotice(notice || null);

            const bootstrap = await bootstrapAvatarStudio({
                candidateId,
                secureToken,
            });
            if (bootstrap.is_completed) {
                transitionFSM('COMPLETED');
                teardownAll(false);
                onInterviewComplete(bootstrap.candidate_id || candidateId);
                return;
            }

            if (bootstrap.position) setResolvedPosition(bootstrap.position);
            setMaxQuestions(bootstrap.max_questions || 12);
            if (bootstrap.current_stage) {
                setCurrentStage(bootstrap.current_stage);
                onStageChange?.(bootstrap.current_stage);
            }
            if (bootstrap.question_order) {
                currentQuestionOrderRef.current = bootstrap.question_order;
                setQuestionNumber(bootstrap.question_order);
            }

            await attachStudioSttAndVad(stream);

            if (bootstrap.opening_question) {
                appendTranscript(
                    'ananya',
                    bootstrap.opening_question,
                    bootstrap.current_stage
                );
                await speakInStudioMode(bootstrap.opening_question);
            } else {
                await runAnanyaTurn(undefined);
            }
        },
        [
            appendTranscript,
            attachStudioSttAndVad,
            candidateId,
            onInterviewComplete,
            onStageChange,
            runAnanyaTurn,
            secureToken,
            speakInStudioMode,
            teardownAll,
            transitionFSM,
        ]
    );

    const connectWithCapabilities = useCallback(
        async (stream: MediaStream | null, notice?: string) => {
            const caps = await getAvatarCapabilities();

            if (!caps.llm_configured) {
                throw new ProviderUnavailableError(
                    'AI interviewer LLM is not configured on the backend. Set GEMINI_API_KEY.',
                    503,
                    false,
                    ['GEMINI_API_KEY']
                );
            }

            if (
                selectedPersona === 'studio-indian' ||
                (!caps.liveavatar_configured && !caps.simli_configured)
            ) {
                await startStudioSession(stream, notice);
                return;
            }

            if (!caps.liveavatar_configured && caps.simli_configured) {
                try {
                    activeModeRef.current = 'simli';
                    setActiveMode('simli');
                    setModeNotice(notice || null);

                    const simliData = await createSimliSession({
                        candidateId,
                        secureToken,
                        faceId: selectedPersona,
                    });
                    if (simliData.is_completed) {
                        transitionFSM('COMPLETED');
                        teardownAll(false);
                        onInterviewComplete(simliData.candidate_id || candidateId);
                        return;
                    }
                    if (simliData.position) setResolvedPosition(simliData.position);
                    setMaxQuestions(simliData.max_questions || 12);
                    if (simliData.current_stage) {
                        setCurrentStage(simliData.current_stage);
                        onStageChange?.(simliData.current_stage);
                    }
                    if (simliData.question_order) {
                        currentQuestionOrderRef.current = simliData.question_order;
                        setQuestionNumber(simliData.question_order);
                    }

                    if (!videoRef.current || !simliAudioRef.current) {
                        throw new Error('Video/audio elements unavailable for Simli WebRTC.');
                    }

                    // Mute <video> while playing Simli WebRTC audio via simliAudioRef so
                    // browser autoplay policies never block requestVideoFrameCallback.
                    videoRef.current.muted = true;
                    videoRef.current.play().catch(() => {});
                    simliAudioRef.current.play().catch(() => {});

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
                        clearTurnTimers();
                        setSttPaused(true);
                        transitionFSM('AI_SPEAKING');
                    });
                    simli.on('silent', () => {
                        if (completionTriggeredRef.current || cleanedUpRef.current) return;
                        if (performance.now() < simliSpeakMinEndAtRef.current) {
                            return;
                        }
                        if (simliTurnTimerRef.current) {
                            clearTimeout(simliTurnTimerRef.current);
                            simliTurnTimerRef.current = null;
                        }
                        if (fsmRef.current === 'AI_SPEAKING') {
                            transitionFSM('LISTENING');
                            setSttPaused(isMutedRef.current);
                            scheduleIdleCheckIn();
                        }
                    });
                    simli.on('error', (detail: string) => {
                        console.warn('Simli WebRTC error:', detail);
                    });

                    await simli.start();
                    await attachStudioSttAndVad(stream);

                    if (simliData.opening_question) {
                        appendTranscript(
                            'ananya',
                            simliData.opening_question,
                            simliData.current_stage
                        );
                        await speakInSimliMode(simliData.opening_question);
                    } else {
                        await runAnanyaTurn(undefined);
                    }
                    return;
                } catch (simliErr) {
                    if (simliClientRef.current) {
                        simliClientRef.current.stop().catch(() => {});
                        simliClientRef.current = null;
                    }
                    console.warn('Simli WebRTC unavailable, falling back to Studio Mode:', simliErr);
                    await startStudioSession(
                        stream,
                        'Simli session unavailable — running Photographic Studio mode.'
                    );
                    return;
                }
            }

            try {
                activeModeRef.current = 'liveavatar';
                setActiveMode('liveavatar');

                const avatarSession = await createAvatarSession({
                    candidateId,
                    secureToken,
                });
                sessionMetaRef.current = {
                    sessionId: avatarSession.session_id,
                    sessionToken: avatarSession.session_token,
                };
                if (avatarSession.position) setResolvedPosition(avatarSession.position);
                setMaxQuestions(avatarSession.max_questions || 12);
                if (avatarSession.current_stage) {
                    setCurrentStage(avatarSession.current_stage);
                    onStageChange?.(avatarSession.current_stage);
                }
                if (avatarSession.question_order) {
                    currentQuestionOrderRef.current = avatarSession.question_order;
                    setQuestionNumber(avatarSession.question_order);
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
                    await attachStudioSttAndVad(stream);
                }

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
                        setAnanyaCaption(avatarSession.opening_question);
                        session.repeat(avatarSession.opening_question);
                    } else {
                        void runAnanyaTurn(undefined);
                    }
                });

                session.on(AgentEventsEnum.AVATAR_SPEAK_STARTED, () => {
                    clearTurnTimers();
                    setSttPaused(true);
                    transitionFSM('AI_SPEAKING');
                });

                session.on(AgentEventsEnum.AVATAR_SPEAK_ENDED, () => {
                    if (completionTriggeredRef.current) return;
                    transitionFSM('LISTENING');
                    setSttPaused(isMutedRef.current);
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
                if (stream) {
                    try {
                        await vad.start();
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
                console.warn('LiveAvatar/Deepgram unavailable, falling back to Studio Mode:', liveErr);
                await startStudioSession(
                    stream,
                    'Studio Neural Voice & Lip-Sync mode active.'
                );
            }
        },
        [
            appendTranscript,
            attachStudioSttAndVad,
            candidateId,
            clearTurnTimers,
            onInterviewComplete,
            onStageChange,
            runAnanyaTurn,
            scheduleIdleCheckIn,
            scheduleSmartPause,
            secureToken,
            selectedPersona,
            setSttPaused,
            speakInSimliMode,
            startStudioSession,
            teardownAll,
            transitionFSM,
            vad,
        ]
    );

    const handleStartInterview = useCallback(async () => {
        setErrorState(null);
        setModeNotice(null);
        cleanedUpRef.current = false;
        completionTriggeredRef.current = false;
        transitionFSM('CONNECTING');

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
            // Continue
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
        } catch {
            setErrorState({
                title: 'Microphone access required',
                message:
                    'Please allow microphone access in your browser settings to speak with Ananya Sharma, or continue by typing your answers.',
                allowTextFallback: true,
            });
            transitionFSM('ERROR');
            return;
        }

        try {
            await connectWithCapabilities(micStreamRef.current);
        } catch (err) {
            teardownAll(false);
            if (err instanceof ProviderUnavailableError) {
                setErrorState({
                    title: 'AI provider configuration required',
                    message: err.message,
                    missingKeys: err.missingKeys,
                });
            } else {
                setErrorState({
                    title: 'Unable to start interview session',
                    message:
                        err instanceof Error
                            ? err.message
                            : 'Unexpected connection error.',
                });
            }
            transitionFSM('ERROR');
        }
    }, [connectWithCapabilities, teardownAll, transitionFSM]);

    const handleStartTextOnly = useCallback(async () => {
        setErrorState(null);
        cleanedUpRef.current = false;
        completionTriggeredRef.current = false;
        transitionFSM('CONNECTING');
        try {
            await connectWithCapabilities(
                null,
                'Text response mode active — Ananya speaks with video lip-sync, type your reply on the right.'
            );
        } catch (err) {
            teardownAll(false);
            setErrorState({
                title: 'Unable to start interview session',
                message: err instanceof Error ? err.message : 'Unexpected connection error.',
            });
            transitionFSM('ERROR');
        }
    }, [connectWithCapabilities, teardownAll, transitionFSM]);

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

    const handleInterruptToSpeak = useCallback(() => {
        if (fsmRef.current !== 'AI_SPEAKING') return;
        completionAbortRef.current?.abort();
        completionAbortRef.current = null;
        stopStudioSpeech();
        try {
            sessionRef.current?.interrupt();
        } catch {
            // Ignore
        }
        setSttPaused(isMutedRef.current);
        transitionFSM('LISTENING');
        scheduleIdleCheckIn();
    }, [scheduleIdleCheckIn, setSttPaused, stopStudioSpeech, transitionFSM]);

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

        if (onFinishEarly) {
            try {
                await onFinishEarly();
            } catch {
                // Report page fallback still runs
            }
        }
        onInterviewComplete(candidateId);
    }, [candidateId, onFinishEarly, onInterviewComplete, secureToken, teardownAll, transitionFSM, typedFallback]);

    const sendUserResponse = useCallback(
        (rawText: string) => {
            const text = rawText.trim();
            if (!text || fsmRef.current === 'THINKING' || fsmRef.current === 'COMPLETED') return;
            clearTurnTimers();
            if (fsmRef.current === 'AI_SPEAKING') {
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

    const activeSpeechCaption = [committedUtterance, liveInterim]
        .filter(Boolean)
        .join(' ');
    const statusLabel = getFSMStatusLabel(fsm);
    const activeStageIdx = Math.max(
        0,
        INTERVIEW_STAGES.findIndex((s) => s.key === currentStage)
    );
    const progressPercent = Math.min(100, Math.round((questionNumber / Math.max(1, maxQuestions)) * 100));

    return (
        <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 space-y-5">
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

            {/* Side-by-Side Unobstructed Studio Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* LEFT COLUMN: Ananya Video Stage + Controls + 7-Stage Pipeline */}
                <div className={`${chatOpen ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
                    {/* Video / Lip-Sync Canvas Viewport */}
                    <div className="relative w-full aspect-video rounded-3xl overflow-hidden bg-[#060b16] border border-white/10 shadow-[0_24px_70px_rgba(0,0,0,0.65)]">
                        <video
                            ref={videoRef}
                            playsInline
                            autoPlay
                            className={`w-full h-full object-cover object-center transition-opacity duration-500 ${
                                activeMode === 'studio'
                                    ? 'hidden'
                                    : fsm === 'PRE_JOIN' || fsm === 'ERROR'
                                      ? 'opacity-20'
                                      : 'opacity-100'
                            }`}
                        />
                        <audio ref={simliAudioRef} autoPlay className="hidden" />
                        {activeMode === 'studio' && (
                            <div
                                className={`w-full h-full transition-opacity duration-500 ${
                                    fsm === 'PRE_JOIN' || fsm === 'ERROR'
                                        ? 'opacity-35'
                                        : 'opacity-100'
                                }`}
                            >
                                <StudioInterviewerCanvas
                                    fsm={fsm}
                                    stage={currentStage}
                                    visemeFrame={visemeFrame}
                                    isUserSpeaking={Boolean(activeSpeechCaption || audioLevel > 0.14)}
                                />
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
                                    You&apos;re joining <span className="text-white font-semibold">Ananya Sharma</span> for your{' '}
                                    <span className="text-cyan-300 font-semibold">{resolvedPosition}</span> technical interview.
                                </p>

                                {/* Interviewer Avatar Mode Selector */}
                                <div className="mt-4 w-full max-w-xl grid grid-cols-2 sm:grid-cols-4 gap-2">
                                    {AVATAR_PERSONAS.map((persona) => {
                                        const active = selectedPersona === persona.id;
                                        return (
                                            <button
                                                key={persona.id}
                                                type="button"
                                                onClick={() => setSelectedPersona(persona.id)}
                                                className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                                                    active
                                                        ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-sm shadow-cyan-500/25'
                                                        : 'bg-slate-900/70 border-white/10 text-slate-300 hover:border-white/25'
                                                }`}
                                            >
                                                <div className="text-[11px] font-semibold truncate">
                                                    {persona.label}
                                                </div>
                                                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                                    {persona.subtitle}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>

                                <button
                                    type="button"
                                    onClick={handleStartInterview}
                                    className="mt-5 inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white font-semibold text-sm sm:text-base shadow-[0_12px_35px_rgba(6,182,212,0.35)] transition-all active:scale-95"
                                >
                                    <Sparkles className="w-4 h-4" />
                                    <span>Start Interview with Ananya</span>
                                </button>
                                <p className="mt-3 text-xs text-slate-400">
                                    Enables neural voice, real-time lip-sync &amp; microphone. You can also type anytime on the right.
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
                                        <span>Retry Connection</span>
                                    </button>
                                    {errorState.allowTextFallback && (
                                        <button
                                            type="button"
                                            onClick={handleStartTextOnly}
                                            className="px-4 py-2.5 rounded-full bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 text-sm font-medium hover:bg-cyan-500/30 transition"
                                        >
                                            Continue with Text Only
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

                    {/* Dedicated Control Bar Below Video (never obscures Ananya's face) */}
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

                                {(usingRecorderFallback || isManualRecording || Boolean(micStreamRef.current)) &&
                                    fsm === 'LISTENING' && (
                                        <button
                                            type="button"
                                            onClick={handleToggleManualRecording}
                                            disabled={transcribingManual || isMuted}
                                            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold border transition active:scale-95 ${
                                                isManualRecording
                                                    ? 'bg-rose-500 border-rose-400 text-white animate-pulse'
                                                    : usingRecorderFallback
                                                      ? 'bg-emerald-500 border-emerald-400 text-slate-950 hover:bg-emerald-400'
                                                      : 'bg-[var(--surface-secondary)] border-[var(--border)] text-[var(--text-primary)] hover:border-emerald-400/50'
                                            } disabled:opacity-50`}
                                        >
                                            {isManualRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-4 h-4 text-emerald-400" />}
                                            <span>
                                                {transcribingManual
                                                    ? 'Transcribing...'
                                                    : isManualRecording
                                                      ? 'Stop & Send'
                                                      : 'Record Answer'}
                                            </span>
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

                    {/* 7-Stage Interview Progress & Session Telemetry Card (fills blank space meaningfully) */}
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

                        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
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
                            <div className="flex items-center gap-3">
                                <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Proctoring Active
                                </span>
                                <span className="text-[var(--text-muted)]">•</span>
                                <span className="font-mono text-[var(--secondary)]">
                                    {modeNotice ? 'Neural Voice Studio' : 'Ananya Studio HD'}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* RIGHT COLUMN: Side-by-Side Live Conversation & Quick-Answer Panel (never hides face!) */}
                {chatOpen && (
                    <aside className="lg:col-span-5 glass-card border border-[var(--border)] flex flex-col h-[500px] lg:h-[620px] overflow-hidden shadow-2xl">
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
                                            Ready for Your Interview
                                        </p>
                                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-xs">
                                            Click <strong>Start Interview with Ananya</strong> on the left. Real-time questions, your spoken answers, and text responses will appear here side by side.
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
            </div>
        </div>
    );
}
