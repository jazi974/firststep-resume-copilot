import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import { extractResumeText } from "../lib/extract-resume.ts";

async function makeDocx(text: string) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"></Types>");
  zip.file("word/document.xml", `<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer" });
}

function makePdf(text: string, pageCount = 1) {
  const fontObjectNumber = 3 + pageCount * 2;
  const pageObjectNumbers = Array.from({ length: pageCount }, (_, index) => 3 + index * 2);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageObjectNumbers.map(number => `${number} 0 R`).join(" ")}] /Count ${pageCount} >>`,
  ];
  for (let index = 0; index < pageCount; index += 1) {
    const pageObjectNumber = pageObjectNumbers[index];
    const contentObjectNumber = pageObjectNumber + 1;
    const stream = `BT /F1 12 Tf 72 720 Td (${text} page ${index + 1}) Tj ET\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjectNumber} 0 R >> >> /Contents ${contentObjectNumber} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "ascii");
}

test("extracts text from DOCX content", async () => {
  const bytes = await makeDocx("Avery Rao resume with TypeScript experience");
  const text = await extractResumeText("resume.docx", bytes);
  assert.match(text, /Avery Rao resume with TypeScript experience/);
});

test("extracts text from the first PDF page", async () => {
  const text = await extractResumeText("resume.pdf", makePdf("Avery Rao resume and TypeScript skills"));
  assert.match(text, /Avery Rao resume and TypeScript skills/);
});

test("limits PDF extraction to the first 12 pages", async () => {
  const text = await extractResumeText("resume.pdf", makePdf("Avery Rao resume", 13));
  assert.match(text, /page 12/);
  assert.doesNotMatch(text, /page 13/);
});

test("rejects a malformed PDF before parsing", async () => {
  await assert.rejects(() => extractResumeText("resume.pdf", Buffer.from("not a pdf")), /valid PDF/);
});

test("rejects a PDF with a valid signature but unreadable contents", async () => {
  const unreadablePdf = Buffer.from("%PDF-1.4\nThis is not a readable PDF document.");
  await assert.rejects(() => extractResumeText("resume.pdf", unreadablePdf));
});

test("rejects a malformed DOCX before extraction", async () => {
  await assert.rejects(() => extractResumeText("resume.docx", Buffer.from("not a zip")), /valid DOCX/);
});
