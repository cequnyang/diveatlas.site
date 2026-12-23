// The round (i) button and its popover: every source, licence and method note on
// a dive-site page opens this way. The text stays in its section in the HTML
// (readable without JavaScript) and is lifted into the top layer when opened.
//
// Markup: <div data-info="About these records" data-info-after="h2">…</div>
// adds a button after the section's heading; the value is the button's name.
import { loadStylesheet } from './section-styles.js?v=1';

const STYLE_URL = '/assets/info-popover.css?v=1';
const GAP = 8;
const HOVER_GRACE_MS = 200;
const controls = new Set();
let current = null;
let serial = 0;

const hovers = () => matchMedia('(hover: hover)').matches;
const FOCUSABLE = 'a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// Requested as soon as the page needs popovers. Without it, notes stay as
// readable text in the page and get no button.
let unstyled = false;
const styles = loadStylesheet(STYLE_URL).then(loaded => {
  unstyled = !loaded;
  document.documentElement.classList.toggle('info-notes-plain', unstyled);
  return loaded;
});

function createButton(className = 'info-button') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  const icon = document.createElement('span');
  icon.className = 'note-icon';
  icon.setAttribute('aria-hidden', 'true');
  button.append(icon);
  return button;
}

// Below the button where it fits, otherwise above, never off the screen.
function place({ button, content }) {
  content.style.maxHeight = '';
  content.style.left = '0px';
  content.style.top = '0px';
  const anchor = button.getBoundingClientRect();
  const box = content.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const left = Math.max(GAP, Math.min(anchor.left, width - box.width - GAP));
  const below = innerHeight - anchor.bottom - 2 * GAP;
  const above = anchor.top - 2 * GAP;
  const down = box.height <= below || below >= above;
  const height = Math.min(box.height, Math.max(96, down ? below : above));
  const top = down ? anchor.bottom + GAP : Math.max(GAP, anchor.top - GAP - height);
  if (height < box.height) content.style.maxHeight = `${height}px`;
  content.style.left = `${left}px`;
  content.style.top = `${top}px`;
  // Without the top layer, an ancestor with a transform offsets fixed boxes.
  const placed = content.getBoundingClientRect();
  content.style.left = `${2 * left - placed.left}px`;
  content.style.top = `${2 * top - placed.top}px`;
  return { x: anchor.left, y: anchor.top };
}

/** Make `button` open `content`; `tooltip` is for plain text without links. */
export function attachInfoPopover(button, content, { tooltip = false } = {}) {
  if (unstyled && !tooltip) { button.hidden = true; return null; }
  if (!content.id) content.id = `info-popover-${++serial}`;
  content.classList.add('info-popover');
  content.classList.toggle('info-popover--wide', !tooltip);
  content.setAttribute('popover', 'manual');
  content.hidden = true;
  button.setAttribute('aria-controls', content.id);
  button.setAttribute('aria-expanded', 'false');
  if (tooltip) {
    content.setAttribute('role', 'tooltip');
    button.setAttribute('aria-describedby', content.id);
  } else {
    content.setAttribute('role', 'dialog');
    content.tabIndex = -1;
  }

  let pinned = false;
  let timer = 0;
  let anchored = null;
  let returning = false;
  const open = () => !content.hidden;
  const control = { button, content };

  control.show = () => {
    clearTimeout(timer);
    if (open()) return;
    current?.hide();
    content.hidden = false;
    content.showPopover?.();
    button.setAttribute('aria-expanded', 'true');
    anchored = place(control);
    current = control;
  };
  control.hide = () => {
    clearTimeout(timer);
    pinned = false;
    if (!open()) return;
    if (content.matches('[popover]:popover-open')) content.hidePopover();
    content.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (current === control) current = null;
  };
  // A scroll that does not move the button (inside the popover, or a gallery
  // elsewhere) leaves it open.
  control.moved = () => {
    const box = button.getBoundingClientRect();
    return Math.abs(box.left - anchored.x) > 1 || Math.abs(box.top - anchored.y) > 1;
  };
  control.reposition = () => { anchored = place(control); };

  const focusables = () => [...content.querySelectorAll(FOCUSABLE)].filter(node => node.getClientRects().length);
  const within = node => node instanceof Node && (button.contains(node) || content.contains(node));
  const leave = () => {
    if (pinned) return;
    clearTimeout(timer);
    timer = setTimeout(control.hide, HOVER_GRACE_MS);
  };

  button.addEventListener('click', event => {
    event.preventDefault();
    if (open() && pinned) { control.hide(); return; }
    control.show();
    pinned = true;
  });
  for (const node of [button, content]) {
    node.addEventListener('mouseenter', () => {
      if (!hovers()) return;
      clearTimeout(timer);
      if (node === button) control.show();
    });
    node.addEventListener('mouseleave', () => { if (hovers()) leave(); });
    node.addEventListener('focusout', event => {
      if (event.relatedTarget && !within(event.relatedTarget)) control.hide();
      else if (!event.relatedTarget && !pinned && !content.matches(':hover')) leave();
    });
    node.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !open()) return;
      event.preventDefault();
      event.stopPropagation();
      returning = true;
      button.focus({ preventScroll: true });
      returning = false;
      control.hide();
    });
  }
  button.addEventListener('focus', () => {
    if (!returning && button.matches(':focus-visible')) control.show();
  });
  // The popover may sit far from its button in the HTML: Tab visits it next.
  button.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.shiftKey || !open()) return;
    const first = focusables()[0];
    if (!first) return;
    event.preventDefault();
    first.focus();
  });
  content.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const items = focusables();
    const from = items.indexOf(document.activeElement);
    if (event.shiftKey && from <= 0) {
      event.preventDefault();
      button.focus({ preventScroll: true });
    } else if (!event.shiftKey && from === items.length - 1) {
      // Let the browser carry on from the button.
      returning = true;
      button.focus({ preventScroll: true });
      returning = false;
      control.hide();
    }
  });
  content.addEventListener('toggle', () => { if (open()) anchored = place(control); }, true);
  controls.add(control);
  return control;
}

document.addEventListener('pointerdown', event => {
  if (current && !current.button.contains(event.target) && !current.content.contains(event.target)) current.hide();
});
document.addEventListener('scroll', event => {
  if (current && !current.content.contains(event.target) && current.moved()) current.hide();
}, { capture: true, passive: true });
window.addEventListener('resize', () => current?.hide());

function nameButtons(event) {
  const language = event?.detail?.language || document.documentElement.lang || 'en';
  const translated = label => window.DiveAtlasSiteDetailI18n?.translate(label, language) || label;
  document.querySelectorAll('.info-button[data-info-name]').forEach(button => {
    button.setAttribute('aria-label', translated(button.dataset.infoName));
    const content = document.getElementById(button.getAttribute('aria-controls'));
    content?.setAttribute('aria-label', translated(button.dataset.infoName));
  });
}

// The button is placed out of flow, so the heading keeps its own box: centred
// on the heading's last line of text, or beside a disclosure's summary.
const ROOM = 30;
function beside(button, label, lines) {
  const set = () => {
    const parent = button.offsetParent;
    if (!parent) return;
    const measure = () => {
      if (!lines) return label.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      return [...range.getClientRects()].filter(rect => rect.width).pop();
    };
    if (lines) label.style.paddingInlineEnd = '';
    let line = measure();
    if (!line) return;
    // A line that fills its row wraps sooner to leave room for the button.
    const around = button.parentElement;
    const edge = around.getBoundingClientRect().right - parseFloat(getComputedStyle(around).paddingRight);
    if (lines && line.right + ROOM > edge) {
      label.style.paddingInlineEnd = `${ROOM}px`;
      line = measure();
    }
    const origin = parent.getBoundingClientRect();
    button.style.left = `${line.right - origin.left - parent.clientLeft + 6}px`;
    button.style.top = `${line.top + line.height / 2 - origin.top - parent.clientTop - button.offsetHeight / 2}px`;
  };
  // Spacing added around a heading changes only one of the two boxes: the
  // border box where the height is free, the content box where it is stretched.
  if ('ResizeObserver' in window) {
    for (const box of ['border-box', 'content-box']) {
      const observer = new ResizeObserver(set);
      for (const node of [label, button.parentElement, button.closest('section')]) observer.observe(node, { box });
    }
  }
  const changes = new MutationObserver(set);
  changes.observe(label, { childList:true, characterData:true, subtree:true });
  // Something put above the heading moves it even where no box changes size.
  changes.observe(button.parentElement, { childList:true });
  document.fonts?.ready.then(set);
  set();
}

function enhance(content) {
  if (content.classList.contains('info-popover')) return;
  const section = content.closest('section');
  const anchor = section?.querySelector(content.dataset.infoAfter || 'h2');
  if (!anchor) return;
  const button = createButton();
  button.dataset.infoName = content.dataset.info;
  button.setAttribute('data-i18n-ignore', '');
  anchor.after(button);
  const summary = content.dataset.infoBeside && section.querySelector(content.dataset.infoBeside);
  beside(button, summary || anchor, !summary);
  attachInfoPopover(button, content);
  nameButtons();
}

let watching = null;
/** Give every marked note on the page its button, including ones added later. */
export function watchInfoNotes() {
  watching ||= styles.then(loaded => { if (loaded) watch(); return loaded; });
  return watching;
}

function watch() {
  const scan = () => document.querySelectorAll('main [data-info]:not(.info-popover)').forEach(enhance);
  new MutationObserver(() => {
    if (current && !current.content.isConnected) current = null;
    scan();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('diveatlas:language-change', nameButtons);
  new MutationObserver(() => nameButtons()).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  scan();
}
