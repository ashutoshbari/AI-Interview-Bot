import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';
import { handleVerifyOtp } from '@/lib/otpHandler';

export async function POST(
    request: Request,
    { params }: { params: { token: string } }
) {
    try {
        const token = params.token;
        if (!token) {
            return NextResponse.json({ detail: 'Token required' }, { status: 400 });
        }

        const { session, otpRecord } = resolveSessionFromRequest(request, { token });
        return await handleVerifyOtp(request, session, otpRecord, true);
    } catch (e: any) {
        return NextResponse.json({ detail: e?.message || 'Verification failed' }, { status: 500 });
    }
}
