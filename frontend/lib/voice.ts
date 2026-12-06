import { transcribeAudio } from '@/lib/api';

export interface VoiceSessionCallbacks {
    onTranscript: (text: string) => void;
    onAudioLevel?: (level: number, isSpeaking: boolean) => void;
    onPauseCountdown?: (secondsRemaining: number | null) => void;
    onAutoSilence?: (text: string) => void;
    onPermissionDenied?: () => void;
    onFallbackMode?: (reason: string) => void;
}

export interface VoiceSessionController {
    stop: () => void;
    stopAndTranscribe: () => Promise<string>;
}

const POST_SPEECH_PAUSE_SECONDS = 15;
const VOICE_LEVEL_THRESHOLD = 0.055;
const PAUSE_GRACE_MS = 1400;
const SUSTAINED_VOICE_FRAMES = 5; // ~300ms continuous voice to avoid background click triggers

/**
 * Start a resilient voice capture session combining:
 * - Web Audio API AnalyserNode for real-time voice visualization & VAD
 * - Web Speech API for live captions
 * - MediaRecorder + backend /api/interviews/transcribe fallback
 * - Unlimited speaking time while talking, plus a 15s post-speech pause auto-submit
 */
export async function startVoiceSession(
    callbacks: VoiceSessionCallbacks
): Promise<VoiceSessionController | null> {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        callbacks.onFallbackMode?.('Microphone API unavailable in this browser.');
        return null;
    }

    let stream: MediaStream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
        callbacks.onPermissionDenied?.();
        return null;
    }

    let active = true;
    let autoSilenceFired = false;
    let latestTranscript = '';
    let accumulatedFinal = '';
    let hasSpoken = false;
    let sustainedFrames = 0;
    let lastVoiceAt = 0;
    let lastCountdownSent: number | null = null;
    let recognition: any = null;
    let recorder: MediaRecorder | null = null;
    const audioChunks: BlobPart[] = [];

    // Web Audio Analyser for real-time voice visualization & VAD
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let vadInterval: ReturnType<typeof setInterval> | null = null;

    const markSpeechActivity = () => {
        hasSpoken = true;
        lastVoiceAt = Date.now();
        if (lastCountdownSent !== null) {
            lastCountdownSent = null;
            callbacks.onPauseCountdown?.(null);
        }
    };

    try {
        const AudioContextCtor =
            window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextCtor) {
            audioCtx = new AudioContextCtor();
            const source = audioCtx.createMediaStreamSource(stream);
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.65;
            source.connect(analyser);
            freqData = new Uint8Array(analyser.frequencyBinCount);

            vadInterval = setInterval(() => {
                if (!active || !analyser || !freqData) return;
                analyser.getByteTimeDomainData(freqData);
                let sumSq = 0;
                for (let i = 0; i < freqData.length; i++) {
                    const norm = (freqData[i] - 128) / 128;
                    sumSq += norm * norm;
                }
                const rms = Math.sqrt(sumSq / freqData.length);
                const level = Math.min(1, rms * 4.5);
                const speakingNow = level >= VOICE_LEVEL_THRESHOLD;
                callbacks.onAudioLevel?.(level, speakingNow);

                if (speakingNow) {
                    sustainedFrames++;
                    if (hasSpoken || latestTranscript.trim().length > 0 || sustainedFrames >= SUSTAINED_VOICE_FRAMES) {
                        markSpeechActivity();
                    }
                } else {
                    sustainedFrames = 0;
                    if (hasSpoken && lastVoiceAt > 0) {
                        const silentMs = Date.now() - lastVoiceAt;
                        if (silentMs >= PAUSE_GRACE_MS) {
                            const elapsedPauseSec = Math.floor((silentMs - PAUSE_GRACE_MS) / 1000);
                            const remaining = Math.max(0, POST_SPEECH_PAUSE_SECONDS - elapsedPauseSec);
                            if (remaining !== lastCountdownSent) {
                                lastCountdownSent = remaining;
                                callbacks.onPauseCountdown?.(remaining);
                            }
                            const canFinalize = latestTranscript.trim().length > 0 || !recognition;
                            if (remaining <= 0 && !autoSilenceFired && canFinalize && callbacks.onAutoSilence) {
                                autoSilenceFired = true;
                                callbacks.onAutoSilence(latestTranscript.trim());
                            }
                        }
                    }
                }
            }, 60);
        }
    } catch {
        // Proceed without AudioContext if blocked
    }

    const stopStream = () => {
        if (vadInterval) {
            clearInterval(vadInterval);
            vadInterval = null;
        }
        if (audioCtx) {
            audioCtx.close().catch(() => {});
            audioCtx = null;
        }
        stream.getTracks().forEach((t) => t.stop());
    };

    // Start MediaRecorder so server-side transcription is always available
    if (typeof MediaRecorder !== 'undefined') {
        try {
            const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
            recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) {
                    audioChunks.push(ev.data);
                }
            };
            recorder.start(500);
        } catch {
            recorder = null;
        }
    }

    const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
        recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-IN';

        recognition.onresult = (event: any) => {
            if (!active) return;
            let sessionFinal = '';
            let interim = '';
            for (let i = 0; i < event.results.length; i++) {
                const chunk = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    sessionFinal += chunk + ' ';
                } else {
                    interim += chunk;
                }
            }
            const full = `${accumulatedFinal} ${sessionFinal} ${interim}`.replace(/\s+/g, ' ').trim();
            if (full && full !== latestTranscript) {
                markSpeechActivity();
            }
            latestTranscript = full;
            callbacks.onTranscript(full);
        };

        recognition.onerror = (err: any) => {
            if (!active) return;
            const code = err?.error;
            if (code === 'not-allowed' || code === 'service-not-allowed') {
                callbacks.onFallbackMode?.('Live captions unavailable — recording audio for AI transcription.');
                recognition = null;
            } else if (code === 'network' || code === 'language-not-supported') {
                callbacks.onFallbackMode?.('Using server audio transcription (live browser captions unavailable).');
                recognition = null;
            }
        };

        recognition.onend = () => {
            if (!active || !recognition) return;
            accumulatedFinal = latestTranscript;
            try {
                recognition.start();
            } catch {
                // Ignore if already started or stopped
            }
        };

        try {
            recognition.start();
        } catch {
            recognition = null;
        }
    } else {
        callbacks.onFallbackMode?.('Recording audio — will auto-submit 15s after you finish speaking.');
    }

    const stopInternal = () => {
        active = false;
        if (recognition) {
            try {
                recognition.onend = null;
                recognition.stop();
            } catch {}
            recognition = null;
        }
        callbacks.onAudioLevel?.(0, false);
        callbacks.onPauseCountdown?.(null);
    };

    return {
        stop: () => {
            stopInternal();
            if (recorder && recorder.state !== 'inactive') {
                try {
                    recorder.stop();
                } catch {}
            }
            stopStream();
        },
        stopAndTranscribe: async (): Promise<string> => {
            stopInternal();

            const recorderStopped = new Promise<void>((resolve) => {
                if (!recorder || recorder.state === 'inactive') {
                    resolve();
                    return;
                }
                recorder.onstop = () => resolve();
                try {
                    recorder.stop();
                } catch {
                    resolve();
                }
            });

            await recorderStopped;
            stopStream();

            if (latestTranscript.trim().length > 0) {
                return latestTranscript.trim();
            }

            if (audioChunks.length > 0) {
                const blob = new Blob(audioChunks, { type: recorder?.mimeType || 'audio/webm' });
                if (blob.size > 500) {
                    try {
                        const res = await transcribeAudio(blob);
                        if (res?.text?.trim()) {
                            return res.text.trim();
                        }
                    } catch {
                        // Return empty if transcription fails
                    }
                }
            }

            return '';
        },
    };
}
