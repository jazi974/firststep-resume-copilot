# FirstStep

A responsive resume review and job application copilot MVP built with Next.js, TypeScript, and custom CSS.

## Local setup

1. Use Node.js 22.x (the project requires Node.js `>=22.3.0 <23`).
2. Install dependencies:

   ```bash
   npm ci
   ```

3. Create a Groq API key in the Groq console. If `.env.local` does not exist, copy `.env.example` to `.env.local`; if it already exists, add or update these two entries without replacing the file:

   ```env
   GROQ_API_KEY=
   GROQ_MODEL=openai/gpt-oss-20b
   ANALYZE_RATE_LIMIT_MAX=5
   ANALYZE_RATE_LIMIT_WINDOW_MS=900000
   ANALYZE_MAX_RESUME_CHARS=8000
   ANALYZE_MAX_JOB_DESCRIPTION_CHARS=4000
   ```

   `GROQ_MODEL` is optional; it defaults to `openai/gpt-oss-20b`. Groq documents this model as supporting JSON output and includes it in its free-plan rate-limit table. Actual availability and limits depend on your Groq account. Keep the key in `.env.local` or your hosting provider's server environment. Never add a `NEXT_PUBLIC_` prefix, commit the key, or put it in client code. `.env.local` is ignored by Git. No Google Gemini key or credits are used by this app after the migration.
   Analysis defaults to 5 attempts per client per 15 minutes. The character caps default to 8,000 for extracted resume text and 4,000 for the job description; configure lower values with the variables above, or increase them only after reviewing your selected Groq model's context and account token-per-minute limits. Requests over the configured caps are rejected rather than silently truncated.
4. Start the app:

   ```bash
   npm run dev
   ```

5. Open http://localhost:3000, choose **Analyse my resume**, upload a text-based PDF or DOCX up to 4 MiB, and optionally paste a job description. With no job description, the app gives general resume feedback.

## Vercel deployment

This is a full Next.js app with a server-side Groq API route. Use Vercel's **Next.js** framework preset and the repository root as the project root; do not configure a static export.

Recommended Vercel project settings:

- Node.js version: **22.x**. The repository declares `>=22.3.0 <23`; keep this range unchanged.
- Framework preset: **Next.js** (automatic detection).
- Root directory: the repository root.
- Install command: `npm ci`.
- Build command: `npm run lint && npm run typecheck && npm test && npm run build`.
- Output directory: leave the Next.js default.

For the first preview, add `GROQ_API_KEY` as a secret in the Vercel **Preview** environment. `GROQ_MODEL` is optional and defaults to `openai/gpt-oss-20b`; use a chat-completions model available to your Groq account. Optional limits are `ANALYZE_RATE_LIMIT_MAX`, `ANALYZE_RATE_LIMIT_WINDOW_MS`, `ANALYZE_MAX_RESUME_CHARS`, and `ANALYZE_MAX_JOB_DESCRIPTION_CHARS`. Their defaults are 5 requests, 900000 ms, 8000 resume characters, and 4000 job-description characters. Never use a `NEXT_PUBLIC_` prefix for server secrets. Vercel Preview and Production environment variables are configured separately; add production values separately when preparing a production deployment.

Vercel supports Next.js Route Handlers in the Node.js runtime. The analyzer route explicitly selects Node.js and sets a 60-second maximum duration. Vercel supplies the `VERCEL=1` marker and the client IP in `x-forwarded-for`; the app uses that header only when the Vercel marker is present. Local development ignores forwarded IP headers and keeps a single local limiter bucket.

The upload limit is 4 MiB (4,194,304 bytes). The route permits up to 64 KiB of multipart form overhead, for a total request cap of 4 MiB plus 64 KiB (4,259,840 bytes), below Vercel Functions' 4.5 MB request-body limit. The server checks declared and streamed body sizes before parsing and validates the actual file size. A platform may buffer a request before it reaches the route; the app's streaming check cannot prevent upstream buffering.

The rate limiter is in memory and instance-local. Its counts reset when a function instance restarts and are not shared across Vercel instances, so the 5-per-15-minute default is not a globally enforced production limit. No paid rate-limit service or WAF rule is configured by this project.

The app processes each resume in memory and does not save uploads or reports, so it does not require a database, object storage, or a persistent disk. `POST /api/analyze` requires a matching same-origin `Origin` header. Extracted text and optional job details are sent to Groq. Hosting-provider and Groq handling are outside the app's storage behavior; see the privacy notice and Groq's current terms. Before a public beta, configure a real support contact or data-request channel. The current app has no account or self-service deletion feature.

The analyzer links to `/privacy`. FirstStep's current code does not write uploads, extracted text, or reports to application disk or a database. Extracted text and optional job details are sent to Groq. Hosting-provider and Groq handling are outside this code's storage behavior; see the notice and Groq's current terms. Before a public beta, configure a real support contact or data-request channel. The current app has no account or self-service deletion feature.

Before deploying, ensure the code is in a Git repository and confirm `.env.local` is not tracked.

## What analysis does

- Validates file extension, the 4 MiB file size, file signatures, and extracted text on the server.
- Extracts text in memory from up to the first 12 PDF pages or from a DOCX document. DOCX archive expansion and extracted text are capped.
- Sends the extracted resume text (up to the configured cap) and optional job details (up to the configured cap) to Groq chat completions for structured JSON analysis.
- Validates the response before returning resume quality, estimated job match (when a job description is provided), matched and missing skills, strengths, weaknesses, and up to five prioritized recommendations.
- Does not write uploaded files, extracted text, or reports to FirstStep application storage. Resume text is sent to Groq to produce the response; review Groq's data handling terms for the account you use. Read the in-app [privacy notice](http://localhost:3000/privacy) for details and limitations.
- Does not perform OCR. Scanned/image-only PDFs need to be OCR-processed before upload.
- Does not collect payment. ₹10 remains visible as planned pricing only; payment processing is not implemented.

Scores are estimates for guidance. They are not verified ATS scores or predictions of hiring. The model is instructed to avoid inventing candidate experience, credentials, metrics, or skills. Review all generated advice before using it.

## Verification commands

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

The automated tests do not call Groq. Live analysis requires a valid Groq API key and a model available to your account, and is subject to your Groq organization's rate limits and usage limits. The free-plan limits listed by Groq for `openai/gpt-oss-20b` can change; the route's character caps are conservative approximations, not a tokenizer or a guarantee that each request fits within every account's token-per-minute allowance.

## Current scope

Phase 2 adds server-side text extraction and Groq analysis. Authentication, persistent reports, private file storage, and payments are not implemented in this MVP. The report's **Download report** action opens the browser print dialog; select **Save as PDF** there. Uploaded files are processed only for the request and are not saved by the app.
