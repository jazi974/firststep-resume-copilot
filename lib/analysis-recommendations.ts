import type { Priority } from "../types/analysis";

type RecommendationSignals = {
  priority: Priority;
  jobRelevance: "high" | "medium" | "low" | "general";
  gapImportance: "high" | "medium" | "low";
  resumeEvidence: string | null;
  jobDescriptionEvidence: string | null;
  actionType: "add-evidence" | "develop-skill";
  title: string;
  details: string;
  draftWording: string;
};

function normalizeEvidence(value: string) {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function exactSourceQuote(quote: string | null, source: string) {
  if (!quote?.trim()) return null;
  return normalizeEvidence(source).includes(normalizeEvidence(quote)) ? quote.trim() : null;
}

function hasRelevantAnchor(item: RecommendationSignals, resumeEvidence: string | null, jobDescriptionEvidence: string | null) {
  const stopWords = new Set(["about", "after", "also", "and", "are", "because", "from", "into", "only", "that", "their", "this", "with", "your"]);
  const actionTerms = `${item.title} ${item.details}`.toLocaleLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const meaningfulTerms = new Set(actionTerms.filter((term) => !stopWords.has(term)));
  const sourceTerms = `${resumeEvidence ?? ""} ${jobDescriptionEvidence ?? ""}`.toLocaleLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  return sourceTerms.some((term) => meaningfulTerms.has(term));
}

function evidenceGapScore(hasResumeEvidence: boolean) {
  return hasResumeEvidence ? 0 : 2;
}

function recommendationScore(item: RecommendationSignals) {
  const relevance = { high: 4, medium: 3, low: 1, general: 2 }[item.jobRelevance];
  const gap = { high: 3, medium: 2, low: 1 }[item.gapImportance];
  return relevance + gap + evidenceGapScore(Boolean(item.resumeEvidence));
}

function priorityForScore(score: number): Priority {
  if (score >= 8) return "High";
  if (score >= 5) return "Medium";
  return "Low";
}

/** Validate evidence anchors, replace free-form drafts with safe source-grounded text, and rank deterministically. */
export function groundAndRankRecommendations<T extends RecommendationSignals>(
  recommendations: T[],
  resumeText: string,
  jobDescription: string,
) {
  const grounded = recommendations.flatMap((item) => {
    const resumeEvidence = exactSourceQuote(item.resumeEvidence, resumeText);
    const jobDescriptionEvidence = jobDescription
      ? exactSourceQuote(item.jobDescriptionEvidence, jobDescription)
      : null;

    if ((!resumeEvidence && !jobDescriptionEvidence) || !hasRelevantAnchor(item, resumeEvidence, jobDescriptionEvidence)) return [];

    const jobRelevance = !jobDescription
      ? "general" as const
      : jobDescriptionEvidence
        ? item.jobRelevance === "general" ? "low" as const : item.jobRelevance
        : "low" as const;

    const safeDraft = item.actionType === "develop-skill"
      ? "After completing [a learning activity or project], I applied [specific method actually used] to [project you completed]."
      : resumeEvidence
        ? `${resumeEvidence} [Add only verified context requested by this action, such as your contribution or method.]`
        : "[Add a specific example from your experience only if accurate: [your contribution], [tool actually used], and [verified outcome].]";

    const groundedItem = {
      ...item,
      jobRelevance,
      resumeEvidence,
      jobDescriptionEvidence,
      draftWording: safeDraft,
      priority: item.priority,
    };
    const score = recommendationScore(groundedItem);
    return [{ ...groundedItem, priority: priorityForScore(score), score }];
  });

  return grounded
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.score - a.item.score || a.index - b.index)
    .map(({ item }) => {
      const { score: _score, ...recommendation } = item;
      return recommendation;
    });
}

/** Compatibility helper for callers that only need the legacy priority order. */
export function sortRecommendations<T extends { priority: Priority }>(recommendations: T[]) {
  const priorityOrder: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };
  return [...recommendations].sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
}

export function isCompletionTokenLimit(finishReason: unknown) {
  return typeof finishReason === "string" && ["length", "max_tokens", "max_completion_tokens"].includes(finishReason.toLowerCase());
}