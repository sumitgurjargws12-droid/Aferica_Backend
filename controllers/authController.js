const Admin = require("../models/Admin");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const {
  DEFAULT_TOKEN_TTL_SECONDS,
  hashPassword,
  verifyPassword,
  signAuthToken,
} = require("../utils/authToken");

const authStatus = asyncHandler(async (_req, res) => {
  const count = await Admin.countDocuments({ isActive: { $ne: false } });
  res.json({
    data: {
      hasAdmin: count > 0,
      adminCount: count,
    },
  });
});

const registerAdmin = asyncHandler(async (req, res) => {
  const existingCount = await Admin.countDocuments();
  if (existingCount > 0) {
    throw new ApiError(
      403,
      "Admin already registered. Registration is locked — please log in and edit admin credentials instead."
    );
  }

  const rawId =
    req.body?.adminId ?? req.body?.username ?? req.body?.email ?? "";
  const adminId = String(rawId).trim().toLowerCase();
  const password = String(req.body?.password || "");
  const name = String(req.body?.name || "").trim() || "Admin";

  if (!adminId || adminId.length < 3) {
    throw new ApiError(
      400,
      "Admin ID must be at least 3 characters (letters, numbers, email, or _ . -)."
    );
  }

  if (!password || password.length < 6) {
    throw new ApiError(400, "Password must be at least 6 characters long.");
  }

  const requiredRegisterKey = process.env.ADMIN_REGISTER_KEY?.trim();
  if (requiredRegisterKey) {
    const providedKey = String(
      req.body?.registerKey || req.headers["x-admin-register-key"] || ""
    ).trim();
    if (providedKey !== requiredRegisterKey) {
      throw new ApiError(403, "Invalid admin registration key.");
    }
  }

  const admin = await Admin.create({
    adminId,
    name,
    passwordHash: hashPassword(password),
    role: "superadmin",
    lastLoginAt: new Date(),
  });

  const token = signAuthToken(admin);

  res.status(201).json({
    data: {
      admin: admin.toSafeJSON(),
      token,
      tokenType: "Bearer",
      expiresIn: process.env.JWT_EXPIRATION || `${Math.round(DEFAULT_TOKEN_TTL_SECONDS / 86400)}d`,
    },
  });
});

const loginAdmin = asyncHandler(async (req, res) => {
  const rawId =
    req.body?.adminId ?? req.body?.username ?? req.body?.email ?? "";
  const adminId = String(rawId).trim().toLowerCase();
  const password = String(req.body?.password || "");

  if (!adminId || !password) {
    throw new ApiError(400, "Admin ID and password are required.");
  }

  const admin = await Admin.findOne({ adminId }).select("+passwordHash");
  if (!admin || !verifyPassword(password, admin.passwordHash)) {
    throw new ApiError(401, "Invalid Admin ID or password.");
  }

  if (admin.isActive === false) {
    throw new ApiError(403, "This admin account has been deactivated.");
  }

  admin.lastLoginAt = new Date();
  await admin.save();

  const token = signAuthToken(admin);

  res.json({
    data: {
      admin: admin.toSafeJSON(),
      token,
      tokenType: "Bearer",
      expiresIn: process.env.JWT_EXPIRATION || `${Math.round(DEFAULT_TOKEN_TTL_SECONDS / 86400)}d`,
    },
  });
});

const getMe = asyncHandler(async (req, res) => {
  res.json({
    data: req.admin,
  });
});

const updateAdminProfile = asyncHandler(async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || "");
  if (!currentPassword) {
    throw new ApiError(400, "Current password is required to edit admin details.");
  }

  const admin = await Admin.findById(req.admin._id).select("+passwordHash");
  if (!admin || !verifyPassword(currentPassword, admin.passwordHash)) {
    throw new ApiError(401, "Current password is incorrect.");
  }

  const rawNextId = req.body?.adminId ?? req.body?.newAdminId;
  if (rawNextId !== undefined) {
    const nextAdminId = String(rawNextId).trim().toLowerCase();
    if (!nextAdminId || nextAdminId.length < 3) {
      throw new ApiError(400, "Admin ID must be at least 3 characters.");
    }
    if (nextAdminId !== admin.adminId) {
      const taken = await Admin.exists({
        adminId: nextAdminId,
        _id: { $ne: admin._id },
      });
      if (taken) {
        throw new ApiError(409, `Admin ID '${nextAdminId}' already exists.`);
      }
      admin.adminId = nextAdminId;
    }
  }

  if (req.body?.name !== undefined) {
    const nextName = String(req.body.name).trim();
    if (nextName) admin.name = nextName;
  }

  const nextPassword = String(req.body?.newPassword || "");
  if (nextPassword) {
    admin.passwordHash = hashPassword(nextPassword);
  }

  await admin.save();
  const token = signAuthToken(admin);

  res.json({
    data: {
      admin: admin.toSafeJSON(),
      token,
      tokenType: "Bearer",
      expiresIn: process.env.JWT_EXPIRATION || `${Math.round(DEFAULT_TOKEN_TTL_SECONDS / 86400)}d`,
    },
  });
});

module.exports = {
  authStatus,
  registerAdmin,
  loginAdmin,
  getMe,
  updateAdminProfile,
};
