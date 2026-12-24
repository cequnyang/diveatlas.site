// How a script draws a UI icon. Shapes are in assets/icons.svg (Tabler outline
// plus our dive-log), sizes and line width in assets/site-header.css.
(() => {
  'use strict';
  // ?v= is the sprite's content hash; tests/unit/ui-icons.test.js keeps it so.
  const SPRITE = '/assets/icons.svg?v=5a48745e7d';
  window.DiveAtlasIcon = (name, size = 16, className = '') =>
    `<svg class="icon icon--${size}${className ? ` ${className}` : ''}" aria-hidden="true"><use href="${SPRITE}#${name}"/></svg>`;
})();
