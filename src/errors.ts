export type ErrorCode =
  | "OPENROUTER"
  | "OPENROUTER_FAILED"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "KEY_REVOKED"
  | "USER_BLOCKED"
  | "VALIDATION_ERROR"
  | "TEMPLATE_NOT_FOUND"
  | "TEMPLATE_DISABLED"
  | "QUOTA_EXCEEDED"
  | "RATE_LIMITED"
  | "GATE_CLOSED"
  | "JOB_NOT_FOUND"
  | "NOT_READY"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "INTERNAL";

export class GateError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    status: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "GateError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function errorBody(err: GateError) {
  return {
    ok: false as const,
    error: {
      code: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    },
  };
}

export function okBody<T>(data: T) {
  return { ok: true as const, data };
}
