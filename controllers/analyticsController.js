const mongoose = require("mongoose");
const Admin = require("../models/Admin");
const Country = require("../models/Country");
const Provider = require("../models/Provider");
const Game = require("../models/Game");
const PerformanceMetric = require("../models/PerformanceMetric");
const asyncHandler = require("../utils/asyncHandler");

function formatDayLabel(date) {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function getLastNDays(days = 7) {
  const result = [];
  const today = new Date();
  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate() - offset
      )
    );
    result.push({
      dateKey: d.toISOString().slice(0, 10),
      label: formatDayLabel(d),
    });
  }
  return result;
}

function computeSpeedScore(avgLatencyMs) {
  const ms = Number(avgLatencyMs || 0);
  if (ms <= 0) return 100;
  return Number(Math.max(40, Math.min(100, 100 - ms / 25)).toFixed(1));
}

const getAnalytics = asyncHandler(async (_req, res) => {
  const startedAt = Date.now();
  const windowDays = getLastNDays(7);
  const windowStartDate = new Date(`${windowDays[0].dateKey}T00:00:00.000Z`);
  const windowKeys = windowDays.map((d) => d.dateKey);

  const [
    countries,
    providers,
    adminCount,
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
    telemetryDocs,
    baseGamesBeforeWindow,
    baseMobileBeforeWindow,
    dailyGamesAgg,
  ] = await Promise.all([
    Country.find({ isActive: { $ne: false } }).lean(),
    Provider.find({ isActive: { $ne: false } }).lean(),
    Admin.countDocuments({ isActive: { $ne: false } }),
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
      {
        $project: {
          effectiveCountries: {
            $setUnion: [["$countryId"], { $ifNull: ["$countryIds", []] }],
          },
        },
      },
      { $unwind: "$effectiveCountries" },
      { $group: { _id: "$effectiveCountries", count: { $sum: 1 } } },
    ]),
    Game.aggregate([
      { $match: { isActive: { $ne: false } } },
      {
        $project: {
          effectiveCountries: {
            $setUnion: [["$countryId"], { $ifNull: ["$countryIds", []] }],
          },
        },
      },
      { $unwind: "$effectiveCountries" },
      { $group: { _id: "$effectiveCountries", count: { $sum: 1 } } },
    ]),
    PerformanceMetric.find({ dateKey: { $in: windowKeys } }).lean(),
    Game.countDocuments({
      isActive: { $ne: false },
      createdAt: { $lt: windowStartDate },
    }),
    Game.countDocuments({
      isActive: { $ne: false },
      mobile: true,
      createdAt: { $lt: windowStartDate },
    }),
    Game.aggregate([
      {
        $match: {
          isActive: { $ne: false },
          createdAt: { $gte: windowStartDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
          },
          totalAdded: { $sum: 1 },
          mobileAdded: { $sum: { $cond: ["$mobile", 1, 0] } },
        },
      },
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

  const responseTimeMs = Math.max(1, Date.now() - startedAt);
  const dbConnected = mongoose.connection.readyState === 1;

  // Live Security Score from actual runtime posture
  const securityEncryption =
    (adminCount > 0 ? 50 : 0) +
    (process.env.JWT_SECRET ? 30 : 15) +
    20; // Helmet + Bearer Authorization middleware active

  const telemetryMap = new Map(telemetryDocs.map((doc) => [doc.dateKey, doc]));
  const dailyGamesMap = new Map(dailyGamesAgg.map((doc) => [doc._id, doc]));

  let runningGames = baseGamesBeforeWindow;
  let runningMobile = baseMobileBeforeWindow;
  let sumRequests7d = 0;
  let sumSuccess7d = 0;
  let sumResponseMs7d = 0;

  const weeklyTrend = windowDays.map((day) => {
    const dailyGame = dailyGamesMap.get(day.dateKey);
    runningGames += dailyGame?.totalAdded || 0;
    runningMobile += dailyGame?.mobileAdded || 0;

    const metric = telemetryMap.get(day.dateKey);
    const reqs = metric?.totalRequests || 0;
    const succ = metric?.successRequests || 0;
    const totMs = metric?.totalResponseMs || 0;

    sumRequests7d += reqs;
    sumSuccess7d += succ;
    sumResponseMs7d += totMs;

    const dayAvailability =
      reqs > 0 ? Number(((succ / reqs) * 100).toFixed(1)) : dbConnected ? 100 : 0;
    const dayAvgMs = reqs > 0 ? Math.round(totMs / reqs) : responseTimeMs;
    const daySpeed = computeSpeedScore(dayAvgMs);
    const dayMobile =
      runningGames > 0
        ? Number(((runningMobile / runningGames) * 100).toFixed(1))
        : 0;

    return {
      day: day.label,
      dateKey: day.dateKey,
      availability: dayAvailability,
      speed: daySpeed,
      mobile: dayMobile,
      security: securityEncryption,
      requests: reqs,
      gamesCount: runningGames,
    };
  });

  const availability =
    sumRequests7d > 0
      ? Number(((sumSuccess7d / sumRequests7d) * 100).toFixed(1))
      : dbConnected
        ? 100
        : 0;

  const avgResponseMs =
    sumRequests7d > 0
      ? Math.round(sumResponseMs7d / sumRequests7d)
      : responseTimeMs;

  const transactionSpeed = computeSpeedScore(avgResponseMs);
  const mobileResponsiveness =
    totalGames > 0 ? Number(((mobileGames / totalGames) * 100).toFixed(1)) : 0;
  const systemStability = Number(
    (((dbConnected ? 100 : 0) + availability) / 2).toFixed(1)
  );
  const overall = Number(
    (
      (availability +
        transactionSpeed +
        mobileResponsiveness +
        securityEncryption +
        systemStability) /
      5
    ).toFixed(1)
  );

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
        totalTrackedRequests: sumRequests7d,
      },
      topProviders,
      providersByGroup,
      regions: [...regionMap.values()].sort((a, b) => b.countries - a.countries),
      systemPerformance: {
        availability,
        transactionSpeed,
        avgResponseMs,
        mobileResponsiveness,
        securityEncryption,
        systemStability,
        overall,
        weeklyTrend,
      },
      apiHealth: {
        database: dbConnected ? "connected" : "disconnected",
        queryTimeMs: responseTimeMs,
        avgResponseMs,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    },
  });
});

module.exports = { getAnalytics };
