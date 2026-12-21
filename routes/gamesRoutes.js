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

const router = express.Router();

router.post("/bulk", bulkCreateGames);
router.delete("/bulk", bulkDeleteGames);
router.post("/bulk-delete", bulkDeleteGames);
router.route("/").get(listGames).post(createGame);
router
  .route("/:id")
  .get(getGame)
  .put(updateGame)
  .patch(updateGame)
  .delete(deleteGame);

module.exports = router;
