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
  buildCountryMatchFilter,
  getDocCountryIds,
  normalizeExternalLink,
  slugify,
} = require("../utils/helpers");
const {
  formatCountryName,
  resolveCountryFlag,
  resolveCountryRegion,
} = require("../utils/countryFlag");

function getResolvedFlagUrl(name, code, explicitFlagUrl = "") {
  const customUrl = String(explicitFlagUrl || "").trim();
  if (customUrl) return customUrl;
  return resolveCountryFlag(name, code)?.flagUrl || "";
}

function buildIdentifierQuery(idOrSlug) {
  const conditions = [
    { countryId: idOrSlug },
    { slug: idOrSlug.toLowerCase() },
    { code: idOrSlug.toUpperCase() },
  ];
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    conditions.push({ _id: idOrSlug });
  }
  return { $or: conditions };
}

const listCountries = asyncHandler(async (req, res) => {
  const { region, q, letter, sort, includeInactive } = req.query;
  const filter = {};

  if (includeInactive !== "true") {
    filter.isActive = { $ne: false };
  }
  if (region && region !== "All countries") {
    filter.region = region.trim();
  }
  if (letter && /^[a-zA-Z]$/.test(letter.trim())) {
    filter.name = new RegExp(`^${letter.trim()}`, "i");
  }
  if (q && q.trim()) {
    const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { name: regex },
      { code: regex },
      { region: regex },
      { countryId: regex },
    ];
  }

  const sortMode = String(sort || "az").trim().toLowerCase();
  let countryQuery = Country.find(filter);
  if (sortMode === "za" || sortMode === "name_desc") {
    countryQuery = countryQuery
      .collation({ locale: "en", strength: 2 })
      .sort({ name: -1 });
  } else if (sortMode === "newest") {
    countryQuery = countryQuery.sort({ createdAt: -1, name: 1 });
  } else if (sortMode === "created") {
    countryQuery = countryQuery.sort({ createdAt: 1, name: 1 });
  } else {
    countryQuery = countryQuery
      .collation({ locale: "en", strength: 2 })
      .sort({ name: 1 });
  }

  const countPipeline = [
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
  ];

  const [countries, providerAgg, gameAgg] = await Promise.all([
    countryQuery.lean(),
    Provider.aggregate(countPipeline),
    Game.aggregate(countPipeline),
  ]);

  const provCountMap = new Map(providerAgg.map((r) => [r._id, r.count]));
  const gameCountMap = new Map(gameAgg.map((r) => [r._id, r.count]));

  const data = countries.map((c) => ({
    ...c,
    flagUrl: getResolvedFlagUrl(c.name, c.code, c.flagUrl),
    providerCount: provCountMap.get(c.countryId) || 0,
    gameCount: gameCountMap.get(c.countryId) || 0,
  }));

  res.json({
    data,
    meta: { total: data.length },
  });
});

const getCountry = asyncHandler(async (req, res) => {
  const country = await Country.findOne(buildIdentifierQuery(req.params.id)).lean();
  if (!country) {
    throw new ApiError(404, `Country '${req.params.id}' not found.`);
  }

  const countryMatch = buildCountryMatchFilter(country.countryId);
  const [providerCount, gameCount] = await Promise.all([
    Provider.countDocuments({ ...countryMatch, isActive: { $ne: false } }),
    Game.countDocuments({ ...countryMatch, isActive: { $ne: false } }),
  ]);

  res.json({
    data: {
      ...country,
      flagUrl: getResolvedFlagUrl(country.name, country.code, country.flagUrl),
      providerCount,
      gameCount,
    },
  });
});

const resolveFlagByName = asyncHandler(async (req, res) => {
  const name = String(req.query?.name || req.params?.name || "").trim();
  const code = String(req.query?.code || "").trim();

  if (!name && !code) {
    return res.json({ data: null });
  }

  const resolved = resolveCountryFlag(name, code);
  if (!resolved) {
    return res.json({ data: null });
  }

  res.json({
    data: {
      name,
      ...resolved,
    },
  });
});

function resolveBaseCountryCode(name) {
  const matched = resolveCountryFlag(name);
  if (matched?.code) {
    return {
      base: matched.code,
      letters: matched.code,
    };
  }
  const letters = String(name || "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase();
  return {
    base: (letters.slice(0, 2) || "CT").padEnd(2, "X"),
    letters,
  };
}

async function deriveUniqueCountryCode(name) {
  const { base, letters } = resolveBaseCountryCode(name);
  if (!(await Country.exists({ code: base }))) {
    return base;
  }
  const three = letters.slice(0, 3);
  if (three.length === 3 && !(await Country.exists({ code: three }))) {
    return three;
  }
  for (let i = 1; i <= 99; i++) {
    const candidate = `${base.slice(0, 2)}${i}`;
    if (!(await Country.exists({ code: candidate }))) {
      return candidate;
    }
  }
  return `C${Date.now().toString().slice(-4)}`;
}

const createCountry = asyncHandler(async (req, res) => {
  const name = formatCountryName(req.body?.name);

  if (!name) {
    throw new ApiError(400, "Country name is required.");
  }

  const slug = slugify(req.body?.slug?.trim() || name);
  if (!slug) {
    throw new ApiError(400, "Valid country slug could not be derived.");
  }

  const requestedCode = req.body?.code?.trim().toUpperCase();
  const code = requestedCode || (await deriveUniqueCountryCode(name));
  const region =
    req.body?.region?.trim() || resolveCountryRegion(name, code) || "Global";

  const existing = await Country.findOne({
    $or: [{ slug }, { code }],
  }).lean();
  if (existing) {
    throw new ApiError(409, `Country '${name}' (${code}) already exists.`);
  }

  const countryId =
    req.body?.countryId?.trim().toUpperCase() ||
    (await getNextSequenceId("countryId", "CNT", 4));

  const flagUrl = getResolvedFlagUrl(name, code, req.body?.flagUrl);
  const link = normalizeExternalLink(
    req.body?.link || req.body?.url || req.body?.website,
    "Country link"
  );

  const created = await Country.create({
    countryId,
    slug,
    name,
    code,
    region,
    currency: req.body?.currency?.trim() || "Local currency",
    languages: req.body?.languages?.trim() || "English",
    premierLeague: req.body?.premierLeague?.trim() || `${name} Premier League`,
    flagColors:
      Array.isArray(req.body?.flagColors) && req.body.flagColors.length >= 2
        ? req.body.flagColors
        : ["#11B2BF", "#E7A92B", "#071F29"],
    flagUrl,
    link,
    summary:
      req.body?.summary?.trim() ||
      `Explore popular sports and follow the action across ${name}.`,
    isActive: req.body?.isActive ?? true,
  });

  res.status(201).json({ data: created });
});

function pickUniqueCodeFromSet(name, usedCodes) {
  const { base, letters } = resolveBaseCountryCode(name);
  if (!usedCodes.has(base)) {
    usedCodes.add(base);
    return base;
  }
  const three = letters.slice(0, 3);
  if (three.length === 3 && !usedCodes.has(three)) {
    usedCodes.add(three);
    return three;
  }
  for (let i = 1; i <= 999; i++) {
    const candidate = `${base.slice(0, 2)}${i}`;
    if (!usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      return candidate;
    }
  }
  const fallback = `C${Date.now().toString().slice(-4)}`;
  usedCodes.add(fallback);
  return fallback;
}

const bulkCreateCountries = asyncHandler(async (req, res) => {
  const rawList = req.body?.countries;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new ApiError(400, "countries array is required and cannot be empty.");
  }

  const existingDocs = await Country.find()
    .select("slug code countryId")
    .lean();
  const usedSlugs = new Set(existingDocs.map((d) => d.slug));
  const usedCodes = new Set(existingDocs.map((d) => d.code.toUpperCase()));
  const usedIds = new Set(existingDocs.map((d) => d.countryId.toUpperCase()));

  const pending = [];
  const skipped = [];
  let autoIdNeeded = 0;

  for (let i = 0; i < rawList.length; i++) {
    const item = typeof rawList[i] === "string" ? { name: rawList[i] } : rawList[i];
    const name = formatCountryName(item?.name);
    if (!name) {
      skipped.push({ index: i, name: "", reason: "Missing country name" });
      continue;
    }
    const slug = slugify(item?.slug?.trim() || name);
    if (!slug) {
      skipped.push({ index: i, name, reason: "Invalid country name" });
      continue;
    }
    if (usedSlugs.has(slug)) {
      skipped.push({ index: i, name, reason: "Country already exists" });
      continue;
    }

    const customCode = item?.code?.trim().toUpperCase();
    if (customCode && usedCodes.has(customCode)) {
      skipped.push({ index: i, name, reason: `Code '${customCode}' already exists` });
      continue;
    }

    const customId = item?.countryId?.trim().toUpperCase();
    if (customId && usedIds.has(customId)) {
      skipped.push({ index: i, name, reason: `ID '${customId}' already exists` });
      continue;
    }

    usedSlugs.add(slug);
    const code = customCode
      ? (usedCodes.add(customCode), customCode)
      : pickUniqueCodeFromSet(name, usedCodes);

    if (customId) {
      usedIds.add(customId);
    } else {
      autoIdNeeded++;
    }

    let link = "";
    try {
      link = normalizeExternalLink(
        item?.link || item?.url || item?.website || item?.countryLink,
        "Country link"
      );
    } catch (err) {
      skipped.push({ index: i, name, reason: err.message });
      continue;
    }

    pending.push({
      countryId: customId || null,
      slug,
      name,
      code,
      region:
        item?.region?.trim() || resolveCountryRegion(name, code) || "Global",
      currency: item?.currency?.trim() || "Local currency",
      languages: item?.languages?.trim() || "English",
      premierLeague: item?.premierLeague?.trim() || `${name} Premier League`,
      flagColors:
        Array.isArray(item?.flagColors) && item.flagColors.length >= 2
          ? item.flagColors
          : ["#11B2BF", "#E7A92B", "#071F29"],
      flagUrl: getResolvedFlagUrl(name, code, item?.flagUrl),
      link,
      summary:
        item?.summary?.trim() ||
        `Explore popular sports and follow the action across ${name}.`,
      isActive: item?.isActive ?? true,
    });
  }

  const autoIds = await reserveSequenceRange(
    "countryId",
    "CNT",
    autoIdNeeded,
    4
  );
  let autoIdx = 0;
  const toInsert = pending.map((doc) => ({
    ...doc,
    countryId: doc.countryId || autoIds[autoIdx++],
  }));

  const inserted =
    toInsert.length > 0
      ? await Country.insertMany(toInsert, { ordered: false })
      : [];

  res.status(201).json({
    data: inserted,
    meta: {
      insertedCount: inserted.length,
      skippedCount: skipped.length,
      skipped,
    },
  });
});

async function performCountryUpdate(req, res) {
  const country = await Country.findOne(buildIdentifierQuery(req.params.id));
  if (!country) {
    throw new ApiError(404, `Country '${req.params.id}' not found.`);
  }

  const updates = req.body || {};
  if (updates.name !== undefined) {
    const trimmed = formatCountryName(updates.name);
    if (!trimmed) throw new ApiError(400, "name cannot be empty.");
    country.name = trimmed;
  }
  if (updates.code !== undefined) {
    const nextCode = String(updates.code).trim().toUpperCase();
    if (!nextCode) throw new ApiError(400, "code cannot be empty.");
    country.code = nextCode;
  }
  if (updates.region !== undefined) {
    const cleanRegion = String(updates.region).trim();
    country.region =
      cleanRegion ||
      resolveCountryRegion(country.name, country.code) ||
      "Global";
  }
  if (updates.currency !== undefined) {
    country.currency = String(updates.currency).trim();
  }
  if (updates.languages !== undefined) {
    country.languages = String(updates.languages).trim();
  }
  if (updates.premierLeague !== undefined) {
    country.premierLeague = String(updates.premierLeague).trim();
  }
  if (Array.isArray(updates.flagColors) && updates.flagColors.length >= 2) {
    country.flagColors = updates.flagColors;
  }
  if (updates.flagUrl !== undefined) {
    country.flagUrl = String(updates.flagUrl).trim();
  } else if (updates.name !== undefined || updates.code !== undefined) {
    country.flagUrl = getResolvedFlagUrl(country.name, country.code);
  }
  if (updates.link !== undefined) {
    country.link = normalizeExternalLink(updates.link, "Country link");
  }
  if (updates.summary !== undefined) {
    country.summary = String(updates.summary).trim();
  }
  if (updates.isActive !== undefined) {
    country.isActive = Boolean(updates.isActive);
  }

  await country.save();
  res.json({ data: country });
}

const updateCountry = asyncHandler(performCountryUpdate);

const deleteCountry = asyncHandler(async (req, res) => {
  const country = await Country.findOne(buildIdentifierQuery(req.params.id));
  if (!country) {
    throw new ApiError(404, `Country '${req.params.id}' not found.`);
  }

  const cascade = req.query.cascade === "true";
  const countryMatch = buildCountryMatchFilter(country.countryId);
  const [providerCount, gameCount] = await Promise.all([
    Provider.countDocuments(countryMatch),
    Game.countDocuments(countryMatch),
  ]);

  if ((providerCount > 0 || gameCount > 0) && !cascade) {
    throw new ApiError(
      409,
      `Country '${country.name}' has ${providerCount} provider(s) and ${gameCount} game(s). Pass ?cascade=true to remove them too.`
    );
  }

  if (cascade) {
    const detachOrDelete = async (Model) => {
      const docs = await Model.find(countryMatch);
      for (const doc of docs) {
        const remaining = getDocCountryIds(doc).filter(
          (id) => id !== country.countryId
        );
        if (remaining.length === 0) {
          await doc.deleteOne();
        } else {
          doc.countryIds = remaining;
          doc.countryId = remaining[0];
          await doc.save();
        }
      }
    };
    await Promise.all([detachOrDelete(Game), detachOrDelete(Provider)]);
  }

  await country.deleteOne();
  res.json({ ok: true, deletedCountryId: country.countryId });
});

module.exports = {
  listCountries,
  getCountry,
  resolveFlagByName,
  createCountry,
  bulkCreateCountries,
  updateCountry,
  deleteCountry,
};
