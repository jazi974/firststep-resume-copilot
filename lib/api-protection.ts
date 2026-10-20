import { isIP } from "node:net";

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_REQUESTS = 5;
const MAX_RATE_LIMIT_ENTRIES = 10_000;

function positiveInteger(value: string | undefined, fallback: number, ceiling: number) {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, ceiling) : fallback;
}

export const ANALYZE_RATE_LIMIT_WINDOW_MS = positiveInteger(
  process.env.ANALYZE_RATE_LIMIT_WINDOW_MS,
  DEFAULT_WINDOW_MS,
  24 * 60 * 60 * 1000,
);
export const ANALYZE_RATE_LIMIT_MAX = positiveInteger(
  process.env.ANALYZE_RATE_LIMIT_MAX,
  DEFAULT_MAX_REQUESTS,
  100,
);

export function isSameOriginRequest(request: Request, production = process.env.NODE_ENV === "production") {
  const originHeader = request.headers.get("origin");
  const hostHeader = request.headers.get("host");
  if (!originHeader || !hostHeader || originHeader === "null") return false;

  try {
    const origin = new URL(originHeader);
    if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) return false;
    if (origin.host.toLowerCase() !== hostHeader.trim().toLowerCase()) return false;
    if (production) return origin.protocol === "https:";
    return origin.protocol === new URL(request.url).protocol;
  } catch {
    return false;
  }
}

/** Render documents x-forwarded-for as the source for client IPs. Do not use
 * forwarded headers on other hosts unless their proxy behavior is verified. */
export function getClientRateLimitKey(request: Request, isRender = process.env.RENDER === "true") {
  if (!isRender) return "local-development";
  const forwarded = request.headers.get("x-forwarded-for");
  const address = forwarded?.split(",", 1)[0]?.trim();
  return address && isIP(address) ? address : null;
}

export class InMemoryRateLimiter {
  private readonly requests = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(
    limit = ANALYZE_RATE_LIMIT_MAX,
    windowMs = ANALYZE_RATE_LIMIT_WINDOW_MS,
    now: () => number = Date.now,
  ) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  consume(key: string) {
    const now = this.now();
    let entry = this.requests.get(key);
    if (!entry || entry.resetAt <= now) {
      this.requests.forEach((value, entryKey) => {
        if (value.resetAt <= now) this.requests.delete(entryKey);
      });
      if (!entry && this.requests.size >= MAX_RATE_LIMIT_ENTRIES) {
        return { allowed: false, retryAfterSeconds: 60 };
      }
      entry = { count: 0, resetAt: now + this.windowMs };
      this.requests.set(key, entry);
    }
    if (entry.count >= this.limit) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
    }
    entry.count += 1;

    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export const analysisRateLimiter = new InMemoryRateLimiter();

export function checkContentLength(value: string | null, maxBytes: number) {
  if (value === null) return "ok" as const;
  if (!/^\d+$/.test(value.trim())) return "invalid" as const;
  return Number(value) > maxBytes ? "too-large" as const : "ok" as const;
}

export async function readBoundedRequestBody(request: Request, maxBytes: number) {
  const declared = checkContentLength(request.headers.get("content-length"), maxBytes);
  if (declared === "too-large") throw new Error("body-too-large");
  if (declared === "invalid") throw new Error("invalid-content-length");
  if (!request.body) throw new Error("empty-body");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("body-too-large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export function configuredCharacterLimit(value: string | undefined, fallback: number, hardMaximum: number) {
  return positiveInteger(value, fallback, hardMaximum);
}

export function validateAnalysisTextLimits(resumeText: string, jobDescription: string, resumeLimit: number, jobLimit: number) {
  if (resumeText.length > resumeLimit) return "resume-too-large" as const;
  if (jobDescription.length > jobLimit) return "job-description-too-large" as const;
  return null;
}
