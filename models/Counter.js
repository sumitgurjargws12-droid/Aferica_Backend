const mongoose = require("mongoose");

const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

const Counter = mongoose.models.Counter || mongoose.model("Counter", counterSchema);

/**
 * Generates an atomic sequential unique ID with prefix (e.g. CNT-0001, PRV-0001).
 */
async function getNextSequenceId(key, prefix, padLength = 4) {
  const doc = await Counter.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `${prefix}-${String(doc.seq).padStart(padLength, "0")}`;
}

async function reserveSequenceRange(key, prefix, count, padLength = 4) {
  if (!count || count <= 0) return [];
  const doc = await Counter.findByIdAndUpdate(
    key,
    { $inc: { seq: count } },
    { new: true, upsert: true }
  );
  const start = doc.seq - count + 1;
  const ids = [];
  for (let i = 0; i < count; i++) {
    ids.push(`${prefix}-${String(start + i).padStart(padLength, "0")}`);
  }
  return ids;
}

async function syncCounter(key, value) {
  await Counter.findByIdAndUpdate(
    key,
    { $max: { seq: value } },
    { upsert: true }
  );
}

module.exports = {
  Counter,
  getNextSequenceId,
  reserveSequenceRange,
  syncCounter,
};
