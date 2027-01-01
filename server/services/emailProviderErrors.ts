export class EmailProviderConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailProviderConfigurationError';
  }
}
