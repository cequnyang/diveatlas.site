// Refresh old indexed pages from additive evidence, retaining SSR evidence when
// a release is unavailable. Identity changes must also update old page links.
import { attachInfoPopover, watchInfoNotes } from './info-popover.js?v=2';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeUrl = value => {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return '';
  try { const url = new URL(value, location.origin); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
};

// A value's (i) stays on the line of the value's last word: the value may wrap, the button
// is never alone on a line. The last word (or measurement) and the button share a no-wrap span.
function keepWithValue(button) {
  if (button.parentElement?.classList.contains('fact-note-glue')) return;
  const between = [];
  let before = button.previousSibling;
  while (before?.nodeType === Node.TEXT_NODE && !before.textContent.trim()) { between.unshift(before); before = before.previousSibling; }
  if (!before) return;
  const glue = document.createElement('span');
  glue.className = 'fact-note-glue';
  if (before.nodeType === Node.TEXT_NODE) {
    const [, rest, word] = before.textContent.match(/^([\s\S]*?)(\S+)$/) || [];
    if (!word) return;
    before.textContent = rest;
    before.after(glue);
    glue.append(word);
  } else {
    before.before(glue);
    glue.append(before);
  }
  glue.append(...between, button);
}

// The missing information is the depth definition, not the numeric value.
function presentDepthNotes(page) {
  page.querySelectorAll('.fact dd').forEach(value => {
    for (const node of [...value.childNodes]) {
      // Live detail fallbacks use the longer label; generated pages use the
      // short one. Both describe the same missing source definition.
      if (node.nodeType !== Node.TEXT_NODE || !/\(unknown(?: meaning)?\)/.test(node.textContent)) continue;
      const parts = node.textContent.split(/\(unknown(?: meaning)?\)/);
      const fragment = document.createDocumentFragment();
      parts.forEach((part, index) => {
        if (index) {
          const note = document.createElement('small'); note.className = 'depth-meaning-unknown';
          fragment.append(note);
        }
        fragment.append(part);
      });
      node.replaceWith(fragment);
    }
  });
  const language = document.documentElement.lang || 'en';
  const zh = language.startsWith('zh');
  const say = (english, chinese) => zh ? chinese : window.DiveAtlasSiteDetailI18n?.translate(english, language) || english;
  // Every note here starts by saying where the value comes from.
  const fromRecords = `${say('From third-party records.', '来自第三方记录。')}${/^(zh|ja)/.test(language) ? '' : ' '}`;
  presentLevelNote(page, say, fromRecords);
  page.querySelectorAll('.depth-meaning-unknown:not([data-level-note])').forEach(note => {

    let button = note.previousElementSibling;
    // keepWithValue moves the button into a glue span: look inside it, or every run adds another button.
    if (button?.classList.contains('fact-note-glue')) button = button.querySelector('.depth-info-button');
    if (!button?.classList.contains('depth-info-button')) {
      button = document.createElement('button');
      button.type = 'button'; button.className = 'depth-info-button';
      const icon = document.createElement('span'); icon.className = 'note-icon';
      icon.setAttribute('aria-hidden', 'true'); button.append(icon);
      note.id = `depth-explanation-${page.querySelectorAll('.depth-info-button').length + 1}`;
      note.before(button);
      attachInfoPopover(button, note, { tooltip:true });
      keepWithValue(button);
    }
    button.setAttribute('aria-label', say('About this depth', '深度说明'));
    button.setAttribute('data-i18n-ignore', '');
    note.setAttribute('data-i18n-ignore', '');
    note.textContent = fromRecords + say('The source does not say whether this is the maximum depth or the usual dive depth.',
      '来源未说明这是最大深度，还是通常的潜水深度。');
  });
  countNotes(page);
}

// "Level" gets the same (i) as the depth note: where the value comes from.
const LEVEL_LABELS = ['Level', 'Recorded experience levels', 'Difficulty'];
function presentLevelNote(page, say, fromRecords) {
  const translated = label => window.DiveAtlasSiteDetailI18n?.translate(label) || label;
  const fact = page.querySelector('.fact-grid [data-record-field="difficulty"]')
    || [...page.querySelectorAll('.fact-grid .fact')].find(item => LEVEL_LABELS.some(label =>
      [label, translated(label)].includes(item.querySelector('dt')?.textContent)));
  const value = fact?.querySelector('dd');
  if (!value) return;
  let button = value.querySelector('.level-info-button');
  let note = value.querySelector('[data-level-note]');
  if (!button || !note) {
    button?.remove(); note?.remove();
    button = document.createElement('button');
    button.type = 'button'; button.className = 'level-info-button';
    const icon = document.createElement('span'); icon.className = 'note-icon';
    icon.setAttribute('aria-hidden', 'true'); button.append(icon);
    note = document.createElement('small');
    note.className = 'depth-meaning-unknown'; note.dataset.levelNote = '';
    note.id = `level-explanation-${page.querySelectorAll('.level-info-button').length + 1}`;
    value.append(button, note);
    attachInfoPopover(button, note, { tooltip:true });
    keepWithValue(button);
  }
  button.setAttribute('aria-label', say('About this level', '等级说明'));
  button.setAttribute('data-i18n-ignore', '');
  note.setAttribute('data-i18n-ignore', '');
  note.textContent = fromRecords.trim();
}

// How many (i) buttons each fact value carries (a lone one is trimmed to the line height in assets/seo.css).
function countNotes(page) {
  page.querySelectorAll('.fact dd').forEach(value => {
    const count = value.querySelectorAll('.depth-info-button, .level-info-button').length;
    if (count) value.dataset.notes = String(count); else value.removeAttribute('data-notes');
  });
}

// Translate generated explanatory copy, never names, URLs, IDs or raw labels.
const evidenceOriginals = new WeakMap();
function localizedEvidence(text, zh) {
  if (!zh) return text;
  const phrases = [
    ['Recorded experience labels are source reports, not verified suitability. Depth alone does not establish difficulty.', '经验等级来自来源记录，并不代表已核实适合该等级的潜水员。不能仅凭深度判断难度。'],
    ['Recorded experience labels are source reports, not verified suitability.', '经验等级来自来源记录，并不代表已核实适合该等级的潜水员。'],
    ['Some depth meanings are unknown; these values cannot establish a same-depth disagreement or a typical dive depth.', '部分深度记录未说明是最大深度还是通常的潜水深度，因此不能据此认定来源存在深度分歧，也不能将其视为通常的潜水深度。'],
    ['Source observations disagree in comparable depths or experience labels. The reports above remain unresolved; route, depth meaning and suitability have not been verified. Values are not averaged.', '来源对可比较的深度或经验等级记录存在分歧，尚未解决。路线、深度含义及适用性尚未核实，数值未取平均。'],
    ['These records remain separate; differences are not an established same-site conflict.', '这些记录仍分别保留；尚不能认定这些差异属于同一潜点的资料冲突。'],
    ['The reviewed category record retains this source name without a direct site URL; it is provenance, not an independently inspectable citation.', '已审阅的分类记录仅保留来源名称，没有该潜点的直接链接；这是来源线索，无法作为可独立核查的引用。'],
    ['OpenStreetMap (listed source; direct record URL not retained)', 'OpenStreetMap（列出的来源；未保留原始记录链接）'],
    ['existing reviewed legacy type field', '已审阅的旧版类型字段'],
    ['Separate candidate observation — ', '候选记录的独立来源资料 — '],
    ['Imported record (listed providers: ', '导入记录（列出的提供方：'],
    ['Reference (summary-reference): ', '简介参考来源：'],
    ['Reference (category-reference): ', '分类参考来源：'],
    ['Nearby records with potentially related English and Japanese names. Shared site or route identity has not been established.', '附近记录的英文与日文名称可能相关，但尚未确认是否为同一潜点或路线。'],
    ['Third-party snapshot of the public SSI locator. Values are profile-reported; depth definitions can vary. Verify on the linked SSI page and with local operators.', '公开 SSI 潜点目录的第三方快照。数值来自该资料页面，深度定义可能不同。请通过所附 SSI 链接及当地运营方核实。'],
    ['Source summary note: ', '来源简介说明：'],
    ['Possible related record: ', '可能相关的记录：'],
    ['; coordinates ', '；坐标 '], ['; recorded labels: ', '；来源记录的等级：'],
    ['; depth: ', '；深度：'], ['Source URL: ', '来源链接：'],
    ['Source record ID: ', '来源记录编号：'], ['Retrieval date: ', '获取日期：'],
    ['Snapshot date: ', '快照日期：'], ['; reference ID: ', '；参考编号：'],
    ['; recorded retrieval date: ', '；记录的获取日期：'], ['; URL: ', '；链接：'],
    ['(unknown)', '（未说明深度含义）'], ['(maximum)', '（最大深度）'], ['(typical)', '（通常的潜水深度）']
  ];
  let result = text;
  for (const [from, to] of phrases) result = result.split(from).join(to);
  // Missingness markers are generated field values, not inferred provenance.
  return result.replace(/导入记录（列出的提供方：([^)]*)\)/g, '导入记录（列出的提供方：$1）').replace(/：not retained/g, '：未保留').replace(/：unknown/g, '：未知')
    .replace(/：not recorded/g, '：未记录');
}

// Keep the full explanation and verbatim audit trail in one optional reading layer.
function presentEvidence(section) {
  const list = section.querySelector('.record-evidence-notes') || section.querySelector(':scope > ul');
  if (!list) return;
  list.classList.add('record-evidence-notes');
  let body = section.querySelector(':scope > .record-evidence-body');
  if (!body) {
    section.querySelector('h2')?.remove();
    const warning = document.createElement('p');
    warning.className = 'record-evidence-summary';
    body = document.createElement('div');
    body.className = 'record-evidence-body';
    const trigger = document.createElement('button');
    trigger.type = 'button'; trigger.className = 'record-evidence-trigger';
    const icon = document.createElement('span'); icon.className = 'note-icon';
    icon.setAttribute('aria-hidden', 'true');
    const action = document.createElement('span'); action.className = 'record-evidence-action';
    trigger.append(icon, action);
    const metadata = document.createElement('details');
    metadata.className = 'record-evidence-metadata';
    const metadataLabel = document.createElement('summary');
    metadata.append(metadataLabel, list);
    body.append(warning, metadata);
    section.append(trigger, body);
    const popover = attachInfoPopover(trigger, body);
    // The shared notice is now part of this disclosure, rather than a second footer.
    section.closest('main')?.querySelector('.data-note')?.remove();
    const update = () => {
      const language = document.documentElement.lang || 'en';
      const zh = language.startsWith('zh');
      // js/dive-site-detail-i18n.js holds the other languages; it may load later,
      // and sets the page language when it does.
      const translated = text => window.DiveAtlasSiteDetailI18n?.translate(text, language) || text;
      metadataLabel.textContent = translated('Original records and uncertainties');
      const originals = [...list.children].map(item => {
        if (!evidenceOriginals.has(item)) evidenceOriginals.set(item, item.textContent);
        const original = evidenceOriginals.get(item);
        const localized = localizedEvidence(original, zh);
        if (item.textContent !== localized) item.textContent = localized;
        return original;
      }).join(' ');
      const unresolved = /remain separate|identity.*unresolved|identity has not been established/i.test(originals);
      const conflict = originals.includes('Source observations disagree');
      action.textContent = translated('Sources and notes' + (conflict || unresolved ? ' · unresolved records' : ''));
      body.setAttribute('aria-label', action.textContent);
      warning.textContent = [
        'Source records may not reflect current conditions or verify suitability for your experience level. Check local guidance before diving.',
        conflict && 'Sources disagree on recorded depths or experience labels; this remains unresolved.',
        unresolved && 'A possibly related site remains unconfirmed; the records are kept separate.'
      ].filter(Boolean).map(translated).join(/^(zh|ja)/.test(language) ? '' : ' ');
      const heading = section.querySelector('.source-section h2');
      if (heading) heading.textContent = translated('Sources');
    };
    section._updateEvidenceSummary = update;
    new MutationObserver(update).observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });
  }
  // Keep publisher links in the same disclosure as their provenance notes,
  // including SSR links when the optional evidence request is unavailable.
  const sources = section.closest('main')?.querySelector('.source-section');
  if (sources && sources.parentElement !== body) body.insertBefore(sources, body.querySelector('.record-evidence-metadata'));
  section._updateEvidenceSummary?.();
  // Indexed pages and the live shell initialize in different orders. Keep the
  // disclosure last in main; the conditions module inserts after the facts.
  const page = section.closest('main');
  if (page && page.lastElementChild !== section) page.append(section);
}

export async function enhanceRecordedEvidence() {
  await watchInfoNotes();
  const page = document.querySelector('main[data-site-id]');
  const facts = page?.querySelector('.fact-grid');
  if (!page || !facts) return;
  const id = page.dataset.siteId;
  if (!uuid.test(id)) return;
  const existing = page.querySelector('.record-evidence');
  const section = existing || document.createElement('section');
  section.className = 'detail-section record-evidence';
  section.setAttribute('data-i18n-ignore', '');
  if (!existing) {
    const heading = document.createElement('h2');
    heading.textContent = 'Source evidence and uncertainty';
    const list = document.createElement('ul');
    const note = document.createElement('li');
    note.textContent = 'Source definitions and identity have not been verified. Recorded labels do not establish suitability.';
    list.append(note); section.append(heading, list);
    page.querySelector('.facts-section')?.after(section);
  }
  presentEvidence(section);
  presentDepthNotes(page);
  new MutationObserver(() => presentDepthNotes(page)).observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });
  const translated = label => window.DiveAtlasSiteDetailI18n?.translate(label) || label;
  const factFor = (field, labels) => facts.querySelector(`[data-record-field="${field}"]`)
    || [...facts.querySelectorAll('.fact')].find(fact => labels.some(label =>
      [label, translated(label)].includes(fact.querySelector('dt')?.textContent)));
  let difficulty = factFor('difficulty', ['Difficulty', 'Level', 'Recorded experience levels']);
  let depth = factFor('depth', ['Recorded depth', 'Recorded depth range', 'Depth', 'Source-reported depths', 'Depth (meaning unverified)'])
    || facts.querySelector('[data-depth-min]')?.closest('.fact');
  if (!existing) {
    if (difficulty) {
      difficulty.dataset.recordField = 'difficulty';
      difficulty.querySelector('dt').textContent = 'Level';
      difficulty.querySelector('dd').textContent = 'Unverified — source evidence unavailable';
    }
    if (depth) depth.querySelector('dt').textContent = 'Depth (meaning unverified)';
    presentDepthNotes(page);
    const directories = new Set(['https://www.openstreetmap.org/', 'https://www.padi.com/dive-sites/all/',
      'https://www.divessi.com/en/locator/divesites']);
    page.querySelectorAll('.source-section a[href]').forEach(link => {
      if (directories.has(link.href)) link.textContent += ' (provider directory; record URL not retained)';
    });
  }
  try {
    const path = `data/dive-site-details/v1/${id}.json`;
    const assets = window.DiveAtlasDataAssets;
    const response = await fetch(assets?.external ? assets.url(path) : `/${path}`, { signal:AbortSignal.timeout(15000) });
    if (!response.ok) return;
    const record = await response.json();
    if (record.site_id !== id || !Array.isArray(record.evidence_notes)) return;
    const canonical = record.canonical_id || id;
    const members = record.identity_members || [id];
    if (!uuid.test(canonical) || !Array.isArray(members) || !members.every(value => uuid.test(value))
      || !members.includes(id) || !members.includes(canonical)
      || (canonical !== id || members.length > 1) && record.identity_status !== 'confirmed') return;
    page.dataset.canonicalId = canonical;
    page.dataset.identityMembers = members.join(',');
    if (canonical !== id) {
      let link = document.querySelector('link[rel="canonical"]');
      if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.append(link); }
      link.href = `${location.origin}/dive-site.html?id=${encodeURIComponent(canonical)}`;
    }
    if (!difficulty && record.difficulty) {
      difficulty = document.createElement('div'); difficulty.className = 'fact';
      difficulty.append(document.createElement('dt'), document.createElement('dd')); facts.append(difficulty);
    }
    if (difficulty) {
      difficulty.dataset.recordField = 'difficulty';
      difficulty.querySelector('dt').textContent = 'Level';
      difficulty.querySelector('dd').textContent = record.difficulty || 'Not recorded';
    }
    section.querySelector('.record-evidence-notes').replaceChildren(...record.evidence_notes.map(text => {
      const item = document.createElement('li'); item.textContent = text; return item;
    }));
    presentEvidence(section);
    const recordedDepths = (record.observations || []).flatMap(observation => observation.depths || []);
    // Deduplicate identical value/meaning pairs, but keep different source meanings visible.
    const depths = [...new Map(recordedDepths.map(item => [`${item.value}:${item.meaning}`, item])).values()];
    if (!depth && depths.length) {
      depth = document.createElement('div'); depth.className = 'fact';
      depth.append(document.createElement('dt'), document.createElement('dd')); facts.append(depth);
    }
    if (depth) {
      depth.dataset.recordField = 'depth';
      depth.querySelector('dt').textContent = 'Depth';
      const value = depth.querySelector('dd');
      value.removeAttribute('data-depth-min'); value.removeAttribute('data-depth-max'); value.replaceChildren();
      for (const [index, item] of depths.entries()) {
        if (index) value.append('; ');
        const measurement = document.createElement('span');
        measurement.dataset.depthMin = measurement.dataset.depthMax = String(item.value);
        measurement.textContent = `${item.value} m`; value.append(measurement, ` (${item.meaning})`);
      }
      if (!depths.length) value.textContent = 'Not recorded';
    }
    presentDepthNotes(page);
    const sources = (record.sources || []).filter(source => Array.isArray(source) && safeUrl(source[1]));
    let sourceSection = page.querySelector('.source-section');
    if (!sources.length) sourceSection?.remove();
    else {
      if (!sourceSection) {
        sourceSection = document.createElement('section'); sourceSection.className = 'detail-section source-section';
        const heading = document.createElement('h2'); heading.textContent = 'Sources';
        const list = document.createElement('ul'); list.className = 'source-list';
        sourceSection.append(heading, list); section.after(sourceSection);
      }
      sourceSection.querySelector('ul').replaceChildren(...sources.map(source => {
        const item = document.createElement('li'); const link = document.createElement('a');
        link.href = safeUrl(source[1]); link.textContent = source[0] || 'Reference';
        link.target = '_blank'; link.rel = 'noopener noreferrer'; item.append(link); return item;
      }));
    }
    presentEvidence(section);
    // Older cards may have only a URL, so use explicit identity URL membership;
    // never coordinates, distance or name similarity to remove a recommendation.
    const identityPaths = new Set((record.identity_urls || []).map(value => new URL(value, location.origin).pathname));
    const removeSelfRecommendations = () => {
      document.querySelectorAll('.site-recommendations a[href]').forEach(link => {
        const url = new URL(link.href, location.origin);
        const queryId = url.searchParams.get('id')?.match(/[0-9a-f-]{36}$/i)?.[0];
        if (members.includes(link.dataset.siteId) || members.includes(queryId)
          || url.pathname.startsWith('/dive-sites/') && identityPaths.has(url.pathname)) link.closest('li')?.remove();
      });
    };
    removeSelfRecommendations();
    if (members.length > 1) {
      const observer = new MutationObserver(removeSelfRecommendations);
      document.querySelectorAll('.site-recommendations').forEach(area => observer.observe(area, { childList:true, subtree:true }));
    }
    window.dispatchEvent(new Event('diveatlas:record-evidence-ready'));
  } catch {
    // Existing SSR evidence remains intact; older pages keep their unknown state.
  }
}
