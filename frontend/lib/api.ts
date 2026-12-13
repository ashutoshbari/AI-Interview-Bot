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

export interface CodingEvaluationItem {
    problem_id?: string;
    problem_title: string;
    problem_statement?: string;
    language: string;
    source_code: string;
    passed_cases: number;
    total_cases: number;
    failed_cases: number;
    execution_time_ms?: number | null;
    memory_used_kb?: number | null;
    compile_error?: string;
    stderr?: string;
    score?: number | null;
    algorithm_correctness: string;
    time_complexity: string;
    space_complexity: string;
    code_quality: string;
    strengths: string[];
    mistakes_and_missing_edge_cases: string[];
    expected_approach: string;
    optimized_solution: string;
    recommended_practice_questions: string[];
    feedback: string;
    submitted_at?: string | null;
}

export interface Report {
    overall_score?: number;
    technical_score: number;
    problem_solving_score: number;
    communication_score: number;
    depth_score?: number;
    coding_score?: number;
    coding_evaluations?: CodingEvaluationItem[];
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
    const ext = audioBlob.type.includes('wav') ? 'wav' : 'webm';
    formData.append('audio', audioBlob, `answer.${ext}`);
    const response = await api.post<TranscriptionResponse>('/api/interviews/transcribe', formData);
    return response.data;
}

export interface AvatarCapabilitiesResponse {
    liveavatar_configured: boolean;
    simli_configured: boolean;
    deepgram_configured: boolean;
    llm_configured: boolean;
    tts_configured: boolean;
    stt_fallback_configured: boolean;
    recommended_mode: 'liveavatar' | 'simli' | 'studio';
}

export type CodingLanguage =
    | 'python'
    | 'java'
    | 'c'
    | 'cpp'
    | 'javascript'
    | 'typescript'
    | 'csharp'
    | 'go'
    | 'php'
    | 'sql';

export interface CodingLanguageMeta {
    label: string;
    monaco: string;
    ext: string;
    judge0_id: number;
}

export interface CodingTestCase {
    input: string;
    expected: string;
    hidden?: boolean;
}

export interface CodingProblem {
    id: string;
    title: string;
    category: string;
    difficulty: string;
    statement: string;
    constraints: string[];
    sample_input: string;
    sample_output: string;
    sample_test_cases: CodingTestCase[];
    hidden_test_count: number;
    starter_code: Record<string, string>;
}

export interface CodingRoundBootstrap {
    active: boolean;
    already_submitted?: boolean;
    submission_id?: number;
    status: string;
    locked: boolean;
    language: string;
    source_code: string;
    problem: CodingProblem;
    supported_languages: string[];
    language_metadata: Record<string, CodingLanguageMeta>;
}

export interface CodeTestResult {
    case_index: number;
    hidden: boolean;
    input: string;
    expected: string;
    actual: string;
    passed: boolean;
    status: string;
    error?: string;
    time_ms?: number | null;
    memory_kb?: number | null;
}

export interface CodeRunResponse {
    sandbox_available: boolean;
    sandbox_configured: boolean;
    execution_mode: string;
    status: string;
    status_description?: string;
    stdout: string;
    stderr: string;
    compile_error: string;
    passed_cases?: number;
    total_cases?: number;
    execution_time_ms?: number | null;
    memory_used_kb?: number | null;
    time_ms?: number | null;
    memory_kb?: number | null;
    test_results?: CodeTestResult[];
}

export interface CodeSubmitResponse {
    already_submitted: boolean;
    message: string;
    submission_id: number;
    candidate_id: number;
    problem_id: string;
    problem_title: string;
    language: string;
    source_code: string;
    stdout: string;
    stderr: string;
    compile_error: string;
    test_results: CodeTestResult[];
    passed_cases: number;
    total_cases: number;
    execution_time_ms?: number | null;
    memory_used_kb?: number | null;
    time_complexity: string;
    space_complexity: string;
    score?: number | null;
    feedback: string;
    status: string;
    locked: boolean;
    submitted_at?: string | null;
    ai_evaluation?: Record<string, unknown>;
}

export interface SimliSessionResponse {
    mode: 'SIMLI';
    session_token: string;
    face_id: string;
    candidate_id: number;
    candidate_name: string;
    position: string;
    current_stage: string;
    answered_count: number;
    max_questions: number;
    opening_question: string | null;
    question_order: number | null;
    is_completed: boolean;
    enable_coding_interview?: boolean;
    coding_round?: CodingRoundBootstrap | null;
}

export interface StudioBootstrapResponse {
    mode: 'STUDIO';
    capabilities: AvatarCapabilitiesResponse;
    candidate_id: number;
    candidate_name: string;
    position: string;
    current_stage: string;
    answered_count: number;
    max_questions: number;
    opening_question: string | null;
    question_order: number | null;
    is_completed: boolean;
    enable_coding_interview?: boolean;
    coding_round?: CodingRoundBootstrap | null;
}

export interface TtsVisemeEvent {
    time_ms: number;
    duration_ms: number;
    viseme: string;
    word?: string;
}

export interface TtsVisemesResponse {
    speech_session_id: string;
    text: string;
    audio_base64: string;
    mime_type: string;
    duration_ms: number;
    tts_latency_ms: number;
    visemes: TtsVisemeEvent[];
}

export interface AvatarSessionResponse {
    session_id: string | null;
    session_token: string;
    mode: 'FULL' | 'LITE';
    liveavatar_api_url: string;
    candidate_id: number;
    candidate_name: string;
    position: string;
    current_stage: string;
    answered_count: number;
    max_questions: number;
    opening_question: string | null;
    question_order: number | null;
    is_completed?: boolean;
    enable_coding_interview?: boolean;
    coding_round?: CodingRoundBootstrap | null;
}

export interface DeepgramTokenResponse {
    access_token: string;
    expires_in: number;
    ws_url: string;
}

export interface AnanyaMetaPayload {
    candidate_id: number;
    answered_question_order: number | null;
    question_order: number | null;
    stage: string;
    clarification: boolean;
    is_interview_complete: boolean;
    spoken_text: string;
    coding_round?: CodingRoundBootstrap | null;
    evaluation?: {
        technical_score: number;
        clarity_score: number;
        depth_score: number;
        communication_score: number;
        feedback: string;
    } | null;
}

export class ProviderUnavailableError extends Error {
    configured: boolean;
    missingKeys: string[];
    status: number;

    constructor(message: string, status: number, configured: boolean, missingKeys: string[] = []) {
        super(message);
        this.name = 'ProviderUnavailableError';
        this.status = status;
        this.configured = configured;
        this.missingKeys = missingKeys;
    }
}

export async function getAvatarCapabilities(): Promise<AvatarCapabilitiesResponse> {
    let lastError: unknown = null;
    const retryDelaysMs = [2000, 4000, 6000, 8000];
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 15000);
        try {
            const response = await fetch(`${API_BASE}/api/avatar/capabilities`, {
                method: 'GET',
                headers: {
                    'bypass-tunnel-reminder': 'true',
                },
                cache: 'no-store',
                signal: ac.signal,
            });
            clearTimeout(timer);
            if (response.ok) {
                return await response.json();
            }
            lastError = new Error(`Capabilities check returned HTTP ${response.status}`);
            if (response.status < 500 && response.status !== 429) {
                break;
            }
        } catch (err) {
            clearTimeout(timer);
            lastError = err;
        }
        if (attempt < retryDelaysMs.length) {
            await new Promise((r) => setTimeout(r, retryDelaysMs[attempt]));
        }
    }
    throw new ProviderUnavailableError(
        lastError instanceof Error
            ? `Unable to reach AI video backend (${lastError.message}). Please retry.`
            : 'Unable to reach AI video backend. Please retry.',
        503,
        false,
        []
    );
}

export async function createSimliSession(params: {
    candidateId?: number;
    secureToken?: string;
    faceId?: string;
}): Promise<SimliSessionResponse> {
    const response = await fetch(`${API_BASE}/api/avatar/simli-session`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
        body: JSON.stringify({
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            face_id: params.faceId,
        }),
    });

    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const detail = body?.detail;
        const msg =
            (typeof detail === 'object' ? detail?.message : detail) ||
            `Simli session failed (HTTP ${response.status})`;
        const configured = typeof detail === 'object' ? Boolean(detail?.configured) : response.status !== 503;
        const missingKeys = typeof detail === 'object' && Array.isArray(detail?.missing_keys) ? detail.missing_keys : [];
        throw new ProviderUnavailableError(msg, response.status, configured, missingKeys);
    }

    return response.json();
}

export async function bootstrapAvatarStudio(params: {
    candidateId?: number;
    secureToken?: string;
}): Promise<StudioBootstrapResponse> {
    const response = await fetch(`${API_BASE}/api/avatar/bootstrap`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
        body: JSON.stringify({
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
        }),
    });

    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const detail = body?.detail;
        const msg =
            (typeof detail === 'object' ? detail?.message : detail) ||
            `Studio session bootstrap failed (HTTP ${response.status})`;
        const configured = typeof detail === 'object' ? Boolean(detail?.configured) : response.status !== 503;
        const missingKeys = typeof detail === 'object' && Array.isArray(detail?.missing_keys) ? detail.missing_keys : [];
        throw new ProviderUnavailableError(msg, response.status, configured, missingKeys);
    }

    return response.json();
}

export async function synthesizeTtsWithVisemes(text: string, signal?: AbortSignal): Promise<TtsVisemesResponse> {
    const response = await fetch(`${API_BASE}/api/interviews/tts-visemes`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
        body: JSON.stringify({ text }),
        signal,
    });

    if (!response.ok) {
        throw new Error(`TTS synthesis failed (HTTP ${response.status})`);
    }
    return response.json();
}

export async function createAvatarSession(params: {
    candidateId?: number;
    secureToken?: string;
    mode?: 'FULL' | 'LITE';
}): Promise<AvatarSessionResponse> {
    const response = await fetch(`${API_BASE}/api/avatar/session`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
        body: JSON.stringify({
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            mode: params.mode,
        }),
    });

    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const detail = body?.detail;
        const msg =
            (typeof detail === 'object' ? detail?.message : detail) ||
            `Avatar session failed (HTTP ${response.status})`;
        const configured = typeof detail === 'object' ? Boolean(detail?.configured) : response.status !== 503;
        const missingKeys = typeof detail === 'object' && Array.isArray(detail?.missing_keys) ? detail.missing_keys : [];
        throw new ProviderUnavailableError(msg, response.status, configured, missingKeys);
    }

    return response.json();
}

export async function endAvatarSession(
    params: { sessionId?: string | null; sessionToken?: string | null },
    useBeacon: boolean = false
): Promise<void> {
    const payload = JSON.stringify({
        session_id: params.sessionId || undefined,
        session_token: params.sessionToken || undefined,
    });
    const url = `${API_BASE}/api/avatar/end`;

    if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
        navigator.sendBeacon(url, blob);
        return;
    }

    await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
        body: payload,
        keepalive: true,
    }).catch(() => {});
}

export async function getDeepgramToken(): Promise<DeepgramTokenResponse> {
    const response = await fetch(`${API_BASE}/api/stt/deepgram-token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
    });

    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const detail = body?.detail;
        const msg =
            (typeof detail === 'object' ? detail?.message : detail) ||
            `Deepgram STT token failed (HTTP ${response.status})`;
        const configured = typeof detail === 'object' ? Boolean(detail?.configured) : response.status !== 503;
        const missingKeys = typeof detail === 'object' && Array.isArray(detail?.missing_keys) ? detail.missing_keys : [];
        throw new ProviderUnavailableError(msg, response.status, configured, missingKeys);
    }

    return response.json();
}

export async function streamAnanyaCompletion(
    params: {
        candidateId?: number;
        secureToken?: string;
        questionOrder?: number;
        answerText?: string;
        clarificationOnly?: boolean;
        codingCompleted?: boolean;
        codingSubmissionId?: number;
        messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    },
    handlers: {
        signal?: AbortSignal;
        onDelta?: (chunkText: string, accumulated: string) => void;
        onMeta?: (meta: AnanyaMetaPayload) => void;
    }
): Promise<{ spokenText: string; meta: AnanyaMetaPayload | null }> {
    const response = await fetch(`${API_BASE}/api/interview/chat/completions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'bypass-tunnel-reminder': 'true',
        },
        body: JSON.stringify({
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            question_order: params.questionOrder,
            answer_text: params.answerText,
            clarification_only: Boolean(params.clarificationOnly),
            coding_completed: Boolean(params.codingCompleted),
            coding_submission_id: params.codingSubmissionId,
            messages: params.messages || [],
            stream: true,
        }),
        signal: handlers.signal,
    });

    if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const detail = body?.detail;
        const msg =
            (typeof detail === 'object' ? detail?.message : detail) ||
            `AI completion failed (HTTP ${response.status})`;
        throw new Error(msg);
    }

    const reader = response.body?.getReader();
    if (!reader) {
        throw new Error('Streaming response body unavailable.');
    }

    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulated = '';
    let meta: AnanyaMetaPayload | null = null;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const dataStr = line.slice(5).trim();
            if (dataStr === '[DONE]') {
                return { spokenText: meta?.spoken_text || accumulated, meta };
            }
            const parsed = JSON.parse(dataStr);
            if (parsed?.error?.message) {
                throw new Error(parsed.error.message);
            }
            const deltaContent = parsed?.choices?.[0]?.delta?.content;
            if (typeof deltaContent === 'string' && deltaContent.length > 0) {
                accumulated += deltaContent;
                handlers.onDelta?.(deltaContent, accumulated);
            }
            if (parsed?.ashvance_meta) {
                meta = parsed.ashvance_meta as AnanyaMetaPayload;
                handlers.onMeta?.(meta);
            }
        }
    }

    return { spokenText: meta?.spoken_text || accumulated, meta };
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

    // ── Live Coding Round API Methods ──────────────────────────────────────────

    export async function startCodingRound(params: {
        candidateId?: number;
        secureToken?: string;
        problemId?: string;
        questionOrder?: number;
    }): Promise<CodingRoundBootstrap> {
        const response = await api.post<CodingRoundBootstrap>('/api/coding/start', {
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            problem_id: params.problemId,
            question_order: params.questionOrder,
        });
        return response.data;
    }

    export async function getCodingState(params: {
        candidateId?: number;
        secureToken?: string;
    }): Promise<{ enabled: boolean; active_round: CodingRoundBootstrap | null; submissions: CodeSubmitResponse[] }> {
        const response = await api.get('/api/coding/state', {
            params: {
                candidate_id: params.candidateId,
                secure_token: params.secureToken,
            },
        });
        return response.data;
    }

    export async function saveCodeDraft(params: {
        candidateId?: number;
        secureToken?: string;
        problemId: string;
        language: string;
        sourceCode: string;
    }): Promise<{ saved: boolean; locked: boolean; submission_id: number }> {
        const response = await api.post('/api/coding/draft', {
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            problem_id: params.problemId,
            language: params.language,
            source_code: params.sourceCode,
        });
        return response.data;
    }

    export async function runCodingCode(params: {
        candidateId?: number;
        secureToken?: string;
        problemId: string;
        language: string;
        sourceCode: string;
        stdin?: string;
        customInputMode?: boolean;
    }): Promise<CodeRunResponse> {
        const response = await api.post<CodeRunResponse>('/api/coding/run', {
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            problem_id: params.problemId,
            language: params.language,
            source_code: params.sourceCode,
            stdin: params.stdin ?? '',
            custom_input_mode: Boolean(params.customInputMode),
        });
        return response.data;
    }

    export async function submitCodingSolution(params: {
        candidateId?: number;
        secureToken?: string;
        problemId: string;
        language: string;
        sourceCode: string;
        idempotencyKey?: string;
    }): Promise<CodeSubmitResponse> {
        const response = await api.post<CodeSubmitResponse>('/api/coding/submit', {
            candidate_id: params.candidateId,
            secure_token: params.secureToken,
            problem_id: params.problemId,
            language: params.language,
            source_code: params.sourceCode,
            idempotency_key: params.idempotencyKey,
        });
        return response.data;
    }

    export default api;
