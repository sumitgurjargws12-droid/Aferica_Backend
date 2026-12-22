const mongoose = require("mongoose");

const performanceMetricSchema = new mongoose.Schema(
  {
    dateKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    totalRequests: {
      type: Number,
      default: 0,
    },
    successRequests: {
      type: Number,
      default: 0,
    },
    errorRequests: {
      type: Number,
      default: 0,
    },
    totalResponseMs: {
      type: Number,
      default: 0,
    },
    maxResponseMs: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true, versionKey: false }
);

const PerformanceMetric =
  mongoose.models.PerformanceMetric ||
  mongoose.model("PerformanceMetric", performanceMetricSchema);

module.exports = PerformanceMetric;
