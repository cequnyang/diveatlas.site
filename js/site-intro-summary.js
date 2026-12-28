// The sentences of a dive-site summary that the fact block already says: the one built
// from the site's categories ("<name> in <place> is a marine dive site with a reef.")
// and the access one ("It is reached by boat." / "It is a shore-entry dive."). Only a
// sentence that is, whole, one of these templates is left out; written sentences are
// never touched. Keep in step with tools/intro_summary.py (tests/unit/site-intro-summary.test.js
// compares them). The summary itself stays whole in the data.
(function (root) {
  'use strict';

  const FEATURES = 'a reef|a wall|a wreck|drift diving|a sandy bottom|a cave|a pinnacle|a cavern|muck diving|'
    + 'an artificial reef|kelp|a manta cleaning station';
  const TYPE = ' is an? (?:marine |lake |pool |quarry |river )?dive site'
    + `(?: with (?:${FEATURES})(?:, (?:${FEATURES}))*(?: and (?:${FEATURES}))?)?\\.`;
  const ENTRY = /(^|[.!?] )It is (?:reached by boat|a shore-entry dive)\.(?: |$)/i;
  const escape = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function visibleSummary(description, name = '', place = '') {
    let text = String(description || '');
    const forms = [String(name).trim()];
    const head = String(name).split(' - ')[0].trim();
    if (head && !forms.includes(head)) forms.push(head);
    for (const form of forms.filter(Boolean)) {
      const location = place ? `(?: in (?:${escape(place)}|[^.!?]*?))?` : '(?: in [^.!?]*?)?';
      const match = new RegExp(`(^|[.!?] )${escape(form)}${location}${TYPE}(?: |$)`, 'i').exec(text);
      if (match) {
        text = text.slice(0, match.index) + match[1] + text.slice(match.index + match[0].length);
        break;
      }
    }
    const entry = ENTRY.exec(text);
    if (entry) text = text.slice(0, entry.index) + entry[1] + text.slice(entry.index + entry[0].length);
    return text.trim();
  }

  const api = { visibleSummary };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasIntroSummary = api;
})(typeof window === 'object' ? window : globalThis);
