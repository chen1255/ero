export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

interface ApiEnvelope<T> {
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: {
    requestId?: string;
    serverTime?: string;
  };
}

export interface ApiFetchResult<T> {
  data: T;
  serverTime?: string;
  requestId?: string;
  idempotentReplayed: boolean;
}

export function generateIdempotencyKey(prefix = "req"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function apiFetch<T>(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    idempotencyKey?: string;
  },
): Promise<ApiFetchResult<T>> {
  const headers: Record<string, string> = {
    ...(options?.headers ?? {}),
  };

  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options?.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const res = await fetch(path, {
    method: options?.method ?? "GET",
    headers,
    credentials: "same-origin",
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let envelope: ApiEnvelope<T> | null = null;
  try {
    envelope = (await res.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiClientError(
      res.status,
      "INVALID_RESPONSE",
      `Server returned HTTP ${res.status}`,
    );
  }

  if (!res.ok || envelope.error) {
    throw new ApiClientError(
      res.status,
      envelope.error?.code ?? "REQUEST_FAILED",
      envelope.error?.message ?? `Request failed with HTTP ${res.status}`,
      envelope.error?.details,
      envelope.meta?.requestId,
    );
  }

  return {
    data: envelope.data as T,
    serverTime: envelope.meta?.serverTime,
    requestId: envelope.meta?.requestId,
    idempotentReplayed: res.headers.get("x-idempotent-replayed") === "true",
  };
}
