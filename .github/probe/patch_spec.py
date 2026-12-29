p = 'tests/e2e/destination-labels.spec.js'
s = open(p, encoding='utf-8').read()
marker = "      expect(await clipped()).toEqual([]);\n      await rows.first().locator('a').tap();"
assert marker in s
new = """      const requested = [];
      page.on('request', request => { if (/site-months|destination-popups|catalog|\\.json/.test(request.url())) requested.push((Date.now() % 100000) + ' ' + request.url().replace(/^.*\\/\\/[^/]+/, '').slice(0, 90)); });
      const started = Date.now();
      try { expect(await clipped()).toEqual([]); }
      catch (error) {
        console.log('DIAG after ' + (Date.now() - started) + 'ms: ' + String(error.message).slice(0, 120));
        console.log('DIAG popups: ' + await page.evaluate(() => [...document.querySelectorAll('.leaflet-popup, .destination-popup, .dive-site-popup')].map(e => e.className.slice(0, 60) + ' inContent=' + Boolean(e.closest('.leaflet-popup-content'))).join(' | ')));
        console.log('DIAG requests: ' + requested.join(' ; '));
        throw error;
      }
      await rows.first().locator('a').tap();"""
open(p, 'w', encoding='utf-8').write(s.replace(marker, new, 1))
