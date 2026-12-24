// Complete ISO 3166-1 alpha-2 mapping (lowercase country names & common aliases -> 2-letter ISO code)
const COUNTRY_NAME_TO_ISO = {
  afghanistan: "af",
  albania: "al",
  algeria: "dz",
  andorra: "ad",
  angola: "ao",
  antigua: "ag",
  "antigua and barbuda": "ag",
  argentina: "ar",
  armenia: "am",
  australia: "au",
  austria: "at",
  azerbaijan: "az",
  bahamas: "bs",
  bahrain: "bh",
  bangladesh: "bd",
  barbados: "bb",
  belarus: "by",
  belgium: "be",
  belize: "bz",
  benin: "bj",
  bhutan: "bt",
  bolivia: "bo",
  bosnia: "ba",
  "bosnia and herzegovina": "ba",
  botswana: "bw",
  brazil: "br",
  brunei: "bn",
  bulgaria: "bg",
  "burkina faso": "bf",
  burundi: "bi",
  "cabo verde": "cv",
  "cape verde": "cv",
  cambodia: "kh",
  cameroon: "cm",
  canada: "ca",
  "central african republic": "cf",
  chad: "td",
  chile: "cl",
  china: "cn",
  colombia: "co",
  comoros: "km",
  congo: "cg",
  "republic of the congo": "cg",
  "democratic republic of the congo": "cd",
  "dr congo": "cd",
  drc: "cd",
  "costa rica": "cr",
  "cote d'ivoire": "ci",
  "cote divoire": "ci",
  "ivory coast": "ci",
  croatia: "hr",
  cuba: "cu",
  cyprus: "cy",
  czechia: "cz",
  "czech republic": "cz",
  denmark: "dk",
  djibouti: "dj",
  dominica: "dm",
  "dominican republic": "do",
  ecuador: "ec",
  egypt: "eg",
  "el salvador": "sv",
  "equatorial guinea": "gq",
  eritrea: "er",
  estonia: "ee",
  eswatini: "sz",
  swaziland: "sz",
  ethiopia: "et",
  ethopia: "et",
  fiji: "fj",
  finland: "fi",
  france: "fr",
  gabon: "ga",
  gambia: "gm",
  "the gambia": "gm",
  georgia: "ge",
  germany: "de",
  ghana: "gh",
  greece: "gr",
  grenada: "gd",
  guatemala: "gt",
  guinea: "gn",
  "guinea-bissau": "gw",
  "guinea bissau": "gw",
  guyana: "gy",
  haiti: "ht",
  honduras: "hn",
  "hong kong": "hk",
  hungary: "hu",
  iceland: "is",
  india: "in",
  indonesia: "id",
  iran: "ir",
  iraq: "iq",
  ireland: "ie",
  israel: "il",
  italy: "it",
  jamaica: "jm",
  japan: "jp",
  jordan: "jo",
  kazakhstan: "kz",
  kenya: "ke",
  kiribati: "ki",
  kuwait: "kw",
  kyrgyzstan: "kg",
  laos: "la",
  latvia: "lv",
  lebanon: "lb",
  lesotho: "ls",
  liberia: "lr",
  libya: "ly",
  liechtenstein: "li",
  lithuania: "lt",
  luxembourg: "lu",
  madagascar: "mg",
  malawi: "mw",
  malaysia: "my",
  maldives: "mv",
  mali: "ml",
  malta: "mt",
  mauritania: "mr",
  mauritius: "mu",
  mexico: "mx",
  moldova: "md",
  monaco: "mc",
  mongolia: "mn",
  montenegro: "me",
  morocco: "ma",
  mozambique: "mz",
  myanmar: "mm",
  burma: "mm",
  namibia: "na",
  nauru: "nr",
  nepal: "np",
  netherlands: "nl",
  holland: "nl",
  "new zealand": "nz",
  nicaragua: "ni",
  niger: "ne",
  nigeria: "ng",
  "north korea": "kp",
  "north macedonia": "mk",
  norway: "no",
  oman: "om",
  pakistan: "pk",
  palau: "pw",
  palestine: "ps",
  panama: "pa",
  "papua new guinea": "pg",
  paraguay: "py",
  peru: "pe",
  philippines: "ph",
  poland: "pl",
  portugal: "pt",
  qatar: "qa",
  romania: "ro",
  russia: "ru",
  rwanda: "rw",
  "saint lucia": "lc",
  samoa: "ws",
  "san marino": "sm",
  "sao tome and principe": "st",
  "saudi arabia": "sa",
  senegal: "sn",
  serbia: "rs",
  seychelles: "sc",
  "sierra leone": "sl",
  singapore: "sg",
  slovakia: "sk",
  slovenia: "si",
  "solomon islands": "sb",
  somalia: "so",
  "south africa": "za",
  "south korea": "kr",
  "south sudan": "ss",
  spain: "es",
  "sri lanka": "lk",
  sudan: "sd",
  suriname: "sr",
  sweden: "se",
  switzerland: "ch",
  syria: "sy",
  taiwan: "tw",
  tajikistan: "tj",
  tanzania: "tz",
  thailand: "th",
  "timor-leste": "tl",
  togo: "tg",
  tonga: "to",
  "trinidad and tobago": "tt",
  tunisia: "tn",
  turkey: "tr",
  turkiye: "tr",
  turkmenistan: "tm",
  tuvalu: "tv",
  uganda: "ug",
  ukraine: "ua",
  "united arab emirates": "ae",
  uae: "ae",
  "united kingdom": "gb",
  uk: "gb",
  england: "gb",
  "united states": "us",
  "united states of america": "us",
  usa: "us",
  uruguay: "uy",
  uzbekistan: "uz",
  vanuatu: "vu",
  vatican: "va",
  venezuela: "ve",
  vietnam: "vn",
  yemen: "ye",
  zambia: "zm",
  zimbabwe: "zw",
};

const VALID_ISO_SET = new Set(Object.values(COUNTRY_NAME_TO_ISO));

const REGION_GROUPS = [
  [
    "West Africa",
    ["bj", "bf", "cv", "ci", "gm", "gh", "gn", "gw", "lr", "ml", "mr", "ne", "ng", "sn", "sl", "tg"],
  ],
  [
    "North Africa",
    ["dz", "eg", "ly", "ma", "sd", "tn"],
  ],
  [
    "East Africa",
    ["bi", "km", "dj", "er", "et", "ke", "mg", "mw", "mu", "mz", "rw", "sc", "so", "ss", "tz", "ug"],
  ],
  [
    "Central Africa",
    ["ao", "cm", "cf", "td", "cg", "cd", "gq", "ga", "st"],
  ],
  [
    "Southern Africa",
    ["bw", "sz", "ls", "na", "za", "zm", "zw"],
  ],
  [
    "South Asia",
    ["af", "bd", "bt", "in", "mv", "np", "pk", "lk"],
  ],
  [
    "East Asia",
    ["cn", "hk", "jp", "kp", "kr", "mn", "tw"],
  ],
  [
    "Southeast Asia",
    ["bn", "kh", "id", "la", "my", "mm", "ph", "sg", "th", "tl", "vn"],
  ],
  [
    "Central Asia",
    ["kz", "kg", "tj", "tm", "uz"],
  ],
  [
    "Middle East",
    ["am", "az", "bh", "cy", "ge", "ir", "iq", "il", "jo", "kw", "lb", "om", "ps", "qa", "sa", "sy", "tr", "ae", "ye"],
  ],
  [
    "Europe",
    [
      "al", "ad", "at", "by", "be", "ba", "bg", "hr", "cz", "dk", "ee", "fi",
      "fr", "de", "gr", "hu", "is", "ie", "it", "lv", "li", "lt", "lu", "mt",
      "md", "mc", "me", "nl", "mk", "no", "pl", "pt", "ro", "ru", "sm", "rs",
      "sk", "si", "es", "se", "ch", "ua", "gb", "va",
    ],
  ],
  [
    "North America",
    ["ag", "bs", "bb", "bz", "ca", "cr", "cu", "dm", "do", "sv", "gd", "gt", "ht", "hn", "jm", "mx", "ni", "pa", "lc", "tt", "us"],
  ],
  [
    "South America",
    ["ar", "bo", "br", "cl", "co", "ec", "gy", "py", "pe", "sr", "uy", "ve"],
  ],
  [
    "Oceania",
    ["au", "fj", "ki", "nr", "nz", "pw", "pg", "ws", "sb", "to", "tv", "vu"],
  ],
];

const ISO_TO_REGION = REGION_GROUPS.reduce((acc, [regionName, codes]) => {
  for (const iso of codes) {
    acc[iso] = regionName;
  }
  return acc;
}, {});

function normalizeCountryKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function getFlagImageUrl(isoCode) {
  const iso = String(isoCode || "").trim().toLowerCase();
  if (!iso || !VALID_ISO_SET.has(iso)) return null;
  return {
    code: iso.toUpperCase(),
    region: ISO_TO_REGION[iso] || "Global",
    flagUrl: `https://flagcdn.com/w80/${iso}.png`,
    svgUrl: `https://flagcdn.com/${iso}.svg`,
  };
}

/**
 * Resolves a country name (or 2-letter ISO code) into { code, region, flagUrl, svgUrl }.
 */
function resolveCountryFlag(name, code = "") {
  const cleanCode = String(code || "").trim().toLowerCase();
  const key = normalizeCountryKey(name);

  let iso = "";
  if (key && COUNTRY_NAME_TO_ISO[key]) {
    iso = COUNTRY_NAME_TO_ISO[key];
  } else if (cleanCode.length === 2 && VALID_ISO_SET.has(cleanCode)) {
    iso = cleanCode;
  } else if (key.length >= 3) {
    const prefixMatch = Object.keys(COUNTRY_NAME_TO_ISO).find((k) =>
      k.startsWith(key)
    );
    if (prefixMatch) {
      iso = COUNTRY_NAME_TO_ISO[prefixMatch];
    }
  }

  return iso ? getFlagImageUrl(iso) : null;
}

const LOWER_CONNECTORS = new Set(["and", "of", "the", "da", "de", "do", "du", "la"]);
const UPPER_ACRONYMS = new Set(["UAE", "USA", "UK", "DRC"]);

function formatCountryName(raw) {
  const cleaned = String(raw || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "";

  return cleaned
    .split(" ")
    .map((word, idx) => {
      const upper = word.toUpperCase();
      if (UPPER_ACRONYMS.has(upper)) return upper;
      if (upper === "DR") return "DR";

      return word
        .split("-")
        .map((part, partIdx) => {
          const lower = part.toLowerCase();
          if (idx > 0 && partIdx === 0 && LOWER_CONNECTORS.has(lower)) {
            return lower;
          }
          if (lower.startsWith("d'") && lower.length > 2) {
            return `d'${lower.charAt(2).toUpperCase()}${lower.slice(3)}`;
          }
          return lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join("-");
    })
    .join(" ");
}

function resolveCountryRegion(name, code = "") {
  return resolveCountryFlag(name, code)?.region || "";
}

module.exports = {
  COUNTRY_NAME_TO_ISO,
  ISO_TO_REGION,
  formatCountryName,
  normalizeCountryKey,
  getFlagImageUrl,
  resolveCountryFlag,
  resolveCountryRegion,
};
