import type { EmailProvider } from './emailProvider.ts';
import { EmailProviderConfigurationError } from './emailProviderErrors.ts';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'PaperBuild <noreply@kaoushikjoy.tech>';

export function createResendEmailProvider(): EmailProvider {
  const apiKey = process.env.RESEND_EMAIL_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;

  if (!apiKey) {
    throw new EmailProviderConfigurationError(
      'Email delivery is not configured. Set RESEND_EMAIL_API_KEY on the server and redeploy.'
    );
  }

  return {
    async send(message) {
      const response = await fetch(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });

      if (!response.ok) {
        throw new Error(`Resend email request failed with HTTP ${response.status}.`);
      }
    },
  };
}
