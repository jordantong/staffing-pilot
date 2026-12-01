/* Staffing study: page flow. All wording that is not item-specific lives here; item wording lives in engine.js. */
(function () {
  'use strict';
  var E = window.Engine, K = E.K, fmt = E.fmt, cap = E.cap;

  /* ---------- Settings you may want to change ---------- */
  var CONFIG = {
    company: 'Lakeshore Fulfillment',
    contactEmail: '[contact email]',   // shown on the consent page
    minutes: 30,                       // stated study length
    completionUrl: '',                 // Prolific completion link; leave '' for the pilot
    dataEndpoint: '',                  // optional URL that accepts a JSON POST of the full data; leave '' for the pilot
    storageKey: 'staffing-study-v4',
    showMix: true,                     // season report says how each uncertain department turned out (e.g. "22 single-item order days")
    pilot: true                        // true: first page lets you choose the version, and every page has a start-over link
  };

  var params = new URLSearchParams(location.search);
  var REVIEW = params.get('review') === '1';
  var app = document.getElementById('app');
  var bar = document.getElementById('reviewbar');
  var S = null, SEQ = [], showAll = false;

  /* ---------- Random numbers (seeded, so an order can be reproduced from the data) ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }

  /* ---------- State ---------- */
  function forcedMetric() {
    var m = (params.get('metric') || '').toLowerCase();
    return m === 'min' ? 'MIN' : m === 'rate' ? 'RATE' : null;
  }
  function newState() {
    var seed = Math.floor(Math.random() * 2147483647), rnd = rng(seed);
    var coin = rnd() < 0.5 ? 'MIN' : 'RATE';
    var order = {};
    // Which block of five requests is met in which season: random per participant, so every request is in
    // someone's first (feedback-free) season. ?order=BDAC forces an order; reviewer mode uses ABCD.
    var forced = (params.get('order') || '').toUpperCase().split('').filter(function (c, i, a) { return E.BLOCKS.indexOf(c) >= 0 && a.indexOf(c) === i; });
    var blockOrder = forced.length === E.BLOCKS.length ? forced : (REVIEW ? E.BLOCKS.slice() : shuffle(E.BLOCKS, rnd));
    E.SEASONS.forEach(function (s) { order[s] = shuffle(E.blockItems(blockOrder[s - 1]).map(function (i) { return i.id; }), rnd); });
    // How every season will turn out is drawn now from the seed, so a refresh cannot change it and it can be reproduced from the data.
    var luck = rng((seed ^ 0x5bd1e995) >>> 0), draws = {};
    E.ITEMS.forEach(function (it) { draws[it.id] = E.simulate(it, luck); });
    return {
      v: 1,
      pid: params.get('PROLIFIC_PID') || params.get('pid') || ('P' + seed.toString(36)),
      study_id: params.get('STUDY_ID') || '', session_id: params.get('SESSION_ID') || '',
      metric: forcedMetric() || coin, metric_source: forcedMetric() ? 'url' : 'random', review: REVIEW,
      seed: seed, block_order: blockOrder.join(''), order: order, draws: draws,
      idx: 0, started: new Date().toISOString(), finished: null,
      responses: {}, practice: {}, checks: { attempts: 0, passed: null, first: {} },
      reportMs: {}, closing: {}, userAgent: navigator.userAgent, screen: window.innerWidth + 'x' + window.innerHeight
    };
  }
  function save() { try { sessionStorage.setItem(CONFIG.storageKey, JSON.stringify(S)); } catch (e) { /* storage unavailable: carry on in memory */ } }
  function load() {
    try {
      var raw = sessionStorage.getItem(CONFIG.storageKey);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || s.v !== 1) return null;
      if (forcedMetric() && s.metric !== forcedMetric() && !REVIEW) return null;
      return s;
    } catch (e) { return null; }
  }
  function reset() { try { sessionStorage.removeItem(CONFIG.storageKey); } catch (e) {} S = newState(); buildSeq(); S.idx = startIndex(); save(); render(); }

  function buildSeq() {
    SEQ = [
      { t: 'consent', label: 'Consent' }, { t: 'story', label: 'The business scenario' }, { t: 'pace', label: 'How pace is reported' }, { t: 'chance', label: 'What you cannot know in advance' },
      { t: 'cost', label: 'What your decision costs' }, { t: 'bonus', label: 'Your bonus' }, { t: 'checks', label: 'Check questions' },
      { t: 'practice', id: 'P1_sampleroom', k: 1, label: 'Practice request 1' }, { t: 'practiceFb', id: 'P1_sampleroom', k: 1, label: 'Practice 1 answer' },
      { t: 'practice', id: 'P2_sampleroom', k: 2, label: 'Practice request 2' }, { t: 'practiceFb', id: 'P2_sampleroom', k: 2, label: 'Practice 2 answer' }
    ];
    E.SEASONS.forEach(function (s) {
      SEQ.push({ t: 'seasonIntro', s: s, label: 'Season ' + s + ' intro' });
      S.order[s].forEach(function (id, i) {
        SEQ.push({ t: 'decision', s: s, k: i + 1, id: id, label: 'S' + s + ' request ' + (i + 1) + ': ' + E.AREAS[E.byId(id).area].name });
      });
      SEQ.push({ t: 'report', s: s, label: 'Season ' + s + ' report' });
    });
    SEQ.push({ t: 'strategy', label: 'Strategy questions' }, { t: 'background', label: 'Closing questions' }, { t: 'end', label: 'End' });
  }
  function indexOf(t, s) { for (var i = 0; i < SEQ.length; i++) if (SEQ[i].t === t && (s == null || SEQ[i].s === s)) return i; return 0; }
  function startIndex() {
    if (!REVIEW) return 0;
    var s = parseInt(params.get('season'), 10);
    return indexOf('seasonIntro', s >= 1 && s <= K.seasons ? s : 1);
  }
  function go(i) { S.idx = Math.max(0, Math.min(SEQ.length - 1, i)); showAll = false; save(); render(); window.scrollTo(0, 0); }
  function next() { go(S.idx + 1); }

  /* ---------- Small HTML helpers ---------- */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function card(html) { return '<div class="card">' + html + '</div>'; }
  function crumb(s) { return '<p class="crumb">' + s + '</p>'; }
  function ps(list) { return list.map(function (x) { return '<p>' + x + '</p>'; }).join(''); }
  function nav(label, id) { return '<div class="nav"><button id="' + (id || 'next') + '">' + (label || 'Next') + '</button></div>'; }
  function money(x) { return '$' + fmt(x); }
  function cents(x) { return '$' + Number(x).toFixed(2); }
  function $(id) { return document.getElementById(id); }
  function onNext(fn) { $('next').addEventListener('click', fn || next); }
  function paceTable(t) {
    if (!t) return '';
    return '<table class="pace"><thead><tr><th>' + t.head[0] + '</th><th>' + t.head[1] + '</th></tr></thead><tbody>' +
      t.rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  function memoHtml(m) { return ps(m.before) + paceTable(m.table) + ps(m.after); }
  function reminder() {
    return '<div class="reminder"><b>Reminder.</b> Each temp you book works ' + K.hoursPerTemp + ' hours over the season and costs ' + money(K.feePerTemp) +
      '. Work your booked temps cannot finish is done by rush labor at $' + K.rush + ' per hour. Hours you book but do not need are still paid.</div>';
  }

  /* ---------- Calculator (entries are logged) ---------- */
  function calcHtml() {
    return '<details class="calc" id="calc"><summary>Calculator</summary>' +
      '<div class="row"><input type="text" id="calcin" inputmode="decimal" autocomplete="off" placeholder="e.g. 1200 / 160" aria-label="Calculation">' +
      '<button class="ghost" id="calcgo" type="button">=</button></div><ul id="calcout"></ul>' +
      '<p class="small" style="margin-top:8px">Type a calculation using + &minus; * / and brackets, then press Enter. You may also use your own calculator or spreadsheet.</p></details>';
  }
  function evalExpr(raw) {
    var x = raw.replace(/,/g, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
    if (!/^[0-9+\-*/().\s]+$/.test(x)) return null;
    try { var v = Function('"use strict"; return (' + x + ');')(); return (typeof v === 'number' && isFinite(v)) ? v : null; }
    catch (e) { return null; }
  }
  function wireCalc(log, t0) {
    var input = $('calcin'), out = $('calcout');
    if (!input) return;
    function run() {
      var raw = input.value.trim(); if (!raw) return;
      var v = evalExpr(raw);
      var shown = v === null ? 'cannot compute' : fmt(Math.round(v * 10000) / 10000);
      log.push({ expr: raw, result: v, ms: Math.round(performance.now() - t0) });
      var li = document.createElement('li'); li.innerHTML = esc(raw) + ' <b>= ' + shown + '</b>';
      out.insertBefore(li, out.firstChild);
      while (out.children.length > 6) out.removeChild(out.lastChild);
      input.select();
    }
    $('calcgo').addEventListener('click', run);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  }

  /* ---------- Whole-number answer with a confirm step ---------- */
  function answerHtml(label, max) {
    return '<div class="answer"><label for="ans"><b>' + label + ':</b></label>' +
      '<input type="number" id="ans" min="0" max="' + max + '" step="1" inputmode="numeric" autocomplete="off">' +
      '<button id="submit" type="button">Submit</button></div><p class="err" id="err" role="alert"></p><div id="confirm"></div>';
  }
  function wireAnswer(opts) { // opts: max, confirmText(n), done(n, meta)
    var t0 = performance.now(), edits = 0, calc = [], input = $('ans');
    wireCalc(calc, t0);
    input.addEventListener('input', function () { edits++; $('confirm').innerHTML = ''; $('err').textContent = ''; });
    function submit() {
      var raw = input.value.trim(), n = Number(raw);
      if (raw === '' || !isFinite(n) || Math.floor(n) !== n || n < 0 || n > opts.max) {
        $('err').textContent = 'Please enter a whole number from 0 to ' + fmt(opts.max) + '.'; return;
      }
      $('confirm').innerHTML = '<div class="confirm"><span>' + opts.confirmText(n) + '</span><span>' +
        '<button class="ghost" id="change" type="button">Change</button> <button id="ok" type="button">Confirm</button></span></div>';
      $('change').addEventListener('click', function () { $('confirm').innerHTML = ''; input.focus(); });
      $('ok').addEventListener('click', function () {
        opts.done(n, { rt_ms: Math.round(performance.now() - t0), edits: edits, calc: calc, ts: new Date().toISOString() });
      });
      $('ok').focus();
    }
    $('submit').addEventListener('click', submit);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    input.focus();
  }

  /* ---------- Screens ---------- */
  var SCREENS = {};

  SCREENS.consent = function () {
    app.innerHTML = card(
      '<h1>Welcome to the study</h1>' +
      '<p>In this study you’ll be playing a business scenario. You will act as the operations manager of a warehouse and decide how many temporary workers to book for its departments.</p>' +
      '<p><b>To receive pay, you must consider each question and its information carefully and make a reasonable decision.</b> And there is a bonus, if your decisions are accurate enough.</p>' +
      '<p>It will help to be comfortable with math. The use of calculators or spreadsheets is permitted, and a calculator is provided on each page.</p>' +
      '<p>The study takes about ' + CONFIG.minutes + ' minutes. Please use a laptop or desktop computer.</p>' +
      '<p>There is no risk of harm to you in participating and you are free to quit at any time. Your participation is anonymous. No identifying information will be stored with the data long-term.</p>' +
      '<p>If you have any issues, questions, or concerns, please email ' + esc(CONFIG.contactEmail) + '.</p>' +
      '<p>If you consent to participate, please click next. If you choose not to participate, please close this page and return your submission on Prolific by selecting the ‘Stop without completing’ button.</p>' +
      (CONFIG.pilot ? '<div class="key"><b>Pilot only: choose a version.</b> Participants in the live study will not see this box.<div class="choices" style="margin:10px 0 0">' +
        [['MIN', 'Minutes per unit (MIN)'], ['RATE', 'Units per hour (RATE)'], ['RANDOM', 'Assign at random']].map(function (o) {
          var on = S.metric_source === 'random' ? o[0] === 'RANDOM' : o[0] === S.metric;
          return '<label><input type="radio" name="pm" value="' + o[0] + '"' + (on ? ' checked' : '') + '> <span>' + o[1] + '</span></label>'; }).join('') + '</div></div>' : '') +
      nav());
    onNext(function () {
      var r = document.querySelector('input[name=pm]:checked');
      if (r && r.value !== 'RANDOM') { S.metric = r.value; S.metric_source = 'chosen'; }
      next();
    });
  };

  SCREENS.story = function () {
    app.innerHTML = card(
      '<h1>The Business Scenario</h1>' +
      '<p>You are the operations manager of <b>' + CONFIG.company + '</b>, a warehouse that ships products for online stores and retail chains.</p>' +
      '<p>Four times a year, demand surges: in spring, in summer, at back-to-school time, and for the holidays. Your permanent staff cannot cover all of the extra work in these busy seasons, so before each one, each department’s supervisor sends you a <b>staffing request</b>. For each request, you decide <b>how many temporary workers (temps) to book</b> from a staffing agency.</p>' +
      '<p>A busy season is 8 weeks, which is <b>' + K.days + ' working days</b>. Every temp you book works all ' + K.days + ' days, 8 hours a day. So <b>each temp gives you ' + K.hoursPerTemp + ' hours of work</b> over the season.</p>' +
      '<p>You must book temps <b>before the season starts</b>. Once the season begins, you cannot change your booking.</p>' +
      '<p>Work can be done on any day of the season. What matters is that the season’s total work gets done.</p>' +
      '<p>You will manage <b>' + K.seasons + ' seasons</b>. In each season you will receive <b>' + K.requests + ' staffing requests</b>, one from each of your ' + K.requests + ' departments.</p>' + nav());
    onNext();
  };

  SCREENS.chance = function () {
    app.innerHTML = card(
      '<h1>What you cannot know in advance</h1>' +
      '<p>Some things about a season are <b>uncertain</b> when you book your temps. For example, a request may tell you that each day is equally likely to be one kind of day or another, and that nobody knows which until the day arrives.</p>' +
      '<p>After you have made all of your decisions for a season, <b>the computer plays out the season</b>. Each uncertain event is decided by chance, with exactly the likelihoods stated in the request.</p>' +
      '<p>Your season report then shows <b>what actually happened</b> in each department and what it cost.</p>' +
      '<p>Each department and each season is played out separately. How things turned out in one says nothing about another.</p>' + nav());
    onNext();
  };

  SCREENS.pace = function () {
    var min = S.metric === 'MIN';
    app.innerHTML = card(
      '<h1>How ' + CONFIG.company.split(' ')[0] + ' reports the pace of work</h1>' +
      '<p>Every staffing request tells you how fast the work goes.</p>' +
      (min
        ? '<p>At ' + CONFIG.company + ', the pace of work is always reported as <b>the number of minutes it takes one worker to complete 1 unit</b> of work.</p><p>For example: “One packer takes <b>5 minutes</b> per order.”</p>'
        : '<p>At ' + CONFIG.company + ', the pace of work is always reported as <b>the number of units of work one worker completes per hour</b>.</p><p>For example: “One packer completes <b>12 orders</b> per hour.”</p>') +
      '<p>A “unit” depends on the department. It might be an order, a pallet, a parcel, or a case.</p>' +
      '<p>Workers keep a steady pace for a given kind of work. But some kinds of work go faster than others, and each request will tell you which kinds are involved.</p>' + nav());
    onNext();
  };

  SCREENS.cost = function () {
    var H = 10 * K.hoursPerTemp;
    function row(n) { var o = E.outcome({ hours_needed: H, min_cost: 10 * K.feePerTemp, n_correct: 10 }, n);
      return '<tr><td class="num">' + n + '</td><td class="num">' + fmt(o.booked) + '</td><td class="num">' + fmt(o.idle) + '</td><td class="num">' + fmt(o.rush) + '</td><td class="num">' + money(o.cost) + '</td></tr>'; }
    app.innerHTML = card(
      '<h1>What your decision costs</h1>' +
      '<p><b>Booked temps cost $' + K.wage + ' per hour.</b> Each temp you book is paid for all ' + K.hoursPerTemp + ' hours, so each booked temp costs <b>' + money(K.feePerTemp) + '</b> for the season, whether or not there is enough work to keep them busy.</p>' +
      '<p>If your booked temps cannot finish all of the work, the rest is done by <b>rush labor at $' + K.rush + ' per hour</b>. Rush workers work at the same pace as booked temps. So all of the work always gets done.</p>' +
      '<p>Book too many temps and you pay for <b>idle hours</b>. Book too few and you pay for <b>rush hours</b>. <b>Your goal is to get the work done at the lowest labor cost.</b></p>' +
      '<h2>Example</h2><p>Suppose a department’s work turns out to take exactly ' + fmt(H) + ' hours this season.</p>' +
      '<table><thead><tr><th class="num">Temps booked</th><th class="num">Hours booked</th><th class="num">Idle hours paid</th><th class="num">Rush hours bought</th><th class="num">Labor cost</th></tr></thead><tbody>' +
      row(8) + row(9) + row(10) + row(11) + row(12) + '</tbody></table>' +
      '<p>Booking 10 temps gives exactly ' + fmt(H) + ' hours and the lowest cost. Each temp too many, or too few, adds ' + money(K.feePerTemp) + '.</p>' +
      '<p>When a season is uncertain, you will not know the exact hours in advance. You have to book before you find out.</p>' + nav());
    onNext();
  };

  SCREENS.bonus = function () {
    app.innerHTML = card(
      '<h1>Your bonus</h1>' +
      '<p>After the study, <b>one decision from each of the ' + K.seasons + ' seasons will be picked at random</b>.</p>' +
      '<p>For each picked decision, your bonus <b>starts at ' + cents(K.bonusBase) + '</b> and falls as your labor cost rises above the lowest cost that was possible given how that season turned out. It reaches $0 when you paid about 50% more than was necessary.</p>' +
      '<p>So every decision could count toward your bonus, and you can earn up to ' + cents(K.seasons * K.bonusBase) + ' from your staffing decisions.</p>' +
      '<p>Because seasons are uncertain, even a well-judged booking will sometimes leave some idle or rush hours. Booking sensibly for the stated likelihoods gives you the best chance of a high bonus.</p>' +
      '<p>You will not see results while you are deciding. <b>After each season, you will get a report</b> showing what happened in every department.</p>' + nav());
    onNext();
  };

  var CHECKS = [
    { q: 'How many hours of work does one booked temp provide over the season?', a: ['40 hours', '160 hours', '320 hours', '400 hours'], c: 2,
      why: 'Each temp works 40 days, 8 hours a day. [40 days] multiplied by [8 hours per day] equals 320 hours.' },
    { q: 'A department’s work turns out to take 3,200 hours. You booked 12 temps (3,840 hours). What happens?', a: ['The extra 640 hours are paid for, but idle', 'The extra temps are sent home without pay', 'Rush labor has to be bought'], c: 0,
      why: 'Booked temps are paid for all of their hours, whether or not there is enough work.' },
    { q: 'A department’s work turns out to take 3,200 hours. You booked 8 temps (2,560 hours). What happens?', a: ['The remaining 640 hours of work are not done', 'The remaining 640 hours are done by rush labor at $50 per hour', 'Your booked temps work longer days at no extra cost'], c: 1,
      why: 'All of the work always gets done. What your booked temps cannot finish is done by rush labor at $50 per hour.' },
    { q: 'When do you decide how many temps to book?', a: ['Before the season starts, and it cannot be changed', 'At any time during the season', 'After seeing the season report'], c: 0,
      why: 'Temps must be booked before the season starts.' },
    { q: 'A request says that each day is equally likely to be one of two kinds of day. How is each day’s kind decided?', a: ['By chance, when the computer plays out the season after your decisions', 'You choose it when you book', 'It always comes out exactly half and half'], c: 0,
      why: 'Each uncertain event is decided by chance, with the stated likelihoods, when the season is played out.' }
  ];
  SCREENS.checks = function () {
    var reveal = S.checks.attempts >= 2 || S.checks.passed === true;
    app.innerHTML = card('<h1>Check questions</h1><p>Please answer these questions about the scenario before you begin.</p>' +
      CHECKS.map(function (c, i) {
        return '<p class="q">' + (i + 1) + '. ' + c.q + '</p><div class="choices">' + c.a.map(function (a, j) {
          return '<label><input type="radio" name="c' + i + '" value="' + j + '"> <span>' + a + '</span></label>'; }).join('') + '</div><div id="fb' + i + '"></div>';
      }).join('') + '<p class="err" id="err" role="alert"></p><div class="nav"><button id="next">Check my answers</button></div>');
    var done = false;
    function showAnswers() { CHECKS.forEach(function (c, i) { $('fb' + i).innerHTML = '<div class="fb ok"><b>Correct answer: ' + c.a[c.c] + '.</b> ' + c.why + '</div>'; }); }
    if (reveal) { showAnswers(); done = true; $('next').textContent = 'Next'; }
    $('next').addEventListener('click', function () {
      if (done) return next();
      var picks = CHECKS.map(function (c, i) { var r = document.querySelector('input[name=c' + i + ']:checked'); return r ? Number(r.value) : null; });
      if (picks.indexOf(null) >= 0) { $('err').textContent = 'Please answer all of the questions.'; return; }
      $('err').textContent = '';
      S.checks.attempts++;
      if (S.checks.attempts === 1) S.checks.first = picks;
      var wrong = picks.filter(function (p, i) { return p !== CHECKS[i].c; }).length;
      if (wrong === 0) { S.checks.passed = true; showAnswers(); }
      else if (S.checks.attempts >= 2) { S.checks.passed = false; showAnswers(); }
      else {
        CHECKS.forEach(function (c, i) { $('fb' + i).innerHTML = picks[i] === c.c ? '<div class="fb ok">Correct.</div>' : '<div class="fb no">Not quite. Please look at this one again.</div>'; });
        $('err').textContent = 'Please correct the marked answers and check again.'; save(); return;
      }
      done = true; $('next').textContent = 'Next'; save();
    });
  };

  function keyHtml(item) {
    var p = function (n) { var d = Math.round(100 * (n - item.n_correct) / item.n_correct); return n + (d === 0 ? ' (correct)' : ' (' + (d > 0 ? 'overstaffs +' : 'understaffs ') + d + '%)'); };
    var hit = function (m) { return E.predicted(item, m) !== item.n_correct ? ' class="hit"' : ''; };
    return '<div class="key"><b>Answer key (reviewer only).</b> Item ' + item.id + ' · type ' + item.type + (item.spread ? ' · spread ' + item.spread : '') + ' · ' +
      { day: 'kind of day uncertain', unit: 'kind of unit uncertain', none: 'no uncertainty' }[item.mix] + ' · ' +
      (item.crew === 'own' ? 'own crew' : 'downstream crew') +
      '<table><tr><th>Correct (lowest expected cost)</th><th>Average the times</th><th>Average the rates</th><th>MIN group predicted</th><th>RATE group predicted</th></tr><tr><td>' +
      item.n_correct + '</td><td>' + item.n_avg_times + '</td><td>' + item.n_avg_rates + '</td><td' + hit('MIN') + '>' + p(E.predicted(item, 'MIN')) + '</td><td' + hit('RATE') + '>' + p(E.predicted(item, 'RATE')) + '</td></tr></table></div>';
  }

  function decisionScreen(step, opts) {
    var item = E.byId(step.id), m = E.memo(item, S.metric);
    app.innerHTML = card(crumb(opts.crumb) + '<h1>Staffing request: ' + m.area + '</h1><p class="from">From the ' + m.area + ' supervisor</p>' +
      (REVIEW ? keyHtml(item) : '') + memoHtml(m) + '<p class="q">' + m.question + '</p>' +
      answerHtml(cap(m.crewRole) + 's to book', 99) + reminder() + calcHtml());
    wireAnswer({ max: 99,
      confirmText: function (n) { return 'You are booking <b>' + n + ' ' + m.crewRole + (n === 1 ? '' : 's') + '</b> for the season.'; },
      done: opts.done });
  }
  SCREENS.decision = function (step) {
    decisionScreen(step, { crumb: 'Season ' + step.s + ' of ' + K.seasons + ' · Request ' + step.k + ' of ' + K.requests,
      done: function (n, meta) { meta.n = n; meta.metric = S.metric; meta.position = step.k; S.responses[step.id] = meta; next(); } });
  };
  SCREENS.practice = function (step) {
    decisionScreen(step, { crumb: 'Practice request ' + step.k + ' of 2',
      done: function (n, meta) { meta.n = n; S.practice[step.id] = meta; next(); } });
  };

  function reportRow(item, n, draw) {
    var what = CONFIG.showMix ? E.whatHappened(item, draw) : '';
    var dept = E.AREAS[item.area].name + (what ? '<br><span class="small">' + what + '</span>' : '');
    if (n == null) return '<tr><td>' + dept + '</td><td class="num" colspan="5">no decision recorded</td></tr>';
    var o = E.outcome(item, n, draw ? draw.hours : null);
    return '<tr><td>' + dept + '</td><td class="num">' + n + ' (' + fmt(o.booked) + ' hours)</td><td class="num">' + fmt(o.used) + '</td><td class="num">' + fmt(o.idle) +
      '</td><td class="num">' + fmt(o.rush) + '</td><td class="num">' + money(o.cost) + '</td></tr>';
  }
  var REPORT_HEAD = '<thead><tr><th>Department</th><th class="num">Temps booked</th><th class="num">Booked hours used</th><th class="num">Idle hours paid</th><th class="num">Rush hours bought</th><th class="num">Labor cost</th></tr></thead>';
  var SEASON_NAMES = ['Spring', 'Summer', 'Back-to-school', 'Holidays'];
  var REPORT_NOTE = '<b>Idle hours</b> are hours you paid for but did not need. <b>Rush hours</b> are hours of work your booked temps could not cover, bought at $' + K.rush + ' per hour.';

  SCREENS.practiceFb = function (step) {
    var item = E.byId(step.id), r = S.practice[step.id], A = E.AREAS[item.area];
    var role = item.crew === 'own' ? A.lead : A.follow;
    app.innerHTML = card(crumb('Practice request ' + step.k + ' of 2') + '<h1>Practice answer</h1>' +
      '<p>Nothing was uncertain in this request, so the lowest-cost answer can be worked out exactly: <b>' + item.n_correct + ' ' + role + 's</b>.' + (r ? ' You booked <b>' + r.n + '</b>.' : '') + '</p>' +
      '<p>Here is how the season report would show your decision:</p><div class="scroll"><table class="report">' + REPORT_HEAD + '<tbody>' + reportRow(item, r ? r.n : null, null) + '</tbody></table></div>' +
      '<p>' + REPORT_NOTE + '</p>' +
      (step.k === 2 ? '<p>In the real seasons you will <b>not</b> be told the lowest-cost answer. After each season you will see a report like this one for all ' + K.requests + ' departments.</p><p>Click next to begin Season 1!</p>' : '') + nav());
    onNext();
  };

  SCREENS.seasonIntro = function (step) {
    app.innerHTML = card('<h1>Season ' + step.s + ' of ' + K.seasons + ': ' + SEASON_NAMES[step.s - 1] + '</h1>' +
      (step.s === 1 ? '' : '<p><b>The next busy season is coming.</b> Products, equipment, and contracts have changed, so all of the numbers are new. How last season happened to turn out tells you nothing about how this one will.</p>') +
      '<p>You will now receive <b>' + K.requests + ' staffing requests</b>, one from each department. Read each one carefully, because the details differ from request to request.</p>' +
      '<p>You will not see any results until you have made all ' + K.requests + ' decisions. Then the season is played out and you get a report on every department.</p>' +
      '<p>Once you confirm a decision, you cannot go back to it.</p>' + nav('Begin Season ' + step.s));
    onNext();
  };

  SCREENS.report = function (step) {
    var t0 = performance.now(), total = 0, complete = true;
    var rows = S.order[step.s].map(function (id) {
      var item = E.byId(id), r = S.responses[id], d = S.draws[id];
      if (r) total += E.outcome(item, r.n, d.hours).cost; else complete = false;
      return reportRow(item, r ? r.n : null, d);
    }).join('');
    app.innerHTML = card(crumb('Season ' + step.s + ' of ' + K.seasons) + '<h1>Season ' + step.s + ' report: ' + SEASON_NAMES[step.s - 1] + '</h1>' +
      '<p>The season has been played out. Here is what actually happened in each department.</p><div class="scroll"><table class="report">' + REPORT_HEAD + '<tbody>' + rows +
      '<tr class="total"><td colspan="5">Total labor cost this season</td><td class="num">' + (complete ? money(total) : '-') + '</td></tr></tbody></table></div>' +
      '<p class="small">' + REPORT_NOTE + '</p>' +
      nav(step.s < K.seasons ? 'Continue to Season ' + (step.s + 1) : 'Continue'));
    onNext(function () { S.reportMs[step.s] = Math.round(performance.now() - t0); next(); });
  };

  var STRATEGIES = [
    ['as_given', 'I averaged the two paces as they were given, then calculated with that average'],
    ['converted', 'I first converted the paces into the other form (minutes per unit ↔ units per hour), then averaged'],
    ['separately', 'I worked out each kind of day or each kind of unit separately, then added up'],
    ['slower', 'I used the slower pace, to be safe'],
    ['other', 'Something else']
  ];
  SCREENS.strategy = function () {
    app.innerHTML = card('<h1>How you decided</h1>' +
      '<div class="field"><label for="st1">In some requests the pace depended on the kind of day or the kind of unit, which was uncertain. How did you work out how many temps to book in those requests?</label><textarea id="st1"></textarea></div>' +
      '<p class="q" style="font-size:1rem">Which of these comes closest to what you did most of the time?</p><div class="choices">' +
      STRATEGIES.map(function (s) { return '<label><input type="radio" name="st2" value="' + s[0] + '"> <span>' + s[1] + '</span></label>'; }).join('') + '</div>' +
      '<div class="field"><label for="st3">Did you notice any pattern in which departments ended up with idle hours or rush hours? If so, please describe it.</label><textarea id="st3"></textarea></div>' +
      '<p class="err" id="err" role="alert"></p>' + nav());
    onNext(function () {
      var r = document.querySelector('input[name=st2]:checked');
      if (!REVIEW && (!$('st1').value.trim() || !r)) { $('err').textContent = 'Please answer the first two questions.'; return; }
      S.closing.strategy_text = $('st1').value.trim(); S.closing.strategy_choice = r ? r.value : ''; S.closing.pattern_text = $('st3').value.trim(); next();
    });
  };

  SCREENS.background = function () {
    function sel(id, opts) { return '<select id="' + id + '"><option value="">Please choose</option>' + opts.map(function (o) { return '<option>' + o + '</option>'; }).join('') + '</select>'; }
    app.innerHTML = card('<h1>Closing</h1><p>Thank you for your careful participation. Please answer these questions honestly:</p>' +
      '<p class="q" style="font-size:1rem">Were you able to understand what the questions were asking?</p><div class="scale">' +
      [1, 2, 3, 4, 5, 6].map(function (v) { return '<label>' + (v === 1 ? 'I couldn’t understand at all what the questions were asking<br>' : v === 6 ? 'I clearly understood what the questions were asking<br>' : '') + v + '<input type="radio" name="und" value="' + v + '"></label>'; }).join('') + '</div>' +
      '<div class="field"><label for="b1">How many years have you worked in operations, logistics, or supply chain?</label>' + sel('b1', ['None', 'Less than 1 year', '1 to 3 years', '4 to 10 years', 'More than 10 years']) + '</div>' +
      '<div class="field"><label for="b2">Have you ever been responsible for deciding staffing levels or work schedules?</label>' + sel('b2', ['Yes', 'No']) + '</div>' +
      '<div class="field"><label for="b3">Besides the calculator on the page, what did you use?</label>' + sel('b3', ['Nothing else', 'My own calculator', 'A spreadsheet', 'Pen and paper', 'More than one of these']) + '</div>' +
      '<div class="field"><label for="d4">[Optional] If something was challenging or unclear, feel free to comment on it here.</label><textarea id="d4"></textarea></div>' +
      '<p class="err" id="err" role="alert"></p>' + nav());
    onNext(function () {
      var u = document.querySelector('input[name=und]:checked');
      if (!REVIEW && (!u || !$('b1').value || !$('b2').value || !$('b3').value)) { $('err').textContent = 'Please answer the questions above the comment box.'; return; }
      var c = S.closing;
      c.understood = u ? Number(u.value) : ''; c.ops_years = $('b1').value; c.set_staffing = $('b2').value; c.other_tools = $('b3').value;
      c.comment = $('d4').value.trim();
      S.finished = new Date().toISOString(); next();
    });
  };

  /* ---------- Bonus and data ---------- */
  function computeBonus() {
    var rnd = rng(S.seed + 7919), draws = [], total = 0;
    E.SEASONS.forEach(function (s) {
      var id = S.order[s][Math.floor(rnd() * K.requests)], item = E.byId(id), r = S.responses[id];
      var b = r ? E.bonus(item, r.n, S.draws[id].hours) : 0; total += b;
      draws.push({ season: s, item_id: id, area: E.AREAS[item.area].name, n: r ? r.n : null, bonus: b });
    });
    return { draws: draws, total: Math.round(total * 100) / 100 };
  }
  function decisionRows() {
    var rows = [], v = function (x) { return x == null ? '' : x; };
    E.SEASONS.forEach(function (s) {
      S.order[s].forEach(function (id, i) {
        var it = E.byId(id), r = S.responses[id] || {}, d = S.draws[id] || {}, has = r.n != null;
        var real = has ? E.outcome(it, r.n, d.hours) : {}, avg = has ? E.outcome(it, r.n) : {};
        rows.push({ participant_id: S.pid, metric: r.metric || S.metric, seed: S.seed, block_order: S.block_order, season: s, block: it.block, position: i + 1, item_id: id, area: it.area,
          type: it.type, mix: it.mix, crew: it.crew, spread: it.spread || '',
          response: v(r.n), n_correct: it.n_correct, n_avg_times: it.n_avg_times, n_avg_rates: it.n_avg_rates, signed_dev: v(avg.signed_dev),
          // long-run benchmarks: the average season, and the expectation over all possible seasons
          hours_needed_avg: it.hours_needed, cost_avg_season: v(avg.cost), min_cost_avg_season: it.min_cost,
          expected_cost: has ? Math.round(E.expectedCost(it, r.n)) : '', min_expected_cost: Math.round(E.expectedCost(it, it.n_correct)),
          // the season as it was played out for this participant
          easy_days: v(d.easyDays), hard_days: v(d.hardDays), easy_units: v(d.easyUnits), hard_units: v(d.hardUnits),
          hours_needed_realized: v(d.hours), idle_hours: v(real.idle), rush_hours: v(real.rush), cost_realized: v(real.cost),
          lowest_cost_realized: v(real.lowest_cost), excess_share_realized: v(real.excess_share),
          rt_ms: v(r.rt_ms), n_edits: v(r.edits), n_calc: r.calc ? r.calc.length : '',
          calc_log: r.calc ? r.calc.map(function (c) { return c.expr + '=' + c.result; }).join(' | ') : '', timestamp: r.ts || '' });
      });
    });
    return rows;
  }
  function toCsv(rows) {
    if (!rows.length) return '';
    var cols = Object.keys(rows[0]);
    var q = function (v) { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return cols.join(',') + '\n' + rows.map(function (r) { return cols.map(function (c) { return q(r[c]); }).join(','); }).join('\n') + '\n';
  }
  function fullData() {
    return { participant: { participant_id: S.pid, study_id: S.study_id, session_id: S.session_id, metric: S.metric, metric_source: S.metric_source, block_order: S.block_order, review_mode: S.review, seed: S.seed,
        started: S.started, finished: S.finished, checks: S.checks, report_ms: S.reportMs, user_agent: S.userAgent, screen: S.screen },
      decisions: decisionRows(), practice: S.practice, draws: S.draws, closing: S.closing, bonus: computeBonus() };
  }
  function download(name, text, type) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  SCREENS.end = function () {
    var b = computeBonus();
    if (CONFIG.dataEndpoint && !S.posted) {
      try { fetch(CONFIG.dataEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fullData()) }).then(function () { S.posted = true; save(); }).catch(function () {}); } catch (e) {}
    }
    app.innerHTML = card('<h1>Thank you!</h1><p>Thanks for taking part in this study. Here is your bonus.</p>' +
      '<table><thead><tr><th>Season</th><th>Decision picked at random</th><th class="num">Temps you booked</th><th class="num">Bonus</th></tr></thead><tbody>' +
      b.draws.map(function (d) { return '<tr><td>Season ' + d.season + '</td><td>' + d.area + '</td><td class="num">' + (d.n == null ? '—' : d.n) + '</td><td class="num">' + cents(d.bonus) + '</td></tr>'; }).join('') +
      '<tr class="total"><td colspan="3">Total bonus</td><td class="num">' + cents(b.total) + '</td></tr></tbody></table>' +
      (CONFIG.completionUrl ? '<p>Click the button to be redirected back to Prolific to register your submission.</p><div class="nav"><button id="finish">Return to Prolific</button></div>'
        : '<h2>Pilot version</h2><p class="small">This pilot does not send data anywhere. Use the buttons to save this session’s data.</p>' +
          '<div class="nav" style="justify-content:flex-start"><button class="ghost" id="dlcsv">Download decisions (CSV)</button><button class="ghost" id="dljson">Download everything (JSON)</button></div>'));
    if ($('finish')) $('finish').addEventListener('click', function () { location.href = CONFIG.completionUrl; });
    if ($('dlcsv')) $('dlcsv').addEventListener('click', function () { download('staffing_' + S.pid + '_decisions.csv', toCsv(decisionRows()), 'text/csv'); });
    if ($('dljson')) $('dljson').addEventListener('click', function () { download('staffing_' + S.pid + '_all.json', JSON.stringify(fullData(), null, 1), 'application/json'); });
  };

  /* ---------- Reviewer mode ---------- */
  function currentSeason() { for (var i = S.idx; i >= 0; i--) if (SEQ[i].s) return SEQ[i].s; return 1; }
  function renderBar() {
    if (!REVIEW) return;
    bar.hidden = false;
    bar.innerHTML = '<b>REVIEW MODE</b> <span>House metric: <b>' + (S.metric === 'MIN' ? 'MIN (minutes per unit)' : 'RATE (units per hour)') + '</b></span>' +
      '<button id="rvflip">Switch metric</button><select id="rvjump" aria-label="Jump to screen">' +
      SEQ.map(function (s, i) { return '<option value="' + i + '"' + (i === S.idx && !showAll ? ' selected' : '') + '>' + (i + 1) + '. ' + s.label + '</option>'; }).join('') + '</select>' +
      '<button id="rvskip">Skip ▸</button><button id="rvfill">Fill Season ' + currentSeason() + ' with plug-in answers</button>' +
      '<button id="rvall">' + (showAll ? 'Back to study' : 'All ' + E.ITEMS.length + ' items') + '</button><button id="rvreset">Restart</button>';
    $('rvflip').addEventListener('click', function () { S.metric = S.metric === 'MIN' ? 'RATE' : 'MIN'; save(); render(); });
    $('rvjump').addEventListener('change', function (e) { go(Number(e.target.value)); });
    $('rvskip').addEventListener('click', next);
    $('rvfill').addEventListener('click', function () {
      var s = currentSeason();
      S.order[s].forEach(function (id, i) { S.responses[id] = { n: E.predicted(E.byId(id), S.metric), metric: S.metric, position: i + 1, rt_ms: 0, edits: 0, calc: [], ts: new Date().toISOString(), filled: true }; });
      go(indexOf('report', s));
    });
    $('rvall').addEventListener('click', function () { showAll = !showAll; render(); window.scrollTo(0, 0); });
    $('rvreset').addEventListener('click', reset);
  }
  function renderAll() {
    app.className = 'wide';
    var cell = function (item, metric) { var m = E.memo(item, metric); return '<td class="memo">' + memoHtml(m) + '<p><b>' + m.question + '</b></p></td>'; };
    app.innerHTML = card('<h1>All ' + E.ITEMS.length + ' items, both wordings</h1><p class="small center">Red marks the group that hasty expectations predicts will err on that item.</p>' +
      '<table class="all"><thead><tr><th>Item</th><th>MIN wording</th><th>RATE wording</th><th class="num">Correct</th><th class="num">MIN predicted</th><th class="num">RATE predicted</th></tr></thead><tbody>' +
      E.ITEMS.map(function (it) {
        var pm = E.predicted(it, 'MIN'), pr = E.predicted(it, 'RATE');
        return '<tr><td><b>' + it.id + '</b><br>' + it.type + '</td>' + cell(it, 'MIN') + cell(it, 'RATE') + '<td class="num">' + it.n_correct + '</td><td class="num"' + (pm !== it.n_correct ? ' style="color:#a4262c;font-weight:700"' : '') + '>' + pm +
          '</td><td class="num"' + (pr !== it.n_correct ? ' style="color:#a4262c;font-weight:700"' : '') + '>' + pr + '</td></tr>';
      }).join('') + '</tbody></table>');
  }

  function render() {
    app.className = '';
    if (REVIEW && showAll) renderAll(); else { var step = SEQ[S.idx]; SCREENS[step.t](step); }
    if (CONFIG.pilot && !REVIEW && S.idx > 0) {
      var p = document.createElement('p'); p.className = 'small center'; p.style.marginTop = '18px';
      p.innerHTML = '<a href="#" id="pilotrestart">Pilot only: start over and choose a version</a>';
      app.appendChild(p);
      $('pilotrestart').addEventListener('click', function (e) { e.preventDefault(); reset(); window.scrollTo(0, 0); });
    }
    renderBar();
  }

  /* ---------- Start ---------- */
  S = load();
  if (S) { S.review = REVIEW; buildSeq(); if (S.idx >= SEQ.length) S.idx = 0; }
  else { S = newState(); buildSeq(); S.idx = startIndex(); save(); }
  if (REVIEW && forcedMetric()) S.metric = forcedMetric();
  render();
})();
