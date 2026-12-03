const BLOG_GRADIENT_VERSION = "2026-12-02";

export type BlogGradient = {
  backgroundImage: string;
  svg: string;
};

const hashSlug = (slug: string) => {
  let hash = 2166136261;
  for (let index = 0; index < slug.length; index += 1) {
    hash ^= slug.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const hsl = (hue: number, saturation: number, lightness: number) =>
  `hsl(${Math.round(hue)} ${saturation}% ${lightness}%)`;

/**
 * A slug-derived, artifact-free gradient inspired by Rocket's category cards.
 * Each title receives a stable but distinct colour, direction and bloom position.
 */
export const getBlogGradient = (slug: string): BlogGradient => {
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

  return {
    backgroundImage: `radial-gradient(circle at ${bloomX}% ${bloomY}%, ${bloom} 0%, transparent ${bloomSize}%), linear-gradient(${angle}deg, ${from} 0%, ${to} 100%)`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" role="img" aria-label=""><defs><linearGradient id="base" x1="0" y1="0" x2="1" y2="1" gradientTransform="rotate(${angle - 135} .5 .5)"><stop offset="0%" stop-color="${from}"/><stop offset="100%" stop-color="${to}"/></linearGradient><radialGradient id="bloom" cx="${bloomX}%" cy="${bloomY}%" r="${bloomSize}%"><stop offset="0%" stop-color="${bloom}"/><stop offset="100%" stop-color="${bloom}" stop-opacity="0"/></radialGradient></defs><rect width="1200" height="630" fill="url(#base)"/><rect width="1200" height="630" fill="url(#bloom)"/></svg>`,
  };
};

export const blogGradientAssetUrl = (slug: string, absolute = false) => {
  const path = `/blog-gradients/${encodeURIComponent(slug)}.svg?v=${BLOG_GRADIENT_VERSION}`;
  return absolute ? `https://trypost.ai${path}` : path;
};
