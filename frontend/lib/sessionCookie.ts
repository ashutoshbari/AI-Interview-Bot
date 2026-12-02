import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
    SessionData,
    Candidate,
    AnswerItem,
    createDefaultQuestions,
    getSession,
    getSessionByToken,
    saveSession,
} from '@/lib/store';

const SESSION_COOKIE = 'ashvance_session';
const OTP_COOKIE = 'ashvance_otp';
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface OtpCookieRecord {
    candidateId: number;
    token?: string;
    email: string;
    mobile?: string;
    otpHash: string;
    expiresAt: number;
    lastOtpSentAt: number;
    otpAttempts: number;
}

interface CompactSessionPayload {
    candidate: Candidate;
    answers: AnswerItem[];
    status: string;
    warnings?: {
        tabSwitchCount: number;
        copyPasteCount: number;
    };
}

function getSigningSecret(): string {
    return (
        process.env.SESSION_SECRET ||
        process.env.MAIL_PASSWORD ||
        process.env.GEMINI_API_KEY ||
        'ashvance-tech-smart-interview-ai-session-key'
    );
}

export function hashOtp(candidateId: number, otpCode: string): string {
    return crypto
        .createHmac('sha256', getSigningSecret())
        .update(`${candidateId}:${otpCode.trim()}`)
        .digest('hex');
}

function signPayload(data: unknown): string {
    const json = JSON.stringify(data);
    const b64 = Buffer.from(json, 'utf8').toString('base64url');
    const sig = crypto
        .createHmac('sha256', getSigningSecret())
        .update(b64)
        .digest('base64url');
    return `${b64}.${sig}`;
}

function verifyPayload<T>(token: string | undefined): T | null {
    if (!token || !token.includes('.')) return null;
    const [b64, sig] = token.split('.', 2);
    if (!b64 || !sig) return null;

    const expected = crypto
        .createHmac('sha256', getSigningSecret())
        .update(b64)
        .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const json = Buffer.from(b64, 'base64url').toString('utf8');
        return JSON.parse(json) as T;
    } catch {
        return null;
    }
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const k = part.slice(0, idx).trim();
        const v = decodeURIComponent(part.slice(idx + 1).trim());
        if (k) out[k] = v;
    }
    return out;
}

export function readOtpCookie(request: Request): OtpCookieRecord | null {
    const cookies = parseCookies(request.headers.get('cookie'));
    return verifyPayload<OtpCookieRecord>(cookies[OTP_COOKIE]);
}

export function createOtpCookieRecord(
    session: SessionData,
    otpCode: string,
    now: number = Date.now()
): OtpCookieRecord {
    return {
        candidateId: session.candidate.id,
        token: session.candidate.secure_token,
        email: session.candidate.email,
        mobile: session.candidate.mobile,
        otpHash: hashOtp(session.candidate.id, otpCode),
        expiresAt: now + OTP_TTL_MS,
        lastOtpSentAt: now,
        otpAttempts: 0,
    };
}

export function resolveSessionFromRequest(
    request: Request,
    opts: { candidateId?: number; token?: string }
): { session: SessionData; otpRecord: OtpCookieRecord | null } {
    const cookies = parseCookies(request.headers.get('cookie'));
    const sessionPayload = verifyPayload<CompactSessionPayload>(cookies[SESSION_COOKIE]);
    const otpRecord = verifyPayload<OtpCookieRecord>(cookies[OTP_COOKIE]);

    const matchesCandidate =
        sessionPayload &&
        ((opts.candidateId !== undefined && sessionPayload.candidate.id === opts.candidateId) ||
            (opts.token !== undefined && sessionPayload.candidate.secure_token === opts.token));

    if (matchesCandidate && sessionPayload) {
        const hydrated: SessionData = {
            candidate: sessionPayload.candidate,
            otpCode: '',
            questions: createDefaultQuestions(
                sessionPayload.candidate.name,
                sessionPayload.candidate.position
            ),
            answers: sessionPayload.answers || [],
            currentQuestionIndex: (sessionPayload.answers || []).length,
            status: sessionPayload.status || sessionPayload.candidate.status,
            warnings: sessionPayload.warnings || { tabSwitchCount: 0, copyPasteCount: 0 },
        };

        // Merge any in-memory OTP state from same serverless instance
        const existing = opts.token
            ? getSessionByToken(opts.token)
            : getSession(opts.candidateId || sessionPayload.candidate.id);

        if (existing && existing.candidate.id === hydrated.candidate.id) {
            hydrated.otpCode = existing.otpCode;
            hydrated.otpExpiresAt = existing.otpExpiresAt;
            hydrated.lastOtpSentAt = existing.lastOtpSentAt;
            hydrated.otpAttempts = existing.otpAttempts;
            if ((existing.answers?.length || 0) > hydrated.answers.length) {
                hydrated.answers = existing.answers;
                hydrated.currentQuestionIndex = existing.answers.length;
            }
            if (existing.candidate.isVerified) {
                hydrated.candidate.isVerified = true;
                hydrated.candidate.status = existing.candidate.status;
                hydrated.status = existing.status;
            }
        }

        if (otpRecord && otpRecord.candidateId === hydrated.candidate.id) {
            hydrated.lastOtpSentAt = Math.max(hydrated.lastOtpSentAt || 0, otpRecord.lastOtpSentAt || 0);
            hydrated.otpAttempts = Math.max(hydrated.otpAttempts || 0, otpRecord.otpAttempts || 0);
            hydrated.otpExpiresAt = otpRecord.expiresAt;
        }

        saveSession(hydrated);
        return { session: hydrated, otpRecord };
    }

    // No matching cookie session — try in-memory store (same serverless instance)
    const inMemory = opts.token
        ? getSessionByToken(opts.token)
        : getSession(opts.candidateId!);

    if (inMemory) {
        // Merge OTP cookie data into in-memory session
        if (otpRecord && (otpRecord.candidateId === inMemory.candidate.id || (opts.token && otpRecord.token === opts.token))) {
            if (otpRecord.email) inMemory.candidate.email = otpRecord.email;
            if (otpRecord.mobile) inMemory.candidate.mobile = otpRecord.mobile;
            inMemory.lastOtpSentAt = Math.max(inMemory.lastOtpSentAt || 0, otpRecord.lastOtpSentAt || 0);
            inMemory.otpAttempts = Math.max(inMemory.otpAttempts || 0, otpRecord.otpAttempts || 0);
            inMemory.otpExpiresAt = otpRecord.expiresAt;
        }
        return { session: inMemory, otpRecord };
    }

    // Session completely missing — reconstruct from OTP cookie if available
    if (otpRecord && (opts.token ? otpRecord.token === opts.token : otpRecord.candidateId === opts.candidateId)) {
        const id = otpRecord.candidateId;
        const ghost: SessionData = {
            candidate: {
                id,
                secure_token: otpRecord.token,
                name: 'Candidate',
                mobile: otpRecord.mobile || '',
                email: otpRecord.email || '',
                position: 'Software Engineer',
                isVerified: false,
                status: 'registered',
                createdAt: new Date().toISOString(),
            },
            otpCode: '',
            otpExpiresAt: otpRecord.expiresAt,
            lastOtpSentAt: otpRecord.lastOtpSentAt,
            otpAttempts: otpRecord.otpAttempts,
            questions: createDefaultQuestions('Candidate', 'Software Engineer'),
            answers: [],
            currentQuestionIndex: 0,
            status: 'registered',
            warnings: { tabSwitchCount: 0, copyPasteCount: 0 },
        };
        saveSession(ghost);
        return { session: ghost, otpRecord };
    }

    // Completely unknown session — return null so callers can return 404
    return { session: null as unknown as SessionData, otpRecord };
}

export function attachSessionCookies(
    response: NextResponse,
    session: SessionData,
    otpRecord?: OtpCookieRecord | null
): NextResponse {
    const isProd = process.env.NODE_ENV === 'production';
    const compact: CompactSessionPayload = {
        candidate: session.candidate,
        answers: session.answers || [],
        status: session.status,
        warnings: session.warnings,
    };

    response.cookies.set(SESSION_COOKIE, signPayload(compact), {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        path: '/',
        maxAge: 60 * 60 * 24, // 24 hours
    });

    if (otpRecord === null) {
        response.cookies.set(OTP_COOKIE, '', {
            httpOnly: true,
            sameSite: 'lax',
            secure: isProd,
            path: '/',
            maxAge: 0,
        });
    } else if (otpRecord !== undefined) {
        response.cookies.set(OTP_COOKIE, signPayload(otpRecord), {
            httpOnly: true,
            sameSite: 'lax',
            secure: isProd,
            path: '/',
            maxAge: 60 * 15, // 15 minutes
        });
    }

    return response;
}
