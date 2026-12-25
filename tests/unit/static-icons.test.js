'use strict';
// The test server must serve pages with the icons packaging gives them.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { swapStaticIcons, inlineIcons } = require('../../tools/static_icons.js');

const root = path.resolve(__dirname, '..', '..');
const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

test('the test server rewrites icons as packaging does', () => {
  const pages = ['dive-sites/1/index.html', 'dive-sites/katana/index.html', 'regions/indonesia/aceh/index.html',
    'species/index.html', 'compare/index.html', 'dive-site.html', 'index.html'];
  const code = 'import json,sys\n'
    + 'from tools.site_header_assets import install_inline_icons as i, install_static_icons as s\n'
    + 'out = [i(s(open(p, encoding="utf-8", newline="").read())) for p in sys.argv[1:]]\n'
    + 'sys.stdout.buffer.write(json.dumps(out).encode("utf-8"))';
  const packaged = JSON.parse(execFileSync(PYTHON, ['-c', code, ...pages], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }));
  const fs = require('node:fs');
  pages.forEach((page, index) => {
    const served = inlineIcons(swapStaticIcons(fs.readFileSync(path.join(root, page), 'utf8')));
    assert.ok(served === packaged[index], `${page}: tools/static_icons.js and site_header_assets.py differ`);
  });
});
