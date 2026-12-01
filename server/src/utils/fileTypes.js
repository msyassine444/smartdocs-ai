import crypto from "node:crypto";

const EXT_MAP = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".txt": "text",
  ".md": "text",
  ".csv": "text",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image"
};

export function decodeFilename(name) {
  if (typeof name !== "string" || !name) return "document.pdf";
  const allLatin1 = [...name].every((ch) => ch.charCodeAt(0) <= 255);
  if (allLatin1 && /[\u0080-\u00ff]/.test(name)) {
    const decoded = Buffer.from(name, "latin1").toString("utf8");
    if (!decoded.includes("\uFFFD")) {
      return decoded;
    }
  }
  return name;
}

export function getExtension(filename) {
  const clean = decodeFilename(filename).toLowerCase().trim();
  const dot = clean.lastIndexOf(".");
  return dot >= 0 ? clean.slice(dot) : "";
}

export function isSupportedExtension(filename) {
  return Boolean(EXT_MAP[getExtension(filename)]);
}

/**
 * Validate uploaded buffer magic bytes against declared extension.
 */
export function detectValidatedFileType(filename, buffer) {
  const ext = getExtension(filename);
  const kind = EXT_MAP[ext];
  if (!kind || !Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  if (kind === "pdf") {
    if (buffer.subarray(0, 5).toString() !== "%PDF-") return null;
    return { fileType: "pdf", mimeType: "application/pdf" };
  }

  if (kind === "docx") {
    // ZIP container signature PK\x03\x04 and basic OOXML content-types signature check.
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || buffer[2] !== 0x03 || buffer[3] !== 0x04) {
      return null;
    }
    if (!buffer.includes("[Content_Types].xml")) {
      return null;
    }
    return {
      fileType: "docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    };
  }

  if (kind === "image") {
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return { fileType: "image", mimeType: "image/png" };
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { fileType: "image", mimeType: "image/jpeg" };
    }
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString() === "RIFF" &&
      buffer.subarray(8, 12).toString() === "WEBP"
    ) {
      return { fileType: "image", mimeType: "image/webp" };
    }
    return null;
  }

  if (kind === "text") {
    if (buffer.includes(0)) return null; // Reject binary files disguised as .txt
    const mimeMap = {
      ".txt": "text/plain; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
      ".csv": "text/csv; charset=utf-8"
    };
    return { fileType: "text", mimeType: mimeMap[ext] || "text/plain; charset=utf-8" };
  }

  return null;
}

export function computeFileHash(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}
