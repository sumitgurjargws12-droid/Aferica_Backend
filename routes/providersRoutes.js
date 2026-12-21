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

const router = express.Router();

router.post("/bulk", bulkCreateProviders);
router.delete("/bulk", bulkDeleteProviders);
router.post("/bulk-delete", bulkDeleteProviders);
router.route("/").get(listProviders).post(createProvider);
router
  .route("/:id")
  .get(getProvider)
  .put(updateProvider)
  .patch(updateProvider)
  .delete(deleteProvider);

module.exports = router;
