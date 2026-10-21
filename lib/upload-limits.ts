export const MAX_RESUME_FILE_BYTES = 4 * 1024 * 1024;

// Leave room for multipart boundaries and optional text fields while staying
// below Vercel Functions' 4.5 MB request-body ceiling.
export const MAX_ANALYSIS_REQUEST_BYTES = MAX_RESUME_FILE_BYTES + 64 * 1024;

export function isResumeFileTooLarge(size: number) {
  return size > MAX_RESUME_FILE_BYTES;
}
