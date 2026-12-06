import axios from 'axios';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '';

export interface TranscriptionResponse {
    text: string;
}

const api = axios.create({
    baseURL: API_BASE,
    timeout: 90000,
    headers: {
        'bypass-tunnel-reminder': 'true',
        'Bypass-Tunnel-Reminder': 'true',
    },
});

export interface CandidateResponse {
    id: number;
    name: string;
    mobile: string;
    position?: string;
    status: string;
    secure_token?: string;
    total_score?: number;
    is_verified?: boolean;
    created_at: string;
}

export interface Question {
    question_order: number;
    question_type: string;
    stage: string;
    question: string;
    tts?: TTSVisemePayload | null;
}

export interface EvaluationResponse {
    technical_score: number;
    clarity_score: number;
    depth_score: number;
    communication_score: number;
    feedback: string;
    next_question?: Question;
    interview_complete: boolean;
}

// Strength/weakness can be string OR {title, detail} object
export type StrengthItem = string | { title: string; detail: string };
export type UpskillingItem = string | { topic: string; resource: string; priority?: string };

export interface Report {
    overall_score?: number;
    technical_score: number;
    problem_solving_score: number;
    communication_score: number;
    depth_score?: number;
    strengths: StrengthItem[];
    weaknesses: StrengthItem[];
    improvement_plan: string[];
    upskilling_plan?: UpskillingItem[];
    interview_coaching?: string[];
    recommendation: string;
    summary?: string;
}

export interface SuggestionRoadmapItem {
    week: string;
    focus: string;
    action: string;
    resource: string;
}

export interface Suggestions {
    overall_score: number;
    verdict: string;
    verdict_reason: string;
    top_strengths: StrengthItem[];
    growth_areas: StrengthItem[];
    quick_wins: string[];
    coaching_roadmap: SuggestionRoadmapItem[];
    interview_style_tips: string[];
    encouragement: string;
}

// Register candidate with resume upload
export async function registerCandidate(formData: FormData): Promise<CandidateResponse> {
    try {
        const response = await api.post<CandidateResponse>('/api/candidates/register', formData);
        return response.data;
    } catch (error) {
        console.error('Registration API Error:', error);
        throw error;
    }
}

// Poll candidate status
export async function getCandidateStatus(candidateId: number): Promise<{ status: string; name: string }> {
    const response = await api.get(`/api/candidates/${candidateId}/status`);
    return response.data;
}

// Get generated questions (preloads neural TTS + WordBoundary visemes in same round-trip)
export async function getQuestions(candidateId: number, includeTts: boolean = true): Promise<Question[]> {
    const response = await api.get<Question[]>(`/api/interviews/${candidateId}/questions`, {
        params: { include_tts: includeTts },
    });
    return response.data;
}

// Submit answer and get evaluation
export async function submitAnswer(
    candidateId: number,
    questionOrder: number,
    answer: string,
    includeTts: boolean = true
): Promise<EvaluationResponse> {
    const response = await api.post<EvaluationResponse>(
        `/api/interviews/${candidateId}/answer`,
        {
            question_order: questionOrder,
            answer,
        },
        { params: { include_tts: includeTts } }
    );
    return response.data;
}

// Get / generate report
export async function getReport(candidateId: number): Promise<Report> {
    const response = await api.get<Report>(`/api/reports/${candidateId}`);
    return response.data;
}

// Get AI coaching suggestions (rich personalized feedback)
export async function getSuggestions(candidateId: number): Promise<Suggestions> {
    const response = await api.get<Suggestions>(`/api/interviews/${candidateId}/suggestions`);
    return response.data;
}

// Get PDF download URL
export function getPdfUrl(candidateId: number): string {
    return `${API_BASE}/api/reports/${candidateId}/pdf`;
}

export async function transcribeAudio(audioBlob: Blob): Promise<TranscriptionResponse> {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'answer.webm');
    const response = await api.post<TranscriptionResponse>('/api/interviews/transcribe', formData);
    return response.data;
}

export interface VisemeEvent {
    time_ms: number;
    duration_ms: number;
    viseme: string;
    word?: string;
}

export interface TTSVisemePayload {
    speech_session_id: string;
    text: string;
    audio_base64: string;
    mime_type: string;
    duration_ms: number;
    tts_latency_ms: number;
    visemes: VisemeEvent[];
}

export interface AvatarVisemeFrame {
    viseme: string;
    word: string;
    jawOpen: number;      // 0..1
    lipWidth: number;     // 0.7..1.25
    lipRound: number;     // 0..1
    lipPress: number;     // 0..1 (for PP/FF)
    teethVisible: number; // 0..1
    audioAmplitude: number; // 0..1
    speechSessionId: string;
}

export interface TTSPlaybackController {
    stop: () => void;
    speechSessionId: string;
}

export interface TTSOptions {
    preloaded?: TTSVisemePayload | null;
    onPlaybackStarted?: () => void;
    onEnd?: () => void;
    onAutoplayBlocked?: () => void;
    onVisemeFrame?: (frame: AvatarVisemeFrame) => void;
    onLatencyMeasured?: (metrics: { ttsLatencyMs: number; speechSessionId: string }) => void;
    onSpeechEngineBind?: (payload: TTSVisemePayload, audio: HTMLAudioElement, envelope: Float32Array | null) => void;
    onSpeechEngineStop?: () => void;
}

const VISEME_TARGETS: Record<string, { jawOpen: number; lipWidth: number; lipRound: number; lipPress: number; teethVisible: number }> = {
    sil: { jawOpen: 0.0, lipWidth: 1.0, lipRound: 0.0, lipPress: 0.0, teethVisible: 0.0 },
    PP:  { jawOpen: 0.02, lipWidth: 0.92, lipRound: 0.0, lipPress: 0.9, teethVisible: 0.0 },
    FF:  { jawOpen: 0.14, lipWidth: 1.02, lipRound: 0.0, lipPress: 0.45, teethVisible: 0.65 },
    TH:  { jawOpen: 0.24, lipWidth: 1.0, lipRound: 0.05, lipPress: 0.0, teethVisible: 0.55 },
    DD:  { jawOpen: 0.3, lipWidth: 1.02, lipRound: 0.05, lipPress: 0.0, teethVisible: 0.5 },
    kk:  { jawOpen: 0.38, lipWidth: 0.98, lipRound: 0.1, lipPress: 0.0, teethVisible: 0.35 },
    CH:  { jawOpen: 0.34, lipWidth: 0.88, lipRound: 0.55, lipPress: 0.0, teethVisible: 0.45 },
    SS:  { jawOpen: 0.18, lipWidth: 1.1, lipRound: 0.0, lipPress: 0.0, teethVisible: 0.75 },
    nn:  { jawOpen: 0.22, lipWidth: 1.0, lipRound: 0.05, lipPress: 0.15, teethVisible: 0.3 },
    RR:  { jawOpen: 0.32, lipWidth: 0.88, lipRound: 0.5, lipPress: 0.0, teethVisible: 0.25 },
    aa:  { jawOpen: 0.82, lipWidth: 1.08, lipRound: 0.15, lipPress: 0.0, teethVisible: 0.6 },
    E:   { jawOpen: 0.52, lipWidth: 1.18, lipRound: 0.0, lipPress: 0.0, teethVisible: 0.7 },
    ih:  { jawOpen: 0.34, lipWidth: 1.16, lipRound: 0.0, lipPress: 0.0, teethVisible: 0.75 },
    oh:  { jawOpen: 0.62, lipWidth: 0.78, lipRound: 0.85, lipPress: 0.0, teethVisible: 0.2 },
    ou:  { jawOpen: 0.4, lipWidth: 0.68, lipRound: 0.98, lipPress: 0.0, teethVisible: 0.1 },
};

const NEUTRAL_FRAME: Omit<AvatarVisemeFrame, 'speechSessionId'> = {
    viseme: 'sil',
    word: '',
    jawOpen: 0,
    lipWidth: 1,
    lipRound: 0,
    lipPress: 0,
    teethVisible: 0,
    audioAmplitude: 0,
};

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
    const bin = atob(b64);
    const bytes = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
}

/**
 * Decode an MP3 ArrayBuffer offline into a 10ms-resolution RMS amplitude envelope (0..1)
 * without touching AudioContext.createMediaElementSource (which can mute audio when suspended).
 */
async function extractRmsEnvelope(arrayBuffer: ArrayBuffer): Promise<Float32Array | null> {
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        try {
            const audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0));
            const channel = audioBuf.getChannelData(0);
            const samplesPerBin = Math.max(1, Math.floor(audioBuf.sampleRate * 0.01)); // 10ms bins
            const numBins = Math.ceil(channel.length / samplesPerBin);
            const env = new Float32Array(numBins);
            for (let b = 0; b < numBins; b++) {
                const start = b * samplesPerBin;
                const end = Math.min(channel.length, start + samplesPerBin);
                let sumSq = 0;
                for (let i = start; i < end; i++) {
                    sumSq += channel[i] * channel[i];
                }
                const rms = Math.sqrt(sumSq / Math.max(1, end - start));
                env[b] = Math.min(1, rms * 4.8);
            }
            return env;
        } finally {
            ctx.close().catch(() => {});
        }
    } catch {
        return null;
    }
}

/**
 * Play AI voice via backend /api/interviews/tts-visemes (or preloaded payload),
 * synchronized at 60fps to activeAudio.currentTime + decoded 10ms PCM RMS envelope.
 */
export function speakWithTTS(text: string, onEndOrOpts?: (() => void) | TTSOptions): TTSPlaybackController {
    const opts: TTSOptions = typeof onEndOrOpts === 'function' ? { onEnd: onEndOrOpts } : (onEndOrOpts || {});
    const { preloaded, onPlaybackStarted, onEnd, onAutoplayBlocked, onVisemeFrame, onLatencyMeasured, onSpeechEngineBind, onSpeechEngineStop } = opts;

    const speechSessionId =
        preloaded?.speech_session_id ||
        (typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `tts_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

    let stopped = false;
    let activeAudio: HTMLAudioElement | null = null;
    let objectUrl: string | null = null;
    let rafId: number | null = null;

    const cleanup = () => {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (activeAudio) {
            activeAudio.onended = null;
            activeAudio.onerror = null;
            activeAudio.pause();
            activeAudio = null;
        }
        if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
            objectUrl = null;
        }
        onVisemeFrame?.({ ...NEUTRAL_FRAME, speechSessionId });
        onSpeechEngineStop?.();
    };

    const finish = () => {
        cleanup();
        if (!stopped && onEnd) onEnd();
    };

    (async () => {
        try {
            const t0 = performance.now();
            let data: TTSVisemePayload | null =
                preloaded && preloaded.audio_base64 ? preloaded : null;

            if (!data) {
                const response = await fetch(`${API_BASE}/api/interviews/tts-visemes`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'bypass-tunnel-reminder': 'true' },
                    body: JSON.stringify({ text: text.slice(0, 1000) }),
                });
                if (stopped) return;
                if (!response.ok) throw new Error('TTS visemes failed');
                data = (await response.json()) as TTSVisemePayload;
            }
            if (stopped) return;

            const ttsLatencyMs = data.audio_base64 && preloaded
                ? data.tts_latency_ms
                : Math.round(performance.now() - t0);
            onLatencyMeasured?.({ ttsLatencyMs, speechSessionId: data.speech_session_id || speechSessionId });

            if (!data?.audio_base64) throw new Error('Empty audio payload');
            const bytes = base64ToBytes(data.audio_base64);
            const blob = new Blob([bytes], { type: data.mime_type || 'audio/mpeg' });
            if (blob.size < 100) throw new Error('Empty audio blob');

            // Decode PCM envelope in parallel before playback starts (~5ms)
            const envelope = await extractRmsEnvelope(bytes.buffer);
            if (stopped) return;

            objectUrl = URL.createObjectURL(blob);
            activeAudio = new Audio(objectUrl);
            activeAudio.preload = 'auto';

            const rawVisemes: VisemeEvent[] = Array.isArray(data.visemes) ? data.visemes : [];
            const rawDurationMs: number = Math.max(1, Number(data.duration_ms || 1000));

            const tickVisemes = () => {
                if (stopped || !activeAudio) return;
                if (activeAudio.paused || activeAudio.ended) return;

                const actualDurationMs =
                    activeAudio.duration && isFinite(activeAudio.duration)
                        ? activeAudio.duration * 1000
                        : rawDurationMs;
                const scale = actualDurationMs / rawDurationMs;
                const currentMs = activeAudio.currentTime * 1000;

                let amplitude = 0.55;
                if (envelope && envelope.length > 0) {
                    const binIdx = Math.min(envelope.length - 1, Math.max(0, Math.floor(currentMs / 10)));
                    amplitude = envelope[binIdx];
                }

                // Locate active viseme locked to activeAudio.currentTime
                let activeVis: VisemeEvent | undefined;
                for (let i = 0; i < rawVisemes.length; i++) {
                    const start = rawVisemes[i].time_ms * scale;
                    const end = start + rawVisemes[i].duration_ms * scale;
                    if (currentMs >= start && currentMs <= end) {
                        activeVis = rawVisemes[i];
                        break;
                    }
                }
                const code = activeVis?.viseme || 'sil';
                const target = VISEME_TARGETS[code] || VISEME_TARGETS.sil;
                const envScale = envelope
                    ? Math.min(1.15, Math.max(0.2, amplitude * 1.35))
                    : 0.72;
                const jawOpen = code === 'sil'
                    ? (amplitude > 0.25 ? Math.min(0.45, amplitude * 0.55) : 0)
                    : Math.min(1, target.jawOpen * envScale);

                onVisemeFrame?.({
                    viseme: code,
                    word: activeVis?.word || '',
                    jawOpen,
                    lipWidth: target.lipWidth,
                    lipRound: target.lipRound,
                    lipPress: target.lipPress,
                    teethVisible: code === 'sil' ? 0 : target.teethVisible * envScale,
                    audioAmplitude: amplitude,
                    speechSessionId: data!.speech_session_id || speechSessionId,
                });

                rafId = requestAnimationFrame(tickVisemes);
            };

            activeAudio.onended = finish;
            activeAudio.onerror = () => {
                cleanup();
                if (!stopped) speakWithBrowserSpeech(text, speechSessionId, onEnd, onAutoplayBlocked, onVisemeFrame, onPlaybackStarted, onSpeechEngineBind);
            };

            await activeAudio.play();
            onSpeechEngineBind?.(data, activeAudio, envelope);
            onPlaybackStarted?.();
            if (!stopped && onVisemeFrame) {
                rafId = requestAnimationFrame(tickVisemes);
            }
        } catch (err: any) {
            cleanup();
            if (err?.name === 'NotAllowedError') {
                onAutoplayBlocked?.();
                return;
            }
            if (!stopped) speakWithBrowserSpeech(text, speechSessionId, onEnd, onAutoplayBlocked, onVisemeFrame, onPlaybackStarted, onSpeechEngineBind);
        }
    })();

    return {
        speechSessionId,
        stop: () => {
            stopped = true;
            cleanup();
            if (typeof window !== 'undefined' && window.speechSynthesis) {
                window.speechSynthesis.cancel();
            }
        },
    };
}

function textToApproxVisemes(text: string): { visemes: VisemeEvent[]; durationMs: number } {
    const words = text.split(/\s+/).filter(Boolean);
    const charToVis = (ch: string): string => {
        if ('pbm'.includes(ch)) return 'PP';
        if ('fv'.includes(ch)) return 'FF';
        if ('tdl'.includes(ch)) return 'DD';
        if ('kgc'.includes(ch)) return 'kk';
        if ('j'.includes(ch)) return 'CH';
        if ('sz'.includes(ch)) return 'SS';
        if ('n'.includes(ch)) return 'nn';
        if ('r'.includes(ch)) return 'RR';
        if ('o'.includes(ch)) return 'oh';
        if ('uw'.includes(ch)) return 'ou';
        if ('e'.includes(ch)) return 'E';
        if ('iy'.includes(ch)) return 'ih';
        return 'aa';
    };
    const visemes: VisemeEvent[] = [];
    let t = 0;
    for (const w of words) {
        const clean = w.toLowerCase().replace(/[^a-z]/g, '') || 'a';
        const step = Math.max(70, Math.min(130, Math.round(320 / Math.max(1, Math.min(4, clean.length)))));
        const chars = clean.slice(0, 4).split('');
        for (const c of chars) {
            visemes.push({ viseme: charToVis(c), time_ms: t, duration_ms: step, word: w });
            t += step;
        }
        visemes.push({ viseme: 'sil', time_ms: t, duration_ms: 55, word: w });
        t += 55;
    }
    return { visemes, durationMs: Math.max(1200, t) };
}

function speakWithBrowserSpeech(
    text: string,
    speechSessionId: string,
    onEnd?: () => void,
    onBlocked?: () => void,
    onVisemeFrame?: (frame: AvatarVisemeFrame) => void,
    onPlaybackStarted?: () => void,
    onSpeechEngineBind?: (payload: TTSVisemePayload, audio: HTMLAudioElement, envelope: Float32Array | null) => void
): void {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
        onVisemeFrame?.({ ...NEUTRAL_FRAME, speechSessionId });
        if (onEnd) onEnd();
        return;
    }
    try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-IN';
        utterance.pitch = 1.04;
        utterance.rate = 0.96;
        const voices = window.speechSynthesis.getVoices();
        const naturalVoice =
            voices.find((v) => /neerja|heera|veena|raveena|priya|aditi/i.test(v.name)) ||
            voices.find((v) => v.lang === 'en-IN' && !/rishi|prabhat|male/i.test(v.name)) ||
            voices.find((v) =>
                v.name.includes('Aria') ||
                v.name.includes('Jenny') ||
                v.name.includes('Samantha') ||
                v.name.includes('Google US English') ||
                v.name.includes('Zira')
            ) ||
            voices.find((v) => v.lang.startsWith('en')) ||
            voices[0];
        if (naturalVoice) utterance.voice = naturalVoice;

        let finished = false;
        let started = false;
        let rafId: number | null = null;
        const startTime = performance.now();
        const words = text.split(/\s+/).filter(Boolean);
        const approx = textToApproxVisemes(text);
        const estDurationMs = approx.durationMs;
        const visemeCycle = ['aa', 'DD', 'E', 'PP', 'oh', 'SS', 'ih', 'nn'];

        const pump = () => {
            if (finished) return;
            const elapsed = performance.now() - startTime;
            const idx = Math.floor(elapsed / 110) % visemeCycle.length;
            const v = VISEME_TARGETS[visemeCycle[idx]] || VISEME_TARGETS.aa;
            onVisemeFrame?.({
                viseme: visemeCycle[idx],
                word: words[Math.min(words.length - 1, Math.floor((elapsed / estDurationMs) * words.length))] || '',
                ...v,
                audioAmplitude: 0.45 + 0.35 * Math.abs(Math.sin(elapsed / 95)),
                speechSessionId,
            });
            rafId = requestAnimationFrame(pump);
        };

        const done = () => {
            if (!finished) {
                finished = true;
                clearTimeout(watchdog);
                if (rafId !== null) cancelAnimationFrame(rafId);
                onVisemeFrame?.({ ...NEUTRAL_FRAME, speechSessionId });
                if (onEnd) onEnd();
            }
        };
        utterance.onstart = () => {
            started = true;
            onPlaybackStarted?.();
            onSpeechEngineBind?.(
                {
                    speech_session_id: speechSessionId,
                    text,
                    audio_base64: '',
                    mime_type: 'audio/mpeg',
                    duration_ms: approx.durationMs,
                    tts_latency_ms: 0,
                    visemes: approx.visemes,
                },
                null as any,
                null
            );
            if (onVisemeFrame) rafId = requestAnimationFrame(pump);
        };
        utterance.onend = done;
        utterance.onerror = (ev: any) => {
            if (ev?.error === 'not-allowed' && onBlocked) {
                onBlocked();
            }
            done();
        };

        // Guard against browsers that silently drop speechSynthesis without firing onend/onerror
        const watchdog = setTimeout(() => {
            if (!started && !window.speechSynthesis.speaking) {
                if (onBlocked) onBlocked();
                done();
            }
        }, 1200);

        window.speechSynthesis.speak(utterance);
    } catch {
        onVisemeFrame?.({ ...NEUTRAL_FRAME, speechSessionId });
        if (onEnd) onEnd();
    }
}

    // Play TTS via backend (female voice MP3)
    export async function playTTS(text: string): Promise<void> {
        return new Promise((resolve) => {
            speakWithTTS(text, resolve);
        });
    }

    // Send OTP
    export async function sendOTP(candidateId: number, email?: string, name?: string, mobile?: string): Promise<{ success: boolean; otp_sent: boolean; message: string; channels: string[] }> {
        const payload: Record<string, string | undefined> = { email, name };
        if (mobile) payload.mobile = mobile;
        const response = await api.post(`/api/candidates/${candidateId}/send-otp`, payload, { params: { email, name } });
        return response.data;
    }

    // Verify OTP
    export async function verifyOTP(candidateId: number, otpCode: string): Promise<{ verified: boolean; message: string }> {
        const response = await api.post(`/api/candidates/${candidateId}/verify-otp`, { otp_code: otpCode });
        return response.data;
    }

    // Record Anti-Cheat Warning
    export async function recordWarning(candidateId: number, type: 'tab_switch' | 'copy_paste'): Promise<{ tab_switch_count: number; copy_paste_count: number }> {
        const response = await api.post(`/api/candidates/${candidateId}/record-warning`, { type });
        return response.data;
    }

    // Ask AI / Clarify Question
    export async function clarifyQuestion(candidateId: number, currentQuestion: string, userQuery: string): Promise<{ ai_response: string }> {
        const response = await api.post<{ ai_response: string }>(`/api/interviews/${candidateId}/clarify`, {
            current_question: currentQuestion,
            user_query: userQuery,
        });
        return response.data;
    }

    // Explicitly submit and finish interview
    export async function finishInterview(candidateId: number): Promise<{ status: string; message: string }> {
        const response = await api.post(`/api/interviews/${candidateId}/finish`);
        return response.data;
    }

    // ── Secure Token API Methods for Public Interview Links ──────────────────────

    export interface CandidateTokenInfo {
        valid: boolean;
        candidate_id: number;
        secure_token: string;
        name: string;
        email: string;
        mobile: string;
        position: string;
        status: string;
        is_verified: boolean;
        current_stage: string;
        is_completed: boolean;
        created_at: string;
    }

    export async function getCandidateByToken(token: string): Promise<CandidateTokenInfo> {
        const response = await api.get<CandidateTokenInfo>(`/api/candidates/token/${token}`);
        return response.data;
    }

    export async function sendOTPByToken(token: string, email?: string, name?: string): Promise<{ success: boolean; otp_sent: boolean; message: string; channels: string[] }> {
        const payload: Record<string, string | undefined> = { email, name };
        const response = await api.post(`/api/candidates/token/${token}/send-otp`, payload, { params: { email, name } });
        return response.data;
    }

    export async function verifyOTPByToken(token: string, otpCode: string): Promise<{ verified: boolean; message: string; candidate_id?: number }> {
        const response = await api.post(`/api/candidates/token/${token}/verify-otp`, { otp_code: otpCode });
        return response.data;
    }

    export async function getQuestionsByToken(token: string, includeTts: boolean = true): Promise<Question[]> {
        const response = await api.get<Question[]>(`/api/interviews/token/${token}/questions`, {
            params: { include_tts: includeTts },
        });
        return response.data;
    }

    export async function submitAnswerByToken(
        token: string,
        questionOrder: number,
        answer: string,
        includeTts: boolean = true
    ): Promise<EvaluationResponse> {
        const response = await api.post<EvaluationResponse>(
            `/api/interviews/token/${token}/answer`,
            {
                question_order: questionOrder,
                answer,
            },
            { params: { include_tts: includeTts } }
        );
        return response.data;
    }

    export async function clarifyQuestionByToken(
        token: string,
        currentQuestion: string,
        userQuery: string
    ): Promise<{ ai_response: string }> {
        const response = await api.post<{ ai_response: string }>(`/api/interviews/token/${token}/clarify`, {
            current_question: currentQuestion,
            user_query: userQuery,
        });
        return response.data;
    }

    export async function finishInterviewByToken(token: string): Promise<{ status: string; message: string }> {
        const response = await api.post(`/api/interviews/token/${token}/finish`);
        return response.data;
    }

    export async function getReportByToken(token: string): Promise<Report> {
        const response = await api.get<Report>(`/api/reports/token/${token}`);
        return response.data;
    }

    export function getPdfUrlByToken(token: string): string {
        return `${API_BASE}/api/reports/token/${token}/pdf`;
    }

    export default api;
