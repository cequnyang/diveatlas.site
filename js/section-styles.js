// Sections built in the browser wait for their stylesheet, so they never show
// unstyled. Resolves false when it fails or takes too long.
const TIMEOUT_MS = 10000;
const requests = new Map();

export function loadStylesheet(href) {
  if (!requests.has(href)) {
    requests.set(href, new Promise(resolve => {
      const path = href.split('?')[0];
      let link = [...document.querySelectorAll('link[rel="stylesheet"]')]
        .find(node => new URL(node.href, location.href).pathname === path);
      if (link?.sheet) { resolve(true); return; }
      const added = !link;
      if (added) {
        link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
      }
      const done = loaded => { clearTimeout(timer); resolve(loaded); };
      const timer = setTimeout(done, TIMEOUT_MS, false);
      link.addEventListener('load', () => done(true), { once: true });
      link.addEventListener('error', () => done(false), { once: true });
      if (added) document.head.append(link);
    }));
  }
  return requests.get(href);
}
