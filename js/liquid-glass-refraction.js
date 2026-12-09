/* Liquid Glass refraction (prototype).
 *
 * Bends the backdrop near the rounded edge of a few glass surfaces, like light
 * passing through the rim of a thick lens. Each surface gets its own SVG filter,
 * drawn for its size and corner radius. The rim shows the backdrop lightly
 * blurred and displaced along the edge normal; the interior keeps the surface's
 * usual heavy blur, which would otherwise smear the bending away. Only Chromium
 * renders url() filters in backdrop-filter, so other browsers keep the plain
 * blur material.
 *
 * Add ?refract=off to the address to compare against the plain material.
 */
(function () {
  'use strict';

  const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
  if (!brands.some(brand => /Chromium/i.test(brand.brand))) return;
  if (/[?&]refract=off\b/.test(location.search)) return;

  // Surfaces that refract. `pseudo` marks surfaces whose glass is drawn by ::before.
  const TARGETS = [
    { selector: '#bioLegend', pseudo: true },
    { selector: '#mapWelcome' },
    { selector: '#map .leaflet-popup > .leaflet-popup-content-wrapper', pseudo: true },
  ];
  const BEZEL = 18;     // Width of the bending rim, in CSS pixels.
  const SCALE = 48;     // Largest backdrop shift at the very edge is SCALE / 2 pixels.
  const RIM_BLUR = 4;   // Blur on the rim, as an SVG standard deviation.

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const defs = document.createElementNS(SVG_NS, 'svg');
  defs.setAttribute('aria-hidden', 'true');
  defs.setAttribute('width', '0');
  defs.setAttribute('height', '0');
  defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.appendChild(defs);

  const states = new Map();
  let nextId = 0;

  // Red and green encode the x and y shift, 128 meaning none. Inside the rim
  // each pixel samples the backdrop further in along the edge normal, with the
  // shift growing quadratically towards the edge. Blue is how much of the rim
  // layer shows over the blurred interior.
  function displacementMap(width, height, radius) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const image = context.createImageData(width, height);
    const data = image.data;
    const cx = width / 2;
    const cy = height / 2;
    const innerX = cx - radius;
    const innerY = cy - radius;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x + 0.5 - cx;
        const py = y + 0.5 - cy;
        const sx = Math.sign(px) || 1;
        const sy = Math.sign(py) || 1;
        const ax = Math.abs(px) - innerX;
        const ay = Math.abs(py) - innerY;
        let distance;
        let nx = 0;
        let ny = 0;
        if (ax > 0 && ay > 0) {
          const length = Math.hypot(ax, ay);
          distance = radius - length;
          nx = (ax / length) * sx;
          ny = (ay / length) * sy;
        } else if (ax > ay) {
          distance = radius - ax;
          nx = sx;
        } else {
          distance = radius - ay;
          ny = sy;
        }
        const i = (y * width + x) * 4;
        let shift = 0;
        let rim = 0;
        if (distance < BEZEL) {
          const t = 1 - Math.max(distance, 0) / BEZEL;
          shift = t * t;
          rim = t * t * (3 - 2 * t);
        }
        data[i] = Math.round(128 - nx * shift * 127);
        data[i + 1] = Math.round(128 - ny * shift * 127);
        data[i + 2] = Math.round(rim * 255);
        data[i + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }

  function createFilter(id) {
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.id = id;
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('primitiveUnits', 'userSpaceOnUse');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    const image = document.createElementNS(SVG_NS, 'feImage');
    image.setAttribute('x', '0');
    image.setAttribute('y', '0');
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('result', 'map');
    const primitive = (name, attributes) => {
      const node = document.createElementNS(SVG_NS, name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
      filter.appendChild(node);
      return node;
    };
    filter.appendChild(image);
    const body = primitive('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 0, edgeMode: 'duplicate', result: 'body' });
    primitive('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: RIM_BLUR, edgeMode: 'duplicate', result: 'soft' });
    primitive('feDisplacementMap', { in: 'soft', in2: 'map', scale: SCALE, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' });
    primitive('feColorMatrix', { in: 'map', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0', result: 'mask' });
    primitive('feComposite', { in: 'bent', in2: 'mask', operator: 'in', result: 'rim' });
    primitive('feComposite', { in: 'rim', in2: 'body', operator: 'over' });
    defs.appendChild(filter);
    return { filter, image, body };
  }

  // The base filter is read with refraction switched off, so theme changes
  // (which swap --lg-filter) are picked up on the next refresh.
  function refresh(element) {
    const state = states.get(element);
    if (!state) return;
    element.removeAttribute('data-lg-refract');
    const style = getComputedStyle(element, state.pseudo ? '::before' : null);
    const base = style.backdropFilter;
    // The interior blur moves into the SVG filter, under the rim.
    const blur = /blur\(([\d.]+)px\)/.exec(base || '');
    const rest = (base || '').replace(/blur\([^)]*\)\s*/, '').trim();
    const width = Math.round(element.offsetWidth);
    const height = Math.round(element.offsetHeight);
    if (!width || !height || !base || base === 'none') return;
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, width / 2, height / 2);
    const key = `${width}x${height}r${radius}`;
    if (key !== state.key) {
      state.key = key;
      state.filter.setAttribute('width', String(width));
      state.filter.setAttribute('height', String(height));
      state.image.setAttribute('width', String(width));
      state.image.setAttribute('height', String(height));
      state.image.setAttribute('href', displacementMap(width, height, radius));
    }
    state.body.setAttribute('stdDeviation', blur ? String(parseFloat(blur[1])) : '0');
    element.style.setProperty('--lg-refract', `url(#${state.filter.id}) ${rest}`.trim());
    element.toggleAttribute('data-lg-refract-pseudo', Boolean(state.pseudo));
    element.setAttribute('data-lg-refract', '');
  }

  const resizeObserver = new ResizeObserver(entries => {
    for (const entry of entries) refresh(entry.target);
  });

  function scan() {
    for (const [element, state] of states) {
      if (element.isConnected) continue;
      resizeObserver.unobserve(element);
      state.filter.remove();
      states.delete(element);
    }
    for (const target of TARGETS) {
      for (const element of document.querySelectorAll(target.selector)) {
        if (states.has(element)) continue;
        const parts = createFilter(`lg-refract-${nextId++}`);
        states.set(element, { pseudo: target.pseudo, key: '', ...parts });
        resizeObserver.observe(element);
        refresh(element);
      }
    }
  }

  let scanQueued = false;
  new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });

  new MutationObserver(() => {
    for (const element of states.keys()) refresh(element);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  scan();
})();
