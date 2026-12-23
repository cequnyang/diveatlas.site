(function (root) {
  'use strict';
  const copy = {
    en:['Areas','Dive sites','Country','Region','Ocean area','No matching areas','Search a country or region','Mapped dive sites'],
    zh:['区域','潜点','国家','地区','海域','没有匹配的区域','搜索国家或地区','已收录潜点'],
    'zh-TW':['區域','潛點','國家','地區','海域','沒有符合的區域','搜尋國家或地區','已收錄潛點'],
    ja:['エリア','ダイブサイト','国','地域','海域','一致するエリアがありません','国や地域を検索','登録ダイブサイト'],
    fr:['Zones','Sites de plongée','Pays','Région','Zone maritime','Aucune zone correspondante','Rechercher un pays ou une région','Sites répertoriés'],
    de:['Gebiete','Tauchplätze','Land','Region','Meeresgebiet','Keine passenden Gebiete','Land oder Region suchen','Erfasste Tauchplätze'],
    es:['Áreas','Puntos de buceo','País','Región','Área marina','No hay áreas coincidentes','Buscar país o región','Puntos registrados'],
    it:['Aree','Siti di immersione','Paese','Regione','Area marina','Nessuna area corrispondente','Cerca paese o regione','Siti registrati'],
    pt:['Áreas','Pontos de mergulho','País','Região','Área oceânica','Nenhuma área encontrada','Pesquisar país ou região','Pontos registrados'],
    ru:['Области','Дайв-сайты','Страна','Регион','Морская область','Области не найдены','Найти страну или регион','Учтённые дайв-сайты'],
    ko:['지역','다이빙 포인트','국가','지역','해역','일치하는 지역 없음','국가 또는 지역 검색','등록된 다이빙 포인트'],
    nl:['Gebieden','Duiklocaties','Land','Regio','Zeegebied','Geen overeenkomende gebieden','Zoek een land of regio','Geregistreerde duiklocaties'],
    sv:['Områden','Dykplatser','Land','Region','Havsområde','Inga matchande områden','Sök land eller region','Registrerade dykplatser'],
    no:['Områder','Dykkesteder','Land','Region','Havområde','Ingen samsvarende områder','Søk etter land eller region','Registrerte dykkesteder'],
    id:['Area','Lokasi selam','Negara','Wilayah','Area laut','Tidak ada area yang cocok','Cari negara atau wilayah','Lokasi selam terdaftar']
  };
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  // The alias tables live in area-search-aliases.js; ready() loads them.
  const countryAliases = {
    indonesia:['印尼','印度尼西亞'], palau:['帛琉'],
    australia:['澳大利亞'],
    'new zealand':['新西蘭'],
    'united states':['美利坚合众国','美利堅合眾國'],
    'united states of america':['美利坚合众国','美利堅合眾國'],
    'south africa':['南アフリカ共和国'],
    'french polynesia':['法屬玻里尼西亞'],
    'curacao':['古拉索'],
    seychelles:['塞舌尔群岛'],
    vanuatu:['瓦努阿圖'],
    'saint kitts and nevis':['セントキッツ・アンド・ネイビス'],
    'saint vincent and the grenadines':['세인트 빈센트 그레나딘','Saint Vincent & the Grenadines'],
    'dominica':['도미니카 연방'],
    'ecuador':['厄瓜多爾'],
    'united states virgin islands':['アメリカ領ヴァージン諸島'],
    guadeloupe:['과들루프 제도','Islas de Guadalupe'],
    'federated states of micronesia':['密克罗尼西亚联邦'],
    'micronesia federated states of':['密克罗尼西亚联邦'],
    'south korea':['한국'],
    taiwan:['臺灣'],
    'taiwan province of china':['臺灣'],
    'united arab emirates':['阿联酋','アラブ首長国連邦'],
    czechia:['捷克共和国','チェコ共和国'],
    'cabo verde':['Cape Verde'],
    myanmar:['ミャンマー'],
    turkey:['터키'],
    turkiye:['터키']
  };
  // Country labels come from the browser's locale data for every supported UI
  // language. Build once and keep the dataset's original country as the key.
  // Dataset labels include ISO long forms and historical English names that do
  // not match CLDR's English display names. Map only unambiguous labels; ANT,
  // Indian Ocean Territories, and International waters require separate review.
  const countryCodes = {
    'antigua and barbuda':'AG', 'bonaire sint eustatius and saba':'BQ',
    'bosnia and herzegovina':'BA', 'cabo verde':'CV', 'east timor':'TL',
    'federated states of micronesia':'FM', 'micronesia federated states of':'FM',
    'iran islamic republic of':'IR', 'korea republic of':'KR', 'south korea':'KR',
    'myanmar':'MM', 'russian federation':'RU', 'saint kitts and nevis':'KN',
    'saint lucia':'LC', 'saint pierre and miquelon':'PM',
    'saint vincent and the grenadines':'VC', 'sao tome and principe':'ST',
    'sint maarten dutch part':'SX', 'taiwan province of china':'TW',
    'tanzania united republic of':'TZ', 'tanzania united republic of tanzania':'TZ',
    'united republic of tanzania':'TZ', 'the bahamas':'BS', 'trinidad and tobago':'TT',
    'turkey':'TR', 'turks and caicos islands':'TC', 'united states virgin islands':'VI',
    'united states of america':'US', 'venezuela bolivarian republic of':'VE',
    'viet nam':'VN', 'virgin islands british':'VG'
  };
  // Every region code's name in each language, built on first use: building it
  // while the map script loads took about 0.2 s on a mid-range phone.
  let countryNameTable = null;
  const countryNames = { get: key => (countryNameTable ||= buildCountryNames()).get(key) };
  function buildCountryNames() {
    const countryNames = new Map();
    if (typeof Intl.DisplayNames !== 'function') return countryNames;
    const languages = Object.keys(copy);
    const displays = languages.map(lang => new Intl.DisplayNames([lang === 'zh-TW' ? 'zh-Hant' : lang], {type:'region'}));
    const english = displays[0];
    const namesForCode = code => Object.fromEntries(displays.map((display, index) => [languages[index], display.of(code)])
      .filter(([, name]) => name && name !== code));
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a,b), name = english.of(code);
      if (!name || name === code) continue;
      countryNames.set(normalize(name), namesForCode(code));
    }
    for (const [label, code] of Object.entries(countryCodes)) {
      countryNames.set(label, namesForCode(code));
    }
    return countryNames;
  }
  // Search indexes ask for aliases once per mapped site. Normalize the static
  // tables once, rather than scanning thousands of entries for every record.
  // Sets preserve filter() semantics when two spellings normalize to one key.
  function aliasIndex(entries, byId = false) {
    const index = new Map();
    const add = (key, entry) => {
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(entry);
    };
    entries.forEach((entry, order) => {
      const value = { order, aliases:entry.aliases };
      if (entry.siteIds) {
        if (byId) entry.siteIds.forEach(id => add(`id:${id}`, value));
      } else {
        for (const name of entry.names) add(JSON.stringify([normalize(entry.country), normalize(name)]), value);
      }
    });
    return index;
  }
  let aliasTables = null;
  let placeAliasIndex = new Map();
  let siteAliasIndex = new Map();
  function useAliases(tables) {
    if (!tables || aliasTables) return;
    aliasTables = tables;
    placeAliasIndex = aliasIndex(tables.placeAliases);
    siteAliasIndex = aliasIndex(tables.siteAliases, true);
  }
  // Search needs the alias tables and the name translations. The map sets
  // DiveAtlasAreaSearchOnDemand and calls ready() on first search; other pages
  // (including callers that build synchronously) get the aliases at once.
  const scriptBase = root.document?.currentScript?.src || (root.location ? new URL('/js/area-search.js', root.location.href).href : '');
  let readyPromise = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = root.document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Search data could not be loaded: ${src}`));
      root.document.head.append(script);
    });
  }
  let aliasPromise = null;
  function loadAliases() {
    useAliases(root.DiveAtlasAreaSearchAliases);
    if (aliasTables) return Promise.resolve();
    aliasPromise ||= loadScript(new URL('area-search-aliases.js?v=1', scriptBase).href)
      .then(() => useAliases(root.DiveAtlasAreaSearchAliases))
      .catch(error => {
        aliasPromise = null;
        throw error;
      });
    return aliasPromise;
  }
  function ready() {
    if (aliasTables && root.DIVE_SITE_NAME_TRANSLATIONS) return Promise.resolve();
    readyPromise ||= Promise.all([
      loadAliases(),
      root.DIVE_SITE_NAME_TRANSLATIONS ? null : root.DiveAtlasLoadNames?.()
        || loadScript(new URL('../datasets/dive-site-name-translations.js?v=4', scriptBase).href)
    ]).then(() => undefined).catch(error => {
      readyPromise = null;
      throw error;
    });
    return readyPromise;
  }
  function nameLocale(lang) {
    const locale = String(lang || 'en').toLowerCase().replaceAll('_','-');
    return /^zh-(?:hant|tw|hk|mo)(?:-|$)/.test(locale) ? 'zh-TW' : locale.split('-')[0];
  }
  function countryDisplayName(country, lang) {
    const locale = nameLocale(lang);
    return locale === 'en' ? country : countryNames.get(normalize(country))?.[locale] || country;
  }
  function placeDisplayNames(countryKey, placeKey) {
    return root.DIVE_SITE_NAME_TRANSLATIONS?.searchNamesByPlace?.[countryKey]?.[placeKey];
  }
  // A region name that repeats its country ("Philippines Puerto Galera") shows without it
  // ("Puerto Galera"), unless the full name is the proper name or the rest is no place name
  // alone. Mirrors strip_country_prefix() in tools/destination_index.py.
  const countryPrefixKeep = new Set(['belize|belize barrier reef','finland|finland proper','kenya|kenya coast','malta|malta and gozo']);
  const prefixConnectors = new Set(['and','of','the','&']);
  // A place recorded under a second name for another destination shows that destination's name.
  const displayFolds = {'jordan|jordan aqaba red sea':'Aqaba'};
  function displayName(country, name) {
    const text = String(name || '').trim();
    if (displayFolds[`${normalize(country)}|${normalize(text)}`]) return displayFolds[`${normalize(country)}|${normalize(text)}`];
    if (text.includes(' | ')) {
      const parts = text.split(' | ');
      return displayName(country, parts[0]) === parts[0] ? text : parts.map(part => displayName(country, part)).join(' | ');
    }
    const parent = normalize(country);
    if (!parent || countryPrefixKeep.has(`${parent}|${normalize(text)}`)) return text;
    const words = text.split(/\s+/), count = parent.split(' ').length;
    if (words.length <= count || normalize(words.slice(0,count).join(' ')) !== parent) return text;
    const rest = words.slice(count);
    return prefixConnectors.has(rest[0].toLocaleLowerCase()) || !normalize(rest.join(' ')) ? text : rest.join(' ');
  }
  // The translated name of a place, or '' without one. Names are looked up by the recorded name.
  function placeTranslation(name, country, lang) {
    const label = placeDisplayNames(normalize(country),normalize(name))?.[nameLocale(lang)];
    return typeof label === 'string' ? label : '';
  }
  function placeDisplayName(name, country, lang) {
    return placeTranslation(name, country, lang) || displayName(country, name);
  }
  function areaDisplayName(area, lang) {
    return area.type === 'country' ? countryDisplayName(area.name,lang) : placeDisplayName(area.name,area.country,lang);
  }
  function localizedSiteName(siteId, lang) {
    const locale = nameLocale(lang), catalog = root.DIVE_SITE_NAME_TRANSLATIONS;
    const entry = catalog?.verifiedBySiteId?.[siteId]?.[locale];
    return (typeof entry === 'string' ? entry : entry?.name) || catalog?.searchNamesBySiteId?.[siteId]?.[locale] || '';
  }
  function aliasesFor(name, country = '') {
    const parent = normalize(country);
    const label = normalize(name);
    // The index retains explicitly blank-country aliases for records without a country.
    const aliases = [...(placeAliasIndex.get(JSON.stringify([parent,label])) || [])].flatMap(entry => entry.aliases);
    const displayNames = placeDisplayNames(parent,label);
    if (!displayNames) return aliases;
    return [...aliases, ...Object.values(displayNames).filter(value => !aliases.includes(value))];
  }
  function verifiedSiteNames(siteId) {
    const entries = root.DIVE_SITE_NAME_TRANSLATIONS?.verifiedBySiteId?.[String(siteId || '')] || {};
    return Object.values(entries).map(entry => typeof entry === 'string' ? entry : entry?.name).filter(Boolean);
  }
  function siteSearchAliases(country, siteName = '', siteId = '') {
    const named = siteAliasIndex.get(JSON.stringify([normalize(country), normalize(siteName)])) || [];
    const identified = siteAliasIndex.get(`id:${String(siteId)}`) || [];
    // A site can match both a legacy name entry and a scoped ID entry. Retain
    // their original table order, including repeated alias values.
    return [...new Set([...named, ...identified])].sort((a, b) => a.order - b.order).flatMap(entry => entry.aliases);
  }
  function searchAliases(country, labels, siteName = '', siteId = '') {
    const parent = normalize(country);
    return [...Object.values(countryNames.get(parent) || {}), ...(countryAliases[parent] || []), ...aliasesFor(country, country),
      ...labels.flatMap(label => aliasesFor(label, country)), ...siteSearchAliases(country, siteName, siteId)];
  }
  const resultCopy = {
    en:['Destinations','Dive sites','Explore {name}','{count} dive sites','Destination','Dive site','Search a destination or dive site, or choose a filter.','No destinations or dive sites match your search.','Loading destinations and dive sites…'],
    zh:['目的地','潜点','探索{name}','{count} 个潜点','目的地','潜点','搜索目的地或潜点，或选择筛选条件。','没有匹配的目的地或潜点。','正在加载目的地和潜点…'],
    'zh-TW':['目的地','潛點','探索{name}','{count} 個潛點','目的地','潛點','搜尋目的地或潛點，或選擇篩選條件。','沒有符合的目的地或潛點。','正在載入目的地和潛點…'],
    ja:['目的地','ダイブサイト','{name}を探索','{count} ダイブサイト','目的地','ダイブサイト','目的地やダイブサイトを検索するか、絞り込みを選択してください。','一致する目的地やダイブサイトはありません。','目的地とダイブサイトを読み込み中…'],
    fr:['Destinations','Sites de plongée','Explorer {name}','{count} sites de plongée','Destination','Site de plongée'],
    de:['Reiseziele','Tauchplätze','{name} erkunden','{count} Tauchplätze','Reiseziel','Tauchplatz'],
    es:['Destinos','Puntos de buceo','Explorar {name}','{count} puntos de buceo','Destino','Punto de buceo'],
    it:['Destinazioni','Siti di immersione','Esplora {name}','{count} siti di immersione','Destinazione','Sito di immersione'],
    pt:['Destinos','Pontos de mergulho','Explorar {name}','{count} pontos de mergulho','Destino','Ponto de mergulho'],
    ru:['Направления','Дайв-сайты','Исследовать {name}','Дайв-сайтов: {count}','Направление','Дайв-сайт'],
    ko:['목적지','다이빙 포인트','{name} 둘러보기','다이빙 포인트 {count}곳','목적지','다이빙 포인트'],
    nl:['Bestemmingen','Duiklocaties','Verken {name}','{count} duiklocaties','Bestemming','Duiklocatie'],
    sv:['Resmål','Dykplatser','Utforska {name}','{count} dykplatser','Resmål','Dykplats'],
    no:['Reisemål','Dykkesteder','Utforsk {name}','{count} dykkesteder','Reisemål','Dykkested'],
    id:['Destinasi','Lokasi selam','Jelajahi {name}','{count} lokasi selam','Destinasi','Lokasi selam']
  };
  function resultsText(lang) {
    lang = nameLocale(lang);
    const text = resultCopy[lang] || resultCopy.en;
    const value = index => text[index] || resultCopy.en[index];
    const showAll = {en:'Show all {count} destinations',zh:'显示全部 {count} 个目的地','zh-TW':'顯示全部 {count} 個目的地',ja:'目的地をすべて表示（{count}件）',fr:'Afficher les {count} destinations',de:'Alle {count} Reiseziele anzeigen',es:'Mostrar los {count} destinos',it:'Mostra tutte le {count} destinazioni',pt:'Mostrar todos os {count} destinos',ru:'Показать все направления: {count}',ko:'목적지 {count}곳 모두 보기',nl:'Alle {count} bestemmingen tonen',sv:'Visa alla {count} resmål',no:'Vis alle {count} reisemål',id:'Tampilkan semua {count} destinasi'};
    const back = {en:'Back to results',zh:'返回搜索结果','zh-TW':'返回搜尋結果',ja:'検索結果に戻る',fr:'Retour aux résultats',de:'Zurück zu den Ergebnissen',es:'Volver a los resultados',it:'Torna ai risultati',pt:'Voltar aos resultados',ru:'Назад к результатам',ko:'검색 결과로 돌아가기',nl:'Terug naar resultaten',sv:'Tillbaka till resultaten',no:'Tilbake til resultatene',id:'Kembali ke hasil'};
    return {destinations:value(0),sites:value(1),explore:name => value(2).replace('{name}',name),count:count => (text === resultCopy.en && count === 1 ? '{count} dive site' : value(3)).replace('{count}',new Intl.NumberFormat(lang).format(count)),showAll:count => (showAll[lang] || showAll.en).replace('{count}',new Intl.NumberFormat(lang).format(count)),back:back[lang] || back.en,destination:value(4),site:value(5),prompt:value(6),empty:value(7),loading:value(8)};
  }
  function context(area, lang) {
    const language = nameLocale(lang);
    const text = copy[language] || copy.en;
    const missingCountry = {
      en:'Country not recorded',zh:'未记录国家','zh-TW':'未記錄國家',ja:'国の記録なし',fr:'Pays non renseigné',
      de:'Land nicht erfasst',es:'País no registrado',it:'Paese non registrato',pt:'País não registrado',
      ru:'Страна не указана',ko:'국가 기록 없음',nl:'Land niet vastgelegd',sv:'Land ej registrerat',
      no:'Land ikke registrert',id:'Negara tidak tercatat'
    };
    // Identical names can describe an ocean and multiple national regions.
    // Keep their distinct memberships; never infer a missing parent country.
    return [text[area.type === 'country' ? 2 : area.type === 'ocean' ? 4 : 3],
      area.type === 'region' ? countryDisplayName(area.country,lang) || missingCountry[language] || missingCountry.en : ''
    ].filter(Boolean).join(' · ');
  }
  // options.typos: false when the same query already finds dive sites as
  // typed, so a near spelling of a destination does not outrank them.
  function destinations(areas, query, acceptsSite = () => true, options = {}) {
    // Keep the complete set for expansion. The menu controls the initial preview;
    // counts and extents honor the same active filters.
    return search(areas,query,options).map(area => {
      const positions = area.siteIndices.map((index,at) => acceptsSite(index) ? at : -1).filter(at => at >= 0);
      return {...area, siteIndices:positions.map(at => area.siteIndices[at]), points:positions.map(at => area.points[at])};
    }).filter(area => area.siteIndices.length);
  }
  function build(sites, locations) {
    const groups = new Map();
    sites.forEach((site,index) => {
      const lat = Number(site[1]), lng = Number(site[2]);
      if (site[1] == null || site[2] == null || String(site[1]).trim() === '' || String(site[2]).trim() === '' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
      const country = String(site[9] || '').trim();
      const location = locations?.bySiteId?.[String(site[12] || '')] || {};
      const add = (name,type,parent) => {
        name = String(name || '').trim();
        if (!name) return;
        const key = `${type}:${normalize(parent)}:${normalize(name)}`;
        if (!groups.has(key)) groups.set(key,{key,name,type,country:parent,siteIndices:new Set(),points:[]});
        const area = groups.get(key);
        if (!area.siteIndices.has(index)) { area.siteIndices.add(index);area.points.push([lat,lng]); }
      };
      add(country,'country','');
      [...(location.stateProvince || []),...(location.commonArea || []),site[10]].filter(Boolean).forEach(name => {
        if (normalize(name) !== normalize(country)) add(name,'region',country);
      });
      (location.oceanArea || []).forEach(name => add(name,'ocean',''));
    });
    return [...groups.values()].map(area => ({...area,siteIndices:[...area.siteIndices],search:normalize([area.name, area.country, ...aliasesFor(area.name, area.country), ...searchAliases(area.type === 'country' ? area.name : area.country, [])].join(' '))}));
  }
  // Typo tolerance is a fallback for searches that otherwise find nothing, so
  // correct spellings keep their ranking. Short words and CJK/Thai text do not
  // get edits: one changed character there usually names a different place.
  const noTypoScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
  function typoLimit(token) {
    if (token.length < 4 || noTypoScript.test(token)) return 0;
    return token.length <= 5 ? 1 : token.length <= 9 ? 2 : 3;
  }
  // Optimal string alignment distance: a swapped pair of letters counts as one edit.
  function editDistance(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let before = null, previous = Array.from({length:b.length + 1}, (_,j) => j);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j += 1) {
        let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
        current[j] = value;
        rowMin = Math.min(rowMin, value);
      }
      if (rowMin > max) return max + 1;
      before = previous;
      previous = current;
    }
    return previous[b.length];
  }
  function typoIndex(text) {
    const key = normalize(text);
    return {key, words:[...new Set(key.split(' ').filter(Boolean))]};
  }
  // Total edits needed for every query word to match the indexed text, or
  // Infinity. A word may also match the start of a longer word while typing.
  function typoDistance(query, index) {
    const tokens = normalize(query).split(' ').filter(Boolean);
    if (!tokens.length) return Infinity;
    let total = 0;
    for (const token of tokens) {
      if (index.key.includes(token)) continue;
      const limit = typoLimit(token);
      let best = limit + 1;
      for (const word of index.words) {
        // People rarely mistype the first letter, and requiring it keeps
        // unrelated words (invalid/valid) apart.
        if (word[0] !== token[0] || word.length + limit < token.length) continue;
        if (word.length <= token.length + limit) best = Math.min(best, editDistance(token, word, limit));
        if (word.length > token.length) best = Math.min(best, editDistance(token, word.slice(0, token.length), limit));
        if (best === 1) break;
      }
      if (best > limit) return Infinity;
      total += best;
    }
    return total;
  }
  function search(areas,query,options = {}) {
    const key = normalize(query), tokens = key.split(' ').filter(Boolean);
    if (!tokens.length) return [];
    const exactAlias = area => (area.type === 'country' ? searchAliases(area.name, []) : aliasesFor(area.name, area.country)).some(alias => normalize(alias) === key);
    const matches = areas.filter(area => tokens.every(token => area.search.includes(token)));
    if (!matches.length && options.typos !== false) {
      const near = [];
      for (const area of areas) {
        const distance = typoDistance(key, area.typoIndex || (area.typoIndex = typoIndex(area.search)));
        if (Number.isFinite(distance)) near.push({area, distance, nameDistance:Math.min(typoDistance(key, typoIndex(area.name)), 99)});
      }
      // Keep only the closest spellings, so one typo does not list every area
      // two edits away. Areas whose own name is closest come first.
      const closest = Math.min(...near.map(item => item.distance));
      return near.filter(item => item.distance === closest).sort((a,b) => a.nameDistance - b.nameDistance || a.distance - b.distance || b.area.siteIndices.length - a.area.siteIndices.length || a.area.name.localeCompare(b.area.name)).map(item => item.area);
    }
    // Exact names and aliases affect ranking, not membership: a country query
    // must still expose its regions, and shared names can identify distinct areas.
    // Geographic identity is deduplicated by build(), not by the query spelling.
    return matches.sort((a,b) => Number(normalize(b.name) === key) - Number(normalize(a.name) === key) || Number(exactAlias(b)) - Number(exactAlias(a)) || Number(normalize(b.name).startsWith(key)) - Number(normalize(a.name).startsWith(key)) || a.name.localeCompare(b.name) || a.country.localeCompare(b.country));
  }
  function bounds(points) {
    if (!points.length) return null;
    // Fit the smallest longitude arc, so Fiji/Pacific areas do not zoom out
    // across the entire world. These are mapped-site extents, not borders.
    const lons = points.map(point => (point[1] + 360) % 360).sort((a,b) => a-b);
    let gap = -1, start = lons[0];
    lons.forEach((lon,index) => {
      const next = index + 1 < lons.length ? lons[index + 1] : lons[0] + 360;
      if (next - lon > gap) { gap = next - lon;start = next % 360; }
    });
    const west = start > 180 ? start - 360 : start;
    return [[Math.min(...points.map(point => point[0])),west],[Math.max(...points.map(point => point[0])),west + 360 - gap]];
  }
  const api = {build,search,bounds,typoIndex,typoDistance,destinations,resultsText,context,searchAliases,siteSearchAliases,verifiedSiteNames,
    areaDisplayName,countryDisplayName,placeDisplayName,placeTranslation,displayName,localizedSiteName,ready,text:lang => copy[nameLocale(lang)] || copy.en};
  if (typeof module === 'object' && module.exports) {
    useAliases(require('./area-search-aliases.js'));
    module.exports = api;
  } else {
    useAliases(root.DiveAtlasAreaSearchAliases);
    root.DiveAtlasAreaSearch = api;
    if (!root.DiveAtlasAreaSearchOnDemand) loadAliases().catch(error => console.warn(error));
  }
})(typeof window === 'object' ? window : globalThis);
