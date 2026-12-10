// Typed RPC client — standalone replacement for
// `createActionClient` from `@hatch/space-sdk/client`.
//
// Same wire contract the app already speaks: POST `/actions` with JSON
// `{ action, args, actionCallId }`; success body is `{ data }`; a truthy
// `error` field (or a non-OK status) throws `SpaceActionError` with a
// readable message, the HTTP status, the server's `code`, and the zod
// `issues` when the request failed schema validation.
//
// Dropped, because they only exist inside Muse's host: the auth-refresh
// replay, the space-unavailable latch, the cross-viewer invalidation
// bridge, and the viewer context. A failed network request here still
// means what it meant there: the outcome is unknown, so the error says to
// reload and check before trying again.

import type { ActionsModule } from "../../../server/src/sdk";
import { requestSchemaIssues, requestSchemaMessage } from "./request-issues";

/** Error thrown when an action call fails. Carries the HTTP status so the retry policy can tell a permanent client error (4xx) apart from retryable failures. */
export class SpaceActionError extends Error {
  status: number;
  retryAfterMs?: number;
  retrySafe: boolean;
  code?: string;
  issues: { path: string[]; message: string }[];
  detail: string;

  constructor(
    message: string,
    status: number,
    retryAfterMs?: number,
    retrySafe = false,
    code?: string,
    issues: { path: string[]; message: string }[] = [],
    detail: string = message,
  ) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.retrySafe = retrySafe;
    this.code = code;
    this.issues = issues;
    this.detail = detail;
    this.name = "SpaceActionError";
  }
}

// Actions can write even when invoked by useQuery. A failed connection or
// gateway response cannot prove that the handler did not commit a write.
export const PERMANENT_ACTION_STATUSES = new Set([400, 401, 403, 404, 409, 413, 415, 422]);

/** Retries after the first failure for a retryable action error. */
export const MAX_ACTION_RETRIES = 3;

const RETRY_BASE_MS = 1_000;
const RETRY_CAP_MS = 30_000;

/** Default retry predicate for action queries: retry only explicit pre-invocation failures, with bounded backoff. */
export function shouldRetryAction(failureCount: number, error: unknown): boolean {
  if (error instanceof SpaceActionError && PERMANENT_ACTION_STATUSES.has(error.status)) {
    return false;
  }
  return error instanceof SpaceActionError && error.retrySafe && failureCount < MAX_ACTION_RETRIES;
}

/** Retry delay for action queries: exponential backoff with full jitter, honoring the server's `Retry-After` as a floor. */
export function actionRetryDelay(failureCount: number, error: unknown): number {
  const ceiling = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** failureCount);
  const floor =
    error instanceof SpaceActionError && error.retryAfterMs != null
      ? Math.min(RETRY_CAP_MS, Math.max(0, error.retryAfterMs))
      : 0;
  // Wait at least as long as the server asked, then add full jitter on top.
  return floor + Math.random() * ceiling;
}

export type ApiRequest<C, K extends keyof C> = C[K] extends (args: infer A) => unknown ? A : never;
export type ApiResponse<C, K extends keyof C> = C[K] extends (...args: any[]) => Promise<infer R> ? R : never;

export type ActionClient<A extends ActionsModule> = {
  [K in keyof A]: (
    args: A[K] extends { request: infer R } ? (R extends { _output: infer O } ? O : never) : never,
  ) => Promise<A[K] extends { response: infer R } ? (R extends { _output: infer O } ? O : never) : never>;
};

const DEFAULT_ENDPOINT = "./actions";

function resolveEndpoint(relative: string): string {
  const href = globalThis.location?.href;
  if (typeof href !== "string" || href.length === 0) {
    return relative;
  }
  const base = new URL(href);
  base.hash = "";
  base.search = "";
  return new URL(relative, base).toString();
}

function createActionCallId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `majik-room-action-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

const RETRY_MESSAGE = "Something went wrong. Please try again.";
const BUSY_MESSAGE = "The app is busy right now. Please try again in a moment.";
// The same sentence the Muse runtime sent with `action_outcome_unknown`.
const OUTCOME_UNKNOWN_MESSAGE =
  "The app could not confirm the result. Reload to check your changes before trying again.";

export interface CreateActionClientOptions {
  endpoint?: string;
  fetch?: typeof fetch;
}

export function createActionClient<A extends ActionsModule>(options: CreateActionClientOptions = {}): ActionClient<A> {
  const endpoint = options.endpoint ?? resolveEndpoint(DEFAULT_ENDPOINT);
  const fetchImpl = options.fetch ?? globalThis.fetch;

  const callAction = (action: string, args: unknown, actionCallId: string) =>
    fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-request-id": actionCallId,
      },
      body: JSON.stringify({ action, args: args ?? {}, actionCallId }),
    });

  const readActionData = async (response: Response, name: string): Promise<unknown> => {
    const body = (await response.json()) as { error?: unknown; data?: unknown };
    if (body && typeof body === "object" && "error" in body && body.error) {
      throw new Error(`action ${name} error: ${String(body.error)}`);
    }
    return body.data;
  };

  return new Proxy({} as ActionClient<A>, {
    get(_target, name) {
      // Symbol keys and promise-protocol property names (then/catch/finally)
      // must NOT resolve to a phantom action: if `then` returned a
      // function, any accidental `await client` would see a thenable and
      // call it with (resolve, reject) as its args — firing a network POST
      // to a non-existent action named "then".
      if (typeof name !== "string") {
        return undefined;
      }
      if (name === "then" || name === "catch" || name === "finally") {
        return undefined;
      }
      const invokeAction = async (args: unknown): Promise<unknown> => {
        const actionCallId = createActionCallId();
        const response = await callAction(name, args, actionCallId);
        if (!response.ok) {
          const body = await readActionErrorBody(response);
          throw failedActionError(name, "failed", response, body);
        }
        return readActionData(response, name);
      };
      // A network drop arrives as a plain error. The request may already
      // have run, so it reads like any outcome we can't confirm; `detail`
      // keeps the original text.
      return (args: unknown) =>
        invokeAction(args).catch((error: unknown) => {
          if (error instanceof SpaceActionError) throw error;
          throw new SpaceActionError(OUTCOME_UNKNOWN_MESSAGE, 0, undefined, false, undefined, [], String(error));
        });
    },
  });
}

function failedActionError(name: string, failure: string, response: Response, body: unknown): SpaceActionError {
  const issues = requestSchemaIssues(body);
  const detail = actionFailureDetail(name, failure, response.status, body);
  return new SpaceActionError(
    issues.length > 0 ? requestSchemaMessage(issues) : actionFailureMessage(response.status, body),
    response.status,
    parseRetryAfterMs(response),
    isActionRetrySafe(body),
    actionErrorCode(body),
    issues,
    detail,
  );
}

function isActionRetrySafe(body: unknown): boolean {
  return body !== null && typeof body === "object" && "retrySafe" in body && (body as { retrySafe?: unknown }).retrySafe === true;
}

/**
 * A shown refusal keeps the host's own sentence, and so does the action's
 * own error ("That slot is already booked at 10:30"). A crash or database
 * error, which the server names by its type ("TypeError: …"), or a server
 * that can't be reached becomes a plain retry message; a result the server
 * could not confirm asks the person to reload before trying again.
 */
function actionFailureMessage(status: number, body: unknown): string {
  const text = actionErrorText(body);
  const code = actionErrorCode(body);
  if (code === "action_outcome_unknown") {
    return OUTCOME_UNKNOWN_MESSAGE;
  }
  // The server runs the handler before it validates the response, so the write may have happened.
  if (text !== undefined && /^response validation failed\b/.test(text)) {
    return OUTCOME_UNKNOWN_MESSAGE;
  }
  if (status < 502 && text !== undefined && isActionsOwnMessage(text)) {
    return text;
  }
  return status === 429 || status >= 502 ? BUSY_MESSAGE : RETRY_MESSAGE;
}

function actionFailureDetail(name: string, failure: string, status: number, body: unknown): string {
  const text = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return `action ${name} ${failure}: ${status} ${text}`;
}

function actionErrorText(body: unknown): string | undefined {
  const error =
    body !== null && typeof body === "object" && "error" in body ? (body as { error?: unknown }).error : undefined;
  const message = typeof error === "string" ? error : (error as { message?: unknown } | undefined)?.message;
  return typeof message === "string" ? message.replace(/^Error: /, "").trim() : undefined;
}

// What the server sends for a crash, a rejected request or a database failure.
const CRASH_TEXT = /^[A-Za-z]*(?:Error|Exception)\b|^invalid args\b|^Failed query\b|^\s*[{[]|\bat \S+:\d+:\d+/;

function isActionsOwnMessage(text: string): boolean {
  return text.length > 0 && text.length <= 500 && !text.includes("\n") && !CRASH_TEXT.test(text);
}

function actionErrorCode(body: unknown): string | undefined {
  if (body === null || typeof body !== "object") {
    return undefined;
  }
  if ("code" in body && typeof (body as { code?: unknown }).code === "string") {
    return (body as { code: string }).code;
  }
  return undefined;
}

// Parse a `Retry-After` response header (RFC 7231 delta-seconds or HTTP-date)
// into milliseconds-from-now. Returns undefined when absent/unparseable.
function parseRetryAfterMs(response: Response): number | undefined {
  const raw = response.headers.get("retry-after");
  if (raw == null) {
    return undefined;
  }
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

async function readActionErrorBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) {
    return "";
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
