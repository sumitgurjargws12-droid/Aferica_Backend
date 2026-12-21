const express = require("express");
const mongoose = require("mongoose");

const router = express.Router();

router.get("/", (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.json({
    status: "ok",
    service: "africas-bet-backend",
    database: dbReady ? "connected" : "disconnected",
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
