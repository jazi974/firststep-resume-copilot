import assert from "node:assert/strict";
import test from "node:test";
import { getOptionalTextFields } from "../lib/analysis-request.ts";
import { isResumeFileTooLarge, MAX_RESUME_FILE_BYTES } from "../lib/upload-limits.ts";

test("accepts a 4 MiB resume and rejects a file one byte over the limit", () => {
  assert.equal(MAX_RESUME_FILE_BYTES, 4 * 1024 * 1024);
  assert.equal(isResumeFileTooLarge(MAX_RESUME_FILE_BYTES), false);
  assert.equal(isResumeFileTooLarge(MAX_RESUME_FILE_BYTES + 1), true);
});

test("optional analysis fields accept text and reject uploaded files", () => {
  const form = new FormData();
  form.append("jobTitle", " Product Designer ");
  form.append("company", "Example Co");
  form.append("jobDescription", new File(["unexpected"], "description.txt", { type: "text/plain" }));

  assert.equal(getOptionalTextFields(form, ["jobTitle", "company", "jobDescription"]), null);
});

test("optional analysis fields trim text and allow omitted values", () => {
  const form = new FormData();
  form.append("jobTitle", " Product Designer ");

  assert.deepEqual(getOptionalTextFields(form, ["jobTitle", "company", "jobDescription"]), ["Product Designer", "", ""]);
});
