"use client";

import type { ChangeEvent, DragEvent, RefObject } from "react";
import Link from "next/link";
import { ArrowRight, FileText, LockKeyhole, ShieldCheck, Sparkles, UploadCloud, X } from "lucide-react";

export default function AnalyzerForm({
  file,
  acceptFile,
  dragging,
  setDragging,
  fileRef,
  job,
  setJob,
  company,
  setCompany,
  description,
  setDescription,
  error,
  busy,
  onAnalyze,
  onBack,
}: {
  file: File | null;
  acceptFile: (file?: File) => void;
  dragging: boolean;
  setDragging: (dragging: boolean) => void;
  fileRef: RefObject<HTMLInputElement>;
  job: string;
  setJob: (value: string) => void;
  company: string;
  setCompany: (value: string) => void;
  description: string;
  setDescription: (value: string) => void;
  error: string;
  busy: boolean;
  onAnalyze: () => void;
  onBack: () => void;
}) {
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) acceptFile(droppedFile);
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.[0];
    if (selectedFile) acceptFile(selectedFile);
    event.currentTarget.value = "";
  };

  return (
    <main className="app-main shell analyzer-page">
      <button className="back-link" onClick={onBack} type="button">← Back to FirstStep</button>
      <div className="app-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR NEXT STEP</div>
        <h1>Make your resume<br /><span>work a little harder.</span></h1>
        <p>Start with a general review, or add a job description for role-specific feedback.</p>
      </div>

      <div className="analyzer-layout">
        <section className="analyzer-form" aria-label="Resume analysis form" aria-busy={busy}>
          <div className="form-section-title">
            <span className="step-number">01</span>
            <div><b>Your resume</b><small>PDF or DOCX · Up to 4 MiB</small></div>
            <span className="demo-tag">PRIVATE REVIEW</span>
          </div>

          <div
            className={dragging ? "dropzone dragging" : "dropzone"}
            role="group"
            aria-label="Resume file upload"
            onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={onDrop}
          >
            <input
              className="visually-hidden"
              ref={fileRef}
              id="resume-file"
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={onChange}
              aria-describedby="resume-help"
              aria-label="Choose a PDF or DOCX resume, up to 4 MiB"
              disabled={busy}
            />
            <span className="upload-icon"><UploadCloud size={25} aria-hidden="true" /></span>
            {file ? (
              <div className="selected-file">
                <FileText size={18} aria-hidden="true" />
                <div className="selected-file-copy">
                  <b title={file.name}>{file.name}</b>
                  <span>{(file.size / 1024 / 1024).toFixed(2)} MB · Ready to review</span>
                </div>
                <button type="button" className="replace-file" onClick={() => fileRef.current?.click()} disabled={busy}>Replace file</button>
                <button type="button" className="remove-file" onClick={() => acceptFile(undefined)} aria-label="Remove selected resume" disabled={busy}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <b className="dropzone-title">Drop your resume here</b>
                <span className="dropzone-copy">or choose a file from your device</span>
                <button type="button" className="button light upload-button" onClick={() => fileRef.current?.click()} disabled={busy}>Choose a file</button>
              </>
            )}
            <span id="resume-help" className="upload-help">PDF or DOCX, up to 4 MiB · Extracted text up to 8,000 characters</span>
          </div>

          <div className="form-section-title second-title">
            <span className="step-number">02</span>
            <div><b>What opportunity are you exploring?</b><small>Optional · Leave blank for general feedback</small></div>
          </div>

          <div className="form-fields">
            <label className="field-label" htmlFor="job-title">Job title <span>OPTIONAL</span>
              <input id="job-title" value={job} onChange={(event) => setJob(event.target.value)} placeholder="For example, Product Designer" maxLength={160} autoComplete="organization-title" disabled={busy} />
            </label>
            <label className="field-label" htmlFor="company">Company <span>OPTIONAL</span>
              <input id="company" value={company} onChange={(event) => setCompany(event.target.value)} placeholder="For example, the company you’re applying to" maxLength={160} autoComplete="organization" disabled={busy} />
            </label>
            <label className="field-label" htmlFor="job-description">Job description <span>OPTIONAL</span>
              <textarea id="job-description" rows={6} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Paste the job description here for a role match, or leave blank for general resume feedback." maxLength={4000} aria-describedby="job-description-help" disabled={busy} />
            </label>
            <div id="job-description-help" className="field-assist">Paste at least 40 characters and up to 4,000 for a role match, or leave this blank. <span>{description.length.toLocaleString()} / 4,000</span></div>
          </div>

          <div className="secure-hint"><LockKeyhole size={16} aria-hidden="true" /><span>Your file is processed in memory by FirstStep. Extracted resume text and any job details you provide are sent to Groq for analysis. <Link href="/privacy">Read the privacy notice</Link>.</span></div>
          {error && <div className="form-error" id="analysis-error" role="alert">{error}</div>}
          <button className="button dark full analyze-button" onClick={onAnalyze} disabled={busy} type="button" aria-describedby={error ? "analysis-error" : undefined}>
            {busy ? <><span className="spinner" aria-hidden="true" /><span role="status" aria-live="polite">Analyzing your resume…</span></> : <>Analyze resume <ArrowRight size={17} aria-hidden="true" /></>}
          </button>
          <div className="demo-payment"><span aria-hidden="true" /> No payment is collected · ₹10 is planned pricing only</div>
        </section>

        <aside className="analyzer-aside" aria-label="Review details">
          <div className="aside-card">
            <span className="aside-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
            <h3>A thoughtful review, not a verdict.</h3>
            <p>Scores are estimates for guidance, not verified ATS scores or predictions of hiring.</p>
          </div>
          <div className="aside-card">
            <span className="aside-icon soft"><Sparkles size={20} aria-hidden="true" /></span>
            <h3>Advice grounded in your resume.</h3>
            <p>Recommendations should reflect the information you provide. Add a skill or result only if it is genuinely yours.</p>
          </div>
          <div className="price-summary"><span>PLANNED PRICE · NOT CHARGED</span><b>₹10</b><small>Payment is not enabled</small></div>
        </aside>
      </div>
    </main>
  );
}
