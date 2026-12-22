const mongoose = require("mongoose");
const PerformanceMetric = require("../models/PerformanceMetric");

function toUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/**
 * Records per-day API request count, HTTP success/error counts, and latency
 * into MongoDB without blocking responses.
 */
function trackApiMetrics(req, res, next) {
  if (req.method === "OPTIONS") {
    return next();
  }

  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    if (mongoose.connection.readyState !== 1) return;

    const elapsedMs = Math.max(
      1,
      Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6)
    );
    const isError = res.statusCode >= 500;
    const dateKey = toUtcDateKey();

    PerformanceMetric.updateOne(
      { dateKey },
      {
        $inc: {
          totalRequests: 1,
          successRequests: isError ? 0 : 1,
          errorRequests: isError ? 1 : 0,
          totalResponseMs: elapsedMs,
        },
        $max: { maxResponseMs: elapsedMs },
      },
      { upsert: true }
    ).catch(() => {
      // Telemetry writes must never affect request flow
    });
  });

  next();
}

module.exports = { trackApiMetrics, toUtcDateKey };
