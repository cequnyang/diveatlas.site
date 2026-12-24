// The destination popup's own data, one small file per destination
// (datasets/destination-popups/, written by tools/destination_popups.py), fetched
// when its popup opens or its list row is pointed at.
(function (root) {
  'use strict';
  // Rewritten by tools/destination_popups.py: the version of all the files.
  const DATA_VERSION = '431776cfde13800f';
  const files = new Map();
  const loading = new Map();
  const name = path => `${path.replace(/\//g, '--')}.json`;

  // The destination's data (path is the index's p), null when it could not be
  // read, undefined while it has not been asked for or is on its way.
  const peek = path => files.get(path);
  // A failed load answers null, and is tried again the next time.
  function load(path) {
    if (files.get(path)) return Promise.resolve(files.get(path));
    if (!loading.has(path)) {
      files.delete(path);
      loading.set(path, fetch(`/datasets/destination-popups/${name(path)}?v=${DATA_VERSION}`)
        .then(response => response.ok ? response.json() : Promise.reject(new Error(response.status)))
        .catch(() => null)
        .then(data => { files.set(path, data); loading.delete(path); return data; }));
    }
    return loading.get(path);
  }

  const api = { DATA_VERSION, peek, load };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasDestinationPopups = api;
})(typeof window === 'object' ? window : globalThis);
