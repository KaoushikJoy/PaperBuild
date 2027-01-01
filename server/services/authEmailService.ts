import { createClient } from '@supabase/supabase-js';
import { createEmailProvider } from './emailProvider.ts';
import { EmailProviderConfigurationError } from './emailProviderErrors.ts';

function getEmailRedirectUrl(): string {
  const configuredUrl = process.env.APP_URL?.trim();
  if (!configuredUrl || configuredUrl.toLowerCase() === 'my_app_url') {
    if (process.env.NODE_ENV !== 'production') return 'http://localhost:3000';
    throw new EmailProviderConfigurationError(
      'Email links are not configured. Set APP_URL to your deployed site URL and redeploy.'
    );
  }

  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new EmailProviderConfigurationError(
      'APP_URL must be an absolute site URL such as https://paperbuild.example.com.'
    );
  }

  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new EmailProviderConfigurationError('APP_URL must use HTTPS outside local development.');
  }

  return url.origin;
}

function createSupabaseAdminClient() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl?.startsWith('https://') || !serviceRoleKey) {
    throw new EmailProviderConfigurationError(
      'Auth email delivery is not configured. Set SUPABASE_SERVICE_ROLE_KEY on the server and redeploy.'
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function createEmailContent(title: string, description: string, actionLink: string, actionText: string) {
  const safeLink = escapeHtml(actionLink);
  return {
    subject: title,
    html: [
      '<!doctype html>',
      '<html><body style="margin:0;background:#09090b;color:#fafafa;font-family:Arial,sans-serif">',
      '<div style="max-width:560px;margin:32px auto;padding:28px;background:#111113;border:1px solid #27272a;border-radius:8px">',
      `<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>`,
      `<p style="font-size:14px;line-height:1.6;color:#d4d4d8">${escapeHtml(description)}</p>`,
      `<p style="margin:24px 0"><a href="${safeLink}" style="display:inline-block;padding:12px 18px;background:#fafafa;color:#09090b;text-decoration:none;border-radius:6px;font-weight:bold">${escapeHtml(actionText)}</a></p>`,
      '<p style="font-size:12px;line-height:1.6;color:#a1a1aa">If you did not request this, you can ignore this email.</p>',
      '</div></body></html>',
    ].join(''),
    text: `${title}\n\n${description}\n\n${actionText}: ${actionLink}\n\nIf you did not request this, you can ignore this email.`,
  };
}

function isDuplicateUserError(error: { code?: string; message: string }): boolean {
  return (
    error.code === 'user_already_exists' ||
    /already (?:been )?(?:registered|exists)/i.test(error.message)
  );
}

function isMissingUserError(error: { code?: string; message: string }): boolean {
  return error.code === 'user_not_found' || /user (?:was )?not found/i.test(error.message);
}

export function createAuthEmailService() {
  const providerName = process.env.EMAIL_PROVIDER?.trim().toLowerCase() || 'resend';
  const provider = createEmailProvider(providerName);
  const admin = createSupabaseAdminClient();
  const redirectTo = getEmailRedirectUrl();

  return {
    async sendSignupConfirmation(email: string, password: string, fullName?: string): Promise<void> {
      const { data, error } = await admin.auth.admin.generateLink({
        type: 'signup',
        email,
        password,
        options: {
          redirectTo,
          data: fullName ? { full_name: fullName } : undefined,
        },
      });

      if (error) {
        if (isDuplicateUserError(error)) return;
        throw new Error(`Supabase could not create the signup link: ${error.message}`);
      }

      await provider.send({
        to: email,
        ...createEmailContent(
          'Verify your PaperBuild account',
          'Use this link to verify your email address and finish creating your PaperBuild account.',
          data.properties.action_link,
          'Verify email'
        ),
      });
    },

    async sendSignInLink(email: string): Promise<void> {
      const { data, error } = await admin.auth.admin.generateLink({
        type: 'magiclink',
        email,
        options: { redirectTo },
      });

      if (error) {
        if (isMissingUserError(error)) return;
        throw new Error(`Supabase could not create the sign-in link: ${error.message}`);
      }

      await provider.send({
        to: email,
        ...createEmailContent(
          'Your PaperBuild sign-in link',
          'Use this one-time link to verify your email and securely sign in to PaperBuild.',
          data.properties.action_link,
          'Sign in to PaperBuild'
        ),
      });
    },

    async sendPasswordRecovery(email: string): Promise<void> {
      const { data, error } = await admin.auth.admin.generateLink({
        type: 'recovery',
        email,
        options: { redirectTo },
      });

      if (error) {
        if (isMissingUserError(error)) return;
        throw new Error(`Supabase could not create the password reset link: ${error.message}`);
      }

      await provider.send({
        to: email,
        ...createEmailContent(
          'Reset your PaperBuild password',
          'Use this link to choose a new password for your PaperBuild account.',
          data.properties.action_link,
          'Reset password'
        ),
      });
    },
  };
}
