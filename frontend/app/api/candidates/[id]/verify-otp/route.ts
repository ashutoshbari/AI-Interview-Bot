import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';
import { handleVerifyOtp } from '@/lib/otpHandler';

export async function POST(
    request: Request,
    { params }: { params: { id: string } }
) {
    try {
        const candidateId = Number(params.id);
        const { session, otpRecord } = resolveSessionFromRequest(request, { candidateId });

        if (!session) {
            return NextResponse.json({ detail: 'Candidate session not found' }, { status: 404 });
        }

        return await handleVerifyOtp(request, session, otpRecord, false);
    } catch (e: any) {
        return NextResponse.json({ detail: e?.message || 'Verification failed' }, { status: 500 });
    }
}
