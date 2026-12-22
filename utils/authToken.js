const dotenv = require("dotenv");
dotenv.config();
const crypto = require("crypto");
const ApiError = require("./ApiError");

const FALLBACK_TTL_SECONDS = 4 * 24 * 60 * 60; // 4 days

function parseTokenTtlSeconds(rawValue, fallback = FALLBACK_TTL_SECONDS) {
  const val = String(rawValue || "").trim().toLowerCase();
  if (!val) return fallback;

  if (/^\d+$/.test(val)) {
    const num = Number(val);
    return num > 0 ? num : fallback;
  }

  const match = val.match(/^(\d+)\s*([smhd])$/);
  if (!match) return fallback;

  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  const seconds = amount * (multipliers[unit] || 1);
  return seconds > 0 ? seconds : fallback;
}

const DEFAULT_TOKEN_TTL_SECONDS = parseTokenTtlSeconds(
  process.env.JWT_EXPIRATION,
  FALLBACK_TTL_SECONDS
);

function getJwtSecret() {
  return process.env.JWT_SECRET || "default-secret-key";
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(segment) {
  const normalized = String(segment || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padding = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padding), "base64").toString("utf8");
}

function hashPassword(plainPassword) {
  const password = String(plainPassword || "");
  if (password.length < 6) {
    throw new ApiError(400, "Password must be at least 6 characters long.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(plainPassword, storedHash) {
  const password = String(plainPassword || "");
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;

  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;

  return crypto.timingSafeEqual(derived, original);
}

function signAuthToken(admin, expiresInSeconds = DEFAULT_TOKEN_TTL_SECONDS) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    sub: String(admin._id),
    adminId: admin.adminId,
    name: admin.name,
    role: admin.role,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac("sha256", getJwtSecret())
    .update(signingInput)
    .digest();

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function verifyAuthToken(token) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) {
    throw new ApiError(401, "Invalid authorization token format.");
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const expectedSig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(signingInput)
    .digest();

  const normalizedSig = encodedSignature.replace(/-/g, "+").replace(/_/g, "/");
  const padding = (4 - (normalizedSig.length % 4)) % 4;
  const actualSig = Buffer.from(normalizedSig + "=".repeat(padding), "base64");

  if (
    expectedSig.length !== actualSig.length ||
    !crypto.timingSafeEqual(expectedSig, actualSig)
  ) {
    throw new ApiError(401, "Invalid or tampered authorization token.");
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    throw new ApiError(401, "Malformed authorization token payload.");
  }

  const now = Math.floor(Date.now() / 1000);
  if (!payload?.sub || (payload.exp && payload.exp < now)) {
    throw new ApiError(401, "Authorization token expired. Please log in again.");
  }

  return payload;
}

module.exports = {
  DEFAULT_TOKEN_TTL_SECONDS,
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
};
