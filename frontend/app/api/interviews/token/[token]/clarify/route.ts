import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';

export async function POST(
    request: Request,
    { params }: { params: { token: string } }
) {
    try {
        const token = params.token;
        const body = await request.json();
        const currentQuestion: string = body.current_question || '';
        const userQuery: string = body.user_query || '';
        const { session } = resolveSessionFromRequest(request, { token });
        const position = session?.candidate?.position || 'Software Engineer';

        const aiResponse = `Regarding your query "${userQuery}": For "${currentQuestion.slice(0, 80)}..." — focus on real-world engineering architecture, technical trade-offs, and your hands-on implementation experience as a ${position}. Structure your explanation clearly with context, action, and results.`;

        return NextResponse.json({ ai_response: aiResponse });
    } catch (e: any) {
        return NextResponse.json({ detail: e?.message || 'Clarification failed' }, { status: 500 });
    }
}
