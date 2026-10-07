export type ErrorCode =
  | 'unauthorized' | 'not_found' | 'form_exists' | 'conflict'
  | 'queue_only' | 'not_supported' | 'invalid_body' | 'source_blocked' | 'internal';

const STATUS: Record<ErrorCode, number> = {
  unauthorized: 401, not_found: 404, form_exists: 409, conflict: 409,
  queue_only: 405, not_supported: 405, invalid_body: 400, source_blocked: 403, internal: 500,
};

export class ContractError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode) {
    super(code);
    this.name = 'ContractError';
    this.status = STATUS[code];
  }
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export function errorResponse(err: ContractError): Response {
  return json(err.status, { error: err.code });
}
