import mongoose from "mongoose";

const planSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      enum: ["free", "pro", "business"],
      required: true,
      unique: true
    },
    nameAr: { type: String, required: true, trim: true },
    nameEn: { type: String, required: true, trim: true },
    priceMonthly: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "USD" },
    maxDocs: { type: Number, required: true, min: 1 },
    maxFileSizeMb: { type: Number, required: true, min: 1 },
    maxStorageMb: { type: Number, required: true, min: 1 },
    dailyAiLimit: { type: Number, required: true, min: 1 },
    monthlyAiLimit: { type: Number, required: true, min: 1 },
    monthlyTokenLimit: { type: Number, required: true, min: 1000 },
    maxTeamMembers: { type: Number, required: true, min: 1 },
    ocrEnabled: { type: Boolean, default: true },
    featuresAr: { type: [String], default: [] },
    featuresEn: { type: [String], default: [] },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export const DEFAULT_PLANS = [
  {
    slug: "free",
    nameAr: "المجانية",
    nameEn: "Free",
    priceMonthly: 0,
    currency: "USD",
    maxDocs: 25,
    maxFileSizeMb: 5,
    maxStorageMb: 100,
    dailyAiLimit: 50,
    monthlyAiLimit: 1000,
    monthlyTokenLimit: 500000,
    maxTeamMembers: 1,
    ocrEnabled: true,
    featuresAr: [
      "حتى 25 مستنداً محفوظاً",
      "حجم ملف أقصى 5 ميغابايت (100 MB مساحة)",
      "50 سؤالاً يومياً / 1,000 شهرياً بالذكاء الاصطناعي",
      "توثيق الصفحات والمصادر ودعم العربية والإنجليزية"
    ],
    featuresEn: [
      "Up to 25 stored documents",
      "5 MB max file size (100 MB total storage)",
      "50 AI messages/day & 1,000/month",
      "Verified page citations & AR/EN support"
    ],
    isActive: true
  },
  {
    slug: "pro",
    nameAr: "الاحترافية (Pro)",
    nameEn: "Pro",
    priceMonthly: 9,
    currency: "USD",
    maxDocs: 200,
    maxFileSizeMb: 10,
    maxStorageMb: 2048,
    dailyAiLimit: 500,
    monthlyAiLimit: 12000,
    monthlyTokenLimit: 5000000,
    maxTeamMembers: 1,
    ocrEnabled: true,
    featuresAr: [
      "حتى 200 مستنداً محفوظاً",
      "حجم ملف أقصى 10 ميغابايت (2 GB مساحة)",
      "500 سؤالاً يومياً / 12,000 شهرياً بالذكاء الاصطناعي",
      "بحث دلالي بالمتجهات ومعالجة الملفات الطويلة وOCR"
    ],
    featuresEn: [
      "Up to 200 stored documents",
      "10 MB max file size (2 GB total storage)",
      "500 AI messages/day & 12,000/month",
      "Vector search, large document processing & OCR"
    ],
    isActive: true
  },
  {
    slug: "business",
    nameAr: "الأعمال (Business)",
    nameEn: "Business",
    priceMonthly: 29,
    currency: "USD",
    maxDocs: 1000,
    maxFileSizeMb: 15,
    maxStorageMb: 10240,
    dailyAiLimit: 2000,
    monthlyAiLimit: 50000,
    monthlyTokenLimit: 25000000,
    maxTeamMembers: 10,
    ocrEnabled: true,
    featuresAr: [
      "حتى 1,000 مستنداً محفوظاً",
      "حجم ملف أقصى 15 ميغابايت (10 GB مساحة)",
      "2,000 سؤالاً يومياً / 50,000 شهرياً بالذكاء الاصطناعي",
      "إدارة فريق العمل (حتى 10 أعضاء) وأدوات الشركات"
    ],
    featuresEn: [
      "Up to 1,000 stored documents",
      "15 MB max file size (10 GB total storage)",
      "2,000 AI messages/day & 50,000/month",
      "Team workspace management (up to 10 seats)"
    ],
    isActive: true
  }
];

const Plan = mongoose.model("Plan", planSchema);

export async function seedDefaultPlans() {
  try {
    await Plan.bulkWrite(
      DEFAULT_PLANS.map((plan) => ({
        updateOne: {
          filter: { slug: plan.slug },
          update: { $setOnInsert: plan },
          upsert: true
        }
      }))
    );
  } catch {
    // Ignore when DB is not connected (e.g., isolated unit tests).
  }
}

export default Plan;
