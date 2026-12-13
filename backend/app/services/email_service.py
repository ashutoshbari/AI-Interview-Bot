"""
Email Service — ASHVANCE TECH Corporate Email Automation.
Supports official ASHVANCE TECH corporate-branded responsive HTML emails.
Includes strict SMTP provider verification, structured observability, and health checks.
"""

import logging
import smtplib
import socket
import asyncio
import time
import hmac
import hashlib
import base64
import httpx
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.application import MIMEApplication
from email.utils import formatdate, make_msgid
from typing import Optional, Dict, Any, Tuple

from app.config import settings

logger = logging.getLogger(__name__)


def _is_http_email_configured() -> bool:
    """Return True if an HTTPS email API provider (Resend or Brevo) is configured."""
    resend_key = (getattr(settings, "RESEND_API_KEY", "") or "").strip()
    brevo_key = (getattr(settings, "BREVO_API_KEY", "") or "").strip()
    return bool(
        (resend_key and not resend_key.lower().startswith("your_"))
        or (brevo_key and not brevo_key.lower().startswith("your_"))
    )


def _is_email_configured() -> bool:
    """Return True only if real SMTP credentials or HTTP email API keys have been configured."""
    if _is_http_email_configured():
        return True
    placeholder_keywords = {"your_gmail", "your_16_char", "your_email", "example.com", "yourcompany.com"}
    username = (settings.MAIL_USERNAME or "").lower()
    password = (settings.MAIL_PASSWORD or "").lower()
    return (
        bool(username)
        and bool(password)
        and not any(k in username for k in placeholder_keywords)
        and not any(k in password for k in placeholder_keywords)
    )


def _resolve_ipv4_host(host: str, port: int) -> str:
    """Resolve an IPv4 address for SMTP hosts to avoid IPv6 unreachable errors in containers."""
    try:
        infos = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
        if infos:
            return infos[0][4][0]
    except Exception:
        pass
    return host


def _connect_smtp_and_login(timeout_sec: int = 5):
    """
    Open an authenticated SMTP connection trying configured port first,
    then falling back between 587 (STARTTLS) and 465 (SMTP_SSL) with IPv4 fallback.
    """
    ports_to_try = [int(settings.MAIL_PORT or 587)]
    for alt_port in (465, 587):
        if alt_port not in ports_to_try:
            ports_to_try.append(alt_port)

    last_exc: Optional[Exception] = None
    for port in ports_to_try:
        ipv4_host = _resolve_ipv4_host(settings.MAIL_SERVER, port)
        targets = [ipv4_host] if ipv4_host == settings.MAIL_SERVER else [ipv4_host, settings.MAIL_SERVER]
        for host_target in targets:
            try:
                if port == 465:
                    server = smtplib.SMTP_SSL(host_target, port, timeout=timeout_sec)
                    server.ehlo()
                else:
                    server = smtplib.SMTP(host_target, port, timeout=timeout_sec)
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                server.login(settings.MAIL_USERNAME, settings.MAIL_PASSWORD)
                return server
            except smtplib.SMTPAuthenticationError:
                raise
            except Exception as exc:
                last_exc = exc
                continue
    if last_exc:
        raise last_exc
    raise OSError("Unable to establish SMTP connection.")


def _get_email_relay_url() -> str:
    """Resolve the HTTPS email relay endpoint for environments where SMTP ports are blocked."""
    explicit = (getattr(settings, "EMAIL_RELAY_URL", "") or "").strip()
    if explicit:
        return explicit
    frontend_url = (getattr(settings, "FRONTEND_URL", "") or "").split(",")[0].strip().rstrip("/")
    if frontend_url.startswith("http"):
        return f"{frontend_url}/api/email-relay"
    return "https://frontend-nine-tau-65.vercel.app/api/email-relay"


def _send_via_email_relay(
    to: str,
    subject: str,
    html_body: str,
    text_body: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_filename: Optional[str] = None,
) -> Optional[Tuple[bool, str]]:
    """Relay email (including optional PDF attachment) over HTTPS (port 443)."""
    relay_url = _get_email_relay_url()
    secret = (
        (getattr(settings, "EMAIL_RELAY_SECRET", "") or "").strip()
        or (settings.MAIL_PASSWORD or "").strip()
    ).replace(" ", "")
    if not relay_url or not secret:
        return None

    clean_to = (to or "").strip()
    clean_subject = (subject or "").strip()
    sig = hmac.new(
        secret.encode("utf-8"),
        f"{clean_to}:{clean_subject}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    payload: Dict[str, Any] = {
        "to": clean_to,
        "subject": clean_subject,
        "html": html_body,
        "text": text_body or "",
        "sig": sig,
    }
    if attachment_bytes and attachment_filename:
        payload["attachmentBase64"] = base64.b64encode(attachment_bytes).decode("ascii")
        payload["attachmentFilename"] = attachment_filename

    try:
        resp = httpx.post(relay_url, json=payload, timeout=25.0)
        if 200 <= resp.status_code < 300:
            return True, f"HTTPS relay accepted ({resp.status_code})"
        return False, f"HTTPS relay error {resp.status_code}: {resp.text[:160]}"
    except Exception as exc:
        return False, f"HTTPS relay failure: {type(exc).__name__}"


def _send_via_http_api(
    to: str,
    subject: str,
    html_body: str,
    text_body: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_filename: Optional[str] = None,
) -> Optional[Tuple[bool, str]]:
    """Send email over HTTPS (port 443) via Resend or Brevo if configured (supports PDF attachments)."""
    resend_key = (getattr(settings, "RESEND_API_KEY", "") or "").strip()
    if resend_key and not resend_key.lower().startswith("your_"):
        from_addr = settings.MAIL_FROM or "onboarding@resend.dev"
        payload: Dict = {
            "from": f"ASHVANCE TECH <{from_addr}>",
            "to": [to],
            "subject": subject,
            "html": html_body,
            "text": text_body or "",
        }
        if attachment_bytes and attachment_filename:
            payload["attachments"] = [
                {
                    "filename": attachment_filename,
                    "content": base64.b64encode(attachment_bytes).decode("ascii"),
                }
            ]
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
                json=payload,
                timeout=20.0,
            )
            if 200 <= resp.status_code < 300:
                return True, f"Resend accepted ({resp.status_code})"
            return False, f"Resend API error {resp.status_code}: {resp.text[:160]}"
        except Exception as exc:
            return False, f"Resend API failure: {type(exc).__name__}"

    brevo_key = (getattr(settings, "BREVO_API_KEY", "") or "").strip()
    if brevo_key and not brevo_key.lower().startswith("your_"):
        from_addr = settings.MAIL_FROM or settings.MAIL_USERNAME
        payload = {
            "sender": {"name": "ASHVANCE TECH", "email": from_addr},
            "to": [{"email": to}],
            "subject": subject,
            "htmlContent": html_body,
            "textContent": text_body or "",
        }
        if attachment_bytes and attachment_filename:
            payload["attachment"] = [
                {
                    "name": attachment_filename,
                    "content": base64.b64encode(attachment_bytes).decode("ascii"),
                }
            ]
        try:
            resp = httpx.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={"api-key": brevo_key, "Content-Type": "application/json"},
                json=payload,
                timeout=20.0,
            )
            if 200 <= resp.status_code < 300:
                return True, f"Brevo accepted ({resp.status_code})"
            return False, f"Brevo API error {resp.status_code}: {resp.text[:160]}"
        except Exception as exc:
            return False, f"Brevo API failure: {type(exc).__name__}"

    return None


def check_smtp_health() -> Dict[str, str]:
    """
    Perform a safe email health check:
    Checks HTTPS API configuration or performs DNS -> TCP -> TLS -> SMTP auth.
    Does NOT send an actual email. Never exposes secrets.
    """
    if _is_http_email_configured():
        return {
            "service": "email",
            "smtp_connection": "http_api",
            "authentication": "ok",
            "status": "ready"
        }

    if not _is_email_configured():
        return {
            "service": "email",
            "smtp_connection": "failed",
            "authentication": "unconfigured",
            "status": "Production email configuration is incomplete."
        }

    try:
        with _connect_smtp_and_login(timeout_sec=3):
            return {
                "service": "email",
                "smtp_connection": "ok",
                "authentication": "ok",
                "status": "ready"
            }
    except smtplib.SMTPAuthenticationError as exc:
        logger.error(f"[SMTP_HEALTH] Authentication failed: {exc.smtp_code} {exc.smtp_error}")
        return {
            "service": "email",
            "smtp_connection": "ok",
            "authentication": "failed",
            "status": "Authentication rejected by SMTP provider."
        }
    except Exception as exc:
        logger.warning(f"[SMTP_HEALTH] Direct SMTP failed ({type(exc).__name__}); checking HTTPS relay")
        relay_health_url = _get_email_relay_url().replace("/api/email-relay", "/api/email-health")
        try:
            resp = httpx.get(relay_health_url, timeout=6.0)
            if resp.status_code == 200:
                return {
                    "service": "email",
                    "smtp_connection": "https_relay",
                    "authentication": "ok",
                    "status": "ready"
                }
        except Exception:
            pass
        return {
            "service": "email",
            "smtp_connection": "failed",
            "authentication": "untested",
            "status": f"Connection error: {type(exc).__name__}"
        }


def _send_email_sync(
    to: str,
    subject: str,
    html_body: str,
    text_body: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_filename: Optional[str] = None
) -> Tuple[bool, str]:
    """
    Send an email via HTTP API (if configured) or SMTP synchronously with diagnostics.
    Returns (success: bool, response_detail: str).
    """
    if not _is_email_configured():
        logger.warning("[OTP_EMAIL] Email provider not configured. Missing or placeholder credentials.")
        return False, "Production email configuration is incomplete."

    start_time = time.time()
    domain = to.split("@")[-1] if "@" in to else "unknown"

    http_res = _send_via_http_api(
        to=to,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        attachment_bytes=attachment_bytes,
        attachment_filename=attachment_filename,
    )
    if http_res is not None:
        return http_res

    logger.info(f"[OTP_EMAIL] send_started=true target_domain={domain} provider=smtp")

    try:
        from_addr = settings.MAIL_FROM or settings.MAIL_USERNAME
        msg = MIMEMultipart("mixed")
        msg["Subject"] = subject
        msg["From"] = f"ASHVANCE TECH <{from_addr}>"
        msg["To"] = to
        msg["Date"] = formatdate(localtime=True)
        msg["Message-ID"] = make_msgid(domain="ashvance.tech")

        alt_part = MIMEMultipart("alternative")
        if text_body:
            alt_part.attach(MIMEText(text_body, "plain", "utf-8"))
        alt_part.attach(MIMEText(html_body, "html", "utf-8"))
        msg.attach(alt_part)

        if attachment_bytes and attachment_filename:
            pdf_part = MIMEApplication(attachment_bytes, _subtype="pdf")
            pdf_part.add_header("Content-Disposition", "attachment", filename=attachment_filename)
            msg.attach(pdf_part)

        with _connect_smtp_and_login(timeout_sec=5) as server:
            refused = server.sendmail(from_addr, [to], msg.as_string())

        duration = round(time.time() - start_time, 2)
        if refused:
            logger.error(f"[OTP_EMAIL] Recipient refused by provider: {refused} in {duration}s")
            return False, f"Email delivery refused by provider for {domain}"

        logger.info(f"[OTP_EMAIL] provider_response=250 send_completed=true duration={duration}s")
        return True, "250 Message accepted for delivery"

    except smtplib.SMTPAuthenticationError as exc:
        duration = round(time.time() - start_time, 2)
        logger.error(f"[OTP_EMAIL] Authentication error: {exc} duration={duration}s")
        return False, "SMTP authentication failed. Verify provider credentials."
    except smtplib.SMTPServerDisconnected as exc:
        duration = round(time.time() - start_time, 2)
        logger.error(f"[OTP_EMAIL] Connection closed unexpectedly: {exc} duration={duration}s")
        return False, "SMTP connection closed unexpectedly by provider."
    except smtplib.SMTPException as exc:
        duration = round(time.time() - start_time, 2)
        logger.error(f"[OTP_EMAIL] SMTP error: {exc} duration={duration}s")
        return False, f"SMTP provider error: {str(exc)}"
    except Exception as exc:
        duration = round(time.time() - start_time, 2)
        logger.warning(f"[OTP_EMAIL] SMTP network failure ({type(exc).__name__}): {exc} duration={duration}s — trying HTTPS relay")
        relay_res = _send_via_email_relay(
            to=to,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
            attachment_bytes=attachment_bytes,
            attachment_filename=attachment_filename,
        )
        if relay_res is not None:
            return relay_res
        return False, f"Email delivery encountered network failure: {type(exc).__name__}"


class EmailManager:
    """Manages verified automated emails for ASHVANCE TECH Smart Interview AI."""

    def send_otp_email(self, email: str, name: str, otp_code: str) -> Tuple[bool, str]:
        """
        Official Verification PIN Email.
        Complies strictly with Section 10 formatting:
        Subject: ASHVANCE TECH — Interview Verification Code
        """
        subject = "ASHVANCE TECH — Interview Verification Code"
        clean_name = name.strip() if name else "Candidate"

        # Official text version (Section 10 specification)
        text_content = f"""ASHVANCE TECH

Smart Interview AI

Dear {clean_name},

Your verification code for the Smart Interview AI interview platform is:

{otp_code}

This code is valid for {settings.OTP_EXPIRY_MINUTES} minutes.

For security reasons, do not share this verification code with anyone.

Regards,
ASHVANCE TECH
Smart Interview AI

This is an automated email. Please do not reply.
"""

        # Official luxury branded HTML version
        digits_html = "".join(
            f'<div style="display:inline-block;width:44px;height:52px;line-height:52px;'
            f'text-align:center;font-size:26px;font-weight:900;color:#FFFFFF;'
            f'background:linear-gradient(135deg, rgba(99,102,241,0.3) 0%, rgba(14,165,233,0.3) 100%);'
            f'border:2px solid #6366F1;border-radius:10px;margin:0 4px;'
            f'font-family:\'Courier New\',monospace;box-shadow:0 4px 12px rgba(99,102,241,0.25);">{d}</div>'
            for d in otp_code
        )

        html_content = f"""<!DOCTYPE html>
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
                Dear <strong>{clean_name}</strong>,
              </p>
              <p style="margin:0 0 24px;color:#94A3B8;font-size:14px;line-height:1.6;">
                Your verification code for the Smart Interview AI interview platform is:
              </p>
              <div style="background:rgba(10,15,29,0.85);border:1px solid rgba(99,102,241,0.4);border-radius:14px;padding:26px 16px;text-align:center;margin-bottom:26px;">
                <div style="margin-bottom:16px;white-space:nowrap;">
                  {digits_html}
                </div>
                <div style="display:inline-block;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.3);border-radius:20px;padding:4px 14px;">
                  <span style="color:#FBBF24;font-size:12px;font-weight:600;">Valid for {settings.OTP_EXPIRY_MINUTES} minutes</span>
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
</html>
"""

        # Execute synchronous SMTP send
        return _send_email_sync(
            to=email,
            subject=subject,
            html_body=html_content,
            text_body=text_content
        )

    def send_completion_email(
        self,
        email: str,
        name: str,
        position: str,
        report: dict,
        pdf_bytes: Optional[bytes] = None
    ) -> Tuple[bool, str]:
        """
        Interview Completed & Assessment Report Email with optional PDF attachment.
        """
        clean_name = name.strip() if name else "Candidate"
        overall_score = report.get("overall_score", 75)
        recommendation = report.get("recommendation", "Under Review")
        subject = f"ASHVANCE TECH — Interview Completed & Assessment Report ({clean_name})"

        text_content = f"""ASHVANCE TECH

Smart Interview AI

Dear {clean_name},

Congratulations on completing your AI technical interview for the {position} role.

Overall Score: {overall_score}/100
Recommendation: {recommendation}

Your comprehensive scorecard has been attached to this email.

Regards,
ASHVANCE TECH
Smart Interview AI

This is an automated email. Please do not reply.
"""

        html_content = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>{subject}</title></head>
<body style="margin:0;padding:0;background-color:#0B0F1A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#F8FAFC;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;border-radius:18px;overflow:hidden;background-color:#0F172A;border:1px solid rgba(99,102,241,0.3);">
        <tr><td style="background:linear-gradient(135deg, #0A0F1D, #1E1B4B);padding:32px 40px;">
          <h1 style="margin:0;color:#FFFFFF;font-size:22px;">ASHVANCE TECH</h1>
          <p style="margin:4px 0 0;color:#38BDF8;font-size:12px;font-weight:700;">Smart Interview AI</p>
        </td></tr>
        <tr><td style="padding:36px 40px;">
          <p style="margin:0 0 16px;color:#E2E8F0;font-size:15px;">Dear <strong>{clean_name}</strong>,</p>
          <p style="margin:0 0 24px;color:#94A3B8;font-size:14px;line-height:1.6;">
            Thank you for completing your evaluation for the <strong>{position}</strong> role.
          </p>
          <div style="background:rgba(10,15,29,0.85);border-radius:12px;padding:20px;text-align:center;margin-bottom:24px;">
            <div style="font-size:36px;font-weight:900;color:#10B981;">{overall_score} / 100</div>
            <div style="color:#E2E8F0;font-size:13px;font-weight:700;margin-top:4px;">Verdict: {recommendation}</div>
          </div>
          <p style="color:#94A3B8;font-size:13px;">Your official PDF assessment report is attached.</p>
          <div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:20px;margin-top:24px;">
            <p style="margin:0 0 2px;color:#6366F1;font-size:13px;font-weight:800;">ASHVANCE TECH</p>
            <p style="margin:0;color:#94A3B8;font-size:12px;">Smart Interview AI</p>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>"""

        filename = f"ASHVANCE_TECH_Report_{clean_name.replace(' ', '_')}.pdf" if pdf_bytes else None
        return _send_email_sync(
            to=email,
            subject=subject,
            html_body=html_content,
            text_body=text_content,
            attachment_bytes=pdf_bytes,
            attachment_filename=filename
        )

    def send_admin_completion_notification(
        self,
        candidate_name: str,
        candidate_email: Optional[str],
        position: str,
        experience: str,
        overall_score: float,
        status: str,
        jd_match_score: Optional[float] = None,
        report_url: Optional[str] = None,
        pdf_bytes: Optional[bytes] = None,
    ) -> Tuple[bool, str]:
        """Notify ASHVANCE TECH administrator after a candidate completes an interview."""
        admin_email = (getattr(settings, "ADMIN_EMAIL", "") or getattr(settings, "INTERVIEWER_EMAIL", "") or "ashutoshbariofficial@gmail.com").strip()
        clean_name = (candidate_name or "Candidate").strip()
        subject = f"ASHVANCE TECH Admin Alert — Interview Completed: {clean_name} ({position})"
        jd_line = f"{round(jd_match_score, 1)}%" if jd_match_score is not None else "N/A (Resume-only)"
        link_line = report_url or f"{settings.FRONTEND_URL.rstrip('/')}/dashboard"

        text_content = (
            f"ASHVANCE TECH — Admin Interview Notification\n\n"
            f"Candidate: {clean_name}\n"
            f"Email: {candidate_email or 'Not provided'}\n"
            f"Position: {position}\n"
            f"Experience: {experience}\n"
            f"Interview Score: {overall_score}/100\n"
            f"Status: {status}\n"
            f"Resume-JD Match: {jd_line}\n"
            f"Report Link: {link_line}\n"
        )
        html_content = f"""<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#0B0F1A;font-family:Segoe UI,Arial,sans-serif;color:#F8FAFC;">
  <div style="max-width:600px;margin:0 auto;background:#0F172A;border:1px solid #334155;border-radius:14px;padding:28px;">
    <h2 style="margin:0 0 6px;color:#FFFFFF;">ASHVANCE TECH — Interview Completed</h2>
    <p style="margin:0 0 20px;color:#38BDF8;font-size:12px;font-weight:700;text-transform:uppercase;">Smart Interview AI Admin Alert</p>
    <table width="100%" cellpadding="6" style="border-collapse:collapse;font-size:14px;color:#E2E8F0;">
      <tr><td style="color:#94A3B8;">Candidate</td><td><strong>{clean_name}</strong></td></tr>
      <tr><td style="color:#94A3B8;">Email</td><td>{candidate_email or 'N/A'}</td></tr>
      <tr><td style="color:#94A3B8;">Position</td><td>{position}</td></tr>
      <tr><td style="color:#94A3B8;">Experience</td><td>{experience}</td></tr>
      <tr><td style="color:#94A3B8;">Interview Score</td><td><strong style="color:#10B981;">{overall_score} / 100</strong></td></tr>
      <tr><td style="color:#94A3B8;">Status</td><td>{status}</td></tr>
      <tr><td style="color:#94A3B8;">Resume-JD Match</td><td>{jd_line}</td></tr>
    </table>
    <p style="margin:20px 0 0;"><a href="{link_line}" style="display:inline-block;padding:10px 18px;background:#4F46E5;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:700;">Open Report / Dashboard</a></p>
  </div>
</body>
</html>"""
        filename = f"ASHVANCE_TECH_Report_{clean_name.replace(' ', '_')}.pdf" if pdf_bytes else None
        return _send_email_sync(
            to=admin_email,
            subject=subject,
            html_body=html_content,
            text_body=text_content,
            attachment_bytes=pdf_bytes,
            attachment_filename=filename,
        )


email_manager = EmailManager()
