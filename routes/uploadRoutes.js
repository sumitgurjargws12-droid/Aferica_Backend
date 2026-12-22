const express = require("express");
const multer = require("multer");
const pdfParse = require("pdf-parse");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { requireAuth } = require("../middlewares/Authorization");

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const router = express.Router();

router.post(
  "/parse-pdf",
  requireAuth,
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new ApiError(400, "PDF file is required.");
    }

    const isPdf =
      req.file.mimetype === "application/pdf" ||
      req.file.originalname.toLowerCase().endsWith(".pdf");

    if (!isPdf) {
      throw new ApiError(400, "Only .pdf files are supported on this endpoint.");
    }

    const parsed = await pdfParse(req.file.buffer);
    res.json({
      data: {
        text: parsed.text || "",
        numPages: parsed.numpages || 1,
        maxSizeMb: 15,
      },
    });
  })
);

module.exports = router;
