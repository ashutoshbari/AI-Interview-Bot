import { getDeepgramToken } from './api';

export interface DeepgramControllerOptions {
    stream: MediaStream;
    onInterim: (text: string) => void;
    onFinal: (text: string) => void;
    onAudioLevel?: (level: number) => void;
    onStatusChange?: (status: 'connecting' | 'open' | 'closed' | 'error') => void;
    onError?: (err: Error) => void;
}

export class DeepgramSttClient {
    private opts: DeepgramControllerOptions;
    private ws: WebSocket | null = null;
    private audioCtx: AudioContext | null = null;
    private sourceNode: MediaStreamAudioSourceNode | null = null;
    private processorNode: ScriptProcessorNode | null = null;
    private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
    private muted = false;
    private paused = false;
    private closed = false;

    constructor(opts: DeepgramControllerOptions) {
        this.opts = opts;
    }

    async connect(): Promise<void> {
        if (this.closed) return;
        this.opts.onStatusChange?.('connecting');

        const tokenInfo = await getDeepgramToken();
        if (this.closed) return;

        await new Promise<void>((resolve, reject) => {
            const ws = new WebSocket(tokenInfo.ws_url, ['token', tokenInfo.access_token]);
            this.ws = ws;
            let settled = false;

            ws.onopen = () => {
                if (this.closed) {
                    ws.close();
                    return;
                }
                settled = true;
                this.opts.onStatusChange?.('open');
                this.startAudioCapture();
                this.startKeepAlive();
                resolve();
            };

            ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    const alt = data?.channel?.alternatives?.[0];
                    const transcript: string = (alt?.transcript || '').trim();
                    if (!transcript) return;
                    if (data.is_final || data.speech_final) {
                        this.opts.onFinal(transcript);
                    } else {
                        this.opts.onInterim(transcript);
                    }
                } catch {
                    // Ignore non-transcript control payloads
                }
            };

            ws.onerror = () => {
                this.opts.onStatusChange?.('error');
                const err = new Error('Deepgram WebSocket connection error.');
                this.opts.onError?.(err);
                if (!settled) {
                    settled = true;
                    reject(err);
                }
            };

            ws.onclose = () => {
                this.stopKeepAlive();
                if (!this.closed) {
                    this.opts.onStatusChange?.('closed');
                }
                if (!settled) {
                    settled = true;
                    reject(new Error('Deepgram WebSocket closed during handshake.'));
                }
            };
        });
    }

    setMuted(muted: boolean): void {
        this.muted = muted;
        if (muted) {
            this.opts.onAudioLevel?.(0);
        }
    }

    setPaused(paused: boolean): void {
        this.paused = paused;
        if (paused) {
            this.opts.onAudioLevel?.(0);
        }
    }

    private startKeepAlive(): void {
        this.stopKeepAlive();
        this.keepAliveTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                try {
                    this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
                } catch {
                    // Ignore keepalive send error
                }
            }
        }, 4000);
    }

    private stopKeepAlive(): void {
        if (this.keepAliveTimer) {
            clearInterval(this.keepAliveTimer);
            this.keepAliveTimer = null;
        }
    }

    private startAudioCapture(): void {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        const ctx = new AudioCtx();
        this.audioCtx = ctx;
        const source = ctx.createMediaStreamSource(this.opts.stream);
        this.sourceNode = source;

        const bufferSize = 2048;
        const processor = ctx.createScriptProcessor(bufferSize, 1, 1);
        this.processorNode = processor;

        const targetRate = 16000;
        const inputRate = ctx.sampleRate || 48000;

        processor.onaudioprocess = (ev) => {
            if (this.closed) return;
            const input = ev.inputBuffer.getChannelData(0);

            // Compute mic RMS level for UI activity bars when active
            if (!this.muted && !this.paused) {
                let sum = 0;
                for (let i = 0; i < input.length; i++) {
                    sum += input[i] * input[i];
                }
                const rms = Math.sqrt(sum / input.length);
                this.opts.onAudioLevel?.(Math.min(1, rms * 5));
            }

            if (this.muted || this.paused) return;
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

            const pcm16 = downsampleToInt16(input, inputRate, targetRate);
            this.ws.send(pcm16.buffer);
        };

        // Route through a zero-gain sink so microphone isn't echoed to speakers
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);
    }

    close(): void {
        this.closed = true;
        this.stopKeepAlive();

        if (this.processorNode) {
            this.processorNode.onaudioprocess = null;
            this.processorNode.disconnect();
            this.processorNode = null;
        }
        if (this.sourceNode) {
            this.sourceNode.disconnect();
            this.sourceNode = null;
        }
        if (this.audioCtx) {
            this.audioCtx.close().catch(() => {});
            this.audioCtx = null;
        }
        if (this.ws) {
            try {
                if (this.ws.readyState === WebSocket.OPEN) {
                    this.ws.send(JSON.stringify({ type: 'CloseStream' }));
                }
                this.ws.close();
            } catch {
                // Ignore close error
            }
            this.ws = null;
        }
    }
}

function downsampleToInt16(
    samples: Float32Array,
    inputSampleRate: number,
    outputSampleRate: number
): Int16Array {
    if (inputSampleRate === outputSampleRate) {
        const result = new Int16Array(samples.length);
        for (let i = 0; i < samples.length; i++) {
            const s = Math.max(-1, Math.min(1, samples[i]));
            result[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        return result;
    }

    const ratio = inputSampleRate / outputSampleRate;
    const newLength = Math.max(1, Math.round(samples.length / ratio));
    const result = new Int16Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;

    while (offsetResult < newLength) {
        const nextOffsetBuffer = Math.min(
            samples.length,
            Math.round((offsetResult + 1) * ratio)
        );
        let accum = 0;
        let count = 0;
        for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
            accum += samples[i];
            count++;
        }
        const sample = count > 0 ? accum / count : 0;
        const clamped = Math.max(-1, Math.min(1, sample));
        result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
        offsetResult++;
        offsetBuffer = nextOffsetBuffer;
    }
    return result;
}
