'use strict';
// The icon rewrites packaging applies to a page (tools/site_header_assets.py,
// install_static_icons and install_inline_icons), for the test server.
// tests/unit/static-icons.test.js keeps the two the same.
const fs = require('node:fs');
const path = require('node:path');
const swaps = require('./static_icon_swaps.json');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const SPRITE_USE = /<use href="\/assets\/icons\.svg\?v=[0-9a-f]+#([a-z0-9-]+)"/.source;
const NOT_MARKUP = /(<(?:script|template)\b[\s\S]*?<\/(?:script|template)\s*>|<!--[\s\S]*?-->)/.source;
const HEADER_SCRIPT = /<script\b[^>]*src="\/js\/(?:site-header|seo-page-controls|seo-browse-header)\.js/;

function swapStaticIcons(markup) {
  let swapped = markup;
  for (const [old, next] of swaps) swapped = swapped.replaceAll(old, () => next);
  return swapped;
}

function inlineIcons(markup) {
  if (markup.includes('class="icon-inline-symbols"')) return markup;
  const body = [...markup.matchAll(new RegExp(`${NOT_MARKUP}|<body\\b[^>]*>`, 'gi'))].find(match => !match[1]);
  if (!body) return markup;
  const header = HEADER_SCRIPT.test(markup)
    ? [...read('js/site-header.js').matchAll(new RegExp(SPRITE_USE, 'g'))].map(match => match[1]) : [];
  const names = new Set(header);
  const local = markup.replace(new RegExp(`${NOT_MARKUP}|${SPRITE_USE}`, 'gi'), (all, skipped, name) => {
    if (skipped) return all;
    names.add(name);
    return `<use href="#icon-${name}"`;
  });
  if (!names.size) return local;
  const sprite = read('assets/icons.svg');
  const symbols = [...names].sort().map(name => sprite.match(new RegExp(`<symbol id="${name}"[\\s\\S]*?</symbol>`))[0]
    .split(/\r?\n/).map(line => line.trim()).join('').replace(`id="${name}"`, `id="icon-${name}"`)).join('');
  const holder = `\n<svg class="icon-inline-symbols" width="0" height="0" style="position:absolute;overflow:hidden" aria-hidden="true">${symbols}</svg>`;
  // The holder goes after <body>; nothing before it has changed length except icon references.
  const at = local.indexOf(body[0]) + body[0].length;
  return local.slice(0, at) + holder + local.slice(at);
}

function installStaticIcons(markup) {
  const swapped = swapStaticIcons(markup);
  const result = inlineIcons(swapped);
  // The sizes are in site-header.css, which packaging links and old sources may not.
  if (swapped === markup || result.includes('/assets/site-header.css')) return result;
  return result.replace('</head>', '<link rel="stylesheet" href="/assets/site-header.css?v=18">\n</head>');
}

module.exports = { installStaticIcons, swapStaticIcons, inlineIcons };
