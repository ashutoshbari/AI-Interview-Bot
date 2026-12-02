import { NextResponse } from 'next/server';
import { resolveSessionFromRequest } from '@/lib/sessionCookie';

export async function POST(
    request: Request,
    { params }: { params: { id: string } }
) {
    try {
        const candidateId = Number(params.id);
        const { current_question, user_query } = await request.json();
        const { session } = resolveSessionFromRequest(request, { candidateId });
        const position = session?.candidate?.position || 'Software Engineer';

        const aiResponse = `Regarding your query "${user_query || 'your question'}": For "${(current_question || '').slice(0, 100)}..." — focus on explaining your architectural choices, trade-offs, and step-by-step reasoning as a ${position} professional. Use the STAR method: Situation, Task, Action, Result.`;

        return NextResponse.json({ ai_response: aiResponse });
    } catch {
        return NextResponse.json({ ai_response: 'Please elaborate on your architectural design and trade-offs.' });
    }
}
