"use client";

import { useState } from "react";
import { ArrowRight, Check, CircleHelp, Clipboard, Download, FileCheck2, Lightbulb, ShieldAlert, Sparkles } from "lucide-react";
import type { AnalysisResponse, Priority } from "../types/analysis";

const priorityClass: Record<Priority, string> = {
  High: "priority-high",
  Medium: "priority-medium",
  Low: "priority-low",
};

function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="score-bar-row">
      <div className="score-bar-label"><span>{label}</span><b>{value}<small>/100</small></b></div>
      <div className="metric-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <i style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

export default function AnalysisReport({ report, jobTitle, company, onBack, onTracker }: {
  report: AnalysisResponse;
  jobTitle: string;
  company: string;
  onBack: () => void;
  onTracker: () => void;
}) {
  const { analysis } = report;
  const score = analysis.jobMatchScore;
  const [copiedDraft, setCopiedDraft] = useState<number | null>(null);
  const [copyError, setCopyError] = useState<number | null>(null);
  const sections = [
    { id: "strengths", title: "Strengths to keep", subtitle: "Evidence already present in your resume", icon: <Check size={18} aria-hidden="true" />, type: "good", items: analysis.strengths, empty: "No specific strengths were identified from the provided text." },
    { id: "improvements", title: "Areas to improve", subtitle: "Clarity and detail to work on, not a judgment of your ability", icon: <ArrowRight size={18} aria-hidden="true" />, type: "note", items: analysis.weaknesses, empty: "No specific areas to improve were identified." },
  ];
  const analyzedDate = new Date(report.analyzedAt);
  const dateLabel = Number.isNaN(analyzedDate.getTime()) ? "Date unavailable" : analyzedDate.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const roleLabel = jobTitle.trim() || (report.mode === "job-match" ? "Role match review" : "General resume review");
  const copyDraft = async (index: number, wording: string) => {
    const draft = `Draft wording for your review:\n${wording}\n\nReplace placeholders only with accurate details from your experience. Remove anything you cannot verify.`;
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(draft);
      setCopiedDraft(index);
    } catch {
      setCopiedDraft(null);
      setCopyError(index);
    }
  };

  return (
    <main className="app-main shell analysis-report">
      <button className="back-link" onClick={onBack} type="button">← Back to your details</button>
      <div className="result-top">
        <div className="result-intro">
          <div className="eyebrow"><span className="eyebrow-dot" /> {report.mode === "job-match" ? "YOUR ROLE MATCH REVIEW" : "YOUR GENERAL RESUME REVIEW"}</div>
          <h1>{score === null ? <>Your resume<br /><span>review.</span></> : <>Your role match<br /><span>review.</span></>}</h1>
          <div className="report-context"><b>{roleLabel}</b>{company.trim() && <span>{company.trim()}</span>}</div>
          <p>{analysis.summary}</p>
          <div className="report-meta result-meta">
            <span><FileCheck2 size={15} aria-hidden="true" /> <span className="report-filename">{report.filename}</span></span>
            <span>Analysis date: {dateLabel}</span>
          </div>
        </div>
        <div className="report-actions">
          <button className="button dark report-download" onClick={() => window.print()} type="button"><Download size={16} aria-hidden="true" /> Download report</button>
          <small>Opens the print dialog; choose “Save as PDF” to download.</small>
          <button className="button light report-tracker" onClick={onTracker} type="button">Open job tracker <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
      </div>

      {report.truncated && <div className="notice-banner"><CircleHelp size={17} aria-hidden="true" /> We reviewed the first 30,000 characters of the extracted resume text.</div>}

      <div className="result-grid">
        <section className="result-card score-result" aria-labelledby="score-title">
          <div className="score-card-top">
            <div>
              <span className="tiny-label">{score === null ? "GENERAL REVIEW" : "ROLE-SPECIFIC REVIEW"}</span>
              <h2 id="score-title">{score === null ? "Resume quality" : "Estimated job match"}</h2>
            </div>
            <span className="score-card-icon"><Sparkles size={19} aria-hidden="true" /></span>
          </div>
          <div className="big-score">{score ?? analysis.resumeQualityScore}<span>/100</span></div>
          <div className="metric-track score-main-track" role="progressbar" aria-label={score === null ? "Resume quality score" : "Estimated job match score"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={score ?? analysis.resumeQualityScore}>
            <i style={{ width: `${score ?? analysis.resumeQualityScore}%` }} />
          </div>
          <p className="score-explanation">{score === null ? "A practical estimate of clarity, structure, and evidence in this resume." : "Estimated relevance to the job description. This is not an ATS score or a prediction of hiring."}</p>
          {score !== null && <div className="quality-score"><ScoreBar label="Resume quality" value={analysis.resumeQualityScore} /></div>}
        </section>

        {sections.map((section) => (
          <section className="result-card" key={section.id} aria-labelledby={`${section.id}-title`}>
            <div className="result-card-head"><span className={`result-icon ${section.type}`}>{section.icon}</span><div><h2 id={`${section.id}-title`}>{section.title}</h2><small>{section.subtitle}</small></div></div>
            {section.items.length ? <ul className="result-list">{section.items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p className="empty-state">{section.empty}</p>}
          </section>
        ))}

        <section className="result-card claim-review-card" aria-labelledby="claim-review-title">
          <div className="result-card-head"><span className="result-icon note"><ShieldAlert size={18} aria-hidden="true" /></span><div><h2 id="claim-review-title">Claims to review</h2><small>Resume statements with context gaps or that may benefit from corroboration</small></div></div>
          <p className="claim-review-caveat">These notes are not findings of dishonesty. Resume statements, including numerical results, are not independently verified by this analysis. A missing detail does not mean the claim is false.</p>
          {analysis.claimChecks.length ? <ul className="claim-check-list">{analysis.claimChecks.map((item, index) => <li key={`${index}-${item.claim}`}>
            <div className="claim-check-top"><span className="priority-badge priority-medium">{item.status}</span><span className="claim-category">{item.category}</span></div>
            <h3>{item.claim}</h3>
            <p><b>Stated support</b> {item.resumeSupport}</p>
            <p><b>Why review it</b> {item.reason}</p>
            <p><b>Helpful context</b> {item.helpfulContext}</p>
          </li>)}</ul> : <p className="empty-state">No claims were flagged for additional context in this review. This does not mean claims were independently verified.</p>}
        </section>

        <section className="result-card" aria-labelledby="matched-skills-title">
          <div className="result-card-head"><span className="result-icon good"><Check size={18} aria-hidden="true" /></span><div><h2 id="matched-skills-title">{score === null ? "Matched skills" : "Matched job skills & keywords"}</h2><small>{score === null ? "Skills clearly supported by your resume" : "Relevant terms from the role that are supported in your resume"}</small></div></div>
          {analysis.matchedSkills.length ? <div className="skill-chips result-chips">{analysis.matchedSkills.map((skill) => <span className="skill-chip good" key={skill}><Check size={13} aria-hidden="true" />{skill}</span>)}</div> : <p className="empty-state">No clearly matched skills were identified from the provided text.</p>}
        </section>

        <section className="result-card" aria-labelledby="missing-skills-title">
          <div className="result-card-head"><span className="result-icon note"><Lightbulb size={18} aria-hidden="true" /></span><div><h2 id="missing-skills-title">{score === null ? "Skills to consider highlighting" : "Job skills & keywords not evident"}</h2><small>{score === null ? "No job description was provided" : "Not evident in the resume does not mean you lack the skill"}</small></div></div>
          {analysis.missingSkills.length ? <div className="skill-chips result-chips">{analysis.missingSkills.map((skill) => <span className="skill-chip missing" key={skill}>{skill}</span>)}</div> : <p className="empty-state">{score === null ? "Add a job description next time for role-specific skill matching." : "No specific missing skills were identified."}</p>}
          {score !== null && analysis.missingSkills.length > 0 && <p className="keyword-caveat">These are prompts to check your resume for evidence. Add them only if they accurately describe your experience.</p>}
        </section>

        <section className="result-card suggestion-card" aria-labelledby="action-plan-title">
          <div className="result-card-head"><span className="result-icon idea"><Sparkles size={18} aria-hidden="true" /></span><div><h2 id="action-plan-title">Priority action plan</h2><small>Specific improvements grounded in your resume</small></div></div>
          {analysis.recommendations.length ? (
            <ol className="recommendation-list">{analysis.recommendations.map((item, index) => (
              <li className="recommendation-item" key={`${index}-${item.title}`}>
                <div className="recommendation-meta">
                  <span className={`priority-badge ${priorityClass[item.priority]}`}>{item.priority}</span>
                  <span className="effort-badge">{item.effortEstimate}</span>
                  <span className="action-type-label">{item.actionType === "add-evidence" ? "Add evidence of existing experience" : "Build the skill before claiming it"}</span>
                </div>
                <div className="recommendation-title"><h3>{item.title}</h3></div>
                <div className="action-detail"><b>Gap in the resume</b><p>{item.details}</p></div>
                {item.resumeEvidence && <div className="action-detail"><b>Resume evidence considered</b><p>“{item.resumeEvidence}”</p></div>}
                {item.jobDescriptionEvidence && <div className="action-detail"><b>Role wording considered</b><p>“{item.jobDescriptionEvidence}”</p></div>}
                <div className="action-detail"><b>Why this matters</b><p>{item.whyItMatters}</p></div>
                <div className="action-detail"><b>{item.actionType === "add-evidence" ? "What to do" : "Skill-building path"}</b>
                  <ol className="recommendation-steps">{item.steps.map((step, stepIndex) => <li key={`${stepIndex}-${step}`}>{step}</li>)}</ol>
                </div>
                <div className="draft-suggestion">
                  <div><b>Suggested wording · draft to verify</b><p className="draft-wording">{item.draftWording}</p><small>{item.actionType === "develop-skill" ? "Use this only after you have genuinely completed the learning or project and can describe it accurately." : "Replace placeholders only with facts from your own experience. Do not add unsupported metrics or claims."}</small></div>
                  <button className="copy-draft" type="button" onClick={() => void copyDraft(index, item.draftWording)} aria-label={`Copy draft wording for ${item.title}`}><Clipboard size={15} aria-hidden="true" />{copiedDraft === index ? "Copied" : "Copy draft"}</button>
                  {copyError === index && <span className="copy-status" role="status">Could not copy. Select the draft text to copy it.</span>}
                  {copiedDraft === index && <span className="visually-hidden" role="status" aria-live="polite">Draft copied to clipboard.</span>}
                </div>
                <div className="action-detail"><b>Completion checklist</b>
                  <ul className="completion-checklist">{item.completionChecklist.map((check, checkIndex) => <li key={`${checkIndex}-${check}`}>{check}</li>)}</ul>
                </div>
              </li>
            ))}</ol>
          ) : <p className="empty-state">No recommendations were returned for this review.</p>}
        </section>
      </div>
      <div className="result-disclaimer"><CircleHelp size={16} aria-hidden="true" /> Scores are estimates for guidance, not official ATS scores or hiring predictions. “Not evident” does not prove you lack a skill. Verify all suggested wording; never add experience, skills, or outcomes that are not yours.</div>
    </main>
  );
}

