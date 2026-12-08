// Token Radar v2's dashboard page. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the peer-calibrated board: summary cards, filters, a sortable pre-token table, a
// live-token table set apart, and a detail dialog per protocol with the model's own inputs and
// the farm plan. No network: every byte it shows is in data.js, and every number it recomputes
// uses the same arithmetic lib/model.ts used to write board.json.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA) {
    app.textContent = 'No radar data: run main.ts so data.js sits beside this page.';
    return;
  }
  var state = { q: '', category: 'all', chain: 'all', verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var NONE = '__none__';

  function group(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + group(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(x) {
    if (x === null || x === undefined || !isFinite(x)) return 'n/a';
    return 'x' + x.toFixed(2);
  }
  function medianOf(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    if (s.length === 0) return 0;
    var mid = s.length >> 1;
    return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

/*FARM-START*/
  // The farm plan derivation is the same one lib/model.ts writes into board.json: category,
  // chains, TVL and age decide the action, the capital, the hold and every cost and time.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', borrow a small amount against it, and keep both positions open.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small long and one small short.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged') >= 0 || c.indexOf('liquidity') >= 0) return "Provide $" + capital + " of liquidity to " + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and spend the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('synthetic') >= 0) return 'Mint $' + capital + ' of a synthetic asset from ' + name + ' on ' + chain + ' and keep the collateral locked.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' on ' + name + ' and place one position in a market that resolves soon.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('curators') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares.';
    if (c.indexOf('yield') >= 0 || c.indexOf('aggregator') >= 0) return "Deposit $" + capital + " into " + name + "'s main vault on " + chain + ' and let the rewards compound.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold the shares.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of " + name + "'s tokenized yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy for the full term.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ', use its main feature once, and keep the position open.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Borrow a little against your supply, hold it two days, and repay.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Open and close one small position so fees and volume register.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged') >= 0 || c.indexOf('liquidity') >= 0) return 'Swap a small amount through the pool and add a little more liquidity.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a small amount back again and spend it in the destination app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Add a small amount to the stake and restake any rewards.';
    if (c.indexOf('prediction') >= 0) return 'Enter one more small market and comment or vote once.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('curators') >= 0) return 'Move a small amount between vaults or vote on a live proposal.';
    if (c.indexOf('yield') >= 0 || c.indexOf('aggregator') >= 0) return 'Deposit a little more and harvest or restake the rewards.';
    if (c.indexOf('synthetic') >= 0) return 'Mint a small amount of a second synthetic asset.';
    if (c.indexOf('stable') >= 0) return 'Mint and redeem a small amount so both sides of the peg register.';
    return "Make one deposit, borrow, swap or vote on the protocol's own page.";
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var action = actionFor(p, capital, chain);
    var weekly = weeklyFor(p);
    return [
      { text: 'Open a fresh wallet that holds only the funds you plan to farm, fund it from your main wallet, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: action, cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Once a week, ' + weekly.charAt(0).toLowerCase() + weekly.slice(1), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot window.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes there.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction hash in a farm log so you can repeat the position or unwind it cleanly.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }
/*FARM-END*/

  // The model, recomputed in the page from the row's own snapshot figures and DATA.peer — the
  // same arithmetic lib/model.ts ran, so the dialog can state whether board.json agrees.
  function peerInfoOf(row) {
    var peer = DATA.peer;
    var m = DATA.model;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var fitted = Math.pow(10, peer.intercept + peer.slope * Math.log10(Math.max(row.tvl_usd, 1)));
    var mult = row.peer_multiple;
    var catEntry = null;
    for (var i = 0; i < peer.category_multiples.length; i++) {
      if (peer.category_multiples[i].category === row.category) catEntry = peer.category_multiples[i];
    }
    if (mult === null || mult === undefined) mult = catEntry ? catEntry.median_multiple : peer.global_multiple;
    var peerVal = mult * row.tvl_usd;
    var base = Math.sqrt(fitted * peerVal);
    var implied = Math.max(1, Math.round(base * growthMult * maturity));
    return { growthPct: growth, growthMult: growthMult, maturity: maturity, fitted: fitted, peerMultiple: mult, catEntry: catEntry, peerVal: peerVal, base: base, implied: implied };
  }
  function bandOf(implied) {
    var sdTotal = Math.sqrt(DATA.peer.residual_sd * DATA.peer.residual_sd + 0.15 * 0.15);
    var low = Math.max(1, Math.round(implied * Math.exp(-1.2816 * sdTotal)));
    var high = Math.max(low + 1, Math.round(implied * Math.exp(1.2816 * sdTotal)));
    return { low: low, high: high };
  }
  function verdictOf(row, band) {
    if (band.low >= row.tvl_usd) return 'worth';
    if (band.high >= row.tvl_usd) return 'marginal';
    return 'skip';
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q') !== null) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('verdict')) state.verdict = params.get('verdict');
    if (params.get('tab')) state.tab = params.get('tab') === 'live' ? 'live' : 'pre-token';
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.verdict !== 'all') params.set('verdict', state.verdict);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function matchesCommon(r) {
    if (state.category !== 'all' && (r.category || NONE) !== state.category) return false;
    if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
    var q = state.q.trim().toLowerCase();
    if (!q) return true;
    var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  function filteredRows() {
    return DATA.rows.filter(function (r) {
      if (!matchesCommon(r)) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      return true;
    });
  }
  function filteredLive() {
    return DATA.live.filter(matchesCommon);
  }
  function sortedRows(list) {
    var key = state.sort;
    function value(r) {
      if (key === 'name') return r.name.toLowerCase();
      if (key === 'tvl') return r.tvl_usd;
      if (key === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
      if (key === 'age') return r.age_days === null ? Infinity : r.age_days;
      if (key === 'multiple') return r.multiple;
      return r.implied_value_usd;
    }
    return list.slice().sort(function (a, b) {
      var av = value(a); var bv = value(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function uniqueSorted(values) {
    var seen = {};
    var out = [];
    values.forEach(function (v) { if (v !== null && v !== undefined && !seen[v]) { seen[v] = true; out.push(v); } });
    return out.sort();
  }

  function card(label, value, small) {
    return el('div', { class: 'card' }, el('span', { text: label }), el('b', { text: value }), small ? el('small', { text: small }) : null);
  }
  function headerBar() {
    var srcName = (DATA.source || '').split(' http')[0] || 'protocol index';
    return el('header', { class: 'top' },
      el('div', null,
        el('div', { class: 'brand-eyebrow', text: 'make.fun token-radar-01' }),
        el('h1', { text: 'Token Radar v2' }),
        el('p', { class: 'top-sub', text: 'Pre-token protocols ranked by a peer-calibrated implied value: what each token would be worth if its own record stayed as it is. A model estimate, not a promise that a token will exist.' })
      ),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { text: srcName }),
        el('span', { class: 'chip-model', text: DATA.model_version + ' model' })
      )
    );
  }
  function summaryCards() {
    var peer = DATA.peer;
    var totals = DATA.totals;
    var covered = DATA.watchlist_covered !== undefined ? DATA.watchlist_covered : DATA.watchlist_size;
    var medMult = medianOf(DATA.rows.map(function (r) { return r.multiple; }));
    var verdictCard = el('div', { class: 'card' },
      el('span', { text: 'Verdicts' }),
      el('div', { class: 'vrow' },
        el('span', { class: 'v-worth' }, el('b', { class: 'num', text: String(totals.worth) }), el('i', { text: 'worth' })),
        el('span', { class: 'v-marginal' }, el('b', { class: 'num', text: String(totals.marginal) }), el('i', { text: 'marginal' })),
        el('span', { class: 'v-skip' }, el('b', { class: 'num', text: String(totals.skip) }), el('i', { text: 'skip' }))
      ),
      el('small', { text: 'band vs TVL, see model below' })
    );
    return el('section', { class: 'cards', 'aria-label': 'Summary' },
      card('Watchlist covered', covered + ' / ' + DATA.watchlist_size, 'every watchlist slug is ranked'),
      card('Rows scored', String(DATA.board_size), DATA.early_size + ' early below the $' + Math.round(DATA.floor_usd / 1e6) + 'M floor'),
      card('Total implied value', fmtUsd(totals.implied_usd), '$' + group(totals.implied_usd) + ' across the board'),
      verdictCard,
      card('Median multiple', fmtMult(medMult), 'implied value per $1 of TVL'),
      card('Peer fit', 'r2 ' + peer.r2.toFixed(2), 'slope ' + peer.slope.toFixed(2) + ' on ' + peer.traded_n + ' traded')
    );
  }
  function selectField(id, label, options, current, onChange) {
    var sel = el('select', { id: id, 'aria-label': label },
      options.map(function (o) { return el('option', { value: o.value, text: o.label, selected: o.value === current ? 'selected' : null }); })
    );
    sel.addEventListener('change', function () { onChange(sel.value); });
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), sel);
  }
  function controls() {
    var categories = uniqueSorted(DATA.rows.map(function (r) { return r.category; })).map(function (c) { return { value: c, label: c }; });
    if (DATA.rows.some(function (r) { return r.category === null; })) categories.push({ value: NONE, label: 'No category' });
    var chains = uniqueSorted(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, [])).map(function (c) { return { value: c, label: c }; });
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(true); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var shown = state.tab === 'pre-token' ? filteredRows().length : filteredLive().length;
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      selectField('category', 'Category', [{ value: 'all', label: 'All categories' }].concat(categories), state.category, function (v) { state.category = v; writeHash(); render(); }),
      selectField('chain', 'Chain', [{ value: 'all', label: 'All chains' }].concat(chains), state.chain, function (v) { state.chain = v; writeHash(); render(); }),
      selectField('verdict', 'Verdict', [
        { value: 'all', label: 'All verdicts' },
        { value: 'worth', label: 'Worth' },
        { value: 'marginal', label: 'Marginal' },
        { value: 'skip', label: 'Skip' }
      ], state.verdict, function (v) { state.verdict = v; writeHash(); render(); }),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('button', { class: 'button', type: 'button', text: 'Reset', onclick: function () {
        state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.tab = 'pre-token';
        if (dialog.open) dialog.close();
        state.selected = null; writeHash(); render();
      } }),
      el('span', { class: 'count', text: shown + (state.tab === 'pre-token' ? ' pre-token rows shown' : ' live-token protocols shown') })
    );
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ▾' : ' ▴' }) : null
      )
    );
  }
  function verdictChip(v) {
    return el('span', { class: 'vchip ' + v, text: v });
  }
  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches those filters' }),
        el('p', { text: 'Clear the search or pick another category, chain or verdict to see the board again.' }),
        el('button', { class: 'button', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; writeHash(); render(); } })
      ));
    }
    var maxImplied = 1;
    DATA.rows.forEach(function (r) { if (r.implied_value_usd > maxImplied) maxImplied = r.implied_value_usd; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'class': 'clickable', 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rankcell', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: ((r.category || 'No category') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'unnamed chain')) })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtMult(r.multiple) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', { class: 'num bandcell', text: fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) }),
        el('td', null, verdictChip(r.verdict))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'grid' },
          el('caption', { class: 'sub', text: 'Pre-token protocols ranked by peer-calibrated implied value. Select a row for its model inputs and farm plan. Rank is the board order; the table itself sorts how you like.' }),
          el('colgroup', null, ['4.5%', '19%', '8.5%', '8%', '6%', '7.5%', '17%', '17%', '12.5%'].map(function (w) { return el('col', { style: 'width:' + w }); })),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d growth'),
            sortHeader('age', 'Age'),
            sortHeader('multiple', 'Multiple'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Band (80%)' }),
            el('th', { scope: 'col', text: 'Verdict' })
          )),
          tbody
        )
      )
    );
  }
  function liveTable() {
    var list = filteredLive();
    var tbody = el('tbody');
    list.forEach(function (r, i) {
      var mult = r.tvl_usd > 0 && r.mcap_usd !== null ? r.mcap_usd / r.tvl_usd : null;
      tbody.appendChild(el('tr', null,
        el('td', { class: 'rankcell', text: String(i + 1) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: ((r.category || 'No category') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'unnamed chain')) })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: fmtMult(mult) }),
        el('td', null, el('span', { class: 'vchip live', text: 'trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'grid' },
          el('caption', { class: 'sub', text: 'Live token: these protocols already trade, so their market cap is a market fact, not a model estimate. They are set aside from the pre-token ranking above — and they are the peers that calibrated it: ' + DATA.peer.traded_n + ' traded protocols, global multiple ' + fmtMult(DATA.peer.global_multiple) + '.' }),
          el('colgroup', null, ['5%', '30%', '13%', '12%', '15%', '13%', '12%'].map(function (w) { return el('col', { style: 'width:' + w }); })),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: '#' }),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', text: 'TVL' }),
            el('th', { scope: 'col', text: '7d growth' }),
            el('th', { scope: 'col', text: 'Market cap' }),
            el('th', { scope: 'col', text: 'Mcap/TVL' }),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }
  function modelPanel() {
    var peer = DATA.peer;
    var m = DATA.model;
    return el('section', { class: 'panel model' },
      el('h3', { text: 'How the implied value is built' }),
      el('div', { class: 'formula' },
        'fitted = 10^(' + peer.intercept.toFixed(3) + ' + ' + peer.slope.toFixed(3) + ' x log10(TVL))    peer = ' + fmtMult(peer.global_multiple) + ' global, or the category median with >= 5 traded peers' + '\n' +
        'base = sqrt(fitted x peer x TVL)    implied = round(base x growth x maturity)    band = implied x exp(-/+ 1.2816 x ' + Math.sqrt(peer.residual_sd * peer.residual_sd + 0.0225).toFixed(3) + ')'
      ),
      el('p', { text: 'The ' + peer.traded_n + ' traded protocols fit log10(market cap) on log10(TVL) with slope ' + peer.slope.toFixed(3) + ', intercept ' + peer.intercept.toFixed(3) + ' and r2 ' + peer.r2.toFixed(3) + ' after dropping market caps beyond 3 x 1.4826 x MAD (' + peer.kept_n + ' kept, residual sd ' + peer.residual_sd.toFixed(3) + '). Each pre-token protocol averages that fitted line with its peer multiple — its category median when the category has at least five traded protocols, else the global median ' + fmtMult(peer.global_multiple) + ' — geometrically, then applies seven-day growth (clamped to ' + m.growth_floor + '…' + m.growth_cap + '%, half weight) and maturity (0.6 at listing rising to 1.0 over three years; unknown age counts as ' + m.unknown_age_days + ' days). Verdict: worth when the band\'s low end clears TVL, marginal when only the high end does, skip otherwise. Every protocol is scored by this one function; no name is special-cased.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  var dialogBuiltFor = null;
  dialog.addEventListener('close', function () {
    dialogBuiltFor = null;
    if (state.selected) { state.selected = null; writeHash(); }
  });

  function fact(label, value) {
    return el('div', null, el('span', { text: label }), el('b', { class: 'num', text: value }));
  }
  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) row = DATA.rows[i];
    if (!row) return;
    state.selected = slug;
    writeHash();
    if (dialogBuiltFor !== slug || !dialog.open) {
      dialogBuiltFor = slug;
      buildDetail(row);
    }
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else if (!dialog.open) {
      dialog.setAttribute('open', '');
    }
  }
  function buildDetail(row) {
    var info = peerInfoOf(row);
    var band = bandOf(info.implied);
    var verdict = verdictOf(row, band);
    var steps = farmSteps(row);
    var sheet = el('div', { class: 'sheet' });
    sheet.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('div', { class: 'rankline' },
          el('span', { class: 'rankchip', text: 'Rank ' + row.rank + ' / ' + DATA.board_size }),
          verdictChip(row.verdict)
        ),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: ((row.category || 'No category') + ' · ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'unnamed chain') + ' · slug ' + row.slug) })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));

    var domain = Math.max(band.high * 1.08, row.tvl_usd * 1.05, 1);
    var pct = function (v) { return Math.max(0, Math.min(100, (v / domain) * 100)); };
    var bandBar = el('div', { class: 'bandbar', 'aria-hidden': 'true' },
      el('i', { class: 'bandseg', style: 'left:' + pct(band.low) + '%;width:' + Math.max(1, pct(band.high) - pct(band.low)) + '%' }),
      el('i', { class: 'tick', style: 'left:' + pct(info.implied) + '%' }),
      el('i', { class: 'tick tvl', style: 'left:' + pct(row.tvl_usd) + '%' })
    );
    sheet.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value if it stays pre-token (' + DATA.model_version + ')' }),
      el('div', { class: 'bigvalue', text: fmtUsd(row.implied_value_usd) }),
      bandBar,
      el('div', { class: 'bandlabels' },
        el('span', { text: 'low ' + fmtUsd(band.low) }),
        el('span', { text: 'tick = implied · red tick = TVL ' + fmtUsd(row.tvl_usd) }),
        el('span', { text: 'high ' + fmtUsd(band.high) })
      ),
      el('p', { class: 'sub', text: '80% band from the peer fit\'s residual spread. Verdict "' + verdict + '": ' + (verdict === 'worth' ? 'even the low end of the band clears this protocol\'s TVL.' : verdict === 'marginal' ? 'the high end of the band clears TVL, the low end does not.' : 'neither end of the band reaches this protocol\'s TVL.') })
    ));

    var peerNote;
    if (info.catEntry) {
      peerNote = info.catEntry.category + ' multiple ' + fmtMult(info.catEntry.median_multiple) + ' from ' + info.catEntry.n + ' traded peers';
    } else if (row.category) {
      peerNote = 'global multiple ' + fmtMult(DATA.peer.global_multiple) + ' (' + row.category + ' has ' + row.category_peers + ' traded peer' + (row.category_peers === 1 ? '' : 's') + ', below the 5-peer bar)';
    } else {
      peerNote = 'global multiple ' + fmtMult(DATA.peer.global_multiple) + ' (no category named)';
    }
    sheet.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Model inputs, from the snapshot record' }),
      el('div', { class: 'facts' },
        fact('TVL', '$' + group(row.tvl_usd)),
        fact('7d TVL growth', fmtPct(row.change_7d)),
        fact('Age with no token', row.age_days === null ? 'unknown (' + DATA.model.unknown_age_days + 'd assumed)' : row.age_days + ' days' + (row.listed_at ? ' since ' + row.listed_at : '')),
        fact('Implied / TVL multiple', fmtMult(row.multiple)),
        fact('Fitted line value', '$' + group(info.fitted)),
        fact('Peer multiple', fmtMult(info.peerMultiple)),
        fact('Peer value (multiple x TVL)', '$' + group(info.peerVal)),
        fact('Base, geometric mean', '$' + group(info.base)),
        fact('Growth multiplier', info.growthMult.toFixed(4)),
        fact('Maturity multiplier', info.maturity.toFixed(4))
      ),
      el('p', { class: 'sub', text: 'Peer leg: ' + peerNote + '. Fitted line: 10^(' + DATA.peer.intercept.toFixed(3) + ' + ' + DATA.peer.slope.toFixed(3) + ' x log10(TVL)) from ' + DATA.peer.traded_n + ' traded protocols (' + DATA.peer.kept_n + ' kept after the MAD drop, r2 ' + DATA.peer.r2.toFixed(3) + ').' })
    ));

    var matches = info.implied === row.implied_value_usd;
    sheet.appendChild(el('p', { class: 'recheck' + (matches ? '' : ' bad') },
      'Page recompute from this row\'s fields: $' + group(info.implied) + (matches ? ' — identical to the value board.json carries for rank ' + row.rank + '.' : ' — differs from board.json ($' + group(row.implied_value_usd) + '); the data would be stale.')
    ));

    sheet.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    sheet.appendChild(el('p', { class: 'sub', text: 'Derived from this protocol\'s category, chains, TVL and age — the same derivation board.json stores. Costs are planning figures, not quotes.' }));
    dialog.textContent = '';
    dialog.appendChild(sheet);
  }

  function render(keepFocus) {
    var activeId = keepFocus && document.activeElement ? document.activeElement.id : null;
    var selStart = null;
    if (activeId === 'q') { try { selStart = document.activeElement.selectionStart; } catch (e) { selStart = null; } }
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(headerBar());
    shell.appendChild(summaryCards());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    shell.appendChild(el('footer', { class: 'foot' },
      el('span', { text: 'Snapshot ' + DATA.as_of + ' · ' + DATA.board_size + ' pre-token rows of ' + DATA.watchlist_size + ' watchlist protocols, ranked by implied value.' }),
      el('span', { text: 'A protocol here records no token; it may still have one its index entry does not carry.' })
    ));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (activeId === 'q') {
      var q = document.getElementById('q');
      if (q) { q.focus(); if (selStart !== null) { try { q.setSelectionRange(selStart, selStart); } catch (e) {} } }
    }
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () {
    readHash();
    if (state.selected && dialogBuiltFor !== state.selected) openDetail(state.selected);
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
