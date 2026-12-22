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

const router = express.Router();

router.get("/flag", resolveFlagByName);
router.get("/flag/:name", resolveFlagByName);
router.post("/bulk", bulkCreateCountries);
router.route("/").get(listCountries).post(createCountry);
router
  .route("/:id")
  .get(getCountry)
  .put(updateCountry)
  .patch(updateCountry)
  .delete(deleteCountry);

module.exports = router;
