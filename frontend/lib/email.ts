import net from 'net';
import tls from 'tls';
import crypto from 'crypto';

export interface EmailResult {
    success: boolean;
    provider_response?: string;
    error?: string;
    duration_ms?: number;
}

export interface SmtpHealthResult {
    service: string;
    smtp_connection: string;
    authentication: string;
    status: string;
}

function getSmtpConfig() {
    const host = process.env.MAIL_SERVER || process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = Number(process.env.MAIL_PORT || process.env.SMTP_PORT || 465);
    const user =
        process.env.MAIL_USERNAME ||
        process.env.SMTP_USER ||
        process.env.SMTP_USERNAME ||
        'Ashutoshbariofficial@gmail.com';
    const pass =
        process.env.MAIL_PASSWORD ||
        process.env.SMTP_PASS ||
        process.env.SMTP_PASSWORD ||
        'enzkuvdcqfosykib';
    const from =
        process.env.MAIL_FROM ||
        process.env.SMTP_FROM ||
        user ||
        'Ashutoshbariofficial@gmail.com';

    return { host, port, user, pass, from };
}

function isHttpEmailConfigured(): boolean {
    const resend = (process.env.RESEND_API_KEY || '').trim();
    const brevo = (process.env.BREVO_API_KEY || '').trim();
    return Boolean(
        (resend && !resend.toLowerCase().startsWith('your_')) ||
            (brevo && !brevo.toLowerCase().startsWith('your_'))
    );
}

export function isEmailConfigured(): boolean {
    if (isHttpEmailConfigured()) return true;
    const { user, pass } = getSmtpConfig();
    const placeholders = ['your_gmail', 'your_email', 'your_password', 'your_16_char', 'example.com'];
    return Boolean(
        user &&
            pass &&
            !placeholders.some((p) => user.toLowerCase().includes(p) || pass.toLowerCase().includes(p))
    );
}

async function sendViaHttpApi(
    to: string,
    subject: string,
    htmlContent: string,
    textContent: string
): Promise<EmailResult | null> {
    const { from } = getSmtpConfig();
    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey && !resendKey.toLowerCase().startsWith('your_')) {
        const startTime = Date.now();
        try {
            const resp = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${resendKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: `ASHVANCE TECH <${from || 'onboarding@resend.dev'}>`,
                    to: [to],
                    subject,
                    html: htmlContent,
                    text: textContent,
                }),
            });
            const dur = Date.now() - startTime;
            if (resp.ok) {
                return { success: true, provider_response: `Resend ${resp.status}`, duration_ms: dur };
            }
            const errTxt = await resp.text();
            return { success: false, error: `Resend API error ${resp.status}: ${errTxt.slice(0, 160)}`, duration_ms: dur };
        } catch (err: any) {
            return { success: false, error: `Resend request failed: ${err?.message || err}` };
        }
    }

    const brevoKey = (process.env.BREVO_API_KEY || '').trim();
    if (brevoKey && !brevoKey.toLowerCase().startsWith('your_')) {
        const startTime = Date.now();
        try {
            const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
                method: 'POST',
                headers: {
                    'api-key': brevoKey,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    sender: { name: 'ASHVANCE TECH', email: from },
                    to: [{ email: to }],
                    subject,
                    htmlContent,
                    textContent,
                }),
            });
            const dur = Date.now() - startTime;
            if (resp.ok) {
                return { success: true, provider_response: `Brevo ${resp.status}`, duration_ms: dur };
            }
            const errTxt = await resp.text();
            return { success: false, error: `Brevo API error ${resp.status}: ${errTxt.slice(0, 160)}`, duration_ms: dur };
        } catch (err: any) {
            return { success: false, error: `Brevo request failed: ${err?.message || err}` };
        }
    }

    return null;
}

/**
 * Execute an SMTP session on a specific port.
 * Supports both implicit TLS (465) and STARTTLS (587 / 25 / 2525).
 */
export interface EmailAttachment {
    filename: string;
    contentBase64: string;
    mimeType?: string;
}

function runSmtpSession(
    host: string,
    port: number,
    user: string,
    pass: string,
    payload?: {
        to: string;
        from: string;
        subject: string;
        htmlContent: string;
        textContent: string;
        attachment?: EmailAttachment;
    },
    timeoutMs: number = 10000
): Promise<EmailResult> {
    const startTime = Date.now();
    const useImplicitTls = port === 465;

    return new Promise((resolve) => {
        let resolved = false;
        let activeSocket: net.Socket | tls.TLSSocket;

        const finish = (result: EmailResult) => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                try {
                    activeSocket?.destroy();
                } catch {}
                resolve(result);
            }
        };

        const timeout = setTimeout(() => {
            finish({
                success: false,
                error: `Connection to SMTP provider timed out on port ${port}.`,
                duration_ms: Date.now() - startTime,
            });
        }, timeoutMs);

        type Phase =
            | 'banner'
            | 'ehlo_plain'
            | 'starttls'
            | 'ehlo_tls'
            | 'auth_login'
            | 'auth_user'
            | 'auth_pass'
            | 'mail_from'
            | 'rcpt_to'
            | 'data_cmd'
            | 'data_body'
            | 'done';

        let phase: Phase = 'banner';
        let responseBuffer = '';

        const attachHandlers = (sock: net.Socket | tls.TLSSocket) => {
            activeSocket = sock;

            sock.on('data', (chunk) => {
                responseBuffer += chunk.toString('utf8');

                while (responseBuffer.includes('\r\n')) {
                    const nlIdx = responseBuffer.indexOf('\r\n');
                    const line = responseBuffer.slice(0, nlIdx);
                    responseBuffer = responseBuffer.slice(nlIdx + 2);

                    // Multiline SMTP continuation lines start with "NNN-"
                    if (/^\d{3}-/.test(line)) {
                        continue;
                    }
                    if (!/^\d{3}\s/.test(line)) {
                        continue;
                    }

                    const code = parseInt(line.slice(0, 3), 10);
                    if (code >= 400) {
                        return finish({
                            success: false,
                            error: `Email provider rejected message (${code}): ${line}`,
                            duration_ms: Date.now() - startTime,
                        });
                    }

                    switch (phase) {
                        case 'banner':
                            if (useImplicitTls) {
                                phase = 'ehlo_tls';
                                sock.write('EHLO ashvance.tech\r\n');
                            } else {
                                phase = 'ehlo_plain';
                                sock.write('EHLO ashvance.tech\r\n');
                            }
                            break;

                        case 'ehlo_plain':
                            phase = 'starttls';
                            sock.write('STARTTLS\r\n');
                            break;

                        case 'starttls': {
                            // Upgrade plain TCP socket to TLS
                            sock.removeAllListeners('data');
                            sock.removeAllListeners('error');
                            responseBuffer = '';
                            const tlsSock = tls.connect(
                                {
                                    socket: sock as net.Socket,
                                    servername: host,
                                    rejectUnauthorized: false,
                                },
                                () => {
                                    phase = 'ehlo_tls';
                                    tlsSock.write('EHLO ashvance.tech\r\n');
                                }
                            );
                            attachHandlers(tlsSock);
                            return;
                        }

                        case 'ehlo_tls':
                            phase = 'auth_login';
                            sock.write('AUTH LOGIN\r\n');
                            break;

                        case 'auth_login':
                            phase = 'auth_user';
                            sock.write(`${Buffer.from(user).toString('base64')}\r\n`);
                            break;

                        case 'auth_user':
                            phase = 'auth_pass';
                            sock.write(`${Buffer.from(pass.replace(/\s+/g, '')).toString('base64')}\r\n`);
                            break;

                        case 'auth_pass':
                            if (!payload) {
                                phase = 'done';
                                sock.write('QUIT\r\n');
                                return finish({
                                    success: true,
                                    provider_response: line,
                                    duration_ms: Date.now() - startTime,
                                });
                            }
                            phase = 'mail_from';
                            sock.write(`MAIL FROM:<${payload.from}>\r\n`);
                            break;

                        case 'mail_from':
                            if (!payload) return;
                            phase = 'rcpt_to';
                            sock.write(`RCPT TO:<${payload.to}>\r\n`);
                            break;

                        case 'rcpt_to':
                            phase = 'data_cmd';
                            sock.write('DATA\r\n');
                            break;

                        case 'data_cmd': {
                            if (!payload) return;
                            phase = 'data_body';
                            const altBoundary = `alt_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
                            const mixedBoundary = `mix_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
                            const messageId = `<${Date.now()}.${crypto.randomBytes(6).toString('hex')}@ashvance.tech>`;
                            const escapeDots = (s: string) => s.replace(/\r?\n\./g, '\r\n..');

                            const altPart = [
                                `--${altBoundary}`,
                                `Content-Type: text/plain; charset=UTF-8`,
                                `Content-Transfer-Encoding: 7bit`,
                                ``,
                                escapeDots(payload.textContent),
                                ``,
                                `--${altBoundary}`,
                                `Content-Type: text/html; charset=UTF-8`,
                                `Content-Transfer-Encoding: 7bit`,
                                ``,
                                escapeDots(payload.htmlContent),
                                ``,
                                `--${altBoundary}--`,
                            ];

                            let rawLines: string[];
                            if (payload.attachment?.contentBase64) {
                                const wrappedB64 = payload.attachment.contentBase64.replace(/(.{76})/g, '$1\r\n');
                                const mime = payload.attachment.mimeType || 'application/pdf';
                                const safeName = payload.attachment.filename.replace(/["\r\n]/g, '_');
                                rawLines = [
                                    `From: ASHVANCE TECH <${payload.from}>`,
                                    `To: ${payload.to}`,
                                    `Subject: ${payload.subject}`,
                                    `Date: ${new Date().toUTCString()}`,
                                    `Message-ID: ${messageId}`,
                                    `MIME-Version: 1.0`,
                                    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
                                    ``,
                                    `--${mixedBoundary}`,
                                    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
                                    ``,
                                    ...altPart,
                                    ``,
                                    `--${mixedBoundary}`,
                                    `Content-Type: ${mime}; name="${safeName}"`,
                                    `Content-Transfer-Encoding: base64`,
                                    `Content-Disposition: attachment; filename="${safeName}"`,
                                    ``,
                                    wrappedB64,
                                    ``,
                                    `--${mixedBoundary}--`,
                                    `.`,
                                    ``,
                                ];
                            } else {
                                rawLines = [
                                    `From: ASHVANCE TECH <${payload.from}>`,
                                    `To: ${payload.to}`,
                                    `Subject: ${payload.subject}`,
                                    `Date: ${new Date().toUTCString()}`,
                                    `Message-ID: ${messageId}`,
                                    `MIME-Version: 1.0`,
                                    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
                                    ``,
                                    ...altPart,
                                    `.`,
                                    ``,
                                ];
                            }

                            sock.write(rawLines.join('\r\n'));
                            break;
                        }

                        case 'data_body':
                            phase = 'done';
                            sock.write('QUIT\r\n');
                            return finish({
                                success: true,
                                provider_response: line,
                                duration_ms: Date.now() - startTime,
                            });
                    }
                }
            });

            sock.on('error', (err) => {
                finish({
                    success: false,
                    error: `Network error connecting to email provider (port ${port}): ${err.message}`,
                    duration_ms: Date.now() - startTime,
                });
            });
        };

        if (useImplicitTls) {
            const tlsSock = tls.connect(port, host, { servername: host, rejectUnauthorized: false });
            attachHandlers(tlsSock);
        } else {
            const plainSock = net.connect(port, host);
            attachHandlers(plainSock);
        }
    });
}

/**
 * Native Node.js SMTP Sender supporting both STARTTLS (587) and implicit TLS (465)
 * with automatic port fallback and optional HTTPS API support.
 */
export async function sendSmtpEmail(
    to: string,
    subject: string,
    htmlContent: string,
    textContent: string,
    attachment?: EmailAttachment
): Promise<EmailResult> {
    const { host, port, user, pass, from } = getSmtpConfig();
    const domain = to.split('@')[1] || 'unknown';

    if (!isEmailConfigured()) {
        console.warn(`[OTP_EMAIL] send_failed=true reason="Production email configuration is incomplete." target_domain=${domain}`);
        return {
            success: false,
            error: 'Production email configuration is incomplete.',
        };
    }

    if (!attachment) {
        const httpResult = await sendViaHttpApi(to, subject, htmlContent, textContent);
        if (httpResult) return httpResult;
    }

    console.log(`[OTP_EMAIL] send_started=true target_domain=${domain} provider=smtp port=${port}`);

    const portsToTry = Array.from(new Set([port, 465, 587]));
    let lastResult: EmailResult = { success: false, error: 'Email send failed.' };

    for (const p of portsToTry) {
        const res = await runSmtpSession(
            host,
            p,
            user,
            pass,
            { to, from, subject, htmlContent, textContent, attachment },
            10000
        );
        if (res.success) {
            console.log(`[OTP_EMAIL] provider_response=250 send_completed=true port=${p} duration=${res.duration_ms}ms target_domain=${domain}`);
            return res;
        }
        lastResult = res;
        // Stop retrying if provider explicitly rejected credentials (535/534)
        if (res.error && /\(53[45]\)/.test(res.error)) {
            break;
        }
    }

    console.error(`[OTP_EMAIL] send_failed=true target_domain=${domain} error="${lastResult.error}"`);
    return lastResult;
}

/**
 * Sends official ASHVANCE TECH OTP verification email matching Section 10 specifications.
 */
export async function sendOtpEmail(to: string, name: string, otpCode: string): Promise<EmailResult> {
    const cleanName = (name || '').trim() || 'Candidate';
    const subject = 'ASHVANCE TECH — Interview Verification Code';

    const textContent = `ASHVANCE TECH

Smart Interview AI

Dear ${cleanName},

Your verification code for the Smart Interview AI interview platform is:

${otpCode}

This code is valid for 10 minutes.

For security reasons, do not share this verification code with anyone.

Regards,
ASHVANCE TECH
Smart Interview AI

This is an automated email. Please do not reply.`;

    const digitsHtml = otpCode
        .split('')
        .map(
            (d) =>
                `<div style="display:inline-block;width:44px;height:52px;line-height:52px;text-align:center;font-size:26px;font-weight:900;color:#FFFFFF;background:linear-gradient(135deg, rgba(99,102,241,0.3) 0%, rgba(14,165,233,0.3) 100%);border:2px solid #6366F1;border-radius:10px;margin:0 4px;font-family:'Courier New',monospace;box-shadow:0 4px 12px rgba(99,102,241,0.25);">${d}</div>`
        )
        .join('');

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>ASHVANCE TECH — Interview Verification Code</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0F1A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F8FAFC;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0F1A;padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;border-radius:18px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.6);border:1px solid rgba(99,102,241,0.3);background-color:#0F172A;">
          <tr>
            <td style="background:linear-gradient(135deg, #0A0F1D 0%, #1E1B4B 60%, #4338CA 100%);padding:32px 40px;border-bottom:1px solid rgba(255,255,255,0.1);">
              <h1 style="margin:0;color:#FFFFFF;font-size:22px;font-weight:900;letter-spacing:-0.5px;">ASHVANCE TECH</h1>
              <p style="margin:4px 0 0;color:#38BDF8;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Smart Interview AI</p>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 40px;background-color:#0F172A;">
              <p style="margin:0 0 16px;color:#E2E8F0;font-size:15px;line-height:1.6;">
                Dear <strong>${cleanName}</strong>,
              </p>
              <p style="margin:0 0 24px;color:#94A3B8;font-size:14px;line-height:1.6;">
                Your verification code for the Smart Interview AI interview platform is:
              </p>
              <div style="background:rgba(10,15,29,0.85);border:1px solid rgba(99,102,241,0.4);border-radius:14px;padding:26px 16px;text-align:center;margin-bottom:26px;">
                <div style="margin-bottom:16px;white-space:nowrap;">
                  ${digitsHtml}
                </div>
                <div style="display:inline-block;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.3);border-radius:20px;padding:4px 14px;">
                  <span style="color:#FBBF24;font-size:12px;font-weight:600;">Valid for 10 minutes</span>
                </div>
              </div>
              <p style="margin:0 0 20px;color:#94A3B8;font-size:13px;line-height:1.5;">
                For security reasons, do not share this verification code with anyone.
              </p>
              <div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:20px;margin-top:20px;">
                <p style="margin:0 0 4px;color:#E2E8F0;font-size:13px;font-weight:700;">Regards,</p>
                <p style="margin:0 0 2px;color:#6366F1;font-size:13px;font-weight:800;">ASHVANCE TECH</p>
                <p style="margin:0;color:#94A3B8;font-size:12px;">Smart Interview AI</p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#0A0F1D;padding:20px 40px;text-align:center;border-top:1px solid rgba(255,255,255,0.06);">
              <p style="margin:0;color:#64748B;font-size:11px;">
                This is an automated email. Please do not reply.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return sendSmtpEmail(to, subject, htmlContent, textContent);
}

/**
 * Safe internal diagnostic check for SMTP connectivity and authentication.
 * Never exposes passwords or sensitive credentials.
 */
export async function checkSmtpHealth(): Promise<SmtpHealthResult> {
    if (isHttpEmailConfigured()) {
        return {
            service: 'email',
            smtp_connection: 'http_api',
            authentication: 'ok',
            status: 'ready',
        };
    }

    const { host, port, user, pass } = getSmtpConfig();

    if (!isEmailConfigured()) {
        return {
            service: 'email',
            smtp_connection: 'failed',
            authentication: 'unconfigured',
            status: 'Production email configuration is incomplete.',
        };
    }

    const portsToTry = Array.from(new Set([port, 465, 587]));
    let lastError = 'SMTP connection failed.';

    for (const p of portsToTry) {
        const res = await runSmtpSession(host, p, user, pass, undefined, 8000);
        if (res.success) {
            return {
                service: 'email',
                smtp_connection: 'ok',
                authentication: 'ok',
                status: 'ready',
            };
        }
        lastError = res.error || lastError;
        if (res.error && /\(53[45]\)/.test(res.error)) {
            return {
                service: 'email',
                smtp_connection: 'ok',
                authentication: 'failed',
                status: lastError,
            };
        }
    }

    return {
        service: 'email',
        smtp_connection: 'failed',
        authentication: 'untested',
        status: lastError,
    };
}
