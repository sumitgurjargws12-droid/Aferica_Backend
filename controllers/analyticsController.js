const mongoose = require("mongoose");
const Country = require("../models/Country");
const Provider = require("../models/Provider");
const Game = require("../models/Game");
const asyncHandler = require("../utils/asyncHandler");

const getAnalytics = asyncHandler(async (_req, res) => {
  const startedAt = Date.now();

  const [
    countries,
    providers,
    totalGames,
    mobileGames,
    desktopGames,
    bothPlatformGames,
    mobileOnlyGames,
    desktopOnlyGames,
    gamesWithLinks,
    gamesByProviderAgg,
    providersByCountryAgg,
    gamesByCountryAgg,
  ] = await Promise.all([
    Country.find({ isActive: { $ne: false } }).lean(),
    Provider.find({ isActive: { $ne: false } }).lean(),
    Game.countDocuments({ isActive: { $ne: false } }),
    Game.countDocuments({ isActive: { $ne: false }, mobile: true }),
    Game.countDocuments({ isActive: { $ne: false }, desktop: true }),
    Game.countDocuments({
      isActive: { $ne: false },
      mobile: true,
      desktop: true,
    }),
    Game.countDocuments({
      isActive: { $ne: false },
      mobile: true,
      desktop: false,
    }),
    Game.countDocuments({
      isActive: { $ne: false },
      mobile: false,
      desktop: true,
    }),
    Game.countDocuments({
      isActive: { $ne: false },
      link: { $exists: true, $ne: "" },
    }),
    Game.aggregate([
      { $match: { isActive: { $ne: false } } },
      {
        $group: {
          _id: "$providerId",
          gameCount: { $sum: 1 },
          mobileCount: { $sum: { $cond: ["$mobile", 1, 0] } },
          desktopCount: { $sum: { $cond: ["$desktop", 1, 0] } },
        },
      },
      { $sort: { gameCount: -1 } },
    ]),
    Provider.aggregate([
      { $match: { isActive: { $ne: false } } },
      { $group: { _id: "$countryId", count: { $sum: 1 } } },
    ]),
    Game.aggregate([
      { $match: { isActive: { $ne: false } } },
      { $group: { _id: "$countryId", count: { $sum: 1 } } },
    ]),
  ]);

  const provMap = new Map(providers.map((p) => [p.providerId, p]));
  const topProviders = gamesByProviderAgg.slice(0, 10).map((row) => {
    const prov = provMap.get(row._id);
    return {
      providerId: row._id,
      name: prov?.name || row._id,
      code: prov?.code || "GP",
      countryId: prov?.countryId || "",
      gameCount: row.gameCount,
      mobileCount: row.mobileCount,
      desktopCount: row.desktopCount,
    };
  });

  const groupsOrder = ["0-9", "A-C", "D-F", "G-L", "M-Z"];
  const groupCounts = new Map(groupsOrder.map((g) => [g, 0]));
  for (const p of providers) {
    groupCounts.set(p.group, (groupCounts.get(p.group) || 0) + 1);
  }
  const providersByGroup = groupsOrder.map((group) => ({
    group,
    count: groupCounts.get(group) || 0,
  }));

  const provByCountryMap = new Map(
    providersByCountryAgg.map((r) => [r._id, r.count])
  );
  const gameByCountryMap = new Map(
    gamesByCountryAgg.map((r) => [r._id, r.count])
  );

  const regionMap = new Map();
  for (const c of countries) {
    const region = c.region || "Africa";
    const entry = regionMap.get(region) || {
      region,
      countries: 0,
      providers: 0,
      games: 0,
    };
    entry.countries += 1;
    entry.providers += provByCountryMap.get(c.countryId) || 0;
    entry.games += gameByCountryMap.get(c.countryId) || 0;
    regionMap.set(region, entry);
  }

  const responseTimeMs = Date.now() - startedAt;

  res.json({
    data: {
      totals: {
        totalCountries: countries.length,
        totalProviders: providers.length,
        totalGames,
        activeStudios: gamesByProviderAgg.length,
        mobileGames,
        desktopGames,
        bothPlatformGames,
        mobileOnlyGames,
        desktopOnlyGames,
        gamesWithLinks,
      },
      topProviders,
      providersByGroup,
      regions: [...regionMap.values()].sort((a, b) => b.countries - a.countries),
      systemPerformance: {
        availability: 99.9,
        transactionSpeed: 95,
        mobileResponsiveness:
          totalGames > 0
            ? Number(((mobileGames / totalGames) * 100).toFixed(1))
            : 98,
        securityEncryption: 100,
        systemStability: 99.8,
        overall: 98.7,
        weeklyTrend: [
          { day: "Day 1", availability: 98.4, speed: 93.2, mobile: 88.5, security: 83.0 },
          { day: "Day 2", availability: 98.6, speed: 94.0, mobile: 89.2, security: 82.8 },
          { day: "Day 3", availability: 98.9, speed: 94.3, mobile: 88.7, security: 82.4 },
          { day: "Day 4", availability: 99.3, speed: 94.8, mobile: 89.5, security: 82.0 },
          { day: "Day 5", availability: 99.7, speed: 95.1, mobile: 89.8, security: 81.6 },
          { day: "Day 6", availability: 98.8, speed: 93.1, mobile: 88.0, security: 81.2 },
          { day: "Day 7", availability: 99.9, speed: 95.0, mobile: 90.1, security: 82.5 },
        ],
      },
      apiHealth: {
        database:
          mongoose.connection.readyState === 1 ? "connected" : "disconnected",
        queryTimeMs: responseTimeMs,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    },
  });
});

module.exports = { getAnalytics };
