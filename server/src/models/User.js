import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["user", "premium", "support", "moderator", "admin", "super_admin", "owner"],
      default: "user"
    },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    tokenVersion: { type: Number, default: 0 },
    emailVerified: { type: Boolean, default: false },
    verificationTokenHash: { type: String, default: null },
    verificationExpiresAt: { type: Date, default: null },
    resetTokenHash: { type: String, default: null },
    resetExpiresAt: { type: Date, default: null },
    plan: { type: String, enum: ["free", "pro", "business"], default: "free" },
    subscriptionStatus: {
      type: String,
      enum: ["active", "cancelled", "expired"],
      default: "active"
    },
    proExpiresAt: { type: Date, default: null },
    stripeCustomerId: { type: String, default: null },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null },
    storageBytesUsed: { type: Number, default: 0 },
    lastActiveAt: { type: Date, default: Date.now },
    aiUsage: {
      date: { type: String, default: "" },
      count: { type: Number, default: 0 }
    },
    monthlyAiUsage: {
      month: { type: String, default: "" },
      count: { type: Number, default: 0 },
      tokens: { type: Number, default: 0 }
    }
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
