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
  appendAndFilter,
  buildCountryMatchFilter,
  deriveProviderCode,
  deriveProviderGroup,
  enrichCountryFields,
  formatGameCount,
  getDocCountryIds,
  normalizeExternalLink,
  resolveTargetCountries,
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
    appendAndFilter(filter, buildCountryMatchFilter(countryId.trim()));
  }
  if (group && group !== "All providers") {
    filter.group = group.trim();
  }
  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    appendAndFilter(filter, {
      $or: [
        { name: regex },
        { slug: regex },
        { providerId: regex },
        { countryId: regex },
        { countryIds: regex },
      ],
    });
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
    return {
      ...p,
      ...enrichCountryFields(p, countryMap),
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

  const [countries, gameCount] = await Promise.all([
    Country.find().select("countryId name code slug").lean(),
    Game.countDocuments({
      providerId: provider.providerId,
      isActive: { $ne: false },
    }),
  ]);
  const countryMap = new Map(countries.map((c) => [c.countryId, c]));

  const payload = {
    ...provider,
    ...enrichCountryFields(provider, countryMap),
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
  if (!name) {
    throw new ApiError(400, "Provider name is required.");
  }

  const targetCountries = await resolveTargetCountries(Country, req.body);
  const targetCountryIds = targetCountries.map((c) => c.countryId);

  const slug = slugify(req.body?.slug?.trim() || name);
  if (!slug) {
    throw new ApiError(400, "Valid provider slug could not be derived.");
  }

  const duplicate = await Provider.findOne({
    slug,
    $or: [
      { countryId: { $in: targetCountryIds } },
      { countryIds: { $in: targetCountryIds } },
    ],
  }).lean();
  if (duplicate) {
    throw new ApiError(
      409,
      `Provider '${name}' is already registered/authorized for one of the selected countries (${duplicate.providerId}). Edit that provider to manage its authorized countries.`
    );
  }

  const providerId =
    req.body?.providerId?.trim().toUpperCase() ||
    (await getNextSequenceId("providerId", "PRV", 4));

  const link = normalizeExternalLink(
    req.body?.link || req.body?.url || req.body?.website,
    "Provider link"
  );

  const created = await Provider.create({
    providerId,
    countryId: targetCountryIds[0],
    countryIds: targetCountryIds,
    slug,
    code: (req.body?.code?.trim() || deriveProviderCode(name))
      .toUpperCase()
      .slice(0, 3),
    name,
    group: req.body?.group || deriveProviderGroup(name),
    source: req.body?.source?.trim() || "custom",
    link,
    isActive: req.body?.isActive ?? true,
  });

  const countryMap = new Map(targetCountries.map((c) => [c.countryId, c]));

  res.status(201).json({
    data: {
      ...created.toObject(),
      ...enrichCountryFields(created, countryMap),
      gameCount: 0,
      games: "0 games",
    },
  });
});

const bulkCreateProviders = asyncHandler(async (req, res) => {
  const rawList = req.body?.providers;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new ApiError(400, "providers array is required and cannot be empty.");
  }

  const targetCountries = await resolveTargetCountries(Country, req.body);
  const targetCountryIds = targetCountries.map((c) => c.countryId);

  const validatedItems = [];
  const skipped = [];
  const seenBatchSlugs = new Set();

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
    if (seenBatchSlugs.has(slug)) {
      skipped.push({ index: i, name, reason: "Duplicate row in upload batch" });
      continue;
    }

    let link = "";
    try {
      link = normalizeExternalLink(
        item?.link || item?.url || item?.website || item?.providerLink,
        "Provider link"
      );
    } catch (err) {
      skipped.push({ index: i, name, reason: err.message });
      continue;
    }

    seenBatchSlugs.add(slug);
    validatedItems.push({
      index: i,
      slug,
      code: (item?.code?.trim() || deriveProviderCode(name))
        .toUpperCase()
        .slice(0, 3),
      name,
      group: item?.group || deriveProviderGroup(name),
      source: item?.source?.trim() || "bulk",
      link,
      isActive: item?.isActive ?? true,
    });
  }

  const existingBySlugDocs = await Provider.find({
    slug: { $in: validatedItems.map((v) => v.slug) },
  });
  const existingBySlug = new Map();
  for (const doc of existingBySlugDocs) {
    if (!existingBySlug.has(doc.slug)) {
      existingBySlug.set(doc.slug, doc);
    }
  }

  const pendingNew = [];
  const updatedDocs = [];

  for (const item of validatedItems) {
    const existingDoc = existingBySlug.get(item.slug);
    if (existingDoc) {
      const currentIds = getDocCountryIds(existingDoc);
      const missingIds = targetCountryIds.filter((id) => !currentIds.includes(id));

      if (missingIds.length === 0 && (!item.link || existingDoc.link === item.link)) {
        skipped.push({
          index: item.index,
          name: item.name,
          reason: "Already authorized for selected countries",
        });
        continue;
      }

      if (missingIds.length > 0) {
        existingDoc.countryIds = [...currentIds, ...missingIds];
        if (!existingDoc.countryId) {
          existingDoc.countryId = existingDoc.countryIds[0];
        }
      }
      if (item.link && !existingDoc.link) {
        existingDoc.link = item.link;
      }
      await existingDoc.save();
      updatedDocs.push(existingDoc);
      continue;
    }

    pendingNew.push({
      countryId: targetCountryIds[0],
      countryIds: targetCountryIds,
      slug: item.slug,
      code: item.code,
      name: item.name,
      group: item.group,
      source: item.source,
      link: item.link,
      isActive: item.isActive,
    });
  }

  const providerIds = await reserveSequenceRange(
    "providerId",
    "PRV",
    pendingNew.length,
    4
  );

  const toInsert = pendingNew.map((doc, idx) => ({
    ...doc,
    providerId: providerIds[idx],
  }));

  const inserted =
    toInsert.length > 0
      ? await Provider.insertMany(toInsert, { ordered: false })
      : [];

  const allCountries = await Country.find().select("countryId name code").lean();
  const countryMap = new Map(allCountries.map((c) => [c.countryId, c]));

  const enrichedNew = inserted.map((p) => ({
    ...p.toObject(),
    ...enrichCountryFields(p, countryMap),
    gameCount: 0,
    games: "0 games",
  }));

  const enrichedUpdated = updatedDocs.map((p) => ({
    ...p.toObject(),
    ...enrichCountryFields(p, countryMap),
  }));

  res.status(201).json({
    data: [...enrichedNew, ...enrichedUpdated],
    meta: {
      countryId: targetCountries[0].countryId,
      countryIds: targetCountryIds,
      countryName:
        targetCountries.length === 1
          ? targetCountries[0].name
          : `${targetCountries.length} countries`,
      countryNames: targetCountries.map((c) => c.name),
      insertedCount: enrichedNew.length + enrichedUpdated.length,
      createdCount: enrichedNew.length,
      updatedCount: enrichedUpdated.length,
      skippedCount: skipped.length,
      skipped: skipped.slice(0, 100),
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

  if (
    updates.countryIds !== undefined ||
    updates.countryId !== undefined ||
    updates.allCountries !== undefined
  ) {
    const resolvedCountries = await resolveTargetCountries(Country, updates);
    const nextCountryIds = resolvedCountries.map((c) => c.countryId);
    provider.countryIds = nextCountryIds;
    provider.countryId = nextCountryIds[0];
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
  if (updates.link !== undefined) {
    provider.link = normalizeExternalLink(updates.link, "Provider link");
  }
  if (updates.isActive !== undefined) {
    provider.isActive = Boolean(updates.isActive);
  }

  await provider.save();

  const [allCountries, gameCount] = await Promise.all([
    Country.find().select("countryId name code").lean(),
    Game.countDocuments({
      providerId: provider.providerId,
      isActive: { $ne: false },
    }),
  ]);
  const countryMap = new Map(allCountries.map((c) => [c.countryId, c]));

  res.json({
    data: {
      ...provider.toObject(),
      ...enrichCountryFields(provider, countryMap),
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
