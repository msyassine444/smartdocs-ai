import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema({
  level: {
    type: String,
    enum: ["info", "warn", "error"],
    default: "info",
    index: true
  },
  category: {
    type: String,
    enum: ["auth", "security", "document", "billing", "admin", "system", "support"],
    default: "system",
    index: true
  },
  action: { type: String, required: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  target: { type: String, default: null },
  ip: { type: String, default: null },
  meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true }
});

auditLogSchema.index({ createdAt: -1 });

export default mongoose.model("AuditLog", auditLogSchema);
