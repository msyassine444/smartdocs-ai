import mongoose from "mongoose";

const messageSchema = new mongoose.Schema({
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  document: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Document",
    required: true
  },
  role: {
    type: String,
    enum: ["user", "assistant"],
    required: true
  },
  mode: {
    type: String,
    enum: ["ask", "summarize"],
    default: "ask"
  },
  content: {
    type: String,
    required: true
  },
  coverage: {
    type: Number,
    min: 1,
    max: 100
  },
  citations: {
    type: [
      {
        _id: false,
        pageStart: { type: Number, default: null },
        pageEnd: { type: Number, default: null },
        excerpt: { type: String, required: true }
      }
    ],
    default: []
  },
  usage: {
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    estimatedCostUsd: { type: Number, default: 0 }
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});
messageSchema.index({ document: 1, createdAt: 1 });

export default mongoose.model("Message", messageSchema);
