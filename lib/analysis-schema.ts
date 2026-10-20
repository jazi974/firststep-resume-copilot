import { z } from "zod";

export const analysisSchema = z.object({
  resumeQualityScore: z.number().int().min(0).max(100),
  jobMatchScore: z.number().int().min(0).max(100).nullable(),
  summary: z.string().trim().min(1).max(700),
  matchedSkills: z.array(z.string().trim().min(1).max(80)).max(20),
  missingSkills: z.array(z.string().trim().min(1).max(80)).max(20),
  strengths: z.array(z.string().trim().min(1).max(350)).max(8),
  weaknesses: z.array(z.string().trim().min(1).max(350)).max(8),
  recommendations: z.array(z.object({
    priority: z.enum(["High", "Medium", "Low"]),
    title: z.string().trim().min(1).max(120),
    details: z.string().trim().min(1).max(450),
  }).strict()).min(1).max(5),
}).strict();
