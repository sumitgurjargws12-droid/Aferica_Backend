const Admin = require("../models/Admin");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { verifyAuthToken } = require("../utils/authToken");

/**
 * Extracts and verifies the Bearer JWT token from the Authorization header
 * and ensures the referenced admin account exists and is active.
 */
const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = String(req.headers.authorization || "");
  if (!header.toLowerCase().startsWith("bearer ")) {
    throw new ApiError(
      401,
      "Authorization Bearer token is required. Please log in as admin."
    );
  }

  const token = header.slice(7).trim();
  if (!token) {
    throw new ApiError(401, "Authorization Bearer token is missing.");
  }

  const payload = verifyAuthToken(token);
  const admin = await Admin.findById(payload.sub).lean();

  if (!admin || admin.isActive === false) {
    throw new ApiError(401, "Admin account not found or deactivated.");
  }

  req.admin = admin;
  req.auth = payload;
  next();
});

module.exports = {
  requireAuth,
  Authorization: requireAuth,
};
