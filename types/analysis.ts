export type Priority = "High" | "Medium" | "Low";
export type ClaimCheck = {
  category: "Metric" | "Achievement" | "Leadership" | "Certification" | "Technical claim";
  claim: string;
  status: "Needs verification" | "Insufficient supporting detail";
  resumeSupport: string;
  reason: string;
  helpfulContext: string;
};
export type Recommendation = {
  priority: Priority;
  jobRelevance: "high" | "medium" | "low" | "general";
  gapImportance: "high" | "medium" | "low";
  /** Exact source quotation validated against the supplied resume text. */
  resumeEvidence: string | null;
  /** Exact source quotation validated against the supplied job description. */
  jobDescriptionEvidence: string | null;
  title: string;
  /** Retained as the concise gap statement for compatibility with existing report data. */
  details: string;
  whyItMatters: string;
  steps: string[];
  draftWording: string;
  completionChecklist: string[];
  effortEstimate: "15–30 minutes" | "30–60 minutes" | "1–2 hours" | "2+ hours";
  actionType: "add-evidence" | "develop-skill";
};

export type ResumeAnalysis = {
  resumeQualityScore: number;
  jobMatchScore: number | null;
  summary: string;
  matchedSkills: string[];
  missingSkills: string[];
  strengths: string[];
  weaknesses: string[];
  claimChecks: ClaimCheck[];
  recommendations: Recommendation[];
};

export type AnalysisResponse = {
  analysis: ResumeAnalysis;
  filename: string;
  analyzedAt: string;
  truncated: boolean;
  mode: "job-match" | "general-review";
};
