const express = require("express");
const {
  listGames,
  getGame,
  createGame,
  bulkCreateGames,
  updateGame,
  deleteGame,
  bulkDeleteGames,
} = require("../controllers/gamesController");
const { requireAuth } = require("../middlewares/Authorization");

const router = express.Router();

router.post("/bulk", requireAuth, bulkCreateGames);
router.delete("/bulk", requireAuth, bulkDeleteGames);
router.post("/bulk-delete", requireAuth, bulkDeleteGames);
router.route("/").get(listGames).post(requireAuth, createGame);
router
  .route("/:id")
  .get(getGame)
  .put(requireAuth, updateGame)
  .patch(requireAuth, updateGame)
  .delete(requireAuth, deleteGame);

module.exports = router;
