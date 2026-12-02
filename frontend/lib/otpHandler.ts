import { NextResponse } from 'next/server';
import { SessionData, generateOtpCode, saveSession } from '@/lib/store';
import { sendOtpEmail } from '@/lib/email';
import { sendOtpSms, normalizeMobileNumber } from '@/lib/sms';
import {
    OtpCookieRecord,
    attachSessionCookies,
    createOtpCookieRecord,
    hashOtp,
} from '@/lib/sessionCookie';

const OTP_COOLDOWN_MS = 30 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

export async function handleSendOtp(
    request: Request,
    session: SessionData,
    existingOtpRecord: OtpCookieRecord | null
): Promise<NextResponse> {
    let bodyData: any = {};
    try {
        bodyData = await request.json();
    } catch {}

    const url = new URL(request.url);
    const emailFromQuery = url.searchParams.get('email');
    const nameFromQuery = url.searchParams.get('name');
    const mobileFromQuery = url.searchParams.get('mobile');

    const targetEmail = (bodyData.email || emailFromQuery || session.candidate.email || '').trim().toLowerCase();
    const targetName = (bodyData.name || nameFromQuery || session.candidate.name || 'Candidate').trim();
    const targetMobile = normalizeMobileNumber(bodyData.mobile || mobileFromQuery || session.candidate.mobile || '');

    if (targetEmail && targetEmail.includes('@')) {
        session.candidate.email = targetEmail;
    }
    if (targetName) {
        session.candidate.name = targetName;
    }
    if (targetMobile) {
        session.candidate.mobile = targetMobile;
    }

    const now = Date.now();
    const lastSent = Math.max(session.lastOtpSentAt || 0, existingOtpRecord?.lastOtpSentAt || 0);
    if (lastSent && now - lastSent < OTP_COOLDOWN_MS) {
        const remaining = Math.ceil((OTP_COOLDOWN_MS - (now - lastSent)) / 1000);
        return NextResponse.json(
            { detail: `Too many OTP requests. Please wait ${remaining} seconds before requesting another code.` },
            { status: 429 }
        );
    }

    const freshOtp = generateOtpCode();
    session.otpCode = freshOtp;
    session.otpExpiresAt = now + OTP_TTL_MS;
    session.lastOtpSentAt = now;
    session.otpAttempts = 0;
    saveSession(session);

    const channelsSent: string[] = [];
    let emailError: string | undefined;
    let smsStatus: 'sent' | 'not_configured' | 'failed' = 'not_configured';
    let smsError: string | undefined;

    if (session.candidate.email) {
        const emailResult = await sendOtpEmail(session.candidate.email, session.candidate.name, freshOtp);
        if (emailResult.success) {
            channelsSent.push('email');
        } else {
            emailError = emailResult.error;
        }
    }

    if (session.candidate.mobile) {
        const smsResult = await sendOtpSms(session.candidate.mobile, freshOtp);
        smsStatus = smsResult.status;
        smsError = smsResult.error;
        if (smsResult.success) {
            channelsSent.push('sms');
        }
    }

    if (channelsSent.length === 0) {
        return NextResponse.json(
            {
                detail: emailError || smsError || 'We could not send your verification code. Please check your email and try again.',
                success: false,
                otp_sent: false,
                channels: [],
                sms_status: smsStatus,
            },
            { status: 502 }
        );
    }

    const otpRecord = createOtpCookieRecord(session, freshOtp, now);
    const channelSummary = channelsSent.includes('email') && channelsSent.includes('sms')
        ? `${session.candidate.email} and ${session.candidate.mobile}`
        : channelsSent.includes('email')
        ? session.candidate.email
        : session.candidate.mobile;

    const res = NextResponse.json({
        success: true,
        otp_sent: true,
        message: `Verification code sent to ${channelSummary}`,
        channels: channelsSent,
        sms_status: smsStatus,
    });

    return attachSessionCookies(res, session, otpRecord);
}

export async function handleVerifyOtp(
    request: Request,
    session: SessionData,
    existingOtpRecord: OtpCookieRecord | null,
    includeCandidateId: boolean = false
): Promise<NextResponse> {
    const body = await request.json();
    const cleanedCode = String(body?.otp_code || '').trim();

    if (session.candidate.isVerified) {
        const res = NextResponse.json({
            verified: true,
            message: 'Identity verified successfully',
            ...(includeCandidateId ? { candidate_id: session.candidate.id } : {}),
        });
        return attachSessionCookies(res, session, null);
    }

    if (!/^\d{6}$/.test(cleanedCode)) {
        return NextResponse.json(
            { verified: false, detail: 'Verification code must be exactly 6 numeric digits.' },
            { status: 400 }
        );
    }

    const activeAttempts = Math.max(session.otpAttempts || 0, existingOtpRecord?.otpAttempts || 0);
    if (activeAttempts >= MAX_OTP_ATTEMPTS) {
        return NextResponse.json(
            { verified: false, detail: 'Maximum verification attempts exceeded. Please request a new verification code.' },
            { status: 429 }
        );
    }

    const expiresAt = existingOtpRecord?.expiresAt || session.otpExpiresAt || 0;
    if (expiresAt && Date.now() > expiresAt) {
        return NextResponse.json(
            { verified: false, detail: 'This OTP has expired. Please click Resend Code to get a fresh PIN.' },
            { status: 400 }
        );
    }

    const hasInMemoryOtp = Boolean(session.otpCode);
    const hasCookieOtp = Boolean(existingOtpRecord?.otpHash);
    if (!hasInMemoryOtp && !hasCookieOtp) {
        return NextResponse.json(
            { verified: false, detail: 'No active verification code found. Please request a new OTP.' },
            { status: 400 }
        );
    }

    const matchesMemory = hasInMemoryOtp && cleanedCode === session.otpCode;
    const matchesCookie =
        hasCookieOtp &&
        existingOtpRecord!.otpHash === hashOtp(existingOtpRecord!.candidateId, cleanedCode);

    if (matchesMemory || matchesCookie) {
        session.candidate.isVerified = true;
        session.candidate.status = 'verified';
        session.status = 'verified';
        session.otpCode = '';
        session.otpExpiresAt = undefined;
        session.otpAttempts = 0;
        saveSession(session);

        const res = NextResponse.json({
            verified: true,
            message: 'Identity verified successfully',
            ...(includeCandidateId ? { candidate_id: session.candidate.id } : {}),
        });
        return attachSessionCookies(res, session, null);
    }

    const nextAttempts = activeAttempts + 1;
    session.otpAttempts = nextAttempts;
    saveSession(session);

    const updatedOtpCookie = existingOtpRecord
        ? { ...existingOtpRecord, otpAttempts: nextAttempts }
        : undefined;

    const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
    const errRes = NextResponse.json(
        {
            verified: false,
            detail: `Invalid verification code. ${remaining > 0 ? `${remaining} attempts remaining.` : 'Please request a new code.'}`,
        },
        { status: 400 }
    );
    return attachSessionCookies(errRes, session, updatedOtpCookie);
}
