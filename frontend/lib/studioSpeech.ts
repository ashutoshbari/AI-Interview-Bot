import { transcribeAudio } from './api';

interface SpeechRecognitionAlternativeLike {
    transcript: string;
}

interface SpeechRecognitionResultLike {
    isFinal: boolean;
    0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
    resultIndex: number;
    results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
    error?: string;
}

interface SpeechRecognitionLike {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
    abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export interface StudioSttOptions {
    stream: MediaStream;
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onAudioLevel?: (level: number) => void;
    onFallbackModeChange?: (usingRecorderFallback: boolean) => void;
    onError?: (err: Error) => void;
}

/**
 * Dual-strategy Studio STT client (no external paid STT key required):
 * 1. Primary: Browser Web Speech API (en-IN) for real-time interim + final streaming
 * 2. Fallback: MediaRecorder + backend Gemini `/api/interviews/transcribe`
 */
export class StudioSttClient {
    private opts: StudioSttOptions;
    private recognition: SpeechRecognitionLike | null = null;
    private audioCtx: AudioContext | null = null;
    private analyser: AnalyserNode | null = null;
    private sourceNode: MediaStreamAudioSourceNode | null = null;
    private levelRaf: number | null = null;
    private mediaRecorder: MediaRecorder | null = null;
    private recordedChunks: BlobPart[] = [];
    private muted = false;
    private paused = true;
    private closed = false;
    private usingRecorderFallback = false;
    private isRecording = false;
    private restartTimer: ReturnType<typeof setTimeout> | null = null;
    private hasSpeechResult = false;
    private voiceDetectedSinceMs: number | null = null;

    constructor(opts: StudioSttOptions) {
        this.opts = opts;
    }

    start(): void {
        if (this.closed) return;
        this.startMicMeter();

        const Ctor = getSpeechRecognitionCtor();
        if (!Ctor) {
            this.enableRecorderFallback();
            return;
        }

        try {
            const rec = new Ctor();
            rec.lang = 'en-IN';
            rec.continuous = true;
            rec.interimResults = true;

            rec.onresult = (event: SpeechRecognitionEventLike) => {
                if (this.closed || this.muted || this.paused) return;
                this.hasSpeechResult = true;
                this.voiceDetectedSinceMs = null;
                let interim = '';
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const res = event.results[i];
                    const txt = (res?.[0]?.transcript || '').trim();
                    if (!txt) continue;
                    if (res.isFinal) {
                        this.opts.onFinal(txt);
                    } else {
                        interim = interim ? `${interim} ${txt}` : txt;
                    }
                }
                if (interim) {
                    this.opts.onInterim(interim);
                }
            };

            rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
                if (this.closed) return;
                const code = event?.error || 'unknown';
                if (code === 'no-speech' || code === 'aborted') {
                    return;
                }
                if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'network') {
                    this.enableRecorderFallback();
                    return;
                }
                this.opts.onError?.(new Error(`Speech recognition error (${code})`));
            };

            rec.onend = () => {
                if (this.closed || this.usingRecorderFallback) return;
                if (!this.paused && !this.muted) {
                    if (this.restartTimer) clearTimeout(this.restartTimer);
                    this.restartTimer = setTimeout(() => {
                        if (!this.closed && !this.paused && !this.muted && this.recognition) {
                            try {
                                this.recognition.start();
                            } catch {
                                // Ignore already-started race
                            }
                        }
                    }, 180);
                }
            };

            this.recognition = rec;
            if (!this.paused && !this.muted) {
                rec.start();
            }
        } catch {
            this.enableRecorderFallback();
        }
    }

    private enableRecorderFallback(): void {
        if (this.usingRecorderFallback) return;
        this.usingRecorderFallback = true;
        this.recognition = null;
        this.opts.onFallbackModeChange?.(true);
    }

    isRecorderFallbackActive(): boolean {
        return this.usingRecorderFallback;
    }

    setMuted(muted: boolean): void {
        this.muted = muted;
        if (muted) {
            this.opts.onAudioLevel?.(0);
            this.stopRecognitionQuietly();
        } else if (!this.paused) {
            this.startRecognitionQuietly();
        }
    }

    setPaused(paused: boolean): void {
        this.paused = paused;
        if (paused) {
            this.opts.onAudioLevel?.(0);
            this.stopRecognitionQuietly();
        } else if (!this.muted) {
            this.startRecognitionQuietly();
        }
    }

    private startRecognitionQuietly(): void {
        if (this.closed || this.usingRecorderFallback || !this.recognition) return;
        try {
            this.recognition.start();
        } catch {
            // Ignore InvalidStateError if already listening
        }
    }

    private stopRecognitionQuietly(): void {
        if (this.restartTimer) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
        if (!this.recognition) return;
        try {
            this.recognition.stop();
        } catch {
            // Ignore stop error if already stopped
        }
    }

    startManualRecording(): boolean {
        if (this.closed || this.muted || this.isRecording) return false;
        if (typeof MediaRecorder === 'undefined') return false;

        try {
            this.recordedChunks = [];
            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                ? 'audio/webm;codecs=opus'
                : MediaRecorder.isTypeSupported('audio/webm')
                  ? 'audio/webm'
                  : '';
            const recorder = mimeType
                ? new MediaRecorder(this.opts.stream, { mimeType })
                : new MediaRecorder(this.opts.stream);
            this.mediaRecorder = recorder;
            this.isRecording = true;
            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) {
                    this.recordedChunks.push(ev.data);
                }
            };
            recorder.start(250);
            return true;
        } catch {
            this.isRecording = false;
            return false;
        }
    }

    async stopManualRecordingAndTranscribe(): Promise<string> {
        if (!this.mediaRecorder || !this.isRecording) return '';
        const recorder = this.mediaRecorder;
        this.isRecording = false;

        const blob = await new Promise<Blob>((resolve) => {
            recorder.onstop = () => {
                resolve(new Blob(this.recordedChunks, { type: recorder.mimeType || 'audio/webm' }));
            };
            try {
                recorder.stop();
            } catch {
                resolve(new Blob(this.recordedChunks, { type: 'audio/webm' }));
            }
        });

        this.recordedChunks = [];
        this.mediaRecorder = null;

        if (blob.size < 400) return '';
        const res = await transcribeAudio(blob);
        return (res?.text || '').trim();
    }

    private startMicMeter(): void {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        try {
            const ctx = new AudioCtx();
            this.audioCtx = ctx;
            const source = ctx.createMediaStreamSource(this.opts.stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            this.sourceNode = source;
            this.analyser = analyser;

            const buf = new Uint8Array(analyser.frequencyBinCount);
            const tick = () => {
                if (this.closed) return;
                if (!this.muted && !this.paused && this.analyser) {
                    this.analyser.getByteTimeDomainData(buf);
                    let sum = 0;
                    for (let i = 0; i < buf.length; i++) {
                        const v = (buf[i] - 128) / 128;
                        sum += v * v;
                    }
                    const rms = Math.sqrt(sum / buf.length);
                    const level = Math.min(1, rms * 4.5);
                    this.opts.onAudioLevel?.(level);

                    // Auto-switch to MediaRecorder if Web Speech produces zero text during sustained speech.
                    if (!this.usingRecorderFallback && !this.hasSpeechResult) {
                        if (level > 0.14) {
                            const now = performance.now();
                            if (this.voiceDetectedSinceMs === null) {
                                this.voiceDetectedSinceMs = now;
                            } else if (now - this.voiceDetectedSinceMs >= 3200) {
                                this.voiceDetectedSinceMs = null;
                                this.enableRecorderFallback();
                            }
                        } else {
                            this.voiceDetectedSinceMs = null;
                        }
                    }
                }
                this.levelRaf = requestAnimationFrame(tick);
            };
            this.levelRaf = requestAnimationFrame(tick);
        } catch {
            // Non-fatal mic level visualization
        }
    }

    close(): void {
        this.closed = true;
        if (this.restartTimer) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
        if (this.levelRaf !== null) {
            cancelAnimationFrame(this.levelRaf);
            this.levelRaf = null;
        }
        if (this.recognition) {
            try {
                this.recognition.abort();
            } catch {
                // Ignore
            }
            this.recognition = null;
        }
        if (this.mediaRecorder && this.isRecording) {
            try {
                this.mediaRecorder.stop();
            } catch {
                // Ignore
            }
            this.isRecording = false;
        }
        if (this.sourceNode) {
            this.sourceNode.disconnect();
            this.sourceNode = null;
        }
        this.analyser = null;
        if (this.audioCtx) {
            this.audioCtx.close().catch(() => {});
            this.audioCtx = null;
        }
    }
}
