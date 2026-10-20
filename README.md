# FirstStep

A responsive resume review and job application copilot MVP built with Next.js, TypeScript, and custom CSS.

## Local setup

1. Use Node.js 22.3+ (the PDF parser supports Node 20.16+ or 22.3+).
2. Install dependencies:

   ```bash
   npm install
   ```

3. Configure a Gemini API key from Google AI Studio. If `.env.local` does not exist, copy `.env.example` to `.env.local`; if it already exists, add or update these two entries without replacing the file:

   ```env
   GEMINI_API_KEY=your-server-side-api-key
   GEMINI_MODEL=gemini-3.8-flash
   ```

   `GEMINI_MODEL` is optional; it defaults to `gemini-3.8-flash`. Choose a model enabled for your Google AI project if that default is unavailable. Keep the key in `.env.local` or your hosting provider's server environment. Never add a `NEXT_PUBLIC_` prefix, commit the key, or put it in client code. `.env.local` is ignored by Git. No OpenAI key or credits are used by this app after the migration.
4. Start the app:

   ```bash
   npm run dev
   ```

5. Open http://localhost:3000, choose **Analyse my resume**, upload a text-based PDF or DOCX under 5 MB, and optionally paste a job description. With no job description, the app gives general resume feedback.

## Production hosting

This is a full Next.js app with a server-side Gemini API route, so deploy it as a Node.js web service, not as a static export. Render is the recommended fit for the existing 5 MB upload flow; serverless hosts with request-body limits below 5 MB can reject an upload before the app receives it. Render's free instances are for testing, not production, so plan for a paid always-on web service before launching publicly.

For a Render Web Service, use:

- Runtime: Node.js 22 (the supported range is declared in `package.json`)
- Build command: `npm ci && npm run lint && npm run typecheck && npm test && npm run build`
- Start command: `npm start`
- Environment variables: add `GEMINI_API_KEY` as a secret and `GEMINI_MODEL` as the model name already verified for your Google AI project. Do not add a `NEXT_PUBLIC_` prefix.

The app processes each resume in memory and does not save uploads or reports, so it does not require a database, object storage, or a persistent disk. The Gemini API route is currently public and has no authentication or durable rate limit; add abuse protection and usage monitoring before sharing the service publicly so anonymous traffic cannot consume your Gemini quota.

Before deploying, ensure the code is in a Git repository and confirm `.env.local` is not tracked. This workspace copy has no Git metadata, so committed-file history cannot be verified here.

## What analysis does

- Validates file extension, file size, file signatures, and extracted text on the server.
- Extracts text in memory from up to the first 12 PDF pages or from a DOCX document. DOCX archive expansion and extracted text are capped.
- Sends the extracted resume text and optional job details to Google Gemini for structured analysis.
- Validates the response before returning resume quality, estimated job match (when a job description is provided), matched and missing skills, strengths, weaknesses, and up to five prioritized recommendations.
- Does not save the uploaded resume or extracted text. Resume text is sent to Google Gemini to produce the response; review the data handling terms for the Google account you use.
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

The automated tests do not call Gemini. Live analysis requires a valid Gemini API key and an available model, and may be subject to your Google AI project's quota and billing limits.

## Current scope

Phase 2 adds server-side text extraction and Gemini analysis. Authentication, persistent reports, private file storage, and payments are not implemented in this MVP. The report's **Download report** action opens the browser print dialog; select **Save as PDF** there. Uploaded files are processed only for the request and are not saved by the app.
