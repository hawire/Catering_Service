import dotenv from 'dotenv';

dotenv.config();

let customTransport = null;

/**
 * Resolve normalized frontend base URL for email action links.
 * Never falls back to an unconfigured origin in production.
 */
export function resolveFrontendUrl() {
  const configured = process.env.FRONTEND_URL;
  if (configured && configured.trim() !== '') {
    return configured.trim().replace(/\/+$/, '');
  }

  const allowed = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
    : [];

  if (allowed.length > 0) {
    return allowed[0];
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('[Email] FRONTEND_URL environment variable is required in production.');
  }

  return 'http://localhost:5173';
}

/**
 * Build password reset link without logging or exposing the token.
 */
export function buildResetPasswordUrl(rawToken) {
  const baseUrl = resolveFrontendUrl();
  return `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
}

/**
 * Allow test suites to inject a deterministic email transport.
 */
export function setEmailTransportForTests(transportFn) {
  customTransport = transportFn;
}

export function resetEmailTransport() {
  customTransport = null;
}

/**
 * Send a CaterLink password reset email via Resend API (or test transport).
 * Never logs raw tokens, reset URLs, or API keys.
 */
export async function sendPasswordResetEmail({ toEmail, recipientName, resetUrl }) {
  const safeName = recipientName ? String(recipientName).trim() : 'Account Holder';
  const subject = 'Reset your CaterLink account password';
  const text = [
    `Hello ${safeName},`,
    '',
    'We received a request to reset the password for your CaterLink account.',
    'Use the single-use link below within 15 minutes to choose a new password:',
    '',
    resetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email. Your existing password will remain unchanged.',
    '',
    'CaterLink Security Team',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937; line-height: 1.6;">
      <h2 style="color: #c8502e; margin-bottom: 12px;">CaterLink Password Reset</h2>
      <p>Hello ${safeName.replace(/[<>&"]/g, '')},</p>
      <p>We received a request to reset the password for your CaterLink account. Click the button below within <strong>15 minutes</strong> to set a new password:</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="background-color: #c8502e; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
          Reset Password
        </a>
      </p>
      <p style="font-size: 13px; color: #4b5563;">This link is single-use and expires automatically in 15 minutes. If you did not request a password reset, no action is required.</p>
      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
      <p style="font-size: 12px; color: #6b7280;">CaterLink Marketplace Security</p>
    </div>
  `.trim();

  if (customTransport) {
    return customTransport({ toEmail, recipientName: safeName, subject, text, html, resetUrl });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const fromAddress = process.env.EMAIL_FROM;

  if (!apiKey || !fromAddress) {
    throw new Error('Transactional email provider is not configured (missing RESEND_API_KEY or EMAIL_FROM).');
  }

  let response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [toEmail],
        subject,
        text,
        html,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new Error('Email provider request timed out after 10 seconds.');
    }
    throw new Error('Network error while contacting transactional email provider.');
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Email provider rejected credentials or unverified sender (HTTP ${response.status}).`);
    }
    throw new Error(`Email provider rejected delivery (HTTP ${response.status}).`);
  }

  return response.json();
}
