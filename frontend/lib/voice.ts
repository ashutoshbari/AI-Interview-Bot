import { transcribeAudio } from '@/lib/api';

export interface VoiceSessionCallbacks {
    onTranscript: (text: string) => void;
    onAutoSilence?: (text: string) => void;
    onPermissionDenied?: () => void;
    onFallbackMode?: (reason: string) => void;
}

export interface VoiceSessionController {
    stop: () => void;
    stopAndTranscribe: () => Promise<string>;
}

const SILENCE_TIMEOUT_MS = 2600;
const MIN_SPEECH_LENGTH = 8;

/**
 * Start a resilient voice capture session combining Web Speech API (for live captions)
 * with MediaRecorder + backend /api/interviews/transcribe fallback.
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
    let latestTranscript = '';
    let accumulatedFinal = '';
    let silenceTimer: ReturnType<typeof setTimeout> | null = null;
    let recognition: any = null;
    let recorder: MediaRecorder | null = null;
    const audioChunks: BlobPart[] = [];

    const stopStream = () => {
        stream.getTracks().forEach((t) => t.stop());
    };

    const clearSilence = () => {
        if (silenceTimer) {
            clearTimeout(silenceTimer);
            silenceTimer = null;
        }
    };

    // Start MediaRecorder so server-side transcription is always available as fallback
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
            latestTranscript = full;
            callbacks.onTranscript(full);

            if (full.length > MIN_SPEECH_LENGTH && callbacks.onAutoSilence) {
                clearSilence();
                silenceTimer = setTimeout(() => {
                    if (active && latestTranscript.trim().length > MIN_SPEECH_LENGTH) {
                        callbacks.onAutoSilence?.(latestTranscript.trim());
                    }
                }, SILENCE_TIMEOUT_MS);
            }
        };

        recognition.onerror = (err: any) => {
            if (!active) return;
            const code = err?.error;
            if (code === 'not-allowed' || code === 'service-not-allowed') {
                // Keep MediaRecorder running if mic stream is active, notify user
                callbacks.onFallbackMode?.('Live captions unavailable — recording audio for AI transcription.');
                recognition = null;
            } else if (code === 'network' || code === 'language-not-supported') {
                callbacks.onFallbackMode?.('Using server audio transcription (live browser captions unavailable).');
                recognition = null;
            }
        };

        recognition.onend = () => {
            if (!active || !recognition) return;
            // Preserve finalized text before restarting recognition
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
        callbacks.onFallbackMode?.('Recording audio — click Stop & Submit when finished speaking.');
    }

    const stopInternal = () => {
        active = false;
        clearSilence();
        if (recognition) {
            try {
                recognition.onend = null;
                recognition.stop();
            } catch {}
            recognition = null;
        }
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
