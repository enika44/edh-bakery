// Oberfläche: Deck laden, Übersicht anzeigen, Decks speichern.
(function () {
  const $ = (s) => document.querySelector(s);
  if (DA.fillIcons) DA.fillIcons();   // Symbole im Seitengerüst einsetzen
  const icon = (n, c) => (DA.icon ? DA.icon(n, c) : '');
  const DECKS_KEY = 'da.decks.v1';
  const LAST_KEY = 'da.last.v1';
  const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'];
  const GROUPS = [
    ['Creature', 'Kreaturen'],
    ['Planeswalker', 'Planeswalker'],
    ['Battle', 'Schlachten'],
    ['Instant', 'Spontanzauber'],
    ['Sorcery', 'Hexereien'],
    ['Artifact', 'Artefakte'],
    ['Enchantment', 'Verzauberungen'],
    ['Land', 'Länder'],
  ];

  const state = {
    text: '',
    rows: [],        // [{ qty, name, section, block, card }]
    notFound: [],
    commander: '',
    partner: '',
    deckName: '',
    deckId: '',         // id des gespeicherten Decks, aus dem die Liste stammt (leer = nicht gespeichert)
    theme: '',         // EDHREC-Thema (leer = alle Decks)
    maxPrice: null,     // Preisgrenze für Ergänzungs-Vorschläge
    edh: null,          // geladene EDHREC-Daten
    edhKey: '',         // für welchen Commander/Thema sie gelten
    edhError: '',
    addCards: new Map(),// Scryfall-Daten der Vorschläge (Name -> Karte)
    synToken: 0,
  };

  // lokal geöffnete Datei auf einem Handy/Tablet (iPadOS meldet sich als Mac mit Touch)
  const MOBILE_FILE = location.protocol === 'file:' &&
    (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  // ---------- Hilfsfunktionen ----------
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignorieren */ } }
  function load(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const eur = (n) => (n == null ? '–' : n.toLocaleString('de-AT', { style: 'currency', currency: 'EUR' }));

  function mana(cost) {
    if (!cost) return '';
    return esc(cost).replace(/\{([^}]+)\}/g, (m, s) =>
      `<img class="ms" src="https://svgs.scryfall.io/card-symbols/${encodeURIComponent(s.replace(/\//g, ''))}.svg" alt="{${s}}" title="{${s}}" loading="lazy">`);
  }

  // Cardmarket-Link von Scryfall ohne Zusatzangaben (referrer, utm_…) – damit sperrte Cardmarket den Aufruf
  function cardmarketUrl(url) {
    try {
      const u = new URL(url);
      for (const k of [...u.searchParams.keys()]) if (k === 'referrer' || k.startsWith('utm_')) u.searchParams.delete(k);
      return u.toString();
    } catch (e) { return url; }
  }

  function edhrecSlug(name) {
    return name.split(' // ')[0].toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/['’,.!?:"]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function setStatus(msg, kind) {
    const el = $('#status');
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function frontType(card) { return card.typeLine.split(' // ')[0]; }

  function canBeCommander(card) {
    const t = frontType(card);
    return (/Legendary/.test(t) && /(Creature|Background)/.test(t)) || /can be your commander/i.test(card.oracle);
  }

  // Welche Art von zweitem Commander erlaubt eine Karte?
  //   Partner · Partner with X · Partner—Variante · Choose a Background / Background · Friends forever · Doctor's companion / Doctor
  function partnerKind(card) {
    const text = card.oracle.replace(/\([^)]*\)/g, ' ');
    const tl = card.typeLine;
    let m;
    if ((m = text.match(/^Partner with ([^\n]+?)\s*$/m))) return { type: 'with', name: m[1].trim(), label: 'Partner' };
    if ((m = text.match(/^Partner[—–-]\s*([^\n]+?)\s*$/m))) return { type: 'variant', name: m[1].trim(), label: 'Partner' };
    if (/^Partner\s*$/m.test(text)) return { type: 'partner', label: 'Partner' };
    if (/\bChoose a Background\b/.test(text)) return { type: 'choose-bg', label: 'Hintergrund' };
    if (/\bBackground\b/.test(tl)) return { type: 'background', label: 'Commander mit „Choose a Background“' };
    if (/^Friends forever\s*$/m.test(text)) return { type: 'friends', label: 'Partner (Friends forever)' };
    if (/\bDoctor's companion\b/.test(text)) return { type: 'companion', label: 'Doctor' };
    if (/Time Lord Doctor/.test(tl)) return { type: 'doctor', label: 'Begleiter (Doctor\'s companion)' };
    return null;
  }

  function partnersFit(a, b) {
    const x = partnerKind(a), y = partnerKind(b);
    if (!x || !y) return false;
    if (x.type === 'with' || y.type === 'with') {
      return (x.type === 'with' && x.name === b.name) || (y.type === 'with' && y.name === a.name);
    }
    if (x.type === 'variant' || y.type === 'variant') return x.type === y.type && x.name === y.name;
    const pair = [x.type, y.type].sort().join('+');
    return ['partner+partner', 'friends+friends', 'background+choose-bg', 'companion+doctor'].includes(pair);
  }

  function groupOf(card) {
    const t = frontType(card);
    if (t.includes('Land')) return 'Land';   // Länder immer unter Länder (z. B. Artefaktländer wie Ancient Den, Dryad Arbor)
    for (const [key] of GROUPS) if (t.includes(key)) return key;
    return 'Other';
  }

  // Manakosten für die Liste: bei mehrteiligen Karten nur die Vorderseite (außer Split-Karten wie Fire // Ice)
  function listCost(c) {
    if (c.faces && c.layout !== 'split') return c.faces[0].manaCost;
    return c.manaCost;
  }

  function groupLabel(key) {
    const g = GROUPS.find((x) => x[0] === key);
    return g ? g[1] : 'Sonstige';
  }

  function isBasic(card) { return /Basic/.test(card.typeLine); }

  // ---------- Sammlung (nur wenn eine importiert ist) ----------
  // Vorhanden = Karte in beliebiger Version. Standardländer gelten immer als vorhanden.
  let ownStamp = null;
  function refreshOwned() {
    const c = DA.collection ? DA.collection.get() : null;
    const stamp = c ? c.importedAt : null;
    if (stamp === ownStamp) return false;
    ownStamp = stamp;
    state.own = c ? new Set(c.entries.map((e) => DA.collection.keyName(e.name))) : null;
    return true;
  }
  const hasCollection = () => !!state.own;
  const isOwned = (card) => !!state.own && (isBasic(card) || state.own.has(DA.collection.keyName(card.name)));
  const ownMark = (card) => (isOwned(card) && !isBasic(card) ?`<span class="own" title="In deiner Sammlung vorhanden">${icon('circle-check-big')}</span>` : '');

  // Preis passend zur Ausführung (Foil/Etched), sonst die nächstbeste vorhandene
  function priceOf(r) {
    const c = r.card;
    if (r.finish === 'etched') return c.eurEtched != null ? c.eurEtched : c.eurFoil != null ? c.eurFoil : c.eur;
    if (r.finish === 'foil') return c.eurFoil != null ? c.eurFoil : c.eur;
    return c.eur != null ? c.eur : c.eurFoil;
  }

  const finishLabel = (f) => (f === 'foil' ? 'Foil' : f === 'etched' ? 'Etched Foil' : '');

  // ---------- Deck laden ----------
  async function analyze(preset) {
    const text = $('#deckInput').value;
    const parsed = DA.parseDeckList(text);
    if (!parsed.entries.length) { setStatus('Keine Karten erkannt. Bitte eine Deckliste einfügen.', 'error'); return; }

    const btn = $('#analyzeBtn');
    btn.disabled = true;
    setStatus('Lade Karten von Scryfall …');
    try {
      const { found, notFound } = await DA.scryfall.resolveEntries(parsed.entries, (done, total) =>
        setStatus(`Lade Karten von Scryfall … ${done}/${total}`));

      // gleiche Druckversion + gleiche Ausführung (Foil/nicht Foil) zusammenfassen
      const byCard = new Map();
      for (const e of parsed.entries) {
        const hit = found.get(e.key);
        if (!hit) continue;
        // unbekannte Versionen nicht mit gefundenen zusammenlegen, damit die Warnung sichtbar bleibt
        const id = hit.card.id + '|' + e.finish + (e.set && !hit.exact ? '|x' : '');
        const prev = byCard.get(id);
        if (prev) { prev.qty += e.qty; prev.lines = prev.lines.concat(e.lines); if (e.section === 'commander') prev.section = 'commander'; }
        else byCard.set(id, { ...e, id, card: hit.card, exact: hit.exact });
      }

      state.text = text;
      state.rows = [...byCard.values()];
      state.notFound = notFound;
      state.deckName = (preset && preset.deckName) || '';
      state.theme = (preset && preset.theme) || '';
      // stammt die Liste aus einem gespeicherten Deck? (nur dann gibt es Café-Knopf, Bearbeiten und Tauschen)
      const pid = (preset && preset.deckId) || '';
      state.deckId = pid && load(DECKS_KEY, []).some((d) => d.id === pid) ? pid : '';

      const names2 = state.rows.map((r) => r.card.name);
      const pc = preset && preset.commander && names2.includes(preset.commander) ? preset.commander : null;
      if (pc) {
        state.commander = pc;
        state.partner = preset.partner && names2.includes(preset.partner) ? preset.partner : '';
      } else {
        const guess = guessCommanders(state.rows, parsed.blocks);
        state.commander = guess[0] || '';
        state.partner = guess[1] || '';
      }

      render();
      remember();
      $('#deckInput').value = '';   // Feld leeren, damit gleich das nächste Deck eingefügt werden kann (Liste steckt in state.text)
      const total = state.rows.reduce((s, r) => s + r.qty, 0);
      setStatus(`${total} Karten geladen.` + (notFound.length ? ` ${notFound.length} nicht gefunden.` : ''), notFound.length ? 'error' : 'ok');
    } catch (err) {
      setStatus(MOBILE_FILE
        ? 'Keine Verbindung zu Scryfall – am Handy blockiert die Datei-Vorschau Internetabfragen. Bitte am PC öffnen.'
        : 'Fehler: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  function guessCommanders(rows, blocks) {
    const sec = rows.filter((r) => r.section === 'commander');
    if (sec.length) return sec.map((r) => r.card.name);
    // MTGO-Format: Commander steht nach einer Leerzeile ganz am Ende
    if (blocks > 1) {
      const last = rows.filter((r) => r.block === blocks - 1);
      if (last.length && last.length <= 2 && last.every((r) => r.qty === 1 && canBeCommander(r.card))) {
        return last.map((r) => r.card.name);
      }
    }
    const first = rows.find((r) => canBeCommander(r.card));
    return first ? [first.card.name] : [];
  }

  function remember() {
    store(LAST_KEY, { text: state.text, commander: state.commander, partner: state.partner, deckName: state.deckName, theme: state.theme, deckId: state.deckId });
  }

  // ---------- Prüfungen ----------
  function checks(rows, cmdRows, identity, total) {
    const w = [];
    if (!cmdRows.length) w.push('Kein Commander erkannt – bitte oben auswählen.');
    if (total !== 100) w.push(`Das Deck hat ${total} Karten – ein Commander-Deck hat genau 100 (inkl. Commander).`);
    // pro Kartenname (verschiedene Versionen derselben Karte zusammen zählen)
    const byName = new Map();
    for (const r of rows) {
      const prev = byName.get(r.card.name);
      if (prev) prev.qty += r.qty; else byName.set(r.card.name, { card: r.card, qty: r.qty });
    }
    for (const { card: c, qty } of byName.values()) {
      if (c.legal === 'banned') w.push(`${c.name} ist in Commander gebannt.`);
      else if (c.legal === 'not_legal') w.push(`${c.name} ist in Commander nicht erlaubt.`);
      if (cmdRows.length && c.colorIdentity.some((col) => !identity.includes(col))) {
        w.push(`${c.name} passt nicht zur Farbidentität des Commanders.`);
      }
      if (qty > 1 && !isBasic(c) && !/any number of cards named/i.test(c.oracle)) {
        w.push(`${c.name} ist ${qty}× enthalten – in Commander ist jede Karte nur einmal erlaubt.`);
      }
    }
    const inexact = rows.filter((r) => r.set && !r.exact);
    if (inexact.length) {
      w.push(`Version nicht gefunden, Standardversion verwendet: ${inexact.map((r) => `${r.card.name} (${r.set.toUpperCase()}${r.cn ? ' ' + r.cn : ''})`).join(', ')}`);
    }
    return w;
  }

  // ---------- Anzeige ----------
  function render() {
    const rows = state.rows;
    // Partner/Hintergrund nur, wenn der Commander das erlaubt und die Karte dazu passt
    const mainCard = (rows.find((r) => r.card.name === state.commander) || {}).card || null;
    const pKind = mainCard ? partnerKind(mainCard) : null;
    const partnerOptions = pKind
      ? [...new Set(rows.filter((r) => r.card.name !== state.commander && partnersFit(mainCard, r.card)).map((r) => r.card.name))].sort()
      : [];
    if (state.partner && !partnerOptions.includes(state.partner)) state.partner = '';

    const cmdNames = [state.commander, state.partner].filter(Boolean);
    const cmdRows = cmdNames.map((n) => rows.find((r) => r.card.name === n)).filter(Boolean);
    const others = rows.filter((r) => !cmdNames.includes(r.card.name));

    refreshOwned();
    const total = rows.reduce((s, r) => s + r.qty, 0);
    const value = rows.reduce((s, r) => s + (priceOf(r) || 0) * r.qty, 0);
    const toBuyRows = hasCollection() ? rows.filter((r) => !isOwned(r.card)) : [];
    const toBuy = toBuyRows.reduce((s, r) => s + (priceOf(r) || 0) * r.qty, 0);
    const noPrice = rows.filter((r) => priceOf(r) == null && !isBasic(r.card));
    const identity = COLOR_ORDER.filter((c) => cmdRows.some((r) => r.card.colorIdentity.includes(c)));
    const gameChangers = rows.filter((r) => r.card.gameChanger);
    const warnings = checks(rows, cmdRows, identity, total);
    const candidates = rows.filter((r) => canBeCommander(r.card)).map((r) => r.card.name).sort();

    const options = (sel, withNone) =>
      (withNone ? `<option value="">— keiner —</option>` : (sel ? '' : `<option value="">— bitte wählen —</option>`)) +
      candidates.map((n) => `<option ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');

    const cmdImgs = cmdRows.map((r) =>
      `<img src="${esc(r.card.img)}" alt="${esc(r.card.name)}" data-card="${esc(r.id)}">`).join('');

    state.identity = identity;

    const groupsHtml = GROUPS.concat([['Other', 'Sonstige']]).map(([key, label]) => {
      const list = others.filter((r) => groupOf(r.card) === key)
        .sort((a, b) => a.card.cmc - b.card.cmc || a.card.name.localeCompare(b.card.name));
      if (!list.length) return '';
      const count = list.reduce((s, r) => s + r.qty, 0);
      const sum = list.reduce((s, r) => s + (priceOf(r) || 0) * r.qty, 0);
      return `<div class="group">
        <h3><span>${label} (${count})</span><span class="sum">${eur(sum)}</span></h3>
        <ul>${list.map(rowHtml).join('')}</ul>
      </div>`;
    }).join('');

    $('#result').innerHTML = `
      <section class="panel summary">
        <div class="cmdr-imgs">${cmdImgs}</div>
        <div class="summary-body">
          <div class="field-row">
            <label for="deckName">Deckname</label>
            <input type="text" id="deckName" value="${esc(state.deckName)}" placeholder="${esc(state.commander || 'Mein Deck')}">
            <button id="saveBtn" class="small" type="button">Speichern</button>
          </div>
          <div class="deck-actions" id="deckActions">${deckActionsHtml()}</div>
          <div class="field-row">
            <label for="cmdSelect">Commander</label>
            <select id="cmdSelect">${options(state.commander, false)}</select>
          </div>
          ${pKind ? `<div class="field-row">
            <label for="partnerSelect">${esc(pKind.label)}</label>
            ${partnerOptions.length
              ? `<select id="partnerSelect"><option value="">— keiner —</option>${partnerOptions.map((n) =>
                  `<option ${n === state.partner ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`
              : `<span class="hint">keine passende Karte im Deck</span>`}
          </div>` : ''}
          <div class="stats">
            <div class="stat"><div class="label">Karten</div><div class="value">${total} / 100</div></div>
            <div class="stat"><div class="label">Deckwert (Cardmarket)</div><div class="value">${eur(value)}</div></div>
            ${hasCollection() ? `<div class="stat" title="Karten, die nicht in deiner Sammlung sind (${toBuyRows.reduce((s, r) => s + r.qty, 0)} Stück)">
              <div class="label">Noch zu kaufen (${toBuyRows.reduce((s, r) => s + r.qty, 0)})</div><div class="value">${eur(toBuy)}</div></div>` : ''}
            <div class="stat"><div class="label">Farbidentität</div><div class="value ci">${identity.length ? mana(identity.map((c) => `{${c}}`).join('')) : mana('{C}')}</div></div>
            <div class="stat"><div class="label">Game Changer</div><div class="value">${gameChangers.length}</div></div>
          </div>
          ${warnings.length ? `<ul class="warnings">${warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
                            : `<p class="allgood">${icon('circle-check-big')} Keine Regelprobleme gefunden.</p>`}
          ${state.notFound.length ? `<p class="notfound">Nicht gefunden: ${state.notFound.map(esc).join(', ')}</p>` : ''}
          ${noPrice.length ? `<p class="hint">Ohne Cardmarket-Preis: ${noPrice.map((r) => esc(r.card.name)).join(', ')}</p>` : ''}
        </div>
      </section>

      <section class="panel" id="feedbackPanel">
        <h2>Fazit</h2>
        <p class="hint">Wird erstellt, sobald die Analyse fertig ist …</p>
      </section>

      <section class="panel" id="powerPanel">
        <h2>Powerlevel &amp; Kombos</h2>
        <div id="powerBody"><p class="hint">Lade …</p></div>
        <div id="comboPanel" class="combo-sub"><p class="hint">Lade Kombos …</p></div>
      </section>

      <section class="panel" id="statsPanel">
        <h2>Statistik</h2>
      </section>

      <section class="panel" id="synergyPanel">
        <h2>Synergie-Vorschläge</h2>
        <p class="hint">Lade EDHREC-Daten …</p>
      </section>

      <section class="panel" id="budgetPanel">
        <h2>Budget</h2>
        <p class="hint">Lade Preisvergleich …</p>
      </section>

      <section class="panel" id="listPanel">
        <h2>Kartenliste</h2>
        <div class="groups">${groupsHtml}</div>
      </section>`;

    $('#result').hidden = false;
    applyCollapsed();
    renderStats();
    ensurePower();
    ensureCombos();
    ensureSynergy();
    ensureBudget();
  }

  // ---------- Fazit (Zusammenfassung + KI-Auftrag) ----------
  // Sammelt die Ergebnisse aller Bereiche und lässt DA.feedback einen Text daraus bauen.
  // Wird nach jedem Bereich neu erzeugt (kurz verzögert, damit es nur einmal pro Durchgang passiert).
  let feedbackTimer = null;
  function scheduleFeedback() {
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(renderFeedback, 50);
  }

  function renderFeedback() {
    const panel = $('#feedbackPanel');
    if (!panel || !state.rows.length || !state.commander) return;
    try {
      const rows = state.rows;
      const cmdNames = [state.commander, state.partner].filter(Boolean);
      const cmdRows = cmdNames.map((n) => rows.find((r) => r.card.name === n)).filter(Boolean);
      const identity = state.identity || [];
      const total = rows.reduce((s, r) => s + r.qty, 0);
      const stats = DA.stats.analyze(rows, cmdNames, identity);
      const avg = state.edh && state.edh.avgTypes;

      let budget = null;
      if (state.budget) {
        const relCtx = DA.relevance.context(rows, cmdNames);
        budget = state.budget.items.map((it) => ({
          ...it,
          ranked: rankAlts(it.alts, relCtx).list,
          role: state.synLookup ? roleOf(state.synLookup(it.row.card.name), it.row.card) : isStrong(it.row.card) ? ROLES.strong : null,
        }));
      }

      const data = {
        title: `EDH Bakery – ${state.deckName || cmdNames.join(' & ')}`,
        deckName: state.deckName, cmdNames, rows,
        cmdShort: cmdNames.map((n) => n.split(',')[0]).join(' & '),
        warnings: checks(rows, cmdRows, identity, total),
        power: DA.power.analyze(rows, cmdNames, state.comboMatch),
        edhBrackets: state.edh && state.edh.brackets,
        combos: state.comboMatch,
        stats, targets: DA.stats.TARGETS, avgTypes: avg, identity,
        landTarget: avg && avg.land ? String(Math.round(avg.land)) : '35–38',
        landLow: avg && avg.land ? stats.lands < avg.land - 2 : stats.lands < 35,
        colorName: { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün' },
        syn: state.synRes || null,
        budget, value: rows.reduce((s, r) => s + (priceOf(r) || 0) * r.qty, 0),
        roleOf, ROLES, addCards: state.addCards, addPrice, eur, pct,
      };
      const fb = DA.feedback.build(data);
      state.feedbackText = fb.plain;
      state.promptText = DA.feedback.buildPrompt(data);

      const pending = [!state.comboMatch && !state.comboError && 'Kombos', !state.edh && !state.edhError && 'Synergie', !state.budget && !state.budgetError && 'Budget'].filter(Boolean);
      const keepOpen = !!(panel.querySelector('details.prompt-box') || {}).open;
      const aiOpen = !!(panel.querySelector('details.fb-ai') || {}).open;   // KI-Teil standardmäßig zugeklappt
      panel.innerHTML = `
        <h2>Fazit</h2>
        ${pending.length ? `<p class="hint small">Wird noch ergänzt: ${pending.join(', ')} …</p>` : ''}

        <div class="fb-head">
          <h3>Zusammenfassung</h3>
          <button id="copyFeedbackBtn" class="small" type="button">Text kopieren</button>
        </div>
        <div class="feedback">${fb.sections.map((x) => `<p><b>${esc(x.title)}:</b> ${esc(x.text)}</p>`).join('')}</div>
        <p class="hint small">Automatisch aus den Analyse-Werten erstellt – ein schneller Überblick.</p>

        <details class="fb-ai"${aiOpen ? ' open' : ''}>
          <summary><b>Ausführliche Bewertung mit KI</b> <span class="hint small">– Auftrag zum Kopieren für Claude o. Ä.</span></summary>
          <p class="hint">Für eine echte Einschätzung mit konkreten Tauschvorschlägen: Auftrag kopieren, in
            <a href="https://claude.ai/new" target="_blank" rel="noopener">Claude</a> (oder eine andere KI) einfügen und die Antwort weiterschicken.
            Der Auftrag enthält die Deckliste und alle Analyse-Ergebnisse.</p>
          <div class="actions">
            <button id="copyPromptBtn" class="primary" type="button">Auftrag für KI kopieren</button>
            <a href="https://claude.ai/new" target="_blank" rel="noopener">claude.ai öffnen</a>
          </div>
          <details class="prompt-box"${keepOpen ? ' open' : ''}>
            <summary>Auftrag ansehen</summary>
            <pre class="prompt">${esc(state.promptText)}</pre>
          </details>
        </details>`;
    } catch (err) {
      panel.innerHTML = `<h2>Fazit</h2><p class="notfound">Das Fazit konnte nicht erstellt werden: ${esc(err.message)}</p>`;
    }
  }

  async function copyFeedback(which) {
    const isPrompt = which === 'prompt';
    const text = (isPrompt ? state.promptText : state.feedbackText) || '';
    const id = isPrompt ? '#copyPromptBtn' : '#copyFeedbackBtn';
    const label = isPrompt ? 'Auftrag für KI kopieren' : 'Text kopieren';
    const btn = $(id);
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      // Ersatzweg (z. B. bei lokal geöffneter Datei ohne Zwischenablage-Recht)
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) { /* ignorieren */ }
      ta.remove();
    }
    if (btn) { btn.innerHTML = 'Kopiert ' + icon('circle-check-big'); setTimeout(() => { if ($(id)) $(id).textContent = label; }, 2000); }
  }

  // Karten aus erkannten Kombos – werden nie als Streich-Kandidat vorgeschlagen
  function comboCardNames() {
    return state.comboMatch ? [...new Set(state.comboMatch.included.flatMap((c) => c.cards))] : [];
  }

  // ---------- Kombos ----------
  function comboKeyNow() { return [state.text, state.commander, state.partner, (state.identity || []).join('')].join('|'); }

  function ensureCombos() {
    if (state.comboKey === comboKeyNow() && (state.comboMatch || state.comboError)) {
      renderCombos();
      renderPower();
    } else loadCombos();
  }

  async function loadCombos() {
    const token = state.comboToken = (state.comboToken || 0) + 1;
    state.comboKey = comboKeyNow(); state.combos = null; state.comboMatch = null; state.comboError = '';
    try {
      const cmdNames = [state.commander, state.partner].filter(Boolean);
      // 1) vollständig über Commander Spellbook (nur über localhost möglich), 2) sonst Top-Kombos von EDHREC
      const sb = cmdNames.length ? await DA.combos.spellbook(state.rows, cmdNames) : null;
      if (token !== state.comboToken) return;
      if (sb) {
        state.comboMatch = DA.combos.fromSpellbook(sb, state.rows);
      } else {
        const list = await DA.combos.load(state.commander, state.partner, state.identity || []);
        if (token !== state.comboToken) return;
        state.combos = list;
        state.comboMatch = DA.combos.match(list, state.rows);
      }
      // Preise/Bilder der fehlenden Karten
      const wanted = [...new Set(state.comboMatch.almost.slice(0, 15).map((c) => c.missing))].filter((n) => !state.addCards.has(n));
      if (wanted.length) {
        const { found } = await DA.scryfall.resolveEntries(wanted.map((n) => ({ key: n, name: n })));
        for (const [n, hit] of found) state.addCards.set(n, hit.card);
      }
    } catch (err) {
      if (token !== state.comboToken) return;
      state.comboError = err.message;
    }
    if (token !== state.comboToken) return;
    renderCombos();
    renderPower();
    if (state.edh) renderSynergy();   // Kombo-Teile aus „Rausnehmen?“ nehmen
  }

  function comboRow(c, missing) {
    const deckIds = new Map(state.rows.map((r) => [r.card.name, r.id]));
    const cardChips = c.cards.map((n) => {
      if (n === missing) {
        const card = state.addCards.get(n);
        return `<button type="button" class="chip missing" data-add="${esc(n)}">+ ${esc(n)}${card ? ' · ' + eur(addPrice(card)) : ''}</button>`;
      }
      const id = deckIds.get(n) || [...deckIds.entries()].find(([k]) => k.split(' // ')[0] === n.split(' // ')[0])?.[1];
      return id ? `<button type="button" class="chip" data-card="${esc(id)}">${esc(n)}</button>` : `<span class="chip">${esc(n)}</span>`;
    }).join('<span class="plus">+</span>');
    return `<li class="combo">
      <div class="chips">${cardChips}</div>
      <div class="combo-meta">
        ${c.results.slice(0, 3).map((r) => `<span class="badge">${esc(r)}</span>`).join('')}
        ${c.tagName
          ? `<span class="badge${/^[45]/.test(c.bracket || '') ? ' neg' : ''}" title="Einstufung von Commander Spellbook">${esc(c.tagName)}</span>`
          : c.bracket ? `<span class="badge${/^[45]/.test(c.bracket) ? ' neg' : ''}" title="Einschätzung der EDHREC-Community">Bracket ${esc(c.bracket)}</span>` : ''}
        ${c.prereq ? `<span class="badge" title="${esc(c.prereq)}">Voraussetzungen ⓘ</span>` : ''}
        <span class="muted small">${c.decks.toLocaleString('de-AT')} Decks</span>
        <a href="${esc(DA.combos.linkFor(c))}" target="_blank" rel="noopener" class="small">Details</a>
      </div>
    </li>`;
  }

  function renderCombos() {
    scheduleFeedback();
    const panel = $('#comboPanel');
    if (!panel) return;
    if (state.comboError) { panel.innerHTML = `<h3 class="sub-h">Kombos</h3><p class="notfound">${esc(state.comboError)}</p>`; return; }
    if (!state.comboMatch) return;
    const { included, almost, source } = state.comboMatch;
    const sourceHint = source === 'spellbook'
      ? 'Vollständiger Abgleich mit Commander Spellbook.'
      : `Abgleich mit den ${state.combos.length} beliebtesten Kombos für diesen Commander und seine Farben (EDHREC). Seltene Kombos können fehlen.` +
        (location.protocol === 'file:' && !window.DA_SINGLE ? ' Für den vollständigen Abgleich die App über <b>Start-EDH-Bakery.bat</b> starten.' : '');
    panel.innerHTML = `
      <h3 class="sub-h">Kombos</h3>
      <p class="hint small">${sourceHint}</p>
      <h4>Im Deck enthalten (${included.length})</h4>
      ${included.length ? `<ul class="combo-list">${included.map((c) => comboRow(c)).join('')}</ul>` : '<p class="hint">Keine bekannte Kombo vollständig im Deck.</p>'}
      <h4>Fehlt nur eine Karte (${almost.length})</h4>
      ${almost.length ? `<ul class="combo-list">${almost.slice(0, state.combosAll ? 10 : 5).map((c) => comboRow(c, c.missing)).join('')}</ul>
        ${almost.length > 5 ? `<div class="actions"><button type="button" class="small" data-combos-all>${state.combosAll
          ? 'Weniger anzeigen' : `Weitere ${Math.min(10, almost.length) - 5} anzeigen`}</button>
          ${state.combosAll && almost.length > 10 ? `<span class="hint small">… und ${almost.length - 10} seltenere, die hier nicht aufgeführt sind.</span>` : ''}</div>` : ''}`
        : '<p class="hint">Keine.</p>'}`;
  }
  // „Fehlt nur eine Karte“: zuerst 5, auf Knopfdruck bis zu 10
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('[data-combos-all]')) return;
    state.combosAll = !state.combosAll;
    renderCombos();
  });

  // ---------- Statistik ----------
  function renderStats() {
    scheduleFeedback();
    const panel = $('#statsPanel');
    if (!panel || !state.rows.length) return;
    const cmdNames = [state.commander, state.partner].filter(Boolean);
    const identity = state.identity || [];
    const s = DA.stats.analyze(state.rows, cmdNames, identity);
    const avg = state.edh && state.edh.avgTypes;
    const num = (v) => (v == null ? '–' : (Math.round(v * 10) / 10).toLocaleString('de-AT'));

    // Manakurve (Säulen, Anzahl beim Darüberfahren und über der Säule)
    const maxC = Math.max(1, ...s.curve);
    const curveHtml = `<div class="curve" role="img" aria-label="Manakurve">
      ${s.curve.map((n, i) => `<div class="col" title="${i === 7 ? '7 oder mehr' : i} Mana: ${n} Karten">
          <div class="wrap">
            <span class="cnt">${n || ''}</span>
            <span class="bar" style="height:${(n / maxC) * 85}%"></span>
          </div>
          <span class="x">${i === 7 ? '7+' : i}</span>
        </div>`).join('')}
    </div>
    <p class="hint small">Ø Manakosten ${num(s.avgMv)} (ohne Länder und Commander)</p>`;

    // Funktionen mit Richtwert
    const funcHtml = Object.entries(DA.stats.TARGETS).map(([k, t]) => {
      const n = s.cats[k].length;
      const st = t.noStatus ? '' : n < t.min ? `<span class="st low">${icon('trending-down')} wenig</span>` : n > t.max ? `<span class="st high">${icon('trending-up')} viel</span>` : `<span class="st ok" title="passt">${icon('thumbs-up')}</span>`;
      const target = t.noStatus ? '' : t.max >= 99 ? `mind. ${t.min}` : `${t.min}–${t.max}`;
      return `<tr class="${t.sub ? 'sub' : ''}">
        <td><details><summary>${t.label}</summary>${t.hint ? `<div class="hint small">${t.hint}</div>` : ''}${chips(s.cats[k])}</details></td>
        <td class="n">${n}</td><td class="n muted">${target}</td><td>${st}</td>
      </tr>`;
    }).join('');

    // Hinweis bei Kontroll-Decks: genug Interaktion, aber kaum Antworten auf liegende Karten
    const T = DA.stats.TARGETS;
    const interactionHint = s.cats.interaction.length >= T.interaction.min && s.cats.removal.length < T.removal.min
      ? `<p class="hint small warn-note">${icon('trending-down')} Genug Interaktion, aber wenige Antworten auf bereits liegende Karten – ${T.removal.min - s.cats.removal.length} flexible Antwort(en) wie Bounce oder Removal mit Spontan-Tempo ergänzen.</p>`
      : '';

    // Länder
    const landTarget = avg && avg.land ? `${Math.round(avg.land)} (Ø bei diesem Commander)` : '35–38';
    const landLow = avg && avg.land ? s.lands < avg.land - 2 : s.lands < 35;

    // Farben: Bedarf (Manasymbole) vs. Länder, die die Farbe erzeugen
    const pipTotal = DA.stats.COLORS.reduce((a, c) => a + s.pipSum[c], 0) || 1;
    const landTotal = s.lands + s.mdfcLands || 1;
    const colorRows = identity.map((c) => {
      const share = s.pipSum[c] / pipTotal;
      const src = s.sources[c];
      const warn = share >= 0.15 && src < 12;
      return `<tr>
        <td>${mana(`{${c}}`)}</td>
        <td><div class="mini"><span style="width:${(share * 100).toFixed(1)}%"></span></div></td>
        <td class="n">${pct(share)}</td>
        <td class="n">${src} <span class="muted">(${pct(src / landTotal)})</span></td>
        <td>${warn ? `<span class="st low">${icon('trending-down')} wenige Quellen</span>` : ''}</td>
      </tr>`;
    }).join('');

    const typeNames = { creature: 'Kreaturen', instant: 'Spontanzauber', sorcery: 'Hexereien', artifact: 'Artefakte', enchantment: 'Verzauberungen', planeswalker: 'Planeswalker', battle: 'Schlachten', land: 'Länder' };
    // Kartentypen kompakt in einer Zeile (Deck, dahinter grau der EDHREC-Durchschnitt)
    const typeLine = Object.entries(typeNames)
      .filter(([k]) => s.types[k] || (avg && avg[k]))
      .map(([k, label]) => `<span class="type-item">${label} <b>${s.types[k]}</b>${avg ? ` <span class="muted">(Ø ${num(avg[k])})</span>` : ''}</span>`).join(' · ');

    panel.innerHTML = `
      <h2>Statistik</h2>
      <div class="stat-grid">
        <div class="box">
          <h3>Manakurve</h3>
          ${curveHtml}
          <p class="type-line"><span class="hint small">Kartentypen${avg ? ' (Ø = EDHREC-Durchschnitt)' : ''}:</span><br>${typeLine}</p>
        </div>
        <div class="box">
          <h3>Funktionen</h3>
          <table class="tbl"><thead><tr><th></th><th class="n">Deck</th><th class="n">Richtwert</th><th></th></tr></thead><tbody>${funcHtml}</tbody></table>
          ${interactionHint}
          <p class="hint small">Erkennung über den Kartentext – Namen aufklappen zum Prüfen.</p>
        </div>
        <div class="box">
          <h3>Länder &amp; Farben</h3>
          <p class="landline"><b>${s.lands}</b> Länder${s.mdfcLands ? ` + ${s.mdfcLands} doppelseitige mit Land-Rückseite` : ''}
            · Richtwert ${landTarget} ${landLow ? `<span class="st low">${icon('trending-down')} wenig</span>` : `<span class="st ok" title="passt">${icon('thumbs-up')}</span>`}</p>
          ${identity.length ? `<table class="tbl"><thead><tr><th></th><th>Bedarf (Manasymbole)</th><th></th><th class="n">Länder-Quellen</th><th></th></tr></thead><tbody>${colorRows}</tbody></table>` : ''}
        </div>
      </div>`;
  }

  // ---------- Powerlevel ----------
  async function ensurePower() {
    try {
      await DA.power.ready();
      state.powerError = '';
    } catch (err) {
      state.powerError = err.message;
    }
    renderPower();
  }

  function chips(list) {
    return list.length
      ? `<div class="chips">${list.map((r) => `<button type="button" class="chip" data-card="${esc(r.id)}">${esc(r.card.name)}</button>`).join('')}</div>`
      : '';
  }

  function renderPower() {
    scheduleFeedback();
    const panel = $('#powerBody');
    if (!panel || !state.rows.length) return;
    const cmdNames = [state.commander, state.partner].filter(Boolean);
    const p = DA.power.analyze(state.rows, cmdNames, state.comboMatch);

    // Verteilung der EDHREC-Decks dieses Commanders auf die Brackets
    let distHtml = '';
    const b = state.edh && state.edh.brackets;
    if (b) {
      const total = [1, 2, 3, 4, 5].reduce((s, k) => s + (b[k] || 0), 0);
      if (total) {
        distHtml = `<div class="dist">
          <div class="label">So spielen andere diesen Commander (EDHREC, ${total.toLocaleString('de-AT')} Decks mit Angabe)</div>
          <div class="dist-bar">${[1, 2, 3, 4, 5].map((k) => {
            const v = (b[k] || 0) / total;
            return v > 0 ? `<span class="b${k}${k === p.bracket ? ' cur' : ''}" style="width:${(v * 100).toFixed(1)}%" title="Bracket ${k}: ${pct(v)}">${v >= 0.08 ? k : ''}</span>` : '';
          }).join('')}</div>
          <div class="dist-legend">${[1, 2, 3, 4, 5].map((k) => `<span>${k}: ${pct((b[k] || 0) / total)}</span>`).join('')}</div>
        </div>`;
      }
    }

    const stat = (label, list, hint) => `<div class="stat">
        <div class="label">${label}</div>
        <div class="value">${list.length}</div>
        ${hint ? `<div class="hint small">${hint}</div>` : ''}
        ${chips(list)}
      </div>`;

    panel.innerHTML = `
      <div class="bracket">
        <div class="bracket-num b${p.bracket}">${p.bracket}</div>
        <div>
          <div class="bracket-name">Bracket ${p.bracket} – ${esc(p.info.name)}${p.cedhHint ? ' (evtl. 5)' : ''}</div>
          <div class="hint">${esc(p.info.text)}</div>
        </div>
      </div>
      <ul class="reasons">${p.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      ${state.powerError ? `<p class="notfound">Listen für Landzerstörung/Extrazüge nicht geladen: ${esc(state.powerError)}</p>` : ''}
      <div class="stats power-stats">
        ${stat('Game Changer', p.gc, 'Bracket 1–2: 0 · Bracket 3: max. 3')}
        ${stat('Tutoren', p.tutors, 'suchen beliebige Karten (ohne Länder)')}
        ${stat('Schnelles Mana', p.fast, 'Mana für 0–1')}
        ${stat('Massen-Landzerstörung', p.mld, 'erst ab Bracket 4')}
        ${stat('Extrazüge', p.extra, 'nicht hintereinander')}
        <div class="stat"><div class="label">Ø Manakosten</div><div class="value">${p.avgMv.toFixed(2).replace('.', ',')}</div><div class="hint small">ohne Länder und Commander</div></div>
      </div>
      ${distHtml}
      <p class="hint small">${state.comboMatch ? 'Die Kombos unten sind in der Einstufung berücksichtigt.' : 'Kombos werden noch geladen …'}
        Die Einstufung ist eine Schätzung; entscheidend ist das Gespräch vor dem Spiel.</p>`;
  }

  // ---------- Zuklappbare Bereiche ----------
  // Klick auf die Überschrift eines Bereichs klappt ihn zu/auf; der Zustand wird im Browser gemerkt.
  const COLLAPSE_KEY = 'da.collapsed.v1';
  const COLLAPSIBLE = ['inputPanel', 'powerPanel', 'statsPanel', 'synergyPanel', 'budgetPanel', 'feedbackPanel', 'listPanel'];
  const CLOSED_BY_DEFAULT = ['listPanel'];   // Kartenliste ist lang und dient eher zum Nachschlagen

  function isClosed(closed, id) { return id in closed ? !!closed[id] : CLOSED_BY_DEFAULT.includes(id); }

  function applyCollapsed() {
    const closed = load(COLLAPSE_KEY, {});
    const extra = [...document.querySelectorAll('.panel.collapsible[id]')].map((el) => el.id);
    for (const id of COLLAPSIBLE.concat(extra)) {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('collapsed', isClosed(closed, id));
    }
  }

  function toggleSection(panel) {
    const closed = load(COLLAPSE_KEY, {});
    closed[panel.id] = !panel.classList.contains('collapsed');
    store(COLLAPSE_KEY, closed);
    panel.classList.toggle('collapsed', closed[panel.id]);
  }

  function sectionOfHeading(target) {
    const h2 = target.closest('h2');
    if (!h2) return null;
    const panel = h2.closest('.panel');
    return panel && (COLLAPSIBLE.includes(panel.id) || panel.classList.contains('collapsible')) ? panel : null;
  }

  document.addEventListener('click', (ev) => {
    const panel = sectionOfHeading(ev.target);
    if (panel) toggleSection(panel);
  });

  // ---------- Budget ----------
  function budgetKeyNow() {
    return [state.text, state.commander, state.partner, state.maxPrice, ownStamp].join('|');
  }

  function ensureBudget() {
    if (state.budgetKey === budgetKeyNow() && (state.budget || state.budgetError)) renderBudget();
    else loadBudget();
  }

  async function loadBudget() {
    const token = state.budgetToken = (state.budgetToken || 0) + 1;
    state.budget = null; state.budgetError = ''; state.budgetKey = budgetKeyNow();
    const progress = (msg) => {
      const p = $('#budgetPanel');
      if (p && token === state.budgetToken && !state.budget && !state.budgetError) p.innerHTML = `<h2>Budget</h2><p class="hint">${esc(msg)}</p>`;
    };
    progress('Lade Preisvergleich …');
    try {
      const cmdNames = [state.commander, state.partner].filter(Boolean);
      await DA.relevance.ready();
      // mit Sammlung: nur Karten, die man noch kaufen müsste (die teuersten davon)
      refreshOwned();
      const budgetRows = hasCollection() ? state.rows.filter((r) => !isOwned(r.card) || cmdNames.includes(r.card.name)) : state.rows;
      const res = await DA.budget.analyze(budgetRows, priceOf, cmdNames, state.identity || [],
        { maxPrice: state.maxPrice, top: 10 }, progress);
      if (token !== state.budgetToken) return;
      for (const it of res.items) for (const a of it.alts) if (!state.addCards.has(a.name)) state.addCards.set(a.name, a);
      state.budget = res;
    } catch (err) {
      if (token !== state.budgetToken) return;
      state.budgetError = err.message;
    }
    renderBudget();
  }

  // Alternativen filtern und sortieren:
  //   - raus: schon im Deck, ohne Preis, passt nicht zum Deck (z. B. Stammeskarte ohne Stamm),
  //           kaum gespielte Nischenkarten (EDHREC-Rang > 10.000), außer EDHREC empfiehlt sie für diesen Commander
  //   - vorne: was bei diesem Commander oft gespielt wird, dann allgemeine Beliebtheit
  // Rückgabe: { list: [...max. 3], skipped: [{ name, reason }] }
  function rankAlts(alts, relCtx) {
    const inDeck = new Set(state.rows.map((r) => r.card.name));
    const skipped = [];
    const list = [];
    alts.forEach((a, i) => {
      if (inDeck.has(a.name) || addPrice(a) == null) return;
      const e = state.synLookup ? state.synLookup(a.name) : null;
      const rel = DA.relevance.check(a, relCtx);
      if (!rel.ok) { skipped.push({ name: a.name, reason: rel.reason }); return; }
      if (!e && (a.edhrecRank == null || a.edhrecRank > 10000)) return;
      // mit EDHREC-Daten: „Passt kaum“ nicht als Ersatz vorschlagen (z. B. Plaguecrafter für Bowmasters bei Glissa)
      if (state.synLookup && roleOf(e, a) === ROLES.weak) return;
      // vorhandene Karten (Sammlung) zuerst
      list.push({ card: a, edh: e, score: (isOwned(a) ? 100 : 0) + (e ? 10 + e.inclusion + e.synergy : 0) - i / 1000 });
    });
    list.sort((x, y) => y.score - x.score);
    const top = list.slice(0, 2);   // 2 Alternativen reichen – die dritte war selten besser
    // nur Ausschlüsse nennen, die sonst unter den ersten Vorschlägen gelandet wären
    return { list: top, skipped: skipped.slice(0, 2) };
  }

  function renderBudget() {
    scheduleFeedback();
    const panel = $('#budgetPanel');
    if (!panel) return;
    if (state.budgetError || !state.budget) {
      panel.innerHTML = `<h2>Budget</h2><p class="notfound">${esc(state.budgetError || 'Keine Daten.')}</p>`;
      return;
    }
    const { items } = state.budget;
    const value = state.rows.reduce((s, r) => s + (priceOf(r) || 0) * r.qty, 0);

    const relCtx = DA.relevance.context(state.rows, [state.commander, state.partner].filter(Boolean));
    // Karten aus der Sammlung brauchen keine Alternative
    refreshOwned();
    const ranked = items.filter((it) => !isOwned(it.row.card)).map((it) => {
      const res = rankAlts(it.alts, relCtx);
      return { ...it, ranked: res.list, skipped: res.skipped };
    });
    // eine vorhandene Alternative kostet nichts
    const altCost = (a) => (isOwned(a) ? 0 : addPrice(a));
    const altSave = ranked.reduce((s, it) => s + (it.ranked[0] ? (it.price - altCost(it.ranked[0].card)) * it.row.qty : 0), 0);

    const BUDGET_SHOW = 5;   // zuerst nur die 5 teuersten, Rest über „Weitere anzeigen“
    const canEdit = !!savedDeck();   // „Tauschen“ nur bei gespeicherten Decks
    const cmdNow = [state.commander, state.partner].filter(Boolean);
    const itemsHtml = ranked.map((it, idx) => {
      const r = it.row, c = r.card;
      const swapOk = canEdit && !cmdNow.includes(c.name);   // den Commander nie austauschen
      const skippedHtml = it.skipped.length
        ? `<p class="skipped">Ausgeblendet: ${it.skipped.map((s) => `${esc(s.name)} (${esc(s.reason)})`).join(', ')}</p>` : '';
      const alts = it.ranked.length
        ? it.ranked.map(({ card: a, edh }) => {
            const p = addPrice(a);
            return `<li class="${swapOk ? 'take-li' : ''}"><button class="syn-row alt" type="button" data-add="${esc(a.name)}">
              <img src="${esc(a.imgSmall || a.img)}" alt="" loading="lazy">
              <span class="syn-text"><span class="nm">${ownMark(a)}${esc(a.name)}</span><span class="badges">
                ${edh ? `${roleBadge(edh, a)}<span class="badge">${pct(edh.inclusion)} bei diesem Cmdr.</span>` : isStrong(a) ? roleBadge(null, a) : ''}
              </span></span>
              <span class="pr">${isOwned(a) ? `<span class="own-label">vorhanden</span> <span class="save">−${eur(it.price)}</span>` : `${eur(p)} <span class="save">−${eur(it.price - p)}</span>`}</span>
            </button>${swapOk ? `<button class="small take" type="button" data-swap-out="${esc(r.id)}" data-swap-in="${esc(a.name)}"
              title="„${esc(c.name)}“ aus dem Deck nehmen und „${esc(a.name)}“ hineinnehmen">Tauschen</button>` : ''}</li>`;
          }).join('')
        : `<li class="hint bi-none">${it.tag ? 'Keine passende günstigere Karte mit dieser Funktion gefunden.' : 'Keine vergleichbare günstigere Karte bekannt.'}</li>`;
      // Hinweis bei Schlüsselkarten: Ersatz kostet Stärke
      const role = state.synLookup ? roleOf(state.synLookup(c.name), c) : isStrong(c) ? ROLES.strong : null;
      const keyCard = role === ROLES.strong || role === ROLES.staple || role === ROLES.core;
      const noteHtml = keyCard && it.ranked.length
        ? `<p class="skipped">${role === ROLES.core ? 'Kernkarte' : 'Staple'} – Ersatz ist spürbar schwächer, nur tauschen, wenn das Budget es verlangt.</p>` : '';
      return `<div class="budget-item"${idx >= BUDGET_SHOW && !state.budgetAll ? ' hidden' : ''}>
        <button class="syn-row bi-head" type="button" data-card="${esc(r.id)}">
          <img src="${esc(c.imgSmall || c.img)}" alt="" loading="lazy">
          <span class="syn-text"><span class="nm">${esc(c.name)}</span><span class="badges">
            ${state.synLookup ? roleBadge(state.synLookup(c.name), c) : isStrong(c) ? roleBadge(null, c) : ''}
            ${it.tag ? `<span class="badge">${esc(it.tag.label)}</span>` : ''}
            <span class="badge">${esc((c.set || '').toUpperCase())} #${esc(c.cn || '')}${r.finish !== 'nonfoil' ? ' ' + icon('sparkles', 'foil') : ''}</span>
          </span></span>
          <span class="pr strong">${eur(it.price)}</span>
        </button>
        <ul class="syn-list bi-alts">${alts}</ul>
        ${noteHtml}${skippedHtml}
      </div>`;
    }).join('');

    panel.innerHTML = `
      <h2>Budget</h2>
      <div class="stats">
        <div class="stat"><div class="label">Deckwert</div><div class="value">${eur(value)}</div></div>
        <div class="stat"><div class="label">Mit Alternativen (Top ${items.length})</div><div class="value">${eur(value - altSave)}</div></div>
        <div class="stat"><div class="label">Mögliche Ersparnis</div><div class="value save-big">${eur(altSave)}</div></div>
      </div>
      <h3>Alternativen für die teuersten Karten</h3>
      <p class="hint">Günstigere Karten mit derselben Funktion in den Farben des Commanders – höchstens ⅓ des Preises${state.maxPrice != null ? ` und max. ${eur(state.maxPrice)}` : ''}. Bei diesem Commander oft gespielte Karten stehen vorne.
        ${relCtx.allTypes ? `Stammeskarten bleiben erlaubt: ${esc(relCtx.allTypes)}.` : ''}
        ${hasCollection() ? `Alternativen aus deiner Sammlung (${icon('circle-check-big', 'own')}) stehen vorne.` : ''}</p>
      ${takeHint()}
      ${hasCollection() ? `<p class="hint">${icon('circle-check-big', 'own')} Karten aus deiner Sammlung brauchen keine Alternative – hier stehen nur die teuersten Karten, die du noch kaufen müsstest.</p>` : ''}
      <div class="budget-items">${itemsHtml || `<p class="hint">${hasCollection() ? 'Keine Karten ab 2 €, die dir noch fehlen.' : 'Keine Karten ab 2 € im Deck.'}</p>`}</div>
      ${ranked.length > BUDGET_SHOW ? `<div class="actions"><button type="button" class="small" data-budget-all>${state.budgetAll
        ? 'Weniger anzeigen' : ranked.length - BUDGET_SHOW === 1 ? '1 weitere teure Karte anzeigen'
        : `${ranked.length - BUDGET_SHOW} weitere teure Karten anzeigen`}</button></div>` : ''}`;
  }
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('[data-budget-all]')) return;
    state.budgetAll = !state.budgetAll;
    renderBudget();
  });

  // ---------- Synergie (EDHREC) ----------
  const pct = (v) => Math.round(v * 100) + ' %';
  const signedPct = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(Math.round(v * 100)) + ' %';

  // Einordnung einer Karte aus Spielrate (inclusion) und Synergie bei diesem Commander
  //   Spielrate ≥ 40 %: Kernkarte (Synergie ≥ 20 %) / Staple
  //   15–40 %:          Synergiekarte (Synergie ≥ 20 %) / Solide
  //   < 15 %:           Geheimtipp (Synergie ≥ 15 %) / Passt kaum
  //   nicht in der EDHREC-Liste: Passt kaum
  //   Ausnahme: allgemein starke Karten (Top 300 in Commander oder Game Changer) mit niedriger Spielrate
  //             bei diesem Commander -> „Starke Karte“ statt Geheimtipp/Passt kaum (oft wegen Preis/Powerlevel selten)
  const STRONG_RANK = 300;
  const isStrong = (card) => !!card && (card.gameChanger || (card.edhrecRank != null && card.edhrecRank <= STRONG_RANK));
  const ROLES = {
    strong: { label: 'Staple', cls: 'role-staple', text: 'Allgemein eine der stärksten/beliebtesten Commander-Karten (Top 300 oder Game Changer) – bei diesem Commander seltener gespielt, oft wegen Preis oder Powerlevel. Kein Streich-Kandidat.' },
    core: { label: 'Kernkarte', cls: 'role-core', text: 'Gehört zur Strategie dieses Commanders – fast alle spielen sie gerade wegen ihm.' },
    synergy: { label: 'Synergiekarte', cls: 'role-syn', text: 'Passt besonders zu diesem Commander und wird oft gespielt.' },
    staple: { label: 'Staple', cls: 'role-staple', text: 'Allgemein gute Karte, die überall läuft und auch bei diesem Commander oft gespielt wird – solide, aber austauschbar.' },
    solid: { label: 'Solide', cls: 'role-staple', text: 'Wird regelmäßig gespielt, ohne besonderen Bezug zum Commander.' },
    gem: { label: 'Geheimtipp', cls: 'role-gem', text: 'Passt besonders zum Commander, wird aber nur von wenigen gespielt – oft eine Unterstrategie.' },
    weak: { label: 'Passt kaum', cls: 'role-weak', text: 'Weder beliebt noch auf den Commander zugeschnitten – Streich-Kandidat, außer sie ist bewusst gewählt.' },
  };
  function roleOf(e, card) {
    if (e && e.inclusion >= 0.40) return e.synergy >= 0.20 ? ROLES.core : ROLES.staple;
    if (e && e.inclusion >= 0.15 && e.synergy >= 0.20) return ROLES.synergy;
    if (isStrong(card)) return ROLES.strong;                 // vor „Solide“: Game Changer/Top 300 sagen mehr aus
    if (e && e.inclusion >= 0.15) return ROLES.solid;
    if (e && e.synergy >= 0.15) return ROLES.gem;
    return ROLES.weak;
  }
  // kurze Werte-Etiketten; ausführlich beim Darüberfahren
  const valueBadges = (e) =>
    `<span class="badge" title="In ${pct(e.inclusion)} der Decks mit diesem Commander">${pct(e.inclusion)}</span>` +
    `<span class="badge ${e.synergy < 0 ? 'neg' : ''}" title="Synergie: wird bei diesem Commander ${signedPct(e.synergy)} häufiger gespielt als in anderen Decks mit diesen Farben">Syn. ${signedPct(e.synergy)}</span>`;
  const roleBadge = (e, card) => { const r = roleOf(e, card); return `<span class="badge role ${r.cls}" title="${esc(r.text)}">${r.label}</span>`; };

  function edhKeyNow() { return [state.commander, state.partner, state.theme].join('|'); }

  function ensureSynergy() {
    if (!state.commander) {
      $('#synergyPanel').innerHTML = '<h2>Synergie-Vorschläge</h2><p class="hint">Bitte zuerst einen Commander auswählen.</p>';
      return;
    }
    if (state.edhKey === edhKeyNow() && (state.edh || state.edhError)) renderSynergy();
    else loadSynergy();
  }

  async function loadSynergy() {
    const token = ++state.synToken;
    const key = edhKeyNow();
    state.edh = null; state.edhError = ''; state.edhKey = key;
    const panel = $('#synergyPanel');
    if (panel) panel.innerHTML = '<h2>Synergie-Vorschläge</h2><p class="hint">Lade EDHREC-Daten …</p>';
    try {
      const edh = await DA.edhrec.load(state.commander, state.partner, state.theme);
      if (token !== state.synToken) return;
      if (!edh) {
        state.edhError = 'EDHREC hat keine Daten zu diesem Commander' + (state.theme ? ' mit diesem Thema' : '') + '.';
      } else {
        state.edh = edh;
        // Preise und Bilder der wichtigsten Vorschläge bei Scryfall holen
        const cmdNames = [state.commander, state.partner].filter(Boolean);
        const res = DA.synergy.analyze(state.rows, cmdNames, edh);
        const wanted = res.adds.map((a) => a.edh.name).filter((n) => !state.addCards.has(n));
        if (wanted.length) {
          const { found } = await DA.scryfall.resolveEntries(wanted.map((n) => ({ key: n, name: n })));
          for (const [n, hit] of found) state.addCards.set(n, hit.card);
        }
      }
    } catch (err) {
      if (token !== state.synToken) return;
      state.edhError = err.message;
    }
    if (token !== state.synToken) return;
    renderSynergy();
  }

  function addPrice(card) { return card ? (card.eur != null ? card.eur : card.eurFoil) : null; }

  function renderSynergy() {
    scheduleFeedback();
    const panel = $('#synergyPanel');
    if (!panel) return;
    if (state.edhError || !state.edh) {
      panel.innerHTML = `<h2>Synergie-Vorschläge</h2><p class="notfound">${esc(state.edhError || 'Keine Daten.')}</p>`;
      return;
    }
    const edh = state.edh;
    const cmdNames = [state.commander, state.partner].filter(Boolean);
    const res = DA.synergy.analyze(state.rows, cmdNames, edh, comboCardNames());
    state.synLookup = res.lookup;
    state.synRes = res;
    if (state.budget) setTimeout(renderBudget, 0); // Budget-Reihenfolge nutzt die EDHREC-Werte
    setTimeout(renderPower, 0);                   // Bracket-Verteilung kommt von EDHREC
    setTimeout(renderStats, 0);                   // Durchschnittswerte kommen von EDHREC

    const themeOpts = `<option value="">Alle Decks</option>` + edh.themes.map((t) =>
      `<option value="${esc(t.slug)}" ${t.slug === state.theme ? 'selected' : ''}>${esc(t.name)} (${t.count.toLocaleString('de-AT')})</option>`).join('');
    // gewähltes Thema auch dann anzeigen, wenn es in der Themenliste der Unterseite fehlt
    const themeSelect = state.theme && !edh.themes.some((t) => t.slug === state.theme)
      ? themeOpts + `<option value="${esc(state.theme)}" selected>${esc(state.theme)}</option>` : themeOpts;

    const cutsHtml = res.cuts.length ? res.cuts.map((x) => {
      const r = x.row, e = x.edh, p = priceOf(r);
      const info = e
        ? `${roleBadge(e, r.card)}${valueBadges(e)}`
        : `${roleBadge(null, r.card)}<span class="badge">nicht unter den meistgespielten</span>`;
      return `<li><button class="syn-row" type="button" data-card="${esc(r.id)}">
        <img src="${esc(r.card.imgSmall || r.card.img)}" alt="" loading="lazy">
        <span class="syn-text"><span class="nm">${esc(r.card.name)}</span><span class="badges">${info}</span></span>
        <span class="pr">${eur(p)}</span>
      </button></li>`;
    }).join('') : '<li class="hint">Keine auffälligen Karten – alles passt gut zum Commander.</li>';

    // Ergänzungen nach Kategorie, mit Preisgrenze
    const max = state.maxPrice;
    const groups = new Map();
    // vorhandene Karten (Sammlung) zuerst – sie kosten nichts, deshalb auch über der Preisgrenze
    const ownAdd = (a) => isOwned(state.addCards.get(a.edh.name) || { name: a.edh.name, typeLine: '' });
    const addsSorted = hasCollection() ? res.adds.filter(ownAdd).concat(res.adds.filter((a) => !ownAdd(a))) : res.adds;
    for (const a of addsSorted) {
      const card = state.addCards.get(a.edh.name);
      const p = addPrice(card);
      if (max != null && (p == null || p > max) && !ownAdd(a)) continue;
      if (roleOf(a.edh, card) === ROLES.weak) continue;   // „Passt kaum“ nicht als Ergänzung vorschlagen
      const cat = card ? groupLabel(groupOf(card)) : (a.edh.category || 'Sonstige');
      if (!groups.has(cat)) groups.set(cat, []);
      const list = groups.get(cat);
      if (list.length < 5) list.push({ a, card, p });
    }
    const order = GROUPS.map((g) => g[1]);
    const sortedGroups = [...groups.entries()].sort((x, y) =>
      (order.indexOf(x[0]) + 1 || 99) - (order.indexOf(y[0]) + 1 || 99));
    const canEdit = !!savedDeck();   // „Ins Deck“ nur bei gespeicherten Decks
    const addsHtml = groups.size ? sortedGroups.map(([cat, list]) => `
      <h4>${esc(cat)}</h4>
      <ul class="syn-list">
        ${list.map(({ a, card, p }) => `<li class="${canEdit ? 'take-li' : ''}"><button class="syn-row" type="button" data-add="${esc(a.edh.name)}">
            ${card && card.imgSmall ? `<img src="${esc(card.imgSmall)}" alt="" loading="lazy">` : '<span></span>'}
            <span class="syn-text"><span class="nm">${ownMark(card || { name: a.edh.name, typeLine: '' })}${esc(a.edh.name)}</span><span class="badges">
              ${roleBadge(a.edh, card)}${valueBadges(a.edh)}
            </span></span>
            <span class="pr">${ownAdd(a) ? '<span class="own-label">vorhanden</span>' : eur(p)}</span>
          </button>${canEdit ? `<button class="small take" type="button" data-take="${esc(a.edh.name)}"
            title="„${esc(a.edh.name)}“ in dieses Deck übernehmen">Ins Deck</button>` : ''}</li>`).join('')}
      </ul>`).join('') : '<p class="hint">Keine Vorschläge innerhalb der Preisgrenze.</p>';

    panel.innerHTML = `
      <div class="panel-head">
        <h2>Synergie-Vorschläge</h2>
        <a href="${esc(DA.edhrec.pageUrl(edh.slug, state.theme))}" target="_blank" rel="noopener">Auf EDHREC ansehen</a>
      </div>
      <p class="hint">Basis: ${edh.numDecks.toLocaleString('de-AT')} Decks auf EDHREC ·
        ${pct(res.coverage)} der Karten im Deck gehören zu den meistgespielten für diesen Commander.</p>
      <div class="field-row">
        <label for="themeSelect">Thema</label>
        <select id="themeSelect">${themeSelect}</select>
      </div>
      <div class="field-row">
        <label for="maxPrice">Max. Preis pro Karte</label>
        <input type="number" id="maxPrice" min="0" step="0.5" inputmode="decimal" placeholder="ohne Grenze" value="${max != null ? max : ''}"> €
      </div>
      <div class="syn-grid">
        <div>
          <h3>Rausnehmen? <span class="hint">(${res.cuts.length})</span></h3>
          <p class="hint">Karten aus dem Deck, die bei diesem Commander selten gespielt werden.</p>
          <ul class="syn-list">${cutsHtml}</ul>
        </div>
        <div>
          <h3>Reinnehmen?</h3>
          <p class="hint">Oft gespielte Karten mit guter Synergie, die im Deck fehlen.${hasCollection() ? ` Karten aus deiner Sammlung (${icon('circle-check-big', 'own')}) stehen vorne.` : ''}</p>
          ${takeHint()}
          ${addsHtml}
        </div>
      </div>
      <p class="hint small help-link">${icon('circle-question-mark')} <a href="#" data-help data-help-q="Etikett">Was bedeuten die Etiketten und Werte?</a>
        · Mauszeiger auf ein Etikett zeigt die Bedeutung.</p>`;
  }

  function rowHtml(r) {
    const c = r.card;
    const p = priceOf(r);
    const ver = `${(c.set || '').toUpperCase()} #${c.cn || ''}`;
    return `<li><button class="card-row" type="button" data-card="${esc(r.id)}">
      <span class="qty">${r.qty}</span>
      <span class="nm">${ownMark(c)}${esc(c.name)}${c.gameChanger ? '<span class="gc" title="Game Changer">GC</span>' : ''}<span class="ver${r.set && !r.exact ? ' inexact' : ''}" title="${esc(c.setName || '')}">${esc(ver)}${r.finish !== 'nonfoil' ? ' ' + icon('sparkles', 'foil') : ''}</span></span>
      <span class="mc">${mana(listCost(c))}</span>
      <span class="pr">${eur(p == null ? null : p * r.qty)}</span>
    </button></li>`;
  }

  function findRow(id) {
    return state.rows.find((x) => x.id === id) || null;
  }
  function findCard(id) {
    const r = findRow(id);
    return r ? r.card : null;
  }

  function openCard(id) {
    const r = findRow(id);
    if (r) showCard(r);
  }

  // Karte, die (noch) nicht im Deck ist – z. B. ein Vorschlag
  function openAdd(name) {
    const c = state.addCards.get(name);
    if (c) showCard({ card: c, qty: 1, finish: 'nonfoil', set: null, exact: true, suggestion: true });
  }

  function showCard(r) {
    const c = r.card;
    // r.edhFor: Karte aus der Sammlung – Einordnung für den dort gewählten Commander statt für das geladene Deck
    const ext = 'edhFor' in r;
    const e = ext ? r.edhEntry : state.synLookup ? state.synLookup(c.name) : null;
    const edhLine = (ext ? r.edhFor : state.edh)
      ? `<dt>${ext ? 'Bei ' + esc(r.edhFor) : 'Bei diesem Commander'}</dt><dd>${roleBadge(e, c)} ${e ? `in ${pct(e.inclusion)} der Decks · Synergie ${signedPct(e.synergy)}` : 'nicht unter den meistgespielten Karten'}
          <div class="hint small">${esc(roleOf(e, c).text)}</div></dd>`
      : '';
    const faces = [c.img, c.imgBack].filter(Boolean);
    const imgs = faces.map((src) => `<img src="${esc(src)}" alt="${esc(c.name)}">`).join('');
    $('#cardDialogBody').innerHTML = `
      <div class="card-detail${faces.length > 1 ? ' two' : ''}">
        <div class="imgs">${imgs}</div>
        <div>
          ${c.faces
            ? c.faces.map((f, i) => `
              <${i === 0 ? 'h3' : 'h4 class="face"'}>${esc(f.name)} ${mana(f.manaCost)}</${i === 0 ? 'h3' : 'h4'}>
              <div class="type">${esc(f.typeLine)}</div>
              <div class="oracle">${mana(f.oracle)}</div>`).join('')
            : `<h3>${esc(c.name)} ${mana(c.manaCost)}</h3>
              <div class="type">${esc(c.typeLine)}</div>
              <div class="oracle">${mana(c.oracle)}</div>`}
          <dl>
            <dt>Version</dt><dd>${esc(c.setName || '')} (${esc((c.set || '').toUpperCase())}) #${esc(c.cn || '')}${r.finish !== 'nonfoil' ? ' · ' + finishLabel(r.finish) : ''}${r.set && !r.exact ? ' · <span class="inexact">angegebene Version nicht gefunden</span>' : ''}</dd>
            <dt>Preis</dt><dd><b>${eur(priceOf(r))}</b>${r.qty > 1 ? ` × ${r.qty}` : ''}
              <span class="hint">(normal ${eur(c.eur)} · Foil ${eur(c.eurFoil)}${c.eurEtched != null ? ' · Etched ' + eur(c.eurEtched) : ''})</span></dd>
            ${edhLine}
            <dt>EDHREC-Rang</dt><dd>${c.edhrecRank != null ? '#' + c.edhrecRank.toLocaleString('de-AT') : '–'}</dd>
            <dt>Commander</dt><dd>${c.legal === 'legal' ? 'erlaubt' : c.legal === 'banned' ? 'gebannt' : 'nicht erlaubt'}${c.gameChanger ? ' · Game Changer' : ''}</dd>
          </dl>
          <div class="links">
            ${c.scryfall ? `<a href="${esc(c.scryfall)}" target="_blank" rel="noopener">Scryfall</a>` : ''}
            ${c.cardmarket ? `<a href="${esc(cardmarketUrl(c.cardmarket))}" target="_blank" rel="noopener">Cardmarket</a>` : ''}
            <a href="https://edhrec.com/cards/${edhrecSlug(c.name)}" target="_blank" rel="noopener">EDHREC</a>
          </div>
          <p class="card-fb"><a href="#" data-card-feedback>${icon('message-circle-text')} Problem mit dieser Karte melden</a></p>
        </div>
      </div>`;
    // Angaben für „Problem mit dieser Karte melden“: was hat die App zu dieser Karte angezeigt?
    const cmdr = ext ? r.edhFor : [state.commander, state.partner].filter(Boolean).join(' + ');
    const roleTxt = (ext ? r.edhFor : state.edh)
      ? roleOf(e, c).label + (e ? ` · ${pct(e.inclusion)} der Decks · Syn. ${signedPct(e.synergy)}` : ' · nicht unter den meistgespielten Karten')
      : '';
    state.fbCard = {
      name: c.name,
      where: lastOrigin,
      lines: [
        ['Karte', c.name],
        ['Gesehen bei', lastOrigin],
        ['Commander', cmdr],
        ['Etikett', roleTxt],
        // Druck nur bei Karten mit selbst gewählter Version (Deck oder Sammlung) – bei Vorschlägen ist es die Standardversion
        ['Druck', !r.suggestion && r.id
          ? `${(c.set || '').toUpperCase()} #${c.cn || ''}${r.finish && r.finish !== 'nonfoil' ? ' ' + finishLabel(r.finish) : ''} · ${eur(priceOf(r))}`
          : ''],
      ],
    };
    $('#cardDialog').showModal();
  }

  // Woher wurde eine Karte geöffnet? (für das Karten-Feedback) – beim Klick festhalten
  let lastOrigin = '';
  const PANEL_NAMES = {
    powerPanel: 'Powerlevel', statsPanel: 'Statistik', synergyPanel: 'Synergie-Vorschläge', budgetPanel: 'Budget',
    comboPanel: 'Kombos', listPanel: 'Kartenliste', feedbackPanel: 'Fazit',
    colOverviewPanel: 'Sammlung – Übersicht', colFinderPanel: 'Commander-Finder', colDraftPanel: 'Deck-Entwurf',
  };
  function originOf(el) {
    const panel = el.closest('.panel');
    if (!panel) return '';
    if (panel.classList.contains('summary')) return 'Übersicht (Commander)';
    if (el.closest('#comboPanel')) return 'Kombos';
    let s = PANEL_NAMES[panel.id] || '';
    if (panel.id === 'synergyPanel') {
      const col = el.closest('.syn-grid > div');
      const h = col && col.querySelector('h3');
      if (h) s += ' – ' + h.textContent.replace(/\s*\(\d+\)\s*$/, '').trim();
    } else if (panel.id === 'budgetPanel') {
      const item = el.closest('.budget-item');
      const head = item && item.querySelector('.bi-head .nm');
      if (el.closest('.bi-alts') && head) s += ' – Alternative für ' + head.textContent.trim();
      else if (head) s += ' – teure Karte';
    } else if (panel.id === 'colDraftPanel') {
      const h2 = panel.querySelector('h2');
      const col = el.closest('.syn-grid > div');
      const sub = col && [...col.querySelectorAll('h3')].reverse().find((x) => x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      s = (h2 ? h2.textContent.trim() : s) + (sub ? ' – ' + sub.textContent.replace(/\s*\(.*\)\s*$/, '').trim() : '');
    }
    return s;
  }
  document.addEventListener('click', (ev) => {
    if (ev.target.closest('#cardDialog, #feedbackDialog, #helpDialog, #transferDialog')) return;
    lastOrigin = originOf(ev.target);
  }, true);
  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('[data-card-feedback]')) return;
    ev.preventDefault();
    $('#cardDialog').close();
    if (DA.help && state.fbCard) DA.help.openFeedback(state.fbCard);
  });

  // ---------- EDH Café, Liste bearbeiten, Vorschläge übernehmen ----------
  // Verabredung mit EDH Café (enika44.github.io/edh-cafe): Das Café liest localStorage „da.decks.v1“ nur lesend
  // und sucht das Deck über ?deck=<id>. Schlüssel und Felder id, name, text, commander, partner NICHT ändern.
  const CAFE_URL = 'https://enika44.github.io/edh-cafe/';
  // Das Café läuft nur am PC/Laptop: Geräte, die nur Touch haben (Handy, Tablet), bekommen statt des Knopfs einen Hinweis
  const TOUCH_ONLY = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  // lokal (Datei / localhost) liegen die Decks woanders als online – das Café online findet sie dann nicht
  const LOCAL_COPY = location.hostname !== 'enika44.github.io';

  function savedDeck() {
    if (!state.deckId) return null;
    return load(DECKS_KEY, []).find((d) => d.id === state.deckId) || null;
  }

  function cafeHtml(id) {
    if (TOUCH_ONLY) return `<span class="cafe-note" title="Das EDH Café braucht Maus und großen Bildschirm">${icon('coffee')} Café nur am PC/Laptop</span>`;
    const tip = LOCAL_COPY
      ? 'Öffnet das EDH Café (online). Achtung: Das Café findet nur Decks, die in der Online-Fassung der Bakery gespeichert sind.'
      : 'Dieses Deck im EDH Café ausprobieren oder mit Freunden spielen (öffnet einen neuen Tab)';
    return `<a class="button small cafe-btn" href="${esc(CAFE_URL + '?deck=' + encodeURIComponent(id))}" target="_blank" rel="noopener" title="${esc(tip)}">${icon('coffee')} Im Café spielen</a>`;
  }

  // Knöpfe unter dem Decknamen: nur wenn die analysierte Liste ein gespeichertes Deck ist
  function deckActionsHtml() {
    const d = savedDeck();
    if (!d) return '';
    return `<button class="small" type="button" data-edit="${esc(d.id)}" title="Deckliste als Text ändern">Liste bearbeiten</button>${cafeHtml(d.id)}`;
  }
  function refreshDeckActions() {
    const el = $('#deckActions');
    if (el) el.innerHTML = deckActionsHtml();
    if (state.edh) renderSynergy();
    if (state.budget) renderBudget();
  }

  function takeHint() {
    return state.rows.length && !savedDeck()
      ? '<p class="hint small">Tipp: Deck oben <b>speichern</b>, dann kannst du Vorschläge direkt ins Deck übernehmen.</p>' : '';
  }

  // kleine Bestätigung unten am Bildschirm (die Statuszeile oben sieht man nach dem Scrollen nicht)
  let toastTimer = null;
  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
  }

  // gespeichertes Deck ändern und neu analysieren
  async function updateSavedDeck(id, text, msg, scrollTo) {
    const decks = load(DECKS_KEY, []);
    const d = decks.find((x) => x.id === id);
    if (!d) { toast('Deck nicht mehr gespeichert.'); return; }
    d.text = text;
    d.savedAt = Date.now();
    // wird gerade dieses Deck angezeigt, gelten die aktuell gewählten Commander-/Themen-Einstellungen
    if (state.deckId === id) { d.commander = state.commander; d.partner = state.partner; d.theme = state.theme; }
    store(DECKS_KEY, decks);
    renderSaved();
    $('#deckInput').value = text;
    await analyze({ commander: d.commander, partner: d.partner, deckName: d.name, theme: d.theme, deckId: d.id });
    if (scrollTo) {
      const p = $(scrollTo);
      if (p) p.scrollIntoView({ block: 'start' });
    }
    if (msg) toast(msg);
  }

  // Zeile(n) für eine Karte im Text: ein Exemplar entfernen. Ergebnis: neue Zeilen + Stelle für einen Ersatz
  function removeOne(lines, row) {
    const idx = row.lines && row.lines.length ? row.lines[row.lines.length - 1] : -1;
    if (idx < 0 || idx >= lines.length) return null;
    const m = lines[idx].trim().match(/^(\d+)(\s*x?\s+)(.+)$/i);
    if (m && parseInt(m[1], 10) > 1) {
      lines[idx] = `${parseInt(m[1], 10) - 1}${m[2]}${m[3]}`;
      return idx + 1;
    }
    lines.splice(idx, 1);
    return idx;
  }

  // Stelle für eine zusätzliche Karte: hinter der letzten Karte des größten Abschnitts (nicht in Commander/Sideboard)
  function insertPos(text) {
    const parsed = DA.parseDeckList(text);
    const main = parsed.entries.filter((e) => e.section === 'main');
    if (!main.length) return text.split(/\r?\n/).length;
    const perBlock = new Map();
    for (const e of main) perBlock.set(e.block, (perBlock.get(e.block) || 0) + e.qty);
    const big = [...perBlock.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return Math.max(...main.filter((e) => e.block === big).flatMap((e) => e.lines)) + 1;
  }

  function cardLine(name) { return `1 ${name}`; }

  function swapCard(outRow, inName, scrollTo) {
    const d = savedDeck();
    if (!d) return;
    const lines = state.text.split(/\r?\n/);
    const at = removeOne(lines, outRow);
    if (at == null) { toast('Die Karte wurde in der Liste nicht gefunden – bitte über „Liste bearbeiten“ ändern.'); return; }
    lines.splice(at, 0, cardLine(inName));
    updateSavedDeck(d.id, lines.join('\n'), `Getauscht: „${outRow.card.name}“ raus, „${inName}“ rein.`, scrollTo);
  }

  function addCard(inName, scrollTo) {
    const d = savedDeck();
    if (!d) return;
    const lines = state.text.split(/\r?\n/);
    lines.splice(insertPos(state.text), 0, cardLine(inName));
    const total = state.rows.reduce((s, r) => s + r.qty, 0) + 1;
    updateSavedDeck(d.id, lines.join('\n'), `„${inName}“ hinzugefügt – das Deck hat jetzt ${total} Karten.`, scrollTo);
  }

  const editDialog = $('#editDialog');
  editDialog.querySelector('.dialog-close').addEventListener('click', () => editDialog.close());
  editDialog.addEventListener('click', (ev) => { if (ev.target === editDialog) editDialog.close(); });

  // „Liste bearbeiten“: gespeicherte Liste als Text ändern – bewusst ohne Kartensuche (dafür gibt es Moxfield)
  function openEditor(id) {
    const d = load(DECKS_KEY, []).find((x) => x.id === id);
    if (!d) return;
    $('#editBody').innerHTML = `
      <h3>Liste bearbeiten: ${esc(d.name)}</h3>
      <p class="hint">Eine Karte pro Zeile, z. B. <code>1 Sol Ring</code>. Zeilen löschen, ändern oder neue anhängen – Version und Foil
        dürfen wie bei Moxfield dabeistehen, müssen aber nicht.</p>
      <textarea id="editText" spellcheck="false" autocomplete="off">${esc(d.text)}</textarea>
      <p class="edit-warn">Änderungen gelten <b>nur hier in der Bakery</b>. Deine Liste in Moxfield bleibt, wie sie ist – die beiden Fassungen
        können also auseinanderlaufen. Willst du Moxfield nachziehen: <b>Liste kopieren</b> und dort beim Deck über „Bulk Edit“ einfügen.</p>
      <div class="actions">
        <button type="button" class="primary" data-edit-save="${esc(d.id)}">Speichern und neu analysieren</button>
        <button type="button" class="small" data-edit-copy>Liste kopieren</button>
        <button type="button" class="small ghost" data-edit-cancel>Abbrechen</button>
        <span class="status" id="editStatus"></span>
      </div>`;
    editDialog.showModal();
  }

  // „Ins Deck“: fragen, welche Karte dafür raus soll (damit es 100 bleiben) – oder bewusst ohne Austausch
  function openTake(name) {
    const d = savedDeck();
    if (!d) return;
    const total = state.rows.reduce((s, r) => s + r.qty, 0);
    const cmdNames = [state.commander, state.partner].filter(Boolean);
    const cuts = (state.synRes ? state.synRes.cuts : []).slice(0, 8).map((x) => x.row);
    const others = state.rows.filter((r) => !cmdNames.includes(r.card.name) && !cuts.includes(r))
      .sort((a, b) => a.card.name.localeCompare(b.card.name));
    const noSwapFirst = total < 100 || !cuts.length;
    const radio = (val, label, checked) =>
      `<label class="take-opt"><input type="radio" name="takeOut" value="${esc(val)}"${checked ? ' checked' : ''}> ${label}</label>`;
    $('#editBody').innerHTML = `
      <h3>„${esc(name)}“ ins Deck nehmen</h3>
      <p class="hint">Das Deck hat gerade ${total} Karten. Welche Karte soll dafür raus?</p>
      ${cuts.length ? `<h4>Vorschläge zum Rausnehmen</h4>
        ${cuts.map((r, i) => radio(r.id, `${esc(r.card.name)} ${state.synLookup ? roleBadge(state.synLookup(r.card.name), r.card) : ''}`, !noSwapFirst && i === 0)).join('')}` : ''}
      <h4>Andere Karte</h4>
      <label class="take-opt"><input type="radio" name="takeOut" value="__other"> <select id="takeOther">
        <option value="">— Karte wählen —</option>
        ${others.map((r) => `<option value="${esc(r.id)}">${esc(r.card.name)}</option>`).join('')}
      </select></label>
      <h4>Ohne Austausch</h4>
      ${radio('__none', `Nur hinzufügen – das Deck hat danach ${total + 1} Karten${total + 1 > 100 ? ' (für Commander zu viele)' : ''}`, noSwapFirst)}
      <p class="hint small">Gilt nur für dieses Deck hier in der Bakery, nicht für Moxfield.</p>
      <div class="actions">
        <button type="button" class="primary" data-take-ok="${esc(name)}">Übernehmen</button>
        <button type="button" class="small ghost" data-edit-cancel>Abbrechen</button>
      </div>`;
    editDialog.showModal();
  }

  editDialog.addEventListener('change', (ev) => {
    if (ev.target.id === 'takeOther') {   // Auswahl im Menü = diese Option ankreuzen
      const r = editDialog.querySelector('input[value="__other"]');
      if (r) r.checked = !!ev.target.value;
    }
  });

  editDialog.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-edit-cancel]')) { editDialog.close(); return; }
    if (ev.target.closest('[data-edit-copy]')) {
      const t = $('#editText').value;
      try { await navigator.clipboard.writeText(t); $('#editStatus').textContent = 'Kopiert.'; }
      catch (e) { $('#editText').select(); $('#editStatus').textContent = 'Bitte mit Strg+C kopieren.'; }
      return;
    }
    const save = ev.target.closest('[data-edit-save]');
    if (save) {
      const text = $('#editText').value;
      if (!DA.parseDeckList(text).entries.length) { $('#editStatus').textContent = 'Keine Karten erkannt.'; return; }
      editDialog.close();
      showView('analysis');
      await updateSavedDeck(save.getAttribute('data-edit-save'), text, 'Liste gespeichert und neu analysiert.');
      window.scrollTo({ top: $('#result').offsetTop - 10, behavior: 'smooth' });
      return;
    }
    const ok = ev.target.closest('[data-take-ok]');
    if (ok) {
      const name = ok.getAttribute('data-take-ok');
      const sel = editDialog.querySelector('input[name="takeOut"]:checked');
      if (!sel) return;
      let outId = sel.value;
      if (outId === '__other') outId = $('#takeOther').value;
      if (!outId) { $('#takeOther').focus(); return; }
      editDialog.close();
      if (outId === '__none') addCard(name, '#synergyPanel');
      else {
        const r = findRow(outId);
        if (r) swapCard(r, name, '#synergyPanel');
      }
    }
  });

  // ---------- Gespeicherte Decks ----------
  function renderSaved() {
    const decks = load(DECKS_KEY, []);
    $('#savedCount').textContent = decks.length;
    $('#savedList').innerHTML = decks.length
      ? decks.map((d) => `<li>
          <span class="name">${esc(d.name)}</span>
          <span class="meta">${new Date(d.savedAt).toLocaleDateString('de-AT')}</span>
          <button class="small" type="button" data-load="${esc(d.id)}">Laden</button>
          <button class="small" type="button" data-edit="${esc(d.id)}" title="Deckliste als Text ändern">Bearbeiten</button>
          ${cafeHtml(d.id)}
          <button class="small" type="button" data-export="${esc(d.id)}" title="Dieses Deck als Datei speichern">Exportieren</button>
          <button class="small danger" type="button" data-del="${esc(d.id)}">Löschen</button>
        </li>`).join('')
      : '<li class="meta">Noch keine Decks gespeichert.</li>';
    $('#exportAllBtn').disabled = !decks.length;
  }

  // ---------- Export / Import ----------
  // Format: Textdatei, Decklisten im Moxfield-Format. Mehrere Decks werden durch Kopfzeilen getrennt:
  //   // === Deck: Name ===
  //   // Commander: …   // Partner: …   // Thema: …   // Gespeichert: 2026-11-18
  //   <Deckliste>
  // Zeilen mit // ignorieren Moxfield und EDH Bakery beim Einlesen der Liste.
  const DECK_HEADER_RE = /^\/\/\s*===\s*Deck:\s*(.*?)\s*===\s*$/;
  const META_RE = /^\/\/\s*(Commander|Partner|Thema|Gespeichert)\s*:\s*(.*?)\s*$/i;

  function fileSafe(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'deck';
  }

  function decksToText(decks) {
    const head = `// EDH Bakery – Export vom ${new Date().toLocaleDateString('de-AT')} – ${decks.length === 1 ? '1 Deck' : decks.length + ' Decks'}\n`;
    return head + decks.map((d) => [
      '',
      `// === Deck: ${d.name.replace(/\n/g, ' ')} ===`,
      d.commander ? `// Commander: ${d.commander}` : null,
      d.partner ? `// Partner: ${d.partner}` : null,
      d.theme ? `// Thema: ${d.theme}` : null,
      `// Gespeichert: ${new Date(d.savedAt || Date.now()).toISOString().slice(0, 10)}`,
      d.text.trim(),
    ].filter((x) => x !== null).join('\n')).join('\n') + '\n';
  }

  // Sicherung „Übertragen & Sichern“: wie der Deck-Export, dazu optional die Sammlung als eigener Block
  //   // === Sammlung: Dateiname ===
  //   // Importiert: 2026-12-01
  //   1 Karte (SET) 123 *F*
  const COL_HEADER_RE = /^\/\/\s*===\s*Sammlung:\s*(.*?)\s*===\s*$/;

  function collectionToText(col) {
    const fin = (f) => (f === 'foil' ? ' *F*' : f === 'etched' ? ' *E*' : '');
    return [
      '',
      `// === Sammlung: ${String(col.name || 'Sammlung').replace(/\n/g, ' ')} ===`,
      `// Importiert: ${new Date(col.importedAt || Date.now()).toISOString().slice(0, 10)}`,
      ...col.entries.map((e) => `${e.qty} ${e.name}${e.set ? ` (${String(e.set).toUpperCase()})${e.cn ? ' ' + e.cn : ''}` : ''}${fin(e.finish)}`),
    ].join('\n') + '\n';
  }

  // Teilt eine Sicherung in Deck-Teil und Sammlungs-Teil
  function splitBackup(text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
    const deckLines = [];
    let col = null;
    for (const line of lines) {
      const c = line.match(COL_HEADER_RE);
      if (c) { col = { name: c[1] || 'Sammlung', lines: [] }; continue; }
      if (col && DECK_HEADER_RE.test(line)) { deckLines.push(line); col.done = true; continue; }
      if (col && !col.done) { if (!/^\s*\/\//.test(line)) col.lines.push(line); continue; }
      deckLines.push(line);
    }
    return { deckText: deckLines.join('\n'), col: col && col.lines.some((l) => l.trim()) ? col : null };
  }

  // Liest eine Exportdatei – oder eine einfache Deckliste (z. B. Moxfield-Export) ohne Kopfzeilen
  function textToDecks(text, fallbackName) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
    const decks = [];
    let cur = null;
    for (const line of lines) {
      const h = line.match(DECK_HEADER_RE);
      if (h) { cur = { name: h[1] || 'Unbenanntes Deck', lines: [], meta: {} }; decks.push(cur); continue; }
      if (!cur) {
        if (/^\s*\/\//.test(line) || !line.trim()) continue;          // Dateikopf / Leerzeilen vor dem ersten Deck
        cur = { name: fallbackName, lines: [], meta: {} }; decks.push(cur); // Datei ohne Kopfzeilen
      }
      const m = line.match(META_RE);
      if (m && !cur.lines.some((l) => l.trim())) { cur.meta[m[1].toLowerCase()] = m[2]; continue; }
      cur.lines.push(line);
    }
    return decks.map((d) => ({
      name: d.name,
      text: d.lines.join('\n').trim(),
      commander: d.meta.commander || '',
      partner: d.meta.partner || '',
      theme: d.meta.thema || '',
      savedAt: d.meta.gespeichert && !isNaN(Date.parse(d.meta.gespeichert)) ? Date.parse(d.meta.gespeichert) : Date.now(),
    })).filter((d) => d.text);
  }

  function download(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportDecks(decks, filename) {
    download(filename, decksToText(decks));
    setStatus(`${decks.length === 1 ? '1 Deck' : decks.length + ' Decks'} exportiert (${filename}).`, 'ok');
  }

  function importDecks(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      if (/\u0000/.test(raw)) { report('Das ist keine Textdatei.', 'error'); return; }
      const fallbackName = file.name.replace(/\.[^.]+$/, '').replace(/^(edh-bakery|edh-brewery|deckanalyse)-/i, '').replace(/[-_]+/g, ' ').trim() || 'Importiertes Deck';
      applyBackup(raw, fallbackName);
    };
    reader.onerror = () => report('Die Datei konnte nicht gelesen werden.', 'error');
    reader.readAsText(file);
  }

  // Meldung im Analyse-Bereich und – falls offen – im Dialog „Übertragen & Sichern“
  function report(msg, kind) {
    setStatus(msg, kind);
    const t = document.getElementById('transferStatus');
    if (t) { t.textContent = msg; t.className = 'status' + (kind ? ' ' + kind : ''); }
  }

  // Sicherung (Datei oder Link) übernehmen: Decks hinzufügen/überschreiben, Sammlung ersetzen – nach einer Rückfrage
  function applyBackup(raw, fallbackName, source) {
    const { deckText, col } = splitBackup(raw);
    let valid = deckText.trim() ? textToDecks(deckText, fallbackName) : [];
    const looksLikeDeck = (d) => d.text.split(/\r?\n/).some((l) => /^\s*\d+\s*x?\s+\S/.test(l) || /^[A-Z][^\n]{2,}$/.test(l.trim()));
    valid = valid.filter(looksLikeDeck);
    const colEntries = col && DA.collection ? DA.collection.parse(col.lines.join('\n')) : [];
    if (!valid.length && !colEntries.length) { report(`In ${source || 'der Datei'} wurde keine Deckliste und keine Sammlung gefunden.`, 'error'); return false; }

    const decks = load(DECKS_KEY, []);
    const sameName = valid.filter((d) => decks.some((x) => x.name === d.name));
    const hasCol = !!(DA.collection && DA.collection.get());
    const parts = [];
    if (valid.length) parts.push(`• ${valid.length === 1 ? '1 Deck' : valid.length + ' Decks'}${sameName.length ? ` – ${sameName.length} davon gibt es schon und werden überschrieben (z. B. „${sameName[0].name}“)` : ''}`);
    if (colEntries.length) parts.push(`• Sammlung mit ${colEntries.reduce((s, e) => s + e.qty, 0)} Karten${hasCol ? ' – ersetzt deine bisherige Sammlung' : ''}`);
    const needAsk = source || sameName.length || (colEntries.length && hasCol);
    if (needAsk && !confirm(`${source ? 'Aus dem Link übernehmen?' : 'Aus der Datei übernehmen?'}\n\n${parts.join('\n')}`)) {
      report('Übernahme abgebrochen.', '');
      return false;
    }
    let added = 0, replaced = 0;
      for (const d of valid) {
        const entry = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          name: d.name.slice(0, 100), text: d.text,
          commander: typeof d.commander === 'string' ? d.commander : '',
          partner: typeof d.partner === 'string' ? d.partner : '',
          theme: typeof d.theme === 'string' ? d.theme : '',
          savedAt: typeof d.savedAt === 'number' ? d.savedAt : Date.now(),
        };
        const idx = decks.findIndex((x) => x.name === entry.name);
        if (idx >= 0) { entry.id = decks[idx].id; decks[idx] = entry; replaced++; }
        else { decks.unshift(entry); added++; }
      }
    if (valid.length) {
      store(DECKS_KEY, decks);
      renderSaved();
      $('#savedBox').open = true;
    }
    let colMsg = '';
    if (colEntries.length) {
      try {
        DA.collection.save(colEntries, col.name);
        if (DA.sammlung && DA.sammlung.reload) DA.sammlung.reload();
        colMsg =` Sammlung übernommen (${colEntries.reduce((s, e) => s + e.qty, 0)} Karten).`;
      } catch (e) { colMsg = ' Sammlung: ' + e.message; }
    }
    if ($('#transferDialog').open) renderTransfer();   // Zahlen im Dialog aktualisieren
    report(`Übernommen: ${valid.length ? `${added} Deck(s) neu${replaced ? `, ${replaced} überschrieben` : ''}.` : ''}${colMsg}`.replace(': .', ':'), 'ok');
    return true;
  }

  // ---------- Übertragen & Sichern (Link oder Datei, ohne Konto) ----------
  // Der Link enthält alle Daten im Teil nach „#“ – dieser Teil wird vom Browser nie an einen Server geschickt.
  const ONLINE_URL = 'https://enika44.github.io/edh-bakery/';
  const LINK_KEY = 'b';
  const MSG_MAX = 60000;           // längere Nachrichten schneiden manche Messenger ab

  const b64url = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const fromB64url = (s) => {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  async function packText(text) {
    const raw = new TextEncoder().encode(text);
    if (typeof CompressionStream === 'undefined') return 'u' + b64url(raw);
    const buf = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    return 'z' + b64url(new Uint8Array(buf));
  }
  async function unpackText(s) {
    const bytes = fromB64url(s.slice(1));
    if (s[0] === 'u') return new TextDecoder().decode(bytes);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  }

  function backupText(withDecks, withCol) {
    const decks = withDecks ? load(DECKS_KEY, []) : [];
    const col = withCol && DA.collection ? DA.collection.get() : null;
    let t = decks.length ? decksToText(decks) : `// EDH Bakery – Sicherung vom ${new Date().toLocaleDateString('de-AT')}\n`;
    if (col) t += collectionToText(col);
    return { text: t, decks: decks.length, cards: col ? col.entries.reduce((s, e) => s + e.qty, 0) : 0 };
  }

  function transferChoice() {
    const d = $('#trDecks'), c = $('#trCol');
    return { decks: !d || d.checked, col: !c || c.checked };
  }

  function renderTransfer() {
    const body = $('#transferBody');
    if (!body) return;
    const decks = load(DECKS_KEY, []);
    const col = DA.collection ? DA.collection.get() : null;
    const cards = col ? col.entries.reduce((s, e) => s + e.qty, 0) : 0;
    body.innerHTML = `
      <h3>Übertragen &amp; Sichern</h3>
      <p class="hint">Bring deine gespeicherten Decks und deine Sammlung auf ein anderes Gerät – ohne Konto. Die Daten stecken im Link bzw. in der Datei und werden nirgendwo hochgeladen.</p>
      <div class="tr-what">
        <label><input type="checkbox" id="trDecks" ${decks.length ? 'checked' : 'disabled'}> Gespeicherte Decks (${decks.length})</label>
        <label><input type="checkbox" id="trCol" ${cards ? 'checked' : 'disabled'}> Sammlung (${cards} Karten)</label>
      </div>
      ${decks.length || cards ? '' : `<p class="mobile-note">Hier ist noch nichts gespeichert, deshalb gibt es nichts zu übertragen.
        Gespeicherte Decks und Sammlung gehören immer zu <b>einem Browser und einer Adresse</b> –
        was du woanders gespeichert hast (z. B. in einem anderen Browser, in der heruntergeladenen Datei oder auf der Webseite), ist hier unter <b>${esc(location.host || 'dieser Datei')}</b> nicht sichtbar.
        Öffne „Übertragen &amp; Sichern“ dort, wo deine Daten liegen, und erzeuge den Link – oder lies hier unten eine Sicherungsdatei ein.</p>`}
      <h4>Auf ein anderes Gerät</h4>
      <p class="hint small">Link erzeugen, <b>an dich selbst</b> schicken (als Nachricht oder Mail) und auf dem anderen Gerät öffnen. Wer den Link hat, kann die Daten übernehmen.</p>
      <div class="actions">
        <button type="button" class="primary" data-tr="link" ${decks.length || cards ? '' : 'disabled'}>Link erzeugen</button>
      </div>
      <div id="trLinkBox" hidden>
        <textarea id="trLink" readonly rows="3"></textarea>
        <div class="actions">
          <button type="button" data-tr="copy">Link kopieren</button>
          ${navigator.share ? '<button type="button" data-tr="share">Teilen …</button>' : ''}
          <span class="hint small" id="trLinkInfo"></span>
        </div>
      </div>
      <h4>Als Datei sichern</h4>
      <p class="hint small">Eine Textdatei mit Decks und Sammlung – zum Aufheben oder Übertragen. „Datei einlesen …“ übernimmt sie wieder (auch einzelne Deck-Exporte).</p>
      <div class="actions">
        <button type="button" data-tr="save" ${decks.length || cards ? '' : 'disabled'}>Als Datei speichern</button>
        <button type="button" data-tr="open">Datei einlesen …</button>
      </div>
      <p class="status" id="transferStatus" role="status" aria-live="polite"></p>`;
  }

  async function makeLink() {
    const ch = transferChoice();
    const b = backupText(ch.decks, ch.col);
    if (!b.decks && !b.cards) { report('Bitte Decks und/oder Sammlung auswählen.', 'error'); return; }
    const base = location.protocol === 'file:' ? ONLINE_URL : location.origin + location.pathname;
    const link = base + '#' + LINK_KEY + '=' + await packText(b.text);
    $('#trLink').value = link;
    $('#trLinkBox').hidden = false;
    $('#trLinkInfo').textContent = `${link.length.toLocaleString('de-AT')} Zeichen` +
      (link.length > MSG_MAX ? ' – sehr lang, manche Messenger kürzen so lange Nachrichten. Besser per Mail schicken oder als Datei sichern.' : '');
    report('', '');
  }

  async function copyLink() {
    const v = $('#trLink').value;
    try { await navigator.clipboard.writeText(v); report('Link kopiert – jetzt an dich selbst schicken und auf dem anderen Gerät öffnen.', 'ok'); }
    catch (e) { $('#trLink').select(); report('Kopieren nicht möglich – bitte den Link markieren und kopieren.', 'error'); }
  }

  function openTransfer() {
    renderTransfer();
    $('#transferDialog').showModal();
  }

  // Link beim Öffnen der Seite übernehmen
  async function checkLinkImport() {
    const m = location.hash.match(new RegExp('^#' + LINK_KEY + '=([A-Za-z0-9_-]+)$'));
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);   // Daten aus der Adresszeile entfernen
    let text;
    try { text = await unpackText(m[1]); }
    catch (e) { alert('Der Link ist unvollständig oder beschädigt. Bitte ganz kopieren oder als Datei übertragen.'); return; }
    if (applyBackup(text, 'Übertragenes Deck', 'dem Link')) {
      alert('Übernommen! ' + $('#status').textContent.replace(/^Übernommen:\s*/, '') + '\n\nDie Decks findest du unter Analyse → „Gespeicherte Decks“, die Sammlung unter „Sammlung“.');
    }
  }

  document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-transfer]')) { ev.preventDefault(); openTransfer(); return; }
    const b = ev.target.closest('[data-tr]');
    if (!b) return;
    const what = b.dataset.tr;
    if (what === 'link') makeLink();
    else if (what === 'copy') copyLink();
    else if (what === 'share') navigator.share({ title: 'EDH Bakery – Übertragung', url: $('#trLink').value }).catch(() => {});
    else if (what === 'save') {
      const ch = transferChoice();
      const bk = backupText(ch.decks, ch.col);
      if (!bk.decks && !bk.cards) { report('Bitte Decks und/oder Sammlung auswählen.', 'error'); return; }
      download(`edh-bakery-sicherung-${new Date().toISOString().slice(0, 10)}.txt`, bk.text);
      report(`Gesichert: ${bk.decks} Deck(s)${bk.cards ? `, Sammlung mit ${bk.cards} Karten` : ''}.`, 'ok');
    } else if (what === 'open') $('#importFile').click();
  });

  $('#exportAllBtn').addEventListener('click', () => {
    const decks = load(DECKS_KEY, []);
    if (decks.length) exportDecks(decks, `edh-bakery-decks-${new Date().toISOString().slice(0, 10)}.txt`);
  });
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (f) importDecks(f);
    ev.target.value = '';
  });

  function saveDeck() {
    const name = ($('#deckName').value || '').trim() || state.commander || 'Unbenanntes Deck';
    state.deckName = name;
    $('#deckName').value = name;
    const decks = load(DECKS_KEY, []);
    const existing = decks.find((d) => d.name === name);
    const entry = {
      id: existing ? existing.id : Date.now().toString(36),
      name, text: state.text, commander: state.commander, partner: state.partner, theme: state.theme, savedAt: Date.now(),
    };
    const rest = decks.filter((d) => d.id !== entry.id);
    store(DECKS_KEY, [entry, ...rest]);
    const wasSaved = state.deckId === entry.id;
    state.deckId = entry.id;
    remember();
    renderSaved();
    if (!wasSaved) refreshDeckActions();   // Café-Knopf, „Liste bearbeiten“, „Tauschen“ / „Ins Deck“ einblenden
    setStatus(`„${name}“ gespeichert.`, 'ok');
  }

  // ---------- Ereignisse ----------
  $('#analyzeBtn').addEventListener('click', () => analyze());

  $('#savedList').addEventListener('click', (ev) => {
    const loadId = ev.target.getAttribute('data-load');
    const delId = ev.target.getAttribute('data-del');
    const exportId = ev.target.getAttribute('data-export');
    const editId = ev.target.getAttribute('data-edit');
    const decks = load(DECKS_KEY, []);
    if (editId) { openEditor(editId); return; }
    if (exportId) {
      const d = decks.find((x) => x.id === exportId);
      if (d) exportDecks([d], `edh-bakery-${fileSafe(d.name)}.txt`);
      return;
    }
    if (loadId) {
      const d = decks.find((x) => x.id === loadId);
      if (!d) return;
      $('#deckInput').value = d.text;
      analyze({ commander: d.commander, partner: d.partner, deckName: d.name, theme: d.theme, deckId: d.id });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (delId) {
      const d = decks.find((x) => x.id === delId);
      if (d && confirm(`„${d.name}“ wirklich löschen?`)) {
        store(DECKS_KEY, decks.filter((x) => x.id !== delId));
        renderSaved();
        if (state.deckId === delId) { state.deckId = ''; remember(); refreshDeckActions(); }
      }
    }
  });

  $('#result').addEventListener('click', (ev) => {
    if (ev.target.closest('#saveBtn')) { saveDeck(); return; }
    if (ev.target.closest('#copyFeedbackBtn')) { copyFeedback('summary'); return; }
    if (ev.target.closest('#copyPromptBtn')) { copyFeedback('prompt'); return; }
    const edit = ev.target.closest('[data-edit]');
    if (edit) { openEditor(edit.getAttribute('data-edit')); return; }
    const swap = ev.target.closest('[data-swap-out]');
    if (swap) {
      const r = findRow(swap.getAttribute('data-swap-out'));
      const inName = swap.getAttribute('data-swap-in');
      if (r && confirm(`„${r.card.name}“ raus, „${inName}“ rein?\n\nDas ändert die gespeicherte Liste – nur hier in der Bakery, nicht in Moxfield.`)) {
        hidePreview();
        swapCard(r, inName, '#budgetPanel');
      }
      return;
    }
    const take = ev.target.closest('[data-take]');
    if (take) { hidePreview(); openTake(take.getAttribute('data-take')); return; }
    const add = ev.target.closest('[data-add]');
    if (add) { hidePreview(); openAdd(add.getAttribute('data-add')); return; }
    const el = ev.target.closest('[data-card]');
    if (el) { hidePreview(); openCard(el.getAttribute('data-card')); }
  });

  $('#result').addEventListener('change', (ev) => {
    if (ev.target.id === 'themeSelect') { state.theme = ev.target.value; remember(); loadSynergy(); return; }
    if (ev.target.id === 'maxPrice') {
      const v = parseFloat(String(ev.target.value).replace(',', '.'));
      state.maxPrice = isNaN(v) ? null : v;
      renderSynergy();
      ensureBudget();
      return;
    }
    if (ev.target.id === 'cmdSelect') { state.commander = ev.target.value; state.theme = ''; }
    else if (ev.target.id === 'partnerSelect') { state.partner = ev.target.value; state.theme = ''; }
    else if (ev.target.id === 'deckName') { state.deckName = ev.target.value.trim(); remember(); return; }
    else return;
    if (state.partner === state.commander) state.partner = '';
    render();
    remember();
  });

  // Dialog schließen: Knopf oder Klick neben die Karte
  const dialog = $('#cardDialog');
  dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (ev) => { if (ev.target === dialog) dialog.close(); });

  // Kartenvorschau beim Darüberfahren (nur mit Maus)
  const preview = $('#hoverPreview');
  const canHover = window.matchMedia('(hover: hover)').matches;
  function hidePreview() { preview.hidden = true; }
  function previewAt(ev, c) {
      if (!canHover || !c || !c.img) { hidePreview(); return; }
      const faces = [c.img, c.imgBack].filter(Boolean);
      const key = faces.join('|');
      if (preview.dataset.key !== key) {
        preview.dataset.key = key;
        preview.innerHTML = faces.map((src) => `<img src="${esc(src)}" alt="">`).join('');
      }
      const w = 240 * faces.length + 6 * (faces.length - 1), h = 335;
      let x = ev.clientX + 24, y = ev.clientY - h / 2;
      if (x + w > window.innerWidth - 8) x = ev.clientX - w - 24;
      y = Math.max(8, Math.min(y, window.innerHeight - h - 8));
      preview.style.left = x + 'px';
      preview.style.top = y + 'px';
      preview.hidden = false;
  }
  if (canHover) {
    $('#result').addEventListener('mousemove', (ev) => {
      const row = ev.target.closest('.card-row, .syn-row');
      if (!row) { hidePreview(); return; }
      previewAt(ev, row.hasAttribute('data-add')
        ? state.addCards.get(row.getAttribute('data-add'))
        : findCard(row.getAttribute('data-card')));
    });
    $('#result').addEventListener('mouseleave', hidePreview);
    window.addEventListener('scroll', hidePreview, { passive: true });
  }

  // ---------- Start ----------
  // Lokal geöffnete Datei am Handy: Die Datei-Vorschau am iPhone (z. B. aus einem Messenger) sperrt Internetabfragen
  // (Scryfall, EDHREC) – deshalb gleich einen klaren Hinweis zeigen statt nur einer Fehlermeldung.
  if (MOBILE_FILE) {
    const note = document.createElement('p');
    note.className = 'mobile-note';
    note.innerHTML = '<b>Am Handy funktioniert diese Datei leider nicht.</b> Die Datei-Vorschau am Handy sperrt die Internetabfragen, die EDH Bakery für Kartendaten braucht. Bitte die Datei am PC oder Laptop öffnen.';
    document.querySelector('main').prepend(note);
  }
  // ---------- Ansichten: Startseite · Analyse · Sammlung ----------
  const VIEW_KEY = 'da.view.v1';
  let lastLoaded = false;     // zuletzt geöffnetes Deck erst laden, wenn die Analyse geöffnet wird
  function showView(view) {
    for (const v of ['start', 'analysis', 'collection']) $('#' + v + 'View').hidden = v !== view;
    $('#viewTabs').hidden = view === 'start';
    document.body.classList.toggle('on-start', view === 'start');   // Startseite: eigener zentrierter Kopf statt Kopfzeile
    for (const b of document.querySelectorAll('#viewTabs [data-view]')) b.classList.toggle('active', b.dataset.view === view);
    hidePreview();
    if (view !== 'start') store(VIEW_KEY, view);
    // Sammlung inzwischen geändert? Dann Analyse neu anzeigen (✓, „Noch zu kaufen“)
    if (view === 'analysis' && state.rows.length && refreshOwned()) render();
    if (view === 'analysis' && !lastLoaded) {
      lastLoaded = true;
      const last = load(LAST_KEY, null);
      if (last && last.text && !state.text) {
        $('#deckInput').value = last.text;
        analyze(last);
      }
    }
    if (view === 'collection' && DA.sammlung) DA.sammlung.show();
    window.scrollTo(0, 0);
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-view]');
    if (b) { ev.preventDefault(); showView(b.dataset.view); }
  });

  // Schnittstelle für den Sammlungs-Bereich (sammlung.js)
  DA.app = {
    esc, eur, mana, priceOf, roleBadge, roleOf, pct, signedPct, canBeCommander, partnerKind, applyCollapsed, previewAt, hidePreview,
    showCard: (r) => showCard(r),
    // für den Feedback-Text: welches Deck ist geladen (Name, Commander, Kartenzahl, Liste)?
    context() {
      const cards = state.rows.reduce((s, r) => s + r.qty, 0);
      const deck = state.rows.length
        ? `${state.deckName || 'ohne Namen'} – ${[state.commander, state.partner].filter(Boolean).join(' + ') || 'kein Commander'} (${cards} Karten)`
        : '';
      return { deck, deckText: state.rows.length ? (state.text || '').trim() : '' };
    },
    // Deckliste (z. B. einen Entwurf) in der Analyse öffnen
    openDeck(text, preset) {
      lastLoaded = true;
      $('#deckInput').value = text;
      showView('analysis');
      analyze(preset || {});
    },
  };

  applyCollapsed();
  renderSaved();
  showView('start');
  const trDialog = $('#transferDialog');
  trDialog.querySelector('.dialog-close').addEventListener('click', () => trDialog.close());
  trDialog.addEventListener('click', (ev) => { if (ev.target === trDialog) trDialog.close(); });
  if (DA.help) DA.help.init();

  // Darstellung Hell/Dunkel (Standard: dunkel), Wahl im Seitenfuß
  const THEME_KEY = 'da.theme.v1';
  function markTheme() {
    const cur = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    document.querySelectorAll('[data-theme-set]').forEach((b) => b.classList.toggle('on', b.dataset.themeSet === cur));
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-theme-set]');
    if (!b) return;
    document.documentElement.dataset.theme = b.dataset.themeSet;
    try { localStorage.setItem(THEME_KEY, b.dataset.themeSet); } catch (e) { /* ignorieren */ }
    markTheme();
  });
  markTheme();
  checkLinkImport();
  window.addEventListener('hashchange', checkLinkImport);   // Link in einem schon offenen Tab
})();
