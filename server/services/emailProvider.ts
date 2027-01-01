import { createResendEmailProvider } from './resendEmailProvider.ts';
import { EmailProviderConfigurationError } from './emailProviderErrors.ts';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}

const providerFactories: Record<string, () => EmailProvider> = {
  resend: createResendEmailProvider,
};

export function createEmailProvider(name: string): EmailProvider {
  const factory = providerFactories[name];
  if (!factory) {
    throw new EmailProviderConfigurationError(
      `Unsupported EMAIL_PROVIDER "${name}". Register an email provider adapter before selecting it.`
    );
  }
  return factory();
}
