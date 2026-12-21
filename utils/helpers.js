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

module.exports = {
  slugify,
  deriveProviderGroup,
  deriveProviderCode,
  formatGameCount,
};
