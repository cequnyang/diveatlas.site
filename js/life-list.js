// Marine life list: the species a diver has seen, kept in this browser like the dive log.
// Buttons carrying data-life-list-species toggle a species; species pages show one, and
// the dive log page (js/dive-career.js) marks species per logged dive. Nothing leaves the
// device except in a dive log link the diver chooses to share.
(function attachLifeList(root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DiveAtlasLifeList = api;
})(typeof window === 'undefined' ? globalThis : window, function buildLifeList(root) {
  'use strict';
  const KEY = 'diveatlas-life-list-v1';
  const SLUG = /^[a-z0-9-]{1,80}$/;
  const SITE = /^[A-Za-z0-9-]{1,150}$/;
  const MAX_SITES = 200;

  const copy = {
    en: {add:'I’ve seen it', on:'Seen it', added:'Added to your marine life list', removed:'Removed from your marine life list', view:'View list', title:'Marine life seen', count:'{seen} of {total} species', empty:'Mark the species you have seen, here or on any species page.', likely:'Likely at your dive sites', likelyAt:'Recorded near {place}', mark:'Seen it', all:'All species', atDive:'Marine life recorded nearby', remove:'Remove', footprint:'Footprint', years:'Diving years', species:'Species', sharedTitle:'Marine life they have seen', unavailable:'Browser storage is unavailable, so the list cannot be saved.'},
    zh: {add:'我见过', on:'已见过', added:'已加入海洋生物清单', removed:'已从海洋生物清单中移除', view:'查看清单', title:'见过的海洋生物', count:'{total} 种中见过 {seen} 种', empty:'在这里或任何物种页面标记你见过的物种。', likely:'你的潜点可能见到', likelyAt:'在{place}附近有记录', mark:'见过', all:'全部物种', atDive:'附近记录到的海洋生物', remove:'移除', footprint:'潜水足迹', years:'潜水年份', species:'物种', sharedTitle:'对方见过的海洋生物', unavailable:'浏览器存储不可用，无法保存清单。'},
    'zh-TW': {add:'我見過', on:'已見過', added:'已加入海洋生物清單', removed:'已從海洋生物清單中移除', view:'查看清單', title:'見過的海洋生物', count:'{total} 種中見過 {seen} 種', empty:'在這裡或任何物種頁面標記你見過的物種。', likely:'你的潛點可能見到', likelyAt:'在{place}附近有紀錄', mark:'見過', all:'全部物種', atDive:'附近紀錄到的海洋生物', remove:'移除', footprint:'潛水足跡', years:'潛水年份', species:'物種', sharedTitle:'對方見過的海洋生物', unavailable:'瀏覽器儲存空間無法使用，無法儲存清單。'},
    ja: {add:'見たことがある', on:'見た', added:'海の生き物リストに追加しました', removed:'海の生き物リストから削除しました', view:'リストを見る', title:'見た海の生き物', count:'{total}種中{seen}種', empty:'見た生き物をここか各生き物のページで記録しましょう。', likely:'あなたのダイブサイトで会えそう', likelyAt:'{place}周辺で記録あり', mark:'見た', all:'すべての生き物', atDive:'周辺で記録された生き物', remove:'削除', footprint:'ダイブの足跡', years:'ダイブした年', species:'生き物', sharedTitle:'このダイバーが見た海の生き物', unavailable:'ブラウザのストレージが使えないため、リストを保存できません。'},
    ko: {add:'본 적 있어요', on:'봤어요', added:'해양 생물 목록에 추가했습니다', removed:'해양 생물 목록에서 삭제했습니다', view:'목록 보기', title:'본 해양 생물', count:'{total}종 중 {seen}종', empty:'여기나 각 생물 페이지에서 본 생물을 표시하세요.', likely:'내 다이브 사이트에서 볼 수 있는 생물', likelyAt:'{place} 주변 기록', mark:'봤어요', all:'전체 생물', atDive:'주변에서 기록된 해양 생물', remove:'삭제', footprint:'다이빙 발자취', years:'다이빙 연도', species:'생물', sharedTitle:'이 다이버가 본 해양 생물', unavailable:'브라우저 저장소를 사용할 수 없어 목록을 저장할 수 없습니다.'},
    fr: {add:'Je l’ai vu', on:'Vu', added:'Ajouté à votre liste d’espèces', removed:'Retiré de votre liste d’espèces', view:'Voir la liste', title:'Espèces observées', count:'{seen} espèces sur {total}', empty:'Cochez les espèces que vous avez vues, ici ou sur la page de chaque espèce.', likely:'Probables sur vos sites', likelyAt:'Observé près de {place}', mark:'Vu', all:'Toutes les espèces', atDive:'Espèces observées à proximité', remove:'Retirer', footprint:'Empreinte', years:'Années de plongée', species:'Espèces', sharedTitle:'Les espèces que ce plongeur a vues', unavailable:'Le stockage du navigateur est indisponible ; la liste ne peut pas être enregistrée.'},
    de: {add:'Schon gesehen', on:'Gesehen', added:'Zu deiner Artenliste hinzugefügt', removed:'Aus deiner Artenliste entfernt', view:'Liste ansehen', title:'Gesehene Meerestiere', count:'{seen} von {total} Arten', empty:'Markiere die Arten, die du gesehen hast – hier oder auf jeder Artenseite.', likely:'Wahrscheinlich an deinen Plätzen', likelyAt:'Nachgewiesen bei {place}', mark:'Gesehen', all:'Alle Arten', atDive:'In der Nähe nachgewiesene Arten', remove:'Entfernen', footprint:'Fußabdruck', years:'Tauchjahre', species:'Arten', sharedTitle:'Meerestiere, die dieser Taucher gesehen hat', unavailable:'Der Browserspeicher ist nicht verfügbar, daher kann die Liste nicht gespeichert werden.'},
    nl: {add:'Gezien', on:'Gezien ✓', added:'Toegevoegd aan je soortenlijst', removed:'Verwijderd uit je soortenlijst', view:'Lijst bekijken', title:'Gezien zeeleven', count:'{seen} van {total} soorten', empty:'Vink de soorten aan die je hebt gezien, hier of op elke soortpagina.', likely:'Waarschijnlijk bij je duikstekken', likelyAt:'Waargenomen bij {place}', mark:'Gezien', all:'Alle soorten', atDive:'Zeeleven waargenomen in de buurt', remove:'Verwijderen', footprint:'Voetafdruk', years:'Duikjaren', species:'Soorten', sharedTitle:'Zeeleven dat deze duiker heeft gezien', unavailable:'Browseropslag is niet beschikbaar, dus de lijst kan niet worden opgeslagen.'},
    it: {add:'L’ho visto', on:'Visto', added:'Aggiunto alla tua lista di specie', removed:'Rimosso dalla tua lista di specie', view:'Vedi la lista', title:'Vita marina vista', count:'{seen} specie su {total}', empty:'Segna le specie che hai visto, qui o nella pagina di ogni specie.', likely:'Probabili nei tuoi siti', likelyAt:'Avvistato vicino a {place}', mark:'Visto', all:'Tutte le specie', atDive:'Vita marina avvistata nei dintorni', remove:'Rimuovi', footprint:'Impronta', years:'Anni di immersioni', species:'Specie', sharedTitle:'La vita marina che ha visto', unavailable:'L’archivio del browser non è disponibile, quindi la lista non può essere salvata.'},
    ru: {add:'Я видел', on:'Видел', added:'Добавлено в список морской жизни', removed:'Удалено из списка морской жизни', view:'Открыть список', title:'Увиденная морская жизнь', count:'{seen} из {total} видов', empty:'Отмечайте виды, которые вы видели, здесь или на странице любого вида.', likely:'Вероятно на ваших сайтах', likelyAt:'Отмечен около: {place}', mark:'Видел', all:'Все виды', atDive:'Морская жизнь, отмеченная рядом', remove:'Удалить', footprint:'Ваш след', years:'Годы погружений', species:'Виды', sharedTitle:'Морская жизнь, которую видел этот дайвер', unavailable:'Хранилище браузера недоступно, список нельзя сохранить.'},
    pt: {add:'Já vi', on:'Visto', added:'Adicionado à sua lista de espécies', removed:'Removido da sua lista de espécies', view:'Ver lista', title:'Vida marinha vista', count:'{seen} de {total} espécies', empty:'Marque as espécies que você viu, aqui ou na página de cada espécie.', likely:'Prováveis nos seus pontos', likelyAt:'Registrado perto de {place}', mark:'Vi', all:'Todas as espécies', atDive:'Vida marinha registrada por perto', remove:'Remover', footprint:'Pegada', years:'Anos de mergulho', species:'Espécies', sharedTitle:'A vida marinha que este mergulhador viu', unavailable:'O armazenamento do navegador não está disponível; a lista não pode ser salva.'},
    es: {add:'Lo he visto', on:'Visto', added:'Añadido a tu lista de especies', removed:'Quitado de tu lista de especies', view:'Ver lista', title:'Vida marina vista', count:'{seen} de {total} especies', empty:'Marca las especies que has visto, aquí o en la página de cada especie.', likely:'Probables en tus puntos', likelyAt:'Registrado cerca de {place}', mark:'Visto', all:'Todas las especies', atDive:'Vida marina registrada cerca', remove:'Quitar', footprint:'Huella', years:'Años de buceo', species:'Especies', sharedTitle:'La vida marina que ha visto', unavailable:'El almacenamiento del navegador no está disponible; la lista no se puede guardar.'},
    sv: {add:'Jag har sett den', on:'Sedd', added:'Tillagd i din artlista', removed:'Borttagen från din artlista', view:'Visa listan', title:'Sett marint liv', count:'{seen} av {total} arter', empty:'Markera arterna du har sett, här eller på varje artsida.', likely:'Troliga på dina dykplatser', likelyAt:'Observerad nära {place}', mark:'Sedd', all:'Alla arter', atDive:'Marint liv observerat i närheten', remove:'Ta bort', footprint:'Fotavtryck', years:'Dykår', species:'Arter', sharedTitle:'Marint liv som dykaren har sett', unavailable:'Webbläsarlagring är inte tillgänglig, så listan kan inte sparas.'},
    no: {add:'Jeg har sett den', on:'Sett', added:'Lagt til i artslisten', removed:'Fjernet fra artslisten', view:'Vis listen', title:'Sett marint liv', count:'{seen} av {total} arter', empty:'Merk artene du har sett, her eller på hver artsside.', likely:'Sannsynlige på dykkestedene dine', likelyAt:'Observert nær {place}', mark:'Sett', all:'Alle arter', atDive:'Marint liv observert i nærheten', remove:'Fjern', footprint:'Fotavtrykk', years:'Dykkeår', species:'Arter', sharedTitle:'Marint liv dykkeren har sett', unavailable:'Nettleserlagring er ikke tilgjengelig, så listen kan ikke lagres.'},
    id: {add:'Pernah lihat', on:'Sudah lihat', added:'Ditambahkan ke daftar biota laut', removed:'Dihapus dari daftar biota laut', view:'Lihat daftar', title:'Biota laut yang pernah dilihat', count:'{seen} dari {total} spesies', empty:'Tandai spesies yang pernah kamu lihat, di sini atau di halaman setiap spesies.', likely:'Mungkin ada di titik selammu', likelyAt:'Tercatat di dekat {place}', mark:'Pernah lihat', all:'Semua spesies', atDive:'Biota laut yang tercatat di sekitar', remove:'Hapus', footprint:'Jejak selam', years:'Tahun menyelam', species:'Spesies', sharedTitle:'Biota laut yang pernah dia lihat', unavailable:'Penyimpanan browser tidak tersedia, jadi daftar tidak dapat disimpan.'}
  };
  const language = lang => copy[lang] ? lang : copy[String(lang || '').split('-')[0]] ? String(lang).split('-')[0] : 'en';
  const text = (lang, key, values = {}) => String(copy[language(lang)][key] ?? copy.en[key] ?? key)
    .replace(/\{(\w+)\}/g, (match, name) => name in values ? String(values[name]) : match);

  // One row per species: its slug, when it was first marked, and the logged sites it was seen at.
  function clean(item) {
    if (!item || typeof item.slug !== 'string' || !SLUG.test(item.slug)) return null;
    const seenAt = Number.isSafeInteger(item.seenAt) && item.seenAt > 0 ? item.seenAt : Date.now();
    const sites = Array.isArray(item.sites) ? [...new Set(item.sites.filter(id => typeof id === 'string' && SITE.test(id)))].slice(0, MAX_SITES) : [];
    return {slug: item.slug, seenAt, sites};
  }
  function parse(textValue) {
    let raw = null;
    try { raw = JSON.parse(textValue || 'null'); } catch (_) {}
    if (raw?.version !== 1 || !Array.isArray(raw.species)) return [];
    const seen = new Set();
    return raw.species.map(clean).filter(item => item && !seen.has(item.slug) && seen.add(item.slug));
  }

  const base = {KEY, SLUG, clean, parse, text, language, languages: Object.keys(copy)};
  if (typeof root.document === 'undefined' || typeof root.localStorage === 'undefined') return Object.freeze(base);

  const doc = root.document;
  const lang = () => doc.documentElement.lang || 'en';
  const t = (key, values) => text(lang(), key, values);
  const listeners = new Set();
  let species = [], storageOK = true;
  try { species = parse(root.localStorage.getItem(KEY)); } catch (_) { storageOK = false; }

  function write() {
    try {
      root.localStorage.setItem(KEY, JSON.stringify({version: 1, species}));
      storageOK = true;
    } catch (_) {
      storageOK = false;
    }
  }
  function changed() {
    write();
    paintAll();
    listeners.forEach(listener => listener(all()));
  }

  const all = () => species.map(item => ({...item, sites: [...item.sites]}));
  const find = slug => species.find(item => item.slug === slug);
  const has = (slug, site) => { const item = find(slug); return Boolean(item && (!site || item.sites.includes(site))); };

  // Marks a species seen, at a logged site when one is given. True when something changed.
  function mark(slug, site) {
    if (!SLUG.test(slug || '') || (site && !SITE.test(site))) return false;
    const item = find(slug);
    if (item) {
      if (!site || item.sites.includes(site)) return false;
      item.sites.push(site);
    } else species.push({slug, seenAt: Date.now(), sites: site ? [site] : []});
    changed();
    return true;
  }
  // Without a site the species leaves the list; with one, only that dive forgets it, and a
  // species seen at no remaining dive leaves the list too.
  function unmark(slug, site) {
    const item = find(slug);
    if (!item) return;
    if (site) item.sites = item.sites.filter(id => id !== site);
    if (!site || !item.sites.length) species = species.filter(entry => entry.slug !== slug);
    changed();
  }

  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  function paint(button) {
    const on = has(button.dataset.lifeListSpecies, button.dataset.lifeListSite);
    button.setAttribute('aria-pressed', String(on));
    button.classList.toggle('is-seen', on);
    const label = doc.createElement('span');
    label.textContent = t(on ? 'on' : (button.dataset.lifeListLabel || 'add'));
    button.innerHTML = on ? CHECK : EYE;
    button.append(label);
    button.hidden = false;
  }
  const paintAll = () => doc.querySelectorAll('[data-life-list-species]').forEach(paint);

  let feedbackTimer;
  function feedback(message) {
    if (!doc.querySelector('.species-page')) return;
    let node = doc.getElementById('lifeListFeedback');
    if (!node) {
      node = doc.createElement('div');
      node.id = 'lifeListFeedback';
      node.className = 'life-list-feedback';
      node.setAttribute('role', 'status');
      doc.body.append(node);
    }
    const span = doc.createElement('span');
    span.textContent = message;
    const link = doc.createElement('a');
    link.href = '/dive-log/#life-list';
    link.textContent = t('view');
    node.replaceChildren(span, link);
    node.hidden = false;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { node.hidden = true; }, 4000);
  }

  doc.addEventListener('click', event => {
    const button = event.target.closest?.('[data-life-list-species]');
    if (!button) return;
    event.preventDefault();
    const slug = button.dataset.lifeListSpecies, site = button.dataset.lifeListSite || undefined;
    if (has(slug, site)) {
      unmark(slug, site);
      feedback(t('removed'));
      return;
    }
    if (mark(slug, site)) {
      root.DiveAtlasAnalytics?.track('content_save', {kind: 'species-seen', surface: button.dataset.lifeListSurface || 'button'});
    }
    feedback(storageOK ? t('added') : t('unavailable'));
  });
  root.addEventListener('diveatlas:language-change', paintAll);
  root.addEventListener('storage', event => {
    if (event.key !== KEY) return;
    species = parse(event.newValue);
    paintAll();
    listeners.forEach(listener => listener(all()));
  });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', paintAll);
  else paintAll();

  return Object.freeze({
    ...base, all, has, mark, unmark, paint, paintAll,
    get storageOK() { return storageOK; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
  });
});
