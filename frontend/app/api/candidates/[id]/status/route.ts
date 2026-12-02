import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';

export const dynamic = 'force-dynamic';

export async function GET(
    request: Request,
    { params }: { params: { id: string } }
) {
    const candidateId = Number(params.id);
    const { session } = resolveSessionFromRequest(request, { candidateId });

    if (!session) {
        return NextResponse.json({ detail: 'Candidate not found' }, { status: 404 });
    }

    return NextResponse.json({
        status: session.candidate.status,
        name: session.candidate.name,
        is_verified: session.candidate.isVerified,
    });
}
