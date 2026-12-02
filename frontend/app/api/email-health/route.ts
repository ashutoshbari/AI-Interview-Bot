import { NextResponse } from 'next/server';
import { checkSmtpHealth } from '@/lib/email';
import { isSmsConfigured } from '@/lib/sms';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const health = await checkSmtpHealth();
        const statusCode = health.status === 'ready' ? 200 : 503;
        return NextResponse.json(
            {
                ...health,
                sms: isSmsConfigured() ? 'configured' : 'not_configured',
            },
            { status: statusCode }
        );
    } catch (error: any) {
        return NextResponse.json(
            {
                service: 'email',
                smtp_connection: 'error',
                authentication: 'untested',
                sms: isSmsConfigured() ? 'configured' : 'not_configured',
                status: error?.message || 'Internal health check failure',
            },
            { status: 500 }
        );
    }
}
