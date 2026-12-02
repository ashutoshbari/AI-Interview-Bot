import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';
import { handleSendOtp } from '@/lib/otpHandler';

export async function POST(
    request: Request,
    { params }: { params: { token: string } }
) {
    try {
        const token = params.token;
        const { session, otpRecord } = resolveSessionFromRequest(request, { token });

        if (!session) {
            return NextResponse.json({ detail: 'Token session not found' }, { status: 404 });
        }

        return await handleSendOtp(request, session, otpRecord);
    } catch (error: any) {
        return NextResponse.json(
            { detail: 'Unable to send the verification email right now.', success: false, otp_sent: false },
            { status: 500 }
        );
    }
}
