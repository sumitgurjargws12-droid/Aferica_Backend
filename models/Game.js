const mongoose = require("mongoose");

const gameSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    gameId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    countryId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    countryIds: {
      type: [String],
      default: undefined,
      index: true,
    },
    providerId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    providerSlug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    feedProvider: {
      type: String,
      default: "",
      trim: true,
    },
    mobile: {
      type: Boolean,
      default: true,
    },
    desktop: {
      type: Boolean,
      default: true,
    },
    category: {
      type: String,
      default: "",
      trim: true,
    },
    link: {
      type: String,
      default: "",
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, versionKey: false }
);

gameSchema.index({ countryId: 1, providerId: 1 });

const Game = mongoose.models.Game || mongoose.model("Game", gameSchema);

module.exports = Game;
