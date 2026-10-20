import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import JSZip from "jszip";

const MAX_DOCX_ENTRIES = 2_000;
const MAX_DOCX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;

export async function extractResumeText(filename: string, bytes: Buffer): Promise<string> {
  const name = filename.toLowerCase();
  let text = "";

  if (name.endsWith(".pdf")) {
    if (!bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
      throw new Error("That file does not appear to be a valid PDF.");
    }
    const parser = new PDFParse({ data: new Uint8Array(bytes), verbosity: 0 });
    try {
      const result = await parser.getText({ first: 12 });
      text = result.text;
    } finally {
      await parser.destroy();
    }
  } else if (name.endsWith(".docx")) {
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error("That file does not appear to be a valid DOCX document.");
    }
    const archive = await JSZip.loadAsync(bytes, { checkCRC32: false, createFolders: false });
    const entries = Object.values(archive.files).filter(entry => !entry.dir);
    const totalUncompressedBytes = entries.reduce((total, entry) => {
      const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
      return total + (typeof size === "number" ? size : 0);
    }, 0);
    if (entries.length > MAX_DOCX_ENTRIES || totalUncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new Error("This DOCX expands beyond the safe processing limit. Please save a smaller document and try again.");
    }
    if (!archive.file("word/document.xml")) {
      throw new Error("This file is not a valid DOCX document.");
    }
    const result = await mammoth.extractRawText({ buffer: bytes });
    text = result.value;
  } else {
    throw new Error("Only PDF and DOCX resumes are supported.");
  }

  return text.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").trim();
}
