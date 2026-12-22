const express = require("express");
const {
  listCountries,
  getCountry,
  resolveFlagByName,
  createCountry,
  bulkCreateCountries,
  updateCountry,
  deleteCountry,
} = require("../controllers/countriesController");
const { requireAuth } = require("../middlewares/Authorization");

const router = express.Router();

router.get("/flag", resolveFlagByName);
router.get("/flag/:name", resolveFlagByName);
router.post("/bulk", requireAuth, bulkCreateCountries);
router.route("/").get(listCountries).post(requireAuth, createCountry);
router
  .route("/:id")
  .get(getCountry)
  .put(requireAuth, updateCountry)
  .patch(requireAuth, updateCountry)
  .delete(requireAuth, deleteCountry);

module.exports = router;
