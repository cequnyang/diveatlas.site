import {loadPhotoAssetUrls, photoAssetUrl} from './dive-site-photo-asset-urls.js';
import {createReviewedPhotoRegistry} from './dive-site-reviewed-photo-records.js';
import headerVersion from './reviewed-photos-version.js';

// Built from assets/dive-sites/*.json by tools/reviewed_photo_browser_data.py.
// Startup reads only a small header. Hero rows load in pieces: the map loads
// the areas it shows, a detail page its own site, cards the sites they link
// to. Attribution detail, supporting photos and preview-only options load per
// shard when a preview needs them.
const dataRoot = new URL('../assets/reviewed-photos/', import.meta.url);
async function fetchReviewedPhotoData(path) {
  const response = await fetch(new URL(path, dataRoot));
  if (!response.ok) throw new Error(`Reviewed photo data ${path}: HTTP ${response.status}`);
  return response.json();
}
// The header keeps its name across builds, and Cloudflare keeps /assets/ files
// for a month, so its URL carries its content hash (format 2 and later).
const registry = createReviewedPhotoRegistry(await fetchReviewedPhotoData(`index.json?v=${headerVersion}`), fetchReviewedPhotoData);
// A detail page can open its preview from several controls; start loading its
// own site's options now. openPreview waits for them, but the lookup API must
// not: other page scripts can keep the main thread busy for seconds.
const pageSiteId = document.querySelector('main.detail-page')?.dataset.siteId;
if (pageSiteId) {
  // Importers read this page's hero synchronously once the module resolves.
  await registry.loadSite(pageSiteId).catch(error => console.warn('Reviewed photo unavailable:', pageSiteId, error));
  registry.loadDetails(pageSiteId).catch(error => console.warn('Reviewed photo details unavailable:', pageSiteId, error));
}
export function photoForLink(href) {
  return registry.photoForLink(href, location.origin);
}
// The index holds exactly the sites with an assigned reviewed hero.
export function reviewedPhoto(siteId) {
  return registry.get(siteId);
}

// Keep context imagery separate from the personal/owned exact-site registry.
// A stable UUID or the existing published permalink is required; names and
// proximity must never propagate an assignment to a different site.
window.DiveAtlasReviewedPhotos = {
  // The map shell resolves personal hero paths through this resolver.
  assetUrl: photoAssetUrl,
  // assetUrl knows only the per-site pieces loaded through this first.
  loadAssetUrls: loadPhotoAssetUrls,
  additionalForSite: registry.additionalForSite,
  get: registry.get,
  // Map markers load their hero on first use: known(id) says whether get(id)
  // already answers, and loadFor(id, lat, lng) fetches the area (or site)
  // piece that holds it.
  known: registry.known,
  loadFor: registry.loadFor,
  // Resolves once the site's attribution detail and extra options are loaded.
  loadDetails: id => registry.loadDetails(id).then(() => registry.get(id)),
  photoForLink,
  // Like photoForLink, after loading the slug and site pieces the link needs.
  loadLink: href => registry.loadLink(href, location.origin),
  openPreview(photo, options = {}) {
    if (!photo || !window.DiveAtlasPhotoPreview) return false;
    const show = () => {
      const photos = Array.isArray(photo.photos) && photo.photos.length ? photo.photos : [photo];
      window.DiveAtlasPhotoPreview.open({
        photos: photos.map(item => ({
          src: item.fullSrc || item.src,
          alt: item.alt,
          credit: [item.role === 'supporting' ? 'Supporting photo' : '', item.label, item.creator].filter(Boolean).join(' · '),
          creditLinks: item.links,
          creditSuffix: item.role === 'additional' ? 'Resized' : 'Cropped/resized',
          attributionDetail: item.attributionDetail
        }))
      }, options);
    };
    if (registry.get(photo.siteId) !== photo || registry.detailsLoaded(photo.siteId)) {
      show();
    } else {
      // Full attribution is fetched on first preview; the short credit and
      // links stay usable if that request fails.
      registry.loadDetails(photo.siteId)
        .catch(error => console.warn('Reviewed photo details unavailable:', photo.siteId, error))
        .then(show);
    }
    return true;
  },
  appendCredit(node, photo) {
    node.replaceChildren(document.createTextNode(photo.label + ' · ' + photo.creator + ' · '));
    for (const [index, item] of photo.links.entries()) {
      if (index) node.append(' · ');
      const a = document.createElement('a');
      a.href = item.url; a.textContent = item.label; a.rel = 'noreferrer';
      node.append(a);
    }
    node.append(' · Cropped/resized');
  }
};

const selector = 'a[href*="/dive-sites/"], a[href*="/dive-site.html"]';
const pending = new WeakMap();
const decorated = new WeakSet();
const style = document.createElement('style');
style.textContent = `.reviewed-thumbnail-card{position:relative}.reviewed-thumbnail-tag{position:absolute;z-index:2;pointer-events:none;box-sizing:border-box;padding:2px 4px;border-radius:3px;color:white;background:#102b40c9;font:10px/1.2 system-ui;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.reviewed-thumbnail-tag--credit{font-size:8px}`;
document.head.append(style);
function labelThumbnail(card, image, photo) {
  card.querySelectorAll('[data-reviewed-thumbnail-tag]').forEach(node => node.remove());
  card.classList.add('reviewed-thumbnail-card');
  const credit = document.createElement('span');
  for (const node of [credit]) {
    node.dataset.reviewedThumbnailTag = '';
    node.className = 'reviewed-thumbnail-tag';
    node.setAttribute('aria-hidden', 'true');
  }
  credit.classList.add('reviewed-thumbnail-tag--credit');
  credit.textContent = `${photo.creator} · ${photo.license}`;
  card.append(credit);
  const position = () => {
    const frame = card.getBoundingClientRect();
    const box = image.getBoundingClientRect();
    for (const node of [credit]) {
      node.style.left = `${box.left - frame.left + 2}px`;
      node.style.width = `${Math.max(0, box.width - 4)}px`;
    }
    credit.style.top = `${box.bottom - frame.top - 14}px`;
  };
  position();
  // Filters can reveal initially hidden cards; recalculate without changing
  // their image sizing or the existing card grid.
  const resize = new ResizeObserver(() => {
    if (!image.isConnected) resize.disconnect();
    else position();
  });
  resize.observe(image);
}
async function updateCard(card) {
  // Only cards with an image slot can show a photo; skip plain links before
  // fetching anything.
  if (!card.querySelector('img, .site-recommendations__image--placeholder')) return;
  let photo;
  try {
    photo = await registry.loadLink(card.href, location.origin);
  } catch (error) {
    console.warn('Reviewed thumbnail data unavailable:', card.href, error);
    return;
  }
  if (!photo || !card.isConnected) return;
  const old = card.querySelector('img, .site-recommendations__image--placeholder');
  if (!old || old.classList.contains('reviewed-photo')) return;
  if (old.dataset.reviewedThumbnail === photo.siteId && old.getAttribute('src') === photo.src) {
    if (!decorated.has(old)) {
      decorated.add(old);
      labelThumbnail(card, old, photo);
    }
    return;
  }
  if (pending.get(card) === photo.siteId) return;
  pending.set(card, photo.siteId);
  const image = document.createElement('img');
  image.className = old.className;
  image.classList.remove('site-recommendations__image--placeholder');
  image.src = photo.src; image.alt = photo.alt; image.decoding = 'async';
  image.title = `${photo.label} · ${photo.credit}\n${photo.sourcePage}\n${photo.licenceUrl}`;
  image.dataset.reviewedThumbnail = photo.siteId;
  try {
    // A missing shared image leaves the previous working preview intact.
    await image.decode();
    if (!card.isConnected || photoForLink(card.href)?.siteId !== photo.siteId) return;
    // An old CDN image can fail while this local derivative is decoding and
    // be replaced by the existing renderer's placeholder. Replace that current
    // node rather than losing the update because the original was detached.
    const current = card.querySelector('img, .site-recommendations__image--placeholder');
    if (!current) return;
    current.replaceWith(image);
    card.dataset.reviewedThumbnail = photo.siteId;
    decorated.add(image);
    labelThumbnail(card, image, photo);
    // Existing preview cards already link to the site page containing the full
    // source/licence credit. Preserve that link instead of nesting anchors.
    card.title = image.title;
    card.dispatchEvent(new CustomEvent('diveatlas:reviewed-thumbnail-updated', {bubbles:true}));
  } catch (error) {
    console.warn('Reviewed thumbnail unavailable; existing preview retained:', photo.siteId, error);
  } finally { pending.delete(card); }
}
function scan(root) {
  if (!(root instanceof Element || root instanceof Document)) return;
  if (root.matches?.(selector)) updateCard(root);
  root.querySelectorAll(selector).forEach(updateCard);
  const parent = root.closest?.(selector);
  if (parent) updateCard(parent);
}
const dirty = new Set();
let scheduled = false;
new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'attributes') dirty.add(record.target);
    else for (const node of record.addedNodes) if (node instanceof Element) dirty.add(node);
  }
  if (!scheduled && dirty.size) {
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      for (const root of dirty) scan(root);
      dirty.clear();
    });
  }
}).observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeFilter:['href', 'src']});
scan(document);
