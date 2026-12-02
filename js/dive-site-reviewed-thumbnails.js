import {reviewedPhotos} from './dive-site-reviewed-photo-catalog.js';
import {additionalPreviewPhotos} from './dive-site-additional-preview-photos.js';
import {photoAssetUrl} from './dive-site-photo-asset-urls.js';

// Preview-only selections must never enter byId/bySlug: those maps also drive
// hero precedence, directory thumbnails and marker imagery.
const additionalById = new Map();
for (const photo of additionalPreviewPhotos) {
  photo.src = photoAssetUrl(photo.src);
  if (!additionalById.has(photo.siteId)) additionalById.set(photo.siteId, []);
  additionalById.get(photo.siteId).push(photo);
}

const byId = new Map(reviewedPhotos.map(photo => [photo.siteId, photo]));
const bySlug = new Map(reviewedPhotos.map(photo => [photo.slug, photo]));
function isHeroPhoto(photo, hero) {
  if (!hero) return false;
  // An unknown original hash is not an identity. Service display derivatives
  // can lack that hash while still being different, fully verified photos.
  if (photo.src === hero.src) return true;
  if (photo.originalSha256 && photo.originalSha256 === hero.originalSha256) return true;
  const source = photo.creditLinks?.find(link => link.label === 'Source')?.url;
  return Boolean(source && source === hero.sourcePage);
}
const uuid = /(?:^|-)([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
export function photoForLink(href) {
  try {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin) return null;
    if (url.pathname === '/dive-site.html') return byId.get(url.searchParams.get('id')?.match(uuid)?.[1]) || null;
    const slug = url.pathname.match(/^\/dive-sites\/([^/]+)\/?$/)?.[1];
    return slug ? bySlug.get(decodeURIComponent(slug)) || null : null;
  } catch { return null; }
}

// Keep context imagery separate from the personal/owned exact-site registry.
// A stable UUID or the existing published permalink is required; names and
// proximity must never propagate an assignment to a different site.
window.DiveAtlasReviewedPhotos = {
  assetUrl: photoAssetUrl,
  // The same original may have been promoted from an extra option to the hero.
  // Keep its evidence/asset record, but show that photograph only once.
  additionalForSite: id => (additionalById.get(id) || []).filter(photo =>
    !isHeroPhoto(photo, byId.get(id))),
  get: id => byId.get(id) || null,
  photoForLink,
  openPreview(photo, options = {}) {
    if (!photo || !window.DiveAtlasPhotoPreview) return false;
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
  const photo = photoForLink(card.href);
  if (!photo) return;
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
