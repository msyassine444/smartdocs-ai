import mongoose from "mongoose";

const documentSchema = new mongoose.Schema({
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true
  },
  originalName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 255
  },
  text: {
    type: String,
    required: true
  },
  textLength: {
    type: Number,
    required: true,
    default: 0
  },
  pageCount: {
    type: Number,
    default: 1
  },
  wordCount: {
    type: Number,
    default: 0
  },
  fileSize: {
    type: Number,
    default: 0
  },
  fileHash: {
    type: String,
    default: null,
    index: true
  },
  fileType: {
    type: String,
    enum: ["pdf", "docx", "text", "image"],
    default: "pdf"
  },
  mimeType: {
    type: String,
    default: "application/pdf"
  },
  hasBinary: {
    type: Boolean,
    default: false
  },
  extractionMethod: {
    type: String,
    enum: ["pdf-text", "gemini-ocr", "docx-text", "plain-text", "image-ocr"],
    default: "pdf-text"
  },
  pages: {
    type: [
      {
        _id: false,
        pageNumber: { type: Number, required: true },
        text: { type: String, required: true }
      }
    ],
    default: []
  },
  chunks: {
    type: [
      {
        _id: false,
        index: { type: Number, required: true },
        pageStart: { type: Number, default: null },
        pageEnd: { type: Number, default: null },
        text: { type: String, required: true },
        embedding: { type: [Number], default: undefined }
      }
    ],
    default: []
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

documentSchema.index({ owner: 1, createdAt: -1 });

export default mongoose.model("Document", documentSchema);
