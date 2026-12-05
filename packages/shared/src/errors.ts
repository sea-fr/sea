export class SeaError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(`[Sea:${code}] ${message}`, options);
    this.name = 'SeaError';
    this.code = code;
  }
}

export class SeaReactiveCycleError extends SeaError {
  readonly iterations: number;

  constructor(iterations: number, detail?: string) {
    super(
      'REACTIVE_CYCLE',
      `Maximum reactive flush iterations (${iterations}) exceeded. Check for an effect that unconditionally writes to a signal it reads.${detail ? ` (${detail})` : ''}`
    );
    this.name = 'SeaReactiveCycleError';
    this.iterations = iterations;
  }
}

export class SeaOwnerError extends SeaError {
  constructor(message: string) {
    super('OWNER_ERROR', message);
    this.name = 'SeaOwnerError';
  }
}
