import { NextResponse } from 'next/server';
import { saveSession } from '@/lib/store';
import { resolveSessionFromRequest, attachSessionCookies } from '@/lib/sessionCookie';

export async function POST(
    request: Request,
    { params }: { params: { token: string } }
) {
    try {
        const token = params.token;
        const { session } = resolveSessionFromRequest(request, { token });

        session.status = 'completed';
        session.candidate.status = 'completed';
        saveSession(session);

        const res = NextResponse.json({
            status: 'completed',
            message: 'Interview successfully finalized and submitted.',
        });
        return attachSessionCookies(res, session);
    } catch (e: any) {
        return NextResponse.json({ detail: e?.message || 'Failed to complete interview' }, { status: 500 });
    }
}
