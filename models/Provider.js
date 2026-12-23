const mongoose = require("mongoose");

const providerSchema = new mongoose.Schema(
  {
    providerId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    countryId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    countryIds: {
      type: [String],
      default: undefined,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    group: {
      type: String,
      enum: ["0-9", "A-C", "D-F", "G-L", "M-Z"],
      required: true,
      index: true,
    },
    source: {
      type: String,
      default: "custom",
      trim: true,
    },
    link: {
      type: String,
      default: "",
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, versionKey: false }
);

providerSchema.index({ countryId: 1, slug: 1 }, { unique: true });

const Provider = mongoose.models.Provider || mongoose.model("Provider", providerSchema);

module.exports = Provider;
