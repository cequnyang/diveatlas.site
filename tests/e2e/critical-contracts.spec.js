const { test, expect } = require('@playwright/test');
const {
  MAP_URL,
  addDiveSiteAtScreenPoint,
  addFixture,
  clickFixture,
  fixturePoint,
  mapState,
  openMap,
  resetActionCount,
  setMapView,
  waitForClickResolution
} = require('./support');

const desktopShareDiscoveryTestTitle = 'desktop share discovery advances to its second icon after thirty seconds';

async function expectSharePreviewToScaleOnResize(page) {
  await expect(page.locator('.share-preview-map-clone')).toBeVisible();
  const geometry = () => page.evaluate(() => {
    const frame = document.querySelector('#sharePreviewMapSnapshot').getBoundingClientRect();
    const normalized = selector => {
      const element = document.querySelector(selector);
      if (element.hidden) return null;
      const rect = element.getBoundingClientRect();
      return [(rect.left - frame.left) / frame.width, (rect.top - frame.top) / frame.height,
        rect.width / frame.width, rect.height / frame.height];
    };
    return {
      map:normalized('.share-preview-map-clone'),
      card:normalized('#sharePreviewPopupData'),
      text:document.querySelector('#sharePreviewPopupData').textContent
    };
  });
  const before = await geometry();
  for (const width of [1280, 495, 390, 1280]) {
    await page.setViewportSize({ width, height:900 });
    await expect.poll(() => page.evaluate(() => {
      const frame = document.querySelector('#sharePreviewFrame');
      const composition = document.querySelector('#sharePreviewComposition').getBoundingClientRect();
      return Math.abs(composition.width - frame.clientWidth);
    })).toBeLessThan(1);
    const after = await geometry();
    for (const key of ['map', 'card']) {
      if (before[key] === null) { expect(after[key]).toBeNull(); continue; }
      after[key].forEach((value, index) => expect(value).toBeCloseTo(before[key][index], 3));
    }
    expect(after.text).toBe(before.text);
  }
}

test.beforeEach(async ({ page }, testInfo) => {
  const isDesktopShareDiscovery = testInfo.title === desktopShareDiscoveryTestTitle;
  if (isDesktopShareDiscovery) await page.clock.install();
  await openMap(page, isDesktopShareDiscovery ? { localStorage:{ 'global-coral-map-lang':'ru' } } : undefined);
});

async function stabilizeDiveRatingScreenshot(page, { minimumPopupHeight = 0 } = {}) {
  await page.addStyleTag({
    content: [
      // The score and its words change with the month.
      '.dive-popup-rating__score { width:32px !important; visibility:hidden !important; }',
      '.dive-popup-rating__words { width:120px !important; min-width:120px !important; visibility:hidden !important; }',
      minimumPopupHeight ? `.leaflet-popup.dive-site-popup { min-height:${minimumPopupHeight}px !important; }` : ''
    ].join('\n')
  });
}

async function expectMapViewUnchanged(page, before, after) {
  expect(after.zoom).toBe(before.zoom);
  const displacementPx = await page.evaluate(([start, end]) => {
    const map = window.__DIVEATLAS_TEST__.map;
    const a = map.project(window.L.latLng(start.lat, start.lng), start.zoom);
    const b = map.project(window.L.latLng(end.lat, end.lng), end.zoom);
    return a.distanceTo(b);
  }, [before.center, after.center]);
  // Leaflet rounds its pixel origin, which can change getCenter by a fraction of a pixel.
  expect(displacementPx).toBeLessThanOrEqual(1);
}

test('wheel zoom supports fractional stops and respects map limits', async ({ page }) => {
  const bounds = await page.locator('#map').boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  const wheelAndSettle = async delta => {
    await page.evaluate(() => {
      window.__wheelSettled = false;
      window.__DIVEATLAS_TEST__.map.once('zoomend', () => { window.__wheelSettled = true; });
    });
    await page.mouse.wheel(0, delta);
    await page.waitForFunction(() => window.__wheelSettled);
  };
  const before = (await mapState(page)).zoom;
  await wheelAndSettle(-90);
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(before);
  await page.waitForFunction(() => !window.__DIVEATLAS_TEST__.map._animatingZoom);
  const after = (await mapState(page)).zoom;
  expect(after - before).toBeGreaterThan(0);
  expect(after - before).toBeLessThan(1);
  await wheelAndSettle(90);
  await expect.poll(async () => (await mapState(page)).zoom).toBeLessThan(after);
  // Wait for the native animation to finish before issuing another zoom.
  await page.waitForFunction(() => !window.__DIVEATLAS_TEST__.map._animatingZoom);
  const beforeFine = (await mapState(page)).zoom;
  await wheelAndSettle(-10);
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(beforeFine);
  await page.waitForFunction(() => !window.__DIVEATLAS_TEST__.map._animatingZoom);
  const fineStep = (await mapState(page)).zoom - beforeFine;
  expect(fineStep).toBeLessThan(1);
  const limits = await page.evaluate(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    map.setZoom(100, { animate:false });
    const upper = map.getZoom();
    map.setZoom(-100, { animate:false });
    return { upper, lower:map.getZoom(), min:map.getMinZoom(), max:map.getMaxZoom() };
  });
  expect(limits.upper).toBe(limits.max);
  expect(limits.lower).toBe(limits.min);
});

for (const direction of ['in', 'out']) {
test(`a wheel burst ${direction} updates continuously and settles only once`, async ({ page }) => {
  const result = await page.evaluate(async deltaY => {
    const map = window.__DIVEATLAS_TEST__.map;
    const zoomSamples = new Set();
    let ends = 0;
    let tilesCreated = 0;
    const tileLevels = new Set();
    const basemap = Object.values(map._layers).find(layer => layer.getMaplibreMap);
    const gl = basemap.getMaplibreMap();
    let cameraUpdates = 0;
    const onCamera = () => { cameraUpdates += 1; };
    gl.on('move', onCamera);
    const TestGrid = L.GridLayer.extend({
      createTile(coords) { tilesCreated += 1; tileLevels.add(coords.z); return document.createElement('div'); }
    });
    const grid = new TestGrid({ updateWhenZooming:false }).addTo(map);
    const initialTiles = tilesCreated;
    const initialTileLevels = [...tileLevels];
    const onEnd = () => { ends += 1; };
    const onZoomAnim = () => zoomSamples.add(Number(map.getZoom()).toFixed(4));
    map.on('zoom', onZoomAnim);
    map.on('zoomend', onEnd);
    const rect = map.getContainer().getBoundingClientRect();
    const point = L.point(Math.round(rect.x + rect.width * 0.65) - rect.x,
      Math.round(rect.y + rect.height / 2) - rect.y);
    const anchor = map.containerPointToLatLng(point);
    const settled = new Promise(resolve => map.once('zoomend', resolve));
    for (let index = 0; index < 8; index += 1) {
      map.getContainer().dispatchEvent(new WheelEvent('wheel', {
        deltaY, clientX:rect.x + point.x, clientY:rect.y + point.y,
        bubbles:true, cancelable:true
      }));
      // Deliver one wheel input per paint opportunity. Fixed sleeps can bunch
      // several inputs into one frame on slower CI runners, which makes this
      // a test of timer scheduling instead of continuous zoom updates.
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    const tilesDuringGesture = tilesCreated - initialTiles;
    const tileLevelsDuringGesture = [...tileLevels];
    await settled;
    map.off('zoom', onZoomAnim);
    map.off('zoomend', onEnd);
    const result = { zoomSamples:zoomSamples.size, ends, tilesDuringGesture,
      cameraUpdates, initialTileLevels, tileLevelsDuringGesture, tileLevels:[...tileLevels],
      basemapZoom:gl.getZoom(), zoom:map.getZoom(),
      cursorDrift:map.latLngToContainerPoint(anchor).distanceTo(point) };
    gl.off('move', onCamera);
    grid.remove();
    return result;
  }, direction === 'in' ? -10 : 10);
  expect(result.zoomSamples).toBeGreaterThan(5);
  expect(result.ends).toBe(1);
  // Zoom-out may fill newly exposed areas at the existing tile level, but
  // fractional frames must not churn through new integer levels.
  expect(result.tileLevelsDuringGesture).toEqual(result.initialTileLevels);
  expect(result.tileLevels.every(Number.isInteger)).toBe(true);
  // The camera must follow the view instead of freezing one texture.
  expect(result.cameraUpdates).toBeGreaterThanOrEqual(result.zoomSamples);
  expect(result.basemapZoom).toBeCloseTo(result.zoom - 1, 6);
  expect(result.cursorDrift).toBeLessThanOrEqual(1.5);
});
}

test('long wheel zoom-out keeps the basemap covering the viewport', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const map = window.__DIVEATLAS_TEST__.map;
    const layer = Object.values(map._layers).find(layer => layer.getMaplibreMap);
    const gl = layer.getMaplibreMap();
    const rect = map.getContainer().getBoundingClientRect();
    let maxGap = 0;
    let maxCameraLag = 0;
    const sample = () => {
      const canvas = gl.getCanvas().getBoundingClientRect();
      maxGap = Math.max(maxGap, canvas.left - rect.left, canvas.top - rect.top,
        rect.right - canvas.right, rect.bottom - canvas.bottom);
      maxCameraLag = Math.max(maxCameraLag, Math.abs(gl.getZoom() + 1 - map.getZoom()));
    };
    map.on('zoom', sample);
    const initialZoom = map.getZoom();
    const settled = new Promise(resolve => map.once('zoomend', resolve));
    for (let index = 0; index < 24; index += 1) {
      map.getContainer().dispatchEvent(new WheelEvent('wheel', {
        deltaY:30, clientX:rect.left + rect.width * 0.7,
        clientY:rect.top + rect.height * 0.4, bubbles:true, cancelable:true
      }));
      await new Promise(resolve => requestAnimationFrame(resolve));
      sample();
    }
    await settled;
    sample();
    map.off('zoom', sample);
    return { maxGap, maxCameraLag, change:initialZoom - map.getZoom() };
  });
  expect(result.change).toBeGreaterThan(2);
  // A frozen canvas shrinks to a small rectangle during this three-level burst.
  expect(result.maxGap, JSON.stringify(result)).toBeLessThanOrEqual(1);
  expect(result.maxCameraLag, JSON.stringify(result)).toBeLessThan(0.01);
});

test('basemap stays anchored across wheel camera updates', async ({ page }) => {
  // Odd dimensions expose fractional camera origins hidden by even viewports.
  await page.setViewportSize({ width:1281, height:901 });
  await page.waitForTimeout(1100);
  const result = await page.evaluate(async () => {
    const map = window.__DIVEATLAS_TEST__.map;
    const gl = Object.values(map._layers).find(layer => layer.getMaplibreMap).getMaplibreMap();
    const canvas = gl.getCanvas();
    const rect = map.getContainer().getBoundingClientRect();
    const point = L.point(Math.round(rect.x + rect.width * 0.65) - rect.x,
      Math.round(rect.y + rect.height / 2) - rect.y);
    const anchor = map.containerPointToLatLng(point);
    let camera = { center:gl.getCenter(), zoom:gl.getZoom() + 1 };
    const onRender = () => { camera = { center:gl.getCenter(), zoom:gl.getZoom() + 1 }; };
    gl.on('render', onRender);
    let frame;
    const errors = [];
    const sample = () => {
      // Track the camera that actually painted the canvas, which may lag the
      // requested GL camera while the old image is still being transformed.
      const box = canvas.getBoundingClientRect();
      const delta = map.project(anchor, camera.zoom)
        .subtract(map.project([camera.center.lat, camera.center.lng], camera.zoom));
      const x = box.left + (gl.transform.width / 2 + delta.x) * box.width / gl.transform.width;
      const y = box.top + (gl.transform.height / 2 + delta.y) * box.height / gl.transform.height;
      errors.push({ error:Math.hypot(x - rect.left - point.x, y - rect.top - point.y),
        zoom:map.getZoom(), renderedZoom:camera.zoom, glZoom:gl.getZoom()+1,
        transform:canvas.parentElement.parentElement.style.transform });
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    for (let index = 0; index < 24; index += 1) {
      map.getContainer().dispatchEvent(new WheelEvent('wheel', {
        deltaY:index < 12 ? -90 : 90, clientX:rect.x + point.x, clientY:rect.y + point.y,
        bubbles:true, cancelable:true
      }));
      await new Promise(resolve => setTimeout(resolve, 55));
    }
    await new Promise(resolve => setTimeout(resolve, 600));
    cancelAnimationFrame(frame);
    gl.off('render', onRender);
    return { frames:errors.length, maxError:Math.max(...errors.map(item => item.error)),
      worst:errors.sort((a,b) => b.error-a.error).slice(0,8) };
  });
  expect(result.frames).toBeGreaterThan(10);
  expect(result.maxError, JSON.stringify(result)).toBeLessThanOrEqual(1);
});

test('panned map keeps raster and GL anchors stable below one pixel during zoom reversals', async ({ page }) => {
  await page.setViewportSize({ width:1281, height:901 });
  await page.waitForTimeout(1100);
  const result = await page.evaluate(async () => {
    const map = window.__DIVEATLAS_TEST__.map;
    // getCenter() takes a different path after dragging offsets mapPane. The
    // origin and tile rounding bug was hidden by tests starting with no pan.
    map.panBy([137, 83], { animate:false });
    const pointer = L.point(850, 430);
    const anchor = map.containerPointToLatLng(pointer);
    const Grid = L.GridLayer.extend({ createTile() { return document.createElement('div'); } });
    const grid = new Grid({ updateWhenZooming:false }).addTo(map);
    const level = grid._levels[grid._tileZoom];
    const local = map.project(anchor, level.zoom).subtract(level.origin);
    const gl = Object.values(map._layers).find(layer => layer.getMaplibreMap).getMaplibreMap();
    const rect = map.getContainer().getBoundingClientRect();
    const errors = [];
    const sample = () => {
      const box = level.el.getBoundingClientRect();
      const scale = new DOMMatrix(getComputedStyle(level.el).transform).a;
      const raster = L.point(box.left - rect.left + local.x * scale,
        box.top - rect.top + local.y * scale);
      const camera = gl.getCenter();
      const canvas = gl.getCanvas().getBoundingClientRect();
      const delta = map.project(anchor, gl.getZoom() + 1)
        .subtract(map.project([camera.lat, camera.lng], gl.getZoom() + 1));
      const basemap = L.point(canvas.left - rect.left + (gl.transform.width / 2 + delta.x) * canvas.width / gl.transform.width,
        canvas.top - rect.top + (gl.transform.height / 2 + delta.y) * canvas.height / gl.transform.height);
      errors.push(Math.max(raster.distanceTo(pointer), basemap.distanceTo(pointer), raster.distanceTo(basemap)));
    };
    const settled = new Promise(resolve => map.once('zoomend', resolve));
    for (let index = 0; index < 40; index += 1) {
      map.getContainer().dispatchEvent(new WheelEvent('wheel', {
        deltaY:index < 20 ? -6 : 6, clientX:rect.left + pointer.x,
        clientY:rect.top + pointer.y, bubbles:true, cancelable:true
      }));
      await new Promise(resolve => requestAnimationFrame(resolve));
      sample();
    }
    await settled;
    sample();
    grid.remove();
    return { samples:errors.length, maxError:Math.max(...errors) };
  });
  expect(result.samples).toBeGreaterThan(30);
  // Whole-pixel rounding can pass a one-pixel tolerance yet visibly shiver.
  // Allow only CSS transform serialization noise, including the settled frame.
  expect(result.maxError, JSON.stringify(result)).toBeLessThan(0.05);
});

test('dive, fish and coral markers stay attached through zoom reversals and settling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width:1281, height:901 });
  await page.waitForTimeout(1100);
  const result = await page.evaluate(async () => {
    const api = window.__DIVEATLAS_TEST__;
    const map = api.map;
    map.panBy([137, 83], { animate:false });
    const size = map.getSize();
    const add = [
      (p, id) => api.addAggregate('dive', p.lat, p.lng, 12, id),
      (p, id) => api.addAggregate('fish', p.lat, p.lng, 12, id),
      (p, id) => api.addAggregate('species', p.lat, p.lng, 12, id),
      (p, id) => api.addDiveSite(p.lat, p.lng, id),
      (p, id) => api.addFishPoint(p.lat, p.lng, id),
      (p, id) => api.addCoralPoint(p.lat, p.lng, id)
    ];
    const markers = add.map((create, index) => create(map.containerPointToLatLng(
      [size.x * (0.3 + (index % 3) * 0.2), size.y * (index < 3 ? 0.35 : 0.65)]
    ), `motion-${index}`));
    const gridCenter = map.containerPointToLatLng([size.x * 0.5, size.y * 0.8]);
    api.addCoralGrid(gridCenter.lat, gridCenter.lng, 'motion-coral-grid');
    const polygon = Object.values(map._layers).find(layer => layer instanceof L.Polygon && layer.options.pane === 'speciesGridPane');
    // Late dataset responses can clear the production layer groups mid-sample.
    // These fixtures test production marker transforms, not data refresh timing:
    // retain their panes/event handlers while moving ownership to the map.
    for (const fixture of [...markers, polygon]) {
      for (const owner of Object.values(map._layers)) {
        if (owner instanceof L.LayerGroup && owner.hasLayer(fixture)) owner.removeLayer(fixture);
      }
      fixture.addTo(map);
    }
    const vertex = polygon.getLatLngs().flat(Infinity)[0];
    const rect = map.getContainer().getBoundingClientRect();
    const errors = Array.from({ length:markers.length + 1 }, () => []);
    let frame;
    const sample = () => {
      markers.forEach((marker, index) => {
        const box = marker.getElement().getBoundingClientRect();
        const actual = L.point((box.left + box.right) / 2 - rect.left, (box.top + box.bottom) / 2 - rect.top);
        const expected = map.project(marker.getLatLng(), map.getZoom())
          .subtract(map.project(map.getCenter(), map.getZoom())).add(size.divideBy(2));
        errors[index].push(actual.distanceTo(expected));
      });
      const renderer = polygon._renderer;
      const box = renderer._container.getBoundingClientRect();
      const scale = new DOMMatrix(getComputedStyle(renderer._container).transform).a;
      const local = polygon._rings[0][0].subtract(renderer._bounds.min);
      const actual = L.point(box.left - rect.left + local.x * scale, box.top - rect.top + local.y * scale);
      const expected = map.project(vertex, map.getZoom())
        .subtract(map.project(map.getCenter(), map.getZoom())).add(size.divideBy(2));
      errors[markers.length].push(actual.distanceTo(expected));
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
    for (let burst = 0; burst < 2; burst += 1) {
      if (burst) {
        // Layer toggles and cache refreshes remove/re-add markers. Their
        // event handlers must be rebound without reviving rounded callbacks.
        for (const marker of markers) { marker.remove(); marker.addTo(map); }
      }
      const settled = new Promise(resolve => map.once('zoomend', resolve));
      for (let index = 0; index < 40; index += 1) {
        map.getContainer().dispatchEvent(new WheelEvent('wheel', {
          deltaY:index < 20 ? -6 : 6, clientX:rect.left + size.x * 0.6,
          clientY:rect.top + size.y * 0.5, bubbles:true, cancelable:true
        }));
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      await settled;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    cancelAnimationFrame(frame);
    return { samples:errors[0].length, maxErrors:errors.map(values => Math.max(...values)) };
  });
  await testInfo.attach('marker-motion.json', { body:JSON.stringify(result), contentType:'application/json' });
  expect(result.samples).toBeGreaterThan(40);
  for (const error of result.maxErrors) expect(error, JSON.stringify(result)).toBeLessThan(0.05);
});

test('raster overlays stay aligned through fractional wheel zoom frames', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const map = window.__DIVEATLAS_TEST__.map;
    const pointer = L.point(map.getSize().x * 0.65, map.getSize().y / 2);
    const anchor = map.containerPointToLatLng(pointer);
    const bounds = L.latLngBounds(
      [anchor.lat - 0.3, anchor.lng - 0.3],
      [anchor.lat + 0.3, anchor.lng + 0.3]
    );
    const overlay = L.imageOverlay(
      'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', bounds
    ).addTo(map);
    const image = overlay.getElement();
    if (!image.complete) await new Promise(resolve => { image.onload = resolve; });

    let view = { center:map.getCenter(), zoom:map.getZoom() };
    let animationFrames = 0;
    const onZoomAnim = event => {
      view = { center:map.getCenter(), zoom:map.getZoom() };
      animationFrames += 1;
    };
    map.on('zoom', onZoomAnim);
    const errors = [];
    let frame;
    let sampling = true;
    const sample = () => {
      const imageRect = image.getBoundingClientRect();
      const mapRect = map.getContainer().getBoundingClientRect();
      // ImageOverlay is positioned in Leaflet layer points relative to its
      // rounded pixel origin. Include the map-pane offset to compare against
      // its actual CSS geometry at fractional zooms.
      const pixelOrigin = map._getNewPixelOrigin(view.center, view.zoom);
      const panePosition = map._getMapPanePos();
      const toContainerPoint = point => map.project(point, view.zoom)
        .subtract(pixelOrigin).add(panePosition);
      const northWest = toContainerPoint(bounds.getNorthWest());
      const southEast = toContainerPoint(bounds.getSouthEast());
      errors.push(Math.max(
        Math.abs(imageRect.left - mapRect.left - northWest.x),
        Math.abs(imageRect.top - mapRect.top - northWest.y),
        Math.abs(imageRect.right - mapRect.left - southEast.x),
        Math.abs(imageRect.bottom - mapRect.top - southEast.y)
      ));
      if (sampling) frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);

    const rect = map.getContainer().getBoundingClientRect();
    const settled = new Promise(resolve => map.once('zoomend', resolve));
    for (let index = 0; index < 8; index += 1) {
      map.getContainer().dispatchEvent(new WheelEvent('wheel', {
        deltaY:-10, clientX:rect.left + rect.width * 0.65,
        clientY:rect.top + rect.height / 2, bubbles:true, cancelable:true
      }));
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    await settled;
    await new Promise(resolve => setTimeout(resolve, 80));
    sampling = false;
    cancelAnimationFrame(frame);
    map.off('zoom', onZoomAnim);
    overlay.remove();
    return { animationFrames, maxError:Math.max(...errors) };
  });
  expect(result.animationFrames).toBeGreaterThan(5);
  expect(result.maxError, JSON.stringify(result)).toBeLessThanOrEqual(1.75);
});

test('wheel input during an active zoom is applied after the animation', async ({ page }) => {
  const targetZoom = await page.evaluate(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    const target = map.getZoom() + 1;
    map.setZoom(target, { animate:true });
    return target;
  });
  await page.waitForFunction(() => window.__DIVEATLAS_TEST__.map._animatingZoom);
  await page.evaluate(() => {
    const rect = document.getElementById('map').getBoundingClientRect();
    document.getElementById('map').dispatchEvent(new WheelEvent('wheel', {
      deltaY:-90, clientX:rect.x + rect.width / 2, clientY:rect.y + rect.height / 2,
      bubbles:true, cancelable:true
    }));
  });
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(targetZoom);
  await page.waitForFunction(() => !window.__DIVEATLAS_TEST__.map._animatingZoom);
});

test('basemap zoom avoids canvas resizing while viewport resize still works', async ({ page }) => {
  // Exclude the intentional one-second startup resize from zoom accounting.
  await page.waitForTimeout(1100);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    const gl = Object.values(map._layers).find(layer => layer.getMaplibreMap)?.getMaplibreMap();
    if (!gl) throw new Error('MapLibre basemap is required');
    window.__basemapResizeCount = 0;
    const resize = gl.resize;
    gl.resize = function (...args) {
      window.__basemapResizeCount += 1;
      return resize.apply(this, args);
    };
    map.setZoom(map.getZoom() + 0.1, { animate:false });
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.__basemapResizeCount)).toBe(0);
  await page.setViewportSize({ width:1180, height:850 });
  await expect.poll(() => page.evaluate(() => window.__basemapResizeCount)).toBeGreaterThan(0);
});

test('fractional zoom below Z8 retains Reef raster coverage', async ({ page }) => {
  const states = await page.evaluate(() => {
    const api = window.__DIVEATLAS_TEST__;
    api.addReefArea(-5.7, 131, 'fractional-reef');
    const map = api.map;
    const previousSnap = map.options.zoomSnap;
    map.options.zoomSnap = 0;
    const states = [7, 7.31, 7.99, 8, 7.31].map(zoom => {
      api.setLayerVisibility('reef', false);
      map.setView([-5.7, 131], zoom, { animate:false });
      // Use the real toggle: the fixture helper forcibly adds a raster fallback
      // and would mask a premature switch to vectors in production.
      const toggle = document.getElementById('reefLayerToggle');
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change', { bubbles:true }));
      let hasRaster = false;
      map.eachLayer(layer => {
        if (layer.options?.className === 'reef-raster-tiles') hasRaster = true;
      });
      return { zoom:api.map.getZoom(), hasRaster };
    });
    map.options.zoomSnap = previousSnap;
    return states;
  });
  expect(states).toEqual([
    { zoom:7, hasRaster:true },
    { zoom:7.31, hasRaster:true },
    { zoom:7.99, hasRaster:true },
    { zoom:8, hasRaster:false },
    { zoom:7.31, hasRaster:true }
  ]);
});

test('aggregate Coral marker zooms and never opens details', async ({ page }) => {
  await addFixture(page, 'aggregate', { id: 'coral-aggregate', lat: -5.7, lng: 131, count: 12 });
  await resetActionCount(page);
  const before = await mapState(page);
  await clickFixture(page, 'coral-aggregate');
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(before.zoom);
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.getActionCount())).toBe(1);
});

test('individual Coral feature opens details without aggregate zoom', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'coral-point', { id: 'coral-point', lat: -5.7, lng: 131 });
  const before = await mapState(page);
  await clickFixture(page, 'coral-point');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  const after = await mapState(page);
  await expectMapViewUnchanged(page, before, after);
  expect(after.popup.type).toBe('species');
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.getActionCount())).toBe(1);
});

test('Dive cluster zooms and never opens a single-site popup', async ({ page }) => {
  await addFixture(page, 'dive-aggregate', { id: 'dive-aggregate', lat: -5.7, lng: 131, count: 8 });
  const before = await mapState(page);
  await clickFixture(page, 'dive-aggregate');
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(before.zoom);
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.getActionCount())).toBe(1);
});

test('individual Dive site opens its details popup', async ({ page }) => {
  const photosScriptUrl = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(entry => entry.name).find(url => url.includes('/datasets/dive-site-photos.js')));
  expect(photosScriptUrl, 'the app-owned dive-site photo metadata should load').toBeTruthy();
  expect(new URL(photosScriptUrl).origin, 'photo metadata stays on the Pages origin').toBe(new URL(page.url()).origin);
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'dive-site', { id: 'dive-single', lat: -5.7, lng: 131 });
  const before = await mapState(page);
  await clickFixture(page, 'dive-single');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  const popupWidth = await page.locator('.leaflet-popup').evaluate(element => element.getBoundingClientRect().width);
  expect(popupWidth).toBeCloseTo(page.viewportSize().width <= 720 ? page.viewportSize().width : 360, 0);
  const after = await mapState(page);
  expect(after.popup.type).toBe('dive');
  await expect(page.locator('.dive-popup-rating__label')).toHaveAttribute('aria-label', 'DiveAtlas Rating');
  await expect(page.locator('.dive-popup-rating__label .dive-brand-rating-logo')).toBeVisible();
  await expect(page.locator('.dive-popup-rating__value')).not.toHaveAttribute('data-status', 'loading', { timeout: 30_000 });
  const ratingValue = page.locator('.dive-popup-rating__value');
  const currentMonth = await page.evaluate(() => new Intl.DateTimeFormat('en', { month:'short' }).format(new Date()));
  await expect(ratingValue).toContainText(currentMonth);
  await expect(ratingValue).toContainText(/^(Challenging|Fair|Good|Excellent) in /);
  await expect(page.locator('.dive-popup-rating__score')).toHaveText(/^\d+$/);
  await expect(ratingValue).not.toContainText('nearby estimate');
  await expectMapViewUnchanged(page, before, after);
});

test('Fish aggregate zooms instead of opening a details popup', async ({ page }) => {
  await addFixture(page, 'fish-aggregate', { id: 'fish-aggregate', lat: -5.7, lng: 131, count: 9 });
  const before = await mapState(page);
  await clickFixture(page, 'fish-aggregate');
  await expect.poll(async () => (await mapState(page)).zoom).toBeGreaterThan(before.zoom);
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
});

test('individual Fish feature opens details without aggregate zoom', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'fish-point', { id: 'fish-single', lat: -5.7, lng: 131 });
  const before = await mapState(page);
  await clickFixture(page, 'fish-single');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  const after = await mapState(page);
  await expectMapViewUnchanged(page, before, after);
  expect(after.popup.type).toBe('fish');
});

for (const type of ['fish-point', 'coral-point', 'coral-grid', 'dive-site']) {
  test(`${type} keeps its pointer when the safe area displaces its popup`, async ({ page }) => {
    await setMapView(page, -5.7, 131, 14);
    // A larger inset deterministically exercises vertical correction without
    // depending on translated control widths or the legend's collapsed state.
    await page.addStyleTag({ content: ':root { --map-safe-area-top:180px !important; }' });
    const location = await page.evaluate(() => {
      const map = window.__DIVEATLAS_TEST__.map;
      const point = map.containerPointToLatLng([700, 68]);
      return { lat: point.lat, lng: point.lng };
    });
    await addFixture(page, type, { id: 'displaced-popup', ...location });
    await clickFixture(page, 'displaced-popup');
    const popup = page.locator('.leaflet-popup');
    await expect(popup).toBeVisible();
    await expect(popup).toHaveClass(/diveatlas-popup-offset/);
    await expect(popup).toHaveClass(/diveatlas-popup-below/);
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      // Inspect the painted surface, rather than the legacy transparent tip:
      // its mask must include both the body and a visible pointer outside it.
      const material = await popup.locator('.leaflet-popup-content-wrapper').evaluate(element => {
        const body = getComputedStyle(element);
        const surface = getComputedStyle(element, '::before');
        return {
          background: body.backgroundColor,
          masks: surface.maskImage,
          // Refracting glass paints its tint as an image that thins over the rim.
          surfaceTinted: surface.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
            (element.hasAttribute('data-lg-refract') && /url\("(blob|data):/.test(surface.backgroundImage)),
          surfaceDisplay: surface.display,
          surfaceTop: parseFloat(surface.top),
          surfaceHeight: parseFloat(surface.height),
          bodyHeight: element.clientHeight
        };
      });
      expect(material.background).toBe('rgba(0, 0, 0, 0)');
      await expect(popup.locator('.leaflet-popup-content-wrapper')).toHaveCSS('box-shadow', 'none');
      expect(material.masks.match(/url\(/g)).toHaveLength(2);
      expect(material.surfaceTinted).toBe(true);
      expect(material.surfaceDisplay).not.toBe('none');
      expect(material.surfaceTop).toBeLessThan(0);
      expect(material.surfaceHeight).toBeGreaterThan(material.bodyHeight);
    }
  });
}

test('hidden Coral grid geometry is not clickable after its layer is turned off', async ({ page }) => {
  await addFixture(page, 'coral-grid', { id: 'hidden-grid', lat: -5.7, lng: 131 });
  const point = await fixturePoint(page, 'hidden-grid');
  await expect(page.locator('#speciesLayerToggle')).toBeChecked();
  await page.locator('label[for="speciesLayerToggle"]').click();
  await page.mouse.click(point.x, point.y);
  await waitForClickResolution(page);
  // This contract is specifically that disabling Coral removes Coral-grid
  // hit targets, regardless of any map inspection state.
  expect((await mapState(page)).popup?.type).not.toBe('coral-grid');
});

test('empty-ocean left click does not open Depth Inspection', async ({ page }) => {
  const map = page.locator('#map');
  const bounds = await map.boundingBox();
  await page.mouse.click(bounds.x + bounds.width * 0.55, bounds.y + bounds.height * 0.48);
  await waitForClickResolution(page);
  // Left click must not start the right-click-only depth inspection flow.
  expect((await mapState(page)).popup?.type).not.toBe('depth');
});

test('desktop right click on ocean opens Depth Inspection', async ({ page }) => {
  const map = page.locator('#map');
  const bounds = await map.boundingBox();
  const before = await mapState(page);
  await page.mouse.click(bounds.x + bounds.width * 0.52, bounds.y + bounds.height * 0.48, { button: 'right' });
  await expect(page.locator('.leaflet-popup')).toBeVisible({ timeout: 5000 });
  const after = await mapState(page);
  expect(after.popup.type).toBe('depth');
  await expectMapViewUnchanged(page, before, after);
});

test('right click outside the map keeps normal browser context-menu behavior', async ({ page }) => {
  const prevented = await page.locator('#topMenuBar').evaluate(element => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
});

test('hover tooltip near top edge appears below and never moves the map', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'hover-top', map.width * 0.55, 68);
  const before = await mapState(page);
  const point = await fixturePoint(page, 'hover-top');
  await page.mouse.move(point.x, point.y);
  const tooltip = page.locator('.leaflet-tooltip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveClass(/leaflet-tooltip-bottom/);
  const afterHover = await mapState(page);
  expect(afterHover.center).toEqual(before.center);
  expect(afterHover.zoom).toBe(before.zoom);
  // Placement is the contract here. Tight text screenshots differ by a pixel
  // between Chromium/font builds even when the tooltip is positioned correctly.
  const bounds = await tooltip.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(point.y);
  expect(bounds.x).toBeGreaterThanOrEqual(map.x);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(map.x + map.width);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(map.y + map.height);
  await expect(tooltip).toContainText('hover-top');
  await page.mouse.move(map.x + map.width - 40, map.y + map.height - 45);
  await expect(tooltip).toHaveCount(0);
  expect((await mapState(page)).center).toEqual(before.center);
});

test('top-edge popup is below its anchor on its first visible frame', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'popup-top', map.width * 0.52, 68);
  const point = await fixturePoint(page, 'popup-top');
  await page.mouse.click(point.x, point.y);
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toBeVisible();
  await expect(popup).toHaveClass(/diveatlas-popup-below/);
  const state = await mapState(page);
  expect(state.popup.arrowSide).toBe('top');
  const firstVisible = await page.evaluate(() => window.__firstVisiblePopup || null);
  if (firstVisible) {
    expect(firstVisible.className).toContain('diveatlas-popup-below');
    expect(firstVisible.arrowSide).toBe('top');
  }
  await stabilizeDiveRatingScreenshot(page, { minimumPopupHeight:165 });
  await expect(popup).toHaveScreenshot('popup-below-anchor.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.12
  });
});

test('right-edge popup shifts its body while its anchor remains fixed', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'popup-right', map.width - 8, map.height * 0.46);
  const pointBefore = await fixturePoint(page, 'popup-right');
  await page.mouse.click(pointBefore.x, pointBefore.y);
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toBeVisible();
  const bounds = await popup.boundingBox();
  const mapBounds = await page.locator('#map').boundingBox();
  const pointAfter = await fixturePoint(page, 'popup-right');
  expect(bounds.x).toBeGreaterThanOrEqual(mapBounds.x - 1);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width + 1);
  expect(Math.abs(pointAfter.x - pointBefore.x)).toBeLessThan(1);
  const popupState = (await mapState(page)).popup;
  expect(popupState.arrowSide).toBe('top');
  expect(Math.abs(popupState.arrowX - popupState.anchorX)).toBeLessThan(14);
  await stabilizeDiveRatingScreenshot(page);
  await expect(popup).toHaveScreenshot('popup-shifted-from-right-edge.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.12
  });
});

test('left-edge popup shifts its body while its anchor remains fixed', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'popup-left', 8, map.height * 0.46);
  const pointBefore = await fixturePoint(page, 'popup-left');
  await page.mouse.click(pointBefore.x, pointBefore.y);
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toBeVisible();
  const bounds = await popup.boundingBox();
  const mapBounds = await page.locator('#map').boundingBox();
  const pointAfter = await fixturePoint(page, 'popup-left');
  expect(bounds.x).toBeGreaterThanOrEqual(mapBounds.x - 1);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width + 1);
  expect(Math.abs(pointAfter.x - pointBefore.x)).toBeLessThan(1);
  const popupState = (await mapState(page)).popup;
  expect(Math.abs(popupState.arrowX - popupState.anchorX)).toBeLessThan(14);
});

test('popup near the bottom edge flips above its anchor when below has no space', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'popup-bottom', map.width * 0.52, map.height - 25);
  const point = await fixturePoint(page, 'popup-bottom');
  await page.mouse.click(point.x, point.y);
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toBeVisible();
  const state = await mapState(page);
  expect(state.popup.below).toBe(false);
  expect(state.popup.arrowSide).toBe('bottom');
  const popupBounds = await popup.boundingBox();
  const mapBounds = await page.locator('#map').boundingBox();
  expect(popupBounds.y).toBeGreaterThanOrEqual(mapBounds.y - 1);
  expect(popupBounds.y + popupBounds.height).toBeLessThanOrEqual(mapBounds.y + mapBounds.height + 1);
});

test('opening a boundary popup never moves the map view', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'popup-autopan', map.width * 0.86, map.height * 0.50);
  const before = await mapState(page);
  const point = await fixturePoint(page, 'popup-autopan');
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect.poll(async () => (await mapState(page)).popup?.type).toBe('dive');
  const after = await mapState(page);
  expect(after.popup).not.toBeNull();
  await expectMapViewUnchanged(page, before, after);
});

test('popup closes when user navigation moves its anchor outside the usable viewport', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'dive-site', { id: 'anchor-owner', lat: -5.7, lng: 131 });
  await clickFixture(page, 'anchor-owner');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await setMapView(page, -40, 10, 5);
  await expect(page.locator('.leaflet-popup')).toHaveCount(0, { timeout: 4000 });
});

test('popup remains attached when zoom keeps its anchor inside the usable viewport', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'dive-site', { id: 'visible-anchor', lat: -5.7, lng: 131 });
  await clickFixture(page, 'visible-anchor');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  const initialZoom = await page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom());
  await page.evaluate(zoom => window.__DIVEATLAS_TEST__.map.setZoom(zoom, { animate:false }), initialZoom - 1);
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom())).toBeLessThan(initialZoom);
  await expect.poll(async () => (await mapState(page)).popup?.owner).toContain('visible-anchor');
  expect((await mapState(page)).popup.lifecycle).toBe('open');
  await page.evaluate(zoom => window.__DIVEATLAS_TEST__.map.setZoom(zoom, { animate:false }), initialZoom);
  await expect.poll(() => page.evaluate(() => window.__DIVEATLAS_TEST__.map.getZoom())).toBe(initialZoom);
  await expect.poll(async () => (await mapState(page)).popup?.owner).toContain('visible-anchor');
  expect((await mapState(page)).popup.lifecycle).toBe('open');
});

test('turning the owning Coral layer off closes its popup and clears hover state', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'coral-point', { id: 'coral-owner', lat: -5.7, lng: 131 });
  await clickFixture(page, 'coral-owner');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect(page.locator('#speciesLayerToggle')).toBeChecked();
  await page.locator('label[for="speciesLayerToggle"]').click();
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
});

test('grid popup stays attached when Coral changes from grid to point representation', async ({ page }) => {
  await addFixture(page, 'coral-grid', { id: 'coral-representation', lat: -5.7, lng: 131 });
  const before = await mapState(page);
  await clickFixture(page, 'coral-representation');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  const afterOpen = await mapState(page);
  expect(afterOpen.popup.type).toBe('coral-grid');
  await expectMapViewUnchanged(page, before, afterOpen);
  await setMapView(page, -5.7, 131, 14);
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect.poll(async () => (await mapState(page)).popup?.owner).toContain('coral-representation');
  expect((await mapState(page)).popup.type).toBe('coral-grid');
});

test('Coral overlay grid popup takes priority over tab map queries', async ({ page }) => {
  await setMapView(page, -5.7, 131, 9);
  await addFixture(page, 'coral-grid', { id: 'coral-priority', lat: -5.7, lng: 131 });

  for (const view of ['tide', 'currents', 'dive-experience-outlook', 'reef-survey-condition']) {
    const selected = await page.evaluate(value =>
      window.__DIVEATLAS_TEST__.selectEnvironmentalView(value), view);
    expect(selected, `could not select ${view}`).toBe(true);
    await expect(page.locator('.leaflet-popup')).toHaveCount(0);
    await clickFixture(page, 'coral-priority');
    await waitForClickResolution(page);
    await expect(page.locator('.leaflet-popup:visible')).toHaveCount(1);
    expect((await mapState(page)).popup.type).toBe('coral-grid');
  }
});

test('Reef extent popup takes priority over Reef Condition map queries', async ({ page }) => {
  await setMapView(page, -5.7, 131, 9);
  await page.evaluate(() => window.__DIVEATLAS_TEST__.addReefArea(-5.7, 131, 'reef-priority'));
  expect(await page.evaluate(() =>
    window.__DIVEATLAS_TEST__.selectEnvironmentalView('reef-survey-condition'))).toBe(true);
  await page.evaluate(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    const latlng = window.L.latLng(-5.7, 131);
    map.fire('click', { latlng, containerPoint: map.latLngToContainerPoint(latlng) });
  });
  await waitForClickResolution(page);
  await expect(page.locator('.leaflet-popup:visible')).toHaveCount(1);
  expect((await mapState(page)).popup.type).toBe('reef');
  await expect(page.locator('.leaflet-popup:visible')).toContainText('Coral reef extent');
});

test('Reef raster popup is available below vector zoom while a tab is selected', async ({ page }) => {
  // This contract checks raster hit testing and popup priority, not public R2
  // availability; keep the fixture deterministic so network latency cannot
  // prevent the interaction from being exercised.
  const opaqueTile = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=',
    'base64'
  );
  await page.route('**/reef_tiles/**', route => route.fulfill({
    status: 200,
    contentType: 'image/png',
    body: opaqueTile
  }));
  await setMapView(page, -0.04395, 127.08984, 5);
  await page.evaluate(() => window.__DIVEATLAS_TEST__.setLayerVisibility('reef', true));
  expect(await page.evaluate(() =>
    window.__DIVEATLAS_TEST__.selectEnvironmentalView('reef-survey-condition'))).toBe(true);
  await page.waitForFunction(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    const point = map.latLngToContainerPoint([-0.04395, 127.08984]);
    const rect = map.getContainer().getBoundingClientRect();
    const clientX = rect.left + point.x;
    const clientY = rect.top + point.y;
    return [...map.getContainer().querySelectorAll('.reef-raster-tiles .leaflet-tile')].some(tile => {
      const tileRect = tile.getBoundingClientRect();
      return tile.complete && clientX >= tileRect.left && clientX < tileRect.right &&
        clientY >= tileRect.top && clientY < tileRect.bottom;
    });
  });
  await page.evaluate(() => {
    const map = window.__DIVEATLAS_TEST__.map;
    const latlng = window.L.latLng(-0.04395, 127.08984);
    map.fire('click', { latlng, containerPoint: map.latLngToContainerPoint(latlng) });
  });
  await waitForClickResolution(page);
  await expect(page.locator('.leaflet-popup:visible')).toHaveCount(1);
  expect((await mapState(page)).popup.type).toBe('reef');
});

test('rapid popup replacement leaves the newer popup in control', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'dive-site', { id: 'popup-a', lat: -5.72, lng: 130.98 });
  await addFixture(page, 'dive-site', { id: 'popup-b', lat: -5.68, lng: 131.02 });
  await clickFixture(page, 'popup-a');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await page.locator('.leaflet-popup-close-button').click();
  await clickFixture(page, 'popup-b');
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await expect.poll(async () => (await mapState(page)).popup?.owner).toContain('popup-b');
  expect((await mapState(page)).popup.lifecycle).toBe('open');
});

test('popup below its anchor keeps its arrow above during dismissal', async ({ page }) => {
  const map = await page.locator('#map').boundingBox();
  await addDiveSiteAtScreenPoint(page, 'closing-arrow', map.width * 0.5, 68);
  const point = await fixturePoint(page, 'closing-arrow');
  await page.mouse.click(point.x, point.y);
  const popup = page.locator('.leaflet-popup');
  await expect(popup).toBeVisible();
  await expect(popup).toHaveClass(/diveatlas-popup-below/);
  await page.locator('.leaflet-popup-close-button').click();
  let closing;
  await expect.poll(async () => {
    closing = await mapState(page);
    return closing.popup?.lifecycle;
  }).toBe('closing');
  expect(closing.popup.below).toBe(true);
  expect(closing.popup.arrowSide).toBe('top');
});

test('one aggregate activation produces at most one semantic action', async ({ page }) => {
  await addFixture(page, 'aggregate', { id: 'single-action', lat: -5.7, lng: 131, count: 5 });
  await resetActionCount(page);
  await clickFixture(page, 'single-action', { clickCount: 1 });
  await waitForClickResolution(page);
  expect(await page.evaluate(() => window.__DIVEATLAS_TEST__.getActionCount())).toBeLessThanOrEqual(1);
});

test('shared zoom is serialized as an integer while map view stays unchanged', async ({ page }) => {
  const result = await page.evaluate(() => {
    const api = window.__DIVEATLAS_TEST__;
    const zoom = api.map.getZoom();
    const values = [2, 7.31, 7.69, 17].map(zoom => {
      const query = api.serializeShareState({ center:{ lat:0, lng:0 }, zoom, layers:{} });
      return new URLSearchParams(query).get('z');
    });
    return { values, zoom, after:api.map.getZoom() };
  });
  expect(result.values).toEqual(['2', '7', '8', '17']);
  expect(result.after).toBe(result.zoom);
});

test('compact share state round-trips aliases, map layers, selections, coordinates, and flow', async ({ page }) => {
  const result = await page.evaluate(() => {
    const source = {
      center: { lat:-0.55081, lng:130.70196 },
      zoom:15,
      layers:{ contours:false, currents:false, terrain:false, reef:true, species:false, fish:false, dive:true },
      view:'temperature',
      popup:{ layer:'currents', lat:-0.55297, lng:130.69799 },
      popupFlow:'ru',
      selections:{ month:7, temperatureDepth:0, currentDepth:'20' }
    };
    const serialized = window.__DIVEATLAS_TEST__.serializeShareState(source);
    const parsed = window.__DIVEATLAS_TEST__.parseShareUrl(`https://diveatlas.test/?${serialized}`);
    const reserialized = window.__DIVEATLAS_TEST__.serializeShareState(parsed);
    return { serialized, parsed, reserialized };
  });

  const params = new URLSearchParams(result.serialized);
  expect(params.get('g')).toMatch(/^[0-9a-z]{20}$/);
  expect(params.get('l')).toBe('r,d');
  expect(params.get('v')).toBe('t');
  expect(params.get('p')).toBe('c');
  expect(params.get('f')).toBe('ru');
  expect(params.get('m')).toBe('7');
  expect(params.get('td')).toBe('0');
  expect(params.get('cd')).toBe('20');
  for (const longKey of ['lat', 'lng', 'layers', 'view', 'popup', 'plat', 'plng', 'flow', 'month', 'temperatureDepth', 'currentDepth']) {
    expect(params.has(longKey), `${longKey} should use its compact representation`).toBe(false);
  }

  expect(result.parsed.center.lat).toBeCloseTo(-0.55081, 5);
  expect(result.parsed.center.lng).toBeCloseTo(130.70196, 5);
  expect(result.parsed.popup.layer).toBe('currents');
  expect(result.parsed.popup.lat).toBeCloseTo(-0.55297, 5);
  expect(result.parsed.popup.lng).toBeCloseTo(130.69799, 5);
  expect(result.parsed.layers).toMatchObject({ reef:true, dive:true, species:false });
  expect(result.parsed.view).toBe('temperature');
  expect(result.parsed.selections).toMatchObject({ month:7, temperatureDepth:0, currentDepth:'20' });
  expect(result.reserialized).toBe(result.serialized);
});

test('share preview shortens long site summaries and skips local image uploads', async ({ page }) => {
  await setMapView(page, -5.7, 131, 14);
  await addFixture(page, 'dive-site', { id: 'long-share-summary', lat: -5.7, lng: 131 });
  await clickFixture(page, 'long-share-summary');
  const sitePopup = page.locator('.leaflet-popup.dive-site-popup');
  await expect(sitePopup).toBeVisible();
  // Let the published-summary loader finish before adding test-only popup
  // content; otherwise its async render can replace this summary while Share
  // is building the preview.
  await expect.poll(() => sitePopup.evaluate(popup => {
    const summarySlot = popup.querySelector('.dive-popup-summary-slot');
    return !summarySlot || summarySlot.dataset.loaded === 'true';
  })).toBe(true);
  const longSummary = 'The SSI MyDiveGuide profile snapshot reports a maximum depth of 20 meters and lists advanced difficulty for this remote reef dive site.';
  await sitePopup.locator('.leaflet-popup-content').evaluate((content, text) => {
    let summary = content.querySelector('.dive-popup-summary');
    if (!summary) {
      summary = document.createElement('div');
      summary.className = 'dive-popup-summary';
      content.append(summary);
    }
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    summary.replaceChildren(paragraph);
  }, longSummary);

  const previewRequests = [];
  await page.route('https://share.diveatlas.site/map-preview-upload/**', async route => {
    const request = route.request();
    previewRequests.push({ method:request.method(), url:request.url() });
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status:204, headers:{
        'Access-Control-Allow-Origin':'*',
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'Content-Type'
      } });
    }
    return route.fulfill({ status:201, headers:{ 'Access-Control-Allow-Origin':'*' } });
  });

  const sheetShareButton = sitePopup.locator('.diveatlas-sheet-share-button');
  if (await sheetShareButton.count()) await sheetShareButton.click();
  else await page.locator('#shareMapButton').click();
  const dialog = page.locator('#shareDialog');
  await expect(dialog).toBeVisible();
  const preview = page.locator('#sharePreviewPopupData');
  await expect(preview).toBeVisible();
  const summaryText = await preview.locator('li').filter({ hasText: 'The SSI MyDiveGuide' }).innerText();
  expect(Array.from(summaryText).length).toBeLessThanOrEqual(72);
  expect(summaryText).toMatch(/…$/);
  expect(await preview.locator('li').count()).toBeLessThanOrEqual(4);
  const previewBounds = await page.evaluate(() => {
    const frame = document.querySelector('#sharePreviewFrame').getBoundingClientRect();
    const card = document.querySelector('#sharePreviewPopupData').getBoundingClientRect();
    return { frame, card, scrollHeight:document.querySelector('#sharePreviewPopupData').scrollHeight,
      clientHeight:document.querySelector('#sharePreviewPopupData').clientHeight };
  });
  expect(previewBounds.card.left).toBeGreaterThanOrEqual(previewBounds.frame.left);
  expect(previewBounds.card.right).toBeLessThanOrEqual(previewBounds.frame.right);
  expect(previewBounds.card.top).toBeGreaterThanOrEqual(previewBounds.frame.top);
  expect(previewBounds.card.bottom).toBeLessThanOrEqual(previewBounds.frame.bottom);
  expect(previewBounds.scrollHeight).toBeLessThanOrEqual(previewBounds.clientHeight);
  expect(previewRequests).toEqual([]);

  await expectSharePreviewToScaleOnResize(page);

  const previewCopyButton = dialog.locator('#sharePreviewCopyButton');
  await expect(previewCopyButton).toHaveCSS('display', 'flex');
  await page.locator('#sharePreviewFrame').hover({ position:{ x:20, y:20 } });
  await expect(previewCopyButton).toHaveCSS('opacity', '1');
  await previewCopyButton.locator('.share-preview-copy-content').click();
  await expect(page.locator('#shareStatus')).toContainText(/copied/i);
  await expect(previewCopyButton).toContainText(/copied/i);
  expect(previewRequests).toEqual([]);
});

test('share preview image generation waits until a share action is clicked', async ({ page }) => {
  await setMapView(page, -5.7, 131, 8);
  const previewRequests = [];
  await page.route('https://share.diveatlas.site/map-preview-upload/**', async route => {
    const request = route.request();
    const method = request.method();
    const body = method === 'POST' ? request.postDataBuffer() : null;
    previewRequests.push({
      method,
      url:request.url(),
      contentType:request.headers()['content-type'] || '',
      bodyPrefix:body?.subarray(0, 3).toString('hex') || '',
      bodySize:body?.length || 0
    });
    if (method === 'OPTIONS') {
      return route.fulfill({ status:204, headers:{
        'Access-Control-Allow-Origin':'*',
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'Content-Type'
      } });
    }
    return route.fulfill({ status:method === 'POST' ? 201 : 503, headers:{ 'Access-Control-Allow-Origin':'*' } });
  });

  await page.evaluate(() => document.querySelector('#shareMapButton').click());
  const dialog = page.locator('#shareDialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#sharePreviewMapSnapshot')).toBeVisible();
  expect(previewRequests).toEqual([]);

  await dialog.locator('#shareCopyButton').click();
  await expect.poll(() => page.locator('#shareStatus').innerText()).toMatch(/copied/i);
  await expect.poll(() => previewRequests.some(request => request.method === 'POST')).toBe(true);
  expect(previewRequests.map(request => request.method)).toEqual(['POST']);
  const upload = previewRequests[0];
  const uploadUrl = new URL(upload.url);
  expect(upload.contentType).toBe('image/jpeg');
  expect(upload.bodyPrefix).toBe('ffd8ff');
  expect(upload.bodySize).toBeGreaterThan(0);
  expect(uploadUrl.searchParams.get('replace')).toBe('1');
  expect(uploadUrl.searchParams.has('render')).toBe(false);
});

test('mobile share preview uses a landscape view without moving the live map', async ({ page }) => {
  await page.setViewportSize({ width:390, height:844 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
    window.__DIVEATLAS_TEST__.map.invalidateSize({ animate:false });
    requestAnimationFrame(resolve);
  })));
  await setMapView(page, -5.7, 131, 8);
  await page.evaluate(() => {
    window.__sharePreviewMapChanges = [];
    const map = window.__DIVEATLAS_TEST__.map;
    map.on('zoomend moveend', event => {
      window.__sharePreviewMapChanges.push({ type:event.type, zoom:map.getZoom() });
    });
  });

  await page.evaluate(() => document.querySelector('#shareMapButton').click());
  await expect(page.locator('#sharePreviewMapSnapshot')).toBeVisible();
  await page.route('https://share.diveatlas.site/map-preview-upload/**', async route => {
    const request = route.request();
    return route.fulfill({ status:request.method() === 'POST' ? 201 : 404, headers:{ 'Access-Control-Allow-Origin':'*' } });
  });
  await page.locator('#shareCopyButton').click();
  await expect.poll(() => page.evaluate(() => window.__sharePreviewMapChanges.length)).toBe(0);
  const geometry = await page.evaluate(() => {
    const frame = document.querySelector('#sharePreviewFrame').getBoundingClientRect();
    return {
      frameAspect:frame.width / frame.height,
      zoom:window.__DIVEATLAS_TEST__.map.getZoom(),
      changes:window.__sharePreviewMapChanges
    };
  });

  expect(geometry.frameAspect).toBeCloseTo(1200 / 630, 1);
  expect(geometry.changes).toEqual([]);
  expect(geometry.zoom).toBe(8);
  await expectSharePreviewToScaleOnResize(page);
});

test(desktopShareDiscoveryTestTitle, async ({ page }) => {
  const shareButton = page.locator('#shareMapButton');
  const discoveryIcon = shareButton.locator('.share-discovery-mark');
  await expect(discoveryIcon).toBeVisible();
  await expect(discoveryIcon).toHaveClass(/share-action-icon--telegram/);
  await expect(shareButton).toHaveClass(/is-share-discovery-active/);

  // Give the clock protocol call a small cushion so pauseAt cannot target a time
  // that has already passed while the browser round-trip is in flight.
  const currentTime = await page.evaluate(() => Date.now() + 1_000);
  await page.clock.pauseAt(currentTime);
  await page.clock.runFor(3_500);
  await expect(discoveryIcon).toHaveCount(0);
  await page.clock.runFor(26_500);

  await expect(discoveryIcon).toBeVisible();
  await expect(discoveryIcon).toHaveClass(/share-action-icon--facebook/);
  await expect(shareButton).toHaveClass(/is-share-discovery-active/);
});

test('legacy long-form share URLs remain readable and preserve a site popup flow', async ({ page }) => {
  const parsed = await page.evaluate(() => window.__DIVEATLAS_TEST__.parseShareUrl(
    'https://diveatlas.test/?lat=-0.550810&lng=130.701964&z=15&layers=reef,dive&view=dive-experience-outlook&site=site-123&popup=currents&plat=-0.552975&plng=130.697998&flow=sru&month=7&currentDepth=20'
  ));

  expect(parsed.center.lat).toBeCloseTo(-0.55081, 5);
  expect(parsed.center.lng).toBeCloseTo(130.701964, 5);
  expect(parsed.layers).toMatchObject({ reef:true, dive:true });
  expect(parsed.view).toBe('dive-experience-outlook');
  expect(parsed.popup).toEqual({ layer:'currents', lat:-0.552975, lng:130.697998 });
  expect(parsed.requestedSiteId).toBe('site-123');
  expect(parsed.popupFlow).toMatchObject({ id:'sru', parentLayer:'dive-rating', childLayer:'currents', siteAncestor:true });

  const reserialized = new URLSearchParams(await page.evaluate(state =>
    window.__DIVEATLAS_TEST__.serializeShareState(state, { includeSite:false }), parsed
  ));
  expect(reserialized.get('f')).toBe('sru');
  expect(reserialized.get('p')).toBe('c');
  expect(reserialized.get('g')).toMatch(/^[0-9a-z]{20}$/);
});

test('all supported popup flow codes decode to their declared parent and child', async ({ page }) => {
  const flows = [
    ['rt', 'dive-rating', 'temperature', false], ['rc', 'dive-rating', 'water-clarity', false],
    ['ru', 'dive-rating', 'currents', false], ['rw', 'dive-rating', 'waves', false],
    ['ct', 'dive-conditions', 'temperature', false], ['cc', 'dive-conditions', 'water-clarity', false],
    ['cu', 'dive-conditions', 'currents', false], ['cw', 'dive-conditions', 'waves', false],
    ['srt', 'dive-rating', 'temperature', true], ['src', 'dive-rating', 'water-clarity', true],
    ['sru', 'dive-rating', 'currents', true], ['srw', 'dive-rating', 'waves', true],
    ['sct', 'dive-conditions', 'temperature', true], ['scc', 'dive-conditions', 'water-clarity', true],
    ['scu', 'dive-conditions', 'currents', true], ['scw', 'dive-conditions', 'waves', true]
  ];
  const decoded = await page.evaluate(cases => cases.map(([id, parentLayer, childLayer, siteAncestor]) => {
    const coordinateQuery = new URLSearchParams(window.__DIVEATLAS_TEST__.serializeShareState({
      center:{ lat:0, lng:0 }, popup:{ layer:childLayer, lat:0, lng:0 }, zoom:8, layers:{}
    }));
    const params = new URLSearchParams({ p:coordinateQuery.get('p'), f:id, g:coordinateQuery.get('g') });
    if (siteAncestor) params.set('s', 'site-123');
    const state = window.__DIVEATLAS_TEST__.parseShareUrl(`https://diveatlas.test/?${params}`);
    return { expected:{ id, parentLayer, childLayer, siteAncestor }, actual:state.popupFlow || null };
  }), flows);

  for (const { expected, actual } of decoded) {
    expect(actual).toMatchObject(expected);
  }
});

test('invalid packed coordinates fall back to valid legacy coordinates', async ({ page }) => {
  const parsed = await page.evaluate(() => window.__DIVEATLAS_TEST__.parseShareUrl(
    'https://diveatlas.test/?g=invalid&lat=0&lng=180&z=8&popup=currents&plat=-90&plng=-180'
  ));

  expect(parsed.center).toEqual({ lat:0, lng:180 });
  expect(parsed.popup).toEqual({ layer:'currents', lat:-90, lng:-180 });
});

test('packed coordinates retain zero and geographic boundary values within quantization precision', async ({ page }) => {
  const results = await page.evaluate(() => {
    const serialize = window.__DIVEATLAS_TEST__.serializeShareState;
    const parse = window.__DIVEATLAS_TEST__.parseShareUrl;
    return [[0, 0], [90, 180], [-90, -180], [12.345678, 179.999999]].map(([lat, lng]) => {
      const query = serialize({ center:{ lat, lng }, zoom:8, layers:{} });
      return { expected:{ lat, lng }, actual:parse(`https://diveatlas.test/?${query}`).center };
    });
  });

  for (const { expected, actual } of results) {
    expect(actual.lat).toBeCloseTo(expected.lat, 4);
    const normalizedLongitude = ((expected.lng + 180) % 360 + 360) % 360 - 180;
    expect(actual.lng).toBeCloseTo(normalizedLongitude, 4);
  }
});

test('the map starts with no CDN or font host reachable, from the site\'s own libraries and fonts', async ({ page }) => {
  // This later route wins over openMap's: any CDN request now fails.
  const cdnRequests = [];
  await page.route(/^https:\/\/(unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//, route => {
    cdnRequests.push(route.request().url());
    return route.fulfill({ status:503, contentType:'text/plain', body:'unavailable' });
  });
  // Not reload(): the app has since rewritten the URL without the test flag.
  await page.goto(MAP_URL);
  await expect.poll(() => page.evaluate(() => Boolean(window.__DIVEATLAS_TEST__?.map))).toBe(true);
  expect(await page.evaluate(() => [window.L.version, typeof window.maplibregl?.Map, typeof window.L.maplibreGL]))
    .toEqual(['1.9.4', 'function', 'function']);
  expect(await page.evaluate(() => [...document.styleSheets]
    .filter(sheet => /\/vendor\/(leaflet|maplibre-gl)@[^/]+\/[a-z-]+\.css$/.test(sheet.href || '') && sheet.cssRules.length > 0)
    .map(sheet => new URL(sheet.href).pathname).sort()))
    .toEqual(['/vendor/leaflet@1.9.4/leaflet.css', '/vendor/maplibre-gl@5.24.1/maplibre-gl.css']);
  expect(await page.evaluate(() => document.fonts.load('500 14px Outfit').then(faces => faces.length > 0))).toBe(true);
  expect(cdnRequests).toEqual([]);
});

test('the terrain manifest loads only when terrain is first shown', async ({ page }) => {
  const manifestRequests = [];
  page.on('request', request => { if (request.url().includes('terrain_manifest.js')) manifestRequests.push(request.url()); });
  await page.goto(MAP_URL);
  await expect.poll(() => page.evaluate(() => Boolean(window.__DIVEATLAS_TEST__?.map))).toBe(true);
  expect(manifestRequests).toEqual([]);
  expect(await page.evaluate(() => window.DIVEATLAS_TERRAIN_MANIFEST)).toBeUndefined();
  await page.evaluate(() => {
    const toggle = document.getElementById('terrainLayerToggle');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles:true }));
  });
  await expect.poll(() => manifestRequests.length).toBe(1);
  await expect.poll(() => page.locator('.terrain-tiles').count()).toBeGreaterThan(0);
  await expect(page.locator('#terrainLayerToggle')).toHaveAttribute('aria-busy', 'false');
});

test('large data manifests stay off the startup path until their layer needs them', async ({ page }) => {
  const manifests = [];
  page.on('request', request => {
    const name = new URL(request.url()).pathname.split('/').pop();
    if (/^(terrain|reef_vector|coral_occurrence)_manifest\.js$/.test(name)) manifests.push(name);
  });
  await page.goto(MAP_URL);
  await expect.poll(() => page.evaluate(() => Boolean(window.__DIVEATLAS_TEST__?.map))).toBe(true);
  // Reef starts on, so its manifest loads without blocking the page; the
  // terrain and coral occurrence manifests wait for their layers.
  await expect.poll(() => manifests).toEqual(['reef_vector_manifest.js']);
  expect(await page.evaluate(() => [...document.querySelectorAll('script[src*="_manifest.js"]:not([type="text/plain"])')]
    .map(script => new URL(script.src).pathname.split('/').pop()).sort()))
    .toEqual(['bathymetry_manifest.js', 'reef_raster_manifest.js']);
});
