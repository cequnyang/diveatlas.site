/* Liquid Glass refraction (prototype).
 *
 * Bends the backdrop near the rounded edge of a few glass surfaces, like light
 * passing through the rim of a thick lens. Each surface gets its own SVG filter,
 * drawn for its size and corner radius. The rim shows the backdrop lightly
 * blurred and displaced along the edge normal; the interior keeps the
 * surface's usual heavy blur, which would otherwise smear the bending away. The
 * surface's tint is redrawn as a background image that thins out over the rim,
 * so the bent backdrop shows there, with a thin rainbow sheen on the outer edge;
 * no text sits that close to the edge. A static image costs far less per frame
 * than painting the tint inside the filter. Only Chromium
 * renders url() filters in backdrop-filter, so other browsers keep the plain
 * blur material.
 *
 * Off by default: index.html requests this script only when the address has
 * ?refract=on (a developer comparison flag, not shown in any UI). Combine it
 * with the sub-modes, for example ?refract=on&refract=noprism to drop the
 * rainbow sheen on the edge, or ?refract=on&refract=dispersion to also split
 * the bent backdrop into colour fringes (also noadapt, nogrow, nolens,
 * nodispersion, rainbow). ?refract=off stays a no-op.
 */
(function () {
  'use strict';

  // The map replaces its address with a clean one soon after loading, so
  // index.html hands over the query it saw when it decided to load this script.
  const SEARCH = (document.currentScript && document.currentScript.dataset.search) || location.search;

  const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
  if (!brands.some(brand => /Chromium/i.test(brand.brand))) return;
  if (/[?&]refract=off\b/.test(SEARCH)) return;

  // Surfaces that refract. `pseudo` marks surfaces whose glass is drawn by
  // ::before; without it, the script looks for the glass on the element first,
  // then on ::before. `bezel` fixes the rim width, which otherwise scales with
  // the surface (see rimWidth).
  const TARGETS = [
    // The Layers panel's white inset highlights cover its outermost pixel, so its
    // sheen starts one pixel in, runs narrower and is drawn stronger. Its rim is
    // narrower too, as a wide one reads as a band on the long panel.
    { selector: '#bioLegend', pseudo: true, bezel: 2.2, sheen: { inset: 1, width: 1.6, boost: 1.4 } },
    { selector: '#mapWelcome' },
    { selector: '#map .leaflet-popup > .leaflet-popup-content-wrapper', pseudo: true, shape: popupShape },
    // The other floating controls, menus, popovers, tooltips and dialogs on the
    // map that use the glass material in liquid-glass.css. The search box is
    // left out: it sits on the opaque header, so there is nothing to bend. So
    // are the map's hover tooltips: their arrow is a separate plain glass
    // layer, and a bent rim would thin the body's tint where it meets it.
    {
      selector: [
        '.map-zoom-buttons', '.map-current-location', '.map-view-legend', '.map-view-legend-collapsed-button',
        '.dive-filter-options', '#diveSearchResults', '#topMenuDropdown', '#languageDropdown',
        '.bio-legend-overflow-menu', '.dive-layer-filter-menu', '.tutorial-language-dropdown',
        '#savedTripsMenu', '.saved-trips-feedback', '.toast', '.glass-surface',
        '.share-dialog', '#siteSuggestionDialog', '.site-suggestion-dialog', '.contact-dialog', '.about-info-dialog',
        '.temperature-scroll-wheel', '.temperature-info-popover', '.dive-conditions-info-popover',
        '.dive-experience-info-popover', '.site-photo-upload-policy-popover', '.dive-location-coordinate-tooltip',
        '.dive-popup-sources__tooltip', '.dive-conditions-sources-tooltip', '.dive-conditions-reef-sources-tooltip',
        '.dive-experience-month-inspection-tooltip', '.monthly-conditions-tooltip', '.month-chart-tooltip',
        '.top-menu-about-tooltip', '.dive-photo-preview',
      ].join(', '),
    },
  ];

  // How much colour a surface's edge sheen carries, from 0 to 1. As with
  // Apple's Liquid Glass, every surface gets a near-white specular highlight
  // that gathers where the edge faces the light. With ?refract=rainbow, panels
  // instead carry a spectral sheen, fading in from a 48px shorter side to full
  // at 168px.
  const RAINBOW = /[?&]refract=rainbow/.test(SEARCH);
  function prismOf(width, height) {
    return RAINBOW ? Math.min(1, Math.max(0, (Math.min(width, height) - 48) / 120)) : 0;
  }

  // Rim width for a surface: the default, or about a tenth of a small
  // surface's shorter side, so buttons and tooltips get a finer rim; then
  // widened by RIM_WIDEN, so the band where dispersion splits the colours
  // reads more broadly. The bend grows with the width (see refresh), keeping
  // its slope, so the fringes spread across the wider band.
  const RIM_WIDEN = 1.3;
  function rimWidth(state, width, height) {
    return RIM_WIDEN * (state.bezel || Math.max(1.5, Math.min(BEZEL, Math.min(width, height) / 10)));
  }

  // The map popup's glass layer reaches 10px above and 12px below the popup;
  // liquid-glass.css masks it to a body with 14px corners (6px when its
  // pointer sits near a corner, diveatlas-popup-tight-corners) plus a pointer at the
  // bottom, or at the top when the popup opens below its anchor. The pointer
  // paths here must match the masks there. The sheen follows the whole outline,
  // so it runs on round the pointer; the rim fades out where the pointer joins,
  // as its light blur would show the map pin under the tip sharply.
  const POINTER_DOWN = { width: 24, height: 12, path: 'M0 0H24L13.4 10.6Q12 12 10.6 10.6Z' };
  const POINTER_UP = { width: 20, height: 10, path: 'M0 10L8.8 1.2Q10 0 11.2 1.2L20 10Z' };
  function popupShape(element, width, height) {
    const popup = element.closest('.leaflet-popup');
    const below = popup.classList.contains('diveatlas-popup-below');
    const offset = parseFloat(getComputedStyle(popup).getPropertyValue('--diveatlas-popup-arrow-offset-x')) || 0;
    const pointer = below ? POINTER_UP : POINTER_DOWN;
    return {
      top: 10, right: 0, bottom: 12, left: 0,
      radius: popup.classList.contains('diveatlas-popup-tight-corners') ? 6 : 14,
      pointer: {
        path: pointer.path,
        x: width / 2 + offset - pointer.width / 2,
        width: pointer.width,
        side: below ? -1 : 1,
        y: below ? 0 : height - pointer.height,
      },
    };
  }
  const BEZEL = 4;      // Default width of the bending rim, in CSS pixels.
  const SCALE = 10;     // Largest backdrop shift at the very edge is SCALE / 2 pixels,
                        // for the default rim; narrower rims shift less in proportion.
  // Dispersion: red bends this much less than green and blue this much more, so
  // edges in the backdrop split into fringes across the rim. Its three
  // displacement passes cost about 8ms more per frame while the backdrop moves,
  // so each surface carries a plain filter and a dispersive one, and uses the
  // dispersive one only while the map is still (see the motion watch below).
  // ?refract=dispersion keeps it on while the map moves; ?refract=nodispersion
  // turns it off.
  // 0.9: red bends a tenth as far as green, blue nearly twice as far, so the
  // red-blue gap is 1.8 times the shift, wide enough to read on a narrow rim.
  const DISPERSION = /[?&]refract=nodispersion/.test(SEARCH) ? 0 : 0.9;
  const DISPERSION_IN_MOTION = /[?&]refract=dispersion/.test(SEARCH);
  const STILL_MS = 300;   // The map counts as still once it has not moved for this long.
  const RIM_BLUR = 1;   // Blur on the rim, as an SVG standard deviation.
  const RIM_CLEAR = 0.7; // Share of the tint removed at the very edge.
  const SHEEN_WIDTH = 2.5; // Width of the iridescent highlight on the edge, in CSS pixels.
  const SHEEN = 0.7;    // Strength of that highlight where the light catches it.
  // A pale sheen vanishes against a light tint, so light surfaces get a
  // stronger, deeper one.
  const LIGHT_SHEEN = 0.95;
  const PRISM = !/[?&]refract=noprism/.test(SEARCH);

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const defs = document.createElementNS(SVG_NS, 'svg');
  defs.setAttribute('aria-hidden', 'true');
  defs.setAttribute('width', '0');
  defs.setAttribute('height', '0');
  defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  document.body.appendChild(defs);

  const states = new Map();
  const lenses = new Map();   // Unit toggle controls with a clear lens thumb (end of file).
  let nextId = 0;

  // Distance from each pixel centre inward to the glass outline, with the
  // outward edge normal. A plain rounded rectangle is measured exactly; a shape
  // with a pointer is drawn to a canvas and measured with a Euclidean distance
  // transform, so the rim follows every curve of the outline.
  function outlineField(width, height, shape) {
    const { top, right, bottom, left } = shape;
    const count = width * height;
    const distances = new Float32Array(count);
    const normalsX = new Float32Array(count);
    const normalsY = new Float32Array(count);
    const cx = (left + width - right) / 2;
    const cy = (top + height - bottom) / 2;
    const radius = Math.min(shape.radius, cx - left, cy - top);
    if (!shape.pointer) {
      const innerX = cx - left - radius;
      const innerY = cy - top - radius;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = y * width + x;
          const px = x + 0.5 - cx;
          const py = y + 0.5 - cy;
          const sx = Math.sign(px) || 1;
          const sy = Math.sign(py) || 1;
          const ax = Math.abs(px) - innerX;
          const ay = Math.abs(py) - innerY;
          if (ax > 0 && ay > 0) {
            const length = Math.hypot(ax, ay);
            distances[p] = radius - length;
            normalsX[p] = (ax / length) * sx;
            normalsY[p] = (ay / length) * sy;
          } else if (ax > ay) {
            distances[p] = radius - ax;
            normalsX[p] = sx;
          } else {
            distances[p] = radius - ay;
            normalsY[p] = sy;
          }
        }
      }
      return { distances, normalsX, normalsY, cx, cy };
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.beginPath();
    context.roundRect(left, top, width - left - right, height - top - bottom, radius);
    context.fill();
    context.translate(shape.pointer.x, shape.pointer.y);
    context.fill(new Path2D(shape.pointer.path));
    const alpha = context.getImageData(0, 0, width, height).data;
    // Squared distance to the nearest outside pixel, by Felzenszwalb and
    // Huttenlocher's two-pass transform; the box beyond the canvas is outside.
    const INF = 1e12;
    const squared = new Float64Array(count);
    for (let p = 0; p < count; p++) squared[p] = alpha[p * 4 + 3] >= 128 ? INF : 0;
    const size = Math.max(width, height) + 2;
    const f = new Float64Array(size);
    const d = new Float64Array(size);
    const v = new Int32Array(size);
    const z = new Float64Array(size + 1);
    const pass = (n, read, write) => {
      // Pad with an outside sample at each end, so the canvas edge counts as outline.
      f[0] = 0;
      for (let q = 0; q < n; q++) f[q + 1] = read(q);
      f[n + 1] = 0;
      const m = n + 2;
      let k = 0;
      v[0] = 0;
      z[0] = -Infinity;
      z[1] = Infinity;
      for (let q = 1; q < m; q++) {
        let sv;
        do {
          const r = v[k];
          sv = ((f[q] + q * q) - (f[r] + r * r)) / (2 * q - 2 * r);
        } while (sv <= z[k] && --k >= 0);
        k++;
        v[k] = q;
        z[k] = sv;
        z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < m; q++) {
        while (z[k + 1] < q) k++;
        d[q] = (q - v[k]) ** 2 + f[v[k]];
      }
      for (let q = 0; q < n; q++) write(q, d[q + 1]);
    };
    for (let x = 0; x < width; x++) pass(height, y => squared[y * width + x], (y, value) => { squared[y * width + x] = value; });
    for (let y = 0; y < height; y++) pass(width, x => squared[y * width + x], (x, value) => { squared[y * width + x] = value; });
    for (let p = 0; p < count; p++) distances[p] = squared[p] ? Math.sqrt(squared[p]) - 0.5 : -0.5;
    // The normal points down the distance gradient, out of the glass.
    const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? -0.5 : distances[y * width + x]);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const gx = at(x + 1, y) - at(x - 1, y);
        const gy = at(x, y + 1) - at(x, y - 1);
        const length = Math.hypot(gx, gy) || 1;
        normalsX[y * width + x] = -gx / length;
        normalsY[y * width + x] = -gy / length;
      }
    }
    return { distances, normalsX, normalsY, cx, cy };
  }

  // Red and green encode the x and y shift, 128 meaning none. Inside the rim
  // each pixel samples the backdrop further in along the edge normal, with the
  // shift growing quadratically towards the edge. Blue is how much of the rim
  // layer shows over the blurred interior; it is also kept for the tint.
  function displacementMap(width, height, shape, bezel, { inset = 0, width: sheenWidth = SHEEN_WIDTH } = {}) {
    const { distances, normalsX, normalsY, cx, cy } = outlineField(width, height, shape);
    const prism = prismOf(width, height);
    const rims = new Float32Array(width * height);
    const sheens = new Float32Array(width * height);
    const hues = new Float32Array(width * height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const image = context.createImageData(width, height);
    const data = image.data;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const i = p * 4;
        const distance = distances[p];
        const nx = normalsX[p];
        const ny = normalsY[p];
        // Outside the outline the glass is masked away; leave it plain. The
        // pointer is too small to bend: a rim would thin its tint to a hollow V.
        // It keeps the sheen, so the edge colour runs on round it.
        const inside = distance >= 0 ? 1 : 0;
        const inPointer = y + 0.5 < shape.top || y + 0.5 > height - shape.bottom;
        let shift = 0;
        let rim = 0;
        let join = 1;
        const pointer = shape.pointer;
        if (pointer && Math.sign(ny) === pointer.side) {
          const reach = Math.abs(x + 0.5 - (pointer.x + pointer.width / 2)) - pointer.width / 2;
          join = Math.min(1, Math.max(0, (reach + 2) / 8));
        }
        if (inside && !inPointer && distance < bezel) {
          const t = 1 - distance / bezel;
          shift = t * t * join;
          rim = t * t * (3 - 2 * t) * join;
        }
        data[i] = Math.round(128 - nx * shift * 127);
        data[i + 1] = Math.round(128 - ny * shift * 127);
        data[i + 2] = Math.round(rim * 255);
        data[i + 3] = 255;
        rims[p] = rim;
        if (inside && distance < inset + sheenWidth) {
          // Brightest where the edge faces the light (top left) or away from it;
          // on small controls the highlight gathers there almost entirely.
          const facing = Math.abs(nx + ny) * Math.SQRT1_2;
          const edge = 1 - Math.abs(distance - inset) / sheenWidth;
          const floor = 0.05 + 0.25 * prism;
          sheens[p] = Math.max(0, edge) ** 2 * (floor + (1 - floor) * facing ** (2 - prism));
          // The hue sweeps once around the surface, so each side drifts through
          // about a quarter of the spectrum rather than holding one colour.
          const px = x + 0.5 - cx;
          const py = y + 0.5 - cy;
          hues[p] = (((Math.atan2(py / height, px / width) * 180) / Math.PI) % 360 + 360) % 360;
        }
      }
    }
    context.putImageData(image, 0, 0);
    return { canvas, rims, sheens, hues };
  }

  // A colour for a hue in degrees at a lightness and saturation from 0 to 1, as 0-255 RGB.
  function hueColor(hue, lightness, saturation) {
    const k = n => (n + hue / 30) % 12;
    const amount = Math.min(lightness, 1 - lightness) * saturation;
    const f = n => lightness - amount * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }

  // The surface's tint colour, with its opacity cut back over the rim, and a
  // thin sheen along the outer edge: on panels a spectrum whose colour shifts
  // along it, the way a lens rim splits light; on small controls near white.
  function tintImage(width, height, { rims, sheens, hues }, [r, g, b, a], boost = 1) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const image = context.createImageData(width, height);
    const data = image.data;
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 150;
    // Small controls: a weaker, near-white highlight (see prismOf).
    const prism = prismOf(width, height);
    const strength = (light ? LIGHT_SHEEN : SHEEN) * boost * (0.65 + 0.35 * prism);
    const lightness = (light ? 0.5 : 0.62) + (light ? 0.4 : 0.28) * (1 - prism);
    const saturation = 0.12 + 0.88 * prism;
    for (let p = 0; p < rims.length; p++) {
      const i = p * 4;
      const base = (a / 255) * (1 - RIM_CLEAR * rims[p]);
      const sheen = PRISM ? Math.min(1, strength * sheens[p]) : 0;
      if (!sheen) {
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = Math.round(base * 255);
        continue;
      }
      // The sheen is laid over the thinned tint, as one colour.
      const [hr, hg, hb] = hueColor(hues[p], lightness, saturation);
      const alpha = sheen + base * (1 - sheen);
      data[i] = Math.round((hr * sheen + r * base * (1 - sheen)) / alpha);
      data[i + 1] = Math.round((hg * sheen + g * base * (1 - sheen)) / alpha);
      data[i + 2] = Math.round((hb * sheen + b * base * (1 - sheen)) / alpha);
      data[i + 3] = Math.round(alpha * 255);
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  // Join the red, green and blue copies a dispersive filter bent separately
  // (r-only, g-only, b-only, each made opaque) into one image, then give it
  // the green copy's alpha once. Adding copies that kept their own alpha would
  // add the alphas too, darkening anything bent over a translucent backdrop.
  function joinChannels(primitive, result) {
    primitive('feComposite', { in: 'r-only', in2: 'g-only', operator: 'arithmetic', k2: 1, k3: 1, result: 'rg' });
    primitive('feComposite', { in: 'rg', in2: 'b-only', operator: 'arithmetic', k2: 1, k3: 1, result: 'rgb' });
    primitive('feComposite', { in: 'rgb', in2: 'g-bent', operator: 'in', ...(result ? { result } : {}) });
  }

  function createFilter(id, dispersion) {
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
    image.setAttribute('href', blankImage());
    const primitive = (name, attributes) => {
      const node = document.createElementNS(SVG_NS, name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
      filter.appendChild(node);
      return node;
    };
    filter.appendChild(image);
    const body = primitive('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 0, edgeMode: 'duplicate', result: 'body' });
    primitive('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: RIM_BLUR, edgeMode: 'duplicate', result: 'soft' });
    // Each colour channel bends by a different amount, like a prism, so edges
    // in the backdrop split into red and blue fringes across the rim.
    const channels = [['r', 1 - dispersion, '1 0 0 0 0'], ['g', 1, '0 1 0 0 0'], ['b', 1 + dispersion, '0 0 1 0 0']];
    // Each displacement keeps its channel factor; refresh sets the scale.
    const bends = [];
    const bend = (factor, result) => {
      const node = primitive('feDisplacementMap', { in: 'soft', in2: 'map', scale: 0, xChannelSelector: 'R', yChannelSelector: 'G', result });
      bends.push([node, factor]);
    };
    if (!dispersion) bend(1, 'bent');
    else for (const [name, factor, row] of channels) {
      bend(factor, `${name}-bent`);
      const rows = ['0 0 0 0 0', '0 0 0 0 0', '0 0 0 0 0'];
      rows['rgb'.indexOf(name)] = row;
      primitive('feColorMatrix', { in: `${name}-bent`, type: 'matrix', values: `${rows.join('  ')}  0 0 0 0 1`, result: `${name}-only` });
    }
    // See joinChannels.
    if (dispersion) joinChannels(primitive, 'bent');
    primitive('feColorMatrix', { in: 'map', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0', result: 'mask' });
    primitive('feComposite', { in: 'bent', in2: 'mask', operator: 'in', result: 'rim' });
    primitive('feComposite', { in: 'rim', in2: 'body', operator: 'over' });
    defs.appendChild(filter);
    return { filter, image, body, bends };
  }

  // Resolves any CSS colour, including color(srgb ...), to 0-255 RGBA bytes.
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function rgba(color) {
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = 'transparent';
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    return probe.getImageData(0, 0, 1, 1).data;
  }

  function settledBackground(element, pseudo, style) {
    const running = element.getAnimations({ subtree: Boolean(pseudo) }).find(animation =>
      animation.transitionProperty === 'background-color'
      && (animation.effect?.pseudoElement || null) === (pseudo ? '::before' : null));
    const frames = running?.effect?.getKeyframes() || [];
    return frames.at(-1)?.backgroundColor || style.backgroundColor;
  }

  // Border-box size of a pseudo-element, from its computed style.
  // A canvas as a blob: URL, made synchronously. Blob URLs keep large base64
  // strings out of the custom properties that carry the images, and unlike
  // data: URLs they appear in resource timing under a real URL. Pass the URL
  // a new image replaces so it is released.
  function pngUrl(canvas, previous) {
    const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (previous && previous !== blankHref) URL.revokeObjectURL(previous);
    return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  }

  // Every feImage starts on this blank image until its surface is sized: an
  // feImage with no href makes the browser record a load with an empty URL,
  // which breaks code that reads resource timing names as URLs.
  let blankHref = '';
  function blankImage() {
    if (!blankHref) {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      blankHref = pngUrl(canvas);
    }
    return blankHref;
  }

  function pseudoSize(style) {
    const sum = names => names.reduce((total, name) => total + (parseFloat(style[name]) || 0), 0);
    const extra = style.boxSizing === 'border-box' ? [0, 0] : [
      sum(['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']),
      sum(['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth']),
    ];
    return [Math.round(parseFloat(style.width) + extra[0]), Math.round(parseFloat(style.height) + extra[1])];
  }

  // The base filter and tint are read with refraction switched off, so theme
  // changes (which swap --lg-filter and the tint) are picked up on refresh.
  // Surfaces refresh in batches, every read before any write: a style read
  // after a write makes the browser recompute styles, and refreshing surfaces
  // one at a time did that four times per surface, about 1.3 s of the
  // script's start on a phone.
  function refreshAll(elements) {
    const pending = [];
    for (const element of new Set(elements)) {
      if (!states.has(element)) continue;
      element.removeAttribute('data-lg-refract');
      pending.push(element);
    }
    for (const read of pending.map(measure)) if (read) draw(read);
  }

  // Reads only: what draw needs, from the surface's styles with refraction off.
  function measure(element) {
    const state = states.get(element);
    if (state.findGlass) {
      const own = getComputedStyle(element).backdropFilter;
      state.pseudo = (!own || own === 'none') && getComputedStyle(element, '::before').backdropFilter !== 'none';
    }
    const style = getComputedStyle(element, state.pseudo ? '::before' : null);
    const base = style.backdropFilter;
    // The interior blur moves into the SVG filter, under the rim.
    const blur = /blur\(([\d.]+)px\)/.exec(base || '');
    const rest = (base || '').replace(/blur\([^)]*\)\s*/, '').trim();
    // A ::before glass layer can reach past its element (the map popup's
    // extends over the tip), so its own box sizes the filter and images.
    const [width, height] = state.pseudo ? pseudoSize(style) : [element.offsetWidth, element.offsetHeight].map(Math.round);
    if (!width || !height || !base || base === 'none') return null;
    const shape = state.shape ? state.shape(element, width, height) : {
      top: 0, right: 0, bottom: 0, left: 0, radius: parseFloat(style.borderTopLeftRadius) || 0,
    };
    // A surface that transitions its background colour (the map welcome
    // panel) is still fading from the transparent refracted state when it is
    // read here, so a running transition gives its end colour, not the colour
    // part way.
    return {
      element, state, width, height, shape, blur, rest,
      background: settledBackground(element, state.pseudo, style),
      image: style.backgroundImage, size: style.backgroundSize,
      repeat: style.backgroundRepeat, origin: style.backgroundOrigin,
    };
  }

  // Writes only, from what measure read.
  function draw({ element, state, width, height, shape, blur, rest, background, image, size, repeat, origin }) {
    const bezel = rimWidth(state, width, height);
    const key = `${width}x${height}|${bezel}|${JSON.stringify(shape)}`;
    if (key !== state.key) {
      state.key = key;
      for (const parts of filtersOf(state)) {
        for (const node of [parts.filter, parts.image]) {
          node.setAttribute('width', String(width));
          node.setAttribute('height', String(height));
        }
      }
      const map = displacementMap(width, height, shape, bezel, state.sheen);
      for (const parts of filtersOf(state)) {
        for (const [node, factor] of parts.bends) node.setAttribute('scale', String((SCALE * bezel * factor) / BEZEL));
      }
      map.href = pngUrl(map.canvas, state.map && state.map.href);
      delete map.canvas;
      for (const parts of filtersOf(state)) parts.image.setAttribute('href', map.href);
      state.map = map;
      state.tintKey = '';
    }
    for (const parts of filtersOf(state)) parts.body.setAttribute('stdDeviation', blur ? String(parseFloat(blur[1])) : '0');
    state.rest = rest;
    pointFilter(element, state);
    // The tint image goes under the surface's own background images.
    const tint = rgba(background);
    state.tint = tint;
    state.light = 0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2] > 150;
    // Keep the backdrop adaptation's fill in the surface's tint colour.
    if (state.adapt) setAdapt(element, state, state.adapt.fill, state.adapt.brightness);
    const tintKey = `${key}|${tint.join(',')}`;
    if (tintKey !== state.tintKey) {
      state.tintKey = tintKey;
      state.tintHref = pngUrl(tintImage(width, height, state.map, tint, state.sheen && state.sheen.boost), state.tintHref);
      state.tintUrl = `url("${state.tintHref}")`;
    }
    const layers = (value, extra) => (image === 'none' ? extra : `${value}, ${extra}`);
    // The backdrop adaptation's fill (see adaptation) lies over the tint.
    const fill = 'linear-gradient(var(--lg-adapt-fill, transparent), var(--lg-adapt-fill, transparent))';
    element.style.setProperty('--lg-refract-image', layers(image, `${fill}, ${state.tintUrl}`));
    element.style.setProperty('--lg-refract-size', layers(size, '100% 100%, 100% 100%'));
    element.style.setProperty('--lg-refract-repeat', layers(repeat, 'no-repeat, no-repeat'));
    element.style.setProperty('--lg-refract-origin', layers(origin, 'border-box, border-box'));
    element.toggleAttribute('data-lg-refract-pseudo', Boolean(state.pseudo));
    element.setAttribute('data-lg-refract', '');
  }

  // Observes refracting surfaces and the lens controls further down.
  const resizeObserver = new ResizeObserver(entries => {
    const surfaces = [];
    for (const entry of entries) {
      if (lenses.has(entry.target)) refreshLens(entry.target);
      else surfaces.push(entry.target);
    }
    refreshAll(surfaces);
  });

  // The popup moves its pointer (and may flip it below) by changing the popup
  // element's style and class after opening; redraw the glass inside it then.
  const shapeObserver = new MutationObserver(records => {
    refreshAll(records.map(record => record.target.querySelector(':scope > .leaflet-popup-content-wrapper')).filter(Boolean));
  });

  // A surface's filters: the plain one, and the dispersive one if any.
  function filtersOf(state) {
    return state.prism ? [state, state.prism] : [state];
  }

  // Point a surface at its dispersive filter while the map is still, and at its
  // plain one while it moves.
  function pointFilter(element, state) {
    const parts = state.prism && (mapStill || DISPERSION_IN_MOTION) ? state.prism : state;
    element.style.setProperty('--lg-refract', `url(#${parts.filter.id}) ${state.rest}`.trim());
  }

  // Motion watch: Leaflet moves the map pane while panning, and marks the map
  // while dragging or zooming. Any of these makes the map move; it is still
  // again once none has happened for STILL_MS.
  let mapStill = true;
  let stillTimer = 0;
  function setStill(still) {
    if (still === mapStill) return;
    mapStill = still;
    for (const [element, state] of states) if (state.rest !== undefined) pointFilter(element, state);
  }
  function mapMoved() {
    setStill(false);
    clearTimeout(stillTimer);
    stillTimer = setTimeout(function settle() {
      const mapElement = document.getElementById('map');
      if (mapElement && (mapElement.matches('.leaflet-dragging, .leaflet-zoom-anim') || mapElement.querySelector('.leaflet-zoom-anim'))) {
        stillTimer = setTimeout(settle, STILL_MS);
        return;
      }
      setStill(true);
    }, STILL_MS);
  }
  function watchMotion() {
    const mapElement = document.getElementById('map');
    const pane = mapElement && mapElement.querySelector('.leaflet-map-pane');
    if (!pane) return false;
    new MutationObserver(mapMoved).observe(pane, { attributes: true, attributeFilter: ['style', 'class'] });
    new MutationObserver(mapMoved).observe(mapElement, { attributes: true, attributeFilter: ['class'] });
    mapElement.addEventListener('wheel', mapMoved, { passive: true });
    return true;
  }
  if (DISPERSION && !DISPERSION_IN_MOTION && !watchMotion()) {
    // The map is created after this script runs on some pages; watch once it is.
    const waitForMap = new MutationObserver(() => {
      if (watchMotion()) waitForMap.disconnect();
    });
    waitForMap.observe(document.body, { childList: true, subtree: true });
  }

  function scan() {
    for (const [element, state] of states) {
      if (element.isConnected) continue;
      resizeObserver.unobserve(element);
      for (const parts of filtersOf(state)) parts.filter.remove();
      for (const href of [state.map && state.map.href, state.tintHref]) if (href) URL.revokeObjectURL(href);
      states.delete(element);
    }
    const added = [];
    for (const target of TARGETS) {
      for (const element of document.querySelectorAll(target.selector)) {
        if (states.has(element)) continue;
        const id = `lg-refract-${nextId++}`;
        states.set(element, {
          pseudo: target.pseudo, findGlass: target.pseudo === undefined, bezel: target.bezel,
          sheen: target.sheen, shape: target.shape, key: '', ...createFilter(id, 0),
          prism: DISPERSION ? createFilter(`${id}-prism`, DISPERSION) : null,
        });
        if (target.shape) shapeObserver.observe(element.closest('.leaflet-popup'), { attributes: true, attributeFilter: ['style', 'class'] });
        resizeObserver.observe(element);
        added.push(element);
      }
    }
    refreshAll(added);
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
    refreshAll([...states.keys()]);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  scan();

  // Backdrop adaptation: like Apple's Liquid Glass, each surface responds to
  // what lies under it so its text stays legible. A surface's text keeps its
  // theme, so the glass does not flip between light and dark; instead, over a
  // backdrop darker than light glass expects (or brighter than dark glass
  // expects) it lays more of its own tint over the backdrop and brightens (or
  // dims) what shows through. The map's canvases are composited at 1/8 scale
  // every SAMPLE_MS while the map is still, and each surface eases to the
  // average brightness under it. ?refract=noadapt turns this off.
  const ADAPT = !/[?&]refract=noadapt/.test(SEARCH);
  const SAMPLE_MS = 500;
  const RESAMPLE_MS = 3000;     // Sample this often even when nothing seems to change.
  const SAMPLE_SCALE = 1 / 8;
  const ADAPT_MS = 300;
  const ADAPT_STEP = 0.03;      // Ignore smaller changes in backdrop brightness.
  const LIGHT_EXPECTS = 0.75;   // Light glass needs no help over a backdrop this bright...
  const LIGHT_DARKEST = 0.15;   // ...and its most here.
  const DARK_EXPECTS = 0.3;     // Dark glass needs no help over a backdrop this dark...
  const DARK_BRIGHTEST = 0.8;   // ...and its most here.
  const sampler = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const tainted = new WeakSet();   // Map layers the page may not read back.
  const clamp01 = value => Math.min(1, Math.max(0, value));

  // How much a surface's glass compensates for its backdrop, from 0 to 1, and
  // the fill and brightness that follow. A fill of the surface's own tint over
  // its tint image raises the tint's opacity; 0.5 takes light glass's 74% to
  // 87% and dark glass's 70% to 85%.
  function adaptation(light, luminance) {
    const need = light
      ? clamp01((LIGHT_EXPECTS - luminance) / (LIGHT_EXPECTS - LIGHT_DARKEST))
      : clamp01((luminance - DARK_EXPECTS) / (DARK_BRIGHTEST - DARK_EXPECTS));
    return { fill: 0.5 * need, brightness: light ? 1 + 0.35 * need : 1 - 0.3 * need };
  }

  // The map's layers drawn into the sampler, in the map's coordinates.
  function drawMap(mapElement, bounds) {
    const width = Math.max(1, Math.round(bounds.width * SAMPLE_SCALE));
    const height = Math.max(1, Math.round(bounds.height * SAMPLE_SCALE));
    if (sampler.canvas.width !== width || sampler.canvas.height !== height) {
      sampler.canvas.width = width;
      sampler.canvas.height = height;
    }
    sampler.globalAlpha = 1;
    sampler.fillStyle = getComputedStyle(mapElement).backgroundColor;
    sampler.fillRect(0, 0, width, height);
    const layers = [...mapElement.querySelectorAll('.leaflet-pane canvas, .leaflet-pane img.leaflet-tile-loaded')]
      .filter(layer => !tainted.has(layer) && !layer.closest('.leaflet-popup-pane, .leaflet-tooltip-pane'))
      .map((layer, order) => {
        const pane = layer.closest('.leaflet-pane');
        return { layer, order, z: parseFloat(getComputedStyle(pane).zIndex) || 0 };
      })
      .sort((a, b) => a.z - b.z || a.order - b.order);
    for (const { layer } of layers) {
      const box = layer.getBoundingClientRect();
      if (!box.width || !box.height || box.right < bounds.left || box.left > bounds.right
        || box.bottom < bounds.top || box.top > bounds.bottom) continue;
      let opacity = 1;
      for (let node = layer; node && node !== mapElement; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.visibility === 'hidden' || style.display === 'none') opacity = 0;
        opacity *= parseFloat(style.opacity);
      }
      if (!opacity) continue;
      sampler.globalAlpha = opacity;
      sampler.drawImage(layer, (box.left - bounds.left) * SAMPLE_SCALE, (box.top - bounds.top) * SAMPLE_SCALE,
        box.width * SAMPLE_SCALE, box.height * SAMPLE_SCALE);
    }
    return layers;
  }

  // Mark the layers the page may not read back, so later samples skip them.
  function findTainted(layers) {
    const test = document.createElement('canvas').getContext('2d');
    for (const { layer } of layers) {
      test.clearRect(0, 0, 1, 1);
      try {
        test.drawImage(layer, 0, 0, 1, 1);
        test.getImageData(0, 0, 1, 1);
      } catch (error) {
        tainted.add(layer);
        test.canvas.width = 1;   // A tainted canvas stays tainted; start a fresh one.
      }
    }
  }

  let lastSignature = '';
  let lastSample = 0;
  function sampleBackdrop() {
    const mapElement = document.getElementById('map');
    if (!mapElement || document.hidden) return;
    // The map is moving: sample once it settles.
    if (mapElement.matches('.leaflet-dragging, .leaflet-zoom-anim, .leaflet-pan-anim') || mapElement.querySelector('.leaflet-zoom-anim')) return;
    // Skip when the map, its loaded tiles, its surfaces and the theme are as
    // they were; overlays that redraw in place are caught every RESAMPLE_MS.
    const pane = mapElement.querySelector('.leaflet-map-pane');
    const signature = [pane && pane.style.transform, mapElement.querySelectorAll('.leaflet-tile-loaded').length,
      document.documentElement.dataset.theme, mapElement.clientWidth, mapElement.clientHeight,
      [...states.values()].filter(state => state.luminance === undefined).length].join('|');
    const now = performance.now();
    if (signature === lastSignature && now - lastSample < RESAMPLE_MS) return;
    lastSignature = signature;
    lastSample = now;
    const bounds = mapElement.getBoundingClientRect();
    let pixels;
    try {
      drawMap(mapElement, bounds);
      pixels = sampler.getImageData(0, 0, sampler.canvas.width, sampler.canvas.height);
    } catch (error) {
      findTainted(drawMap(mapElement, bounds));
      try {
        drawMap(mapElement, bounds);
        pixels = sampler.getImageData(0, 0, sampler.canvas.width, sampler.canvas.height);
      } catch (retryError) {
        return;
      }
    }
    for (const [element, state] of states) {
      if (!element.hasAttribute('data-lg-refract') || state.light === undefined) continue;
      const box = element.getBoundingClientRect();
      const left = Math.max(0, Math.floor((box.left - bounds.left) * SAMPLE_SCALE));
      const top = Math.max(0, Math.floor((box.top - bounds.top) * SAMPLE_SCALE));
      const right = Math.min(pixels.width, Math.ceil((box.right - bounds.left) * SAMPLE_SCALE));
      const bottom = Math.min(pixels.height, Math.ceil((box.bottom - bounds.top) * SAMPLE_SCALE));
      let luminance = state.light ? 1 : 0;   // Off the map: no compensation.
      if (right > left && bottom > top) {
        let sum = 0;
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const i = (y * pixels.width + x) * 4;
            sum += 0.2126 * pixels.data[i] + 0.7152 * pixels.data[i + 1] + 0.0722 * pixels.data[i + 2];
          }
        }
        luminance = sum / ((right - left) * (bottom - top) * 255);
      }
      if (state.luminance !== undefined && Math.abs(luminance - state.luminance) < ADAPT_STEP) continue;
      state.luminance = luminance;
      adaptTo(element, state, adaptation(state.light, luminance));
    }
  }

  // Ease each surface's fill and brightness to its new values.
  const easing = new Set();
  function setAdapt(element, state, fill, brightness) {
    const [r, g, b] = state.tint;
    element.style.setProperty('--lg-adapt-fill', `rgb(${r} ${g} ${b} / ${(fill * 100).toFixed(1)}%)`);
    element.style.setProperty('--lg-adapt-brightness', brightness.toFixed(3));
    state.adapt = { fill, brightness };
  }
  function adaptTo(element, state, target) {
    const from = state.adapt || { fill: 0, brightness: 1 };
    state.ease = { from, target, start: performance.now() };
    if (!easing.size) requestAnimationFrame(stepEasing);
    easing.add(element);
  }
  function stepEasing(now) {
    for (const element of easing) {
      const state = states.get(element);
      const { from, target, start } = state.ease;
      const t = Math.min(1, (now - start) / ADAPT_MS);
      const k = t * t * (3 - 2 * t);
      setAdapt(element, state, from.fill + (target.fill - from.fill) * k, from.brightness + (target.brightness - from.brightness) * k);
      if (t === 1) easing.delete(element);
    }
    if (easing.size) requestAnimationFrame(stepEasing);
  }

  if (ADAPT) {
    setInterval(sampleBackdrop, SAMPLE_MS);
    // A theme switch changes what each surface needs; sample afresh.
    new MutationObserver(() => {
      for (const state of states.values()) state.luminance = undefined;
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  // Grow from the trigger (prototype): a menu, popover, picker or dialog that
  // opens from a button stretches out of it, as Liquid Glass menus do. A
  // piece of glass (.lg-grow-morph in liquid-glass.css) starts as the button,
  // the same size, place and corners, so the button itself seems to turn to
  // glass; it then grows to the surface's outline and settles with a slight
  // spring. It changes its real size rather than being clipped or scaled, so
  // its border, rim highlight, sheen and shadow are drawn whole at every
  // size. Meanwhile the surface hides its own glass (data-lg-growing) and
  // shows only its content, clipped to the growing glass and fading in once
  // the shape has mostly opened; it is moved with the translate property,
  // which leaves its own transform alone. When the glass arrives, the
  // surface's own glass returns and the piece fades out. Closing runs it
  // back: the surface is hidden at once, so a piece of glass takes its last
  // outline and shrinks into the button, fading as it arrives. Its content is
  // gone with the surface, so the piece is bare glass. The button is the one whose aria-controls names the surface, or
  // else the control pressed (or activated from the keyboard) just before the
  // surface appeared. ?refract=nogrow turns it off; so does a preference for
  // reduced motion. Narrow screens (the site's 720px mobile layout) skip it:
  // there menus and dialogs open as sheets with motion of their own, and a
  // drag on a sheet's handle could start while it was still growing.
  const GROW = !/[?&]refract=nogrow/.test(SEARCH);
  const GROW_SURFACES = [
    '#languageDropdown', '#topMenuDropdown', '.tutorial-language-dropdown',
    '.bio-legend-overflow-menu', '.dive-layer-filter-menu', '.dive-filter-options',
    '#diveSearchResults', '#savedTripsMenu', '.temperature-scroll-wheel',
    '.temperature-info-popover', '.dive-conditions-info-popover', '.dive-experience-info-popover',
    '.site-photo-upload-policy-popover',
    '.share-dialog', '.contact-dialog', '.about-info-dialog', '#siteSuggestionDialog',
  ].join(', ');
  const GROW_MS = 520;
  // A spring: it passes its end by 4% at about half way and settles back.
  const GROW_EASING = 'linear(0, 0.22 7%, 0.56 16%, 0.84 27%, 0.98 37%, 1.035 46%, 1.04 52%, 1.02 64%, 1.005 78%, 1)';
  const TRIGGER_MS = 700;  // A surface that appears this soon after a press counts as opened by it.
  // Closing is quicker, without the spring, and the piece fades as it
  // reaches the button so the button is not left covered.
  const SHRINK_MS = 340;
  const SHRINK_EASING = 'cubic-bezier(.32, .72, 0, 1)';
  const PIECE_FADE_MS = 150;
  if (GROW) {
    const stayStill = matchMedia('(prefers-reduced-motion: reduce), (max-width: 720px)');
    // checkVisibility also sees the content of a closed <details>, which
    // keeps a layout box.
    const isShown = element => element.isConnected && element.checkVisibility({ visibilityProperty: true });
    // The press, and which surfaces were already open at that moment.
    let press = null;
    function notePress(target) {
      const trigger = target?.closest?.('button, summary, input, select, a, [role="button"], [aria-expanded]');
      if (!trigger) return;
      press = {
        trigger, at: performance.now(),
        open: new Set([...document.querySelectorAll(GROW_SURFACES)].filter(isShown)),
      };
    }
    // Each surface grown from a button, open now: its button, and the outline
    // it had when last seen, to close back from.
    const grown = new Map();
    // Surfaces close in response to presses (a click elsewhere or on an
    // option, Escape), so their outlines are taken at every press, before
    // the page's own handlers hide them.
    function noteOutlines() {
      for (const [surface, info] of grown) {
        if (info.growing || !isShown(surface)) continue;
        info.rect = surface.getBoundingClientRect();
      }
    }
    document.addEventListener('pointerdown', event => {
      noteOutlines();
      notePress(event.target);
    }, true);
    document.addEventListener('keydown', event => {
      noteOutlines();
      if (['Enter', ' ', 'ArrowDown'].includes(event.key)) notePress(event.target);
    }, true);

    // A piece of glass (.lg-grow-morph) and where a rect lies in its
    // containing block, whose origin is the piece's own when unmoved.
    function glassPiece(zIndex) {
      const piece = document.createElement('div');
      piece.className = 'lg-grow-morph';
      piece.setAttribute('aria-hidden', 'true');
      piece.style.zIndex = zIndex;
      return piece;
    }
    const frameIn = origin => (rect, round) => ({
      left: `${rect.left - origin.left}px`, top: `${rect.top - origin.top}px`,
      width: `${rect.right - rect.left}px`, height: `${rect.bottom - rect.top}px`, borderRadius: `${round}px`,
    });
    const radiusOf = element => parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
    const buttonRadius = (trigger, rect) => Math.min(radiusOf(trigger), rect.width / 2, rect.height / 2);
    // Pieces still shrinking; a surface opening again clears them.
    const shrinking = new Set();

    function triggerOf(surface) {
      if (surface.id) {
        const named = document.querySelector(`[aria-controls~="${CSS.escape(surface.id)}"]`);
        if (named && isShown(named) && !surface.contains(named)) return named;
      }
      return surface.contains(press.trigger) || !press.trigger.isConnected ? null : press.trigger;
    }

    function grow(surface, trigger) {
      const style = getComputedStyle(surface);
      if (style.clipPath !== 'none' || surface.hasAttribute('data-lg-growing')) return;
      for (const piece of shrinking) piece.remove();
      shrinking.clear();
      const to = surface.getBoundingClientRect();
      const from = trigger.getBoundingClientRect();
      if (!to.width || !to.height || !from.width || !from.height) return;
      // The content starts moved by the least that puts the button wholly
      // inside it along each axis, or centred on a button wider than it.
      const shift = (low, high) => (low > high ? (low + high) / 2 : Math.min(Math.max(0, low), high));
      const moves = style.translate === 'none';
      const dx = moves ? shift(from.right - to.right, from.left - to.left) : 0;
      const dy = moves ? shift(from.bottom - to.bottom, from.top - to.top) : 0;
      // The button's outline where the surface is laid out, before the move.
      // With the move, the clip's outline on screen runs straight from the
      // button to the surface, as the glass does.
      const button = { top: from.top - dy, right: from.right - dx, bottom: from.bottom - dy, left: from.left - dx };
      const startRadius = buttonRadius(trigger, from);
      const endRadius = radiusOf(surface);
      const insets = (outline, rect, round) => `inset(${[
        outline.top - rect.top, rect.right - outline.right, rect.bottom - outline.bottom, outline.left - rect.left,
      ].map(v => `${v}px`).join(' ')} round ${round}px)`;
      const timing = { duration: GROW_MS, easing: GROW_EASING };

      // The glass, just under the surface: same stacking level, earlier in
      // the document. A filtered or transformed ancestor makes itself the
      // containing block of fixed elements; its origin is measured.
      const morph = glassPiece(style.zIndex === 'auto' ? '0' : style.zIndex);
      surface.before(morph);
      const frame = frameIn(morph.getBoundingClientRect());
      surface.setAttribute('data-lg-growing', '');
      const info = { trigger, rect: to, radius: endRadius, growing: true };
      grown.set(surface, info);
      const glass = morph.animate([frame(from, startRadius), frame(to, endRadius)], { ...timing, fill: 'forwards' });
      surface.animate([
        { ...(moves ? { translate: `${dx}px ${dy}px` } : {}), clipPath: insets(button, to, startRadius) },
        { ...(moves ? { translate: '0px 0px' } : {}), clipPath: insets(to, to, endRadius) },
      ], timing);
      // The boxes inside the surface; a display: contents wrapper has none, so
      // its own children stand in for it.
      const boxesIn = element => [...element.children].flatMap(child =>
        getComputedStyle(child).display === 'contents' ? boxesIn(child) : child.getClientRects().length ? [child] : []);
      for (const child of boxesIn(surface)) {
        child.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: GROW_MS * 0.45, delay: GROW_MS * 0.2, easing: 'ease-out', fill: 'backwards',
        });
      }
      const settle = () => {
        surface.removeAttribute('data-lg-growing');
        info.growing = false;
        if (isShown(surface)) info.rect = surface.getBoundingClientRect();
        morph.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PIECE_FADE_MS, easing: 'ease-out' })
          .finished.finally(() => morph.remove());
      };
      glass.finished.then(settle, () => {
        // Closed while still growing: no closing to run.
        surface.removeAttribute('data-lg-growing');
        grown.delete(surface);
        morph.remove();
      });
      // A surface closed before its glass arrives takes the glass with it.
      const closed = new MutationObserver(() => {
        if (isShown(surface)) return;
        closed.disconnect();
        glass.cancel();
      });
      closed.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'open'] });
      glass.finished.finally(() => closed.disconnect()).catch(() => {});
    }

    // The surface is already hidden, so the piece goes on the page's top
    // layer, over the button it shrinks into.
    function shrink(info) {
      const to = info.trigger.getBoundingClientRect();
      if (!to.width || !to.height || !info.rect.width) return;
      const piece = glassPiece('2147483000');
      document.body.append(piece);
      const frame = frameIn(piece.getBoundingClientRect());
      shrinking.add(piece);
      piece.animate([{ opacity: 1 }, { opacity: 0 }],
        { duration: SHRINK_MS * 0.5, delay: SHRINK_MS * 0.5, easing: 'ease-in', fill: 'forwards' });
      piece.animate([frame(info.rect, info.radius), frame(to, buttonRadius(info.trigger, to))],
        { duration: SHRINK_MS, easing: SHRINK_EASING, fill: 'forwards' })
        .finished
        .catch(() => {})
        .finally(() => {
          shrinking.delete(piece);
          piece.remove();
        });
    }

    function checkClosed() {
      for (const [surface, info] of grown) {
        if (surface.isConnected && isShown(surface)) continue;
        grown.delete(surface);
        if (info.growing || stayStill.matches) continue;
        if (info.trigger.isConnected && isShown(info.trigger)) shrink(info);
      }
    }

    function checkOpened() {
      if (!press || performance.now() - press.at > TRIGGER_MS || stayStill.matches) return;
      const opened = [...document.querySelectorAll(GROW_SURFACES)]
        .filter(surface => !press.open.has(surface) && isShown(surface));
      for (const surface of opened) {
        press.open.add(surface);
        // A surface inside another that grows now grows with it.
        if (opened.some(other => other !== surface && other.contains(surface))) continue;
        const trigger = triggerOf(surface);
        if (trigger) grow(surface, trigger);
      }
    }
    // Surfaces open and close by changing hidden, a class, a style or open,
    // or by being added or removed. Changes are looked at soon after a press,
    // or while a grown surface is open; the map's own panes, which change on
    // every frame it moves, are passed over.
    let growCheckQueued = false;
    new MutationObserver(records => {
      const pressed = press && performance.now() - press.at <= TRIGGER_MS;
      if (growCheckQueued || (!pressed && !grown.size)) return;
      if (records.every(record => record.target.closest?.('.leaflet-map-pane'))) return;
      growCheckQueued = true;
      requestAnimationFrame(() => {
        growCheckQueued = false;
        checkClosed();
        checkOpened();
      });
    }).observe(document.body, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'open'],
    });
  }

  // Clear lens (prototype): while a segmented control with a sliding thumb is
  // pressed, its thumb swells into a drop of clear glass laid over the labels, like the selected
  // tab in Apple's Liquid Glass tab bars. It magnifies what lies under it,
  // bends it towards the rim, and splits red and blue there; there is no
  // frost. It can be dragged, and settles on the nearest option when let go.
  // At rest the thumb is the plain capsule (assets/liquid-glass.css). The
  // thumb is small, so the three displacement passes cost little.
  // ?refract=nolens keeps the plain thumb.
  if (/[?&]refract=nolens/.test(SEARCH)) return;
  // Each kind of control: its thumb (the control's ::before when null), the
  // custom properties on the control that place the thumb, its options, the
  // part of an option the thumb lines up with, and how to tell and choose the
  // selected option. index.html places the thumb on the selected option.
  const LENS_KINDS = [
    {
      // Length and temperature units in the header.
      control: '.unit-segmented-control[data-unit-segmented]',
      thumb: null,
      xVar: '--unit-indicator-x',
      widthVar: '--unit-indicator-width',
      options: control => [...control.querySelectorAll(':scope > button')],
      face: option => option,
      selected: option => option.getAttribute('aria-pressed') === 'true',
      choose: option => option.click(),
    },
    {
      // The Layers panel's functions (None, Dive Experience, Temperature...).
      // Its options scroll sideways, so only a press on the thumb drags it;
      // elsewhere a drag still scrolls.
      control: '.environment-segment-shell',
      thumb: '.environment-segment-indicator',
      xVar: '--environment-indicator-x',
      widthVar: '--environment-indicator-width',
      heightVar: '--environment-indicator-height',
      options: control => [...control.querySelectorAll('.environment-segment')].filter(option => !option.querySelector('input').disabled),
      face: option => option.querySelector('span'),
      selected: option => option.querySelector('input').checked,
      choose: option => option.querySelector('input').click(),
      dragFromThumbOnly: true,
    },
  ];
  const LENS_ZOOM = 1.2;        // Magnification at the centre.
  const LENS_RIM = 0.28;        // Rim width as a share of the thumb's shorter side.
  const LENS_BEND = 0.45;       // Inward shift at the very edge, as a share of the rim width.
  const LENS_DISPERSION = 0.04; // Red bends this much less than green, blue this much more.

  // Shift from each pixel to where it samples the backdrop, in CSS pixels.
  function lensMap(width, height, radius) {
    const { distances, normalsX, normalsY, cx, cy } = outlineField(width, height, { top: 0, right: 0, bottom: 0, left: 0, radius });
    const rim = Math.min(width, height) * LENS_RIM;
    const shifts = new Float32Array(width * height * 2);
    let largest = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        // Magnify: sample nearer the centre.
        let dx = -(x + 0.5 - cx) * (1 - 1 / LENS_ZOOM);
        let dy = -(y + 0.5 - cy) * (1 - 1 / LENS_ZOOM);
        const distance = Math.max(distances[p], 0);
        if (distance < rim) {
          const t = 1 - distance / rim;
          dx -= normalsX[p] * t * t * rim * LENS_BEND;
          dy -= normalsY[p] * t * t * rim * LENS_BEND;
        }
        shifts[p * 2] = dx;
        shifts[p * 2 + 1] = dy;
        largest = Math.max(largest, Math.abs(dx), Math.abs(dy));
      }
    }
    // feDisplacementMap moves by scale * (channel - 0.5), so encode to fit.
    const scale = Math.max(1, largest * 2.02);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const image = context.createImageData(width, height);
    for (let p = 0; p < width * height; p++) {
      image.data[p * 4] = Math.round(255 * (0.5 + shifts[p * 2] / scale));
      image.data[p * 4 + 1] = Math.round(255 * (0.5 + shifts[p * 2 + 1] / scale));
      image.data[p * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return { canvas, scale };
  }

  function createLensFilter(id) {
    const filter = document.createElementNS(SVG_NS, 'filter');
    filter.id = id;
    for (const [key, value] of Object.entries({ filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB', x: 0, y: 0 })) {
      filter.setAttribute(key, String(value));
    }
    const primitive = (name, attributes) => {
      const node = document.createElementNS(SVG_NS, name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
      filter.appendChild(node);
      return node;
    };
    const image = primitive('feImage', { x: 0, y: 0, preserveAspectRatio: 'none', result: 'map', href: blankImage() });
    const bends = [];
    for (const [name, factor, row] of [['r', 1 - LENS_DISPERSION, '1 0 0 0 0'], ['g', 1, '0 1 0 0 0'], ['b', 1 + LENS_DISPERSION, '0 0 1 0 0']]) {
      bends.push([primitive('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: 0, xChannelSelector: 'R', yChannelSelector: 'G', result: `${name}-bent` }), factor]);
      const rows = ['0 0 0 0 0', '0 0 0 0 0', '0 0 0 0 0'];
      rows['rgb'.indexOf(name)] = row;
      primitive('feColorMatrix', { in: `${name}-bent`, type: 'matrix', values: `${rows.join('  ')}  0 0 0 0 1`, result: `${name}-only` });
    }
    joinChannels(primitive);
    defs.appendChild(filter);
    return { filter, image, bends };
  }

  function thumbStyle(control, kind) {
    return kind.thumb ? getComputedStyle(control.querySelector(kind.thumb)) : getComputedStyle(control, '::before');
  }

  function refreshLens(control) {
    const lens = lenses.get(control);
    const { kind } = lens;
    const style = thumbStyle(control, kind);
    // The thumb's width (and height) ease from one option to the next, so
    // read where they are going, not the computed size part way there.
    const target = (name, fallback) => {
      const value = name && parseFloat(control.style.getPropertyValue(name));
      if (!value) return fallback;
      const extra = style.boxSizing === 'border-box' ? 0 : ['Left', 'Right'].reduce(
        (total, side) => total + (parseFloat(style[`padding${side}`]) || 0) + (parseFloat(style[`border${side}Width`]) || 0), 0);
      return Math.round(value + extra);
    };
    const [computedWidth, computedHeight] = pseudoSize(style);
    const width = target(kind.widthVar, computedWidth);
    const height = target(kind.heightVar, computedHeight);
    if (!width || !height) return;
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, width / 2, height / 2);
    const key = `${width}x${height}r${radius}`;
    if (key === lens.key) return;
    lens.key = key;
    const map = lensMap(width, height, radius);
    for (const node of [lens.filter, lens.image]) {
      node.setAttribute('width', String(width));
      node.setAttribute('height', String(height));
    }
    lens.href = pngUrl(map.canvas, lens.href);
    lens.image.setAttribute('href', lens.href);
    for (const [node, factor] of lens.bends) node.setAttribute('scale', String(map.scale * factor));
    control.style.setProperty('--lg-lens', `url(#${lens.filter.id})`);
    control.setAttribute('data-lg-lens', '');
  }

  // The thumb's size is set through custom properties on the control's style.
  const lensObserver = new MutationObserver(records => {
    for (const record of records) refreshLens(record.target);
  });
  function scanLenses() {
    for (const kind of LENS_KINDS) {
      for (const control of document.querySelectorAll(kind.control)) {
        if (lenses.has(control) || (kind.thumb && !control.querySelector(kind.thumb))) continue;
        lenses.set(control, { kind, key: '', ...createLensFilter(`lg-lens-${nextId++}`) });
        lensObserver.observe(control, { attributes: true, attributeFilter: ['style', 'data-indicator-ready'] });
        resizeObserver.observe(control);
        refreshLens(control);
      }
    }
  }
  scanLenses();

  // Press and drag. index.html places the thumb with custom properties on the
  // control, from the selected option; while dragging this sets them from the
  // pointer instead, and on release chooses the nearest option through the
  // control's own handling, which moves the thumb there.
  const DRAG_THRESHOLD = 4;
  const MIN_SWELL_MS = 220;   // A quick click still shows the lens this long.
  let press = null;

  const thumbX = (control, kind) => parseFloat(control.style.getPropertyValue(kind.xVar)) || 0;
  const faceBox = (kind, option) => kind.face(option).getBoundingClientRect();

  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.target.closest) return;
    const control = event.target.closest('[data-lg-lens]');
    const lens = control && lenses.get(control);
    if (!lens) return;
    const { kind } = lens;
    const options = kind.options(control);
    const pressed = options.find(option => option.contains(event.target));
    if (!pressed) return;
    clearTimeout(control.lgLensTimer);
    refreshLens(control);
    press = {
      control, kind, options,
      bounds: control.getBoundingClientRect(),
      border: parseFloat(getComputedStyle(control).borderLeftWidth) || 0,
      width: parseFloat(control.style.getPropertyValue(kind.widthVar)) || 0,
      startX: event.clientX,
      thumbX: thumbX(control, kind),
      canDrag: !kind.dragFromThumbOnly || kind.selected(pressed),
      dragging: false,
      id: event.pointerId,
      downAt: event.timeStamp,
    };
    control.classList.add('lg-lens-active');
  });

  document.addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.id || !press.canDrag) return;
    const { control, kind, options, bounds, border, width } = press;
    if (!press.dragging) {
      if (Math.abs(event.clientX - press.startX) < DRAG_THRESHOLD) return;
      press.dragging = true;
      control.classList.add('lg-lens-dragging');
      // The click after a drag then lands on the control, not an option, so
      // the control ignores it; the release below chooses instead.
      control.setPointerCapture(event.pointerId);
    }
    const left = faceBox(kind, options[0]).left - bounds.left - border;
    const right = faceBox(kind, options[options.length - 1]).right - bounds.left - border - width;
    // Under the pointer, as it was when pressed, held to the track.
    const x = Math.min(right, Math.max(left, press.thumbX + event.clientX - press.startX));
    control.style.setProperty(kind.xVar, `${x}px`);
  });

  const release = event => {
    if (!press || event.pointerId !== press.id) return;
    const { control, kind, options, bounds, border, width, dragging } = press;
    if (dragging && event.type === 'pointerup') {
      const centre = bounds.left + border + thumbX(control, kind) + width / 2;
      const offset = option => { const box = faceBox(kind, option); return Math.abs(box.left + box.width / 2 - centre); };
      const nearest = options.reduce((best, option) => (offset(option) < offset(best) ? option : best));
      // Dropping back on the selected option chooses nothing, so put the
      // thumb back on it here.
      if (kind.selected(nearest)) control.style.setProperty(kind.xVar, `${press.thumbX}px`);
      else kind.choose(nearest);
    } else if (dragging) {
      control.style.setProperty(kind.xVar, `${press.thumbX}px`);
    }
    control.classList.remove('lg-lens-dragging');
    // Keep the lens briefly after a quick click, so the swell is seen.
    const wait = Math.max(0, MIN_SWELL_MS - (event.timeStamp - press.downAt));
    control.lgLensTimer = setTimeout(() => control.classList.remove('lg-lens-active'), wait);
    press = null;
  };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);

  // List thumbs (prototype): option lists and menus get the unit toggles'
  // capsule thumb in place of a tinted row, and its clear lens while pressed
  // or turning. In lists and menus the thumb glides to the option under the
  // pointer, or the keyboard's active option; pressing swells it into the
  // lens, which follows a vertical drag (mouse and pen; a touch drag scrolls)
  // and chooses the option it is let go over. Wheel pickers (month, depth):
  // the thumb holds the centre, where the selected option rests, and becomes
  // the lens while the wheel turns, magnifying the options passing through.
  // Each kind names its container, the element that scrolls its options (the
  // container if none), its options, and its keyboard-active option.
  const LIST_KINDS = [
    {
      // Country, difficulty and feature filters.
      container: '.dive-filter-options',
      scroll: '.dive-filter-options-scroll',
      options: '.dive-filter-option:not([aria-disabled="true"])',
      active: '.is-active',
    },
    {
      // Dive-site search results and suggestions.
      container: '#diveSearchResults',
      scroll: '.dive-search-results-scroll',
      options: '.dive-search-result, .seo-search-load-more, .dive-search-suggestion-button',
      active: '.active',
    },
    {
      // The header's language and main menus, the tutorial's language menu,
      // and the Layers panel's overflow menu.
      container: '#languageDropdown, #tutorialLanguageDropdown, #topMenuDropdown, .bio-legend-overflow-menu',
      options: '.top-menu-dropdown-item, .bio-cache-refresh, .bio-legend-guide',
      active: ':focus-visible',
    },
    {
      // The trip picker in My trips. The thumb spans each whole row, its
      // delete button included; a row passes a click on itself to its trip.
      container: '#savedTripsMenu',
      scroll: '.dive-search-results-scroll',
      options: '.saved-trips-row',
      active: ':has(> .active)',
    },
    {
      container: '.temperature-scroll-wheel',
      scroll: '.temperature-scroll-wheel-list',
      options: '.temperature-scroll-wheel-option',
      wheel: true,
    },
  ];
  const THUMB_RADIUS = 18;   // Rows taller than twice this get rounded corners, not a capsule.
  const WHEEL_REST_MS = 180;   // A wheel counts as still this long after its last scroll.
  const lists = new Map();

  // Where an option lies in its container's padding box, scrolled with the
  // container's content when the container itself scrolls.
  function boxIn(container, rect) {
    const outer = container.getBoundingClientRect();
    const style = getComputedStyle(container);
    return {
      x: rect.left - outer.left - (parseFloat(style.borderLeftWidth) || 0) + container.scrollLeft,
      y: rect.top - outer.top - (parseFloat(style.borderTopWidth) || 0) + container.scrollTop,
      width: rect.width,
      height: rect.height,
    };
  }

  // Size the thumb and its lens. Its lens map follows its size.
  function sizeThumb(list, width, height) {
    const { thumb } = list;
    thumb.style.width = `${width}px`;
    thumb.style.height = `${height}px`;
    const radius = Math.min(width / 2, height / 2, THUMB_RADIUS);
    thumb.style.borderRadius = `${radius}px`;
    const key = `${Math.round(width)}x${Math.round(height)}`;
    if (key === list.key || !width || !height) return;
    list.key = key;
    const map = lensMap(Math.round(width), Math.round(height), radius);
    for (const node of [list.filter, list.image]) {
      node.setAttribute('width', String(Math.round(width)));
      node.setAttribute('height', String(Math.round(height)));
    }
    list.href = pngUrl(map.canvas, list.href);
    list.image.setAttribute('href', list.href);
    for (const [node, factor] of list.bends) node.setAttribute('scale', String(map.scale * factor));
  }

  // Put the thumb on an option (filter lists) or the wheel's centre, clipped
  // to the part of the list in view.
  function placeThumb(list, instant) {
    const { container, kind, thumb } = list;
    const scroll = kind.scroll ? container.querySelector(kind.scroll) : container;
    if (container.hidden || !scroll) return;
    const view = scroll.getBoundingClientRect();
    let target;
    if (kind.wheel) {
      const option = scroll.querySelector(kind.options);
      if (!option) return;
      const height = option.offsetHeight;
      target = { left: view.left, top: view.top + view.height / 2 - height / 2, width: view.width, height };
    } else {
      const option = list.hovered && list.hovered.isConnected ? list.hovered
        : [...scroll.querySelectorAll(kind.options)].find(option => option.matches(kind.active));
      if (!option) {
        thumb.hidden = true;
        return;
      }
      const rect = option.getBoundingClientRect();
      target = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      if (list.dragY !== null) target.top = list.dragY - rect.height / 2;
    }
    const box = boxIn(container, target);
    thumb.hidden = false;
    thumb.classList.toggle('is-instant', Boolean(instant) || !list.shown);
    list.shown = true;
    sizeThumb(list, box.width, box.height);
    // Placed with left and top, not a transform: Chromium samples a scaled
    // element's backdrop around its container's origin when it is translated.
    thumb.style.left = `${box.x}px`;
    thumb.style.top = `${box.y}px`;
    // Only the part over the scrolling list shows.
    const top = Math.max(0, view.top - target.top);
    const bottom = Math.max(0, target.top + target.height - view.bottom);
    thumb.style.clipPath = scroll !== container && (top || bottom)
      ? `inset(${top}px 0 ${bottom}px 0 round ${Math.min(box.height / 2, THUMB_RADIUS)}px)` : '';
  }

  function setLens(list, on) {
    clearTimeout(list.lensTimer);
    if (on) {
      list.thumb.classList.add('is-lens');
      list.lensSince = performance.now();
      return;
    }
    const wait = Math.max(0, MIN_SWELL_MS - (performance.now() - (list.lensSince || 0)));
    list.lensTimer = setTimeout(() => list.thumb.classList.remove('is-lens'), wait);
  }

  function optionAt(list, x, y) {
    const hit = document.elementFromPoint(x, y);
    const option = hit && hit.closest(list.kind.options);
    return option && list.container.contains(option) ? option : null;
  }

  function watchList(container, kind, positioned) {
    // The thumb is placed inside the container.
    if (!positioned) container.style.position = 'relative';
    const thumb = document.createElement('span');
    thumb.className = 'lg-list-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    thumb.hidden = true;
    container.prepend(thumb);
    const list = {
      container, kind, thumb, key: '', hovered: null, dragY: null, press: null, shown: false,
      ...createLensFilter(`lg-list-lens-${nextId++}`),
    };
    thumb.style.setProperty('--lg-lens', `url(#${list.filter.id})`);
    container.setAttribute('data-lg-list', '');
    lists.set(container, list);
    const place = instant => requestAnimationFrame(() => placeThumb(list, instant));

    // Opening, re-rendered options and keyboard moves (the active option's
    // class). The thumb's own changes are left out.
    new MutationObserver(records => {
      records = records.filter(record => record.target !== thumb);
      if (!records.length) return;
      if (records.some(record => record.target === container && record.attributeName === 'hidden')) {
        list.shown = false;
        list.hovered = null;
        if (container.hidden) thumb.hidden = true;
      }
      place(false);
    }).observe(container, { attributes: true, attributeFilter: ['hidden', 'style', 'class'], subtree: true, childList: true });
    container.addEventListener('focusin', () => place(false));
    container.addEventListener('scroll', () => {
      if (kind.wheel) {
        setLens(list, true);
        clearTimeout(list.restTimer);
        list.restTimer = setTimeout(() => { if (!list.press) setLens(list, false); }, WHEEL_REST_MS);
      }
      placeThumb(list, true);
    }, true);

    if (kind.wheel) {
      container.addEventListener('pointerdown', event => {
        if (!event.target.closest(kind.scroll)) return;
        list.press = { id: event.pointerId };
        setLens(list, true);
      });
    } else {
      container.addEventListener('pointermove', event => {
        if (list.press) {
          if (event.pointerId !== list.press.id || list.press.touch) return;
          if (!list.press.dragging && Math.abs(event.clientY - list.press.startY) < DRAG_THRESHOLD) return;
          list.press.dragging = true;
          thumb.classList.add('is-dragging');
          // Held to the first and last options in view.
          const all = [...container.querySelectorAll(kind.options)];
          const first = all[0].getBoundingClientRect();
          const last = all[all.length - 1].getBoundingClientRect();
          const half = first.height / 2;
          list.dragY = Math.min(last.bottom - half, Math.max(first.top + half, event.clientY));
          list.hovered = optionAt(list, event.clientX, list.dragY) || list.hovered;
          placeThumb(list, true);
          return;
        }
        const option = optionAt(list, event.clientX, event.clientY);
        if (option && option !== list.hovered) {
          list.hovered = option;
          placeThumb(list, false);
        }
      });
      container.addEventListener('pointerleave', () => {
        if (list.press) return;
        list.hovered = null;
        placeThumb(list, false);
      });
      container.addEventListener('pointerdown', event => {
        const option = event.button === 0 && optionAt(list, event.clientX, event.clientY);
        if (!option) return;
        list.hovered = option;
        list.press = { id: event.pointerId, startY: event.clientY, option, dragging: false, touch: event.pointerType === 'touch' };
        placeThumb(list, false);
        setLens(list, true);
      });
    }
    const release = event => {
      if (!list.press || event.pointerId !== list.press.id) return;
      const { dragging, option } = list.press;
      list.press = null;
      list.dragY = null;
      thumb.classList.remove('is-dragging');
      if (kind.wheel) {
        clearTimeout(list.restTimer);
        list.restTimer = setTimeout(() => setLens(list, false), WHEEL_REST_MS);
        return;
      }
      setLens(list, false);
      // A press let go over another option clicks nothing itself: choose the
      // option under the lens. Over the pressed option, its own click chooses.
      if (dragging && event.type === 'pointerup' && list.hovered && list.hovered !== option) list.hovered.click();
      else placeThumb(list, false);
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
    place(true);
  }

  // Read every new list's position before any is changed, so the style is
  // computed once rather than once per list.
  function scanLists() {
    const found = new Map();
    for (const kind of LIST_KINDS) {
      for (const container of document.querySelectorAll(kind.container)) {
        if (!lists.has(container) && !found.has(container)) {
          found.set(container, [kind, getComputedStyle(container).position !== 'static']);
        }
      }
    }
    for (const [container, [kind, positioned]] of found) watchList(container, kind, positioned);
  }
  scanLists();
  // Filter lists and wheels are built when their controls are.
  let listScanQueued = false;
  new MutationObserver(() => {
    if (listScanQueued) return;
    listScanQueued = true;
    requestAnimationFrame(() => {
      listScanQueued = false;
      scanLists();
    });
  }).observe(document.body, { childList: true, subtree: true });
})();
