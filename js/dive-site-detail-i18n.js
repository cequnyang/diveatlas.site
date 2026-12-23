(() => {
  'use strict';

  const languages = ['zh', 'es', 'de', 'fr', 'ja', 'pt', 'it', 'ru', 'ko', 'nl', 'id', 'sv', 'no'];
  // Each row follows the language order above so the shared detail page can
  // localize its fixed UI without duplicating its rendering templates.
  const rows = [
    ['Pull down to return to map', ['下拉返回地图', 'Desliza hacia abajo para volver al mapa', 'Zum Zurückkehren zur Karte nach unten ziehen', 'Tirez vers le bas pour revenir à la carte', '下に引いて地図に戻る', 'Puxe para baixo para voltar ao mapa', 'Trascina verso il basso per tornare alla mappa', 'Потяните вниз, чтобы вернуться к карте', '아래로 당겨 지도로 돌아가기', 'Trek omlaag om terug te gaan naar de kaart', 'Tarik ke bawah untuk kembali ke peta', 'Dra nedåt för att återgå till kartan', 'Trekk ned for å gå tilbake til kartet']],
    ['Release to return to map', ['松开返回地图', 'Suelta para volver al mapa', 'Loslassen, um zur Karte zurückzukehren', 'Relâchez pour revenir à la carte', '指を離して地図に戻る', 'Solte para voltar ao mapa', 'Rilascia per tornare alla mappa', 'Отпустите, чтобы вернуться к карте', '손을 놓아 지도로 돌아가기', 'Laat los om terug te gaan naar de kaart', 'Lepaskan untuk kembali ke peta', 'Släpp för att återgå till kartan', 'Slipp for å gå tilbake til kartet']],
    ['Returning to map…', ['正在返回地图…', 'Volviendo al mapa…', 'Zurück zur Karte…', 'Retour à la carte…', '地図に戻っています…', 'Voltando ao mapa…', 'Ritorno alla mappa…', 'Возвращение к карте…', '지도로 돌아가는 중…', 'Terug naar de kaart…', 'Kembali ke peta…', 'Återgår till kartan…', 'Går tilbake til kartet…']],
    ['Checking account…', ['正在检查账户…', 'Comprobando cuenta…', 'Konto wird geprüft…', 'Vérification du compte…', 'アカウントを確認中…', 'Verificando conta…', 'Verifica account…', 'Проверка аккаунта…', '계정 확인 중…', 'Account controleren…', 'Memeriksa akun…', 'Kontrollerar konto…', 'Kontrollerer konto…']],
    ['Not signed in', ['未登录', 'Sin sesión iniciada', 'Nicht angemeldet', 'Non connecté', '未ログイン', 'Não conectado', 'Accesso non effettuato', 'Вход не выполнен', '로그인하지 않음', 'Niet ingelogd', 'Belum masuk', 'Inte inloggad', 'Ikke pålogget']],
    ['Sign in with Google', ['使用 Google 登录', 'Iniciar sesión con Google', 'Mit Google anmelden', 'Se connecter avec Google', 'Google でログイン', 'Entrar com Google', 'Accedi con Google', 'Войти через Google', 'Google로 로그인', 'Inloggen met Google', 'Masuk dengan Google', 'Logga in med Google', 'Logg på med Google']],
    ['Sign out', ['退出登录', 'Cerrar sesión', 'Abmelden', 'Se déconnecter', 'ログアウト', 'Sair', 'Esci', 'Выйти', '로그아웃', 'Uitloggen', 'Keluar', 'Logga ut', 'Logg ut']],
    ['Keep exploring', [
      '继续探索', 'Sigue explorando', 'Weiter entdecken', 'Continuer à explorer',
      '探索を続ける', 'Continue a explorar', 'Continua a esplorare', 'Продолжить исследование',
      '계속 둘러보기', 'Verder ontdekken', 'Terus menjelajah', 'Fortsätt utforska', 'Fortsett å utforske'
    ]],
    ['More dive sites', [
      '更多潜水点', 'Más sitios de buceo', 'Weitere Tauchplätze', 'Autres sites de plongée',
      'その他のダイビングスポット', 'Mais locais de mergulho', 'Altri siti di immersione', 'Другие места для дайвинга',
      '다른 다이빙 포인트', 'Meer duiklocaties', 'Situs selam lainnya', 'Fler dykplatser', 'Flere dykkesteder'
    ]],
    ['Related dive sites', [
      '相关潜水点', 'Sitios de buceo relacionados', 'Ähnliche Tauchplätze',
      'Sites de plongée associés', '関連するダイビングスポット', 'Locais de mergulho relacionados',
      'Siti di immersione correlati', 'Похожие места для дайвинга', '관련 다이빙 포인트',
      'Gerelateerde duiklocaties', 'Situs selam terkait', 'Relaterade dykplatser', 'Relaterte dykkesteder'
    ]],
    // "Getting there" (js/site-airports.js).
    ['Major airport', [
      '大型机场', 'Aeropuerto principal', 'Großflughafen', 'Grand aéroport',
      '主要空港', 'Aeroporto principal', 'Aeroporto principale', 'Крупный аэропорт',
      '주요 공항', 'Grote luchthaven', 'Bandara utama', 'Större flygplats', 'Stor flyplass'
    ]],
    ['Directions', [
      '路线', 'Cómo llegar', 'Route', 'Itinéraire',
      'ルート', 'Rotas', 'Indicazioni', 'Маршрут',
      '경로', 'Route', 'Rute', 'Vägbeskrivning', 'Veibeskrivelse'
    ]],
    ['Straight-line distances to airports with scheduled flights.', [
      '到有定期航班机场的直线距离。', 'Distancias en línea recta a aeropuertos con vuelos regulares.', 'Luftlinie zu Flughäfen mit Linienflügen.', 'Distances à vol d’oiseau jusqu’aux aéroports desservis par des vols réguliers.', '定期便のある空港までの直線距離です。', 'Distâncias em linha reta até aeroportos com voos regulares.', 'Distanze in linea d’aria dagli aeroporti con voli di linea.', 'Расстояния по прямой до аэропортов с регулярными рейсами.', '정기 항공편이 있는 공항까지의 직선거리입니다.', 'Afstanden hemelsbreed tot luchthavens met lijnvluchten.', 'Jarak garis lurus ke bandara dengan penerbangan terjadwal.', 'Fågelvägen till flygplatser med reguljärflyg.', 'Avstand i luftlinje til flyplasser med rutefly.'
    ]],
    ['Check transfers and boat access locally.', [
      '请向当地确认接驳和乘船安排。', 'Consulta localmente los traslados y el acceso en barco.', 'Transfers und Bootszugang vor Ort klären.', 'Renseignez-vous sur place pour les transferts et l’accès en bateau.', '送迎やボートでのアクセスは現地で確認してください。', 'Confirme localmente os traslados e o acesso de barco.', 'Verifica sul posto trasferimenti e accesso in barca.', 'Трансфер и доступ на лодке уточняйте на месте.', '이동편과 보트 접근은 현지에서 확인하세요.', 'Vraag ter plaatse naar transfers en boottoegang.', 'Pastikan transfer dan akses kapal di lokasi.', 'Kontrollera transfer och båtresor på plats.', 'Sjekk transport og båttilgang lokalt.'
    ]],
    ['Representative image · not this dive site', [
      '示意图片 · 非该潜点实景', 'Imagen ilustrativa · no es de este sitio',
      'Beispielbild · nicht von diesem Tauchplatz', 'Image illustrative · pas de ce site',
      'イメージ画像 · このスポットの実景ではありません', 'Imagem ilustrativa · não é deste local',
      'Immagine rappresentativa · non di questo sito', 'Иллюстрация · не фото этого места',
      '예시 이미지 · 이 다이빙 장소의 실제 사진이 아닙니다', 'Voorbeeldfoto · niet van deze duiklocatie',
      'Gambar ilustrasi · bukan foto lokasi ini', 'Illustrativ bild · inte från platsen',
      'Illustrasjonsbilde · ikke fra stedet'
    ]],
    ['Been diving here? Share a real photo.', [
      '在这里潜过水？分享你的实拍照片。', '¿Has buceado aquí? Comparte una foto real.',
      'Hier getaucht? Teile ein echtes Foto.', 'Vous avez plongé ici ? Partagez une vraie photo.',
      'ここでダイビングしましたか？実際の写真を共有しましょう。', 'Já mergulhou aqui? Partilhe uma foto real.',
      'Hai fatto immersioni qui? Condividi una foto reale.', 'Вы ныряли здесь? Поделитесь настоящим фото.',
      '이곳에서 다이빙하셨나요? 실제 사진을 공유해 주세요.', 'Hier gedoken? Deel een echte foto.',
      'Pernah menyelam di sini? Bagikan foto asli.', 'Har du dykt här? Dela ett riktigt foto.',
      'Har du dykket her? Del et ekte bilde.'
    ]],
    ['Share a real photo', [
      '分享实拍照片', 'Compartir una foto real',
      'Echtes Foto teilen', 'Partager une vraie photo',
      '実際の写真を共有', 'Partilhe uma foto real',
      'Condividi una foto reale', 'Поделиться настоящим фото',
      '실제 사진 공유하기', 'Deel een echte foto',
      'Bagikan foto asli', 'Dela ett riktigt foto',
      'Del et ekte bilde'
    ]],
    ['Dive Site', [
      '潜水点', 'Sitio de buceo',
      'Tauchplatz', 'Site de plongée',
      'ダイビングスポット', 'Local de mergulho',
      'Sito d’immersione', 'Место для дайвинга',
      '다이빙 포인트', 'Duiklocatie',
      'Situs selam', 'Dykplats',
      'Dykkested'
    ]],
    ['Loading dive site…', [
      '正在加载潜水点…', 'Cargando sitio de buceo…',
      'Tauchplatz wird geladen…', 'Chargement du site de plongée…',
      'ダイビングスポットを読み込み中…', 'Carregando local de mergulho…',
      'Caricamento del sito d’immersione…', 'Загрузка места для дайвинга…',
      '다이빙 포인트를 불러오는 중…', 'Duiklocatie laden…',
      'Memuat situs selam…', 'Läser in dykplats…',
      'Laster inn dykkested…'
    ]],
    ['Please wait while the site details load.', [
      '请稍候，正在加载潜水点详情。', 'Espera mientras se cargan los detalles.',
      'Bitte warten Sie, während die Tauchplatzdetails geladen werden.', 'Veuillez patienter pendant le chargement des détails.',
      '詳細を読み込んでいます。しばらくお待ちください。', 'Aguarde enquanto os detalhes são carregados.',
      'Attendi mentre vengono caricati i dettagli.', 'Подождите, пока загрузятся сведения о месте.',
      '장소 정보를 불러오는 동안 잠시 기다려 주세요.', 'Even wachten terwijl de gegevens worden geladen.',
      'Tunggu hingga detail situs dimuat.', 'Vänta medan platsinformationen läses in.',
      'Vent mens stedsdetaljene lastes inn.'
    ]],
    ['Choose a dive site', [
      '选择一个潜水点', 'Elige un sitio de buceo',
      'Wählen Sie einen Tauchplatz', 'Choisissez un site de plongée',
      'ダイビングスポットを選択', 'Escolha um local de mergulho',
      'Scegli un sito d’immersione', 'Выберите место для дайвинга',
      '다이빙 포인트를 선택하세요', 'Kies een duiklocatie',
      'Pilih situs selam', 'Välj en dykplats',
      'Velg et dykkested'
    ]],
    ['This link needs a valid dive-site ID. Open a dive site from the map.', [
      '此链接需要有效的潜水点 ID。请从地图打开一个潜水点。', 'Este enlace necesita un ID válido. Abre un sitio desde el mapa.',
      'Dieser Link benötigt eine gültige Tauchplatz-ID. Öffnen Sie einen Platz über die Karte.', 'Ce lien nécessite un identifiant valide. Ouvrez un site depuis la carte.',
      '有効なスポット ID が必要です。地図からスポットを開いてください。', 'Este link precisa de um ID válido. Abra um local pelo mapa.',
      'Questo link richiede un ID valido. Apri un sito dalla mappa.', 'Для ссылки нужен действительный ID. Откройте место на карте.',
      '유효한 포인트 ID가 필요합니다. 지도에서 포인트를 여세요.', 'Deze link vereist een geldig ID. Open een locatie vanaf de kaart.',
      'Tautan ini memerlukan ID yang valid. Buka situs dari peta.', 'Länken behöver ett giltigt ID. Öppna en plats från kartan.',
      'Lenken trenger en gyldig ID. Åpne et sted fra kartet.'
    ]],
    ['Dive site unavailable', [
      '无法查看潜水点', 'Sitio de buceo no disponible',
      'Tauchplatz nicht verfügbar', 'Site de plongée indisponible',
      'スポットを利用できません', 'Local de mergulho indisponível',
      'Sito d’immersione non disponibile', 'Место для дайвинга недоступно',
      '다이빙 포인트를 사용할 수 없습니다', 'Duiklocatie niet beschikbaar',
      'Situs selam tidak tersedia', 'Dykplatsen är inte tillgänglig',
      'Dykkestedet er ikke tilgjengelig'
    ]],
    ['This dive site is not available in the published data. You can still explore the map.', [
      '此潜水点不在已发布的数据中。你仍可以浏览地图。', 'Este sitio no está en los datos publicados. Aún puedes explorar el mapa.',
      'Dieser Tauchplatz ist in den veröffentlichten Daten nicht verfügbar. Sie können weiterhin die Karte erkunden.', 'Ce site ne figure pas dans les données publiées. Vous pouvez tout de même explorer la carte.',
      'このスポットは公開データにありません。地図は引き続きご覧いただけます。', 'Este local não está nos dados publicados. Você ainda pode explorar o mapa.',
      'Questo sito non è presente nei dati pubblicati. Puoi comunque esplorare la mappa.', 'Этого места нет в опубликованных данных. Вы всё ещё можете изучать карту.',
      '이 다이빙 포인트는 공개 데이터에 없습니다. 지도는 계속 둘러볼 수 있습니다.', 'Deze duiklocatie staat niet in de gepubliceerde gegevens. U kunt de kaart wel verkennen.',
      'Situs ini tidak tersedia dalam data yang dipublikasikan. Anda tetap dapat menjelajahi peta.', 'Dykplatsen finns inte i de publicerade uppgifterna. Du kan fortfarande utforska kartan.',
      'Dykkestedet finnes ikke i de publiserte dataene. Du kan fortsatt utforske kartet.'
    ]],
    ['Unable to load this dive site', [
      '无法加载此潜水点', 'No se pudo cargar este sitio de buceo',
      'Dieser Tauchplatz konnte nicht geladen werden', 'Impossible de charger ce site de plongée',
      'このスポットを読み込めません', 'Não foi possível carregar este local',
      'Impossibile caricare questo sito', 'Не удалось загрузить это место для дайвинга',
      '이 다이빙 포인트를 불러올 수 없습니다', 'Deze duiklocatie kan niet worden geladen',
      'Situs selam ini tidak dapat dimuat', 'Det gick inte att läsa in dykplatsen',
      'Kunne ikke laste inn dykkestedet'
    ]],
    ['Please check your connection and try again.', [
      '请检查网络连接后重试。', 'Comprueba tu conexión e inténtalo de nuevo.',
      'Bitte prüfen Sie Ihre Verbindung und versuchen Sie es erneut.', 'Vérifiez votre connexion et réessayez.',
      '接続を確認して、もう一度お試しください。', 'Verifique sua conexão e tente novamente.',
      'Controlla la connessione e riprova.', 'Проверьте подключение и попробуйте ещё раз.',
      '연결을 확인한 후 다시 시도하세요.', 'Controleer uw verbinding en probeer het opnieuw.',
      'Periksa koneksi Anda lalu coba lagi.', 'Kontrollera anslutningen och försök igen.',
      'Sjekk tilkoblingen og prøv igjen.'
    ]],
    ['Try again', [
      '重试', 'Reintentar',
      'Erneut versuchen', 'Réessayer',
      '再試行', 'Tentar novamente',
      'Riprova', 'Повторить попытку',
      '다시 시도', 'Opnieuw proberen',
      'Coba lagi', 'Försök igen',
      'Prøv igjen'
    ]],
    ['Return to the DiveAtlas map', [
      '返回 DiveAtlas 地图', 'Volver al mapa de DiveAtlas',
      'Zurück zur DiveAtlas-Karte', 'Retourner à la carte DiveAtlas',
      'DiveAtlas の地図に戻る', 'Voltar ao mapa do DiveAtlas',
      'Torna alla mappa DiveAtlas', 'Вернуться к карте DiveAtlas',
      'DiveAtlas 지도로 돌아가기', 'Terug naar de DiveAtlas-kaart',
      'Kembali ke peta DiveAtlas', 'Tillbaka till DiveAtlas-kartan',
      'Tilbake til DiveAtlas-kartet'
    ]],
    ['Open full-size photo preview', [
      '打开大图预览', 'Abrir vista previa de la foto completa',
      'Foto in voller Größe anzeigen', 'Ouvrir l’aperçu de la photo en taille réelle',
      '写真を原寸大で表示', 'Abrir prévia da foto em tamanho real',
      'Apri l’anteprima della foto a grandezza naturale', 'Открыть полноразмерное фото',
      '전체 크기 사진 미리보기 열기', 'Voorbeeld op ware grootte openen',
      'Buka pratinjau foto ukuran penuh', 'Öppna förhandsvisning i full storlek',
      'Åpne forhåndsvisning i full størrelse'
    ]],
    ['No site photo is available.', [
      '暂无该潜水点的照片。', 'No hay fotos disponibles de este sitio.',
      'Für diesen Tauchplatz ist kein Foto verfügbar.', 'Aucune photo n’est disponible pour ce site.',
      'このスポットの写真はありません。', 'Não há foto disponível para este local.',
      'Non è disponibile una foto del sito.', 'Для этого места нет фотографий.',
      '이 포인트의 사진이 없습니다.', 'Er is geen foto van deze locatie beschikbaar.',
      'Foto situs ini tidak tersedia.', 'Det finns inget foto av platsen.',
      'Det finnes ikke noe bilde av stedet.'
    ]],
    ['Dive site actions', [
      '潜水点操作', 'Acciones del sitio',
      'Aktionen zum Tauchplatz', 'Actions du site de plongée',
      'スポットの操作', 'Ações do local',
      'Azioni del sito', 'Действия с местом',
      '다이빙 포인트 작업', 'Acties voor duiklocatie',
      'Tindakan situs selam', 'Åtgärder för dykplatsen',
      'Handlinger for dykkestedet'
    ]],
    // Keep the brand lockup unchanged in every locale; only nearby UI copy is translated.
    ['DiveAtlas Rating', [
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating'
    ]],
    ['DiveAtlas rating', [
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating', 'diveAtlas Rating',
      'diveAtlas Rating'
    ]],
    ['Rating', [
      '评分', 'Valoración',
      'Bewertung', 'Note',
      '評価', 'Avaliação',
      'Valutazione', 'Оценка',
      '평점', 'Beoordeling',
      'Penilaian', 'Betyg',
      'Vurdering'
    ]],
    ['Loading rating…', [
      '正在加载评分…', 'Cargando valoración…',
      'Bewertung wird geladen…', 'Chargement de la note…',
      '評価を読み込み中…', 'Carregando avaliação…',
      'Caricamento della valutazione…', 'Загрузка оценки…',
      '평점을 불러오는 중…', 'Beoordeling laden…',
      'Memuat penilaian…', 'Läser in betyg…',
      'Laster inn vurdering…'
    ]],
    ['Monthly Rating', [
      '月度评分', 'Valoración mensual',
      'Monatliche Bewertung', 'Note mensuelle',
      '月別評価', 'Avaliação mensal',
      'Valutazione mensile', 'Оценка по месяцам',
      '월간 평점', 'Maandelijkse beoordeling',
      'Penilaian bulanan', 'Månadsbetyg',
      'Månedlig vurdering'
    ]],
    ['Monthly dive-site rating scores', [
      '潜水点月度评分', 'Puntuaciones mensuales del sitio',
      'Monatliche Bewertungen des Tauchplatzes', 'Notes mensuelles du site de plongée',
      '月ごとのスポット評価', 'Pontuações mensais do local de mergulho',
      'Punteggi mensili del sito d’immersione', 'Ежемесячные оценки места для дайвинга',
      '월별 다이빙 포인트 평점', 'Maandelijkse beoordelingen van de duiklocatie',
      'Skor penilaian situs per bulan', 'Månatliga betyg för dykplatsen',
      'Månedlige vurderinger av dykkestedet'
    ]],
    ['Collapse monthly rating chart', [
      '收起月度评分图表', 'Contraer el gráfico de valoración mensual',
      'Monatliches Bewertungsdiagramm einklappen', 'Réduire le graphique des notes mensuelles',
      '月別評価チャートを折りたたむ', 'Recolher o gráfico de avaliações mensais',
      'Riduci il grafico delle valutazioni mensili', 'Свернуть график оценок по месяцам',
      '월간 평점 차트 접기', 'Maandelijkse beoordelingsgrafiek inklappen',
      'Ciutkan grafik penilaian bulanan', 'Fäll ihop diagrammet med månadsbetyg',
      'Skjul diagrammet for månedlige vurderinger'
    ]],
    ['Map preview', [
      '地图预览', 'Vista previa del mapa',
      'Kartenvorschau', 'Aperçu de la carte',
      '地図プレビュー', 'Prévia do mapa',
      'Anteprima della mappa', 'Предварительный просмотр карты',
      '지도 미리보기', 'Kaartvoorbeeld',
      'Pratinjau peta', 'Kartförhandsvisning',
      'Kartforhåndsvisning'
    ]],
    ['View on the DiveAtlas map', [
      '在 DiveAtlas 地图中查看', 'Ver en el mapa de DiveAtlas',
      'Auf der DiveAtlas-Karte ansehen', 'Voir sur la carte DiveAtlas',
      'DiveAtlas の地図で見る', 'Ver no mapa do DiveAtlas',
      'Visualizza sulla mappa DiveAtlas', 'Посмотреть на карте DiveAtlas',
      'DiveAtlas 지도에서 보기', 'Bekijken op de DiveAtlas-kaart',
      'Lihat di peta DiveAtlas', 'Visa på DiveAtlas-kartan',
      'Vis på DiveAtlas-kartet'
    ]],
    ['View on map', [
      '在地图上查看', 'Ver en el mapa',
      'Auf der Karte ansehen', 'Voir sur la carte',
      '地図で見る', 'Ver no mapa',
      'Visualizza sulla mappa', 'Посмотреть на карте',
      '지도에서 보기', 'Bekijken op kaart',
      'Lihat di peta', 'Visa på kartan',
      'Vis på kartet'
    ]],
    ['Share this dive site', [
      '分享此潜水点', 'Compartir este sitio de buceo',
      'Diesen Tauchplatz teilen', 'Partager ce site de plongée',
      'このスポットを共有', 'Compartilhar este local',
      'Condividi questo sito d’immersione', 'Поделиться местом для дайвинга',
      '이 다이빙 포인트 공유', 'Deze duiklocatie delen',
      'Bagikan situs selam ini', 'Dela den här dykplatsen',
      'Del dette dykkestedet'
    ]],
    // The shared header's buttons and the title's bookmark, until the trip
    // panel (with the same words from the map's trip copy) takes them over.
    ['Share this page', [
      '分享此页面', 'Compartir esta página',
      'Diese Seite teilen', 'Partager cette page',
      'このページを共有', 'Compartilhar esta página',
      'Condividi questa pagina', 'Поделиться этой страницей',
      '이 페이지 공유', 'Deze pagina delen',
      'Bagikan halaman ini', 'Dela den här sidan',
      'Del denne siden'
    ]],
    ['My trips', [
      '我的行程', 'Mis viajes',
      'Meine Reisen', 'Mes voyages',
      'マイトリップ', 'Minhas viagens',
      'I miei viaggi', 'Мои поездки',
      '내 여행', 'Mijn reizen',
      'Perjalanan saya', 'Mina resor',
      'Mine reiser'
    ]],
    ['Save to trip', [
      '保存到行程', 'Guardar en un viaje',
      'In einer Reise speichern', 'Enregistrer dans un voyage',
      '旅行に保存', 'Guardar numa viagem',
      'Salva in un viaggio', 'Сохранить в поездку',
      '여행에 저장', 'Opslaan in een reis',
      'Simpan ke perjalanan', 'Spara i en resa',
      'Lagre i en reise'
    ]],
    ['Location hierarchy', [
      '位置层级', 'Jerarquía de ubicación',
      'Standorthierarchie', 'Hiérarchie des lieux',
      '場所の階層', 'Hierarquia de localização',
      'Gerarchia della località', 'Иерархия местоположения',
      '위치 계층', 'Locatiehiërarchie',
      'Hierarki lokasi', 'Platsens hierarki',
      'Stedshierarki'
    ]],
    ['Also recorded as:', [
      '另有记录名称：', 'También registrado como:',
      'Auch bekannt als:', 'Également répertorié sous :',
      '別名：', 'Também registrado como:',
      'Registrato anche come:', 'Также известен как:',
      '다음 이름으로도 기록됨:', 'Ook geregistreerd als:',
      'Juga tercatat sebagai:', 'Även registrerad som:',
      'Også registrert som:'
    ]],
    ['Dive details', [
      '潜水详情', 'Detalles de buceo',
      'Tauchdetails', 'Détails de plongée',
      'ダイビング情報', 'Detalhes do mergulho',
      'Dettagli dell’immersione', 'Сведения о погружении',
      '다이빙 상세 정보', 'Duikgegevens',
      'Detail penyelaman', 'Dykdetaljer',
      'Dykkeinformasjon'
    ]],
    ['Coordinates', [
      '坐标', 'Coordenadas',
      'Koordinaten', 'Coordonnées',
      '座標', 'Coordenadas',
      'Coordinate', 'Координаты',
      '좌표', 'Coördinaten',
      'Koordinat', 'Koordinater',
      'Koordinater'
    ]],
    ['Open in Google Maps', [
      '在 Google Maps 中打开', 'Abrir en Google Maps',
      'In Google Maps öffnen', 'Ouvrir dans Google Maps',
      'Google Maps で開く', 'Abrir no Google Maps',
      'Apri in Google Maps', 'Открыть в Google Maps',
      'Google Maps에서 열기', 'Openen in Google Maps',
      'Buka di Google Maps', 'Öppna i Google Maps',
      'Åpne i Google Maps'
    ]],
    ['Source-reported depths', [
      '来源记录的深度', 'Profundidades indicadas por las fuentes',
      'Von Quellen gemeldete Tiefen', 'Profondeurs indiquées par les sources',
      '出典に記載された水深', 'Profundidades informadas pelas fontes',
      'Profondità riportate dalle fonti', 'Глубины по данным источников',
      '출처에 기록된 수심', 'Diepten volgens bronnen',
      'Kedalaman menurut sumber', 'Djup enligt källor', 'Dybder oppgitt av kilder'
    ]],
    ['Recorded experience levels', [
      '来源记录的经验等级', 'Niveles de experiencia registrados',
      'Erfasste Erfahrungsstufen', 'Niveaux d’expérience enregistrés',
      '記録された経験レベル', 'Níveis de experiência registrados',
      'Livelli di esperienza registrati', 'Указанные уровни опыта',
      '기록된 경험 수준', 'Geregistreerde ervaringsniveaus',
      'Tingkat pengalaman tercatat', 'Registrerade erfarenhetsnivåer', 'Registrerte erfaringsnivåer'
    ]],
    ['Depth (meaning unverified)', [
      '深度（含义未核实）', 'Profundidad (significado sin verificar)',
      'Tiefe (Bedeutung ungeprüft)', 'Profondeur (sens non vérifié)',
      '水深（定義未確認）', 'Profundidade (significado não verificado)',
      'Profondità (significato non verificato)', 'Глубина (значение не проверено)',
      '수심 (의미 미확인)', 'Diepte (betekenis niet geverifieerd)',
      'Kedalaman (makna belum diverifikasi)', 'Djup (betydelse ej verifierad)', 'Dybde (betydning ikke bekreftet)'
    ]],
    ['Recorded depth', [
      '记录深度', 'Profundidad registrada',
      'Erfasste Tiefe', 'Profondeur enregistrée',
      '記録された水深', 'Profundidade registrada',
      'Profondità registrata', 'Зафиксированная глубина',
      '기록된 수심', 'Geregistreerde diepte',
      'Kedalaman tercatat', 'Registrerat djup',
      'Registrert dybde'
    ]],
    ['Recorded depth range', [
      '记录深度范围', 'Rango de profundidad registrado',
      'Erfasster Tiefenbereich', 'Plage de profondeur enregistrée',
      '記録された水深範囲', 'Faixa de profundidade registrada',
      'Intervallo di profondità registrato', 'Зафиксированный диапазон глубин',
      '기록된 수심 범위', 'Geregistreerd dieptebereik',
      'Rentang kedalaman tercatat', 'Registrerat djupintervall',
      'Registrert dybdeområde'
    ]],
    ['Difficulty', [
      '难度', 'Dificultad',
      'Schwierigkeit', 'Difficulté',
      '難易度', 'Dificuldade',
      'Difficoltà', 'Сложность',
      '난이도', 'Moeilijkheid',
      'Kesulitan', 'Svårighetsgrad',
      'Vanskelighetsgrad'
    ]],
    ['Beginner', [
      '初级', 'Principiante',
      'Anfänger', 'Débutant',
      '初級', 'Iniciante',
      'Principiante', 'Начальный',
      '초급', 'Beginner',
      'Pemula', 'Nybörjare',
      'Nybegynner'
    ]],
    ['Intermediate', [
      '中级', 'Intermedio',
      'Fortgeschritten', 'Intermédiaire',
      '中級', 'Intermediário',
      'Intermedio', 'Средний',
      '중급', 'Gemiddeld',
      'Menengah', 'Medel',
      'Middels'
    ]],
    ['Advanced', [
      '高级', 'Avanzado',
      'Fortgeschritten', 'Avancé',
      '上級', 'Avançado',
      'Avanzato', 'Продвинутый',
      '고급', 'Gevorderd',
      'Lanjutan', 'Avancerad',
      'Avansert'
    ]],
    ['Expert', [
      '专家', 'Experto',
      'Experte', 'Expert',
      'エキスパート', 'Especialista',
      'Esperto', 'Эксперт',
      '전문가', 'Expert',
      'Ahli', 'Expert',
      'Ekspert'
    ]],
    // Canonical category words are translated individually; unknown source terms remain intact.
    ['marine', [
      '海洋', 'marino',
      'Meer', 'marin',
      '海洋', 'marinho',
      'marino', 'морская среда',
      '해양', 'marien',
      'laut', 'marin',
      'marin'
    ]],
    ['lake', [
      '湖泊', 'lago',
      'See', 'lac',
      '湖', 'lago',
      'lago', 'озеро',
      '호수', 'meer',
      'danau', 'sjö',
      'innsjø'
    ]],
    ['river', [
      '河流', 'río',
      'Fluss', 'rivière',
      '川', 'rio',
      'fiume', 'река',
      '강', 'rivier',
      'sungai', 'flod',
      'elv'
    ]],
    ['spring', [
      '泉', 'manantial',
      'Quelle', 'source',
      '泉', 'nascente',
      'sorgente', 'родник',
      '샘', 'bron',
      'mata air', 'källa',
      'kilde'
    ]],
    ['pool', [
      '泳池', 'piscina',
      'Pool', 'piscine',
      'プール', 'piscina',
      'piscina', 'бассейн',
      '수영장', 'zwembad',
      'kolam', 'pool',
      'basseng'
    ]],
    ['quarry', [
      '采石场', 'cantera',
      'Steinbruch', 'carrière',
      '採石場', 'pedreira',
      'cava', 'карьер',
      '채석장', 'groeve',
      'kuari', 'stenbrott',
      'steinbrudd'
    ]],
    ['shore', [
      '岸边', 'orilla',
      'Ufer', 'rivage',
      '岸', 'margem',
      'riva', 'берег',
      '해안', 'oever',
      'pantai', 'strand',
      'land'
    ]],
    ['boat', [
      '船', 'barco',
      'Boot', 'bateau',
      'ボート', 'barco',
      'barca', 'лодка',
      '보트', 'boot',
      'perahu', 'båt',
      'båt'
    ]],
    ['both', [
      '两者皆可', 'ambos',
      'beides', 'les deux',
      '両方', 'ambos',
      'entrambi', 'оба варианта',
      '모두', 'beide',
      'keduanya', 'båda',
      'begge'
    ]],
    ['reef', [
      '礁', 'arrecife',
      'Riff', 'récif',
      'リーフ', 'recife',
      'barriera corallina', 'риф',
      '산호초', 'rif',
      'terumbu', 'rev',
      'rev'
    ]],
    ['artificial reef', [
      '人工礁', 'arrecife artificial',
      'künstliches Riff', 'récif artificiel',
      '人工礁', 'recife artificial',
      'barriera artificiale', 'искусственный риф',
      '인공 암초', 'kunstmatig rif',
      'terumbu buatan', 'konstgjort rev',
      'kunstig rev'
    ]],
    ['wall', [
      '峭壁', 'pared',
      'Steilwand', 'tombant',
      '壁', 'parede',
      'parete', 'стена',
      '월', 'wand',
      'dinding', 'vägg',
      'vegg'
    ]],
    ['wreck', [
      '沉船', 'naufragio',
      'Wrack', 'épave',
      '沈船', 'naufrágio',
      'relitto', 'затонувший корабль',
      '난파선', 'wrak',
      'bangkai kapal', 'vrak',
      'vrak'
    ]],
    ['cave', [
      '洞穴', 'cueva',
      'Höhle', 'grotte',
      '洞窟', 'caverna',
      'grotta', 'пещера',
      '동굴', 'grot',
      'gua', 'grotta',
      'grotte'
    ]],
    ['cavern', [
      '洞窟', 'caverna',
      'Höhlensystem', 'caverne',
      '洞穴', 'caverna',
      'caverna', 'грот',
      '수중 동굴', 'caverne',
      'gua bawah air', 'grotta',
      'undervannsgrotte'
    ]],
    ['pinnacle', [
      '海峰', 'pináculo',
      'Felsnadel', 'pinnacle',
      'ピナクル', 'pínaculo',
      'pinnacolo', 'подводная вершина',
      '수중 봉우리', 'piek',
      'puncak bawah laut', 'undervattenstopp',
      'undervannstopp'
    ]],
    ['seamount', [
      '海山', 'monte submarino',
      'Seamount', 'mont sous-marin',
      '海山', 'monte submarino',
      'montagna sottomarina', 'подводная гора',
      '해산', 'onderzeese berg',
      'gunung bawah laut', 'undervattensberg',
      'undersjøisk fjell'
    ]],
    ['boulder', [
      '巨石', 'bloque rocoso',
      'Felsblock', 'bloc rocheux',
      '大きな岩', 'bloco rochoso',
      'masso', 'валун',
      '바위', 'rotsblok',
      'batu besar', 'klippblock',
      'steinblokk'
    ]],
    ['channel', [
      '水道', 'canal',
      'Kanal', 'chenal',
      '水路', 'canal',
      'canale', 'пролив',
      '수로', 'kanaal',
      'selat', 'kanal',
      'kanal'
    ]],
    ['sandy bottom', [
      '沙底', 'fondo arenoso',
      'Sandgrund', 'fond sableux',
      '砂地', 'fundo arenoso',
      'fondale sabbioso', 'песчаное дно',
      '모래 바닥', 'zandbodem',
      'dasar berpasir', 'sandbotten',
      'sandbunn'
    ]],
    ['kelp', [
      '海带', 'kelp',
      'Kelp', 'kelp',
      'ケルプ', 'kelp',
      'kelp', 'ламинария',
      '켈프', 'kelp',
      'kelp', 'kelp',
      'tare'
    ]],
    ['muck', [
      '淤泥', 'fondo fangoso',
      'Schlammboden', 'fond vaseux',
      '泥地', 'fundo lodoso',
      'fondale fangoso', 'илистое дно',
      '진흙 바닥', 'modderbodem',
      'dasar berlumpur', 'dybotten',
      'mudderbunn'
    ]],
    ['drift', [
      '漂流潜水', 'buceo a la deriva',
      'Strömungstauchen', 'plongée dérivante',
      'ドリフトダイビング', 'mergulho à deriva',
      'immersione in corrente', 'дрифт-дайвинг',
      '드리프트 다이빙', 'driftduik',
      'selam arus', 'strömdykning',
      'strømdykk'
    ]],
    ['archaeological', [
      '考古遗址', 'arqueológico',
      'archäologisch', 'archéologique',
      '考古学的', 'arqueológico',
      'archeologico', 'археологический',
      '고고학 유적', 'archeologisch',
      'arkeologis', 'arkeologisk',
      'arkeologisk'
    ]],
    ['manta', [
      '蝠鲼', 'manta',
      'Manta', 'raie manta',
      'マンタ', 'manta',
      'manta', 'манта',
      '쥐가오리', 'manta',
      'pari manta', 'mantorocka',
      'mantarokke'
    ]],
    ['Setting', [
      '环境类型', 'Entorno',
      'Umgebung', 'Environnement',
      '環境', 'Ambiente',
      'Ambiente', 'Тип места',
      '환경', 'Omgeving',
      'Kondisi lokasi', 'Miljö',
      'Miljø'
    ]],
    ['Access', [
      '到达方式', 'Acceso',
      'Zugang', 'Accès',
      'アクセス', 'Acesso',
      'Accesso', 'Доступ',
      '접근', 'Toegang',
      'Akses', 'Tillgänglighet',
      'Tilgang'
    ]],
    ['Features', [
      '特点', 'Características',
      'Merkmale', 'Caractéristiques',
      '特徴', 'Características',
      'Caratteristiche', 'Особенности',
      '특징', 'Kenmerken',
      'Fitur', 'Egenskaper',
      'Funksjoner'
    ]],
    ['Sources', [
      '来源', 'Fuentes',
      'Quellen', 'Sources',
      '情報源', 'Fontes',
      'Fonti', 'Источники',
      '출처', 'Bronnen',
      'Sumber', 'Källor',
      'Kilder'
    ]],
    ['Reference', [
      '参考资料', 'Referencia',
      'Referenz', 'Référence',
      '参考情報', 'Referência',
      'Riferimento', 'Ссылка',
      '참고 자료', 'Referentie',
      'Referensi', 'Referens',
      'Referanse'
    ]],
    ['Illustrative image', [
      '示意图片', 'Imagen ilustrativa',
      'Symbolbild', 'Image illustrative',
      'イメージ画像', 'Imagem ilustrativa',
      'Immagine illustrativa', 'Иллюстративное изображение',
      '예시 이미지', 'Illustratieve afbeelding',
      'Gambar ilustrasi', 'Illustrationsbild',
      'Illustrasjonsbilde'
    ]],
    ['Recorded details may not reflect current conditions. Check local guidance before diving.', [
      '记录的信息可能不代表当前状况。潜水前请查看当地指引。', 'Los datos registrados pueden no reflejar las condiciones actuales. Consulta las recomendaciones locales antes de bucear.',
      'Die erfassten Angaben spiegeln möglicherweise nicht die aktuellen Bedingungen wider. Beachten Sie vor dem Tauchen die örtlichen Hinweise.', 'Les informations enregistrées peuvent ne pas refléter les conditions actuelles. Consultez les recommandations locales avant de plonger.',
      '記録情報は現在の状況と異なる場合があります。潜水前に現地の案内を確認してください。', 'Os dados registrados podem não refletir as condições atuais. Consulte as orientações locais antes de mergulhar.',
      'I dati registrati potrebbero non riflettere le condizioni attuali. Verifica le indicazioni locali prima di immergerti.', 'Записанные сведения могут не отражать текущие условия. Перед погружением ознакомьтесь с местными рекомендациями.',
      '기록된 정보는 현재 상황과 다를 수 있습니다. 다이빙 전에 현지 안내를 확인하세요.', 'Geregistreerde gegevens geven mogelijk niet de actuele omstandigheden weer. Raadpleeg de lokale richtlijnen voordat u gaat duiken.',
      'Detail yang tercatat mungkin tidak mencerminkan kondisi saat ini. Periksa panduan setempat sebelum menyelam.', 'Registrerade uppgifter kanske inte speglar de aktuella förhållandena. Kontrollera lokala råd före dykning.',
      'Registrerte opplysninger gjenspeiler kanskje ikke dagens forhold. Sjekk lokale råd før du dykker.'
    ]],
    ['More in this region', [
      '此区域的更多潜水点', 'Más sitios en esta región',
      'Weitere Tauchplätze in dieser Region', 'Autres sites de cette région',
      'この地域の他のスポット', 'Mais locais nesta região',
      'Altri siti in questa regione', 'Другие места в этом регионе',
      '이 지역의 다른 포인트', 'Meer locaties in deze regio',
      'Situs lain di wilayah ini', 'Fler dykplatser i regionen',
      'Flere dykkesteder i regionen'
    ]],
    ['All', [
      '全部', 'Todos',
      'Alle', 'Tout',
      'すべて', 'Todos',
      'Tutti', 'Все',
      '전체', 'Alles',
      'Semua', 'Alla',
      'Alle'
    ]],
    ['Nearby', [
      '附近', 'Cercanos',
      'In der Nähe', 'À proximité',
      '近く', 'Próximos',
      'Vicini', 'Рядом',
      '근처', 'Dichtbij',
      'Terdekat', 'I närheten',
      'I nærheten'
    ]],
    ['Recorded features', [
      '记录的特点', 'Características registradas',
      'Erfasste Merkmale', 'Caractéristiques enregistrées',
      '記録された特徴', 'Características registradas',
      'Caratteristiche registrate', 'Зафиксированные особенности',
      '기록된 특징', 'Geregistreerde kenmerken',
      'Fitur tercatat', 'Registrerade egenskaper',
      'Registrerte funksjoner'
    ]],
    ['Features unavailable', [
      '暂无特点信息', 'Características no disponibles',
      'Merkmale nicht verfügbar', 'Caractéristiques indisponibles',
      '特徴情報なし', 'Características indisponíveis',
      'Caratteristiche non disponibili', 'Сведения об особенностях отсутствуют',
      '특징 정보 없음', 'Kenmerken niet beschikbaar',
      'Fitur tidak tersedia', 'Egenskaper saknas',
      'Funksjoner er ikke tilgjengelige'
    ]],
    ['Rating loading', [
      '正在加载评分', 'Cargando valoración',
      'Bewertung wird geladen', 'Chargement de la note',
      '評価を読み込み中', 'Carregando avaliação',
      'Caricamento della valutazione', 'Загрузка оценки',
      '평점 불러오는 중', 'Beoordeling laden',
      'Memuat penilaian', 'Läser in betyg',
      'Laster inn vurdering'
    ]],
    ['Select Rating to compare this site with the full catalog.', [
      '选择“评分”以将此潜水点与完整目录进行比较。', 'Selecciona «Valoración» para comparar este sitio con todo el catálogo.',
      'Wählen Sie „Bewertung“, um diesen Tauchplatz mit dem gesamten Katalog zu vergleichen.', 'Sélectionnez « Note » pour comparer ce site à l’ensemble du catalogue.',
      '「評価」を選択すると、全カタログと比較できます。', 'Selecione “Avaliação” para comparar este local com todo o catálogo.',
      'Seleziona «Valutazione» per confrontare questo sito con l’intero catalogo.', 'Выберите «Оценка», чтобы сравнить место со всем каталогом.',
      '전체 카탈로그와 비교하려면 ‘평점’을 선택하세요.', 'Selecteer ‘Beoordeling’ om deze locatie met de volledige catalogus te vergelijken.',
      'Pilih “Penilaian” untuk membandingkan situs ini dengan seluruh katalog.', 'Välj ”Betyg” för att jämföra platsen med hela katalogen.',
      'Velg «Vurdering» for å sammenligne stedet med hele katalogen.'
    ]],
    ['No nearby sites are available in the full catalog.', [
      '完整目录中没有附近的潜水点。', 'No hay sitios cercanos en el catálogo completo.',
      'Im vollständigen Katalog sind keine Tauchplätze in der Nähe verfügbar.', 'Aucun site à proximité n’est disponible dans le catalogue complet.',
      '全カタログに近くのスポットはありません。', 'Não há locais próximos no catálogo completo.',
      'Non ci sono siti vicini nel catalogo completo.', 'В полном каталоге нет мест поблизости.',
      '전체 카탈로그에 주변 포인트가 없습니다.', 'Er zijn geen locaties in de buurt in de volledige catalogus.',
      'Tidak ada situs terdekat dalam katalog lengkap.', 'Inga närliggande platser finns i hela katalogen.',
      'Ingen nærliggende dykkesteder finnes i hele katalogen.'
    ]],
    ['No sites match the recorded features.', [
      '没有潜水点符合记录的特点。', 'Ningún sitio coincide con las características registradas.',
      'Keine Tauchplätze entsprechen den erfassten Merkmalen.', 'Aucun site ne correspond aux caractéristiques enregistrées.',
      '記録された特徴に一致するスポットはありません。', 'Nenhum local corresponde às características registradas.',
      'Nessun sito corrisponde alle caratteristiche registrate.', 'Нет мест, соответствующих указанным особенностям.',
      '기록된 특징과 일치하는 포인트가 없습니다.', 'Geen locaties komen overeen met de geregistreerde kenmerken.',
      'Tidak ada situs yang cocok dengan fitur tercatat.', 'Inga platser matchar de registrerade egenskaperna.',
      'Ingen steder samsvarer med de registrerte funksjonene.'
    ]],
    ['No primary features are recorded for this site.', [
      '此潜水点没有记录主要特点。', 'No hay características principales registradas para este sitio.',
      'Für diesen Tauchplatz sind keine Hauptmerkmale erfasst.', 'Aucune caractéristique principale n’est enregistrée pour ce site.',
      'このスポットには主な特徴が記録されていません。', 'Nenhuma característica principal foi registrada para este local.',
      'Non sono registrate caratteristiche principali per questo sito.', 'Для этого места не указаны основные особенности.',
      '이 포인트에는 주요 특징이 기록되어 있지 않습니다.', 'Voor deze locatie zijn geen hoofdkenmerken geregistreerd.',
      'Tidak ada fitur utama yang tercatat untuk situs ini.', 'Inga huvudsakliga egenskaper har registrerats för platsen.',
      'Ingen hovedfunksjoner er registrert for dette stedet.'
    ]],
    ['No sites with the same recorded difficulty are available.', [
      '没有可用的同难度潜水点。', 'No hay sitios disponibles con la misma dificultad registrada.',
      'Es sind keine Tauchplätze mit derselben erfassten Schwierigkeit verfügbar.', 'Aucun site avec le même niveau de difficulté enregistré n’est disponible.',
      '同じ難易度として記録されたスポットはありません。', 'Não há locais disponíveis com o mesmo nível de dificuldade registrado.',
      'Non sono disponibili siti con la stessa difficoltà registrata.', 'Нет мест с таким же указанным уровнем сложности.',
      '같은 난이도로 기록된 포인트가 없습니다.', 'Er zijn geen locaties met dezelfde geregistreerde moeilijkheid beschikbaar.',
      'Tidak ada situs dengan tingkat kesulitan tercatat yang sama.', 'Inga platser med samma registrerade svårighetsgrad finns.',
      'Ingen steder med samme registrerte vanskelighetsgrad er tilgjengelige.'
    ]],
    ['Difficulty is not recorded for this site.', [
      '此潜水点未记录难度。', 'No se ha registrado la dificultad de este sitio.',
      'Für diesen Tauchplatz ist keine Schwierigkeit erfasst.', 'La difficulté de ce site n’est pas renseignée.',
      'このスポットの難易度は記録されていません。', 'A dificuldade deste local não foi registrada.',
      'La difficoltà di questo sito non è registrata.', 'Для этого места не указан уровень сложности.',
      '이 포인트의 난이도는 기록되어 있지 않습니다.', 'De moeilijkheid van deze locatie is niet geregistreerd.',
      'Tingkat kesulitan situs ini tidak tercatat.', 'Svårighetsgraden har inte registrerats för platsen.',
      'Vanskelighetsgraden for stedet er ikke registrert.'
    ]],
    ['No recommended dive sites are available.', [
      '暂无推荐潜水点。', 'No hay sitios de buceo recomendados.',
      'Es sind keine empfohlenen Tauchplätze verfügbar.', 'Aucun site de plongée recommandé n’est disponible.',
      'おすすめのスポットはありません。', 'Não há locais de mergulho recomendados.',
      'Non sono disponibili siti d’immersione consigliati.', 'Рекомендуемые места для дайвинга отсутствуют.',
      '추천 다이빙 포인트가 없습니다.', 'Er zijn geen aanbevolen duiklocaties beschikbaar.',
      'Tidak ada situs selam yang direkomendasikan.', 'Inga rekommenderade dykplatser finns.',
      'Ingen anbefalte dykkesteder er tilgjengelige.'
    ]],
    ['All recommended dive sites', [
      '所有推荐潜水点', 'Todos los sitios recomendados',
      'Alle empfohlenen Tauchplätze', 'Tous les sites recommandés',
      'おすすめのダイビングスポット一覧', 'Todos os locais recomendados',
      'Tutti i siti consigliati', 'Все рекомендованные места для дайвинга',
      '모든 추천 다이빙 포인트', 'Alle aanbevolen duiklocaties',
      'Semua situs selam yang direkomendasikan', 'Alla rekommenderade dykplatser',
      'Alle anbefalte dykkesteder'
    ]],
    ['Show More', [
      '显示更多', 'Mostrar más',
      'Mehr anzeigen', 'Afficher plus',
      'さらに表示', 'Mostrar mais',
      'Mostra altro', 'Показать ещё',
      '더 보기', 'Meer tonen',
      'Tampilkan lebih banyak', 'Visa fler',
      'Vis flere'
    ]],
    ['Search dive sites', [
      '搜索潜水点', 'Buscar sitios de buceo',
      'Tauchplätze suchen', 'Rechercher des sites de plongée',
      'ダイビングスポットを検索', 'Buscar locais de mergulho',
      'Cerca siti d’immersione', 'Поиск мест для дайвинга',
      '다이빙 포인트 검색', 'Duiklocaties zoeken',
      'Cari situs selam', 'Sök dykplatser',
      'Søk etter dykkesteder'
    ]],
    ['Where Will You Dive Next?', [
      '下一次你想去哪里潜水？', '¿Dónde bucearás después?',
      'Wo tauchen Sie als Nächstes?', 'Où plongerez-vous ensuite ?',
      '次はどこで潜りますか？', 'Onde você vai mergulhar agora?',
      'Dove ti immergerai la prossima volta?', 'Где вы будете нырять в следующий раз?',
      '다음에는 어디에서 다이빙할까요?', 'Waar duikt u hierna?',
      'Di mana Anda akan menyelam berikutnya?', 'Var dyker du nästa gång?',
      'Hvor skal du dykke neste gang?'
    ]],
    ['Clear search', [
      '清除搜索', 'Borrar búsqueda',
      'Suche löschen', 'Effacer la recherche',
      '検索をクリア', 'Limpar pesquisa',
      'Cancella ricerca', 'Очистить поиск',
      '검색 지우기', 'Zoekopdracht wissen',
      'Hapus pencarian', 'Rensa sökning',
      'Tøm søket'
    ]],
    ['Search filters', [
      '搜索筛选', 'Filtros de búsqueda',
      'Suchfilter', 'Filtres de recherche',
      '検索フィルター', 'Filtros de pesquisa',
      'Filtri di ricerca', 'Фильтры поиска',
      '검색 필터', 'Zoekfilters',
      'Filter pencarian', 'Sökfilter',
      'Søkefiltre'
    ]],
    ['Dive-site search results', [
      '潜水点搜索结果', 'Resultados de búsqueda de sitios',
      'Suchergebnisse für Tauchplätze', 'Résultats de recherche de sites',
      'スポットの検索結果', 'Resultados da busca por locais',
      'Risultati di ricerca dei siti', 'Результаты поиска мест',
      '다이빙 포인트 검색 결과', 'Zoekresultaten voor duiklocaties',
      'Hasil pencarian situs selam', 'Sökresultat för dykplatser',
      'Søkeresultater for dykkesteder'
    ]],
    ['Dive-site filters', [
      '潜水点筛选条件', 'Filtros de sitios de buceo',
      'Tauchplatzfilter', 'Filtres des sites de plongée',
      'スポットの絞り込み', 'Filtros de locais de mergulho',
      'Filtri dei siti d’immersione', 'Фильтры мест для дайвинга',
      '다이빙 포인트 필터', 'Filters voor duiklocaties',
      'Filter situs selam', 'Filter för dykplatser',
      'Filtre for dykkesteder'
    ]],
    ['Country', [
      '国家/地区', 'País',
      'Land', 'Pays',
      '国・地域', 'País',
      'Paese', 'Страна',
      '국가', 'Land',
      'Negara', 'Land',
      'Land'
    ]],
    ['Any country', [
      '任何国家/地区', 'Cualquier país',
      'Jedes Land', 'Tous les pays',
      'すべての国・地域', 'Qualquer país',
      'Qualsiasi paese', 'Любая страна',
      '모든 국가', 'Elk land',
      'Negara apa pun', 'Alla länder',
      'Alle land'
    ]],
    ['Any difficulty', [
      '任何难度', 'Cualquier dificultad',
      'Jede Schwierigkeit', 'Toute difficulté',
      'すべての難易度', 'Qualquer dificuldade',
      'Qualsiasi difficoltà', 'Любая сложность',
      '모든 난이도', 'Elke moeilijkheid',
      'Kesulitan apa pun', 'Alla svårighetsgrader',
      'Alle vanskelighetsgrader'
    ]],
    ['Any feature', [
      '任何特点', 'Cualquier característica',
      'Alle Merkmale', 'Toutes les caractéristiques',
      'すべての特徴', 'Qualquer característica',
      'Qualsiasi caratteristica', 'Любые особенности',
      '모든 특징', 'Alle kenmerken',
      'Fitur apa pun', 'Alla egenskaper',
      'Alle funksjoner'
    ]],
    ['Clear All', [
      '清除全部', 'Borrar todo',
      'Alles löschen', 'Tout effacer',
      'すべてクリア', 'Limpar tudo',
      'Cancella tutto', 'Очистить всё',
      '모두 지우기', 'Alles wissen',
      'Hapus semua', 'Rensa allt',
      'Tøm alt'
    ]],
    ['Page settings', [
      '页面设置', 'Configuración de página',
      'Seiteneinstellungen', 'Paramètres de la page',
      'ページ設定', 'Configurações da página',
      'Impostazioni pagina', 'Настройки страницы',
      '페이지 설정', 'Pagina-instellingen',
      'Pengaturan halaman', 'Sidinställningar',
      'Sideinnstillinger'
    ]],
    ['Language', [
      '语言', 'Idioma',
      'Sprache', 'Langue',
      '言語', 'Idioma',
      'Lingua', 'Язык',
      '언어', 'Taal',
      'Bahasa', 'Språk',
      'Språk'
    ]],
    ['Menu', [
      '菜单', 'Menú',
      'Menü', 'Menu',
      'メニュー', 'Menu',
      'Menu', 'Меню',
      '메뉴', 'Menu',
      'Menu', 'Meny',
      'Meny'
    ]],
    ['Account sign-in is unavailable', [
      '账户登录暂不可用', 'El inicio de sesión no está disponible',
      'Die Kontoanmeldung ist nicht verfügbar', 'La connexion au compte est indisponible',
      'アカウントにログインできません', 'O acesso à conta não está disponível',
      'L’accesso all’account non è disponibile', 'Вход в аккаунт недоступен',
      '계정 로그인을 사용할 수 없습니다', 'Inloggen op uw account is niet beschikbaar',
      'Login akun tidak tersedia', 'Kontoinloggning är inte tillgänglig',
      'Kontopålogging er ikke tilgjengelig'
    ]],
    ['Browse dive sites', [
      '浏览潜水点', 'Explorar sitios de buceo',
      'Tauchplätze entdecken', 'Parcourir les sites de plongée',
      'スポットを探す', 'Explorar locais de mergulho',
      'Esplora i siti d’immersione', 'Обзор мест для дайвинга',
      '다이빙 포인트 둘러보기', 'Duiklocaties bekijken',
      'Jelajahi situs selam', 'Utforska dykplatser',
      'Utforsk dykkesteder'
    ]],
    ['Browse regions', [
      '浏览区域', 'Explorar regiones',
      'Regionen entdecken', 'Parcourir les régions',
      '地域を探す', 'Explorar regiões',
      'Esplora le regioni', 'Обзор регионов',
      '지역 둘러보기', 'Regio’s bekijken',
      'Jelajahi wilayah', 'Utforska regioner',
      'Utforsk regioner'
    ]],
    ['Explore DiveAtlas', [
      '探索 DiveAtlas', 'Explorar DiveAtlas',
      'DiveAtlas entdecken', 'Explorer DiveAtlas',
      'DiveAtlas を探索', 'Explore o DiveAtlas',
      'Esplora DiveAtlas', 'Исследуйте DiveAtlas',
      'DiveAtlas 둘러보기', 'DiveAtlas verkennen',
      'Jelajahi DiveAtlas', 'Utforska DiveAtlas',
      'Utforsk DiveAtlas'
    ]],
    ['DiveAtlas home', [
      'DiveAtlas 首页', 'Inicio de DiveAtlas',
      'DiveAtlas-Startseite', 'Accueil DiveAtlas',
      'DiveAtlas ホーム', 'Início do DiveAtlas',
      'Home di DiveAtlas', 'Главная DiveAtlas',
      'DiveAtlas 홈', 'Startpagina van DiveAtlas',
      'Beranda DiveAtlas', 'DiveAtlas startsida',
      'DiveAtlas-hjem'
    ]],
    ['Copy link for Instagram', [
      '复制链接以分享到 Instagram', 'Copiar enlace para Instagram',
      'Link für Instagram kopieren', 'Copier le lien pour Instagram',
      'Instagram 用にリンクをコピー', 'Copiar link para o Instagram',
      'Copia il link per Instagram', 'Скопировать ссылку для Instagram',
      'Instagram용 링크 복사', 'Link kopiëren voor Instagram',
      'Salin tautan untuk Instagram', 'Kopiera länk för Instagram',
      'Kopier lenke for Instagram'
    ]],
    ['Share on Facebook', [
      '分享到 Facebook', 'Compartir en Facebook',
      'Auf Facebook teilen', 'Partager sur Facebook',
      'Facebook で共有', 'Compartilhar no Facebook',
      'Condividi su Facebook', 'Поделиться в Facebook',
      'Facebook에서 공유', 'Delen op Facebook',
      'Bagikan di Facebook', 'Dela på Facebook',
      'Del på Facebook'
    ]],
    ['Share on WhatsApp', [
      '分享到 WhatsApp', 'Compartir en WhatsApp',
      'Auf WhatsApp teilen', 'Partager sur WhatsApp',
      'WhatsApp で共有', 'Compartilhar no WhatsApp',
      'Condividi su WhatsApp', 'Поделиться в WhatsApp',
      'WhatsApp에서 공유', 'Delen op WhatsApp',
      'Bagikan di WhatsApp', 'Dela på WhatsApp',
      'Del på WhatsApp'
    ]],
    ['Share on X', [
      '分享到 X', 'Compartir en X',
      'Auf X teilen', 'Partager sur X',
      'X で共有', 'Compartilhar no X',
      'Condividi su X', 'Поделиться в X',
      'X에서 공유', 'Delen op X',
      'Bagikan di X', 'Dela på X',
      'Del på X'
    ]],
    ['Share on Reddit', [
      '分享到 Reddit', 'Compartir en Reddit',
      'Auf Reddit teilen', 'Partager sur Reddit',
      'Reddit で共有', 'Compartilhar no Reddit',
      'Condividi su Reddit', 'Поделиться в Reddit',
      'Reddit에서 공유', 'Delen op Reddit',
      'Bagikan di Reddit', 'Dela på Reddit',
      'Del på Reddit'
    ]],
    ['About', [
      '关于', 'Acerca de',
      'Über', 'À propos',
      '概要', 'Sobre',
      'Informazioni', 'О проекте',
      '소개', 'Over',
      'Tentang', 'Om',
      'Om'
    ]],
    ['Contact', [
      '联系', 'Contacto',
      'Kontakt', 'Contact',
      'お問い合わせ', 'Contato',
      'Contatti', 'Контакты',
      '문의', 'Contact',
      'Kontak', 'Kontakt',
      'Kontakt'
    ]],
    ['Toggle page theme', [
      '切换页面主题', 'Cambiar tema de página',
      'Seitendesign wechseln', 'Changer le thème de la page',
      'ページテーマを切り替え', 'Alternar tema da página',
      'Cambia tema della pagina', 'Переключить тему страницы',
      '페이지 테마 전환', 'Paginathema wijzigen',
      'Ubah tema halaman', 'Byt sidtema',
      'Bytt sidetema'
    ]],
    ['Copy link', [
      '复制链接', 'Copiar enlace',
      'Link kopieren', 'Copier le lien',
      'リンクをコピー', 'Copiar link',
      'Copia link', 'Скопировать ссылку',
      '링크 복사', 'Link kopiëren',
      'Salin tautan', 'Kopiera länk',
      'Kopier lenke'
    ]],
    ['More options', [
      '更多选项', 'Más opciones',
      'Weitere Optionen', 'Plus d’options',
      'その他のオプション', 'Mais opções',
      'Altre opzioni', 'Другие варианты',
      '더 많은 옵션', 'Meer opties',
      'Opsi lainnya', 'Fler alternativ',
      'Flere alternativer'
    ]],
    ['Close', [
      '关闭', 'Cerrar',
      'Schließen', 'Fermer',
      '閉じる', 'Fechar',
      'Chiudi', 'Закрыть',
      '닫기', 'Sluiten',
      'Tutup', 'Stäng',
      'Lukk'
    ]],
    ['Contact DiveAtlas', [
      '联系 DiveAtlas', 'Contactar con DiveAtlas',
      'DiveAtlas kontaktieren', 'Contacter DiveAtlas',
      'DiveAtlas に問い合わせる', 'Fale com o DiveAtlas',
      'Contatta DiveAtlas', 'Связаться с DiveAtlas',
      'DiveAtlas에 문의', 'Contact opnemen met DiveAtlas',
      'Hubungi DiveAtlas', 'Kontakta DiveAtlas',
      'Kontakt DiveAtlas'
    ]],
    ['Send a message to the DiveAtlas maintainer.', [
      '给 DiveAtlas 维护者发送消息。', 'Envía un mensaje al equipo de DiveAtlas.',
      'Senden Sie eine Nachricht an das DiveAtlas-Team.', 'Envoyez un message à l’équipe DiveAtlas.',
      'DiveAtlas の管理者にメッセージを送信します。', 'Envie uma mensagem à equipe do DiveAtlas.',
      'Invia un messaggio al team di DiveAtlas.', 'Отправьте сообщение команде DiveAtlas.',
      'DiveAtlas 관리자에게 메시지를 보냅니다.', 'Stuur een bericht naar de beheerder van DiveAtlas.',
      'Kirim pesan kepada pengelola DiveAtlas.', 'Skicka ett meddelande till DiveAtlas ansvariga.',
      'Send en melding til den som vedlikeholder DiveAtlas.'
    ]],
    ['Name', [
      '姓名', 'Nombre',
      'Name', 'Nom',
      '名前', 'Nome',
      'Nome', 'Имя',
      '이름', 'Naam',
      'Nama', 'Namn',
      'Navn'
    ]],
    ['(optional)', [
      '（选填）', '(opcional)',
      '(optional)', '(facultatif)',
      '（任意）', '(opcional)',
      '(facoltativo)', '(необязательно)',
      '(선택 사항)', '(optioneel)',
      '(opsional)', '(valfritt)',
      '(valgfritt)'
    ]],
    ['Email', [
      '电子邮箱', 'Correo electrónico',
      'E-Mail', 'E-mail',
      'メールアドレス', 'E-mail',
      'Email', 'Электронная почта',
      '이메일', 'E-mail',
      'Email', 'E-post',
      'E-post'
    ]],
    ['Subject', [
      '主题', 'Asunto',
      'Betreff', 'Objet',
      '件名', 'Assunto',
      'Oggetto', 'Тема',
      '제목', 'Onderwerp',
      'Subjek', 'Ämne',
      'Emne'
    ]],
    ['Message', [
      '消息', 'Mensaje',
      'Nachricht', 'Message',
      'メッセージ', 'Mensagem',
      'Messaggio', 'Сообщение',
      '메시지', 'Bericht',
      'Pesan', 'Meddelande',
      'Melding'
    ]],
    ['Website', [
      '网站', 'Sitio web',
      'Website', 'Site web',
      'ウェブサイト', 'Site',
      'Sito web', 'Сайт',
      '웹사이트', 'Website',
      'Situs web', 'Webbplats',
      'Nettsted'
    ]],
    ['Cancel', [
      '取消', 'Cancelar',
      'Abbrechen', 'Annuler',
      'キャンセル', 'Cancelar',
      'Annulla', 'Отмена',
      '취소', 'Annuleren',
      'Batal', 'Avbryt',
      'Avbryt'
    ]],
    ['Send message', [
      '发送消息', 'Enviar mensaje',
      'Nachricht senden', 'Envoyer le message',
      'メッセージを送信', 'Enviar mensagem',
      'Invia messaggio', 'Отправить сообщение',
      '메시지 보내기', 'Bericht verzenden',
      'Kirim pesan', 'Skicka meddelande',
      'Send melding'
    ]],
    ['Enter a valid email address.', [
      '请输入有效的电子邮箱地址。', 'Introduce una dirección de correo válida.',
      'Geben Sie eine gültige E-Mail-Adresse ein.', 'Saisissez une adresse e-mail valide.',
      '有効なメールアドレスを入力してください。', 'Insira um endereço de e-mail válido.',
      'Inserisci un indirizzo email valido.', 'Введите действительный адрес электронной почты.',
      '올바른 이메일 주소를 입력하세요.', 'Voer een geldig e-mailadres in.',
      'Masukkan alamat email yang valid.', 'Ange en giltig e-postadress.',
      'Skriv inn en gyldig e-postadresse.'
    ]],
    ['Enter a message.', [
      '请输入消息。', 'Escribe un mensaje.',
      'Geben Sie eine Nachricht ein.', 'Saisissez un message.',
      'メッセージを入力してください。', 'Digite uma mensagem.',
      'Inserisci un messaggio.', 'Введите сообщение.',
      '메시지를 입력하세요.', 'Voer een bericht in.',
      'Masukkan pesan.', 'Skriv ett meddelande.',
      'Skriv inn en melding.'
    ]],
    ['Complete the verification challenge before sending.', [
      '发送前请完成验证。', 'Completa la verificación antes de enviar.',
      'Schließen Sie vor dem Senden die Bestätigung ab.', 'Terminez la vérification avant l’envoi.',
      '送信する前に認証を完了してください。', 'Conclua a verificação antes de enviar.',
      'Completa la verifica prima di inviare.', 'Пройдите проверку перед отправкой.',
      '보내기 전에 인증을 완료하세요.', 'Voltooi de verificatie voordat u verzendt.',
      'Selesaikan verifikasi sebelum mengirim.', 'Slutför verifieringen innan du skickar.',
      'Fullfør bekreftelsen før du sender.'
    ]],
    ['Sending…', [
      '正在发送…', 'Enviando…',
      'Wird gesendet…', 'Envoi…',
      '送信中…', 'Enviando…',
      'Invio…', 'Отправка…',
      '전송 중…', 'Verzenden…',
      'Mengirim…', 'Skickar…',
      'Sender…'
    ]],
    ['Message sent. Thank you.', [
      '消息已发送。谢谢。', 'Mensaje enviado. Gracias.',
      'Nachricht gesendet. Vielen Dank.', 'Message envoyé. Merci.',
      'メッセージを送信しました。ありがとうございます。', 'Mensagem enviada. Obrigado.',
      'Messaggio inviato. Grazie.', 'Сообщение отправлено. Спасибо.',
      '메시지를 보냈습니다. 감사합니다.', 'Bericht verzonden. Bedankt.',
      'Pesan terkirim. Terima kasih.', 'Meddelandet har skickats. Tack.',
      'Meldingen er sendt. Takk.'
    ]],
    ['Message could not be sent. Please try again.', [
      '无法发送消息，请重试。', 'No se pudo enviar el mensaje. Inténtalo de nuevo.',
      'Nachricht konnte nicht gesendet werden. Bitte versuchen Sie es erneut.', 'Le message n’a pas pu être envoyé. Veuillez réessayer.',
      'メッセージを送信できませんでした。もう一度お試しください。', 'Não foi possível enviar a mensagem. Tente novamente.',
      'Impossibile inviare il messaggio. Riprova.', 'Не удалось отправить сообщение. Попробуйте ещё раз.',
      '메시지를 보내지 못했습니다. 다시 시도하세요.', 'Bericht kon niet worden verzonden. Probeer het opnieuw.',
      'Pesan tidak dapat dikirim. Silakan coba lagi.', 'Det gick inte att skicka meddelandet. Försök igen.',
      'Meldingen kunne ikke sendes. Prøv igjen.'
    ]],
    ['Verification could not be loaded. Please try again later.', [
      '无法加载验证，请稍后重试。', 'No se pudo cargar la verificación. Inténtalo más tarde.',
      'Bestätigung konnte nicht geladen werden. Bitte versuchen Sie es später erneut.', 'La vérification n’a pas pu être chargée. Veuillez réessayer plus tard.',
      '認証を読み込めませんでした。後でもう一度お試しください。', 'Não foi possível carregar a verificação. Tente novamente mais tarde.',
      'Impossibile caricare la verifica. Riprova più tardi.', 'Не удалось загрузить проверку. Повторите попытку позже.',
      '인증을 불러오지 못했습니다. 나중에 다시 시도하세요.', 'Verificatie kon niet worden geladen. Probeer het later opnieuw.',
      'Verifikasi tidak dapat dimuat. Coba lagi nanti.', 'Verifieringen kunde inte läsas in. Försök igen senare.',
      'Bekreftelsen kunne ikke lastes inn. Prøv igjen senere.'
    ]],
    ['DiveAtlas is an interactive map for exploring dive sites and regions alongside reef extent, coral and fish records, bathymetry, and ocean conditions.', [
      'DiveAtlas 是一张交互式地图，可探索潜水点和区域，并查看珊瑚礁范围、珊瑚与鱼类记录、海底地形和海洋状况。', 'DiveAtlas es un mapa interactivo para explorar sitios y regiones de buceo junto con arrecifes, registros de corales y peces, batimetría y condiciones oceánicas.',
      'DiveAtlas ist eine interaktive Karte zum Erkunden von Tauchplätzen und Regionen sowie Riffgebieten, Korallen- und Fischdaten, Bathymetrie und Meeresbedingungen.', 'DiveAtlas est une carte interactive pour explorer les sites et régions de plongée, les récifs, les données sur les coraux et les poissons, la bathymétrie et les conditions océaniques.',
      'DiveAtlas は、ダイビングスポットや地域に加えて、サンゴ礁の範囲、サンゴ・魚類の記録、水深地形、海洋状況を探索できるインタラクティブマップです。', 'DiveAtlas é um mapa interativo para explorar locais e regiões de mergulho, recifes, registros de corais e peixes, batimetria e condições oceânicas.',
      'DiveAtlas è una mappa interattiva per esplorare siti e regioni d’immersione, barriere coralline, dati su coralli e pesci, batimetria e condizioni oceaniche.', 'DiveAtlas — интерактивная карта для изучения мест и регионов для дайвинга, рифов, данных о кораллах и рыбах, батиметрии и состояния океана.',
      'DiveAtlas는 다이빙 포인트와 지역을 탐색하고 산호초 범위, 산호와 어류 기록, 해저 지형, 해양 상태를 확인할 수 있는 대화형 지도입니다.', 'DiveAtlas is een interactieve kaart om duiklocaties en regio’s te verkennen, naast riffen, koraal- en visgegevens, bathymetrie en oceaanomstandigheden.',
      'DiveAtlas adalah peta interaktif untuk menjelajahi situs dan wilayah selam, terumbu karang, catatan karang dan ikan, batimetri, serta kondisi laut.', 'DiveAtlas är en interaktiv karta för att utforska dykplatser och regioner samt rev, korall- och fiskobservationer, batymetri och havsförhållanden.',
      'DiveAtlas er et interaktivt kart for å utforske dykkesteder og regioner, rev, korall- og fiskeregistreringer, batymetri og havsforhold.'
    ]],
    ['Suggest a missing Dive site', [
      '建议添加缺失的潜水点', 'Sugerir un sitio de buceo',
      'Fehlenden Tauchplatz vorschlagen', 'Suggérer un site de plongée manquant',
      '潜水スポットの追加を提案', 'Sugerir um local de mergulho',
      'Suggerisci un sito d’immersione mancante', 'Предложить добавить место для дайвинга',
      '누락된 다이빙 포인트 제안', 'Een ontbrekende duiklocatie voorstellen',
      'Sarankan situs selam yang belum ada', 'Föreslå en saknad dykplats',
      'Foreslå et manglende dykkested'
    ]],
    ['Clear selection', [
      '清除所选项', 'Borrar selección',
      'Auswahl löschen', 'Effacer la sélection',
      '選択をクリア', 'Limpar seleção',
      'Cancella selezione', 'Сбросить выбор',
      '선택 지우기', 'Selectie wissen',
      'Hapus pilihan', 'Rensa val',
      'Tøm valget'
    ]],
    ['No matching options', [
      '没有匹配项', 'No hay opciones coincidentes',
      'Keine passenden Optionen', 'Aucune option correspondante',
      '一致する項目はありません', 'Nenhuma opção correspondente',
      'Nessuna opzione corrispondente', 'Подходящих вариантов нет',
      '일치하는 옵션이 없습니다', 'Geen overeenkomende opties',
      'Tidak ada opsi yang cocok', 'Inga matchande alternativ',
      'Ingen treffende alternativer'
    ]],
    ["Clarity", ["能见度", "Visibilidad", "Sichtweite", "Visibilité", "透明度", "Visibilidade", "Visibilità", "Видимость", "시야", "Zicht", "Jarak pandang", "Sikt", "Sikt"]],
    ["Temp", ["水温", "Temp", "Temp", "Temp", "水温", "Temp", "Temp", "Темп.", "수온", "Temp", "Suhu", "Temp", "Temp"]],
    ["Current", ["流速", "Corriente", "Strömung", "Courant", "流速", "Corrente", "Corrente", "Течение", "조류", "Stroming", "Arus", "Ström", "Strøm"]],
    ["Waves", ["浪高", "Olas", "Wellen", "Vagues", "波高", "Ondas", "Onde", "Волны", "파도", "Golven", "Gelombang", "Vågor", "Bølger"]],
    ["Score", ["评分", "Puntuación", "Bewertung", "Score", "スコア", "Pontuação", "Punteggio", "Оценка", "점수", "Score", "Skor", "Poäng", "Poeng"]],
    ["What to wear", ["穿什么潜水服", "Qué ponerse", "Was anziehen", "Quelle combinaison", "推奨スーツ", "O que vestir", "Cosa indossare", "Что надеть", "추천 슈트", "Wat aan te trekken", "Apa yang dipakai", "Vad ska man ha på sig", "Hva bør man ha på seg"]],
    ["Rash guard or dive skin", ["防晒衣或潜水皮肤衣", "Licra o traje fino de buceo", "Rashguard oder Tauchskin", "Lycra ou combinaison fine", "ラッシュガードまたはダイブスキン", "Lycra ou roupa fina de mergulho", "Lycra o muta sottile", "Лайкра или тонкий гидрокостюм", "래시가드 또는 다이브 스킨", "Rashguard of duikskin", "Rash guard atau dive skin", "Rashguard eller dykskin", "Rashguard eller dykkeskinn"]],
    ["3 mm wetsuit", ["3 毫米湿式潜水服", "Traje húmedo de 3 mm", "3-mm-Nassanzug", "Combinaison humide 3 mm", "3 mm ウェットスーツ", "Roupa úmida de 3 mm", "Muta umida da 3 mm", "Мокрый гидрокостюм 3 мм", "3mm 웻슈트", "Natpak van 3 mm", "Wetsuit 3 mm", "3 mm våtdräkt", "3 mm våtdrakt"]],
    ["5 mm wetsuit", ["5 毫米湿式潜水服", "Traje húmedo de 5 mm", "5-mm-Nassanzug", "Combinaison humide 5 mm", "5 mm ウェットスーツ", "Roupa úmida de 5 mm", "Muta umida da 5 mm", "Мокрый гидрокостюм 5 мм", "5mm 웻슈트", "Natpak van 5 mm", "Wetsuit 5 mm", "5 mm våtdräkt", "5 mm våtdrakt"]],
    ["7 mm wetsuit", ["7 毫米湿式潜水服", "Traje húmedo de 7 mm", "7-mm-Nassanzug", "Combinaison humide 7 mm", "7 mm ウェットスーツ", "Roupa úmida de 7 mm", "Muta umida da 7 mm", "Мокрый гидрокостюм 7 мм", "7mm 웻슈트", "Natpak van 7 mm", "Wetsuit 7 mm", "7 mm våtdräkt", "7 mm våtdrakt"]],
    ["Semi-dry suit or drysuit", ["半干式或干式潜水服", "Traje semiseco o traje seco", "Halbtrockenanzug oder Trockenanzug", "Combinaison semi-étanche ou étanche", "セミドライスーツまたはドライスーツ", "Roupa semisseca ou roupa seca", "Muta semistagna o stagna", "Полусухой или сухой гидрокостюм", "세미드라이 또는 드라이슈트", "Semidroogpak of droogpak", "Semi-dry suit atau drysuit", "Halvtorrdräkt eller torrdräkt", "Halvtørrdrakt eller tørrdrakt"]],
    ["Drysuit", ["干式潜水服", "Traje seco", "Trockenanzug", "Combinaison étanche", "ドライスーツ", "Roupa seca", "Muta stagna", "Сухой гидрокостюм", "드라이슈트", "Droogpak", "Drysuit", "Torrdräkt", "Tørrdrakt"]],
    ["Suggested from typical water temperature at 5 m. Deeper water is often colder, and cold tolerance varies: ask local dive shops.", ["根据 5 米处的典型水温推荐。更深处的水通常更冷，每个人的耐寒程度也不同，请咨询当地潜水店。", "Sugerencia basada en la temperatura típica del agua a 5 m. El agua más profunda suele estar más fría y la tolerancia al frío varía: consulta a los centros de buceo locales.", "Empfehlung anhand der typischen Wassertemperatur in 5 m Tiefe. Tieferes Wasser ist oft kälter, und das Kälteempfinden ist individuell: Frag bei Tauchbasen vor Ort nach.", "Suggestion basée sur la température habituelle de l’eau à 5 m. L’eau plus profonde est souvent plus froide et la tolérance au froid varie : renseignez-vous auprès des clubs de plongée locaux.", "水深 5 m の典型的な水温に基づく目安です。深い場所ほど水温が低いことが多く、寒さの感じ方にも個人差があるため、現地のダイビングショップに確認してください。", "Sugestão com base na temperatura típica da água a 5 m. A água mais funda costuma ser mais fria e a tolerância ao frio varia: consulte as operadoras de mergulho locais.", "Suggerimento basato sulla temperatura tipica dell’acqua a 5 m. L’acqua più profonda è spesso più fredda e la tolleranza al freddo varia: chiedi ai diving locali.", "Рекомендация по типичной температуре воды на глубине 5 м. Глубже вода часто холоднее, а чувствительность к холоду у всех разная: уточните в местных дайв-центрах.", "수심 5m의 일반적인 수온을 기준으로 한 추천입니다. 더 깊은 곳은 대개 더 차갑고 추위를 느끼는 정도도 사람마다 다르니 현지 다이브 숍에 문의하세요.", "Advies op basis van de gebruikelijke watertemperatuur op 5 m. Dieper water is vaak kouder en iedereen verdraagt kou anders: vraag het lokale duikcentra.", "Saran berdasarkan suhu air umum di kedalaman 5 m. Air yang lebih dalam sering lebih dingin dan ketahanan terhadap dingin berbeda-beda: tanyakan ke operator selam setempat.", "Förslag utifrån typisk vattentemperatur på 5 m. Djupare vatten är ofta kallare och köldtålighet varierar: fråga lokala dykcenter.", "Forslag basert på typisk vanntemperatur på 5 m. Dypere vann er ofte kaldere, og kuldetoleranse varierer: spør lokale dykkesentre."]],
    ["Best overall window", ["最佳综合时段", "Mejor periodo general", "Bester Gesamtzeitraum", "Meilleure période globale", "総合的に最適な時期", "Melhor período geral", "Periodo migliore in generale", "Лучший общий период", "종합 최적 시기", "Beste algemene periode", "Periode terbaik keseluruhan", "Bästa perioden totalt", "Beste periode samlet"]],
    ["All year", ["全年", "Todo el año", "Ganzjährig", "Toute l’année", "通年", "O ano todo", "Tutto l’anno", "Круглый год", "연중", "Het hele jaar", "Sepanjang tahun", "Hela året", "Hele året"]],
    ["Historical estimates", ["历史估算", "Estimaciones históricas", "Historische Schätzungen", "Estimations historiques", "過去の推定値", "Estimativas históricas", "Stime storiche", "Исторические оценки", "과거 추정치", "Historische schattingen", "Estimasi historis", "Historiska uppskattningar", "Historiske estimater"]],
    ["Highest monthly score", ["最高月度评分", "Puntuación mensual más alta", "Höchste Monatsbewertung", "Meilleur score mensuel", "月別最高スコア", "Maior pontuação mensal", "Punteggio mensile più alto", "Наивысшая месячная оценка", "월간 최고 점수", "Hoogste maandscore", "Skor bulanan tertinggi", "Högsta månadspoäng", "Høyeste månedspoeng"]],
    ['When to dive', [
      '何时潜水', 'Cuándo bucear',
      'Wann tauchen', 'Quand plonger',
      'ダイビングに適した時期', 'Quando mergulhar',
      'Quando immergersi', 'Когда нырять',
      '다이빙 시기', 'Wanneer duiken',
      'Kapan menyelam', 'När ska man dyka',
      'Når bør man dykke'
    ]],
    ['Loading monthly estimates…', [
      '正在加载月度估算…', 'Cargando estimaciones mensuales…',
      'Monatliche Schätzungen werden geladen…', 'Chargement des estimations mensuelles…',
      '月別推定値を読み込み中…', 'Carregando estimativas mensais…',
      'Caricamento delle stime mensili…', 'Загрузка оценок по месяцам…',
      '월별 추정치를 불러오는 중…', 'Maandelijkse schattingen laden…',
      'Memuat perkiraan bulanan…', 'Läser in månadsuppskattningar…',
      'Laster inn månedlige estimater…'
    ]],
    ['Chart legend', [
      '图表图例', 'Leyenda del gráfico',
      'Diagrammlegende', 'Légende du graphique',
      'グラフの凡例', 'Legenda do gráfico',
      'Legenda del grafico', 'Легенда диаграммы',
      '차트 범례', 'Grafieklegenda',
      'Legenda grafik', 'Diagramförklaring',
      'Diagramforklaring'
    ]],
    ['Monthly estimates are not available for this location.', [
      '此位置暂无月度估算数据。', 'No hay estimaciones mensuales disponibles para este lugar.',
      'Für diesen Ort sind keine monatlichen Schätzungen verfügbar.', 'Aucune estimation mensuelle n’est disponible pour cet endroit.',
      'この場所の月別推定データはありません。', 'Não há estimativas mensais disponíveis para este local.',
      'Le stime mensili non sono disponibili per questa località.', 'Для этого места нет ежемесячных оценок.',
      '이 위치의 월별 추정치를 사용할 수 없습니다.', 'Er zijn geen maandelijkse schattingen voor deze locatie.',
      'Perkiraan bulanan tidak tersedia untuk lokasi ini.', 'Månadsuppskattningar saknas för platsen.',
      'Månedlige estimater er ikke tilgjengelige for dette stedet.'
    ]],
    ['Monthly estimates could not be loaded. Please try again later.', [
      '无法加载月度估算，请稍后重试。', 'No se pudieron cargar las estimaciones mensuales. Inténtalo más tarde.',
      'Monatliche Schätzungen konnten nicht geladen werden. Bitte versuchen Sie es später erneut.', 'Impossible de charger les estimations mensuelles. Veuillez réessayer plus tard.',
      '月別推定値を読み込めませんでした。後でもう一度お試しください。', 'Não foi possível carregar as estimativas mensais. Tente novamente mais tarde.',
      'Impossibile caricare le stime mensili. Riprova più tardi.', 'Не удалось загрузить ежемесячные оценки. Повторите попытку позже.',
      '월별 추정치를 불러오지 못했습니다. 나중에 다시 시도하세요.', 'Maandelijkse schattingen konden niet worden geladen. Probeer het later opnieuw.',
      'Perkiraan bulanan tidak dapat dimuat. Coba lagi nanti.', 'Det gick inte att läsa in månadsuppskattningar. Försök igen senare.',
      'Kunne ikke laste inn månedlige estimater. Prøv igjen senere.'
    ]],
    ['Water clarity', [
      '水体能见度', 'Visibilidad del agua',
      'Wassersicht', 'Visibilité de l’eau',
      '水の透明度', 'Visibilidade da água',
      'Visibilità dell’acqua', 'Прозрачность воды',
      '수중 시야', 'Waterzicht',
      'Kejernihan air', 'Siktdjup',
      'Sikt i vannet'
    ]],
    ['Water temperature · 5 m', [
      '水温 · 5 米', 'Temperatura del agua · 5 m',
      'Wassertemperatur · 5 m', 'Température de l’eau · 5 m',
      '水温 · 5 m', 'Temperatura da água · 5 m',
      'Temperatura dell’acqua · 5 m', 'Температура воды · 5 м',
      '수온 · 5 m', 'Watertemperatuur · 5 m',
      'Suhu air · 5 m', 'Vattentemperatur · 5 m',
      'Vanntemperatur · 5 m'
    ]],
    ['Current speed · 10 m', [
      '流速 · 10 米', 'Velocidad de la corriente · 10 m',
      'Strömungsgeschwindigkeit · 10 m', 'Vitesse du courant · 10 m',
      '流速 · 10 m', 'Velocidade da corrente · 10 m',
      'Velocità della corrente · 10 m', 'Скорость течения · 10 м',
      '유속 · 10 m', 'Stroomsnelheid · 10 m',
      'Kecepatan arus · 10 m', 'Strömhastighet · 10 m',
      'Strømhastighet · 10 m'
    ]],
    ['Wave height', [
      '浪高', 'Altura de las olas',
      'Wellenhöhe', 'Hauteur des vagues',
      '波高', 'Altura das ondas',
      'Altezza delle onde', 'Высота волн',
      '파고', 'Golfhoogte',
      'Tinggi gelombang', 'Våghöjd',
      'Bølgehøyde'
    ]],
    ['Overall condition score', [
      '综合条件评分', 'Puntuación general de condiciones',
      'Gesamtbewertung der Bedingungen', 'Score global des conditions',
      '総合コンディションスコア', 'Pontuação geral das condições',
      'Punteggio complessivo delle condizioni', 'Общая оценка условий',
      '종합 상태 점수', 'Totale conditiescore',
      'Skor kondisi keseluruhan', 'Övergripande förhållandepoäng',
      'Samlet forholdsscore'
    ]],
    ['No data', [
      '无数据', 'Sin datos',
      'Keine Daten', 'Aucune donnée',
      'データなし', 'Sem dados',
      'Nessun dato', 'Нет данных',
      '데이터 없음', 'Geen gegevens',
      'Tidak ada data', 'Inga data',
      'Ingen data'
    ]],
    ['Monthly water clarity and water temperature share a vertical scale; current speed and wave height share another. Overall dive-condition score is shown as bars on its own scale. Hover or focus a mark for all values in that month.', [
      '月度水体能见度和水温共用一个纵轴；流速和浪高共用另一个纵轴。综合潜水条件评分以独立刻度的柱形显示。悬停或聚焦图表标记可查看该月的所有数值。', 'La visibilidad y la temperatura comparten una escala; la corriente y el oleaje comparten otra. La puntuación general se muestra en barras con su propia escala. Coloca el cursor o enfoca una marca para ver los valores del mes.',
      'Wassersicht und Wassertemperatur teilen sich eine Achse; Strömung und Wellenhöhe eine weitere. Die Gesamtbewertung wird mit einer eigenen Skala dargestellt. Bewegen Sie den Mauszeiger auf einen Punkt oder fokussieren Sie ihn, um alle Monatswerte zu sehen.', 'La visibilité et la température partagent une échelle ; le courant et la hauteur des vagues en partagent une autre. Le score global utilise sa propre échelle. Survolez ou sélectionnez un point pour afficher toutes les valeurs du mois.',
      '水の透明度と水温は同じ縦軸を、流速と波高は別の縦軸を共有します。総合コンディションスコアは独立した目盛りの棒で表示します。マークにカーソルを合わせるかフォーカスすると、その月の値を確認できます。', 'A visibilidade e a temperatura compartilham uma escala; corrente e ondas compartilham outra. A pontuação geral é exibida em barras com escala própria. Passe o cursor ou foque um marcador para ver todos os valores do mês.',
      'Visibilità e temperatura condividono una scala; corrente e altezza delle onde ne condividono un’altra. Il punteggio complessivo usa una scala propria. Passa il cursore o seleziona un punto per vedere tutti i valori del mese.', 'Прозрачность и температура воды используют одну шкалу; скорость течения и высота волн — другую. Общая оценка показана столбцами со своей шкалой. Наведите курсор или выберите точку, чтобы увидеть значения за месяц.',
      '수중 시야와 수온은 하나의 세로축을 공유하고, 유속과 파고는 다른 축을 공유합니다. 종합 다이빙 상태 점수는 별도 축의 막대로 표시됩니다. 마크에 마우스를 올리거나 포커스를 맞추면 해당 월의 모든 값을 볼 수 있습니다.', 'Waterzicht en watertemperatuur delen één schaal; stroomsnelheid en golfhoogte delen een andere. De totale conditiescore heeft een eigen schaal. Beweeg de muis over een markering of focus erop voor alle maandwaarden.',
      'Kejernihan dan suhu air berbagi satu skala vertikal; kecepatan arus dan tinggi gelombang berbagi skala lain. Skor kondisi keseluruhan ditampilkan dengan batang pada skalanya sendiri. Arahkan atau fokuskan penanda untuk melihat semua nilai bulan tersebut.', 'Siktdjup och vattentemperatur delar en vertikal skala; strömhastighet och våghöjd delar en annan. Den övergripande poängen visas som staplar med egen skala. Håll pekaren över eller fokusera en markering för att se månadens värden.',
      'Sikt og vanntemperatur deler en vertikal skala; strømhastighet og bølgehøyde deler en annen. Samlet dykkeforhold vises som stolper på egen skala. Hold pekeren over eller fokuser på et punkt for å se alle verdiene for måneden.'
    ]],
    ['Rating unavailable', [
      '评分暂不可用', 'Valoración no disponible',
      'Bewertung nicht verfügbar', 'Note indisponible',
      '評価を利用できません', 'Avaliação indisponível',
      'Valutazione non disponibile', 'Оценка недоступна',
      '평점을 사용할 수 없습니다', 'Beoordeling niet beschikbaar',
      'Penilaian tidak tersedia', 'Betyg saknas',
      'Vurdering utilgjengelig'
    ]],
    ['Current month rating is unavailable.', [
      '本月评分暂不可用。', 'La valoración de este mes no está disponible.',
      'Die Bewertung für diesen Monat ist nicht verfügbar.', 'La note de ce mois n’est pas disponible.',
      '今月の評価は利用できません。', 'A avaliação deste mês está indisponível.',
      'La valutazione del mese corrente non è disponibile.', 'Оценка за текущий месяц недоступна.',
      '이번 달 평점을 사용할 수 없습니다.', 'De beoordeling van deze maand is niet beschikbaar.',
      'Penilaian bulan ini tidak tersedia.', 'Månadens betyg saknas.',
      'Vurderingen for denne måneden er utilgjengelig.'
    ]],
    ['Comparing current ratings across all dive sites…', [
      '正在比较所有潜水点的当前评分…', 'Comparando las valoraciones actuales de todos los sitios…',
      'Aktuelle Bewertungen aller Tauchplätze werden verglichen…', 'Comparaison des notes actuelles de tous les sites…',
      'すべてのスポットの現在の評価を比較中…', 'Comparando as avaliações atuais de todos os locais…',
      'Confronto delle valutazioni attuali di tutti i siti…', 'Сравнение текущих оценок всех мест для дайвинга…',
      '모든 다이빙 포인트의 현재 평점을 비교하는 중…', 'Huidige beoordelingen van alle duiklocaties vergelijken…',
      'Membandingkan penilaian saat ini di semua situs selam…', 'Jämför aktuella betyg för alla dykplatser…',
      'Sammenligner gjeldende vurderinger for alle dykkesteder…'
    ]],
    ['No sites within 5 points in the full dive-site catalog.', [
      '完整目录中没有评分相差 5 分以内的潜水点。', 'No hay sitios a menos de 5 puntos en el catálogo completo.',
      'Im vollständigen Katalog gibt es keine Tauchplätze innerhalb von 5 Punkten.', 'Aucun site à moins de 5 points dans le catalogue complet.',
      '全カタログに評価差が 5 点以内のスポットはありません。', 'Não há locais com diferença de até 5 pontos no catálogo completo.',
      'Nessun sito entro 5 punti nel catalogo completo.', 'В полном каталоге нет мест с разницей в оценке до 5 баллов.',
      '전체 카탈로그에 점수 차이가 5점 이내인 포인트가 없습니다.', 'Geen locaties binnen 5 punten in de volledige catalogus.',
      'Tidak ada situs dengan selisih 5 poin dalam katalog lengkap.', 'Inga platser inom 5 poäng i hela katalogen.',
      'Ingen steder innenfor 5 poeng i hele katalogen.'
    ]],
    ['Similar ratings are unavailable right now.', [
      '暂时无法比较相似评分。', 'Las valoraciones similares no están disponibles ahora.',
      'Ähnliche Bewertungen sind derzeit nicht verfügbar.', 'Les notes similaires sont actuellement indisponibles.',
      '現在、類似する評価を利用できません。', 'Avaliações semelhantes estão indisponíveis no momento.',
      'Le valutazioni simili non sono disponibili al momento.', 'Похожие оценки сейчас недоступны.',
      '현재 비슷한 평점을 사용할 수 없습니다.', 'Vergelijkbare beoordelingen zijn momenteel niet beschikbaar.',
      'Penilaian serupa saat ini tidak tersedia.', 'Liknande betyg är inte tillgängliga just nu.',
      'Lignende vurderinger er ikke tilgjengelige akkurat nå.'
    ]],
    ['No score available', [
      '暂无评分', 'Sin puntuación',
      'Keine Bewertung verfügbar', 'Aucun score disponible',
      'スコアなし', 'Sem pontuação',
      'Nessun punteggio disponibile', 'Нет оценки',
      '점수 없음', 'Geen score beschikbaar',
      'Skor tidak tersedia', 'Poäng saknas',
      'Ingen poengsum tilgjengelig'
    ]],
    ['Not ideal', [
      '不太理想', 'Poco recomendable',
      'Nicht ideal', 'Peu favorable',
      'あまり良くない', 'Pouco ideal',
      'Non ideale', 'Неидеально',
      '좋지 않음', 'Niet ideaal',
      'Kurang ideal', 'Inte optimalt',
      'Ikke ideelt'
    ]],
    ['Okay', [
      '尚可', 'Aceptable',
      'In Ordnung', 'Correct',
      'まずまず', 'Razoável',
      'Discreto', 'Нормально',
      '보통', 'Redelijk',
      'Cukup', 'Okej',
      'Greit'
    ]],
    ['Great', [
      '很好', 'Excelente',
      'Sehr gut', 'Excellent',
      'とても良い', 'Ótimo',
      'Ottimo', 'Отлично',
      '매우 좋음', 'Uitstekend',
      'Sangat baik', 'Utmärkt',
      'Flott'
    ]],
    ['Good', [
      '良好', 'Bueno',
      'Gut', 'Bien',
      '良い', 'Bom',
      'Buono', 'Хорошо',
      '좋음', 'Goed',
      'Baik', 'Bra',
      'Bra'
    ]],
    ['Rated', [
      '已评分', 'Calificado',
      'Bewertet', 'Noté',
      '評価済み', 'Avaliado',
      'Valutato', 'Оценено',
      '평가됨', 'Beoordeeld',
      'Dinilai', 'Betygsatt',
      'Vurdert'
    ]],
    ['Monthly DiveAtlas rating scores from January to December', [
      'DiveAtlas 一月至十二月的月度评分', 'Puntuaciones mensuales de DiveAtlas de enero a diciembre',
      'Monatliche DiveAtlas-Bewertungen von Januar bis Dezember', 'Notes mensuelles DiveAtlas de janvier à décembre',
      '1 月から 12 月までの DiveAtlas 月別評価', 'Pontuações mensais do DiveAtlas de janeiro a dezembro',
      'Valutazioni mensili DiveAtlas da gennaio a dicembre', 'Ежемесячные оценки DiveAtlas с января по декабрь',
      '1월부터 12월까지의 DiveAtlas 월별 평점', 'Maandelijkse DiveAtlas-scores van januari tot december',
      'Skor bulanan DiveAtlas dari Januari hingga Desember', 'Månadsbetyg från DiveAtlas från januari till december',
      'Månedlige DiveAtlas-vurderinger fra januar til desember'
    ]],
    ['Monthly DiveAtlas rating scores. Focus a point to read its month and score.', [
      'DiveAtlas 月度评分。聚焦数据点可查看月份和评分。', 'Puntuaciones mensuales de DiveAtlas. Enfoca un punto para consultar el mes y la puntuación.',
      'Monatliche DiveAtlas-Bewertungen. Fokussieren Sie einen Punkt, um Monat und Bewertung anzuzeigen.', 'Notes mensuelles DiveAtlas. Placez le focus sur un point pour lire le mois et la note.',
      'DiveAtlas の月別評価です。点にフォーカスすると月とスコアを確認できます。', 'Pontuações mensais do DiveAtlas. Foque um ponto para ver o mês e a pontuação.',
      'Valutazioni mensili DiveAtlas. Metti a fuoco un punto per leggere mese e punteggio.', 'Ежемесячные оценки DiveAtlas. Выберите точку, чтобы увидеть месяц и балл.',
      'DiveAtlas 월별 평점입니다. 점에 포커스를 맞추면 월과 점수를 확인할 수 있습니다.', 'Maandelijkse DiveAtlas-scores. Focus op een punt om maand en score te lezen.',
      'Skor bulanan DiveAtlas. Fokuskan titik untuk melihat bulan dan skor.', 'Månatliga DiveAtlas-betyg. Fokusera på en punkt för att läsa månad och poäng.',
      'Månedlige DiveAtlas-vurderinger. Fokuser på et punkt for å lese måned og poengsum.'
    ]],
    ['Monthly DiveAtlas rating scores are unavailable.', [
      'DiveAtlas 月度评分暂不可用。', 'Las puntuaciones mensuales de DiveAtlas no están disponibles.',
      'Monatliche DiveAtlas-Bewertungen sind nicht verfügbar.', 'Les notes mensuelles DiveAtlas sont indisponibles.',
      'DiveAtlas の月別評価は利用できません。', 'As pontuações mensais do DiveAtlas estão indisponíveis.',
      'Le valutazioni mensili DiveAtlas non sono disponibili.', 'Ежемесячные оценки DiveAtlas недоступны.',
      'DiveAtlas 월별 평점을 사용할 수 없습니다.', 'Maandelijkse DiveAtlas-scores zijn niet beschikbaar.',
      'Skor bulanan DiveAtlas tidak tersedia.', 'Månatliga DiveAtlas-betyg saknas.',
      'Månedlige DiveAtlas-vurderinger er utilgjengelige.'
    ]],
    ['Monthly scores are unavailable.', [
      '月度评分暂不可用。', 'Las puntuaciones mensuales no están disponibles.',
      'Monatliche Bewertungen sind nicht verfügbar.', 'Les scores mensuels sont indisponibles.',
      '月別スコアを利用できません。', 'As pontuações mensais estão indisponíveis.',
      'I punteggi mensili non sono disponibili.', 'Ежемесячные оценки недоступны.',
      '월별 점수를 사용할 수 없습니다.', 'Maandelijkse scores zijn niet beschikbaar.',
      'Skor bulanan tidak tersedia.', 'Månadsbetyg saknas.',
      'Månedlige vurderinger er utilgjengelige.'
    ]],
    ['Link copied.', [
      '链接已复制。', 'Enlace copiado.',
      'Link kopiert.', 'Lien copié.',
      'リンクをコピーしました。', 'Link copiado.',
      'Link copiato.', 'Ссылка скопирована.',
      '링크를 복사했습니다.', 'Link gekopieerd.',
      'Tautan disalin.', 'Länken har kopierats.',
      'Lenken er kopiert.'
    ]],
    ['Could not copy link.', [
      '无法复制链接。', 'No se pudo copiar el enlace.',
      'Link konnte nicht kopiert werden.', 'Impossible de copier le lien.',
      'リンクをコピーできませんでした。', 'Não foi possível copiar o link.',
      'Impossibile copiare il link.', 'Не удалось скопировать ссылку.',
      '링크를 복사하지 못했습니다.', 'Link kon niet worden gekopieerd.',
      'Tautan tidak dapat disalin.', 'Det gick inte att kopiera länken.',
      'Kunne ikke kopiere lenken.'
    ]],
    ["DiveAtlas Rating by month", [
      "DiveAtlas Rating 月度评分",
      "DiveAtlas Rating por mes",
      "DiveAtlas Rating nach Monat",
      "DiveAtlas Rating par mois",
      "月別 DiveAtlas Rating",
      "DiveAtlas Rating por mês",
      "DiveAtlas Rating per mese",
      "DiveAtlas Rating по месяцам",
      "월별 DiveAtlas Rating",
      "DiveAtlas Rating per maand",
      "DiveAtlas Rating per bulan",
      "DiveAtlas Rating per månad",
      "DiveAtlas Rating per måned"
    ]],
    ["No rating", [
      "暂无评分",
      "Sin puntuación",
      "Keine Bewertung",
      "Pas de note",
      "評価なし",
      "Sem pontuação",
      "Nessun punteggio",
      "Нет оценки",
      "평가 없음",
      "Geen score",
      "Tidak ada skor",
      "Ingen poäng",
      "Ingen poengsum"
    ]],
    ["DiveAtlas rating by month, out of 100", [
      "DiveAtlas 月度评分（满分 100）",
      "Puntuación DiveAtlas por mes, sobre 100",
      "DiveAtlas-Bewertung nach Monat, von 100",
      "Note DiveAtlas par mois, sur 100",
      "月別の DiveAtlas 評価（100 点満点）",
      "Pontuação DiveAtlas por mês, de 100",
      "Punteggio DiveAtlas per mese, su 100",
      "Оценка DiveAtlas по месяцам из 100",
      "월별 DiveAtlas 평가 (100점 만점)",
      "DiveAtlas-score per maand, van 100",
      "Skor DiveAtlas per bulan, dari 100",
      "DiveAtlas-betyg per månad, av 100",
      "DiveAtlas-vurdering per måned, av 100"
    ]],
    ["Scores out of 100 for a typical month, modelled from water clarity, current, waves and water temperature, plus reef habitat, fish and heat-stress records. A planning guide, not a forecast: check local conditions before you dive.", [
      "满分 100 分，表示典型月份的状况，依据海水清澈度、海流、海浪和水温，以及珊瑚礁栖息地、鱼类和热压力记录建模。仅供规划参考，并非预报：下水前请确认当地状况。",
      "Puntuaciones sobre 100 para un mes típico, modeladas a partir de la claridad del agua, la corriente, el oleaje y la temperatura del agua, además de registros de hábitat de arrecife, peces y estrés térmico. Es una guía de planificación, no un pronóstico: consulta las condiciones locales antes de bucear.",
      "Werte von 100 für einen typischen Monat, modelliert aus Sichtweite, Strömung, Wellen und Wassertemperatur sowie Riffhabitat-, Fisch- und Hitzestress-Daten. Eine Planungshilfe, keine Vorhersage: Prüfe vor dem Tauchen die Bedingungen vor Ort.",
      "Notes sur 100 pour un mois type, modélisées à partir de la clarté de l’eau, du courant, des vagues et de la température de l’eau, ainsi que des relevés d’habitat récifal, de poissons et de stress thermique. Un guide de planification, pas une prévision : vérifiez les conditions locales avant de plonger.",
      "典型的な月の状況を 100 点満点で示したもので、透明度・流れ・波・水温に加え、サンゴ礁の生息環境、魚類、熱ストレスの記録からモデル化しています。予報ではなく計画の目安です。潜る前に現地の状況を確認してください。",
      "Pontuações de 0 a 100 para um mês típico, modeladas a partir da transparência da água, corrente, ondas e temperatura da água, além de registros de habitat de recife, peixes e estresse térmico. Um guia de planejamento, não uma previsão: verifique as condições locais antes de mergulhar.",
      "Punteggi su 100 per un mese tipico, modellati su limpidezza dell’acqua, corrente, onde e temperatura dell’acqua, più dati su habitat di barriera, pesci e stress termico. Una guida per pianificare, non una previsione: verifica le condizioni locali prima di immergerti.",
      "Оценки из 100 для типичного месяца, рассчитанные по прозрачности воды, течению, волнам и температуре воды, а также по данным о рифовых местообитаниях, рыбах и тепловом стрессе. Это ориентир для планирования, а не прогноз: перед погружением проверьте местные условия.",
      "전형적인 달의 상태를 100점 만점으로 나타낸 점수로, 수중 시야, 조류, 파도, 수온과 산호초 서식지, 어류, 열 스트레스 기록을 바탕으로 모델링했습니다. 예보가 아닌 계획용 참고 자료이니 다이빙 전에 현지 상황을 확인하세요.",
      "Scores van 100 voor een gemiddelde maand, gemodelleerd op zicht, stroming, golven en watertemperatuur, plus gegevens over rifhabitat, vissen en hittestress. Een planningshulp, geen voorspelling: controleer de lokale omstandigheden voordat je duikt.",
      "Skor dari 100 untuk bulan biasa, dimodelkan dari kejernihan air, arus, ombak, dan suhu air, ditambah catatan habitat terumbu, ikan, dan tekanan panas. Panduan perencanaan, bukan prakiraan: periksa kondisi setempat sebelum menyelam.",
      "Poäng av 100 för en typisk månad, modellerade utifrån sikt, ström, vågor och vattentemperatur samt data om revmiljö, fisk och värmestress. En planeringshjälp, inte en prognos: kontrollera lokala förhållanden innan du dyker.",
      "Poeng av 100 for en typisk måned, modellert ut fra sikt, strøm, bølger og vanntemperatur, pluss data om revhabitat, fisk og varmestress. En planleggingshjelp, ikke en prognose: sjekk lokale forhold før du dykker."
    ]],
    ["By DiveAtlas Rating, the best months to dive here are {best} (up to {peak}/100, {peakLabel}). Lowest rated: {worst} ({low}/100, {lowLabel}).", [
      "按 DiveAtlas Rating，这里最适合潜水的月份是{best}（最高 {peak}/100，{peakLabel}）。评分最低：{worst}（{low}/100，{lowLabel}）。",
      "Según DiveAtlas Rating, los mejores meses para bucear aquí son {best} (hasta {peak}/100, {peakLabel}). Peor valorado: {worst} ({low}/100, {lowLabel}).",
      "Laut DiveAtlas Rating sind die besten Monate zum Tauchen hier {best} (bis {peak}/100, {peakLabel}). Am niedrigsten bewertet: {worst} ({low}/100, {lowLabel}).",
      "Selon le DiveAtlas Rating, les meilleurs mois pour plonger ici sont {best} (jusqu’à {peak}/100, {peakLabel}). Moins bien noté : {worst} ({low}/100, {lowLabel}).",
      "DiveAtlas Rating によると、ここで潜るのに最適な月は {best} です（最高 {peak}/100、{peakLabel}）。最も低い評価：{worst}（{low}/100、{lowLabel}）。",
      "Segundo o DiveAtlas Rating, os melhores meses para mergulhar aqui são {best} (até {peak}/100, {peakLabel}). Menor pontuação: {worst} ({low}/100, {lowLabel}).",
      "Secondo il DiveAtlas Rating, i mesi migliori per immergersi qui sono {best} (fino a {peak}/100, {peakLabel}). Punteggio più basso: {worst} ({low}/100, {lowLabel}).",
      "По DiveAtlas Rating лучшие месяцы для дайвинга здесь: {best} (до {peak}/100, {peakLabel}). Ниже всего оценены: {worst} ({low}/100, {lowLabel}).",
      "DiveAtlas Rating 기준으로 이곳에서 다이빙하기 가장 좋은 달은 {best}입니다({peak}/100까지, {peakLabel}). 가장 낮은 평가: {worst}({low}/100, {lowLabel}).",
      "Volgens de DiveAtlas Rating zijn de beste maanden om hier te duiken {best} (tot {peak}/100, {peakLabel}). Laagst beoordeeld: {worst} ({low}/100, {lowLabel}).",
      "Menurut DiveAtlas Rating, bulan terbaik untuk menyelam di sini adalah {best} (hingga {peak}/100, {peakLabel}). Nilai terendah: {worst} ({low}/100, {lowLabel}).",
      "Enligt DiveAtlas Rating är de bästa månaderna att dyka här {best} (upp till {peak}/100, {peakLabel}). Lägst betyg: {worst} ({low}/100, {lowLabel}).",
      "Ifølge DiveAtlas Rating er de beste månedene å dykke her {best} (opptil {peak}/100, {peakLabel}). Lavest vurdert: {worst} ({low}/100, {lowLabel})."
    ]],
    ["By DiveAtlas Rating, conditions here rate about the same all year: {low}–{peak}/100 ({peakLabel}).", [
      "按 DiveAtlas Rating，这里全年评分相近：{low}–{peak}/100（{peakLabel}）。",
      "Según DiveAtlas Rating, las condiciones aquí puntúan de forma similar todo el año: {low}–{peak}/100 ({peakLabel}).",
      "Laut DiveAtlas Rating sind die Bedingungen hier das ganze Jahr ähnlich bewertet: {low}–{peak}/100 ({peakLabel}).",
      "Selon le DiveAtlas Rating, les conditions ici sont notées de façon similaire toute l’année : {low}–{peak}/100 ({peakLabel}).",
      "DiveAtlas Rating では、ここは一年を通じてほぼ同じ評価です：{low}–{peak}/100（{peakLabel}）。",
      "Segundo o DiveAtlas Rating, as condições aqui têm pontuação parecida o ano todo: {low}–{peak}/100 ({peakLabel}).",
      "Secondo il DiveAtlas Rating, qui le condizioni hanno un punteggio simile tutto l’anno: {low}–{peak}/100 ({peakLabel}).",
      "По DiveAtlas Rating условия здесь оцениваются почти одинаково весь год: {low}–{peak}/100 ({peakLabel}).",
      "DiveAtlas Rating 기준으로 이곳은 연중 비슷한 평가입니다: {low}–{peak}/100({peakLabel}).",
      "Volgens de DiveAtlas Rating scoren de omstandigheden hier het hele jaar ongeveer gelijk: {low}–{peak}/100 ({peakLabel}).",
      "Menurut DiveAtlas Rating, kondisi di sini dinilai hampir sama sepanjang tahun: {low}–{peak}/100 ({peakLabel}).",
      "Enligt DiveAtlas Rating får förhållandena här ungefär samma betyg hela året: {low}–{peak}/100 ({peakLabel}).",
      "Ifølge DiveAtlas Rating vurderes forholdene her omtrent likt hele året: {low}–{peak}/100 ({peakLabel})."
    ]],
    ['Getting there', [
      '如何前往', 'Cómo llegar', 'Anreise', 'Comment s’y rendre', 'アクセス', 'Como chegar', 'Come arrivare', 'Как добраться',
      '가는 방법', 'Hoe kom je er', 'Cara ke sana', 'Hur du tar dig dit', 'Slik kommer du dit'
    ]],
    ['More airports', [
      '更多机场', 'Más aeropuertos', 'Weitere Flughäfen', 'Autres aéroports', 'その他の空港', 'Mais aeroportos', 'Altri aeroporti', 'Другие аэропорты',
      '다른 공항', 'Meer luchthavens', 'Bandara lainnya', 'Fler flygplatser', 'Flere flyplasser'
    ]],
    ['Next 2 days', [
      '未来两天', 'Próximos 2 días', 'Nächste 2 Tage', 'Les 2 prochains jours', '今後2日間', 'Próximos 2 dias', 'Prossimi 2 giorni', 'Следующие 2 дня',
      '다음 2일', 'Komende 2 dagen', '2 hari berikutnya', 'Kommande 2 dagarna', 'Neste 2 dager'
    ]],
    // "Tides" (js/site-tides.js).
    ['Tides', [
      '潮汐', 'Mareas', 'Gezeiten', 'Marées', '潮汐', 'Marés', 'Maree', 'Приливы',
      '조석', 'Getijden', 'Pasang surut', 'Tidvatten', 'Tidevann'
    ]],
    ['Now', [
      '现在', 'Ahora', 'Jetzt', 'Maintenant', '現在', 'Agora', 'Ora', 'Сейчас',
      '현재', 'Nu', 'Sekarang', 'Nu', 'Nå'
    ]],
    ['Rising', [
      '涨潮中', 'Subiendo', 'Steigend', 'Montante', '上げ潮', 'Subindo', 'In crescita', 'Прилив',
      '밀물', 'Opkomend', 'Naik', 'Stigande', 'Stigende'
    ]],
    ['Falling', [
      '退潮中', 'Bajando', 'Fallend', 'Descendante', '下げ潮', 'Descendo', 'In calo', 'Отлив',
      '썰물', 'Afgaand', 'Turun', 'Fallande', 'Synkende'
    ]],
    ['High tide', [
      '高潮', 'Pleamar', 'Hochwasser', 'Marée haute', '満潮', 'Maré alta', 'Alta marea', 'Полная вода',
      '만조', 'Hoogwater', 'Pasang', 'Högvatten', 'Høyvann'
    ]],
    ['Low tide', [
      '低潮', 'Bajamar', 'Niedrigwasser', 'Marée basse', '干潮', 'Maré baixa', 'Bassa marea', 'Малая вода',
      '간조', 'Laagwater', 'Surut', 'Lågvatten', 'Lavvann'
    ]],
    ['Local time', [
      '当地时间', 'Hora local', 'Ortszeit', 'Heure locale', '現地時間', 'Hora local', 'Ora locale', 'Местное время',
      '현지 시간', 'Lokale tijd', 'Waktu setempat', 'Lokal tid', 'Lokal tid'
    ]],
    ['Model estimate relative to mean sea level. Reefs, channels and harbours can differ.', [
      '相对平均海平面的模型估算。礁区、水道和港口可能不同。', 'Estimación del modelo respecto al nivel medio del mar. En arrecifes, canales y puertos puede variar.', 'Modellschätzung relativ zum mittleren Meeresspiegel. An Riffen, in Kanälen und Häfen kann es abweichen.', 'Estimation du modèle par rapport au niveau moyen de la mer. Récifs, chenaux et ports peuvent différer.', '平均海面を基準としたモデル推定です。礁、水路、港では異なる場合があります。', 'Estimativa do modelo em relação ao nível médio do mar. Recifes, canais e portos podem diferir.', 'Stima del modello rispetto al livello medio del mare. Su reef, canali e porti può variare.', 'Модельная оценка относительно среднего уровня моря. У рифов, в проливах и гаванях может отличаться.', '평균 해수면 기준 모델 추정치입니다.', 'Modelschatting ten opzichte van gemiddeld zeeniveau. Bij riffen, geulen en havens kan het afwijken.', 'Perkiraan model terhadap permukaan laut rata-rata. Di terumbu, kanal, dan pelabuhan bisa berbeda.', 'Modelluppskattning i förhållande till medelvattenytan. Vid rev, kanaler och hamnar kan det skilja sig.', 'Modellestimat i forhold til middelvann. Ved rev, kanaler og havner kan det avvike.'
    ]],
    ['About these marine life records', [
      '关于这些海洋生物记录', 'Acerca de estos registros de vida marina', 'Über diese Meerestier-Nachweise', 'À propos de ces observations marines', 'この海の生き物の記録について', 'Sobre estes registos de vida marinha', 'Informazioni su queste segnalazioni di fauna marina', 'Об этих наблюдениях морских обитателей', '이 해양 생물 기록 안내', 'Over deze waarnemingen van zeeleven', 'Tentang catatan biota laut ini', 'Om dessa observationer av marint liv', 'Om disse observasjonene av livet i havet'
    ]],
    ['About these suit suggestions', [
      '关于这些潜水服建议', 'Acerca de estas sugerencias de traje', 'Über diese Anzugempfehlungen', 'À propos de ces conseils de combinaison', 'このスーツの目安について', 'Sobre estas sugestões de fato', 'Informazioni su questi consigli sulla muta', 'Об этих рекомендациях по костюму', '이 슈트 추천 안내', 'Over dit pakadvies', 'Tentang saran pakaian selam ini', 'Om dessa förslag på dräkt', 'Om disse draktforslagene'
    ]],
    ['About these scores', [
      '关于这些评分', 'Acerca de estas puntuaciones', 'Über diese Bewertungen', 'À propos de ces notes', 'この評価について', 'Sobre estas pontuações', 'Informazioni su questi punteggi', 'Об этих оценках', '이 점수 안내', 'Over deze scores', 'Tentang skor ini', 'Om dessa betyg', 'Om disse poengene'
    ]],
    ['About these tides', [
      '关于这些潮汐数据', 'Acerca de estas mareas', 'Über diese Gezeitenangaben', 'À propos de ces marées', 'この潮汐情報について', 'Sobre estas marés', 'Informazioni su queste maree', 'Об этих данных о приливах', '이 조석 정보 안내', 'Over deze getijden', 'Tentang pasang surut ini', 'Om dessa tidvatten', 'Om disse tidevannsdataene'
    ]],
    ['About these distances', [
      '关于这些距离', 'Acerca de estas distancias', 'Über diese Entfernungen', 'À propos de ces distances', 'この距離について', 'Sobre estas distâncias', 'Informazioni su queste distanze', 'Об этих расстояниях', '이 거리 안내', 'Over deze afstanden', 'Tentang jarak ini', 'Om dessa avstånd', 'Om disse avstandene'
    ]],
    ['Check local tide tables before diving.', [
      '下水前请查看当地潮汐表。', 'Consulta las tablas de mareas locales antes de bucear.', 'Vor dem Tauchen lokale Gezeitentafeln prüfen.', 'Consultez les tables de marée locales avant de plonger.', '潜る前に現地の潮汐表を確認してください。', 'Consulte as tábuas de maré locais antes de mergulhar.', 'Consulta le tavole di marea locali prima di immergerti.', 'Перед погружением сверьтесь с местными таблицами приливов.', '암초, 수로, 항구에서는 다를 수 있으니 다이빙 전에 현지 조석표를 확인하세요.', 'Raadpleeg voor het duiken lokale getijdentabellen.', 'Periksa tabel pasang surut setempat sebelum menyelam.', 'Kontrollera lokala tidvattentabeller före dyket.', 'Sjekk lokale tidevannstabeller før du dykker.'
    ]],
    ["all year", [
      "全年",
      "todo el año",
      "das ganze Jahr",
      "toute l’année",
      "通年",
      "o ano todo",
      "tutto l’anno",
      "круглый год",
      "연중",
      "het hele jaar",
      "sepanjang tahun",
      "hela året",
      "hele året"
    ]],
    // The source evidence block (js/dive-site-record-evidence.js).
    ['Original records and uncertainties', ['原始记录与未核实信息', 'Registros originales e incertidumbres', 'Originaleinträge und Unsicherheiten', 'Relevés d’origine et incertitudes', '元の記録と未確認事項', 'Registos originais e incertezas', 'Dati originali e incertezze', 'Исходные записи и неопределённости', '원본 기록과 불확실한 사항', 'Oorspronkelijke records en onzekerheden', 'Catatan asli dan ketidakpastian', 'Ursprungliga uppgifter och osäkerheter', 'Opprinnelige oppføringer og usikkerheter']],
    ['About this depth', [
      '深度说明', 'Acerca de esta profundidad', 'Über diese Tiefenangabe', 'À propos de cette profondeur', 'この水深について', 'Sobre esta profundidade', 'Informazioni su questa profondità', 'Об этой глубине', '이 수심 안내', 'Over deze diepte', 'Tentang kedalaman ini', 'Om detta djup', 'Om denne dybden'
    ]],
    ['The source does not say whether this is the maximum depth or the usual dive depth.', [
      '来源未说明这是最大深度，还是通常的潜水深度。', 'La fuente no indica si es la profundidad máxima o la habitual de buceo.', 'Die Quelle sagt nicht, ob dies die maximale oder die übliche Tauchtiefe ist.', 'La source ne précise pas s’il s’agit de la profondeur maximale ou de la profondeur habituelle de plongée.', '出典には、これが最大水深か通常の潜水深度かが示されていません。', 'A fonte não indica se é a profundidade máxima ou a habitual de mergulho.', 'La fonte non specifica se è la profondità massima o quella abituale di immersione.', 'Источник не уточняет, максимальная это глубина или обычная глубина погружения.', '출처에는 이 값이 최대 수심인지 일반적인 다이빙 수심인지 나와 있지 않습니다.', 'De bron vermeldt niet of dit de maximale of de gebruikelijke duikdiepte is.', 'Sumber tidak menyebutkan apakah ini kedalaman maksimum atau kedalaman selam biasanya.', 'Källan anger inte om detta är maxdjupet eller det vanliga dykdjupet.', 'Kilden sier ikke om dette er maksdybden eller vanlig dykkedybde.'
    ]],
    ['Sources and notes', ['查看来源与说明', 'Fuentes y notas', 'Quellen und Hinweise', 'Sources et remarques', '出典と注記', 'Fontes e notas', 'Fonti e note', 'Источники и примечания', '출처 및 참고 사항', 'Bronnen en toelichting', 'Sumber dan catatan', 'Källor och anmärkningar', 'Kilder og merknader']],
    ['unresolved records', ['有待核实', 'registros sin resolver', 'ungeklärte Einträge', 'relevés non résolus', '未解決の記録あり', 'registos por esclarecer', 'dati non risolti', 'есть неразрешённые записи', '확인되지 않은 기록', 'onopgeloste records', 'ada catatan yang belum terselesaikan', 'olösta uppgifter', 'uavklarte oppføringer']],
    ['Source records may not reflect current conditions or verify suitability for your experience level. Check local guidance before diving.', ['资料来自外部记录，可能与当前状况不同，也未核实是否适合你的经验水平。潜水前请查看当地指引。', 'Los registros de las fuentes pueden no reflejar las condiciones actuales ni confirmar que el sitio sea adecuado para tu nivel de experiencia. Consulta las indicaciones locales antes de bucear.', 'Die Angaben der Quellen entsprechen möglicherweise nicht den aktuellen Bedingungen und bestätigen nicht, dass der Platz für deine Erfahrungsstufe geeignet ist. Informiere dich vor dem Tauchen vor Ort.', 'Les données des sources peuvent ne pas refléter les conditions actuelles et ne garantissent pas que le site convienne à votre niveau. Renseignez-vous sur place avant de plonger.', '出典の記録は現在の状況を反映していない場合があり、あなたの経験レベルに適しているかを確認したものではありません。潜る前に現地の案内を確認してください。', 'Os registos das fontes podem não refletir as condições atuais nem confirmam que o local é adequado ao seu nível de experiência. Consulte as orientações locais antes de mergulhar.', 'I dati delle fonti potrebbero non rispecchiare le condizioni attuali e non confermano che il sito sia adatto al tuo livello di esperienza. Controlla le indicazioni locali prima di immergerti.', 'Записи источников могут не отражать текущие условия и не подтверждают, что место подходит для вашего уровня подготовки. Перед погружением уточните местные рекомендации.', '출처의 기록은 현재 상황을 반영하지 않을 수 있으며, 여러분의 경험 수준에 적합한지 확인한 것이 아닙니다. 다이빙 전에 현지 안내를 확인하세요.', 'De gegevens uit de bronnen geven mogelijk niet de huidige omstandigheden weer en bevestigen niet dat de stek bij je ervaringsniveau past. Raadpleeg de lokale aanwijzingen voor je gaat duiken.', 'Catatan sumber mungkin tidak mencerminkan kondisi saat ini dan tidak memastikan kesesuaian dengan tingkat pengalaman Anda. Periksa panduan setempat sebelum menyelam.', 'Källornas uppgifter speglar kanske inte aktuella förhållanden och bekräftar inte att platsen passar din erfarenhetsnivå. Kontrollera lokala råd innan du dyker.', 'Opplysningene fra kildene gjenspeiler kanskje ikke dagens forhold og bekrefter ikke at stedet passer ditt erfaringsnivå. Sjekk lokale råd før du dykker.']],
    ['Sources disagree on recorded depths or experience labels; this remains unresolved.', ['来源对深度或经验等级的记录存在分歧，尚待核实。', 'Las fuentes no coinciden en las profundidades o los niveles de experiencia registrados; sigue sin resolverse.', 'Die Quellen widersprechen sich bei Tiefen oder Erfahrungsstufen; das ist noch ungeklärt.', 'Les sources divergent sur les profondeurs ou les niveaux d’expérience indiqués ; la question reste ouverte.', '記録されている水深や経験レベルが出典によって異なり、未解決です。', 'As fontes divergem quanto às profundidades ou aos níveis de experiência registados; a questão continua por resolver.', 'Le fonti non concordano sulle profondità o sui livelli di esperienza registrati; la questione resta aperta.', 'Источники расходятся в указанных глубинах или уровнях подготовки; вопрос пока не решён.', '기록된 수심이나 경험 수준이 출처마다 달라 아직 확인되지 않았습니다.', 'De bronnen spreken elkaar tegen over diepten of ervaringsniveaus; dit is nog niet opgehelderd.', 'Sumber-sumber berbeda mengenai kedalaman atau tingkat pengalaman yang tercatat; hal ini belum terselesaikan.', 'Källorna är oense om registrerade djup eller erfarenhetsnivåer; detta är ännu inte utrett.', 'Kildene er uenige om registrerte dybder eller erfaringsnivåer; dette er ikke avklart.']],
    ['A possibly related site remains unconfirmed; the records are kept separate.', ['发现可能相关的潜点，但尚未确认是否为同一地点；目前仍分别展示。', 'No se ha confirmado la relación con un sitio posiblemente vinculado; los registros se mantienen separados.', 'Ein möglicherweise zugehöriger Platz ist nicht bestätigt; die Einträge bleiben getrennt.', 'Le lien avec un site peut-être apparenté n’est pas confirmé ; les fiches restent séparées.', '関連する可能性のあるポイントは未確認のため、記録は別々に扱っています。', 'A relação com um local possivelmente associado não está confirmada; os registos são mantidos separados.', 'Il collegamento con un sito forse correlato non è confermato; i dati restano separati.', 'Связь с возможно родственным местом не подтверждена; записи хранятся отдельно.', '관련 가능성이 있는 포인트는 아직 확인되지 않아 기록을 따로 유지합니다.', 'Een mogelijk verwante stek is niet bevestigd; de records blijven gescheiden.', 'Lokasi yang mungkin terkait belum dikonfirmasi; catatannya tetap dipisahkan.', 'En möjligen relaterad plats är inte bekräftad; uppgifterna hålls åtskilda.', 'Et muligens relatert sted er ikke bekreftet; oppføringene holdes atskilt.']],
    // "Marine life recorded nearby" (js/site-species.js, renderSiteSpecies below).
    ["Marine life recorded nearby", ["附近记录到的海洋生物", "Vida marina registrada cerca", "In der Nähe erfasste Meereslebewesen", "Faune marine observée à proximité", "近くで記録された海の生き物", "Vida marinha registada nas proximidades", "Vita marina registrata nelle vicinanze", "Морские обитатели, отмеченные поблизости", "근처에서 기록된 해양 생물", "Zeeleven waargenomen in de buurt", "Biota laut yang tercatat di sekitar", "Marint liv registrerat i närheten", "Liv i havet registrert i nærheten"]],
    ["Wildlife that people have logged near this site. These are records from the surrounding area, not a promise you will see them on your dive.", ["人们在这个潜点附近记录到的野生动物。这些是周边区域的记录，并不保证你下水时一定能看到它们。", "Fauna que la gente ha registrado cerca de este sitio. Son registros de la zona circundante, no una promesa de que la verás en tu inmersión.", "Tiere, die Menschen in der Nähe dieses Platzes gemeldet haben. Das sind Funde aus der Umgebung, keine Garantie, dass du sie bei deinem Tauchgang siehst.", "Animaux signalés près de ce site. Ce sont des observations de la zone environnante, pas une promesse de les voir pendant votre plongée.", "このスポットの近くで記録された野生生物です。周辺エリアの記録であり、潜ったときに必ず会えることを約束するものではありません。", "Fauna que as pessoas registaram perto deste local. São registos da zona envolvente, não uma garantia de que os verá no seu mergulho.", "Fauna segnalata vicino a questo sito. Sono registrazioni dell’area circostante, non la promessa di vederla durante l’immersione.", "Животные, которых отмечали рядом с этим местом. Это данные по окрестностям, а не гарантия, что вы увидите их при погружении.", "이 포인트 근처에서 사람들이 기록한 야생 생물입니다. 주변 지역의 기록이며, 다이빙 중 반드시 볼 수 있다는 뜻은 아닙니다.", "Dieren die mensen in de buurt van deze plek hebben vastgelegd. Dit zijn waarnemingen uit de omgeving, geen garantie dat je ze tijdens je duik ziet.", "Satwa yang dicatat orang di dekat lokasi ini. Ini catatan dari area sekitar, bukan janji bahwa Anda akan melihatnya saat menyelam.", "Djur som människor har registrerat nära den här platsen. Det är fynd från omgivningen, inget löfte om att du ser dem under ditt dyk.", "Dyr som folk har registrert i nærheten av dette stedet. Dette er funn fra området rundt, ikke et løfte om at du ser dem på dykket ditt."]],
    ["Sighted on {count} days", ["有 {count} 天记录到目击", "Avistado en {count} días", "An {count} Tagen gesichtet", "Observé {count} jours", "{count} 日の目撃記録", "Avistado em {count} dias", "Avvistato in {count} giorni", "Замечен в {count} дн.", "{count}일 관찰 기록", "Op {count} dagen gezien", "Terlihat pada {count} hari", "Sett {count} dagar", "Sett {count} dager"]],
    ["Most sightings: {months}", ["目击最多：{months}", "Más avistamientos: {months}", "Die meisten Sichtungen: {months}", "Plus d’observations : {months}", "目撃が多い月：{months}", "Mais avistamentos: {months}", "Più avvistamenti: {months}", "Чаще всего: {months}", "가장 많이 관찰: {months}", "Meeste waarnemingen: {months}", "Paling sering terlihat: {months}", "Flest observationer: {months}", "Flest observasjoner: {months}"]],
    ["Recorded all year, most in {months}", ["全年都有记录，{months}最多", "Registrado todo el año, sobre todo en {months}", "Das ganze Jahr erfasst, am häufigsten im {months}", "Observé toute l’année, surtout en {months}", "一年を通して記録あり、最多は{months}", "Registado todo o ano, sobretudo em {months}", "Registrato tutto l’anno, soprattutto a {months}", "Отмечается круглый год, чаще всего: {months}", "연중 기록, {months}에 가장 많음", "Het hele jaar gemeld, het meest in {months}", "Tercatat sepanjang tahun, paling sering pada {months}", "Registrerat hela året, mest i {months}", "Registrert hele året, mest i {months}"]],
    ["Recorded in: {months}", ["有记录的月份：{months}", "Registrado en: {months}", "Erfasst in: {months}", "Observé en : {months}", "記録がある月：{months}", "Registado em: {months}", "Registrato in: {months}", "Есть записи: {months}", "기록이 있는 달: {months}", "Gemeld in: {months}", "Tercatat pada: {months}", "Registrerat i: {months}", "Registrert i: {months}"]],
    ["No records", ["无记录", "Sin registros", "Keine Einträge", "Aucun relevé", "記録なし", "Sem registos", "Nessun dato", "Нет записей", "기록 없음", "Geen meldingen", "Tidak ada catatan", "Inga uppgifter", "Ingen oppføringer"]],
    ["Recorded", ["有记录", "Con registros", "Erfasst", "Observé", "記録あり", "Com registos", "Registrato", "Есть записи", "기록 있음", "Gemeld", "Tercatat", "Registrerat", "Registrert"]],
    ["Most sightings", ["目击最多", "Más avistamientos", "Meiste Sichtungen", "Plus d’observations", "目撃が最多", "Mais avistamentos", "Più avvistamenti", "Чаще всего", "가장 많이 관찰", "Meeste waarnemingen", "Paling sering terlihat", "Flest observationer", "Flest observasjoner"]],
    ["Sighted in most months", ["大多数月份都有目击", "Avistado en la mayoría de los meses", "In den meisten Monaten gesichtet", "Observé la plupart des mois", "ほとんどの月で目撃", "Avistado na maioria dos meses", "Avvistato nella maggior parte dei mesi", "Встречается в большинстве месяцев", "대부분의 달에 관찰", "In de meeste maanden gezien", "Terlihat hampir setiap bulan", "Sett under de flesta månader", "Sett i de fleste måneder"]],
    ["Days with a sighting, by month: {months}", ["按月统计的目击天数：{months}", "Días con avistamiento por mes: {months}", "Tage mit Sichtung nach Monat: {months}", "Jours avec observation, par mois : {months}", "月別の目撃日数：{months}", "Dias com avistamento, por mês: {months}", "Giorni con avvistamenti, per mese: {months}", "Дни с наблюдениями по месяцам: {months}", "월별 관찰 일수: {months}", "Dagen met een waarneming, per maand: {months}", "Hari dengan pengamatan, per bulan: {months}", "Dagar med observation per månad: {months}", "Dager med observasjon per måned: {months}"]],
    ["Occurrence records from", ["目击记录来自", "Registros de presencia de", "Fundmeldungen von", "Données d’occurrence de", "出現記録の出典：", "Registos de ocorrência de", "Dati di presenza da", "Данные о находках:", "출현 기록 출처:", "Waarnemingsgegevens van", "Catatan kemunculan dari", "Fynddata från", "Funndata fra"]],
    [", downloaded {date}: days with at least one sighting since {year} within {km} km of this site. Busier months partly reflect when more divers visit. Only species with a DiveAtlas guide are shown; each guide lists its sources and licences.", ["，下载于{date}：统计自{year}年以来、距本潜点{km}公里内至少有一次目击的天数。目击较多的月份也部分反映了潜水员较多的时段。仅显示有DiveAtlas物种指南的物种，各指南列出了数据来源与许可。", ", descargados el {date}: días con al menos un avistamiento desde {year} a menos de {km} km de este sitio de buceo. Los meses con más avistamientos reflejan en parte cuándo hay más buceadores. Solo se muestran especies con guía de DiveAtlas; cada guía indica sus fuentes y licencias.", ", abgerufen am {date}: Tage mit mindestens einer Sichtung seit {year} im Umkreis von {km} km um diesen Tauchplatz. Monate mit mehr Sichtungen spiegeln teils wider, wann mehr Taucher vor Ort sind. Gezeigt werden nur Arten mit einem DiveAtlas-Artenporträt; jedes nennt seine Quellen und Lizenzen.", ", téléchargées le {date} : jours avec au moins une observation depuis {year} à moins de {km} km de ce site de plongée. Les mois les plus riches reflètent en partie la fréquentation des plongeurs. Seules les espèces dotées d’un guide DiveAtlas sont affichées ; chaque guide cite ses sources et licences.", "（{date}取得）。{year}年以降、このダイビングスポットから{km}km以内で1回以上目撃された日数です。目撃の多い月はダイバーの多い時期も一部反映しています。DiveAtlasの種ガイドがある生き物のみを表示し、各ガイドに出典とライセンスを記載しています。", ", descarregados em {date}: dias com pelo menos um avistamento desde {year} a menos de {km} km deste local de mergulho. Os meses com mais avistamentos refletem em parte quando há mais mergulhadores. Só aparecem espécies com guia DiveAtlas; cada guia indica as fontes e licenças.", ", scaricati il {date}: giorni con almeno un avvistamento dal {year} entro {km} km da questo sito di immersione. I mesi con più avvistamenti riflettono in parte quando ci sono più subacquei. Sono mostrate solo le specie con una guida DiveAtlas; ogni guida indica fonti e licenze.", ", загружено {date}: дни хотя бы с одним наблюдением с {year} г. в пределах {km} км от этого места погружения. Месяцы с большим числом наблюдений отчасти отражают время, когда здесь больше дайверов. Показаны только виды с путеводителем DiveAtlas; в каждом указаны источники и лицензии.", " · {date} 다운로드. {year}년 이후 이 다이빙 포인트 {km}km 이내에서 한 번 이상 관찰된 날의 수입니다. 관찰이 많은 달은 다이버가 많은 시기도 일부 반영합니다. DiveAtlas 종 가이드가 있는 생물만 표시하며, 각 가이드에 출처와 라이선스가 있습니다.", ", gedownload op {date}: dagen met minstens één waarneming sinds {year} binnen {km} km van deze duikplek. Maanden met meer waarnemingen weerspiegelen deels wanneer er meer duikers zijn. Alleen soorten met een DiveAtlas-gids worden getoond; elke gids noemt zijn bronnen en licenties.", ", diunduh {date}: hari dengan setidaknya satu pengamatan sejak {year} dalam radius {km} km dari lokasi selam ini. Bulan dengan lebih banyak pengamatan sebagian mencerminkan saat penyelam lebih banyak. Hanya spesies dengan panduan DiveAtlas yang ditampilkan; setiap panduan mencantumkan sumber dan lisensinya.", ", hämtade {date}: dagar med minst en observation sedan {year} inom {km} km från den här dykplatsen. Månader med fler observationer speglar delvis när fler dykare är på plats. Endast arter med en DiveAtlas-guide visas; varje guide anger sina källor och licenser.", ", hentet {date}: dager med minst én observasjon siden {year} innen {km} km fra dette dykkestedet. Måneder med flere observasjoner gjenspeiler delvis når flere dykkere er der. Bare arter med en DiveAtlas-guide vises; hver guide oppgir kilder og lisenser."]]
    ,["More species", ["更多物种", "Más especies", "Weitere Arten", "Plus d’espèces", "その他の生き物", "Mais espécies", "Altre specie", "Другие виды", "더 많은 생물", "Meer soorten", "Spesies lainnya", "Fler arter", "Flere arter"]],
    ["Sources and photo credits", ["来源与图片署名", "Fuentes y créditos de las fotos", "Quellen und Bildnachweise", "Sources et crédits photo", "出典と写真クレジット", "Fontes e créditos das fotos", "Fonti e crediti fotografici", "Источники и авторы фото", "출처 및 사진 저작권", "Bronnen en fotocredits", "Sumber dan kredit foto", "Källor och bildkrediter", "Kilder og fotokreditering"]]
  ];

  const translations = new Map(rows.map(([source, values]) => [source,
    Object.fromEntries(languages.map((language, index) => [language, values[index]]))]));
  const reverseTranslations = new Map(languages.map(language => [language, new Map()]));
  for (const [source, values] of translations) {
    for (const [language, translated] of Object.entries(values)) {
      if (!reverseTranslations.get(language).has(translated)) reverseTranslations.get(language).set(translated, source);
    }
  }

  const textSources = new WeakMap();
  const attributeSources = new WeakMap();
  const translatedAttributes = ['aria-label', 'title', 'placeholder'];
  const textIgnoreSelector = '[data-i18n-ignore], [data-seo-site-name], [data-seo-summary], .location-hierarchy, .site-recommendations__name, .site-recommendations__location, .source-list a, .site-photo figcaption';
  let currentLanguage = 'en';

  try {
    const saved = localStorage.getItem('global-coral-map-lang');
    if (saved === 'zh-TW' || languages.includes(saved)) currentLanguage = saved;
  } catch (_) {}
  // /<lang>/dive-sites/ pages are served in their language; a saved preference must not undo that.
  const pageLanguage = document.documentElement.dataset.pageLanguage;
  if (languages.includes(pageLanguage) && !(pageLanguage === 'zh' && currentLanguage === 'zh-TW')) currentLanguage = pageLanguage;
  document.documentElement.lang = currentLanguage;

  function languageKey(language) {
    return language === 'zh-TW' ? 'zh' : languages.includes(language) ? language : 'en';
  }

  function sourceText(value, language = currentLanguage) {
    const trimmed = value.trim();
    if (!trimmed) return value;
    const source = reverseTranslations.get(languageKey(language))?.get(trimmed);
    if (!source) return value;
    const start = value.indexOf(trimmed);
    return `${value.slice(0, start)}${source}${value.slice(start + trimmed.length)}`;
  }

  function translate(value, language = currentLanguage) {
    const trimmed = value.trim();
    if (!trimmed) return value;
    const key = languageKey(language);
    const direct = translations.get(trimmed)?.[key];
    const translated = direct || translations.get(trimmed.toLocaleLowerCase())?.[key];
    if (!translated) {
      if (!trimmed.includes(' · ')) return value;
      const parts = trimmed.split(' · ');
      const localizedParts = parts.map(part => translate(part, language));
      if (localizedParts.every((part, index) => part === parts[index])) return value;
      const start = value.indexOf(trimmed);
      return `${value.slice(0, start)}${localizedParts.join(' · ')}${value.slice(start + trimmed.length)}`;
    }
    const startsUppercase = trimmed[0] !== trimmed[0].toLocaleLowerCase();
    const finalText = !direct && startsUppercase
      ? `${translated[0].toLocaleUpperCase()}${translated.slice(1)}`
      : translated;
    const start = value.indexOf(trimmed);
    return `${value.slice(0, start)}${finalText}${value.slice(start + trimmed.length)}`;
  }

  function visitText(node) {
    if (node.parentElement?.closest(textIgnoreSelector)) return;
    if (!textSources.has(node)) textSources.set(node, sourceText(node.data));
    const next = translate(textSources.get(node));
    if (node.data !== next) node.data = next;
  }

  function visitAttributes(element) {
    if (element.closest?.('[data-i18n-ignore]')) return;
    for (const name of translatedAttributes) {
      if (!element.hasAttribute(name)) continue;
      let sources = attributeSources.get(element);
      if (!sources) {
        sources = new Map();
        attributeSources.set(element, sources);
      }
      if (!sources.has(name)) sources.set(name, sourceText(element.getAttribute(name)));
      const next = translate(sources.get(name));
      if (element.getAttribute(name) !== next) element.setAttribute(name, next);
    }
  }

  function visit(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      visitText(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE) visitAttributes(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) visitText(walker.currentNode);
    root.querySelectorAll?.('*').forEach(visitAttributes);
  }

  function updatePageTitle() {
    if (!document.body.classList.contains('shared-site-detail-layout')) return;
    const siteName = document.querySelector('[data-seo-site-name]');
    if (siteName) {
      document.title = `${siteName.textContent.trim()} | ${translate('Dive Site')} | DiveAtlas`;
      return;
    }
    const heading = document.querySelector('#detailStatus h1');
    if (heading) document.title = `${heading.textContent.trim()} | DiveAtlas`;
  }

  // "DiveAtlas Rating by month" (tools/detail_page_extras.py) is written in
  // English at build time. Its words are rendered here in the page language:
  // month names from Intl, labels and copy from the rows above, and the
  // summary rebuilt from the facts the section carries.
  const SEASON_CARD_LABELS = { challenging:'Not ideal', fair:'Okay', good:'Good', excellent:'Great' };
  const SEASON_BEST = 'By DiveAtlas Rating, the best months to dive here are {best} (up to {peak}/100, {peakLabel}). Lowest rated: {worst} ({low}/100, {lowLabel}).';
  const SEASON_FLAT = 'By DiveAtlas Rating, conditions here rate about the same all year: {low}–{peak}/100 ({peakLabel}).';
  function seasonLocale() {
    return currentLanguage === 'no' ? 'nb' : currentLanguage;
  }
  function seasonMonth(month, style) {
    try {
      return new Intl.DateTimeFormat(seasonLocale(), { month:style, timeZone:'UTC' }).format(new Date(Date.UTC(2020, month - 1, 1)));
    } catch (_) {
      return new Intl.DateTimeFormat('en', { month:style, timeZone:'UTC' }).format(new Date(Date.UTC(2020, month - 1, 1)));
    }
  }
  function seasonRanges(months) {
    const chosen = [...new Set(months)].sort((a, b) => a - b);
    if (chosen.length === 12) return translate('all year');
    const runs = [];
    for (const month of chosen) {
      if (runs.length && month === runs[runs.length - 1].at(-1) + 1) runs[runs.length - 1].push(month);
      else runs.push([month]);
    }
    if (runs.length > 1 && runs[0][0] === 1 && runs.at(-1).at(-1) === 12) runs[0] = [...runs.pop(), ...runs[0]];
    const names = runs.map(run => run.length === 1 ? seasonMonth(run[0], 'long')
      : `${seasonMonth(run[0], 'long')}–${seasonMonth(run.at(-1), 'long')}`);
    try { return new Intl.ListFormat(seasonLocale(), { type:'conjunction' }).format(names); } catch (_) { return names.join(', '); }
  }
  function renderSeason() {
    const section = document.querySelector('.season-section');
    if (!section) return;
    section.setAttribute('data-i18n-ignore', '');
    const data = section.dataset;
    const heading = section.querySelector('#season-heading');
    if (heading) heading.textContent = translate('DiveAtlas Rating by month');
    const list = section.querySelector('.season-months');
    list?.setAttribute('aria-label', translate('DiveAtlas rating by month, out of 100'));
    section.querySelectorAll('.season-month').forEach((cell, index) => {
      const band = [...cell.classList].find(name => name.startsWith('season-month--'))?.slice(14);
      const label = band === 'none' ? translate('No rating') : translate(SEASON_CARD_LABELS[band] || '');
      const score = cell.querySelector('.season-month__score')?.textContent.trim();
      const abbr = cell.querySelector('.season-month__name abbr');
      if (abbr) {
        abbr.textContent = seasonMonth(index + 1, 'short');
        abbr.title = seasonMonth(index + 1, 'long');
      }
      const labelNode = cell.querySelector('.season-month__label');
      if (labelNode) labelNode.textContent = label;
      cell.title = `${seasonMonth(index + 1, 'long')} · ${score === '–' ? label : `${score}/100 · ${label}`}`;
    });
    const summary = section.querySelector('.season-summary');
    const peak = Number(data.seasonPeak), low = Number(data.seasonLow);
    if (summary && Number.isFinite(peak) && Number.isFinite(low)) {
      const months = value => String(value || '').split(',').map(Number).filter(month => month >= 1 && month <= 12);
      const escapeText = value => String(value).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
      const values = {
        peak, low,
        peakLabel: escapeText(translate(SEASON_CARD_LABELS[data.seasonPeakLabel] || '')),
        lowLabel: escapeText(translate(SEASON_CARD_LABELS[data.seasonLowLabel] || '')),
        best: `<strong>${escapeText(seasonRanges(months(data.seasonBest)))}</strong>`,
        worst: escapeText(seasonRanges(months(data.seasonWorst))),
      };
      const template = translate(data.seasonFlat === '1' ? SEASON_FLAT : SEASON_BEST);
      summary.innerHTML = template.replace(/\{(\w+)\}/g, (match, key) => key in values ? values[key] : match);
    }
    const note = section.querySelector('.season-note');
    if (note) {
      if (!note.dataset.source) note.dataset.source = note.textContent.trim();
      note.textContent = translate(note.dataset.source);
    }
  }

  // "Marine life recorded nearby" (tools/detail_page_extras.py, js/site-species.js)
  // is written in English; its counts, months and source note are worded here.
  const monthList = value => String(value || '').split(',').map(Number).filter(month => month >= 1 && month <= 12);
  function renderSiteSpecies() {
    const section = document.querySelector('.site-species');
    if (!section) return;
    section.setAttribute('data-i18n-ignore', '');
    const fill = (text, values) => text.replace(/\{(\w+)\}/g, (match, key) => key in values ? values[key] : match);
    const heading = section.querySelector('#site-species-heading');
    if (heading) heading.textContent = translate('Marine life recorded nearby');
    const note = section.querySelector('.site-species-note');
    if (note) {
      if (!note.dataset.source) note.dataset.source = note.textContent.trim();
      note.textContent = translate(note.dataset.source);
    }
    section.querySelectorAll('.site-species-item').forEach(item => {
      const days = item.querySelector('.site-species-item__days');
      if (days) days.textContent = fill(translate('Sighted on {count} days'), { count: Number(days.dataset.count).toLocaleString(languageKey(currentLanguage)) });
      const season = item.querySelector('.site-species-item__season');
      if (season?.dataset.siteSpeciesPeak) {
        const template = season.hasAttribute('data-site-species-all-year')
          ? 'Recorded all year, most in {months}' : 'Most sightings: {months}';
        season.textContent = fill(translate(template), { months: seasonRanges(monthList(season.dataset.siteSpeciesPeak)) });
      } else if (season) {
        season.textContent = translate('Sighted in most months');
      }
    });
    section.querySelectorAll('.site-species-months').forEach(strip => {
      const recorded = monthList(strip.dataset.siteSpeciesMonths);
      const busiest = monthList(strip.dataset.siteSpeciesBusiest);
      const parts = [fill(translate('Recorded in: {months}'), { months: seasonRanges(recorded) })];
      if (busiest.length) parts.push(fill(translate('Most sightings: {months}'), { months: seasonRanges(busiest) }));
      strip.setAttribute('aria-label', parts.join(['zh', 'ja'].includes(languageKey(currentLanguage)) ? '。' : '. '));
      // Chinese, Japanese and Korean month names are numbers with a suffix; the numbers alone fit.
      const numbered = ['zh', 'ja', 'ko'].includes(languageKey(currentLanguage));
      strip.toggleAttribute('data-numbered', numbered);
      strip.querySelectorAll('b').forEach((cell, index) => {
        cell.textContent = numbered ? String(index + 1) : seasonMonth(index + 1, 'narrow');
      });
    });
    section.querySelectorAll('.site-species-legend [data-state] > span').forEach(node => {
      const label = { none: 'No records', recorded: 'Recorded', busiest: 'Most sightings' }[node.parentElement.dataset.state];
      node.textContent = translate(label);
    });
    for (const [selector, label] of [['.site-species-more > summary', 'More species']]) {
      const summary = section.querySelector(selector);
      if (summary) summary.textContent = translate(label);
    }
    const source = section.querySelector('.site-species-source');
    const intro = source?.querySelector('.site-species-source__intro');
    const tail = source?.querySelector('.site-species-source__tail');
    if (intro && tail) {
      const { siteSpeciesDate: date, siteSpeciesYear: year, siteSpeciesKm: km } = section.dataset;
      let formatted = date;
      try { formatted = new Intl.DateTimeFormat(seasonLocale(), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)); } catch (_) {}
      if (!tail.dataset.template) {
        tail.dataset.template = tail.textContent.replace(/^, downloaded [^:]*:/, ', downloaded {date}:')
          .replace(`since ${year} within ${km} km`, 'since {year} within {km} km');
      }
      if (!intro.dataset.source) intro.dataset.source = intro.textContent.trim();
      intro.textContent = translate(intro.dataset.source);
      tail.textContent = fill(translate(tail.dataset.template), { date: formatted, year, km });
    }
  }

  function setLanguage(language) {
    currentLanguage = language || document.documentElement.lang || 'en';
    visit(document);
    renderSeason();
    renderSiteSpecies();
    updatePageTitle();
  }

  visit(document);
  renderSeason();
  renderSiteSpecies();
  const observer = new MutationObserver(records => {
    const added = [];
    const changedAttributes = new Set();
    for (const record of records) {
      if (record.type === 'childList') added.push(...record.addedNodes);
      else if (record.type === 'attributes') changedAttributes.add(record.target);
    }
    added.forEach(visit);
    changedAttributes.forEach(element => {
      const sources = attributeSources.get(element);
      if (sources) {
        for (const name of translatedAttributes) {
          if (!element.hasAttribute(name)) { sources.delete(name); continue; }
          const current = element.getAttribute(name);
          if (sources.has(name) && current !== translate(sources.get(name))) {
            sources.set(name, sourceText(current));
          }
        }
      }
      visitAttributes(element);
    });
  });
  observer.observe(document.documentElement, {
    childList:true, subtree:true, attributes:true, attributeFilter:translatedAttributes
  });
  window.addEventListener('diveatlas:language-change', event => setLanguage(event.detail?.language));

  window.DiveAtlasSiteDetailI18n = Object.freeze({ translate, setLanguage, renderSiteSpecies });
})();
