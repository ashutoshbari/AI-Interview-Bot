import type { TTSVisemePayload } from './api';
import { speakWithTTS, type TTSPlaybackController } from './api';
import type { LipSyncEngine } from './LipSyncEngine';

export interface PlaySpeechOptions {
    preloaded?: TTSVisemePayload | null;
    stage?: string;
    muted?: boolean;
    onPreparing?: () => void;
    onPlaybackStarted?: () => void;
    onEnd?: () => void;
    onAutoplayBlocked?: () => void;
}

/**
 * Orchestrates neural TTS audio playback, PCM RMS extraction,
 * LipSyncEngine synchronization, and barge-in interruption cleanup.
 */
export class AudioPlaybackController {
    private activePlayback: TTSPlaybackController | null = null;
    private lipSyncEngine: LipSyncEngine;

    constructor(lipSyncEngine: LipSyncEngine) {
        this.lipSyncEngine = lipSyncEngine;
    }

    public play(text: string, opts: PlaySpeechOptions = {}): void {
        this.stop();

        if (opts.muted) {
            opts.onEnd?.();
            return;
        }

        if (!opts.preloaded?.audio_base64) {
            opts.onPreparing?.();
        }

        this.activePlayback = speakWithTTS(text, {
            preloaded: opts.preloaded,
            onSpeechEngineBind: (payload, audio, envelope) => {
                this.lipSyncEngine.loadSpeech(payload);
                this.lipSyncEngine.synchronizeAudio(audio, envelope);
            },
            onSpeechEngineStop: () => {
                this.lipSyncEngine.stopLipSync();
            },
            onPlaybackStarted: () => {
                opts.onPlaybackStarted?.();
            },
            onEnd: () => {
                this.lipSyncEngine.stopLipSync();
                this.activePlayback = null;
                opts.onEnd?.();
            },
            onAutoplayBlocked: () => {
                this.lipSyncEngine.stopLipSync();
                this.activePlayback = null;
                opts.onAutoplayBlocked?.();
            },
        });
    }

    public stop(): void {
        this.activePlayback?.stop();
        this.activePlayback = null;
        this.lipSyncEngine.stopLipSync();
    }
}
