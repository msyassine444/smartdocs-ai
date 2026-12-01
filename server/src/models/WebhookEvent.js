import mongoose from "mongoose";

const webhookEventSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: ["blokbay", "stripe", "paypal"],
      required: true
    },
    eventId: {
      type: String,
      required: true
    },
    eventType: {
      type: String,
      default: ""
    }
  },
  { timestamps: true }
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

export default mongoose.model("WebhookEvent", webhookEventSchema);
