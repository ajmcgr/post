import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const outputDirectory = resolve("public/blog-gradients");
const generatedPosts = JSON.parse(readFileSync(resolve("src/data/generatedBlogPosts.json"), "utf8"));
const editorialSource = readFileSync(resolve("src/data/blog.ts"), "utf8");

const hashSlug = (slug) => {
  let hash = 2166136261;
  for (let index = 0; index < slug.length; index += 1) {
    hash ^= slug.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const hsl = (hue, saturation, lightness) =>
  `hsl(${Math.round(hue)} ${saturation}% ${lightness}%)`;

const gradientSvg = (slug) => {
  const hash = hashSlug(slug);
  const baseHue = hash % 360;
  const endHue = (baseHue + 20 + ((hash >>> 9) % 55)) % 360;
  const bloomHue = (baseHue + 35 + ((hash >>> 17) % 80)) % 360;
  const bloomX = 8 + ((hash >>> 5) % 85);
  const bloomY = 4 + ((hash >>> 13) % 28);
  const bloomSize = 43 + ((hash >>> 21) % 12);
  const angle = 120 + ((hash >>> 25) % 26);
  const from = hsl(baseHue, 74, 89);
  const to = hsl(endHue, 60, 78);
  const bloom = hsl(bloomHue, 85, 73);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" role="img" aria-label=""><defs><linearGradient id="base" x1="0" y1="0" x2="1" y2="1" gradientTransform="rotate(${angle - 135} .5 .5)"><stop offset="0%" stop-color="${from}"/><stop offset="100%" stop-color="${to}"/></linearGradient><radialGradient id="bloom" cx="${bloomX}%" cy="${bloomY}%" r="${bloomSize}%"><stop offset="0%" stop-color="${bloom}"/><stop offset="100%" stop-color="${bloom}" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="630" fill="url(#base)"/><rect width="1200" height="630" fill="url(#bloom)"/></svg>`;
};

const editorialSlugs = [...editorialSource.matchAll(/slug:\s*"([a-z0-9-]+)"/g)].map((match) => match[1]);
const generatedSlugs = generatedPosts.map((post) => post?.slug).filter((slug) => typeof slug === "string");
const slugs = [...new Set([...generatedSlugs, ...editorialSlugs])];

mkdirSync(outputDirectory, { recursive: true });
for (const slug of slugs) {
  writeFileSync(resolve(outputDirectory, `${slug}.svg`), gradientSvg(slug));
}

console.log(`blog gradients written (${slugs.length} posts)`);
