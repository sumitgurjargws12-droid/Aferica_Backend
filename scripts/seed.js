require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const { connectDB } = require("../config/db");
const Country = require("../models/Country");
const Provider = require("../models/Provider");
const Game = require("../models/Game");
const { syncCounter } = require("../models/Counter");

async function runSeed() {
  await connectDB();

  const storeDir = path.resolve(__dirname, "..", "..", "FrontEnd", "data", "store");
  const countriesPath = path.join(storeDir, "countries.json");
  const providersPath = path.join(storeDir, "providers.json");
  const gamesPath = path.join(storeDir, "games.json");

  if (!fs.existsSync(countriesPath) || !fs.existsSync(providersPath) || !fs.existsSync(gamesPath)) {
    throw new Error("Seed source JSON files not found in FrontEnd/data/store.");
  }

  const countriesRaw = JSON.parse(fs.readFileSync(countriesPath, "utf8"));
  const providersRaw = JSON.parse(fs.readFileSync(providersPath, "utf8"));
  const gamesRaw = JSON.parse(fs.readFileSync(gamesPath, "utf8"));

  const existingCountries = await Country.countDocuments();
  if (existingCountries > 0 && !process.argv.includes("--force")) {
    console.log(
      `Database already seeded (${existingCountries} countries). Pass --force to re-seed.`
    );
    await mongoose.disconnect();
    return;
  }

  await Promise.all([
    Country.deleteMany({}),
    Provider.deleteMany({}),
    Game.deleteMany({}),
  ]);

  const countriesDocs = countriesRaw.map((c, idx) => ({
    ...c,
    countryId: `CNT-${String(idx + 1).padStart(4, "0")}`,
    code: c.code.toUpperCase(),
  }));

  const defaultCountryId = countriesDocs[0]?.countryId || "CNT-0001";
  const slugToProviderId = new Map();

  const providersDocs = providersRaw.map((p, idx) => {
    const providerId = `PRV-${String(idx + 1).padStart(4, "0")}`;
    slugToProviderId.set(p.slug, providerId);
    return {
      ...p,
      providerId,
      countryId: defaultCountryId,
    };
  });

  const gamesDocs = gamesRaw.map((g) => ({
    ...g,
    countryId: defaultCountryId,
    providerId: slugToProviderId.get(g.providerSlug) || "PRV-0001",
  }));

  await Country.insertMany(countriesDocs);
  await Provider.insertMany(providersDocs);
  await Game.insertMany(gamesDocs, { ordered: false });

  await Promise.all([
    syncCounter("countryId", countriesDocs.length),
    syncCounter("providerId", providersDocs.length),
    syncCounter("gameId", gamesDocs.length),
  ]);

  console.log(
    `Seeded MongoDB: ${countriesDocs.length} countries, ${providersDocs.length} providers, ${gamesDocs.length} games.`
  );
  await mongoose.disconnect();
}

runSeed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
