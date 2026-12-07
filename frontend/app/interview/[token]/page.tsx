'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import LiveAvatarStage from '@/components/LiveAvatarStage';
import LoadingState from '@/components/LoadingState';
import {
    type CandidateTokenInfo,
    finishInterviewByToken,
    getCandidateByToken,
    recordWarning,
    sendOTPByToken,
    verifyOTPByToken,
} from '@/lib/api';

export default function TokenInterviewPage() {
    const router = useRouter();
    const params = useParams();
    const token = (params?.token as string) || '';

    const [candidateInfo, setCandidateInfo] = useState<CandidateTokenInfo | null>(null);
    const [tokenStatus, setTokenStatus] = useState<
        'checking' | 'valid' | 'invalid' | 'expired' | 'completed' | 'otp_required'
    >('checking');
    const [errorMessage, setErrorMessage] = useState('');
    const [cheatWarning, setCheatWarning] = useState('');
    const [completing, setCompleting] = useState(false);

    // OTP verification state
    const [otpDigits, setOtpDigits] = useState<string[]>(Array(6).fill(''));
    const [otpError, setOtpError] = useState('');
    const [otpStatusMsg, setOtpStatusMsg] = useState('');
    const [otpCooldown, setOtpCooldown] = useState(0);
    const [otpLoading, setOtpLoading] = useState(false);
    const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
    const otpAutoSentRef = useRef(false);

    useEffect(() => {
        if (!token) {
            setTokenStatus('invalid');
            setErrorMessage('No interview token specified in the URL.');
            return;
        }

        const validateToken = async () => {
            setTokenStatus('checking');
            try {
                const info = await getCandidateByToken(token);
                setCandidateInfo(info);

                if (info.is_completed || info.status === 'COMPLETED') {
                    setTokenStatus('completed');
                } else if (!info.is_verified) {
                    setTokenStatus('otp_required');
                    if (!otpAutoSentRef.current) {
                        otpAutoSentRef.current = true;
                        sendOTPByToken(token, info.email, info.name)
                            .then((res) => {
                                setOtpStatusMsg(
                                    res?.message || 'Verification code sent to your email.'
                                );
                                setOtpCooldown(60);
                            })
                            .catch((otpErr: { response?: { status?: number; data?: { detail?: string } } }) => {
                                if (otpErr?.response?.status === 429) {
                                    setOtpCooldown(60);
                                    setOtpStatusMsg(
                                        'A verification code was recently sent. Please check your inbox.'
                                    );
                                } else {
                                    setOtpError(
                                        otpErr?.response?.data?.detail ||
                                            'Could not send verification code. Click Resend to try again.'
                                    );
                                }
                            });
                    }
                } else {
                    setTokenStatus('valid');
                }
            } catch (err: unknown) {
                const axiosErr = err as { response?: { status?: number; data?: { detail?: string } } };
                if (axiosErr?.response?.status === 410) {
                    setTokenStatus('expired');
                    setErrorMessage(
                        axiosErr?.response?.data?.detail || 'This interview link has expired.'
                    );
                } else {
                    setTokenStatus('invalid');
                    setErrorMessage(
                        axiosErr?.response?.data?.detail || 'This interview link is no longer valid.'
                    );
                }
            }
        };

        void validateToken();
    }, [token]);

    useEffect(() => {
        if (otpCooldown <= 0) return;
        const t = setTimeout(() => setOtpCooldown((c) => c - 1), 1000);
        return () => clearTimeout(t);
    }, [otpCooldown]);

    useEffect(() => {
        if (tokenStatus !== 'valid' || !candidateInfo?.candidate_id || completing) return;
        const onVisibilityChange = async () => {
            if (document.hidden && !completing) {
                setCheatWarning('Focus notice: Tab switching during an interview is logged.');
                try {
                    await recordWarning(candidateInfo.candidate_id, 'tab_switch');
                } catch {
                    // Non-blocking warning telemetry
                }
                setTimeout(() => setCheatWarning(''), 5000);
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, [tokenStatus, candidateInfo?.candidate_id, completing]);

    const verifyOtpCode = async (code: string) => {
        if (otpLoading || code.length !== 6) return;
        setOtpLoading(true);
        setOtpError('');
        try {
            await verifyOTPByToken(token, code);
            setTokenStatus('valid');
        } catch (err: unknown) {
            const axiosErr = err as { response?: { data?: { detail?: string } } };
            setOtpError(axiosErr?.response?.data?.detail || 'Invalid verification code.');
            setOtpDigits(Array(6).fill(''));
            otpInputRefs.current[0]?.focus();
        } finally {
            setOtpLoading(false);
        }
    };

    const handleOtpChange = (index: number, val: string) => {
        const clean = val.replace(/\D/g, '');
        const newOtp = [...otpDigits];

        if (clean.length > 1) {
            const digits = clean.slice(0, 6).split('');
            for (let i = 0; i < 6; i++) newOtp[i] = digits[i] || '';
            setOtpDigits(newOtp);
            if (digits.length === 6) void verifyOtpCode(digits.join(''));
            return;
        }

        newOtp[index] = clean;
        setOtpDigits(newOtp);
        setOtpError('');

        if (clean && index < 5) otpInputRefs.current[index + 1]?.focus();
        if (clean && index === 5 && newOtp.join('').length === 6) {
            void verifyOtpCode(newOtp.join(''));
        }
    };

    const handleResendTokenOtp = async () => {
        if (otpCooldown > 0 || otpLoading) return;
        setOtpError('');
        try {
            const res = await sendOTPByToken(token, candidateInfo?.email, candidateInfo?.name);
            setOtpStatusMsg(res?.message || 'A fresh 6-digit verification code has been sent.');
            setOtpCooldown(60);
        } catch (err: unknown) {
            const axiosErr = err as { response?: { data?: { detail?: string } } };
            setOtpError(
                axiosErr?.response?.data?.detail || 'Failed to send verification code. Please try again.'
            );
        }
    };

    const handleInterviewComplete = useCallback(() => {
        setCompleting(true);
        router.push(`/report/${token}`);
    }, [router, token]);

    const handleFinishEarly = useCallback(async () => {
        await finishInterviewByToken(token);
    }, [token]);

    if (tokenStatus === 'checking') {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4">
                <LoadingState
                    title="Verifying Interview Link"
                    messages={[
                        'Resolving secure interview invitation...',
                        'Checking access permissions...',
                        'Preparing interview studio...',
                    ]}
                />
            </div>
        );
    }

    if (tokenStatus === 'invalid' || tokenStatus === 'expired') {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4">
                <div className="glass-card max-w-md w-full p-8 text-center space-y-6 border border-red-500/30">
                    <h2 className="text-2xl font-black text-[var(--text-primary)]">
                        {tokenStatus === 'expired' ? 'Interview Link Expired' : 'Invalid Interview Link'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {errorMessage || 'This invitation is no longer active. Please contact your recruiter.'}
                    </p>
                    <button
                        type="button"
                        onClick={() => router.push('/')}
                        className="btn-primary w-full py-3.5 text-xs font-bold"
                    >
                        Return to Homepage
                    </button>
                </div>
            </div>
        );
    }

    if (tokenStatus === 'completed') {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4">
                <div className="glass-card max-w-md w-full p-8 text-center space-y-6 border border-emerald-500/30">
                    <h2 className="text-2xl font-black text-[var(--text-primary)]">
                        Interview Already Completed
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        This interview has already been submitted. Review your official ASHVANCE TECH scorecard below.
                    </p>
                    <button
                        type="button"
                        onClick={() => router.push(`/report/${token}`)}
                        className="btn-primary w-full py-3.5 text-xs font-bold"
                    >
                        View Assessment Scorecard
                    </button>
                </div>
            </div>
        );
    }

    if (tokenStatus === 'otp_required') {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4 py-8">
                <div className="glass-card max-w-md w-full p-8 space-y-6 border border-[var(--border)] text-center">
                    <div className="bg-white p-1.5 rounded-xl shadow-sm border border-slate-200 inline-block">
                        <Image
                            src="/ashvance_logo.png"
                            alt="ASHVANCE TECH"
                            width={100}
                            height={30}
                            className="object-contain h-7 w-auto"
                        />
                    </div>

                    <div className="space-y-1">
                        <h2 className="text-2xl font-black text-[var(--text-primary)]">
                            Verify Your Identity
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)]">
                            Welcome, <strong className="text-[var(--text-primary)]">{candidateInfo?.name}</strong>. Enter your 6-digit OTP to unlock the interview.
                        </p>
                    </div>

                    {otpError && (
                        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-red-500 text-xs font-medium">
                            {otpError}
                        </div>
                    )}

                    {otpStatusMsg && !otpError && (
                        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-emerald-500 text-xs font-medium">
                            {otpStatusMsg}
                        </div>
                    )}

                    <div className="flex justify-center gap-2">
                        {otpDigits.map((digit, i) => (
                            <input
                                key={i}
                                ref={(el) => {
                                    otpInputRefs.current[i] = el;
                                }}
                                type="text"
                                inputMode="numeric"
                                maxLength={1}
                                value={digit}
                                onChange={(e) => handleOtpChange(i, e.target.value)}
                                className="w-11 h-14 text-center font-mono font-bold text-2xl rounded-xl bg-[var(--surface-secondary)] border border-[var(--border)] focus:border-[var(--primary)] focus:outline-none"
                            />
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={() => void verifyOtpCode(otpDigits.join(''))}
                        disabled={otpLoading || otpDigits.join('').length !== 6}
                        className="btn-primary w-full py-3.5 text-xs font-bold"
                    >
                        {otpLoading ? 'Verifying...' : 'Verify & Continue'}
                    </button>

                    <button
                        type="button"
                        onClick={handleResendTokenOtp}
                        disabled={otpCooldown > 0 || otpLoading}
                        className={`text-xs block mx-auto font-medium ${
                            otpCooldown > 0
                                ? 'text-[var(--text-muted)] cursor-not-allowed'
                                : 'text-[var(--secondary)] hover:underline'
                        }`}
                    >
                        {otpCooldown > 0 ? `Resend Code in ${otpCooldown}s` : 'Resend Verification Code'}
                    </button>
                </div>
            </div>
        );
    }

    if (completing) {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4">
                <LoadingState
                    title="Compiling ASHVANCE TECH Scorecard"
                    messages={[
                        'Finalizing technical evaluation...',
                        'Generating executive performance report...',
                    ]}
                />
            </div>
        );
    }

    return (
        <main className="min-h-[85vh] flex flex-col items-center justify-center py-4 sm:py-8">
            {cheatWarning && (
                <div className="mb-3 px-4 py-2 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-xs font-medium">
                    {cheatWarning}
                </div>
            )}
            <LiveAvatarStage
                candidateId={candidateInfo?.candidate_id}
                secureToken={token}
                candidateName={candidateInfo?.name || 'Candidate'}
                position={candidateInfo?.position || 'Software Engineer'}
                initialStage={candidateInfo?.current_stage || 'greeting'}
                onInterviewComplete={handleInterviewComplete}
                onFinishEarly={handleFinishEarly}
            />
        </main>
    );
}
