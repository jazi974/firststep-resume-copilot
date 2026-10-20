# FirstStep

A responsive resume review and job application copilot MVP built with Next.js, TypeScript, and custom CSS.

## Local setup

1. Use Node.js 22.3+ (the PDF parser supports Node 20.16+ or 22.3+).
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create a Groq API key in the Groq console. If `.env.local` does not exist, copy `.env.example` to `.env.local`; if it already exists, add or update these two entries without replacing the file:

   ```env
   GROQ_API_KEY=your-server-side-api-key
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

5. Open http://localhost:3000, choose **Analyse my resume**, upload a text-based PDF or DOCX under 5 MB, and optionally paste a job description. With no job description, the app gives general resume feedback.

## Production hosting

This is a full Next.js app with a server-side Groq API route, so deploy it as a Node.js web service, not as a static export. Render is the recommended fit for the existing 5 MB upload flow; serverless hosts with request-body limits below 5 MB can reject an upload before the app receives it. Render's free instances are for testing, not production, so plan for a paid always-on web service before launching publicly.

For a Render Web Service, use:

- Runtime: Node.js 22 (the supported range is declared in `package.json`)
- Build command: `npm ci && npm run lint && npm run typecheck && npm test && npm run build`
- Start command: `npm start`
- Environment variables: add `GROQ_API_KEY` as a secret and `GROQ_MODEL` as `openai/gpt-oss-20b` (or another Groq chat-completions model available to your account). Do not add a `NEXT_PUBLIC_` prefix.

The app processes each resume in memory and does not save uploads or reports, so it does not require a database, object storage, or a persistent disk. `POST /api/analyze` requires a matching same-origin `Origin` header and limits requests to 5 per IP per 15-minute window by default. On Render, the app uses the first validated IP in `x-forwarded-for`, following Render's guidance to read the real client IP from that header. On local development, requests share one limiter bucket. Do not deploy behind another proxy without first checking its documented forwarded-IP behavior and updating the trusted-proxy logic.

The limiter is in-memory and applies only within one running process. It resets on restart and does not coordinate multiple service instances, so it is an initial beta guard, not durable abuse prevention. Before scaling or opening the service broadly, use a shared rate-limit store (for example, Redis-compatible storage) and add monitoring. Render's own guidance recommends a shared store when using multiple instances.

The route rejects a declared request body over 5 MB plus a small multipart allowance before parsing, then reads the request stream with the same byte cap before calling `formData()`, and validates the actual uploaded file at 5 MB. Next.js Route Handlers support Web API request streaming, but the application cannot control buffering performed by a hosting proxy before the request reaches Next.js. Verify the hosting platform's request-size limits and configure an edge/platform body limit if one is available; do not assume the route cap prevents upstream buffering.

The analyzer links to `/privacy`. FirstStep's current code does not write uploads, extracted text, or reports to application disk or a database. Extracted text and optional job details are sent to Groq. Hosting-provider and Groq handling are outside this code's storage behavior; see the notice and Groq's current terms. Before a public beta, configure a real support contact or data-request channel. The current app has no account or self-service deletion feature.

Before deploying, ensure the code is in a Git repository and confirm `.env.local` is not tracked.

## What analysis does

- Validates file extension, file size, file signatures, and extracted text on the server.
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
