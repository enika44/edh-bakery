// Oberfläche des Bereichs „Sammlung“: Import, Übersicht, Commander-Finder, Deck-Entwurf.
window.DA = window.DA || {};

DA.sammlung = (function () {
  const C = () => DA.collection;
  const A = () => DA.app;
  const $ = (s) => document.querySelector(s);
  const COLOR_NAMES = { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün' };

  const st = {
    built: false,
    rows: null,          // aufgelöste Sammlung
    notFound: [],
    loading: false,
    finder: null,        // Ergebnisliste
    finderBusy: false,
    stopRef: null,
    draft: null,
    draftMode: 'fill',
    draftBusy: false,
    cardMap: new Map(),  // id -> Zeile/Karte für Dialog und Vorschau
    bracket: (() => { try { return Number(localStorage.getItem('da.colbracket.v1')) || null; } catch (e) { return null; } })(),
  };

  function setBracket(b) {
    st.bracket = Number(b) || null;
    try { localStorage.setItem('da.colbracket.v1', String(st.bracket || '')); } catch (e) { /* ignorieren */ }
    if (st.draft) makeDraft(st.draft.commander.name);
  }

  function bracketSelect() {
    const B = C().BRACKETS;
    const tips = { '': 'Karten nach allen Decks', 1: 'keine Game Changer', 2: 'keine Game Changer', 3: 'höchstens 3 Game Changer', 4: 'Game Changer frei', 5: 'Game Changer frei' };
    const btn = (v, num, name) => `<button type="button" data-bracket="${v}" class="${v ? 'b' + v : 'b0'}${(Number(v) || null) === st.bracket ? ' on' : ''}"
      title="${esc((v ? 'Bracket ' + B[v].label : 'Alle Brackets') + ' – ' + tips[v])}"><b>${num}</b> ${esc(name)}</button>`;
    return `<div class="draft-opts"><span class="opt-title">Bracket</span>
      <div class="ladder">${btn('', '–', 'Alle')}${Object.keys(B).map((k) => btn(k, k, B[k].label.replace(/^\d+ – /, ''))).join('')}</div></div>`;
  }

  const esc = (s) => A().esc(s);
  const eur = (n) => A().eur(n);

  function build() {
    if (st.built) return;
    st.built = true;
    $('#collectionView').innerHTML = `
      <section class="panel collapsible" id="colImportPanel">
        <h2>Sammlung</h2>
        <p class="hint">CSV-Export aus <b>Moxfield</b> (Collection → Export) oder <b>ManaBox</b> (Sammlung → Export als CSV) hier importieren –
          das Format wird automatisch erkannt (eine Textliste im Moxfield-Format geht auch). Ein neuer Import ersetzt die bisherige Sammlung.
          Die Sammlung bleibt nur in diesem Browser.</p>
        <div class="actions">
          <button id="colImportBtn" class="primary" type="button">Sammlung importieren …</button>
          <input type="file" id="colFile" accept=".csv,.txt,text/csv,text/plain" hidden>
          <button id="colClearBtn" class="small danger" type="button" hidden>Sammlung entfernen</button>
          <span id="colStatus" class="status" role="status" aria-live="polite"></span>
        </div>
      </section>
      <section class="panel collapsible" id="colOverviewPanel" hidden></section>
      <section class="panel collapsible" id="colFinderPanel" hidden></section>
      <section class="panel collapsible" id="colDraftPanel" hidden></section>`;

    $('#colImportBtn').addEventListener('click', () => $('#colFile').click());
    $('#colFile').addEventListener('change', (ev) => {
      const f = ev.target.files[0];
      ev.target.value = '';
      if (f) importFile(f);
    });
    $('#colClearBtn').addEventListener('click', () => {
      if (!confirm('Sammlung wirklich aus diesem Browser entfernen?')) return;
      C().clear();
      Object.assign(st, { rows: null, finder: null, draft: null });
      render();
      status('Sammlung entfernt.', 'ok');
    });

    const view = $('#collectionView');
    view.addEventListener('click', onClick);
    view.addEventListener('change', (ev) => {
      if (ev.target.name === 'draftMode') { st.draftMode = ev.target.value; if (st.draft) makeDraft(st.draft.commander.name); }
      if (ev.target.name === 'draftBracket') setBracket(ev.target.value);
    });
    view.addEventListener('mousemove', (ev) => {
      const row = ev.target.closest('[data-cid]');
      if (!row) { A().hidePreview(); return; }
      const x = st.cardMap.get(row.dataset.cid);
      A().previewAt(ev, x && x.card);
    });
    view.addEventListener('mouseleave', () => A().hidePreview());
    A().applyCollapsed();
  }

  function status(msg, kind) {
    const el = $('#colStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  // ---------- Import / Laden ----------
  function importFile(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      const entries = C().parse(String(reader.result || ''));
      if (!entries.length) { status('In der Datei wurden keine Karten erkannt.', 'error'); return; }
      try { C().save(entries, file.name); }
      catch (e) { status(e.message, 'error'); return; }
      Object.assign(st, { rows: null, finder: null, draft: null });
      await loadRows();
    };
    reader.readAsText(file);
  }

  async function loadRows() {
    const data = C().get();
    if (!data) { render(); return; }
    if (st.loading) return;
    st.loading = true;
    $('#colImportBtn').disabled = true;
    status('Lade Kartendaten von Scryfall …');
    try {
      const { rows, notFound, dupes } = await C().resolve(data, (done, total) => status(`Lade Kartendaten von Scryfall … ${done}/${total}`));
      st.rows = rows;
      st.notFound = notFound;
      st.dupes = dupes;
      st.finder = C().cachedFinder();
      const n = rows.reduce((s, r) => s + r.qty, 0);
      status(`${n} Karten geladen` + (dupes ? ` (${dupes} doppelte ignoriert)` : '') + '.' + (notFound.length ? ` ${notFound.length} nicht gefunden.` : ''), notFound.length ? 'error' : 'ok');
    } catch (e) {
      status('Fehler: ' + e.message, 'error');
    } finally {
      st.loading = false;
      $('#colImportBtn').disabled = false;
      render();
    }
  }

  // ---------- Darstellung ----------
  function priceRow(r) { const p = A().priceOf(r); return p == null ? 0 : p * r.qty; }

  function cardRow(id, card, right, badges) { return `<li>${cardBtn(id, card, right, badges)}</li>`; }
  function cardBtn(id, card, right, badges) {
    return `<button class="syn-row" type="button" data-cid="${esc(id)}">
      ${card.imgSmall ? `<img src="${esc(card.imgSmall)}" alt="" loading="lazy">` : '<span></span>'}
      <span class="syn-text"><span class="nm">${esc(card.name)}</span>${badges ? `<span class="badges">${badges}</span>` : ''}</span>
      <span class="pr">${right || ''}</span>
    </button>`;
  }

  function render() {
    const data = C().get();
    $('#colClearBtn').hidden = !data;
    $('#colImportBtn').textContent = data ? 'Neu importieren …' : 'Sammlung importieren …';
    st.cardMap.clear();
    renderOverview();
    renderFinder();
    renderDraft();
    A().applyCollapsed();
  }

  function renderOverview() {
    const el = $('#colOverviewPanel');
    const data = C().get();
    if (!st.rows || !data) { el.hidden = true; return; }
    el.hidden = false;
    const rows = st.rows;
    const total = rows.reduce((s, r) => s + r.qty, 0);
    const idx = C().index(rows);
    const value = rows.reduce((s, r) => s + priceRow(r), 0);
    const colors = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
    for (const v of idx.values()) {
      const ci = v.card.colorIdentity || [];
      if (!ci.length) colors.C++;
      for (const c of ci) colors[c]++;
    }
    const top = rows.slice().sort((a, b) => priceRow(b) - priceRow(a)).slice(0, 10);
    const cmds = [...idx.values()].map((v) => v.rows[0])
      .filter((r) => A().canBeCommander(r.card) && !/Background/.test(r.card.typeLine) && r.card.legal === 'legal')
      .sort((a, b) => a.card.name.localeCompare(b.card.name));
    top.forEach((r) => st.cardMap.set('t' + r.id, { ...r, edhFor: null }));
    cmds.forEach((r) => st.cardMap.set('k' + r.id, { ...r, edhFor: null }));

    el.innerHTML = `
      <h2>Übersicht</h2>
      <div class="stats">
        <div class="stat"><div class="label">Karten</div><div class="value">${total}</div></div>
        <div class="stat"><div class="label">Wert (Cardmarket)</div><div class="value">${eur(value)}</div></div>
        <div class="stat"><div class="label">Mögliche Commander</div><div class="value">${cmds.length}</div></div>
      </div>
      <p class="hint small">Importiert: ${esc(data.name)} · ${new Date(data.importedAt).toLocaleDateString('de-AT')}
        ${st.dupes ? ` · ${st.dupes} doppelte Karten ignoriert (jede Karte zählt einmal, die wertvollste Version)` : ''} · Standardländer werden nicht gezählt
        ${st.notFound.length ? ` · <span class="inexact">nicht gefunden: ${st.notFound.map((e) => esc(e.name)).join(', ')}</span>` : ''}</p>
      <div class="col-colors">${['W', 'U', 'B', 'R', 'G', 'C'].map((c) => `
        <span class="col-color" title="${c === 'C' ? 'Farblos' : COLOR_NAMES[c]}: ${colors[c]} verschiedene Karten">
          ${c === 'C' ? A().mana('{C}') : A().mana('{' + c + '}')} ${colors[c]}</span>`).join('')}</div>
      <div class="syn-grid">
        <div>
          <h3>Wertvollste Karten</h3>
          <ul class="syn-list">${top.map((r) => cardRow('t' + r.id, r.card, eur(priceRow(r)),
            r.finish !== 'nonfoil' ? '<span class="badge">Foil</span>' : '')).join('')}</ul>
        </div>
        <div>
          <h3>Deine möglichen Commander (${cmds.length})</h3>
          <p class="hint small">Klick auf „Entwurf“ baut ein Deck aus deiner Sammlung.</p>
          <ul class="syn-list col-cmds">${cmds.map((r) => `<li class="col-cmd">${cardBtn('k' + r.id, r.card, r.card.colorIdentity.length ? A().mana(r.card.colorIdentity.map((c) => '{' + c + '}').join('')) : '')}
            <button class="small" type="button" data-draft="${esc(r.card.name)}">Entwurf</button></li>`).join('') || '<li class="hint">Keine legendären Kreaturen gefunden.</li>'}</ul>
        </div>
      </div>`;
  }

  function renderFinder() {
    const el = $('#colFinderPanel');
    if (!st.rows) { el.hidden = true; return; }
    el.hidden = false;
    const res = st.finder;
    el.innerHTML = `
      <div class="panel-head"><h2>Commander-Finder</h2>
        ${res && !st.finderBusy ? '<button class="small" type="button" data-finder="run">Neu suchen</button>' : ''}</div>
      <p class="hint">Sucht Commander, die zu <b>deinen Karten</b> passen – eigene und solche, die du noch nicht hast.
        Dazu wird für deine besonderen Karten bei EDHREC nachgesehen, in welchen Commander-Decks sie gespielt werden;
        die häufigsten Treffer werden dann mit deiner ganzen Sammlung verglichen.</p>
      ${st.finderBusy
        ? `<div class="actions"><span class="status" id="finderStatus">Starte …</span>
            <button class="small" type="button" data-finder="stop">Abbrechen</button></div>
           <div class="progress"><div id="finderBar" style="width:0%"></div></div>`
        : !res ? `<div class="actions"><button class="primary" type="button" data-finder="run">Passende Commander suchen</button>
            <span class="hint small">Dauert beim ersten Mal 1–2 Minuten, danach ist das Ergebnis 3 Tage gespeichert.</span></div>` : ''}
      ${res && !st.finderBusy ? finderTable(res) : ''}`;
    if (res && !st.finderBusy) loadFinderCards();
  }

  function finderTable(res) {
    if (!res.length) return '<p class="hint">Keine passenden Commander gefunden.</p>';
    return `
      <div class="table-wrap"><table class="finder">
        <thead><tr>
          <th>Commander</th>
          <th title="Anteil der 100 wichtigsten Karten dieses Commanders (gewichtet nach Spielrate und Synergie), die du besitzt">Passung</th>
          <th title="Kernkarten: in ≥ 40 % der Decks und deutlich häufiger als anderswo">Kernkarten</th>
          <th title="Karten, die in mindestens 20 % der Decks dieses Commanders stecken">Typische Karten</th>
          <th title="Alle deine Karten, die EDHREC für diesen Commander listet">Deine Karten</th>
          <th></th>
        </tr></thead>
        <tbody>${res.map((r, i) => {
          const x = finderCard(r);
          if (x) st.cardMap.set('f' + i, x);
          return `<tr>
          <td><div class="finder-cmd">
            ${x ? `<button class="syn-row" type="button" data-cid="f${i}">
              ${x.card.imgSmall ? `<img src="${esc(x.card.imgSmall)}" alt="" loading="lazy">` : '<span></span>'}
              <span class="syn-text"><span class="nm">${esc(r.name)}</span></span>
              <span class="pr">${A().mana((x.card.colorIdentity || []).map((c) => '{' + c + '}').join(''))}</span></button>`
              : `<span class="nm">${esc(r.name)}</span>`}
            </div>
            ${r.ownsCommander ? `<span class="badge pos" title="Diesen Commander hast du in der Sammlung">${DA.icon('circle-check-big')} vorhanden</span>` : ''}
            <span class="hint small">${r.decks ? r.decks.toLocaleString('de-AT') + ' Decks auf ' : ''}<a href="https://edhrec.com/commanders/${esc(r.slug)}" target="_blank" rel="noopener">EDHREC</a></span></td>
          <td><div class="meter" title="${Math.round(r.score * 100)} %"><div style="width:${Math.round(r.score * 100)}%"></div></div>
            <span class="num">${Math.round(r.score * 100)} %</span></td>
          <td class="num">${r.coreOwned} / ${r.core}</td>
          <td class="num">${r.typicalOwned} / ${r.typical}</td>
          <td class="num">${r.owned}</td>
          <td><button class="small" type="button" data-draft="${esc(r.name)}">Entwurf</button></td>
        </tr>`; }).join('')}</tbody>
      </table></div>
      <p class="hint small">Sortiert nach Passung. „Entwurf“ baut daraus ein Deck – die fehlenden Karten und ihr Preis stehen dann dabei.</p>`;
  }

  // Kartendaten der Commander im Finder: eigene Version aus der Sammlung, sonst Standardversion von Scryfall
  const finderCards = new Map();   // Name -> Karte (nicht vorhandene Commander)
  let finderLoading = false;
  function finderCard(r) {
    const own = st.rows && C().index(st.rows).get(C().keyName(r.name));
    if (own) return { ...own.rows[0], edhFor: null };
    const c = finderCards.get(r.name);
    return c ? { card: c, qty: 1, finish: 'nonfoil', set: null, exact: true, edhFor: null } : null;
  }
  async function loadFinderCards() {
    const res = st.finder;
    if (!res || finderLoading) return;
    const owned = C().index(st.rows || []);
    const need = res.filter((r) => !finderCards.has(r.name) && !owned.has(C().keyName(r.name)));
    if (!need.length) return;
    need.forEach((r) => finderCards.set(r.name, null));     // nur einmal versuchen
    finderLoading = true;
    try {
      const ents = need.map((r, i) => ({ qty: 1, name: r.name, set: null, cn: null, finish: 'nonfoil', key: 'f' + i }));
      const { found } = await DA.scryfall.resolveEntries(ents);
      need.forEach((r, i) => { const h = found.get('f' + i); if (h) finderCards.set(r.name, h.card); });
    } catch (e) { /* ohne Vorschau weiter */ }
    finally { finderLoading = false; }
    if (!st.finderBusy) renderFinder();
  }

  async function runFinder() {
    if (st.finderBusy || !st.rows) return;
    st.finderBusy = true;
    st.stopRef = { stop: false };
    renderFinder();
    try {
      const res = await C().findCommanders(st.rows, (text, done, total) => {
        const s = $('#finderStatus'), b = $('#finderBar');
        if (s) s.textContent = `${text} … ${done}/${total}`;
        if (b) b.style.width = Math.round(done / total * 100) + '%';
      }, st.stopRef);
      st.finder = st.stopRef.stop ? st.finder : res;
    } catch (e) {
      status('Commander-Finder: ' + e.message, 'error');
    } finally {
      st.finderBusy = false;
      renderFinder();
    }
  }

  // ---------- Deck-Entwurf ----------
  async function makeDraft(name) {
    if (st.draftBusy) return;
    st.draftBusy = true;
    const el = $('#colDraftPanel');
    // gleicher Commander (nur Auswahl geändert): Inhalt stehen lassen, damit die Seite nicht springt
    const same = st.draft && st.draft.commander.name === name && !el.hidden;
    el.hidden = false;
    el.classList.remove('collapsed');
    if (same) {
      el.classList.add('busy');
      const s = $('#draftStatus');
      if (s) { s.textContent = 'Baue Entwurf neu …'; s.className = 'status'; }
    } else {
      el.innerHTML = `<h2>Deck-Entwurf</h2><p class="status">Baue Entwurf für ${esc(name)} …</p>`;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    try {
      st.draft = await C().draft(name, st.rows, st.draftMode, null, st.bracket);
    } catch (e) {
      st.draft = null;
      el.innerHTML = `<h2>Deck-Entwurf</h2><p class="status error">Fehler: ${esc(e.message)}</p>`;
      return;
    } finally {
      st.draftBusy = false;
      el.classList.remove('busy');
    }
    renderDraft();
  }

  function renderDraft() {
    const el = $('#colDraftPanel');
    const d = st.draft;
    if (!d || !st.rows) { if (!st.draftBusy) el.hidden = true; return; }
    el.hidden = false;
    const name = d.commander.name;
    const entry = (e) => e || null;
    const own = d.spells.length + d.lands.length + (d.cmdOwnedRow ? 1 : 0);
    const missingCost = d.missing.reduce((s, m) => s + (m.card.eur != null ? m.card.eur : m.card.eurFoil || 0), 0)
      + (d.cmdOwnedRow ? 0 : (d.commander.eur || 0));
    const ownValue = d.spells.reduce((s, x) => s + (A().priceOf(x.v.rows[0]) || 0), 0)
      + d.lands.reduce((s, x) => s + (A().priceOf(x.v.rows[0]) || 0), 0);
    const basicsN = d.basics.reduce((s, b) => s + b.qty, 0);

    // Karten für Dialog/Vorschau merken
    const reg = (id, r, e) => { st.cardMap.set(id, { ...r, edhFor: name, edhEntry: entry(e) }); return id; };
    const ownRow = (x, i, p) => cardRow(reg(p + i, x.v.rows[0], x.e), x.v.card, eur(A().priceOf(x.v.rows[0])), A().roleBadge(x.e, x.v.card));
    const missRow = (m, i) => cardRow(reg('m' + i, { card: m.card, qty: 1, finish: 'nonfoil', set: null, exact: true }, m.e),
      m.card, eur(m.card.eur != null ? m.card.eur : m.card.eurFoil), A().roleBadge(m.e, m.card)
        + (m.replaces ? `<span class="badge swap" title="Ersetzt deine Karte ${esc(m.replaces.v.card.name)} (Passt kaum)">statt ${esc(m.replaces.v.card.name)}</span>` : ''));
    reg('cmd', d.cmdOwnedRow || { card: d.commander, qty: 1, finish: 'nonfoil', set: null, exact: true }, null);

    const shortBy = 99 - (d.total - 1);
    el.innerHTML = `
      <div class="panel-head"><h2>Deck-Entwurf: ${esc(name)}</h2>
        <button class="small" type="button" data-draft-close>Schließen</button></div>
      <div class="draft-head">
        <ul class="syn-list draft-cmd">${cardRow('cmd', d.commander, d.cmdOwnedRow ? `<span class="own">${DA.icon('circle-check-big')}</span> vorhanden` : 'fehlt · ' + eur(d.commander.eur))}</ul>
        <div class="draft-opts"><span class="opt-title">Karten</span>
          <div class="seg">
            <button type="button" data-mode="fill" class="${d.mode === 'fill' ? 'on' : ''}" title="„Passt kaum“-Karten durch bessere, noch fehlende Karten ersetzen und Lücken füllen">Mit Verbesserungen</button>
            <button type="button" data-mode="own" class="${d.mode === 'own' ? 'on' : ''}" title="Nur Karten, die du schon hast">Nur meine Sammlung</button>
          </div></div>
        ${bracketSelect()}
      </div>
      <div class="stats">
        <div class="stat"><div class="label">Aus deiner Sammlung</div><div class="value">${own}</div></div>
        <div class="stat"><div class="label">Fehlt noch</div><div class="value">${d.missing.length + (d.cmdOwnedRow ? 0 : 1)}</div></div>
        <div class="stat"><div class="label">Noch zu kaufen (ca.)</div><div class="value">${eur(missingCost)}</div></div>
        <div class="stat"><div class="label">Wert deiner Karten</div><div class="value">${eur(ownValue)}</div></div>
      </div>
      ${shortBy > 0 ? `<p class="hint">Es fehlen noch <b>${shortBy}</b> Karten bis 100 – ${d.mode === 'own' ? 'deine Sammlung hat nicht genug passende Karten in diesen Farben. Mit „auffüllen“ werden die wichtigsten fehlenden Karten ergänzt.' : 'EDHREC listet nicht genug weitere Karten.'}</p>` : ''}
      <div class="actions">
        <button class="primary" type="button" data-draft-open>In der Analyse öffnen</button>
        <button type="button" data-draft-copy>Liste kopieren (Moxfield)</button>
        <span class="status" id="draftStatus"></span>
      </div>
      <div class="syn-grid">
        <div>
          <h3>Aus deiner Sammlung (${d.spells.length})</h3>
          <p class="hint small">Sortiert nach Spielrate und Synergie bei EDHREC${d.mode === 'own' ? '; danach weitere eigene Karten in diesen Farben' : ''}.</p>
          <ul class="syn-list">${d.spells.map((x, i) => ownRow(x, i, 's')).join('')}</ul>
        </div>
        <div>
          ${d.missing.length ? `<h3>Fehlt (${d.missing.length})</h3>
            <p class="hint small">Die wichtigsten Karten für ${esc(name)}, die du noch nicht hast.
              ${d.missing.some((m) => m.replaces) ? `${d.missing.filter((m) => m.replaces).length} davon ersetzen eigene Karten, die kaum zum Commander passen („statt …“).` : ''}</p>
            <ul class="syn-list">${d.missing.map(missRow).join('')}</ul>` : ''}
          <h3>Länder (${d.lands.length + basicsN} von ${d.landTarget})</h3>
          <p class="hint small">Eigene Länder, die EDHREC für diesen Commander listet, dazu Standardländer nach Farbbedarf.</p>
          <ul class="syn-list">${d.lands.map((x, i) => ownRow(x, i, 'l')).join('')}
            ${d.basics.map((b) => `<li class="basic-row"><span>${b.qty} × ${esc(b.name)}</span></li>`).join('')}</ul>
        </div>
      </div>`;
  }

  async function copyDraft() {
    const text = C().draftText(st.draft);
    const s = $('#draftStatus');
    try { await navigator.clipboard.writeText(text); s.textContent = 'Kopiert – in Moxfield unter „Import“ einfügen.'; s.className = 'status ok'; }
    catch (e) { s.textContent = 'Kopieren nicht möglich.'; s.className = 'status error'; }
  }

  function onClick(ev) {
    const t = ev.target;
    const f = t.closest('[data-finder]');
    if (f) { if (f.dataset.finder === 'stop') { if (st.stopRef) st.stopRef.stop = true; } else runFinder(); return; }
    const md = t.closest('[data-mode]');
    if (md) { if (md.dataset.mode !== st.draftMode) { st.draftMode = md.dataset.mode; if (st.draft) makeDraft(st.draft.commander.name); } return; }
    const bk = t.closest('[data-bracket]');
    if (bk) { if ((Number(bk.dataset.bracket) || null) !== st.bracket) setBracket(bk.dataset.bracket); return; }
    const dr = t.closest('[data-draft]');
    if (dr) { makeDraft(dr.dataset.draft); return; }
    if (t.closest('[data-draft-close]')) { st.draft = null; renderDraft(); return; }
    if (t.closest('[data-draft-copy]')) { copyDraft(); return; }
    if (t.closest('[data-draft-open]')) {
      const d = st.draft;
      A().openDeck(C().draftText(d), { commander: d.commander.name, deckName: 'Entwurf: ' + d.commander.name + (d.bracket ? ' (Bracket ' + d.bracket + ')' : '') });
      return;
    }
    const row = t.closest('[data-cid]');
    if (row) { const x = st.cardMap.get(row.dataset.cid); if (x) A().showCard(x); }
  }

  // beim Öffnen des Bereichs
  function show() {
    build();
    if (C().get() && !st.rows && !st.loading) loadRows();
    else render();
  }

  // Sammlung wurde von außen ersetzt (z. B. „Übertragen & Sichern“): neu laden, wenn der Bereich offen ist
  function reload() {
    Object.assign(st, { rows: null, finder: null, draft: null });
    if (st.built && !$('#collectionView').hidden) show();
  }

  return { show, reload };
})();
