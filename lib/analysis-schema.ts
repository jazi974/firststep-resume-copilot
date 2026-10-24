import { z } from "zod";

export const structuredRecommendationSchema = z.object({
    priority: z.enum(["High", "Medium", "Low"]),
    jobRelevance: z.enum(["high", "medium", "low", "general"]),
    gapImportance: z.enum(["high", "medium", "low"]),
    resumeEvidence: z.string().trim().min(1).max(300).nullable(),
    jobDescriptionEvidence: z.string().trim().min(1).max(220).nullable(),
    title: z.string().trim().min(1).max(120),
    details: z.string().trim().min(1).max(450),
    whyItMatters: z.string().trim().min(1).max(350),
    steps: z.array(z.string().trim().min(1).max(300)).min(2).max(5),
    draftWording: z.string().trim().min(1).max(500),
    completionChecklist: z.array(z.string().trim().min(1).max(180)).min(2).max(5),
    effortEstimate: z.enum(["15–30 minutes", "30–60 minutes", "1–2 hours", "2+ hours"]),
    actionType: z.enum(["add-evidence", "develop-skill"]),
  }).strict();

const legacyRecommendationSchema = z.object({
    priority: z.enum(["High", "Medium", "Low"]),
    title: z.string().trim().min(1).max(120),
    details: z.string().trim().min(1).max(450),
  }).strict().transform((legacy) => ({
    ...legacy,
    jobRelevance: "general" as const,
    gapImportance: "medium" as const,
    resumeEvidence: null,
    jobDescriptionEvidence: null,
    whyItMatters: "The earlier report format did not include role-specific context for this action.",
    steps: ["Review the relevant resume section.", "Add only specific details that are accurate and supported by your experience."],
    draftWording: "[Add a factual example from your own experience. Keep placeholders until you can verify the details.]",
    completionChecklist: ["Describes a specific, accurate example.", "Includes only details you can verify."],
    effortEstimate: "15–30 minutes" as const,
    actionType: "add-evidence" as const,
  }));

export const recommendationSchema = z.union([structuredRecommendationSchema, legacyRecommendationSchema]);

export const analysisSchema = z.object({
  resumeQualityScore: z.number().int().min(0).max(100),
  jobMatchScore: z.number().int().min(0).max(100).nullable(),
  summary: z.string().trim().min(1).max(700),
  matchedSkills: z.array(z.string().trim().min(1).max(80)).max(20),
  missingSkills: z.array(z.string().trim().min(1).max(80)).max(20),
  strengths: z.array(z.string().trim().min(1).max(350)).max(8),
  weaknesses: z.array(z.string().trim().min(1).max(350)).max(8),
  claimChecks: z.array(z.object({
    category: z.enum(["Metric", "Achievement", "Leadership", "Certification", "Technical claim"]),
    claim: z.string().trim().min(1).max(220),
    status: z.enum(["Needs verification", "Insufficient supporting detail"]),
    resumeSupport: z.string().trim().min(1).max(350),
    reason: z.string().trim().min(1).max(300),
    helpfulContext: z.string().trim().min(1).max(350),
  }).strict()).max(8),
  recommendations: z.array(recommendationSchema).min(1).max(5),
}).strict();
