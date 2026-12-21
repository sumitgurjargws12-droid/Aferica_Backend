const mongoose = require("mongoose");
const Country = require("../models/Country");
const Provider = require("../models/Provider");
const Game = require("../models/Game");
const {
  getNextSequenceId,
  reserveSequenceRange,
} = require("../models/Counter");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const {
  deriveProviderCode,
  deriveProviderGroup,
  formatGameCount,
  slugify,
} = require("../utils/helpers");

function buildProviderQuery(idOrSlug, countryId) {
  const conditions = [{ providerId: idOrSlug }, { slug: idOrSlug.toLowerCase() }];
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    conditions.push({ _id: idOrSlug });
  }
  const query = { $or: conditions };
  if (countryId) {
    query.countryId = countryId;
  }
  return query;
}

const listProviders = asyncHandler(async (req, res) => {
  const { countryId, group, q, hasGames, includeInactive } = req.query;
  const filter = {};

  if (includeInactive !== "true") {
    filter.isActive = { $ne: false };
  }
  if (countryId && countryId !== "all") {
    filter.countryId = countryId.trim();
  }
  if (group && group !== "All providers") {
    filter.group = group.trim();
  }
  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: regex }, { slug: regex }, { providerId: regex }];
  }

  const [providers, countries, gameAgg] = await Promise.all([
    Provider.find(filter).sort({ name: 1 }).lean(),
    Country.find().select("countryId name code slug").lean(),
    Game.aggregate([
      { $match: { isActive: { $ne: false } } },
      { $group: { _id: "$providerId", count: { $sum: 1 } } },
    ]),
  ]);

  const countryMap = new Map(countries.map((c) => [c.countryId, c]));
  const gameCountMap = new Map(gameAgg.map((r) => [r._id, r.count]));

  let data = providers.map((p) => {
    const gameCount = gameCountMap.get(p.providerId) || 0;
    const country = countryMap.get(p.countryId);
    return {
      ...p,
      countryName: country?.name || null,
      countryCode: country?.code || null,
      gameCount,
      games: formatGameCount(gameCount),
    };
  });

  if (hasGames === "true") {
    data = data.filter((p) => p.gameCount > 0);
  } else if (hasGames === "false") {
    data = data.filter((p) => p.gameCount === 0);
  }

  const totalGames = data.reduce((sum, p) => sum + p.gameCount, 0);

  res.json({
    data,
    meta: { total: data.length, totalGames },
  });
});

const getProvider = asyncHandler(async (req, res) => {
  const provider = await Provider.findOne(
    buildProviderQuery(req.params.id, req.query.countryId)
  ).lean();

  if (!provider) {
    throw new ApiError(404, `Provider '${req.params.id}' not found.`);
  }

  const [country, gameCount] = await Promise.all([
    Country.findOne({ countryId: provider.countryId })
      .select("countryId name code slug")
      .lean(),
    Game.countDocuments({
      providerId: provider.providerId,
      isActive: { $ne: false },
    }),
  ]);

  const payload = {
    ...provider,
    countryName: country?.name || null,
    countryCode: country?.code || null,
    gameCount,
    games: formatGameCount(gameCount),
  };

  if (req.query.includeGames === "true") {
    const page = Math.max(Number(req.query.page || 1), 1);
    const limit = Math.min(Math.max(Number(req.query.limit || 48), 1), 200);
    const [items, total] = await Promise.all([
      Game.find({ providerId: provider.providerId, isActive: { $ne: false } })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Game.countDocuments({
        providerId: provider.providerId,
        isActive: { $ne: false },
      }),
    ]);

    return res.json({
      data: payload,
      games: {
        items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }

  return res.json({ data: payload });
});

const createProvider = asyncHandler(async (req, res) => {
  const name = req.body?.name?.trim();
  const rawCountryId = req.body?.countryId?.trim();

  if (!name) {
    throw new ApiError(400, "Provider name is required.");
  }
  if (!rawCountryId) {
    throw new ApiError(400, "countryId is required to register a provider.");
  }

  const country = await Country.findOne({
    $or: [
      { countryId: rawCountryId },
      { slug: rawCountryId.toLowerCase() },
      { code: rawCountryId.toUpperCase() },
    ],
  }).lean();

  if (!country) {
    throw new ApiError(404, `Country '${rawCountryId}' not found.`);
  }

  const slug = slugify(req.body?.slug?.trim() || name);
  if (!slug) {
    throw new ApiError(400, "Valid provider slug could not be derived.");
  }

  const duplicate = await Provider.findOne({
    countryId: country.countryId,
    slug,
  }).lean();
  if (duplicate) {
    throw new ApiError(
      409,
      `Provider '${name}' already exists for ${country.name} (${country.countryId}).`
    );
  }

  const providerId =
    req.body?.providerId?.trim().toUpperCase() ||
    (await getNextSequenceId("providerId", "PRV", 4));

  const created = await Provider.create({
    providerId,
    countryId: country.countryId,
    slug,
    code: (req.body?.code?.trim() || deriveProviderCode(name))
      .toUpperCase()
      .slice(0, 3),
    name,
    group: req.body?.group || deriveProviderGroup(name),
    source: req.body?.source?.trim() || "custom",
    isActive: req.body?.isActive ?? true,
  });

  res.status(201).json({
    data: {
      ...created.toObject(),
      countryName: country.name,
      countryCode: country.code,
      gameCount: 0,
      games: "0 games",
    },
  });
});

const bulkCreateProviders = asyncHandler(async (req, res) => {
  const rawCountryId = req.body?.countryId?.trim();
  const rawList = req.body?.providers;

  if (!rawCountryId) {
    throw new ApiError(400, "countryId is required for bulk provider upload.");
  }
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new ApiError(400, "providers array is required and cannot be empty.");
  }

  const country = await Country.findOne({
    $or: [
      { countryId: rawCountryId },
      { slug: rawCountryId.toLowerCase() },
      { code: rawCountryId.toUpperCase() },
    ],
  }).lean();

  if (!country) {
    throw new ApiError(404, `Country '${rawCountryId}' not found.`);
  }

  const existingInCountry = await Provider.find({
    countryId: country.countryId,
  })
    .select("slug")
    .lean();
  const usedSlugs = new Set(existingInCountry.map((p) => p.slug));

  const pending = [];
  const skipped = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = typeof rawList[i] === "string" ? { name: rawList[i] } : rawList[i];
    const name = item?.name?.trim();
    if (!name) {
      skipped.push({ index: i, name: "", reason: "Missing provider name" });
      continue;
    }

    const slug = slugify(item?.slug?.trim() || name);
    if (!slug) {
      skipped.push({ index: i, name, reason: "Invalid provider name" });
      continue;
    }
    if (usedSlugs.has(slug)) {
      skipped.push({
        index: i,
        name,
        reason: `Already exists in ${country.countryId}`,
      });
      continue;
    }

    usedSlugs.add(slug);
    pending.push({
      countryId: country.countryId,
      slug,
      code: (item?.code?.trim() || deriveProviderCode(name))
        .toUpperCase()
        .slice(0, 3),
      name,
      group: item?.group || deriveProviderGroup(name),
      source: item?.source?.trim() || "bulk",
      isActive: item?.isActive ?? true,
    });
  }

  const providerIds = await reserveSequenceRange(
    "providerId",
    "PRV",
    pending.length,
    4
  );

  const toInsert = pending.map((doc, idx) => ({
    ...doc,
    providerId: providerIds[idx],
  }));

  const inserted =
    toInsert.length > 0
      ? await Provider.insertMany(toInsert, { ordered: false })
      : [];

  const enriched = inserted.map((p) => ({
    ...p.toObject(),
    countryName: country.name,
    countryCode: country.code,
    gameCount: 0,
    games: "0 games",
  }));

  res.status(201).json({
    data: enriched,
    meta: {
      countryId: country.countryId,
      countryName: country.name,
      insertedCount: enriched.length,
      skippedCount: skipped.length,
      skipped,
    },
  });
});

const updateProvider = asyncHandler(async (req, res) => {
  const provider = await Provider.findOne(
    buildProviderQuery(req.params.id, req.query.countryId)
  );
  if (!provider) {
    throw new ApiError(404, `Provider '${req.params.id}' not found.`);
  }

  const updates = req.body || {};

  if (updates.countryId && updates.countryId !== provider.countryId) {
    const nextCountry = await Country.findOne({
      countryId: String(updates.countryId).trim(),
    }).lean();
    if (!nextCountry) {
      throw new ApiError(404, `Country '${updates.countryId}' not found.`);
    }
    provider.countryId = nextCountry.countryId;
    await Game.updateMany(
      { providerId: provider.providerId },
      { $set: { countryId: nextCountry.countryId } }
    );
  }

  if (updates.name !== undefined) {
    const nextName = String(updates.name).trim();
    if (!nextName) throw new ApiError(400, "Provider name cannot be empty.");
    provider.name = nextName;
    if (!updates.slug) {
      const nextSlug = slugify(nextName);
      if (nextSlug) {
        provider.slug = nextSlug;
        await Game.updateMany(
          { providerId: provider.providerId },
          { $set: { providerSlug: nextSlug } }
        );
      }
    }
    if (!updates.group) {
      provider.group = deriveProviderGroup(nextName);
    }
  }

  if (updates.code !== undefined) {
    provider.code = String(updates.code).trim().toUpperCase().slice(0, 3);
  }
  if (updates.group !== undefined) {
    provider.group = updates.group;
  }
  if (updates.isActive !== undefined) {
    provider.isActive = Boolean(updates.isActive);
  }

  await provider.save();

  const [country, gameCount] = await Promise.all([
    Country.findOne({ countryId: provider.countryId })
      .select("countryId name code")
      .lean(),
    Game.countDocuments({
      providerId: provider.providerId,
      isActive: { $ne: false },
    }),
  ]);

  res.json({
    data: {
      ...provider.toObject(),
      countryName: country?.name || null,
      countryCode: country?.code || null,
      gameCount,
      games: formatGameCount(gameCount),
    },
  });
});

const deleteProvider = asyncHandler(async (req, res) => {
  const provider = await Provider.findOne(
    buildProviderQuery(req.params.id, req.query.countryId)
  );
  if (!provider) {
    throw new ApiError(404, `Provider '${req.params.id}' not found.`);
  }

  const cascade = req.query.cascade === "true";
  const gameCount = await Game.countDocuments({
    providerId: provider.providerId,
  });

  if (gameCount > 0 && !cascade) {
    throw new ApiError(
      409,
      `Provider '${provider.name}' still has ${gameCount} game(s). Pass ?cascade=true to remove them too.`
    );
  }

  if (cascade) {
    await Game.deleteMany({ providerId: provider.providerId });
  }

  await provider.deleteOne();
  res.json({ ok: true, deletedProviderId: provider.providerId });
});

const bulkDeleteProviders = asyncHandler(async (req, res) => {
  const rawIds = req.body?.providerIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new ApiError(400, "providerIds array is required and cannot be empty.");
  }

  const providerIds = [
    ...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean)),
  ];
  if (providerIds.length === 0) {
    throw new ApiError(400, "No valid providerIds provided.");
  }

  const cascade =
    req.body?.cascade === true || req.query.cascade === "true";

  const linkedGamesCount = await Game.countDocuments({
    providerId: { $in: providerIds },
  });

  if (linkedGamesCount > 0 && !cascade) {
    throw new ApiError(
      409,
      `Selected providers still have ${linkedGamesCount} game(s). Pass cascade=true to delete them too.`
    );
  }

  let deletedGames = 0;
  if (linkedGamesCount > 0 && cascade) {
    const gameRes = await Game.deleteMany({
      providerId: { $in: providerIds },
    });
    deletedGames = gameRes.deletedCount || 0;
  }

  const provRes = await Provider.deleteMany({
    providerId: { $in: providerIds },
  });

  res.json({
    ok: true,
    deletedProviders: provRes.deletedCount || 0,
    deletedGames,
  });
});

module.exports = {
  listProviders,
  getProvider,
  createProvider,
  bulkCreateProviders,
  updateProvider,
  deleteProvider,
  bulkDeleteProviders,
};
