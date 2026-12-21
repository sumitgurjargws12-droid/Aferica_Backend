const express = require("express");
const {
  listProviders,
  getProvider,
  createProvider,
  bulkCreateProviders,
  updateProvider,
  deleteProvider,
} = require("../controllers/providersController");

const router = express.Router();

router.post("/bulk", bulkCreateProviders);
router.route("/").get(listProviders).post(createProvider);
router
  .route("/:id")
  .get(getProvider)
  .put(updateProvider)
  .patch(updateProvider)
  .delete(deleteProvider);

module.exports = router;
