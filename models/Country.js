const mongoose = require("mongoose");

const countrySchema = new mongoose.Schema(
  {
    countryId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    region: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    currency: {
      type: String,
      default: "Local currency",
      trim: true,
    },
    languages: {
      type: String,
      default: "English",
      trim: true,
    },
    premierLeague: {
      type: String,
      default: "",
      trim: true,
    },
    flagColors: {
      type: [String],
      default: ["#11B2BF", "#E7A92B", "#071F29"],
    },
    flagUrl: {
      type: String,
      default: "",
      trim: true,
    },
    link: {
      type: String,
      default: "",
      trim: true,
    },
    summary: {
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

const Country = mongoose.models.Country || mongoose.model("Country", countrySchema);

module.exports = Country;
