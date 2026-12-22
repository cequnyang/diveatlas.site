(function exposeDataAssets(root) {
  const configuredBase = root.DIVEATLAS_DATA_ASSET_BASE_URL;
  let externalBase = null;
  // The site root, taken from where this script was loaded, so that pages at
  // any depth agree on where data/ lives, also under a hosting subpath.
  const scriptUrl = document.currentScript?.src;
  const appRoot = () => new URL(scriptUrl ? '../' : './', scriptUrl || document.baseURI);
  if (configuredBase !== null && configuredBase !== undefined && configuredBase !== '') {
    const base = new URL(configuredBase, document.baseURI);
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || !base.pathname.endsWith('/')) {
      throw new Error('External DiveAtlas data requires an HTTPS base URL ending in /.');
    }
    externalBase = base;
  }

  function dataAssetUrl(path) {
    if (typeof path !== 'string' || !path || path.startsWith('/') || path.includes('\\')) {
      throw new TypeError('Data asset paths must be non-empty relative paths.');
    }
    const suffixIndex = path.search(/[?#]/);
    const assetPath = suffixIndex < 0 ? path : path.slice(0, suffixIndex);
    const suffix = suffixIndex < 0 ? '' : path.slice(suffixIndex);
    const segments = assetPath.split('/');
    if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
      throw new TypeError('Data asset paths cannot contain empty or traversal segments.');
    }
    const base = externalBase || appRoot();
    const releasePath = externalBase ? releaseDataPath(assetPath) : assetPath;
    return new URL(releasePath.split('/').map(encodeURIComponent).join('/') + suffix, base).href;
  }

  // R2 objects are immutable, so refreshed per-site records and detail-page
  // recommendations are published under a new release directory. Local
  // development keeps serving the authored v1/v2 paths from data/.
  function releaseDataPath(assetPath) {
    return assetPath
      .replace(/^data\/dive-site-details\/v1\/([0-9a-f-]{36}\.json)$/i, 'data/dive-site-details/v9/$1')
      .replace(/^data\/dive-site-details\/v2\/(recommendations(?:-\d{4})?\.json)$/, 'data/dive-site-details/v9/$1');
  }

  // The data/... part of an app-owned data URL, or null. /data/... counts from
  // the site root; a page's own relative data/... counts from its directory.
  function appDataPath(url) {
    if (url.origin !== location.origin) return null;
    const directory = [appRoot(), new URL('./', document.baseURI)]
      .find(base => url.pathname.startsWith(`${base.pathname}data/`));
    return directory ? url.pathname.slice(directory.pathname.length) + url.search + url.hash : null;
  }

  root.DiveAtlasDataAssets = Object.freeze({
    external: externalBase !== null,
    url: dataAssetUrl,
    baseUrl: externalBase?.href || null
  });

  if (!externalBase) return;

  // Data URLs are authored as same-origin paths throughout this classic-script app.
  // Rewrite only app-owned data paths so application code and third-party requests stay local.
  const originalFetch = root.fetch.bind(root);
  root.fetch = (input, init) => {
    if (typeof input === 'string' || input instanceof URL) {
      const relative = appDataPath(new URL(input, document.baseURI));
      if (relative) return originalFetch(dataAssetUrl(relative), init);
    }
    if (input instanceof root.Request) {
      const relative = appDataPath(new URL(input.url));
      if (relative) return originalFetch(new root.Request(dataAssetUrl(relative), input), init);
    }
    return originalFetch(input, init);
  };

  const imageSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  if (imageSrc?.get && imageSrc?.set) {
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: imageSrc.configurable,
      enumerable: imageSrc.enumerable,
      get: imageSrc.get,
      set(value) { imageSrc.set.call(this, rewriteDataUrl(value)); }
    });
  }

  const scriptSrc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
  if (scriptSrc?.get && scriptSrc?.set) {
    Object.defineProperty(HTMLScriptElement.prototype, 'src', {
      configurable: scriptSrc.configurable,
      enumerable: scriptSrc.enumerable,
      get: scriptSrc.get,
      set(value) { scriptSrc.set.call(this, rewriteDataUrl(value)); }
    });
  }

  function rewriteDataUrl(value) {
    const relative = appDataPath(new URL(value, document.baseURI));
    return relative ? dataAssetUrl(relative) : value;
  }
})(typeof window === 'undefined' ? globalThis : window);
