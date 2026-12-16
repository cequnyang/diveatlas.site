// Saved trips as GPX 1.1 waypoints, for map and GPS apps (Google My Maps,
// Organic Maps, Garmin, Gaia GPS...). js/saved-trips.js loads this on first
// use. Everything runs in the browser; nothing is uploaded.
(() => {
  'use strict';
  const SITE = 'https://diveatlas.site';
  // XML 1.0 forbids most control characters, even escaped.
  const xml = value => String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const coordinate = value => Number(value).toFixed(6).replace(/\.?0+$/, '');
  const siteUrl = site => `${SITE}/?site=${encodeURIComponent(site.id)}&lat=${coordinate(site.lat)}&lng=${coordinate(site.lng)}&z=14`;

  function toGpx(trip, {now = new Date()} = {}) {
    const sites = (trip.sites || []).filter(site => Number.isFinite(site.lat) && Number.isFinite(site.lng));
    const waypoints = sites.map(site => [
      `  <wpt lat="${coordinate(site.lat)}" lon="${coordinate(site.lng)}">`,
      `    <name>${xml(site.name)}</name>`,
      site.location ? `    <desc>${xml(site.location)}</desc>` : '',
      `    <link href="${xml(siteUrl(site))}"><text>DiveAtlas</text></link>`,
      '    <sym>Diver Down Flag 1</sym>',
      '    <type>Dive site</type>',
      '  </wpt>'
    ].filter(Boolean).join('\n'));
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<gpx version="1.1" creator="DiveAtlas ${SITE}/" xmlns="http://www.topografix.com/GPX/1/1">`,
      '  <metadata>',
      `    <name>${xml(trip.name)}</name>`,
      `    <link href="${SITE}/"><text>DiveAtlas</text></link>`,
      `    <time>${now.toISOString().replace(/\.\d{3}Z$/, 'Z')}</time>`,
      '  </metadata>',
      ...waypoints,
      '</gpx>',
      ''
    ].join('\n');
  }

  // The trip name, without characters that file systems reject.
  function fileName(trip) {
    const base = String(trip.name ?? '').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    return `${base || 'DiveAtlas trip'}.gpx`;
  }

  function download(trip) {
    const url = URL.createObjectURL(new Blob([toGpx(trip)], {type:'application/gpx+xml'}));
    const link = Object.assign(document.createElement('a'), {href:url, download:fileName(trip)});
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const api = {toGpx, fileName, download};
  if (typeof window !== 'undefined') window.DiveAtlasTripGpx = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
