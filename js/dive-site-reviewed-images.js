// Context photos deliberately bypass the exact-site photo registry: their
// source captions support a surface/context label, not underwater verification.
const page = document.querySelector('main.detail-page');
import {reviewedPhoto} from './dive-site-reviewed-thumbnails.js';
import dataVersion from './reviewed-photos-version.js';

// This site's assignment fields, from the small file that holds its ID prefix
// (tools/reviewed_photo_browser_data.py), never the whole assignment list.
async function loadEntry(siteId) {
  const url = new URL(`../assets/reviewed-photos/entry/${siteId.slice(0, 2)}.json?v=${dataVersion}`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Reviewed image assignment: HTTP ${response.status}`);
  return (await response.json())[siteId];
}

async function apply() {
  // The reviewed-photo index lists exactly the assigned sites, with the hero
  // already resolved to its verified R2 URL.
  const indexed = page && reviewedPhoto(page.dataset.siteId);
  if (!indexed || page.dataset.reviewedImages) return;
  // Preserve the historical opt-in preview's own composition and review panel.
  if (new URL(location.href).searchParams.get('imageReview') === 'three') return;
  const siteId = page.dataset.siteId;
  const entry = await loadEntry(siteId);
  if (!entry || page.dataset.siteId !== siteId) return;
  const hero = page.querySelector('.site-hero');
  const main = hero?.querySelector('.site-photo-gallery-main');
  if (!hero || !main) return;

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const link = (url, text) => {
    const node = element('a', '', text);
    node.href = url;
    node.rel = 'noreferrer';
    return node;
  };
  function credit(full = false) {
    const node = element(full ? 'p' : 'span', 'reviewed-credit');
    if (entry.credit_context) {
      node.append(entry.credit_context + ' · ');
    } else for (const prefix of ['Historical photograph', 'Regional photograph']) {
      if (entry.label.startsWith(prefix)) { node.append(prefix + ' · '); break; }
    }
    if (entry.creator.includes('Woodym555')) {
      node.append(link('https://commons.wikimedia.org/wiki/User:Woodym555', 'Woodym555'),
        ', edited by ', link('https://commons.wikimedia.org/wiki/User:Fir0002', 'Fir0002'));
    } else if (entry.creator.includes('Diego Delso')) {
      node.append('Diego Delso, ', link('http://delso.photo', 'delso.photo'));
    } else {
      node.append(entry.creator);
      for (const item of entry.creator_links || []) node.append(', ', link(item.url, item.label));
    }
    node.append(' · ', link(entry.source_page, 'Source'), ' · ',
      link(entry.licence_url, entry.licence), ' · Cropped/resized');
    return node;
  }

  const styles = element('link');
  styles.rel = 'stylesheet';
  styles.href = '/assets/dive-sites/images.css?v=4';
  const stylesReady = new Promise((resolve, reject) => {
    styles.addEventListener('load', resolve, {once: true});
    styles.addEventListener('error', () => reject(new Error('Reviewed image styles unavailable')), {once: true});
  });
  document.head.append(styles);
  const image = element('img', 'reviewed-photo');
  image.src = indexed.src;
  image.alt = entry.alt || (entry.label === 'Surface view'
    ? `${entry.name} — surface view, as described by the source; not an underwater view.`
    : 'Winch and associated parts on the deck of SS Thistlegorm, as described by the source.');
  const button = element('button', `reviewed-image-trigger${entry.role === 'main' ? ' site-photo-preview-trigger' : ''}`);
  button.type = 'button';
  button.setAttribute('aria-label', `Enlarge ${entry.label.toLowerCase()}`);
  button.append(image);

  // Decode before replacing the existing image, so a missing asset preserves
  // the previous working page rather than leaving an empty hero.
  // The shared attribution pill (a classic script; importing it also defines
  // window.DiveAtlasAttribution on pages that did not load it).
  await Promise.all([image.decode(), stylesReady, import('/js/attribution.js?v=1')]);
  if (!page.isConnected || page.dataset.siteId !== siteId) return;
  if (entry.role === 'main') {
    // Replace only the photo content. The ordinary hero owns frame height,
    // title placement, gradients, action rail and responsive cover behaviour.
    const caption = element('figcaption');
    caption.append(credit());
    window.DiveAtlasAttribution.inner(caption);
    const contribution = main.querySelector('.site-photo-upload-button');
    main.replaceChildren(button, caption);
    if (contribution) main.append(contribution);
  } else {
    const section = element('section', 'site-intro-detail reviewed-support detail-section');
    const figure = element('figure', 'reviewed-figure');
    const caption = element('figcaption');
    caption.append(credit());
    window.DiveAtlasAttribution.inner(caption);
    figure.append(button, caption);
    section.append(element('h2', '', 'Supporting photo · Thistlegorm winch'), figure);
    (page.querySelector('.site-intro-detail') || hero).after(section);
  }
  page.dataset.reviewedImages = entry.role;
  page.dataset.imagePublicationStatus = 'not-authorized';
  const openPreview = () => {
    const reviewed = window.DiveAtlasReviewedPhotos?.get(siteId);
    if (reviewed && window.DiveAtlasReviewedPhotos.openPreview(reviewed)) return;
    const content = credit(true);
    // This enlarges the authored derivative; originals remain in the review
    // archive and are reachable through the exact Commons source link.
    window.DiveAtlasPhotoPreview?.open({src: image.currentSrc, alt: image.alt, credit: content.textContent});
    document.querySelector('.dive-photo-preview__credit')?.replaceChildren(content);
  };
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    openPreview();
  }, true);
  // Long hero titles can cover the underlying image button on small screens.
  // Keep those non-interactive overlay pixels usable without stealing actual
  // navigation/share controls or opening the viewer during text selection.
  hero.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('.hero-copy') ||
        target.closest('a, button, input, select, textarea, [role="button"]') ||
        window.getSelection()?.toString()) return;
    openPreview();
  });

}

apply().catch(error => console.error('Reviewed site image was not applied:', error));
