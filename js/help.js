// Hilfe & FAQ: Fragen zum Aufklappen mit Suchfeld, dazu ein Feedback-Text zum Kopieren (zum Verschicken als Nachricht).
// Bewusst ohne Telefonnummer oder E-Mail im Code – der Text wird nur kopiert bzw. über „Teilen“ weitergegeben.
window.DA = window.DA || {};

DA.help = (function () {
  const VERSION = '2026-12-04';

  const FAQ = [
    ['Loslegen', 'Wie bekomme ich mein Deck in die App?',
      `<p>In <b>Moxfield</b>: Deck öffnen → <b>Export</b> → Text kopieren. In <b>ManaBox</b>: Deck öffnen → Teilen/Exportieren als Text.
       Dann unter <b>Analyse</b> in das Feld „Deckliste“ einfügen und <b>Deck laden</b> drücken. Nach ein paar Sekunden steht die Analyse da.</p>
       <p>Steht der Commander nicht unter „Commander“, erkennt die App ihn meist trotzdem – sonst oben im Feld „Commander“ auswählen.</p>`],
    ['Loslegen', 'Warum wird eine Karte „nicht gefunden“?',
      `<p>Meist ein Tippfehler, ein Name in einer anderen Sprache oder eine Karte, die es nicht bei Scryfall gibt (z. B. Proxys mit Fantasienamen).
       Die App versucht es zuerst mit der genauen Version, dann mit dem Namen, dann mit einer unscharfen Suche. Bitte englische Kartennamen verwenden.</p>`],
    ['Loslegen', 'Wie speichere ich ein Deck?',
      `<p>Nach dem Laden oben bei <b>Deckname</b> einen Namen eintragen und <b>Speichern</b> drücken. Gespeicherte Decks findest du unter
       Analyse → „Gespeicherte Decks“ – mit <b>Laden</b>, <b>Bearbeiten</b>, <b>Im Café spielen</b>, <b>Exportieren</b> (als Textdatei) und <b>Löschen</b>.</p>`],
    ['Deck ändern & spielen', 'Kann ich ein Deck direkt hier ändern?',
      `<p>Ja, bei <b>gespeicherten</b> Decks – bewusst einfach, ohne Kartensuche (zum richtigen Deckbauen ist Moxfield besser):</p>
       <ul><li><b>Liste bearbeiten</b> (unter dem Decknamen oder bei „Gespeicherte Decks“ → <b>Bearbeiten</b>): die Liste als Text ändern, speichern – danach wird neu analysiert.</li>
       <li><b>Tauschen</b> bei einer Budget-Alternative: teure Karte raus, Alternative rein.</li>
       <li><b>Ins Deck</b> bei einem Synergie-Vorschlag: Du wählst, welche Karte dafür rausgeht, damit es 100 bleiben – oder fügst sie bewusst ohne Austausch hinzu.</li></ul>
       <p><b>Wichtig:</b> Änderungen gelten <b>nur in der Bakery</b>. Deine Liste in Moxfield ändert sich nicht – die beiden Fassungen können auseinanderlaufen.
       Zum Nachziehen im Bearbeiten-Fenster <b>Liste kopieren</b> und in Moxfield über „Bulk Edit“ einfügen. Baust du in Moxfield weiter, die neue Liste
       hier einfügen und unter demselben Namen speichern – das ersetzt die Bakery-Fassung.</p>`],
    ['Deck ändern & spielen', 'Was macht „Im Café spielen“?',
      `<p>Öffnet das <b>EDH Café</b> – einen virtuellen Spieltisch für Commander – in einem neuen Tab, mit diesem Deck schon ausgewählt.
       Dort kannst du es allein ausprobieren oder einen Raum für Freunde eröffnen. Den Knopf gibt es bei gespeicherten Decks.</p>
       <p>Das Café läuft <b>nur am PC/Laptop</b> (Maus und großer Bildschirm) – am Handy steht statt des Knopfs ein Hinweis.
       Es findet das Deck nur, wenn es in der <b>Online-Fassung</b> der Bakery im <b>selben Browser</b> gespeichert ist.</p>`],

    ['Ergebnisse verstehen', 'Was bedeuten Kernkarte, Staple, Synergiekarte, Geheimtipp und „Passt kaum“?',
      `<p>Die Etiketten zeigen, welche Rolle eine Karte bei <b>diesem</b> Commander spielt – laut EDHREC (sehr viele echte Decks):</p>
       <ul><li><b>Kernkarte</b>: in mind. 40 % der Decks und deutlich häufiger als anderswo – gehört zur Strategie.</li>
       <li><b>Staple</b>: in mind. 40 % der Decks, aber überall beliebt. Auch allgemein sehr starke Karten (Top 300 oder Game Changer) heißen Staple.</li>
       <li><b>Synergiekarte</b>: in 15–40 % der Decks und passt besonders zum Commander.</li>
       <li><b>Solide</b>: in 15–40 % der Decks, ohne besonderen Bezug.</li>
       <li><b>Geheimtipp</b>: selten gespielt, passt aber besonders – oft eine Nebenstrategie.</li>
       <li><b>Passt kaum</b>: weder beliebt noch zugeschnitten – Streich-Kandidat, außer sie ist bewusst gewählt.</li></ul>
       <p>„Nicht unter den meistgespielten“ heißt: Die Karte ist nicht unter den rund 300 häufigsten Karten für diesen Commander – bewusste Eigenheit oder ein Platz, den man besser nutzen kann.</p>
       <p><b>Tipp zum Umbauen:</b> bei „Passt kaum“ anfangen und pro Streichung eine Karte derselben Art ergänzen – zuerst Kernkarten, dann Geheimtipps,
       die zum Plan des Decks passen. Staples nur gegen Kernkarten tauschen.</p>`],
    ['Ergebnisse verstehen', 'Was heißen „58 %“ und „Syn. +43 %“?',
      `<p><b>58 %</b>: Die Karte steckt in 58 % der EDHREC-Decks mit diesem Commander.<br>
       <b>Syn. +43 %</b>: Sie wird bei diesem Commander 43 Prozentpunkte häufiger gespielt als in anderen Decks mit denselben Farben. Hohe Synergie = passt besonders zu ihm; negative Werte = allgemein beliebte Karte, die hier seltener läuft.</p>`],
    ['Ergebnisse verstehen', 'Wie wird das Bracket (Powerlevel) berechnet?',
      `<p>Nach dem offiziellen Bracket-System von 1 (Exhibition) bis 5 (cEDH). Die App zählt <b>Game Changer</b> (offizielle Liste),
       <b>Massen-Landzerstörung</b>, <b>Extrazüge</b>, <b>Tutoren</b>, <b>schnelles Mana</b> und erkannte <b>Kombos</b>.
       Beispiele: keine Game Changer → bis Bracket 2; 1–3 Game Changer → 3; mehr als 3 → 4.</p>
       <p>Es ist eine <b>Schätzung</b> – wie stark ein Deck wirklich spielt, hängt auch vom Zusammenspiel ab. Entscheidend bleibt das Gespräch vor dem Spiel.</p>`],
    ['Ergebnisse verstehen', 'Warum wird eine Karte als Ramp oder Removal gezählt – oder nicht?',
      `<p>Die Statistik erkennt Funktionen am <b>Kartentext</b> (z. B. „Add {G}“ = Ramp, „destroy target creature“ = Removal).
       Ungewöhnlich formulierte Karten können danebenliegen. Ein Klick auf eine Zeile in der Statistik zeigt, welche Karten gezählt wurden.
       Fällt dir eine falsche Einordnung auf, gib gern Feedback (unten).</p>`],
    ['Ergebnisse verstehen', 'Warum fehlt eine Kombo, die ich kenne?',
      `<p>Die App gleicht das Deck mit den <b>beliebtesten Kombos</b> für den Commander und seine Farben ab (von EDHREC).
       Seltene Kombos können fehlen.</p>`],
    ['Ergebnisse verstehen', 'Woher kommen die Preise?',
      `<p>Von <b>Cardmarket</b> (Trendpreis in Euro), über Scryfall – und zwar für <b>genau die Version</b>, die in der Deckliste steht, inklusive Foil (*F*) und Etched (*E*).
       Ohne Versionsangabe gilt die Standardversion. Die Preise unterscheiden nicht nach Sprache; ein Klick auf eine Karte führt zu Cardmarket.</p>`],
    ['Ergebnisse verstehen', 'Warum schlägt Budget manche Karten nicht vor?',
      `<p>Alternativen müssen dieselbe Aufgabe erfüllen, höchstens ⅓ kosten und zum Deck passen. Karten, die z. B. einen Kreaturentyp, Ausrüstungen
       oder Spielsteine brauchen, die das Deck kaum hat, werden ausgeblendet („Ausgeblendet: … (braucht …)“).</p>`],

    ['Sammlung', 'Wie importiere ich meine Sammlung?',
      `<p><b>Moxfield</b>: Collection → Export → als CSV herunterladen. <b>ManaBox</b>: Sammlung → Export als CSV.
       Dann unter <b>Sammlung</b> → „Sammlung importieren …“ die Datei wählen – das Format wird automatisch erkannt. Ein neuer Import ersetzt die bisherige Sammlung.</p>
       <p>Ist eine Sammlung importiert, zeigt die Analyse ${DA.icon('circle-check-big', 'own')} bei Karten, die du hast, und „Noch zu kaufen“ beim Deckwert.</p>`],
    ['Sammlung', 'Wie findet der Commander-Finder passende Commander?',
      `<p>Er schaut bei EDHREC nach, in welchen Commander-Decks deine besonderen Karten oft gespielt werden, und vergleicht die häufigsten Treffer
       (plus deine eigenen legendären Kreaturen) mit deiner ganzen Sammlung. <b>Passung</b> = wie viel der wichtigsten Karten dieses Commanders du schon besitzt.</p>`],
    ['Sammlung', 'Was ist der Unterschied zwischen „Mit Verbesserungen“ und „Nur meine Sammlung“?',
      `<p><b>Nur meine Sammlung</b>: Der Entwurf nutzt ausschließlich Karten, die du hast.<br>
       <b>Mit Verbesserungen</b>: Lücken werden mit den wichtigsten fehlenden Karten gefüllt, und eigene „Passt kaum“-Karten durch bessere ersetzt („statt …“) – mit Preis.
       In beiden Fällen achtet der Entwurf auf genug Ramp, Kartenziehen und Interaktion. Mit dem <b>Bracket</b> wählst du, nach welchen Decks er sich richtet.</p>`],
    ['Sammlung', 'Warum zählen doppelte Karten und Standardländer nicht?',
      `<p>Im Commander-Deck darf jede Karte nur einmal vorkommen – Duplikate bringen also nichts. Gezählt wird die wertvollste Version.
       Standardländer hat ohnehin jeder; der Entwurf ergänzt sie automatisch.</p>`],

    ['Geräte & Daten', 'Warum sind meine Decks am Handy (oder in der Datei) nicht da?',
      `<p>Decks und Sammlung werden <b>im jeweiligen Browser</b> gespeichert – pro Gerät, Browser und Adresse getrennt. Handy und PC haben also jeweils eigene Daten.</p>`],
    ['Geräte & Daten', 'Wie übertrage ich Decks und Sammlung auf ein anderes Gerät?',
      `<p>Über <b>${DA.icon('arrow-right-left')} Übertragen &amp; Sichern</b> (oben rechts oder auf der Startseite): <b>Link erzeugen</b>, an dich selbst schicken (als Nachricht oder Mail) und auf dem
       anderen Gerät öffnen – oder <b>Als Datei speichern</b> und dort einlesen. Öffnet die Nachrichten-App den Link in einem eigenen Fenster, besser „In Safari/Chrome öffnen“ wählen.</p>`],
    ['Geräte & Daten', 'Wo werden meine Daten gespeichert – sieht sie jemand?',
      `<p>Nur in deinem Browser. Es gibt keinen eigenen Server und kein Konto. Für Kartendaten fragt die App bei <b>Scryfall</b>, <b>EDHREC</b> und
       ggf. <b>Commander Spellbook</b> nach – diese Dienste sehen, welche Karten abgefragt werden, sonst nichts.</p>`],

    ['Sonstiges', 'Kann ich auf eine helle Darstellung umstellen?',
      `<p>Ja. EDH Bakery startet dunkel. Ganz unten auf der Seite bei <b>Darstellung</b> kannst du zwischen <b>Dunkel</b> und <b>Hell</b> wechseln – die Wahl merkt sich der Browser.</p>`],
    ['Sonstiges', 'Ist die App kostenlos? Brauche ich ein Konto?',
      `<p>Ja, kostenlos – und ohne Konto. EDH Bakery ist ein inoffizielles Fan-Projekt und nicht mit Wizards of the Coast verbunden.</p>`],
    ['Sonstiges', 'Wie gebe ich Feedback oder melde einen Fehler?',
      `<p>Über <b>Feedback geben</b> (${DA.icon('message-circle-text')} oben rechts oder Link auf der Startseite): kurz beschreiben, was dir aufgefallen ist, <b>Text kopieren</b>
       (oder am Handy <b>Teilen …</b>) und als Nachricht an den Entwickler schicken. Infos zum geladenen Deck und Gerät werden automatisch angehängt,
       auf Wunsch auch die ganze Deckliste.</p>
       <p>Geht es um <b>eine bestimmte Karte</b>: Karte antippen und in den Details <b>„${DA.icon('message-circle-text')} Problem mit dieser Karte melden“</b> wählen –
       dann wird gleich mitgeschickt, wo die Karte stand und wie die App sie eingeordnet hat.</p>
       <p><button type="button" class="small" data-feedback>Feedback geben</button></p>`],
  ];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  function render() {
    const topics = [...new Set(FAQ.map((f) => f[0]))];
    $('#helpBody').innerHTML = `
      <h3>Hilfe &amp; FAQ</h3>
      <input type="search" id="helpSearch" placeholder="Frage suchen, z. B. Foil, Bracket, Handy …" autocomplete="off">
      <div id="helpList">${topics.map((t) => `
        <section class="help-topic" data-topic="${esc(t)}">
          <h4>${esc(t)}</h4>
          ${FAQ.map((f, i) => f[0] === t ? `<details class="help-q" data-i="${i}"><summary>${esc(f[1])}</summary><div class="help-a">${f[2]}</div></details>` : '').join('')}
        </section>`).join('')}
        <p class="hint" id="helpNone" hidden>Keine passende Frage gefunden – <a href="#" data-feedback>schreib uns gern dein Feedback</a>.</p>
      </div>
      <p class="help-more">Frage nicht dabei oder etwas aufgefallen? <button type="button" class="small" data-feedback>Feedback geben</button></p>`;
  }

  function renderFeedback() {
    $('#feedbackBody').innerHTML = `
      <h3>Feedback geben</h3>
      <p class="hint">Was ist dir aufgefallen – ein Fehler, eine seltsame Empfehlung, ein Wunsch? Kurz beschreiben, Text kopieren und als Nachricht an den Entwickler schicken. Am besten mit Kartenname.</p>
      <div id="fbCard" class="fb-card" hidden></div>
      <textarea id="fbText" rows="5" placeholder="z. B. „Bei Glissa schlägt Budget für Bowmasters Plaguecrafter vor, das passt nicht …“"></textarea>
      <label class="small fb-ctx"><input type="checkbox" id="fbCtx" checked> Infos zum geladenen Deck und Gerät anhängen</label>
      <label class="small fb-ctx" id="fbListWrap"><input type="checkbox" id="fbList"> Deckliste mitschicken <span class="hint">(z. B. bei Fragen zu Bracket, Statistik oder Kombos)</span></label>
      <div class="actions">
        <button type="button" class="primary" data-fb="copy">Text kopieren</button>
        ${navigator.share ? '<button type="button" data-fb="share">Teilen …</button>' : ''}
      </div>
      <p class="status" id="fbStatus" role="status" aria-live="polite"></p>`;
  }

  function filter(q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    let shown = 0;
    document.querySelectorAll('#helpList .help-q').forEach((d) => {
      const f = FAQ[Number(d.dataset.i)];
      const hay = norm(f[1] + ' ' + plain(f[2]) + ' ' + f[0]);
      const ok = words.every((w) => hay.includes(w));
      d.hidden = !ok;
      if (ok) shown++;
      d.open = !!words.length && ok && shown <= 3;    // bei Suche die ersten Treffer gleich aufklappen
    });
    document.querySelectorAll('#helpList .help-topic').forEach((s) => { s.hidden = !s.querySelector('.help-q:not([hidden])'); });
    $('#helpNone').hidden = shown > 0;
  }

  function device() {
    const ua = navigator.userAgent;
    const os = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPhone/iPad'
      : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unbekannt';
    // am iPhone melden sich alle Browser als Safari – sie hängen nur ein eigenes Kürzel an (FxiOS, CriOS, EdgiOS …)
    const br = /Edg\/|EdgiOS|EdgA\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
      : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\/|OPiOS/.test(ua) ? 'Opera'
      : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const where = location.protocol === 'file:' ? 'als Datei geöffnet' : location.host;
    return `${os} · ${br} · ${where}`;
  }

  let cardCtx = null;     // Feedback zu einer bestimmten Karte (aus den Kartendetails)

  function feedbackText() {
    const txt = ($('#fbText').value || '').trim();
    const L = ['EDH Bakery – Feedback', '', txt || '(kein Text)'];
    const info = DA.app && DA.app.context ? DA.app.context() : {};
    if (cardCtx) {
      L.push('', '— Karte —');
      for (const [k, v] of cardCtx.lines) if (v) L.push(`${k}: ${v}`);
    }
    if ($('#fbCtx').checked) {
      L.push('', '— Infos —');
      if (info.deck) L.push('Deck: ' + info.deck);
      L.push('Gerät: ' + device(), 'Version: ' + VERSION);
    }
    if (!cardCtx && $('#fbList').checked && info.deckText) L.push('', '— Deckliste —', info.deckText);
    return L.join('\n');
  }

  // Kartenbezug anzeigen bzw. entfernen; „Deckliste mitschicken“ nur beim allgemeinen Feedback mit geladenem Deck
  function updateFeedbackCtx() {
    const box = $('#fbCard');
    box.hidden = !cardCtx;
    box.innerHTML = cardCtx
      ? `<div><b>Betrifft:</b> ${esc(cardCtx.name)}${cardCtx.where ? ` <span class="hint">– ${esc(cardCtx.where)}</span>` : ''}</div>
         <button type="button" class="small ghost" data-fb="nocard" title="Ohne Kartenbezug schreiben" aria-label="Kartenbezug entfernen">${DA.icon('circle-x')}</button>`
      : '';
    const info = DA.app && DA.app.context ? DA.app.context() : {};
    $('#fbListWrap').hidden = !!cardCtx || !info.deckText;
    $('#fbText').placeholder = cardCtx
      ? `Was stimmt bei ${cardCtx.name} nicht? z. B. „ist bei diesem Commander eine Kernkarte, kein ‚Passt kaum‘“`
      : 'z. B. „Bei Glissa schlägt Budget für Bowmasters Plaguecrafter vor, das passt nicht …“';
  }

  function status(msg, kind) {
    const s = $('#fbStatus');
    s.textContent = msg;
    s.className = 'status' + (kind ? ' ' + kind : '');
  }

  async function copyFeedback() {
    if (!($('#fbText').value || '').trim()) { status('Bitte zuerst kurz beschreiben, was dir aufgefallen ist.', 'error'); $('#fbText').focus(); return; }
    const text = feedbackText();
    try { await navigator.clipboard.writeText(text); status('Kopiert – jetzt in eine Nachricht an den Entwickler einfügen und senden. Danke!', 'ok'); }
    catch (e) {
      $('#fbText').value = text; $('#fbText').select();
      status('Kopieren nicht möglich – der Text steht jetzt im Feld, bitte markieren und kopieren.', 'error');
    }
  }

  function shareFeedback() {
    if (!($('#fbText').value || '').trim()) { status('Bitte zuerst kurz beschreiben, was dir aufgefallen ist.', 'error'); $('#fbText').focus(); return; }
    navigator.share({ text: feedbackText() }).then(() => status('Danke für dein Feedback!', 'ok')).catch(() => {});
  }

  // q: optionaler Suchbegriff – dann gleich die passenden Fragen zeigen (z. B. „Etikett“ aus dem Synergie-Bereich)
  function open(q) {
    const dlg = $('#helpDialog');
    if (!$('#helpBody').innerHTML) render();
    $('#helpSearch').value = q || '';
    filter(q || '');
    dlg.showModal();
  }

  // eigener Dialog „Feedback geben“ – der Text bleibt erhalten, bis er kopiert wurde
  // card: { name, where, lines: [[Bezeichnung, Wert], …] } oder leer (allgemeines Feedback)
  function openFeedback(card) {
    if ($('#helpDialog').open) $('#helpDialog').close();
    if (!$('#feedbackBody').innerHTML) renderFeedback();
    else status('', '');
    // neue Karte gewählt: alten Text nicht übernehmen, der gehörte zu etwas anderem
    if ((card ? card.name : '') !== (cardCtx ? cardCtx.name : '')) $('#fbText').value = '';
    cardCtx = card || null;
    updateFeedbackCtx();
    $('#feedbackDialog').showModal();
    setTimeout(() => $('#fbText').focus(), 50);
  }

  function init() {
    for (const id of ['helpDialog', 'feedbackDialog']) {
      const dlg = $('#' + id);
      dlg.querySelector('.dialog-close').addEventListener('click', () => dlg.close());
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
    }
    $('#helpDialog').addEventListener('input', (ev) => { if (ev.target.id === 'helpSearch') filter(ev.target.value); });
    $('#feedbackDialog').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-fb]');
      if (!b) return;
      if (b.dataset.fb === 'copy') copyFeedback();
      else if (b.dataset.fb === 'share') shareFeedback();
      else if (b.dataset.fb === 'nocard') { cardCtx = null; updateFeedbackCtx(); }
    });
    document.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-feedback]')) { ev.preventDefault(); openFeedback(null); return; }
      const h = ev.target.closest('[data-help]');
      if (h) { ev.preventDefault(); open(h.dataset.helpQ || ''); }
    });
  }

  return { init, open, openFeedback, VERSION };
})();
