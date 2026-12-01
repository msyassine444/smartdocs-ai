import mongoose from "mongoose";

const aiUsageLogSchema = new mongoose.Schema({
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true
  },
  document: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Document",
    default: null
  },
  model: {
    type: String,
    required: true
  },
  mode: {
    type: String,
    enum: ["ask", "summarize"],
    default: "ask"
  },
  retrievalMethod: {
    type: String,
    default: "bm25"
  },
  promptTokens: {
    type: Number,
    default: 0
  },
  completionTokens: {
    type: Number,
    default: 0
  },
  totalTokens: {
    type: Number,
    default: 0
  },
  estimatedCostUsd: {
    type: Number,
    default: 0
  },
  durationMs: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  }
});

aiUsageLogSchema.index({ owner: 1, createdAt: -1 });

export default mongoose.model("AiUsageLog", aiUsageLogSchema);
