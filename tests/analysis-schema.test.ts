import assert from "node:assert/strict";
import test from "node:test";
import { analysisSchema } from "../lib/analysis-schema.ts";

const validReport = {
  resumeQualityScore: 74,
  jobMatchScore: 81,
  summary: "The resume clearly describes project work and relevant tools.",
  matchedSkills: ["Figma", "User research"],
  missingSkills: ["Accessibility"],
  strengths: ["The project section names tools and responsibilities."],
  weaknesses: ["Several bullets do not explain outcomes."],
  recommendations: [{ priority: "High", title: "Clarify the project outcome", details: "Add a measurable outcome only if you can verify it from your experience." }],
};

test("accepts a structured role-specific analysis", () => {
  assert.equal(analysisSchema.safeParse(validReport).success, true);
});

test("accepts general feedback without a job match score", () => {
  assert.equal(analysisSchema.safeParse({ ...validReport, jobMatchScore: null, missingSkills: [] }).success, true);
});

test("rejects scores outside the supported range", () => {
  assert.equal(analysisSchema.safeParse({ ...validReport, resumeQualityScore: 101 }).success, false);
});

test("rejects unsupported response fields", () => {
  assert.equal(analysisSchema.safeParse({ ...validReport, fabricatedExperience: "leadership" }).success, false);
});
