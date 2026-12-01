import mongoose from "mongoose";

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    members: {
      type: [
        {
          user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
          email: { type: String, required: true },
          name: { type: String, default: "" },
          role: { type: String, enum: ["member", "manager"], default: "member" },
          addedAt: { type: Date, default: Date.now }
        }
      ],
      default: []
    }
  },
  { timestamps: true }
);

export default mongoose.model("Organization", organizationSchema);
