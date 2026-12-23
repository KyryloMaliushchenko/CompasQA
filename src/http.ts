/**
 * HTTP behaviour shared by every integration: a timeout (Node's fetch has none, so a hung
 * connection would hang a skill indefinitely), retries for rate limits and transient
 * failures, and one error shape that carries the status and the response body.
 *
 * The retry policy is deliberately asymmetric, because a request that timed out may still
 * have been processed:
 * - 429 is always retried — the server refused the request outright, nothing was applied.
 * - 502/503/504, timeouts and network errors are retried only for idempotent requests
 *   (GET/HEAD/PUT/DELETE, or a read-only POST such as a search, marked `idempotent: true`).
 *   Repeating a POST that creates something after a timeout could create it twice.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface HttpOptions {
  /** Prefix for error messages, e.g. "QMetry API (teststeps)". */
  label: string;
  timeoutMs?: number;
  /** Total attempts, including the first one. */
  attempts?: number;
  /** Marks a POST as safe to repeat (searches, counts). */
  idempotent?: boolean;
}

const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]);
const TRANSIENT_STATUSES = new Set([502, 503, 504]);
const MAX_RETRY_DELAY_MS = 30_000;

function retryDelayMs(response: Response | null, attempt: number): number {
  const header = response?.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.min(seconds * 1000, MAX_RETRY_DELAY_MS);
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.min(Math.max(date - Date.now(), 0), MAX_RETRY_DELAY_MS);
  }
  return Math.min(1000 * 2 ** (attempt - 1), 8000);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends the request and returns the response if it is 2xx; throws HttpError otherwise. */
export async function request(
  url: string,
  init: RequestInit,
  options: HttpOptions,
): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const idempotent = options.idempotent ?? IDEMPOTENT_METHODS.has(method);
  const attempts = options.attempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 30_000;

  for (let attempt = 1; ; attempt++) {
    let response: Response;

    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      if (idempotent && attempt < attempts) {
        await sleep(retryDelayMs(null, attempt));
        continue;
      }
      const reason =
        error instanceof Error && error.name === "TimeoutError"
          ? `timed out after ${timeoutMs} ms`
          : `failed: ${networkFailure(error)}`;
      throw new Error(
        `${options.label}: request ${reason}` +
          (idempotent ? "" : " — it may or may not have been applied, check before retrying"),
      );
    }

    if (response.ok) return response;

    const retryable =
      response.status === 429 || (idempotent && TRANSIENT_STATUSES.has(response.status));

    if (retryable && attempt < attempts) {
      await response.body?.cancel();
      await sleep(retryDelayMs(response, attempt));
      continue;
    }

    const body = await response.text();
    throw new HttpError(
      response.status,
      body,
      `${options.label} returned ${response.status} ${response.statusText}: ${body}`,
    );
  }
}

/** Sees each JSON answer as it arrives: method, URL and the parsed body. */
export type JsonObserver = (method: string, url: string, body: unknown) => void;

let jsonObserver: JsonObserver | null = null;

/**
 * Lets `tool:check` describe the shape of what a tool answered (src/testManagement/check.ts),
 * which it does from the bodies alone and never stores a value of. Null stops it. Nothing else
 * should watch: this sees every answer of the process, Jira's included.
 */
export function observeJsonResponses(observer: JsonObserver | null): void {
  jsonObserver = observer;
}

export async function requestJson<T>(
  url: string,
  init: RequestInit,
  options: HttpOptions,
): Promise<T> {
  const response = await request(url, init, options);
  const body: unknown = await response.json();
  jsonObserver?.((init.method ?? "GET").toUpperCase(), url, body);
  return body as T;
}

/**
 * Node's fetch says only "fetch failed"; what failed — a name that does not resolve, a refused
 * connection, a certificate — is the code of its cause, and that is the part a person can act on.
 */
function networkFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { cause?: { code?: unknown } })?.cause?.code;
  return typeof code === "string" && !message.includes(code) ? `${message} (${code})` : message;
}
