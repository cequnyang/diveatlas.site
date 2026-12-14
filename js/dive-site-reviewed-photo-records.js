// Decode the compact reviewed-photo files built by
// tools/reviewed_photo_browser_data.py back into the site's photo records.
// Pure functions: no DOM or network, so unit tests can check the round trip.

export const REVIEWED_PHOTO_INDEX_FORMAT = 'diveatlas-reviewed-photos-v2';
export const REVIEWED_PHOTO_PIECE_FORMAT = 'diveatlas-reviewed-photos-piece-v1';
const LOCATION_CONFIDENCE = 'source-supported; not independently verified';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// Piece rows: [siteId, slug, src, creator#, licence#, label, alt (null = label),
// sourcePage, extra credit links], with the piece's own creator and licence
// tables. Attribution detail, the original hash and supporting photos arrive
// later from the site's detail shard.
export function decodeReviewedPhotoPiece(piece, assetBase) {
  if (piece?.format !== REVIEWED_PHOTO_PIECE_FORMAT || !Array.isArray(piece.photos)) {
    throw new Error('Unsupported reviewed photo piece');
  }
  const {creators, licences} = piece;
  return piece.photos.map(([siteId, slug, src, creatorIndex, licenceIndex, label, alt, sourcePage, extraLinks]) => {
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

// The map cell of a point; tools/reviewed_photo_browser_data.py area_key()
// computes the same key from the same site coordinates.
export function areaKey(lat, lng, degrees = 10) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return `${Math.floor(lat / degrees)}_${Math.floor(wrapped / degrees)}`;
}

// FNV-1a over the slug's UTF-16 code units, as slug_key() in the build.
export function slugShardKey(slug, shards = 64) {
  let value = 0x811c9dc5;
  for (let index = 0; index < slug.length; index++) {
    value ^= slug.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return (value % shards).toString(16).padStart(2, '0');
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

// header is index.json; loadShard(path) resolves to the parsed JSON of a file
// under assets/reviewed-photos/. Hero rows arrive in pieces: get() and
// photoForLink() answer from the pieces loaded so far, and loadArea(),
// loadSite() and loadLink() fetch the piece that holds a site.
export function createReviewedPhotoRegistry(index, loadShard) {
  if (index?.format !== REVIEWED_PHOTO_INDEX_FORMAT) throw new Error('Unsupported reviewed photo index');
  const byId = new Map();
  const bySlug = new Map();
  const slugIds = new Map();
  const areas = new Set(index.areas || []);
  const pieces = new Map();
  const loadedPieces = new Set();

  function addRows(piece) {
    for (const photo of decodeReviewedPhotoPiece(piece, index.assetBase)) {
      // Area and site pieces overlap; keep the first object, which detail
      // shards may already have completed.
      if (byId.has(photo.siteId)) continue;
      byId.set(photo.siteId, photo);
      if (photo.slug) bySlug.set(photo.slug, photo);
    }
  }

  function loadPiece(path, apply) {
    if (!pieces.has(path)) {
      pieces.set(path, Promise.resolve(loadShard(`${path}.json?v=${index.piecesVersion}`)).then(data => {
        apply(data);
        loadedPieces.add(path);
      }).catch(error => {
        pieces.delete(path);
        throw error;
      }));
    }
    return pieces.get(path);
  }

  const loadSite = siteId => {
    const key = detailShardKey(siteId);
    return key ? loadPiece(`site/${key}`, addRows) : Promise.resolve();
  };
  const loadArea = key => areas.has(key) ? loadPiece(`area/${key}`, addRows) : Promise.resolve();

  function linkTarget(href, origin) {
    try {
      const url = new URL(href, origin);
      if (url.origin !== origin) return null;
      if (url.pathname === '/dive-site.html') {
        const siteId = url.searchParams.get('id')?.match(linkedUuid)?.[1]?.toLowerCase();
        return siteId ? {siteId} : null;
      }
      const slug = url.pathname.match(/^\/dive-sites\/([^/]+)\/?$/)?.[1];
      return slug ? {slug: decodeURIComponent(slug)} : null;
    } catch { return null; }
  }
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
    loadSite,
    loadArea,
    // Whether get(id) already answers for this site: its hero is loaded, or
    // its site piece is and it has none.
    known: id => byId.has(id) || loadedPieces.has(`site/${detailShardKey(id)}`),
    // Loads what holds a site's hero: the map area of (lat, lng) when that area
    // has photos (one piece serves every nearby marker), otherwise the site's
    // own piece. Resolves to the hero or null.
    async loadFor(siteId, lat, lng) {
      if (byId.has(siteId)) return byId.get(siteId);
      const key = areaKey(lat, lng, index.areaDegrees);
      if (key && areas.has(key)) {
        await loadArea(key);
        if (byId.has(siteId)) return byId.get(siteId);
      }
      await loadSite(siteId);
      return byId.get(siteId) || null;
    },
    photoForLink(href, origin) {
      const target = linkTarget(href, origin);
      if (!target) return null;
      return (target.siteId ? byId.get(target.siteId) : bySlug.get(target.slug)) || null;
    },
    // Loads the pieces a link needs, then answers like photoForLink().
    async loadLink(href, origin) {
      const target = linkTarget(href, origin);
      if (!target) return null;
      let siteId = target.siteId;
      if (!siteId) {
        if (bySlug.has(target.slug)) return bySlug.get(target.slug);
        await loadPiece(`slug/${slugShardKey(target.slug, index.slugShards)}`, map => {
          for (const [slug, id] of Object.entries(map)) slugIds.set(slug, id);
        });
        siteId = slugIds.get(target.slug);
      }
      if (!siteId) return null;
      await loadSite(siteId);
      return byId.get(siteId) || null;
    }
  };
}
