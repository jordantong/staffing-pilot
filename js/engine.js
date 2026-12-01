/* Staffing study engine: item bank, wording, season simulation, and payoff rules.
   Pure functions only (no page access), so it also runs in Node for the checks in dev/check.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(this, function () {
  'use strict';

  var K = {
    seasons: 4,
    requests: 5,        // staffing requests per season, one from each department
    days: 40,           // working days per season (8 weeks)
    hoursPerDay: 8,
    hoursPerTemp: 320,  // 40 days x 8 hours
    wage: 25,           // booked temps, $ per hour
    rush: 50,           // rush labor, $ per hour
    feePerTemp: 8000,   // 320 hours x $25
    bonusBase: 0.75     // $ per drawn decision (one decision is drawn from each season)
  };
  var SEASONS = []; for (var s0 = 1; s0 <= K.seasons; s0++) SEASONS.push(s0);
  var BLOCKS = ['A', 'B', 'C', 'D'];   // four sets of five requests; each participant meets them in a random season order

  var AREAS = {
    picking: { name: 'Picking', unit: 'order', units: 'orders', easy: 'single-item orders', hard: 'multi-item orders',
      easyA: 'a single-item order', hardA: 'a multi-item order', easyDay: 'Single-item order days', hardDay: 'Multi-item order days',
      lead: 'picker', leadVerb: 'pick', follow: 'packer', followVerb: 'pack' },
    receiving: { name: 'Receiving', unit: 'pallet', units: 'pallets', easy: 'single-product pallets', hard: 'mixed-product pallets',
      easyA: 'a single-product pallet', hardA: 'a mixed-product pallet', easyDay: 'Single-product pallet days', hardDay: 'Mixed-product pallet days',
      lead: 'receiver', leadVerb: 'check in', follow: 'putaway driver', followVerb: 'put away' },
    returns: { name: 'Returns', unit: 'return', units: 'returns', easy: 'apparel returns', hard: 'electronics returns',
      easyA: 'an apparel return', hardA: 'an electronics return', easyDay: 'Apparel return days', hardDay: 'Electronics return days',
      lead: 'inspector', leadVerb: 'inspect', follow: 'restocker', followVerb: 'restock' },
    giftsets: { name: 'Gift Sets', unit: 'gift set', units: 'gift sets', easy: 'standard sets', hard: 'deluxe sets',
      easyA: 'a standard set', hardA: 'a deluxe set', easyDay: 'Standard set days', hardDay: 'Deluxe set days',
      lead: 'assembler', leadVerb: 'assemble', follow: 'gift wrapper', followVerb: 'wrap' },
    storeorders: { name: 'Store Orders', unit: 'store pallet', units: 'store pallets', easy: 'full-case pallets', hard: 'mixed-case pallets',
      easyA: 'a full-case pallet', hardA: 'a mixed-case pallet', easyDay: 'Full-case pallet days', hardDay: 'Mixed-case pallet days',
      lead: 'pallet builder', leadVerb: 'build', follow: 'loader', followVerb: 'wrap and load' },
    personalization: { name: 'Personalization', unit: 'item', units: 'items', easy: 'text engravings', hard: 'photo engravings',
      easyA: 'a text engraving', hardA: 'a photo engraving', easyDay: 'Text engraving days', hardDay: 'Photo engraving days',
      lead: 'engraver', leadVerb: 'engrave', follow: 'quality checker', followVerb: 'check' },
    parcelsort: { name: 'Parcel Sort', unit: 'parcel', units: 'parcels', easy: 'small parcels', hard: 'oversize parcels',
      easyA: 'a small parcel', hardA: 'an oversize parcel', easyDay: 'Small parcel days', hardDay: 'Oversize parcel days',
      lead: 'sorter', leadVerb: 'sort', follow: 'trailer loader', followVerb: 'load' },
    shelfstock: { name: 'Shelf Restocking', unit: 'case', units: 'cases', easy: 'standard cases', hard: 'fragile cases',
      easyA: 'a standard case', hardA: 'a fragile case', easyDay: 'Standard case days', hardDay: 'Fragile case days',
      lead: 'unpacker', leadVerb: 'unpack', follow: 'stocker', followVerb: 'shelve' },
    labeling: { name: 'Labeling', unit: 'carton', units: 'cartons', easy: 'domestic cartons', hard: 'international cartons',
      easyA: 'a domestic carton', hardA: 'an international carton', easyDay: 'Domestic carton days', hardDay: 'International carton days',
      lead: 'labeler', leadVerb: 'label', follow: 'stacker', followVerb: 'stack' },
    garments: { name: 'Garment Prep', unit: 'garment', units: 'garments', easy: 'folded garments', hard: 'hanging garments',
      easyA: 'a folded garment', hardA: 'a hanging garment', easyDay: 'Folded garment days', hardDay: 'Hanging garment days',
      lead: 'presser', leadVerb: 'steam', follow: 'bagger', followVerb: 'bag' },
    // used only for the two practice requests
    sampleroom: { name: 'Sample Room', unit: 'sample box', units: 'sample boxes', easy: '', hard: '', easyA: '', hardA: '', easyDay: '', hardDay: '',
      lead: 'box packer', leadVerb: 'pack', follow: 'box sealer', followVerb: 'seal' }
  };

  /* Type codes. First letter = what is uncertain:
       D  the kind of day (each day equally likely easy or hard)   -> the right average is the mean of the two RATES
       O  the kind of unit (each unit equally likely easy or hard) -> the right average is the mean of the two TIMES
       N  nothing (baseline)
     Second letter = crew staffed: U the crew doing the work, D the crew downstream of a fixed permanent crew.
     The 20 requests form four blocks (A to D) of five: one each of DU, DD, OU, OD and one baseline (NU or ND).
     In every block each group has one medium-spread (M) and one large-spread (L) trap. The five departments
     rotate through the types, so no department is a trap for the same group in every season.
     Times are minutes per unit. W = season work in units. m = permanent feeder crew. tF = downstream minutes per unit. */
  var RAW = [
    { id: 'A_picking', block: 'A', area: 'picking', type: 'DU', spread: 'M', tE: 10, tH: 30, W: 15360 },
    { id: 'A_receiving', block: 'A', area: 'receiving', type: 'OD', spread: 'L', tE: 4, tH: 20, m: 40, tF: 3 },
    { id: 'A_returns', block: 'A', area: 'returns', type: 'DD', spread: 'L', tE: 3, tH: 15, m: 30, tF: 3 },
    { id: 'A_giftsets', block: 'A', area: 'giftsets', type: 'OU', spread: 'M', tE: 2, tH: 6, W: 96000 },
    { id: 'A_storeorders', block: 'A', area: 'storeorders', type: 'NU', spread: '', t: 20, W: 13440 },

    { id: 'B_picking', block: 'B', area: 'picking', type: 'OD', spread: 'M', tE: 5, tH: 15, m: 40, tF: 3 },
    { id: 'B_receiving', block: 'B', area: 'receiving', type: 'DD', spread: 'M', tE: 4, tH: 12, m: 40, tF: 3 },
    { id: 'B_returns', block: 'B', area: 'returns', type: 'OU', spread: 'L', tE: 2, tH: 10, W: 86400 },
    { id: 'B_giftsets', block: 'B', area: 'giftsets', type: 'ND', spread: '', t: 5, m: 30, tF: 2 },
    { id: 'B_storeorders', block: 'B', area: 'storeorders', type: 'DU', spread: 'L', tE: 12, tH: 60, W: 9600 },

    { id: 'C_picking', block: 'C', area: 'picking', type: 'DD', spread: 'L', tE: 6, tH: 30, m: 27, tF: 10 },
    { id: 'C_receiving', block: 'C', area: 'receiving', type: 'OU', spread: 'M', tE: 5, tH: 15, W: 23040 },
    { id: 'C_returns', block: 'C', area: 'returns', type: 'NU', spread: '', t: 10, W: 30720 },
    { id: 'C_giftsets', block: 'C', area: 'giftsets', type: 'DU', spread: 'M', tE: 5, tH: 15, W: 38400 },
    { id: 'C_storeorders', block: 'C', area: 'storeorders', type: 'OD', spread: 'L', tE: 6, tH: 30, m: 27, tF: 10 },

    { id: 'D_picking', block: 'D', area: 'picking', type: 'OU', spread: 'L', tE: 4, tH: 20, W: 28800 },
    { id: 'D_receiving', block: 'D', area: 'receiving', type: 'ND', spread: '', t: 6, m: 30, tF: 2 },
    { id: 'D_returns', block: 'D', area: 'returns', type: 'DU', spread: 'L', tE: 6, tH: 30, W: 28800 },
    { id: 'D_giftsets', block: 'D', area: 'giftsets', type: 'OD', spread: 'M', tE: 4, tH: 12, m: 40, tF: 3 },
    { id: 'D_storeorders', block: 'D', area: 'storeorders', type: 'DD', spread: 'M', tE: 20, tH: 60, m: 40, tF: 12 }
  ];

  var PRACTICE_RAW = [
    { id: 'P1_sampleroom', block: '', area: 'sampleroom', type: 'NU', spread: '', t: 5, W: 19200 },
    { id: 'P2_sampleroom', block: '', area: 'sampleroom', type: 'ND', spread: '', t: 5, m: 6, tF: 10 }
  ];

  function clean(x) { return Math.round(x * 1e6) / 1e6; }

  function derive(raw) {
    var it = {}, k;
    for (k in raw) it[k] = raw[k];
    it.mix = { D: 'day', O: 'unit', N: 'none' }[it.type[0]];
    it.crew = { U: 'own', D: 'downstream' }[it.type[1]];
    var rateAT, rateAR, rateTrue;
    if (it.mix === 'none') {
      it.r = 60 / it.t; rateAT = rateAR = rateTrue = it.r;
    } else {
      it.rE = 60 / it.tE; it.rH = 60 / it.tH;
      rateAT = 60 / ((it.tE + it.tH) / 2);   // average the two times, then convert
      rateAR = (it.rE + it.rH) / 2;          // average the two rates
      rateTrue = it.mix === 'day' ? rateAR : rateAT;
    }
    var need;
    if (it.crew === 'own') need = function (rate) { return it.W / (K.hoursPerTemp * rate); };
    else { it.rF = 60 / it.tF; need = function (rate) { return it.m * rate / it.rF; }; }
    it.n_correct = clean(need(rateTrue));       // cheapest booking, both on average and in the average season
    it.n_avg_times = clean(need(rateAT));
    it.n_avg_rates = clean(need(rateAR));
    it.hours_needed = clean(it.n_correct * K.hoursPerTemp);   // hours the work takes in an average season
    it.min_cost = it.n_correct * K.feePerTemp;
    return it;
  }

  var ITEMS = RAW.map(derive);
  var PRACTICE = PRACTICE_RAW.map(derive);
  function predicted(item, metric) { return metric === 'MIN' ? item.n_avg_times : item.n_avg_rates; }

  /* Plays out one season for an item. rnd() returns a uniform number in [0,1).
     Returns the hours of work the staffed crew's task turned out to need, plus what happened. */
  function simulate(item, rnd) {
    var D = K.days, k, j, i, hours, out = { mix: item.mix };
    if (item.mix === 'none') { out.hours = item.hours_needed; return out; }
    if (item.mix === 'day') {
      k = 0; for (i = 0; i < D; i++) if (rnd() < 0.5) k++;
      var perWorker = K.hoursPerDay * (k * item.rE + (D - k) * item.rH);   // units one lead worker completes this season
      out.easyDays = k; out.hardDays = D - k;
      if (item.crew === 'own') hours = K.hoursPerTemp * item.W / perWorker;
      else { out.units = Math.round(item.m * perWorker); hours = item.m * perWorker * item.tF / 60; }
    } else if (item.crew === 'own') {
      j = 0; for (i = 0; i < item.W; i++) if (rnd() < 0.5) j++;
      out.easyUnits = j; out.hardUnits = item.W - j;
      hours = (j * item.tE + (item.W - j) * item.tH) / 60;
    } else {
      var T = item.m * K.hoursPerTemp * 60, used = 0, e = 0, h = 0, x;
      for (;;) { x = rnd() < 0.5; var t = x ? item.tE : item.tH; if (used + t > T) break; used += t; if (x) e++; else h++; }
      out.easyUnits = e; out.hardUnits = h; out.units = e + h;
      hours = (e + h) * item.tF / 60;
    }
    out.hours = Math.round(hours);
    return out;
  }

  /* Cost of booking n temps when the work needs `hours` hours (default: the average season). */
  function outcome(item, n, hours) {
    var H = hours == null ? item.hours_needed : hours;
    var booked = K.hoursPerTemp * n;
    var used = Math.min(booked, H), idle = Math.max(0, booked - H), rush = Math.max(0, H - booked);
    var cost = K.wage * booked + K.rush * rush;
    var lowest = K.wage * H;   // lowest cost that was possible for this outcome
    return { temps: n, hours_needed: H, booked: booked, used: used, idle: idle, rush: rush, cost: cost, lowest_cost: lowest,
      excess_share: clean((cost - lowest) / item.min_cost),
      signed_dev: clean((n - item.n_correct) / item.n_correct) };
  }

  function bonus(item, n, hours) {
    var ex = outcome(item, n, hours).excess_share;
    return Math.round(100 * K.bonusBase * Math.max(0, 1 - 2 * ex)) / 100;
  }

  /* Expected labor cost of booking n temps, over all the ways the season can turn out.
     Exact for day uncertainty (binomial over days); normal approximation for unit uncertainty, where the
     season total is almost certain anyway. Used as the long-run benchmark in the data. */
  function pnorm(z) { var t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2);
    var p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
  function expectedCost(item, n) {
    var B = K.hoursPerTemp * n, base = K.wage * B, D = K.days, k;
    if (item.mix === 'none') return base + K.rush * Math.max(0, item.hours_needed - B);
    if (item.mix === 'day') {
      var p = Math.pow(0.5, D), sum = 0;
      for (k = 0; k <= D; k++) {
        var per = K.hoursPerDay * (k * item.rE + (D - k) * item.rH);
        var H = item.crew === 'own' ? K.hoursPerTemp * item.W / per : item.m * per * item.tF / 60;
        sum += p * Math.max(0, H - B);
        p = p * (D - k) / (k + 1);
      }
      return base + K.rush * sum;
    }
    var sd;
    if (item.crew === 'own') sd = Math.sqrt(item.W) / 2 * (item.tH - item.tE) / 60;
    else { var mu = (item.tE + item.tH) / 2, st = (item.tH - item.tE) / 2, T = item.m * K.hoursPerTemp * 60;
      sd = item.tF / 60 * Math.sqrt(T * st * st / (mu * mu * mu)); }
    var z = (item.hours_needed - B) / sd;
    return base + K.rush * sd * (0.3989423 * Math.exp(-z * z / 2) + z * pnorm(z));
  }

  function fmt(x) { return Number(x).toLocaleString('en-US'); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* Builds the supervisor's memo for an item in one house metric ('MIN' or 'RATE').
     Returns { area, crewRole, before: [html], table: {head:[..], rows:[[..]]} | null, after: [html], question } */
  function memo(item, metric) {
    var A = AREAS[item.area], min = metric === 'MIN';
    var before = [], after = [], table = null;
    var role = item.crew === 'own' ? A.lead : A.follow;
    var paceHead = min ? 'Minutes it takes one ' + A.lead + ' to complete 1 ' + A.unit
                       : cap(A.units) + ' one ' + A.lead + ' completes per hour';
    var paceE = min ? item.tE : item.rE, paceH = min ? item.tH : item.rH;

    if (item.crew === 'own') before.push('This season we have to <b>' + A.leadVerb + ' ' + fmt(item.W) + ' ' + A.units + ' in total</b>.');
    else before.push('Our <b>' + item.m + ' permanent ' + A.lead + 's</b> work all ' + K.days + ' days, 8 hours a day.');

    if (item.mix === 'day') {
      before.push('The work comes in two kinds of days. <b>Each day is equally likely to be ' + A.easyA + ' day or ' + A.hardA +
        ' day</b>, and nobody knows which until the day arrives.');
      table = { head: ['Kind of day', paceHead], rows: [[A.easyDay, paceE], [A.hardDay, paceH]] };
      if (item.crew === 'own') after.push('The ' + fmt(item.W) + ' can be any combination of the two kinds.');
    } else if (item.mix === 'unit') {
      before.push('<b>Each ' + A.unit + (item.crew === 'own' ? '' : ' they handle') + ' is equally likely to be ' + A.easyA + ' or ' + A.hardA +
        '</b>, and nobody knows which until it arrives. The two kinds come mixed together all day, every day.');
      table = { head: ['Kind of ' + A.unit, paceHead], rows: [[cap(A.easy), paceE], [cap(A.hard), paceH]] };
    } else {
      before.push(min
        ? 'One ' + A.lead + ' takes <b>' + item.t + ' minutes</b> per ' + A.unit + '.'
        : 'One ' + A.lead + ' completes <b>' + item.r + ' ' + A.units + '</b> per hour.');
    }

    if (item.crew === 'downstream') {
      var kinds = item.mix !== 'none';
      after.push('Agency ' + A.follow + 's then have to <b>' + A.followVerb + ' everything the ' + A.lead + 's complete</b>.');
      after.push(min
        ? 'One ' + A.follow + ' takes <b>' + item.tF + ' minutes</b> per ' + A.unit + (kinds ? ', whichever kind it is.' : '.')
        : 'One ' + A.follow + ' completes <b>' + item.rF + ' ' + A.units + '</b> per hour' + (kinds ? ', whichever kind they are.' : '.'));
      after.push('Finished work can wait in a staging area, so the ' + A.follow + 's only need to get through the season’s total.');
    }

    return { area: A.name, crewRole: role, before: before, table: table, after: after,
      question: 'How many agency ' + role + 's do you book for the season?' };
  }

  /* One line for the season report saying how the uncertain part turned out. */
  function whatHappened(item, draw) {
    var A = AREAS[item.area];
    if (!draw || item.mix === 'none') return '';
    if (item.mix === 'day') return draw.easyDays + ' ' + A.easyDay.toLowerCase() + ', ' + draw.hardDays + ' ' + A.hardDay.toLowerCase();
    return fmt(draw.easyUnits) + ' ' + A.easy + ', ' + fmt(draw.hardUnits) + ' ' + A.hard;
  }

  function blockItems(b) { return ITEMS.filter(function (i) { return i.block === b; }); }
  function byId(id) {
    var all = ITEMS.concat(PRACTICE);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  return { K: K, SEASONS: SEASONS, BLOCKS: BLOCKS, AREAS: AREAS, ITEMS: ITEMS, PRACTICE: PRACTICE,
    memo: memo, whatHappened: whatHappened, simulate: simulate, outcome: outcome, bonus: bonus,
    expectedCost: expectedCost, predicted: predicted, blockItems: blockItems, byId: byId, fmt: fmt, cap: cap };
});
