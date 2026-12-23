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
  enrichCountryFields,
  getDocCountryIds,
  normalizeExternalLink,
  resolveTargetCountries,
  slugify,
} = require("../utils/helpers");

function normalizeProviderKey(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/\s+(d|m|s|sg)$/i, "")
    .replace(/[^a-z0-9]/g, "");
}

function buildGameLookup(id) {
  const conditions = [{ id }, { gameId: id }];
  if (mongoose.Types.ObjectId.isValid(id)) {
    conditions.push({ _id: id });
  }
  return { $or: conditions };
}

const listGames = asyncHandler(async (req, res) => {
  const {
    countryId,
    providerId,
    provider,
    q,
    mobile,
    desktop,
    includeInactive,
  } = req.query;

  const filter = {};
  if (includeInactive !== "true") {
    filter.isActive = { $ne: false };
  }
  if (countryId && countryId !== "all") {
    appendAndFilter(filter, buildCountryMatchFilter(countryId.trim()));
  }
  if (providerId && providerId !== "all") {
    filter.providerId = providerId.trim();
  } else if (provider && provider !== "all") {
    const trimmed = provider.trim();
    appendAndFilter(filter, {
      $or: [
        { providerId: trimmed },
        { providerSlug: trimmed.toLowerCase() },
      ],
    });
  }
  if (mobile === "true") filter.mobile = true;
  if (mobile === "false") filter.mobile = false;
  if (desktop === "true") filter.desktop = true;
  if (desktop === "false") filter.desktop = false;

  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    appendAndFilter(filter, {
      $or: [
        { name: regex },
        { gameId: regex },
        { providerSlug: regex },
        { providerId: regex },
        { countryId: regex },
        { countryIds: regex },
      ],
    });
  }

  const limit = Math.min(Math.max(Number(req.query.limit || 48), 1), 200);
  const requestedPage = Math.max(Number(req.query.page || 1), 1);

  const total = await Game.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);

  const [rawItems, providers, countries] = await Promise.all([
    Game.find(filter)
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Provider.find().select("providerId name slug").lean(),
    Country.find().select("countryId name code").lean(),
  ]);

  const provMap = new Map(providers.map((p) => [p.providerId, p]));
  const countryMap = new Map(countries.map((c) => [c.countryId, c]));

  const items = rawItems.map((g) => ({
    ...g,
    providerName: provMap.get(g.providerId)?.name || g.feedProvider || g.providerSlug,
    ...enrichCountryFields(g, countryMap),
  }));

  res.json({
    data: {
      items,
      total,
      page,
      limit,
      totalPages,
    },
  });
});

const getGame = asyncHandler(async (req, res) => {
  const game = await Game.findOne(buildGameLookup(req.params.id)).lean();
  if (!game) {
    throw new ApiError(404, `Game '${req.params.id}' not found.`);
  }

  const [countries, provider] = await Promise.all([
    Country.find().select("countryId name code").lean(),
    Provider.findOne({ providerId: game.providerId }).select("providerId name slug").lean(),
  ]);
  const countryMap = new Map(countries.map((c) => [c.countryId, c]));

  res.json({
    data: {
      ...game,
      providerName: provider?.name || game.feedProvider || game.providerSlug,
      ...enrichCountryFields(game, countryMap),
    },
  });
});

const createGame = asyncHandler(async (req, res) => {
  const name = req.body?.name?.trim();
  const providerId = req.body?.providerId?.trim();
  const providerSlugInput = req.body?.providerSlug?.trim().toLowerCase();

  if (!name) {
    throw new ApiError(400, "Game name is required.");
  }

  let provider = null;
  if (providerId) {
    provider = await Provider.findOne({ providerId }).lean();
  } else if (providerSlugInput) {
    const rawCid = req.body?.countryId?.trim();
    provider = await Provider.findOne({
      slug: providerSlugInput,
      ...(rawCid ? buildCountryMatchFilter(rawCid) : {}),
    }).lean();
  }

  if (!provider) {
    throw new ApiError(
      404,
      `Provider '${providerId || providerSlugInput || ""}' not found.`
    );
  }

  const providerCountryIds = getDocCountryIds(provider);
  const requestedCountries = await resolveTargetCountries(Country, req.body, {
    required: false,
  });
  let targetCountryIds =
    requestedCountries.length > 0
      ? requestedCountries.map((c) => c.countryId)
      : providerCountryIds;

  if (requestedCountries.length > 0) {
    const authorizedOverlap = targetCountryIds.filter((id) =>
      providerCountryIds.includes(id)
    );
    if (authorizedOverlap.length === 0) {
      throw new ApiError(
        400,
        `Provider '${provider.name}' (${provider.providerId}) is authorized for [${providerCountryIds.join(", ")}], not the selected countries.`
      );
    }
    targetCountryIds = authorizedOverlap;
  }

  const allCountries = await Country.find().select("countryId name code").lean();
  const countryMap = new Map(allCountries.map((c) => [c.countryId, c]));

  const rawGameId =
    req.body?.gameId?.trim() || (await getNextSequenceId("gameId", "GAM", 5));
  let id = req.body?.id?.trim() || rawGameId;

  const existing = await Game.findOne({ id }).lean();
  if (existing) {
    id = `${rawGameId}-${Date.now()}`;
  }

  const link = normalizeExternalLink(
    req.body?.link || req.body?.url || req.body?.gameUrl || req.body?.gameLink,
    "Game link"
  );

  const created = await Game.create({
    id,
    gameId: rawGameId,
    countryId: targetCountryIds[0],
    countryIds: targetCountryIds,
    providerId: provider.providerId,
    providerSlug: provider.slug,
    name,
    feedProvider: req.body?.feedProvider?.trim() || provider.name,
    mobile: req.body?.mobile ?? true,
    desktop: req.body?.desktop ?? true,
    category: req.body?.category?.trim() || "",
    link,
    isActive: req.body?.isActive ?? true,
  });

  res.status(201).json({
    data: {
      ...created.toObject(),
      providerName: provider.name,
      ...enrichCountryFields(created, countryMap),
    },
  });
});

const bulkCreateGames = asyncHandler(async (req, res) => {
  const defaultProviderId = req.body?.providerId?.trim();
  const rawList = req.body?.games;

  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new ApiError(400, "games array is required and cannot be empty.");
  }

  const targetCountries = await resolveTargetCountries(Country, req.body);
  const targetCountryIds = targetCountries.map((c) => c.countryId);

  const matchingProviders = await Provider.find({
    $or: [
      { countryId: { $in: targetCountryIds } },
      { countryIds: { $in: targetCountryIds } },
    ],
  }).lean();

  if (matchingProviders.length === 0) {
    throw new ApiError(
      400,
      `No providers exist for selected countries (${targetCountryIds.join(", ")}). Add providers first.`
    );
  }

  const byProviderId = new Map(matchingProviders.map((p) => [p.providerId, p]));
  const bySlug = new Map();
  const byNormName = new Map();
  for (const p of matchingProviders) {
    if (!bySlug.has(p.slug)) bySlug.set(p.slug, p);
    const norm = normalizeProviderKey(p.name);
    if (!byNormName.has(norm)) byNormName.set(norm, p);
  }

  let fallbackProvider = null;
  if (defaultProviderId) {
    fallbackProvider = byProviderId.get(defaultProviderId) || null;
    if (!fallbackProvider) {
      throw new ApiError(
        400,
        `Provider '${defaultProviderId}' is not authorized for the selected countries.`
      );
    }
  }

  const existingGameIds = new Set(
    (await Game.find().select("id").lean()).map((g) => g.id)
  );

  const pending = [];
  const skipped = [];
  let autoGameIdCount = 0;

  for (let i = 0; i < rawList.length; i++) {
    const item = typeof rawList[i] === "string" ? { name: rawList[i] } : rawList[i];
    const name = item?.name?.trim();
    if (!name) {
      skipped.push({ index: i, name: "", reason: "Missing game name" });
      continue;
    }

    let matchedProvider = null;
    if (item?.providerId) {
      matchedProvider = byProviderId.get(String(item.providerId).trim()) || null;
    } else if (item?.providerSlug) {
      matchedProvider =
        bySlug.get(String(item.providerSlug).trim().toLowerCase()) || null;
    } else if (item?.provider || item?.providerName) {
      const rawProv = String(item.provider || item.providerName).trim();
      matchedProvider =
        bySlug.get(slugify(rawProv)) ||
        byNormName.get(normalizeProviderKey(rawProv)) ||
        null;
    } else {
      matchedProvider = fallbackProvider;
    }

    if (!matchedProvider) {
      const label =
        item?.providerId ||
        item?.providerSlug ||
        item?.provider ||
        item?.providerName ||
        "none";
      skipped.push({
        index: i,
        name,
        reason: `Provider '${label}' not authorized in selected countries`,
      });
      continue;
    }

    const providerCountries = getDocCountryIds(matchedProvider);
    const effectiveCountryIds = targetCountryIds.filter((id) =>
      providerCountries.includes(id)
    );
    if (effectiveCountryIds.length === 0) {
      skipped.push({
        index: i,
        name,
        reason: `Provider '${matchedProvider.name}' not authorized for selected countries`,
      });
      continue;
    }

    let link = "";
    try {
      link = normalizeExternalLink(
        item?.link || item?.url || item?.gameUrl || item?.gameLink || item?.website,
        "Game link"
      );
    } catch (err) {
      skipped.push({ index: i, name, reason: err.message });
      continue;
    }

    const rawGameId = item?.gameId ? String(item.gameId).trim() : "";
    if (!rawGameId) {
      autoGameIdCount++;
    }

    pending.push({
      rawGameId,
      countryId: effectiveCountryIds[0],
      countryIds: effectiveCountryIds,
      providerId: matchedProvider.providerId,
      providerSlug: matchedProvider.slug,
      name,
      feedProvider:
        item?.feedProvider?.trim() ||
        item?.provider?.trim() ||
        matchedProvider.name,
      mobile: item?.mobile !== undefined ? Boolean(item.mobile) : true,
      desktop: item?.desktop !== undefined ? Boolean(item.desktop) : true,
      category: item?.category?.trim() || "",
      link,
      isActive: item?.isActive ?? true,
    });
  }

  const autoGameIds = await reserveSequenceRange(
    "gameId",
    "GAM",
    autoGameIdCount,
    5
  );
  let autoIdx = 0;

  const toInsert = pending.map((doc, idx) => {
    const gameId = doc.rawGameId || autoGameIds[autoIdx++];
    let id = gameId;
    if (existingGameIds.has(id)) {
      id = `${gameId}-${Date.now()}-${idx}`;
    }
    existingGameIds.add(id);

    return {
      id,
      gameId,
      countryId: doc.countryId,
      countryIds: doc.countryIds,
      providerId: doc.providerId,
      providerSlug: doc.providerSlug,
      name: doc.name,
      feedProvider: doc.feedProvider,
      mobile: doc.mobile,
      desktop: doc.desktop,
      category: doc.category,
      link: doc.link,
      isActive: doc.isActive,
    };
  });

  const inserted =
    toInsert.length > 0
      ? await Game.insertMany(toInsert, { ordered: false })
      : [];

  res.status(201).json({
    data: inserted.slice(0, 50),
    meta: {
      countryId: targetCountries[0].countryId,
      countryIds: targetCountryIds,
      countryName:
        targetCountries.length === 1
          ? targetCountries[0].name
          : `${targetCountries.length} countries`,
      insertedCount: inserted.length,
      skippedCount: skipped.length,
      skipped: skipped.slice(0, 50),
    },
  });
});

const updateGame = asyncHandler(async (req, res) => {
  const game = await Game.findOne(buildGameLookup(req.params.id));
  if (!game) {
    throw new ApiError(404, `Game '${req.params.id}' not found.`);
  }

  const updates = req.body || {};

  if (
    updates.providerId ||
    updates.countryId ||
    updates.countryIds ||
    updates.allCountries
  ) {
    const nextProviderId = updates.providerId
      ? String(updates.providerId).trim()
      : game.providerId;
    const provider = await Provider.findOne({ providerId: nextProviderId }).lean();
    if (!provider) {
      throw new ApiError(404, `Provider '${nextProviderId}' not found.`);
    }

    const providerCountries = getDocCountryIds(provider);
    const hasCountryUpdate =
      updates.countryId !== undefined ||
      updates.countryIds !== undefined ||
      updates.allCountries !== undefined;

    let nextCountryIds = getDocCountryIds(game);
    if (hasCountryUpdate) {
      const requestedCountries = await resolveTargetCountries(Country, updates);
      nextCountryIds = requestedCountries.map((c) => c.countryId);
    }

    const overlap = nextCountryIds.filter((id) =>
      providerCountries.includes(id)
    );
    if (overlap.length === 0) {
      throw new ApiError(
        400,
        `Provider '${provider.name}' (${provider.providerId}) is not authorized for the selected countries.`
      );
    }

    game.countryIds = overlap;
    game.countryId = overlap[0];
    game.providerId = provider.providerId;
    game.providerSlug = provider.slug;
    game.feedProvider = provider.name;
  }

  if (updates.name !== undefined) {
    const nextName = String(updates.name).trim();
    if (!nextName) throw new ApiError(400, "Game name cannot be empty.");
    game.name = nextName;
  }
  if (updates.gameId !== undefined) {
    game.gameId = String(updates.gameId).trim();
  }
  if (updates.mobile !== undefined) {
    game.mobile = Boolean(updates.mobile);
  }
  if (updates.desktop !== undefined) {
    game.desktop = Boolean(updates.desktop);
  }
  if (updates.category !== undefined) {
    game.category = String(updates.category).trim();
  }
  if (updates.link !== undefined) {
    game.link = normalizeExternalLink(updates.link, "Game link");
  }
  if (updates.isActive !== undefined) {
    game.isActive = Boolean(updates.isActive);
  }

  await game.save();
  res.json({ data: game });
});

const deleteGame = asyncHandler(async (req, res) => {
  const game = await Game.findOne(buildGameLookup(req.params.id));
  if (!game) {
    throw new ApiError(404, `Game '${req.params.id}' not found.`);
  }
  await game.deleteOne();
  res.json({ ok: true, deletedGameId: game.id });
});

const bulkDeleteGames = asyncHandler(async (req, res) => {
  const rawIds = req.body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new ApiError(400, "ids array is required and cannot be empty.");
  }

  const ids = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))];
  if (ids.length === 0) {
    throw new ApiError(400, "No valid game ids provided.");
  }

  const result = await Game.deleteMany({ id: { $in: ids } });
  res.json({
    ok: true,
    deletedCount: result.deletedCount || 0,
  });
});

module.exports = {
  listGames,
  getGame,
  createGame,
  bulkCreateGames,
  updateGame,
  deleteGame,
  bulkDeleteGames,
};
