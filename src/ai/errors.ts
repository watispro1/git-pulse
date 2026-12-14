export class AIUnavailableError extends Error {
  constructor(
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'AIUnavailableError';
  }
}
