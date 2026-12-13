import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { sendSmtpEmail } from '@/lib/email';

function getRelaySecret(): string {
    const raw =
        process.env.EMAIL_RELAY_SECRET ||
        process.env.MAIL_PASSWORD ||
        process.env.SMTP_PASS ||
        process.env.SMTP_PASSWORD ||
        '';
    return raw.replace(/\s+/g, '');
}

function verifySignature(to: string, subject: string, sig: string): boolean {
    const secret = getRelaySecret();
    if (!sig || !secret) return false;
    const expected = crypto
        .createHmac('sha256', secret)
        .update(`${to}:${subject}`)
        .digest('hex');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const to = String(body?.to || '').trim();
        const subject = String(body?.subject || '').trim();
        const html = String(body?.html || '');
        const text = String(body?.text || '');
        const sig = String(body?.sig || '');
        const attachmentBase64 = body?.attachmentBase64 ? String(body.attachmentBase64) : '';
        const attachmentFilename = body?.attachmentFilename ? String(body.attachmentFilename) : '';

        if (!to || !subject || !html) {
            return NextResponse.json({ success: false, error: 'Missing required email fields.' }, { status: 400 });
        }

        if (!getRelaySecret()) {
            return NextResponse.json(
                {
                    success: false,
                    error: 'Email relay is not configured on the frontend server (set EMAIL_RELAY_SECRET or MAIL_PASSWORD in Vercel env).',
                },
                { status: 503 }
            );
        }

        if (!verifySignature(to, subject, sig)) {
            return NextResponse.json({ success: false, error: 'Unauthorized relay request (signature mismatch).' }, { status: 401 });
        }

        const attachment =
            attachmentBase64 && attachmentFilename
                ? { filename: attachmentFilename, contentBase64: attachmentBase64, mimeType: 'application/pdf' }
                : undefined;

        const result = await sendSmtpEmail(to, subject, html, text, attachment);
        if (!result.success) {
            return NextResponse.json(
                { success: false, error: result.error || 'SMTP relay delivery failed.' },
                { status: 502 }
            );
        }

        return NextResponse.json({
            success: true,
            provider_response: result.provider_response || 'SMTP relay accepted',
        });
    } catch (error: any) {
        return NextResponse.json(
            { success: false, error: error?.message || 'Email relay failure.' },
            { status: 500 }
        );
    }
}
