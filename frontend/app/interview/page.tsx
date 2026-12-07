'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import LiveAvatarStage from '@/components/LiveAvatarStage';
import LoadingState from '@/components/LoadingState';
import {
    finishInterview,
    getCandidateStatus,
    recordWarning,
} from '@/lib/api';

function InterviewContent() {
    const router = useRouter();
    const params = useSearchParams();
    const candidateId = Number(params.get('candidateId'));
    const initialName = decodeURIComponent(params.get('name') || 'Candidate');

    const [candidateName, setCandidateName] = useState(initialName);
    const [checking, setChecking] = useState(true);
    const [error, setError] = useState('');
    const [cheatWarning, setCheatWarning] = useState('');
    const [completing, setCompleting] = useState(false);

    useEffect(() => {
        if (!candidateId || Number.isNaN(candidateId)) {
            setError('Missing interview candidate ID. Please register first.');
            setChecking(false);
            return;
        }

        let active = true;
        getCandidateStatus(candidateId)
            .then((info) => {
                if (!active) return;
                if (info?.name) setCandidateName(info.name);
                if (info?.status === 'COMPLETED') {
                    router.replace(
                        `/report?candidateId=${candidateId}&name=${encodeURIComponent(
                            info.name || initialName
                        )}`
                    );
                    return;
                }
                setChecking(false);
            })
            .catch(() => {
                if (!active) return;
                setError('Unable to locate this candidate interview session.');
                setChecking(false);
            });

        return () => {
            active = false;
        };
    }, [candidateId, initialName, router]);

    // Anti-cheat tab switch tracking
    useEffect(() => {
        if (!candidateId || Number.isNaN(candidateId) || completing) return;
        const onVisibilityChange = async () => {
            if (document.hidden && !completing) {
                setCheatWarning('Focus notice: Tab switching during an interview is logged.');
                try {
                    await recordWarning(candidateId, 'tab_switch');
                } catch {
                    // Non-blocking warning telemetry
                }
                setTimeout(() => setCheatWarning(''), 5000);
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, [candidateId, completing]);

    const handleInterviewComplete = useCallback(() => {
        setCompleting(true);
        router.push(
            `/report?candidateId=${candidateId}&name=${encodeURIComponent(candidateName)}`
        );
    }, [candidateId, candidateName, router]);

    const handleFinishEarly = useCallback(async () => {
        if (!candidateId || Number.isNaN(candidateId)) return;
        await finishInterview(candidateId);
    }, [candidateId]);

    if (checking) {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4">
                <LoadingState
                    title="Preparing Interview Room"
                    messages={[
                        'Loading your ASHVANCE TECH profile...',
                        'Preparing Ananya Sharma interview studio...',
                    ]}
                />
            </div>
        );
    }

    if (error) {
        return (
            <div className="min-h-[75vh] flex items-center justify-center px-4">
                <div className="glass-card max-w-md w-full p-8 text-center space-y-5 border border-[var(--border)]">
                    <h2 className="text-xl font-bold text-[var(--text-primary)]">
                        Interview Session Unavailable
                    </h2>
                    <p className="text-sm text-[var(--text-secondary)]">{error}</p>
                    <button
                        type="button"
                        onClick={() => router.push('/')}
                        className="btn-primary w-full py-3 text-sm font-semibold"
                    >
                        Return to Registration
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
                        'Saving your technical responses...',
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
                candidateId={candidateId}
                candidateName={candidateName}
                onInterviewComplete={handleInterviewComplete}
                onFinishEarly={handleFinishEarly}
            />
        </main>
    );
}

export default function InterviewPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-[75vh] flex items-center justify-center">
                    <div className="w-8 h-8 rounded-full border-2 border-[var(--secondary)] border-t-transparent animate-spin" />
                </div>
            }
        >
            <InterviewContent />
        </Suspense>
    );
}
