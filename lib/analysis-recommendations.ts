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
  whyItMatters: string;
  steps: readonly string[];
  draftWording: string;
};

export type GroundingRejectionReason = "no_exact_source_evidence" | "no_relevant_anchor" | "mixed_rejections";
export type GroundingDiagnostics = {
  candidateCount: number;
  groundedCount: number;
  rejectedNoEvidence: number;
  rejectedNoAnchor: number;
  resumeQuoteMismatchCount: number;
  jobDescriptionQuoteMismatchCount: number;
  rejectionReason: GroundingRejectionReason | null;
};

export type CandidateGroundingDiagnostic = {
  index: number;
  rejectionReason: "no_valid_source_evidence" | "no_meaningful_anchor_overlap" | null;
  resumeQuotePresent: boolean;
  resumeQuoteMatched: boolean;
  jobDescriptionQuotePresent: boolean;
  jobDescriptionQuoteChecked: boolean;
  jobDescriptionQuoteMatched: boolean;
  validSourceEvidence: boolean;
  anchorOverlapCount: number;
  anchorFieldsChecked: ("title" | "details" | "whyItMatters" | "steps")[];
  anchorFieldsMatched: ("title" | "details" | "whyItMatters" | "steps")[];
};

function normalizeEvidence(value: string) {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function validateSourceQuote(quote: string | null, source: string) {
  if (!quote?.trim()) return { evidence: null, mismatch: false };
  const found = normalizeEvidence(source).includes(normalizeEvidence(quote));
  return { evidence: found ? quote.trim() : null, mismatch: !found };
}

type AnchorField = "title" | "details" | "whyItMatters" | "steps";
type AnchorMatchDetails = { overlapCount: number; fields: AnchorField[] };

function getRelevantAnchorMatches(item: RecommendationSignals, resumeEvidence: string | null, jobDescriptionEvidence: string | null): AnchorMatchDetails {
  const stopWords = new Set(["about", "after", "also", "and", "are", "because", "from", "into", "only", "that", "their", "this", "with", "your"]);
  const sourceText = (resumeEvidence ?? "") + " " + (jobDescriptionEvidence ?? "");
  const sourceTerms = sourceText.toLocaleLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const anchors: { field: AnchorField; text: string }[] = [
    { field: "title", text: item.title },
    { field: "details", text: item.details },
    { field: "whyItMatters", text: item.whyItMatters },
    { field: "steps", text: item.steps.join(" ") },
  ];
  const allOverlaps: string[] = [];
  const fields: AnchorField[] = [];
  for (const anchor of anchors) {
    const actionTerms = anchor.text.toLocaleLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
    const meaningfulTerms = new Set(actionTerms.filter((term) => !stopWords.has(term)));
    const overlaps = sourceTerms.filter((term) => meaningfulTerms.has(term)).filter((term, index, terms) => terms.indexOf(term) === index);
    for (const term of overlaps) if (!allOverlaps.includes(term)) allOverlaps.push(term);
    if (overlaps.length > 0) fields.push(anchor.field);
  }
  return { overlapCount: allOverlaps.length, fields };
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

/** Validate quotes and textual anchors, then rank accepted items with safe aggregate diagnostics. */
export function analyzeAndRankRecommendations<T extends RecommendationSignals>(
  recommendations: T[],
  resumeText: string,
  jobDescription: string,
) {
  const diagnostics: GroundingDiagnostics = {
    candidateCount: recommendations.length,
    groundedCount: 0,
    rejectedNoEvidence: 0,
    rejectedNoAnchor: 0,
    resumeQuoteMismatchCount: 0,
    jobDescriptionQuoteMismatchCount: 0,
    rejectionReason: null,
  };

  const candidateDiagnostics: CandidateGroundingDiagnostic[] = [];
  const grounded = recommendations.flatMap((item, index) => {
    const resumeQuote = validateSourceQuote(item.resumeEvidence, resumeText);
    const jobDescriptionQuote = jobDescription
      ? validateSourceQuote(item.jobDescriptionEvidence, jobDescription)
      : { evidence: null, mismatch: false };

    if (resumeQuote.mismatch) diagnostics.resumeQuoteMismatchCount += 1;
    if (jobDescriptionQuote.mismatch) diagnostics.jobDescriptionQuoteMismatchCount += 1;

    const resumeEvidence = resumeQuote.evidence;
    const jobDescriptionEvidence = jobDescriptionQuote.evidence;
    const validSourceEvidence = Boolean(resumeEvidence || jobDescriptionEvidence);
    if (!validSourceEvidence) {
      diagnostics.rejectedNoEvidence += 1;
      candidateDiagnostics.push({
        index,
        rejectionReason: "no_valid_source_evidence",
        resumeQuotePresent: Boolean(item.resumeEvidence?.trim()),
        resumeQuoteMatched: Boolean(resumeEvidence),
        jobDescriptionQuotePresent: Boolean(item.jobDescriptionEvidence?.trim()),
        jobDescriptionQuoteChecked: Boolean(jobDescription),
        jobDescriptionQuoteMatched: Boolean(jobDescriptionEvidence),
        validSourceEvidence: false,
        anchorOverlapCount: 0,
        anchorFieldsChecked: [],
        anchorFieldsMatched: [],
      });
      return [];
    }

    const anchorMatches = getRelevantAnchorMatches(item, resumeEvidence, jobDescriptionEvidence);
    if (anchorMatches.overlapCount === 0) {
      diagnostics.rejectedNoAnchor += 1;
      candidateDiagnostics.push({
        index,
        rejectionReason: "no_meaningful_anchor_overlap",
        resumeQuotePresent: Boolean(item.resumeEvidence?.trim()),
        resumeQuoteMatched: Boolean(resumeEvidence),
        jobDescriptionQuotePresent: Boolean(item.jobDescriptionEvidence?.trim()),
        jobDescriptionQuoteChecked: Boolean(jobDescription),
        jobDescriptionQuoteMatched: Boolean(jobDescriptionEvidence),
        validSourceEvidence: true,
        anchorOverlapCount: 0,
        anchorFieldsChecked: ["title", "details", "whyItMatters", "steps"],
        anchorFieldsMatched: [],
      });
      return [];
    }

    candidateDiagnostics.push({
      index,
      rejectionReason: null,
      resumeQuotePresent: Boolean(item.resumeEvidence?.trim()),
      resumeQuoteMatched: Boolean(resumeEvidence),
      jobDescriptionQuotePresent: Boolean(item.jobDescriptionEvidence?.trim()),
      jobDescriptionQuoteChecked: Boolean(jobDescription),
      jobDescriptionQuoteMatched: Boolean(jobDescriptionEvidence),
      validSourceEvidence: true,
      anchorOverlapCount: anchorMatches.overlapCount,
      anchorFieldsChecked: ["title", "details", "whyItMatters", "steps"],
      anchorFieldsMatched: anchorMatches.fields,
    });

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
    diagnostics.groundedCount += 1;
    return [{ ...groundedItem, priority: priorityForScore(score), score }];
  });

  if (diagnostics.groundedCount === 0) {
    diagnostics.rejectionReason = diagnostics.rejectedNoEvidence > 0 && diagnostics.rejectedNoAnchor > 0
      ? "mixed_rejections"
      : diagnostics.rejectedNoEvidence > 0 ? "no_exact_source_evidence" : "no_relevant_anchor";
  }

  const ranked = grounded
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.score - a.item.score || a.index - b.index)
    .map(({ item }) => {
      const { score: _score, ...recommendation } = item;
      return recommendation;
    });

  return { recommendations: ranked, diagnostics, candidateDiagnostics };
}

/** Validate and rank grounded recommendations. */
export function groundAndRankRecommendations<T extends RecommendationSignals>(
  recommendations: T[],
  resumeText: string,
  jobDescription: string,
) {
  return analyzeAndRankRecommendations(recommendations, resumeText, jobDescription).recommendations;
}

/** Compatibility helper for callers that only need the legacy priority order. */
export function sortRecommendations<T extends { priority: Priority }>(recommendations: T[]) {
  const priorityOrder: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };
  return [...recommendations].sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
}
