import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';
import { handleSendOtp } from '@/lib/otpHandler';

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

        return await handleSendOtp(request, session, otpRecord);
    } catch (error: any) {
        console.error('API send-otp error:', error);
        return NextResponse.json(
            { detail: 'Unable to send the verification email right now.', success: false, otp_sent: false },
            { status: 500 }
        );
    }
}
