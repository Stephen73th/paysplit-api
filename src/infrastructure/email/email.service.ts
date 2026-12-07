import { env } from '../../config/env';
import { formatMoney } from '../../shared/utils/money';

interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendEmailResult {
  delivered: boolean;
  provider: string;
  id?: string;
  error?: string;
}

function hasResendKey(): boolean {
  return Boolean(
    env.RESEND_API_KEY &&
      !env.RESEND_API_KEY.includes('xxxxxxxx') &&
      env.RESEND_API_KEY.trim().length > 8
  );
}

function resolveSenderAddress(): string {
  if (
    env.ALLOW_MOCK_PROVIDERS &&
    (env.EMAIL_FROM.includes('yourdomain.com') || env.EMAIL_FROM.includes('paysplit.app'))
  ) {
    return 'PaySplit <onboarding@resend.dev>';
  }
  return env.EMAIL_FROM;
}

export class EmailService {
  async send(input: SendEmailInput): Promise<SendEmailResult> {
    if (!hasResendKey()) {
      if (env.NODE_ENV !== 'test') {
        console.log(`[EMAIL:SANDBOX] To=${input.to} Subject="${input.subject}"`);
      }
      return { delivered: false, provider: 'console-fallback' };
    }

    try {
      const from = resolveSenderAddress();
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        console.error('[RESEND_ERROR]', res.status, body);
        return { delivered: false, provider: 'resend', error: body };
      }

      const data = (await res.json()) as { id?: string };
      return { delivered: true, provider: 'resend', id: data.id };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown email error';
      console.error('[EMAIL_SEND_ERROR]', err);
      return { delivered: false, provider: 'resend', error: message };
    }
  }

  async sendVerificationEmail(to: string, firstName: string, token: string, otp?: string) {
    const baseUrl = env.APP_URL.replace(/\/$/, '');
    const verifyUrl = `${baseUrl}/api/v1/auth/verify-email/${token}`;
    const resolvedOtp = otp ?? token.split('-')[0];
    return this.send({
      to,
      subject: `Verify your PaySplit account (Code: ${resolvedOtp})`,
      html: `<p>Hi ${firstName},</p>
        <p>Welcome to PaySplit! Your 6-digit email verification OTP is:</p>
        <h2 style="letter-spacing:4px;">${resolvedOtp}</h2>
        <p>Or click this link to verify directly:</p>
        <p><a href="${verifyUrl}">${verifyUrl}</a></p>`,
      text: `Hi ${firstName}, your PaySplit verification OTP is ${resolvedOtp}. Or verify via link: ${verifyUrl}`,
    });
  }

  async sendPasswordResetEmail(to: string, firstName: string, token: string) {
    return this.send({
      to,
      subject: 'Reset your PaySplit password',
      html: `<p>Hi ${firstName},</p><p>Use this reset token to set a new password (expires in 1 hour): <code>${token}</code></p>`,
      text: `Hi ${firstName}, your password reset token (valid 1 hour): ${token}`,
    });
  }

  async sendKycStatusEmail(to: string, firstName: string, status: string, reason?: string) {
    return this.send({
      to,
      subject: `PaySplit KYC Update: ${status}`,
      html: `<p>Hi ${firstName},</p><p>Your KYC verification status is now <strong>${status}</strong>.${
        reason ? ` Reason: ${reason}` : ''
      }</p>`,
      text: `Hi ${firstName}, your KYC status is now ${status}.${reason ? ` Reason: ${reason}` : ''}`,
    });
  }

  async sendSplitCompletedEmail(
    to: string,
    firstName: string,
    params: {
      cycleKey: string;
      status: string;
      totalInMinor: bigint;
      totalOutMinor: bigint;
      remainderMinor: bigint;
    }
  ) {
    return this.send({
      to,
      subject: `PaySplit Execution (${params.cycleKey}): ${params.status}`,
      html: `<p>Hi ${firstName},</p>
        <p>Your salary split for cycle <strong>${params.cycleKey}</strong> finished with status <strong>${params.status}</strong>.</p>
        <ul>
          <li>Salary In: ${formatMoney(params.totalInMinor)}</li>
          <li>Total Allocated: ${formatMoney(params.totalOutMinor)}</li>
          <li>Remainder in Salary Account: ${formatMoney(params.remainderMinor)}</li>
        </ul>`,
      text: `Hi ${firstName}, cycle ${params.cycleKey} finished (${params.status}). In: ${formatMoney(
        params.totalInMinor
      )}, Out: ${formatMoney(params.totalOutMinor)}, Remainder: ${formatMoney(params.remainderMinor)}.`,
    });
  }
}

export const emailService = new EmailService();
