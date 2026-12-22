const express = require("express");
const {
  authStatus,
  registerAdmin,
  loginAdmin,
  getMe,
  updateAdminProfile,
} = require("../controllers/authController");
const { requireAuth } = require("../middlewares/Authorization");

const router = express.Router();

router.get("/status", authStatus);
router.post("/register", registerAdmin);
router.post("/login", loginAdmin);
router
  .route("/me")
  .get(requireAuth, getMe)
  .put(requireAuth, updateAdminProfile)
  .patch(requireAuth, updateAdminProfile);
router
  .route("/profile")
  .get(requireAuth, getMe)
  .put(requireAuth, updateAdminProfile)
  .patch(requireAuth, updateAdminProfile);
router
  .route("/edit")
  .put(requireAuth, updateAdminProfile)
  .patch(requireAuth, updateAdminProfile);

module.exports = router;
