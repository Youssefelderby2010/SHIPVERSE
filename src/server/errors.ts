export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export function isConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('unique constraint') ||
    msg.includes('foreign key constraint') ||
    msg.includes('check constraint') ||
    msg.includes('constraint failed')
  );
}
