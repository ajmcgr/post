export function normalizeBlogTitle(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function hasDuplicateBlogTitle(title, existingNormalizedTitles) {
  return existingNormalizedTitles.has(normalizeBlogTitle(title));
}
