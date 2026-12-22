const express = require("express");
const {
  listProviders,
  getProvider,
  createProvider,
  bulkCreateProviders,
  updateProvider,
  deleteProvider,
  bulkDeleteProviders,
} = require("../controllers/providersController");
const { requireAuth } = require("../middlewares/Authorization");

const router = express.Router();

router.post("/bulk", requireAuth, bulkCreateProviders);
router.delete("/bulk", requireAuth, bulkDeleteProviders);
router.post("/bulk-delete", requireAuth, bulkDeleteProviders);
router.route("/").get(listProviders).post(requireAuth, createProvider);
router
  .route("/:id")
  .get(getProvider)
  .put(requireAuth, updateProvider)
  .patch(requireAuth, updateProvider)
  .delete(requireAuth, deleteProvider);

module.exports = router;
