// Offline support (docs/offline.md). Loaded after the page's load event, so it
// adds nothing to startup: registers sw.js, hands a first visit's files to it,
// and says what needs a connection while the device is offline.
(() => {
  'use strict';
  if (window.DiveAtlasOfflineSupport) return;
  window.DiveAtlasOfflineSupport = true;

  const COPY = {
    en: 'You’re offline. Saved trips, your dive log and pages you’ve opened still work; sign-in, live conditions, photo uploads and suggestions need a connection.',
    zh: '当前没有网络。已保存的行程、潜水日志和打开过的页面仍可使用；登录、实时海况、上传照片和提交建议需要网络。',
    'zh-TW': '目前沒有網路。已儲存的行程、潛水日誌和開啟過的頁面仍可使用；登入、即時海況、上傳照片和提交建議需要網路。',
    ja: 'オフラインです。保存した旅行、ダイブログ、開いたページは使えます。ログイン、最新の海況、写真のアップロード、提案には接続が必要です。',
    ko: '오프라인 상태입니다. 저장한 여행, 다이브 로그, 열어 본 페이지는 사용할 수 있으며 로그인, 실시간 상태, 사진 업로드, 제안에는 연결이 필요합니다.',
    fr: 'Vous êtes hors ligne. Vos voyages, votre carnet de plongée et les pages ouvertes restent disponibles ; la connexion, les conditions en direct, l’envoi de photos et les suggestions nécessitent le réseau.',
    de: 'Du bist offline. Gespeicherte Reisen, dein Logbuch und geöffnete Seiten funktionieren weiter; Anmeldung, aktuelle Bedingungen, Foto-Uploads und Vorschläge brauchen eine Verbindung.',
    nl: 'Je bent offline. Opgeslagen reizen, je duiklogboek en geopende pagina’s werken nog; inloggen, actuele omstandigheden, foto’s uploaden en suggesties hebben verbinding nodig.',
    it: 'Sei offline. Viaggi salvati, logbook e pagine aperte funzionano ancora; accesso, condizioni in tempo reale, caricamento di foto e suggerimenti richiedono la connessione.',
    ru: 'Нет подключения. Сохранённые поездки, дайв-лог и открытые страницы доступны; для входа, текущих условий, загрузки фото и предложений нужна сеть.',
    pt: 'Você está offline. Viagens salvas, seu log de mergulho e páginas abertas continuam funcionando; login, condições ao vivo, envio de fotos e sugestões precisam de conexão.',
    es: 'Estás sin conexión. Tus viajes, tu bitácora y las páginas abiertas siguen disponibles; el inicio de sesión, las condiciones en vivo, subir fotos y las sugerencias necesitan conexión.',
    sv: 'Du är offline. Sparade resor, din dykloggbok och öppnade sidor fungerar; inloggning, aktuella förhållanden, fotouppladdning och förslag kräver anslutning.',
    no: 'Du er frakoblet. Lagrede reiser, dykkeloggen og åpnede sider virker fortsatt; innlogging, sanntidsforhold, bildeopplasting og forslag krever tilkobling.',
    id: 'Anda sedang offline. Perjalanan tersimpan, log selam, dan halaman yang dibuka tetap bisa dipakai; masuk akun, kondisi terkini, unggah foto, dan saran memerlukan koneksi.'
  };
  const text = () => {
    let lang = document.documentElement.lang || 'en';
    try { lang = localStorage.getItem('global-coral-map-lang') || lang; } catch (_) {}
    return COPY[lang] || COPY[String(lang).split('-')[0]] || COPY.en;
  };

  let notice = null;
  const show = () => {
    document.documentElement.classList.add('is-offline');
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'offline-notice';
      notice.id = 'offlineNotice';
      notice.setAttribute('role', 'status');
      notice.style.cssText = 'position:fixed;left:50%;bottom:calc(12px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483000;' +
        'width:max-content;max-width:min(560px,calc(100vw - 32px));box-sizing:border-box;padding:10px 40px 10px 14px;border-radius:12px;' +
        'background:rgba(15,23,42,.94);color:#f8fafc;font:500 13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)';
      const close = document.createElement('button');
      close.type = 'button';
      close.innerHTML = '<svg class="icon icon--20" aria-hidden="true"><use href="/assets/icons.svg?v=5a48745e7d#x"/></svg>';
      close.setAttribute('aria-label', 'Close');
      close.style.cssText = 'position:absolute;top:4px;right:6px;width:28px;height:28px;border:0;background:none;color:inherit;font-size:20px;line-height:1;cursor:pointer';
      close.onclick = () => { notice.hidden = true; };
      notice.append(document.createElement('span'), close);
      document.body.append(notice);
    }
    notice.firstChild.textContent = text();
    notice.hidden = false;
  };
  const hide = () => {
    document.documentElement.classList.remove('is-offline');
    if (notice) notice.hidden = true;
  };
  if (!navigator.onLine) show();
  window.addEventListener('offline', show);
  window.addEventListener('online', hide);
  // Sign-in and other /api/ links would end on the browser's own error page.
  document.addEventListener('click', event => {
    if (navigator.onLine) return;
    const link = event.target.closest?.('a[href^="/api/"]');
    if (!link) return;
    event.preventDefault();
    show();
  }, true);

  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const sw = navigator.serviceWorker;
  const controlled = !!sw.controller;
  sw.register('/sw.js').then(() => {
    if (controlled) return null;
    return sw.ready.then(registration => {
      const urls = [location.href, ...performance.getEntriesByType('resource').map(entry => entry.name)];
      registration.active?.postMessage({ type: 'diveatlas-keep', urls });
    });
  }).catch(error => console.warn('Offline support is unavailable:', error));
})();
