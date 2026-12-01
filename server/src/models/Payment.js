import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    provider: {
      type: String,
      enum: ["paypal", "stripe", "blokbay"],
      required: true
    },
    externalId: {
      type: String,
      default: null
    },
    reference: {
      type: String,
      default: null
    },
    amount: {
      type: Number,
      required: true
    },
    currency: {
      type: String,
      default: "USD"
    },
    plan: {
      type: String,
      enum: ["pro", "business"],
      default: "pro"
    },
    status: {
      type: String,
      enum: ["pending", "paid", "failed", "expired", "completed", "refunded"],
      default: "pending"
    },
    invoiceNumber: {
      type: String,
      default: null
    },
    refundedAt: {
      type: Date,
      default: null
    },
    refundReason: {
      type: String,
      default: null
    },
    paymentUrl: {
      type: String,
      default: null
    },
    coin: {
      type: String,
      default: null
    },
    network: {
      type: String,
      default: null
    },
    txHash: {
      type: String,
      default: null
    },
    expiresAt: {
      type: Date,
      default: null
    },
    paidAt: {
      type: Date,
      default: null
    },
    periodStart: {
      type: Date,
      default: null
    },
    periodEnd: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

paymentSchema.index(
  { provider: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: "string" } } }
);
paymentSchema.index(
  { provider: 1, reference: 1 },
  { unique: true, partialFilterExpression: { reference: { $type: "string" } } }
);

export default mongoose.model("Payment", paymentSchema);
