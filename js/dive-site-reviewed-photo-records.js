// Decode the compact reviewed-photo files built by
// tools/reviewed_photo_browser_data.py back into the site's photo records.
// Pure functions: no DOM or network, so unit tests can check the round trip.

export const REVIEWED_PHOTO_INDEX_FORMAT = 'diveatlas-reviewed-photos-v1';
const LOCATION_CONFIDENCE = 'source-supported; not independently verified';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// Index rows: [siteId, slug, src, creator#, licence#, label, alt (null = label),
// sourcePage, extra credit links]. Attribution detail, the original hash and
// supporting photos arrive later from the site's detail shard.
export function decodeReviewedPhotoIndex(index) {
  if (index?.format !== REVIEWED_PHOTO_INDEX_FORMAT || !Array.isArray(index.photos)) {
    throw new Error('Unsupported reviewed photo index');
  }
  const {assetBase, creators, licences} = index;
  return index.photos.map(([siteId, slug, src, creatorIndex, licenceIndex, label, alt, sourcePage, extraLinks]) => {
    const creator = creators[creatorIndex];
    const [license, licenceUrl] = licences[licenceIndex];
    const url = src.startsWith('/') ? src : assetBase + src;
    return {
      siteId, slug, src: url, fullSrc: url, originalSha256: null,
      alt: alt ?? label, label,
      credit: (label ? `${label} · ` : '') + `${creator} · ${license} · Cropped/resized`,
      creator, license, source: 'reviewed-context', sourcePage, licenceUrl,
      links: [
        ...(extraLinks || []).map(([linkLabel, linkUrl]) => ({label: linkLabel, url: linkUrl})),
        {label: 'Source', url: sourcePage},
        {label: license, url: licenceUrl}
      ],
      locationConfidence: LOCATION_CONFIDENCE,
      publication: 'NOT_AUTHORIZED'
    };
  });
}

export function detailShardKey(siteId) {
  return typeof siteId === 'string' && uuid.test(siteId) ? siteId.slice(0, 2) : null;
}

// Complete a hero record in place, so every holder of the object (map popups,
// cards, detail pages) sees the same full record once its shard has loaded.
export function applyReviewedPhotoDetails(hero, details) {
  if (!hero || !details) return hero;
  if (details.hero) Object.assign(hero, details.hero);
  if (Array.isArray(details.photos) && details.photos.length && !hero.photos) {
    // The first option always remains the current hero.
    const {photos: _ignored, ...base} = hero;
    hero.photos = [base, ...details.photos.map(option => ({...option, fullSrc: option.src}))];
  }
  return hero;
}

export function additionalPhotosFromDetails(siteId, details) {
  return (details?.additional || []).map(photo => ({siteId, ...photo}));
}

function isHeroPhoto(photo, hero) {
  if (!hero) return false;
  // An unknown original hash is not an identity. Service display derivatives
  // can lack that hash while still being different, fully verified photos.
  if (photo.src === hero.src) return true;
  if (photo.originalSha256 && photo.originalSha256 === hero.originalSha256) return true;
  const source = photo.creditLinks?.find(link => link.label === 'Source')?.url;
  return Boolean(source && source === hero.sourcePage);
}

const linkedUuid = /(?:^|-)([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

// loadShard(path) resolves to the parsed JSON of details/<xx>.json.
export function createReviewedPhotoRegistry(index, loadShard) {
  const reviewedPhotos = decodeReviewedPhotoIndex(index);
  const byId = new Map(reviewedPhotos.map(photo => [photo.siteId, photo]));
  const bySlug = new Map(reviewedPhotos.map(photo => [photo.slug, photo]));
  // Preview-only selections must never enter byId/bySlug: those maps also drive
  // hero precedence, directory thumbnails and marker imagery.
  const additionalById = new Map();
  const shards = new Map();
  const loaded = new Set();

  function loadDetails(siteId) {
    const key = detailShardKey(siteId);
    if (!key) return Promise.resolve();
    if (!shards.has(key)) {
      shards.set(key, Promise.resolve(loadShard(`details/${key}.json?v=${index.detailsVersion}`)).then(shard => {
        for (const [id, details] of Object.entries(shard)) {
          applyReviewedPhotoDetails(byId.get(id), details);
          const additional = additionalPhotosFromDetails(id, details);
          if (additional.length) additionalById.set(id, additional);
        }
        loaded.add(key);
      }).catch(error => {
        // Let a later preview retry after a transient network failure.
        shards.delete(key);
        throw error;
      }));
    }
    return shards.get(key);
  }

  return {
    get: id => byId.get(id) || null,
    // The same original may have been promoted from an extra option to the hero.
    // Keep its evidence/asset record, but show that photograph only once.
    additionalForSite: id => (additionalById.get(id) || []).filter(photo =>
      !isHeroPhoto(photo, byId.get(id))),
    detailsLoaded: id => loaded.has(detailShardKey(id)),
    loadDetails,
    photoForLink(href, origin) {
      try {
        const url = new URL(href, origin);
        if (url.origin !== origin) return null;
        if (url.pathname === '/dive-site.html') return byId.get(url.searchParams.get('id')?.match(linkedUuid)?.[1]) || null;
        const slug = url.pathname.match(/^\/dive-sites\/([^/]+)\/?$/)?.[1];
        return slug ? bySlug.get(decodeURIComponent(slug)) || null : null;
      } catch { return null; }
    }
  };
}
