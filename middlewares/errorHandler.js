const ApiError = require("../utils/ApiError");

function notFoundHandler(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      error: "File too large. Max 15 MB accepted.",
    });
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || {}).join(", ");
    return res.status(409).json({
      error: `Duplicate value for field(s): ${fields || "unique field"}`,
    });
  }

  if (err?.name === "ValidationError") {
    return res.status(400).json({
      error: err.message,
    });
  }

  if (err?.name === "CastError") {
    return res.status(400).json({
      error: `Invalid identifier: ${err.value}`,
    });
  }

  console.error("Unhandled error:", err);
  return res.status(500).json({
    error: "Internal server error",
  });
}

module.exports = { notFoundHandler, errorHandler };
