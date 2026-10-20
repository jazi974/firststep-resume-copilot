export type Priority = "High" | "Medium" | "Low";

export type ResumeAnalysis = {
  resumeQualityScore: number;
  jobMatchScore: number | null;
  summary: string;
  matchedSkills: string[];
  missingSkills: string[];
  strengths: string[];
  weaknesses: string[];
  recommendations: { priority: Priority; title: string; details: string }[];
};

export type AnalysisResponse = {
  analysis: ResumeAnalysis;
  filename: string;
  analyzedAt: string;
  truncated: boolean;
  mode: "job-match" | "general-review";
};
