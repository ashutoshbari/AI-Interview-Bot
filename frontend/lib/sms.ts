export interface SmsResult {
    success: boolean;
    status: 'sent' | 'not_configured' | 'failed';
    sid?: string;
    error?: string;
}

function getTwilioConfig() {
    const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
    const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
    const fromNumber = (process.env.TWILIO_FROM_NUMBER || '').trim();
    return { accountSid, authToken, fromNumber };
}

export function isSmsConfigured(): boolean {
    const { accountSid, authToken, fromNumber } = getTwilioConfig();
    if (!accountSid || !authToken || !fromNumber) return false;
    const placeholders = ['your_twilio', 'your_', 'placeholder', 'example'];
    return ![accountSid, authToken, fromNumber].some((v) =>
        placeholders.some((p) => v.toLowerCase().includes(p))
    );
}

/**
 * Normalize Indian or E.164 mobile number before passing to Twilio.
 */
export function normalizeMobileNumber(rawMobile: string): string {
    const cleaned = (rawMobile || '').trim().replace(/[\s\-()]/g, '');
    if (!cleaned) return '';
    if (cleaned.startsWith('+')) return cleaned;
    if (/^[6-9]\d{9}$/.test(cleaned)) return `+91${cleaned}`;
    if (/^91[6-9]\d{9}$/.test(cleaned)) return `+${cleaned}`;
    return cleaned;
}

/**
 * Send OTP SMS using Twilio REST API (zero external npm dependencies).
 * Returns status 'not_configured' when Twilio credentials are absent.
 */
export async function sendOtpSms(mobile: string, otpCode: string): Promise<SmsResult> {
    const normalized = normalizeMobileNumber(mobile);
    if (!normalized) {
        return { success: false, status: 'failed', error: 'Mobile number is missing.' };
    }

    if (!isSmsConfigured()) {
        console.warn(`[OTP_SMS] Twilio credentials not configured. Skipping SMS for ${normalized}.`);
        return {
            success: false,
            status: 'not_configured',
            error: 'Twilio SMS gateway is not configured.',
        };
    }

    const { accountSid, authToken, fromNumber } = getTwilioConfig();
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
    const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

    const bodyParams = new URLSearchParams({
        To: normalized,
        From: fromNumber,
        Body: `ASHVANCE TECH verification code: ${otpCode}. Valid for 10 minutes for Smart Interview AI.`,
    });

    try {
        const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${authHeader}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: bodyParams.toString(),
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
            const errMsg = data?.message || `Twilio API error (${resp.status})`;
            console.error(`[OTP_SMS] Failed to send SMS to ${normalized}: ${errMsg}`);
            return { success: false, status: 'failed', error: errMsg };
        }

        console.log(`[OTP_SMS] SMS sent to ${normalized}, SID=${data?.sid}`);
        return { success: true, status: 'sent', sid: data?.sid };
    } catch (err: any) {
        console.error(`[OTP_SMS] Network error sending SMS: ${err?.message || err}`);
        return {
            success: false,
            status: 'failed',
            error: err?.message || 'Network error contacting SMS provider.',
        };
    }
}
