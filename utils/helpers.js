const ApiError = require("./ApiError");

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function deriveProviderGroup(name) {
  const ch = String(name || "").trim().charAt(0).toUpperCase();
  if (ch >= "0" && ch <= "9") return "0-9";
  if (ch >= "A" && ch <= "C") return "A-C";
  if (ch >= "D" && ch <= "F") return "D-F";
  if (ch >= "G" && ch <= "L") return "G-L";
  return "M-Z";
}

function deriveProviderCode(name) {
  const words = String(name || "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase().padEnd(2, "X");
  }
  return "GP";
}

function formatGameCount(count) {
  return count === 1 ? "1 game" : `${count} games`;
}

function normalizeExternalLink(rawLink, label = "Link") {
  if (rawLink === undefined || rawLink === null) return "";
  const trimmed = String(rawLink).trim();
  if (!trimmed) return "";
  if (/^www\./i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
    return trimmed;
  }
  throw new ApiError(
    400,
    `${label} must start with http://, https://, www., or /.`
  );
}

function getDocCountryIds(doc) {
  const set = new Set();
  if (doc?.countryId) set.add(String(doc.countryId).trim());
  if (Array.isArray(doc?.countryIds)) {
    for (const id of doc.countryIds) {
      const clean = String(id || "").trim();
      if (clean) set.add(clean);
    }
  }
  return Array.from(set);
}

function buildCountryMatchFilter(countryId) {
  return {
    $or: [{ countryId }, { countryIds: countryId }],
  };
}

function appendAndFilter(filter, condition) {
  if (filter.$and) {
    filter.$and.push(condition);
    return filter;
  }
  if (filter.$or) {
    filter.$and = [{ $or: filter.$or }, condition];
    delete filter.$or;
    return filter;
  }
  Object.assign(filter, condition);
  return filter;
}

async function resolveTargetCountries(Country, payload = {}, { required = true } = {}) {
  const rawCountryId = payload?.countryId?.trim();
  const rawCountryIds = Array.isArray(payload?.countryIds)
    ? payload.countryIds.map((v) => String(v || "").trim()).filter(Boolean)
    : [];
  const allCountriesFlag =
    payload?.allCountries === true ||
    rawCountryId?.toLowerCase() === "all" ||
    rawCountryIds.some((v) => v.toLowerCase() === "all");

  if (!allCountriesFlag && rawCountryIds.length === 0 && !rawCountryId) {
    if (required) {
      throw new ApiError(
        400,
        "At least one countryId (or countryIds array) is required."
      );
    }
    return [];
  }

  let targetCountries = [];
  if (allCountriesFlag) {
    targetCountries = await Country.find({ isActive: { $ne: false } })
      .sort({ name: 1 })
      .lean();
  } else {
    const requestedTokens = Array.from(
      new Set([...rawCountryIds, ...(rawCountryId ? [rawCountryId] : [])])
    );
    const orClauses = requestedTokens.flatMap((token) => [
      { countryId: token },
      { slug: token.toLowerCase() },
      { code: token.toUpperCase() },
    ]);
    const matchedCountries = await Country.find({ $or: orClauses }).lean();

    const byKey = new Map();
    for (const c of matchedCountries) {
      byKey.set(c.countryId, c);
      byKey.set(c.slug, c);
      byKey.set(c.code.toUpperCase(), c);
    }

    const seenCountryIds = new Set();
    for (const token of requestedTokens) {
      const found =
        byKey.get(token) ||
        byKey.get(token.toLowerCase()) ||
        byKey.get(token.toUpperCase());
      if (!found) {
        throw new ApiError(404, `Country '${token}' not found.`);
      }
      if (!seenCountryIds.has(found.countryId)) {
        seenCountryIds.add(found.countryId);
        targetCountries.push(found);
      }
    }
  }

  if (required && targetCountries.length === 0) {
    throw new ApiError(404, "No valid target countries found.");
  }

  return targetCountries;
}

function enrichCountryFields(doc, countryMap) {
  const countryIds = getDocCountryIds(doc);
  const countries = countryIds
    .map((id) => countryMap.get(id))
    .filter(Boolean);
  const primary = countries[0] || null;
  return {
    countryIds,
    countryNames: countries.map((c) => c.name),
    countryCodes: countries.map((c) => c.code),
    countryName:
      countries.length > 1
        ? countries.map((c) => c.name).join(", ")
        : primary?.name || null,
    countryCode: primary?.code || null,
  };
}

module.exports = {
  slugify,
  deriveProviderGroup,
  deriveProviderCode,
  formatGameCount,
  normalizeExternalLink,
  getDocCountryIds,
  buildCountryMatchFilter,
  appendAndFilter,
  resolveTargetCountries,
  enrichCountryFields,
};
