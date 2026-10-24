/** Keep enough room for GPT-OSS reasoning plus the validated JSON report. */
export const GROQ_MAX_COMPLETION_TOKENS = 16_384;

export type GroqCompletionState =
  | { kind: "token-limit" }
  | { kind: "empty" }
  | { kind: "content"; content: string };

export function inspectGroqCompletion(finishReason: unknown, content: unknown): GroqCompletionState {
  if (typeof finishReason === "string" && ["length", "max_tokens", "max_completion_tokens"].includes(finishReason.toLowerCase())) {
    return { kind: "token-limit" };
  }
  if (typeof content !== "string" || !content.trim()) return { kind: "empty" };
  return { kind: "content", content };
}