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
const { slugify } = require("../utils/helpers");

function normalizeProviderKey(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/\s+(d|m|s|sg)$/i, "")
    .replace(/[^a-z0-9]/g, "");
}

function normalizeGameLink(rawLink) {
  if (rawLink === undefined || rawLink === null) return "";
  const trimmed = String(rawLink).trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/")
  ) {
    return trimmed;
  }
  throw new ApiError(
    400,
    "Game link must start with http://, https://, or /."
  );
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
    filter.countryId = countryId.trim();
  }
  if (providerId && providerId !== "all") {
    filter.providerId = providerId.trim();
  } else if (provider && provider !== "all") {
    const trimmed = provider.trim();
    filter.$or = [
      { providerId: trimmed },
      { providerSlug: trimmed.toLowerCase() },
    ];
  }
  if (mobile === "true") filter.mobile = true;
  if (mobile === "false") filter.mobile = false;
  if (desktop === "true") filter.desktop = true;
  if (desktop === "false") filter.desktop = false;

  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const searchCond = {
      $or: [
        { name: regex },
        { gameId: regex },
        { providerSlug: regex },
        { providerId: regex },
        { countryId: regex },
      ],
    };
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, searchCond];
      delete filter.$or;
    } else {
      Object.assign(filter, searchCond);
    }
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
    countryName: countryMap.get(g.countryId)?.name || null,
    countryCode: countryMap.get(g.countryId)?.code || null,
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

  const [country, provider] = await Promise.all([
    Country.findOne({ countryId: game.countryId }).select("countryId name code").lean(),
    Provider.findOne({ providerId: game.providerId }).select("providerId name slug").lean(),
  ]);

  res.json({
    data: {
      ...game,
      providerName: provider?.name || game.feedProvider || game.providerSlug,
      countryName: country?.name || null,
      countryCode: country?.code || null,
    },
  });
});

const createGame = asyncHandler(async (req, res) => {
  const name = req.body?.name?.trim();
  const countryId = req.body?.countryId?.trim();
  const providerId = req.body?.providerId?.trim();
  const providerSlugInput = req.body?.providerSlug?.trim().toLowerCase();

  if (!name) {
    throw new ApiError(400, "Game name is required.");
  }

  let provider = null;
  if (providerId) {
    provider = await Provider.findOne({ providerId }).lean();
  } else if (providerSlugInput) {
    provider = await Provider.findOne({
      slug: providerSlugInput,
      ...(countryId ? { countryId } : {}),
    }).lean();
  }

  if (!provider) {
    throw new ApiError(
      404,
      `Provider '${providerId || providerSlugInput || ""}' not found.`
    );
  }

  const targetCountryId = countryId || provider.countryId;
  const country = await Country.findOne({ countryId: targetCountryId }).lean();
  if (!country) {
    throw new ApiError(404, `Country '${targetCountryId}' not found.`);
  }

  if (provider.countryId !== country.countryId) {
    throw new ApiError(
      400,
      `Provider '${provider.name}' (${provider.providerId}) belongs to '${provider.countryId}', not '${country.countryId}'.`
    );
  }

  const rawGameId =
    req.body?.gameId?.trim() || (await getNextSequenceId("gameId", "GAM", 5));
  let id = req.body?.id?.trim() || rawGameId;

  const existing = await Game.findOne({ id }).lean();
  if (existing) {
    id = `${rawGameId}-${Date.now()}`;
  }

  const link = normalizeGameLink(req.body?.link);

  const created = await Game.create({
    id,
    gameId: rawGameId,
    countryId: country.countryId,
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
      countryName: country.name,
      countryCode: country.code,
    },
  });
});

const bulkCreateGames = asyncHandler(async (req, res) => {
  const rawCountryId = req.body?.countryId?.trim();
  const defaultProviderId = req.body?.providerId?.trim();
  const rawList = req.body?.games;

  if (!rawCountryId) {
    throw new ApiError(400, "countryId is required for bulk game upload.");
  }
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new ApiError(400, "games array is required and cannot be empty.");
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

  const countryProviders = await Provider.find({
    countryId: country.countryId,
  }).lean();

  if (countryProviders.length === 0) {
    throw new ApiError(
      400,
      `No providers exist for '${country.name}' (${country.countryId}). Add providers first.`
    );
  }

  const byProviderId = new Map(countryProviders.map((p) => [p.providerId, p]));
  const bySlug = new Map(countryProviders.map((p) => [p.slug, p]));
  const byNormName = new Map(
    countryProviders.map((p) => [normalizeProviderKey(p.name), p])
  );

  let fallbackProvider = null;
  if (defaultProviderId) {
    fallbackProvider = byProviderId.get(defaultProviderId) || null;
    if (!fallbackProvider) {
      throw new ApiError(
        400,
        `Provider '${defaultProviderId}' does not belong to '${country.countryId}'.`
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
        reason: `Provider '${label}' not found in ${country.countryId}`,
      });
      continue;
    }

    let link = "";
    try {
      link = normalizeGameLink(item?.link);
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
      countryId: country.countryId,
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
      countryId: country.countryId,
      countryName: country.name,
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

  if (updates.providerId || updates.countryId) {
    const nextProviderId = updates.providerId
      ? String(updates.providerId).trim()
      : game.providerId;
    const provider = await Provider.findOne({ providerId: nextProviderId }).lean();
    if (!provider) {
      throw new ApiError(404, `Provider '${nextProviderId}' not found.`);
    }

    const nextCountryId = updates.countryId
      ? String(updates.countryId).trim()
      : provider.countryId;
    const country = await Country.findOne({ countryId: nextCountryId }).lean();
    if (!country) {
      throw new ApiError(404, `Country '${nextCountryId}' not found.`);
    }

    if (provider.countryId !== country.countryId) {
      throw new ApiError(
        400,
        `Provider '${provider.providerId}' belongs to '${provider.countryId}', not '${country.countryId}'.`
      );
    }

    game.countryId = country.countryId;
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
    game.link = normalizeGameLink(updates.link);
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
