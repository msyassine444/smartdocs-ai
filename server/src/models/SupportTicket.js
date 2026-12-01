import mongoose from "mongoose";

const supportTicketSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    email: { type: String, required: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    category: {
      type: String,
      enum: ["general", "billing", "technical", "privacy"],
      default: "general"
    },
    message: { type: String, required: true, trim: true, maxlength: 3000 },
    status: {
      type: String,
      enum: ["open", "in_progress", "resolved"],
      default: "open",
      index: true
    },
    adminReply: { type: String, default: "", maxlength: 3000 },
    repliedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    repliedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

export default mongoose.model("SupportTicket", supportTicketSchema);
