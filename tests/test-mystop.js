// Checks the saved-stop maths as shipped: which bus counts as "coming to
// you", how far away it is along the road rather than across country, how
// many stops sit in between, and the words the card actually prints.
//
// The code under test is pulled straight out of index.html by its comment
// markers, like the other suites, so a passing run here cannot drift from
// what the app does. Keep the markers intact when editing that region.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const prog = html.slice(html.indexOf('// ---- ROUTE PROGRESS + WRONG-DIRECTION GUARD'),
                        html.indexOf('// ---- END ROUTE PROGRESS'));
const mine = html.slice(html.indexOf("// ---- THE READER'S OWN STOP (unit tested)"),
                        html.indexOf('// ---- END MY STOP'));
const hav = html.slice(html.indexOf('function haversineKm(a,b){'), html.indexOf('function timeAgo(ts){'));
const S = {};
new Function('S', hav + prog + mine +
  'S.buildRouteChain=buildRouteChain;S.routeProgressKm=routeProgressKm;' +
  'S.stopChainKms=stopChainKms;S.approachInfo=approachInfo;S.myStopWords=myStopWords;' +
  'S.haversineKm=haversineKm;S.namedStopKms=namedStopKms;S.stopsBetween=stopsBetween;S.rideState=rideState;' +
  'S.aboardBus=aboardBus;S.aboardInfo=aboardInfo;S.aboardWords=aboardWords;S.stopsAway=stopsAway;S.stopsBack=stopsBack;' +
  'S.makeStopGuard=makeStopGuard;S.stopGuardUpdate=stopGuardUpdate;S.STOP_ARM_KM=STOP_ARM_KM;S.STOP_REACHED_KM=STOP_REACHED_KM;S.AT_STOP_KM=AT_STOP_KM;' +
  'S.stopsRead=stopsRead;S.stopsSplit=stopsSplit;S.stopsKeep=stopsKeep;S.stopsWith=stopsWith;S.stopsWithout=stopsWithout;S.stopWayNow=stopWayNow;S.getOffWay=getOffWay;S.otherWay=otherWay;' +
  'S.placeWords=placeWords;S.parsePlaces=parsePlaces;S.placeIndex=placeIndex;S.stopSearch=stopSearch;S.PLACE_KM=PLACE_KM;S.PLACE_HITS=PLACE_HITS;')(S);

const txt = fs.readFileSync(path.join(ROOT, 'config-template.txt'), 'utf8').split(/\r?\n/);
const CP = txt.filter(l => l.trim().startsWith('CHECKPOINT =')).map(l => {
  const p = l.split('=')[1].split('|').map(x => x.trim());
  return { name: p[0], short: p[1], lat: +p[2], lng: +p[3] };
});
const STOPS = txt.filter(l => l.trim().startsWith('STOP =')).map(l => {
  const p = l.split('=')[1].split('|').map(x => x.trim());
  return { name: p[0], lat: +p[1], lng: +p[2], conf: (p[3] || 'M').toUpperCase() };
});
const CHAIN = S.buildRouteChain(CP);
const KMS = S.stopChainKms(STOPS, CP, CHAIN);

let fail = 0;
const check = (c, label, note) => { console.log((c ? 'PASS  ' : 'FAIL  ') + label + (note ? '   ' + note : '')); if (!c) fail++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const stop = n => { const s = STOPS.find(x => x.name === n); if (!s) throw new Error('no stop named ' + n); return s; };
const kmOf = n => S.routeProgressKm(stop(n), CP, CHAIN);
const bus = (dir, atStop, id) => ({ id: id || atStop, direction: dir, ts: 1, km: kmOf(atStop) });

console.log(`route is ${CHAIN[CHAIN.length - 1].toFixed(1)} km over ${CP.length} checkpoints, ${STOPS.length} stops\n`);

console.log('=== 1. every stop lands on the chain, in route order ===');
check(KMS.length === STOPS.filter(s => !isNaN(s.lat)).length,
  'every stop with coordinates gets a position', `${KMS.length} of ${STOPS.length}`);
check(KMS.every((k, i) => i === 0 || k >= KMS[i - 1]), 'and they come back sorted along the route');
check(KMS[0] >= 0 && KMS[KMS.length - 1] <= CHAIN[CHAIN.length - 1] + 0.001,
  'none of them fall off either end', `${KMS[0].toFixed(2)} to ${KMS[KMS.length - 1].toFixed(2)} km`);
// The list in config.txt is merged from two posters and is NOT in strict
// route order — the trap that made the direction guard use the checkpoints
// instead. Sorting by projected distance is what makes the count above
// independent of that, so prove the two orders really do differ.
{
  const listOrder = STOPS.filter(s => !isNaN(s.lat)).map(s => S.routeProgressKm(s, CP, CHAIN));
  const outOfOrder = listOrder.filter((k, i) => i && k < listOrder[i - 1]).length;
  check(outOfOrder > 0,
    'config order is not route order, so counting must not rely on it',
    `${outOfOrder} stops sit behind their predecessor in the file`);
}

console.log('\n=== 2. only buses that still have to reach you count ===');
{
  const me = kmOf('Manggahan');
  const behind = S.approachInfo([bus('north', 'Biclatan')], me, KMS, 'all');
  check(!!behind, 'a northbound bus short of your stop is reported');
  const past = S.approachInfo([bus('north', 'New Imus City Hall')], me, KMS, 'all');
  check(past === null, 'a northbound bus that already passed you is not',
    'it is not an answer to "when can I get on one"');
  // Southbound runs the chain the other way, so the same two facts invert.
  const sBehind = S.approachInfo([bus('south', 'New Imus City Hall')], me, KMS, 'all');
  check(!!sBehind, 'a southbound bus above your stop is reported');
  const sPast = S.approachInfo([bus('south', 'Biclatan')], me, KMS, 'all');
  check(sPast === null, 'a southbound bus already below it is not');
}

console.log('\n=== 3. the nearest one wins, and the filter is obeyed ===');
{
  const me = kmOf('New Imus City Hall');
  // Far bus first in the array, so passing this cannot be an accident of order.
  const list = [bus('north', 'Manggahan', 'far'), bus('north', 'SM City General Trias', 'near')];
  const got = S.approachInfo(list, me, KMS, 'all');
  check(got && got.id === 'near', 'the closest approaching bus is chosen, not the first in the list',
    got ? `${got.id} at ${got.km.toFixed(1)} km` : 'nothing');

  const mixed = [bus('north', 'Manggahan', 'nb'), bus('south', 'PITX', 'sb')];
  check(S.approachInfo(mixed, me, KMS, 'north').id === 'nb', 'filtering to northbound ignores the southbound bus');
  check(S.approachInfo(mixed, me, KMS, 'south').id === 'sb', 'and the other way round');
  check(S.approachInfo([bus('south', 'PITX', 'sb')], me, KMS, 'north') === null,
    'a filter with nothing behind it reports nothing rather than the wrong bus');
}

console.log('\n=== 4. distance follows the road, not the crow ===');
// The Tagaytay ridge hook doubles back on itself. Someone waiting at Salaban
// is 1.2 km from a bus at Metrogate in a straight line and 3.5 km by road,
// which is the difference between "it is basically here" and "you have a few
// minutes". This is the whole reason the measurement projects onto the chain.
{
  const me = kmOf("Salaban (Shakey's Bypass)");
  const got = S.approachInfo([bus('north', 'Metrogate Tagaytay')], me, KMS, 'all');
  const crow = S.haversineKm(stop('Metrogate Tagaytay'), stop("Salaban (Shakey's Bypass)"));
  check(!!got && near(got.km, 3.5, 0.15), 'the ridge hook is measured along the route',
    got ? `${got.km.toFixed(1)} km by road` : 'nothing');
  check(crow < 1.5, 'a straight line would have called the same bus far closer',
    `${crow.toFixed(1)} km as the crow flies — off by ${(got.km / crow).toFixed(1)}x`);
}

console.log('\n=== 5. how many stops are in between ===');
// Read straight off config-template.txt: between Biclatan and New Imus City
// Hall lie Manggahan, LPU-Cavite, Monterey, Sunny Brooke, Vista Mall,
// Santiago, SM City General Trias, Greengate Homes and Malagasang 1-G.
{
  const me = kmOf('New Imus City Hall');
  const got = S.approachInfo([bus('north', 'Biclatan')], me, KMS, 'all');
  check(got.stops === 9, 'nine stops sit between Biclatan and New Imus City Hall', `counted ${got.stops}`);
  check(!KMS.some(k => k === me && k > Math.min(got.busKm, me) && k < Math.max(got.busKm, me)),
    'and your own stop is never counted as one of them');

  // Adjacent stops have nothing between them, which is the wording's other branch.
  const next = S.approachInfo([bus('north', 'Ospital ng Imus')], kmOf('Alapan 2-B'), KMS, 'all');
  check(next.stops === 0, 'consecutive stops report none in between', `counted ${next.stops}`);
}

console.log('\n=== 6. the words the card prints ===');
{
  const far = S.approachInfo([bus('north', 'Biclatan')], kmOf('New Imus City Hall'), KMS, 'all');
  check(S.myStopWords(far) === '▲ Northbound · 13 km away · about 9 stops before yours',
    'a distant northbound bus reads in whole km', `"${S.myStopWords(far)}"`);

  const mid = S.approachInfo([bus('north', 'Metrogate Tagaytay')], kmOf("Salaban (Shakey's Bypass)"), KMS, 'all');
  check(/^▲ Northbound · 3\.5 km away · about \d+ stops? before yours$/.test(S.myStopWords(mid)),
    'under 10 km it gains a decimal, because 3 vs 4 km is a real wait', `"${S.myStopWords(mid)}"`);

  const close = S.approachInfo([{ id: 'c', direction: 'south', ts: 1, km: kmOf('Manggahan') + 0.2 }],
    kmOf('Manggahan'), KMS, 'all');
  check(S.myStopWords(close).indexOf('under 500 m away') > 0,
    'inside half a km it stops quoting a number the phone cannot back up', `"${S.myStopWords(close)}"`);
  check(S.myStopWords(close).indexOf('▼ Southbound') === 0, 'and it names the direction it is coming from');
  check(S.myStopWords(close).indexOf('yours is the next stop') > 0,
    'with nothing in between, it says so rather than printing "about 0 stops"');
  check(S.myStopWords(null) === null, 'no bus coming produces no sentence at all');
  // Never minutes. An ETA needs travel-time history this system does not keep,
  // so the card must not learn to imply one.
  [far, mid, close].forEach((i, n) => check(!/\bmin|\bETA|arriv/i.test(S.myStopWords(i)),
    `sentence ${n + 1} promises no arrival time`, S.myStopWords(i)));
}

console.log('\n=== 7. nothing here throws on a half-built page ===');
{
  const me = kmOf('Manggahan');
  check(S.approachInfo([], me, KMS, 'all') === null, 'an empty bus list returns null');
  check(S.approachInfo([bus('north', 'Biclatan')], null, KMS, 'all') === null, 'no saved stop returns null');
  check(S.approachInfo([bus('north', 'Biclatan')], NaN, KMS, 'all') === null, 'an unplaceable stop returns null');
  check(S.approachInfo([{ id: 'x', direction: 'north', ts: 1, km: null }], me, KMS, 'all') === null,
    'a bus that cannot be placed on the chain is skipped, not counted as here');
  check(S.stopChainKms([], CP, CHAIN).length === 0, 'no stops configured yields no positions');
  check(S.stopChainKms([{ name: 'bad', lat: NaN, lng: NaN }], CP, CHAIN).length === 0,
    'a stop with unreadable coordinates is dropped rather than placed at zero');
  check(S.stopChainKms(STOPS, [], []).length === 0, 'and with no checkpoints yet, nothing is placed');
}

console.log('\n=== 8. the stop-by-stop card draws the stops it counted ===');
// The card under the map draws one dot per stop still to pass and names the
// next one. If the dots came from a different projection than the count,
// the picture and the number beside it would disagree on the same card.
{
  const NAMED = S.namedStopKms(STOPS, CP, CHAIN);
  check(NAMED.length === KMS.length && NAMED.every((s, i) => s.km === KMS[i]),
    'the named stops are the counted stops, in the same order', `${NAMED.length} stops`);
  check(NAMED.every(s => typeof s.name === 'string' && s.name.length > 0), 'and every one has its name');

  const me = kmOf('New Imus City Hall');
  const nb = S.approachInfo([bus('north', 'Biclatan')], me, KMS, 'all');
  const nbList = S.stopsBetween(nb, me, NAMED);
  check(nbList.length === nb.stops, 'northbound: one dot per stop it counted', `${nbList.length} vs ${nb.stops}`);
  // The same nine section 5 reads off the template, though not in the
  // template's order: Manggahan and LPU-Cavite stand side by side, 120 m
  // apart along the chain, so which of them is "next" is the projection's
  // call. What has to hold is that the list runs the way the bus does.
  const NINE = ['Manggahan', 'LPU-Cavite', 'Monterey', 'Sunny Brooke', 'Vista Mall General Trias',
                'Santiago', 'SM City General Trias', 'Greengate Homes', 'Malagasang 1-G'];
  check(nbList.map(s => s.name).sort().join('|') === NINE.slice().sort().join('|'),
    'they are the nine stops between Biclatan and New Imus City Hall', nbList.map(s => s.name).join(', '));
  check(nbList.every((s, i) => i === 0 || s.km >= nbList[i - 1].km) && nbList[0].km > nb.busKm,
    'listed in the order a northbound bus meets them, nearest first', nbList[0] && nbList[0].name);
  check(nbList[nbList.length - 1].name === 'Malagasang 1-G', 'and the last is the one just before yours',
    nbList[nbList.length - 1].name);

  // Southbound runs the chain the other way, so the same stretch reads in
  // reverse: the next stop is the one nearest the bus, not the lowest km.
  const sbMe = kmOf('Biclatan');
  const sb = S.approachInfo([bus('south', 'New Imus City Hall')], sbMe, KMS, 'all');
  const sbList = S.stopsBetween(sb, sbMe, NAMED);
  check(sbList.length === sb.stops, 'southbound: one dot per stop it counted', `${sbList.length} vs ${sb.stops}`);
  check(sbList.every((s, i) => i === 0 || s.km <= sbList[i - 1].km) && sbList[0].name === 'Malagasang 1-G',
    'read the other way: its next stop is the far end of the same list', sbList[0] && sbList[0].name);

  const adj = S.approachInfo([bus('north', 'Ospital ng Imus')], kmOf('Alapan 2-B'), KMS, 'all');
  check(S.stopsBetween(adj, kmOf('Alapan 2-B'), NAMED).length === 0, 'consecutive stops: no dots, no next-stop name');
  check(S.stopsBetween(null, me, NAMED).length === 0 && S.stopsBetween(nb, null, NAMED).length === 0,
    'no bus or no stop: an empty line, not a throw');
}

console.log('\n=== 9. Malapit na, Sakay na: louder, never sooner than true ===');
// The card raises its voice twice: two stops or fewer is Malapit na, yours
// being next with the bus inside 2 km is Sakay na. Both are counts, like
// the rest of the card. Neither is a time.
{
  check(S.rideState(null) === '', 'no bus: nothing to say');
  check(S.rideState({ stops: 0, km: 1.2 }) === 'here', 'next stop is yours and it is close: Sakay na');
  check(S.rideState({ stops: 0, km: 3.4 }) === 'near', 'next stop is yours but it is still a way off: only Malapit na');
  check(S.rideState({ stops: 2, km: 5 }) === 'near', 'two stops before yours: Malapit na');
  check(S.rideState({ stops: 3, km: 2 }) === '', 'three stops: the card stays quiet, however close in km');
  // Real buses, real stops: a bus one stop short of the reader really does say Malapit na.
  const me = kmOf('New Imus City Hall');
  const one = S.approachInfo([bus('north', 'Malagasang 1-G')], me, KMS, 'all');
  check(S.rideState(one) !== '', 'a bus at the stop before yours is never quiet', `stops ${one.stops}, ${one.km.toFixed(1)} km`);

  // Everything renderMyStop prints is assembled from string literals in its
  // own body. None of them may learn to say minutes or arrival either.
  // Comment lines go first: an apostrophe in one ("a phone's width") would
  // throw the quote matching out of step for the rest of the function.
  const body = html.slice(html.indexOf('function renderMyStop('), html.indexOf('function openStopPicker('))
    .replace(/^\s*\/\/.*$/gm, '');
  const literals = body.match(/'(?:[^'\\]|\\.)*'/g) || [];
  const bad = literals.filter(l => /\bmin|\bETA|arriv|\bsoon\b|on time/i.test(l));
  // And the strings it is known to print are among those read, so a quote
  // matcher that has lost its place cannot pass by reading nothing.
  const seen = ['Sakay na!', 'Malapit na!', 'stop is yours', 'two stops away'].every(w => literals.some(l => l.includes(w)));
  check(seen && bad.length === 0, 'no string the card can print promises a time',
    bad.length ? bad.join(' ') : literals.length + ' strings read');
  // The buzz is one more thing a page could quietly start remembering.
  check(/sessionStorage\.setItem\('wt-buzz'/.test(html) && !/localStorage\.\w+\(\s*'wt-buzz'/.test(html),
    'the buzz switch lasts the visit only, so it is not a fourth thing kept between visits');
}

console.log('\n=== 10. on the bus already: your own bus, to where you get off ===');
// Waiting asks "which bus reaches me"; riding asks "how far is MY bus from
// my stop". The nearest coming bus is the wrong answer on board, so the
// riding card follows one bus only: the one this phone is sharing, or the
// one its reader said they are on.
{
  const me = kmOf('New Imus City Hall');
  // Two northbound buses short of the stop: one running ahead, one behind.
  const ahead = { id: 'ahead', direction: 'north', ts: 1, km: kmOf('SM City General Trias'), members: ['ahead'] };
  const mine = { id: 'mine', direction: 'north', ts: 1, km: kmOf('Biclatan'), members: ['mine', 'other'] };
  const waiting = S.approachInfo([ahead, mine], me, KMS, 'all');
  check(waiting.id === 'ahead', 'waiting at the stop, the bus running ahead is the one coming', waiting.id);

  check(S.aboardBus([ahead, { ...mine, self: true }], null).id === 'mine',
    'a sharer\'s bus is the one the server flagged as theirs, with nothing asked of them');
  check(S.aboardBus([ahead, mine], 'other').id === 'mine',
    'a rider\'s pick is found by any id in the cluster, because clusters reorder');
  check(S.aboardBus([ahead, { ...mine, self: true }], 'ahead').id === 'mine',
    'and while sharing, the server\'s answer wins over a pick');
  check(S.aboardBus([ahead], 'gone') === null && S.aboardBus([], 'mine') === null && S.aboardBus([ahead, mine], null) === null,
    'a bus that has left the map, or no pick at all, is no bus rather than the nearest one');

  const on = S.aboardInfo(mine, me, KMS);
  check(!on.passed && on.id === 'mine' && on.stops === 9,
    'riding, the card counts down on your own bus, not the one ahead of it', `${on.stops} stops, ${on.km.toFixed(1)} km`);
  check(S.stopsBetween(on, me, S.namedStopKms(STOPS, CP, CHAIN)).length === on.stops,
    'and names the same stops, through the same stopsBetween()');
  check(S.aboardWords(on) === '▲ Northbound · on your bus · 13 km to go · about 9 stops before yours',
    'its sentence says it is your bus and how far is left', `"${S.aboardWords(on)}"`);

  const last = S.aboardInfo({ id: 'm', direction: 'north', ts: 1, km: kmOf('Malagasang 1-G') }, me, KMS);
  check(S.rideState(last) !== '', 'one stop out, the card speaks up, as it does at the roadside');
  const at = S.aboardInfo({ id: 'm', direction: 'north', ts: 1, km: me + 0.2 }, me, KMS);
  check(!at.passed && at.km === 0 && S.rideState(at) === 'here',
    'a fix just past the sign is still at your stop, not behind it', 'phones wobble and buses pull in beyond the sign');
  const gone = S.aboardInfo({ id: 'm', direction: 'north', ts: 1, km: kmOf('Ospital ng Imus') }, me, KMS);
  check(gone.passed && S.aboardWords(gone) === '▲ Northbound · your stop is behind this bus',
    'past it, it says so rather than counting backwards', `"${S.aboardWords(gone)}"`);
  // Southbound runs the chain the other way, so "to go" inverts with it.
  const sbOn = S.aboardInfo({ id: 's', direction: 'south', ts: 1, km: kmOf('New Imus City Hall') }, kmOf('Biclatan'), KMS);
  check(!sbOn.passed && sbOn.stops === 9, 'southbound counts down the other way along the chain', `${sbOn.stops} stops`);
  check(S.aboardInfo({ id: 's', direction: 'south', ts: 1, km: kmOf('Biclatan') }, me, KMS).passed,
    'and a southbound bus below your stop has passed it');

  check(S.aboardInfo(null, me, KMS) === null && S.aboardInfo(mine, null, KMS) === null &&
        S.aboardInfo({ id: 'x', direction: 'north', ts: 1, km: null }, me, KMS) === null && S.aboardWords(null) === null,
    'no bus, no stop, or a bus off the chain: nothing, never a throw');
  [on, last, at, gone, sbOn].forEach((i, n) => check(!/\bmin|\bETA|arriv|\bsoon\b/i.test(S.aboardWords(i)),
    `riding sentence ${n + 1} promises no arrival time`, S.aboardWords(i)));

  // The riding card's own strings are in the same functions section 9 read.
  const body = html.slice(html.indexOf('function renderMyStop('), html.indexOf('function openStopPicker('))
    .replace(/^\s*\/\/.*$/gm, '');
  check(['Bababa na!', 'Get ready to get off.', 'I got off', 'Your bus'].every(w => body.includes(w)),
    'the riding card says Bababa na and offers "I got off", from the region the time check reads');
  // Which bus you are on is about you, so it is held like the buzz: for the
  // visit, on this phone, and never sent.
  check(/sessionStorage\.setItem\('wt-aboard'/.test(html) && !/localStorage\.\w+\(\s*'wt-aboard'/.test(html),
    'the bus you said you are on lasts the visit only, so it is not a fifth thing kept between visits');
  check(!/rpc\([^)]*ABOARD/.test(html) && !/fetch\([^)]*ABOARD/.test(html),
    'and it is never put in a request');
}

console.log('\n=== 11. where the picture puts the bus ===');
// The card's picture (stopViewSvg) draws every stop still between the bus
// and yours, one even step of depth a stop: stopsAway() says how many steps
// away the bus is. Just over n with n stops between, up to n + 1, so the
// step it is on is the card's own count however far it is, and inside a
// step it goes by the road, so every position that arrives moves it on.
{
  const me = kmOf('New Imus City Hall');
  const at = (dir, km, mk) => S.approachInfo([{ id: 'b', direction: dir, ts: 1, km }], mk === undefined ? me : mk, KMS, 'all');
  const onStep = (f, n) => f > n && f <= n + 1 + 1e-9;
  // Northbound towards Imus from Mendez, the far end of the route, to the
  // stop, 100 m at a time.
  const from = kmOf('Crossing Mendez'), seq = [];
  for (let km = from; km <= me + 1e-9; km += 0.1) seq.push(at('north', km));
  const fs_ = seq.map(i => S.stopsAway(i, me, KMS));
  check(seq[0].stops > 20 && onStep(fs_[0], seq[0].stops), 'from the far end of the route it is as many stops away as the card says, not six',
    `${seq[0].stops} stops, ${fs_[0].toFixed(2)}`);
  check(fs_.every((f, i) => i === 0 || f <= fs_[i - 1] + 1e-9), 'and from there it only ever comes nearer, never back');
  const off = seq.map((i, k) => ({ n: i.stops, f: fs_[k] })).filter(x => !onStep(x.f, x.n));
  check(!off.length, 'with n stops still between, it is on the n-th step from your stop, all the way: the card\'s own count',
    off.slice(0, 3).map(x => x.n + ':' + x.f.toFixed(3)).join(' ') || `${seq.length} positions`);
  const moved = fs_.filter((f, i) => i && f < fs_[i - 1] - 1e-9).length;
  check(moved === fs_.length - 1, 'every 100 m of road moves it, near or far', `${moved} of ${fs_.length - 1}`);
  check(S.stopsAway(at('north', me - 0.001), me, KMS) < 0.01 && S.stopsAway(at('north', me), me, KMS) === 0,
    'and at your stop it is there');
  // Southbound runs the chain the other way, and is measured the other way.
  const sbMe = kmOf('Biclatan');
  const sb = S.approachInfo([{ id: 's', direction: 'south', ts: 1, km: kmOf('Monterey') }], sbMe, KMS, 'all');
  const sbF = S.stopsAway(sb, sbMe, KMS);
  check(onStep(sbF, sb.stops), 'southbound is measured down the chain, to the same steps', `${sb.stops} stops, ${sbF.toFixed(3)}`);
  // On board it reads aboardInfo()'s shape, and a fix just past the sign is at it.
  const on = S.aboardInfo({ id: 'm', direction: 'north', ts: 1, km: kmOf('Malagasang 1-G') }, me, KMS);
  const onF = S.stopsAway(on, me, KMS);
  check(onStep(onF, on.stops), 'riding, the same steps for your own bus', `${on.stops} stops, ${onF.toFixed(3)}`);
  const far = S.aboardInfo({ id: 'm', direction: 'north', ts: 1, km: from }, me, KMS);
  check(onStep(S.stopsAway(far, me, KMS), far.stops), 'from the far end too', `${far.stops} stops`);
  check(S.stopsAway(S.aboardInfo({ id: 'm', direction: 'north', ts: 1, km: me + 0.2 }, me, KMS), me, KMS) === 0,
    'and pulled in a little past the sign, it is at your stop');
  check(S.stopsAway(null, me, KMS) === null && S.stopsAway(at('north', from), null, KMS) === null &&
        S.stopsAway({ direction: 'north', busKm: NaN }, me, KMS) === null,
    'no bus, no stop or a bus off the chain: nothing to place, never a throw');
  // A place and nothing else: no clock is read, so it cannot become a time.
  check(!/Date|\bnow\b|\.ts\b|speed|minute/.test(S.stopsAway.toString()), 'it reads places along the road and nothing about time');

  // On board the picture stands each post as far back from your stop as its
  // stop is (stopsBack): the same stops, measured the way the bus comes.
  const back = S.stopsBack({ direction: 'north' }, me, KMS);
  check(back.length > 20 && back.every((w, i) => w > 0 && (i === 0 || w >= back[i - 1])),
    'stopsBack: every stop before yours, how far back from it, nearest first', `${back.length} stops`);
  const nb = at('north', kmOf('Biclatan'));
  check(back.filter(w => w < nb.km).length === nb.stops,
    'and the ones nearer than the bus are exactly the stops the card counts', `${nb.stops} stops`);
  const sbBack = S.stopsBack({ direction: 'south' }, sbMe, KMS);
  check(sbBack.length > 20 && sbBack.filter(w => w < sb.km).length === sb.stops,
    'southbound, back is the other way along the chain, and counts the same', `${sb.stops} stops`);
  check(S.stopsBack(null, me, KMS).length === 0 && S.stopsBack({ direction: 'north' }, null, KMS).length === 0,
    'no bus or no stop: nothing, never a throw');
}

console.log('\n=== 12. sharing stops at the stop you get off at ===');
// stopGuardUpdate() decides when a sharer's bus has come to their saved
// stop; checkTripGuards() then asks, and stops sharing if nobody answers
// (test-prompts.js drives that). A trip where the stop was never well ahead
// never arrives, so boarding at it is not getting off at it.
{
  const me = kmOf('SM City General Trias');
  const feed = (dir, kms, apart) => {
    const g = S.makeStopGuard(), out = [];
    kms.forEach(k => out.push(S.stopGuardUpdate(g, k, me, dir, apart === undefined ? Math.abs(me - k) : apart)));
    return { g, at: out.indexOf(true), hits: out.filter(Boolean).length };
  };
  const steps = (a, b, d) => { const o = []; for (let k = a; d > 0 ? k <= b + 1e-9 : k >= b - 1e-9; k += d) o.push(+k.toFixed(3)); return o; };
  const north = feed('north', steps(me - 6, me + 2, .05));
  check(north.hits === 1 && Math.abs(steps(me - 6, me + 2, .05)[north.at] - me) <= S.STOP_REACHED_KM + 1e-9,
    'northbound: true once, at the first fix within ' + S.STOP_REACHED_KM * 1000 + ' m of it', `${north.hits} hit`);
  const south = feed('south', steps(me + 6, me - 2, -.05));
  check(south.hits === 1, 'southbound, coming down the chain: the same, once', `${south.hits} hit`);
  check(feed('north', steps(me - 6, me - .2, .05)).hits === 0, 'not while the bus is still more than that short of it');
  check(feed('north', steps(me, me + 5, .05)).hits === 0 && !feed('north', steps(me, me + 5, .05)).g.armed,
    'boarding at it and riding away: never armed, never arriving');
  check(feed('north', steps(me - .45, me + .5, .05)).hits === 0,
    'boarding just short of it (450 m) is not arriving either: it was never well ahead');
  check(feed('north', [me - 3, me - 2, me + .31]).hits === 0 && feed('north', [me - 3, me - 2, me + .29]).hits === 1,
    'a first fix up to ' + S.AT_STOP_KM * 1000 + ' m past it is still at it; further past, the sharer stayed on');
  check(feed('north', steps(me - 6, me + 2, .05), .2).hits === 0,
    'far along the chain but near as the crow flies is never armed: the Tagaytay hook is no way to arrive');
  const g = S.makeStopGuard();
  check(S.stopGuardUpdate(g, me - 3, me, 'north', 3) === false && g.armed &&
        S.stopGuardUpdate(g, me, me, 'north', 0) === true && S.stopGuardUpdate(g, me, me, 'north', 0) === false,
    'armed while well ahead, true on arriving, and never again that trip');
  check(S.stopGuardUpdate(null, me, me, 'north', 0) === false && S.stopGuardUpdate(S.makeStopGuard(), null, me, 'north', 1) === false &&
        S.stopGuardUpdate(S.makeStopGuard(), me, NaN, 'north', 1) === false,
    'no guard, no bus on the chain or no stop: false, never a throw');
  check(!/Date|\bnow\b|speed|minute/.test(S.stopGuardUpdate.toString()), 'it reads places along the road and nothing about time');
}

console.log('\n=== 13. searching: the stops, and the places along the route that are not ===');
// assets/places.txt, from tools/make-places.js, is searched on the phone and
// never asked about. First the file as shipped, against config.txt rather
// than the template: it has to fit the route the app actually loads, and a
// fork that changed the route without running the tool again fails here.
{
  const text = fs.readFileSync(path.join(ROOT, 'assets', 'places.txt'), 'utf8');
  const cfg = fs.readFileSync(path.join(ROOT, 'config.txt'), 'utf8').split(/\r?\n/);
  const field = (l, n) => l.split('=').slice(1).join('=').split('|').map(x => x.trim())[n];
  const cps = cfg.filter(l => /^CHECKPOINT\s*=/.test(l.trim())).map(l => ({ lat: +field(l, 2), lng: +field(l, 3) }));
  const live = cfg.filter(l => /^STOP\s*=/.test(l.trim())).map(l => ({ name: field(l, 0), lat: +field(l, 1), lng: +field(l, 2) }));
  const lines = text.split(/\r?\n/).filter(l => l && l[0] !== '#');
  const raw = S.parsePlaces(text);
  check(raw.length === lines.length && raw.length > 0, 'every line of assets/places.txt is a place', `${raw.length} of ${lines.length}`);
  check(/© OpenStreetMap contributors/.test(text) && /Open Database License/.test(text),
    'and the file says whose data it is and under what licence');
  const P = S.placeIndex(raw, live);
  const off = raw.filter(p => !P.some(q => q.name === p.name && q.lat === p.lat && q.lng === p.lng));
  check(off.length === 0, 'every place is within ' + S.PLACE_KM + ' km of a stop in config.txt (if not, run tools/make-places.js)',
    off.slice(0, 3).map(p => p.name).join(', '));
  check(raw.every(p => !live.some(s => S.placeWords(s.name) === S.placeWords(p.name) && S.haversineKm(s, p) < 1.5)),
    'none is a listed stop over again');
  const chain = S.buildRouteChain(cps), kms = raw.map(p => S.routeProgressKm(p, cps, chain));
  const back = kms.filter((k, i) => i && k < kms[i - 1] - 1e-9).length;
  check(back === 0, 'and they run along the route, which is the order the picker lists them in', back ? back + ' out of order' : '');
}
// Then the search, on a handful of places made up beside the template's
// stops, so it reads the same whatever OpenStreetMap holds this year.
{
  const by = (n, town, name, dLat) => `${name || 'x'}|${(stop(n).lat + (dLat || .0008)).toFixed(4)}|${stop(n).lng.toFixed(4)}|${town}`;
  const lines = [
    by('Crossing Mendez', 'Tagaytay', '7-Eleven (Mendez Junction)'),
    by('Javalera', 'General Trias', 'Jollibee'), by('Javalera', 'General Trias', '7-Eleven'),
    by('Lancaster New City', 'Imus', 'Jollibee (Lancaster)'),
    by('S&R Kawit', 'Kawit', 'Jollibee'), by('S&R Kawit', 'Kawit', 'Kawit Municipal Hall'), by('Evo City', 'Kawit', 'Vista Mall Kawit'),
    by('Coastal Road', 'Parañaque', 'Parañaque Cathedral'),
    'Far away|10.3000|123.9000|Cebu'
  ];
  const P = S.placeIndex(S.parsePlaces(lines.join('\n')), STOPS);
  const find = q => S.stopSearch(q, STOPS, P);
  check(P.length === lines.length - 1 && !P.some(p => p.name === 'Far away'),
    'a place far from every stop is not on this route, whatever the file says');
  const all = find('');
  check(all.stops.length === STOPS.filter(s => !isNaN(s.lat)).length && all.places.length === 0 && all.more === 0,
    'nothing typed: every stop, and no place');
  check(find('j').places.length === 0 && find('j').stops.some(s => s.name === 'Javalera'),
    'one letter: the stops it starts, and no place, which would be half the route');
  check(find('kawit').stops.map(s => s.name).join() === 'S&R Kawit' && find('shakey').stops.map(s => s.name).join() === "Salaban (Shakey's Bypass)" &&
        find('s&r').stops.some(s => s.name === 'S&R Kawit'),
    'a stop is found by the start of any word of its name, ampersand and apostrophe and all');
  const jb = find('jollibee');
  check(jb.stops.length === 0 && jb.places.map(p => p.name + ' near ' + p.near).join() ===
        'Jollibee near Javalera,Jollibee (Lancaster) near Lancaster New City,Jollibee near S&R Kawit',
    'a place that is not a stop is found by its name, with the stop it is near, in the order of the file', jb.places.map(p => p.near).join());
  check(find('jollibee kawit').places.map(p => p.near).join() === 'S&R Kawit' && find('jollibee general trias').places.map(p => p.near).join() === 'Javalera',
    'a town after the name narrows it to that town');
  check(find('7-eleven javalera').places.map(p => p.name).join() === '7-Eleven' && find('jollibee lancaster new').places.length === 1,
    'and so does the stop it is near');
  check(find('kawit').places.map(p => p.name).join() === 'Kawit Municipal Hall,Vista Mall Kawit',
    'a town on its own finds the places named after it, not every place in it');
  check(find('7eleven').places.length === 2 && find('7-eleven').places.length === 2 && find('mendez junction').places.length === 1,
    '"7eleven" finds 7-Eleven, and a branch is found by its name');
  check(find('paranaque').places.map(p => p.name).join() === 'Parañaque Cathedral', '"paranaque" finds Parañaque');
  check(find('zzzz').stops.length === 0 && find('zzzz').places.length === 0 && find('jollibee cebu').places.length === 0,
    'and nothing, for what is nowhere on the route');
  const many = S.placeIndex(STOPS.slice(0, 40).map(s => ({ name: 'Sari-sari', lat: s.lat, lng: s.lng, town: '' })), STOPS);
  const capped = S.stopSearch('sari', STOPS, many);
  check(capped.places.length === S.PLACE_HITS && capped.more === 40 - S.PLACE_HITS,
    'at most ' + S.PLACE_HITS + ' places, and how many more there are', `${capped.places.length} + ${capped.more}`);
  check(S.parsePlaces('# a note\n\nOnly a name\nNo|place|here\nGood|14.1|120.9|Imus\n|14|120').map(p => p.name + '/' + p.town).join() === 'Good/Imus',
    'a line that is not a place is passed over, never a throw');
  check(S.stopSearch('anything', [], []).places.length === 0 && S.placeIndex([], []).length === 0, 'and nothing to search finds nothing');
}

console.log('\n=== 14. a stop for each direction ===');
{
  const home = { name: 'Javalera', lat: 14.2575, lng: 120.9164 }, work = { name: 'One Ayala', lat: 14.5492, lng: 121.0280 };
  const J = x => JSON.stringify(x);
  const one = S.stopsRead(home), two = S.stopsRead({ north: home, south: work });
  check(J(one.north) === J(home) && J(one.south) === J(home) && !S.stopsSplit(one),
    'a stop saved before there were two is that stop both ways');
  check(J(S.stopsKeep(one)) === J(home), 'and is written back in the shape it always had');
  check(S.stopsSplit(two) && J(S.stopsKeep(two)) === J({ north: home, south: work }), 'two are kept as two');
  check([null, 'x', {}, { name: 'x' }, { name: 'x', lat: null, lng: 1 }, { name: 3, lat: 1, lng: 1 }].every(x => S.stopsRead(x) === null),
    'anything else is no saved stop, never a throw');
  check(J(S.stopsRead({ north: home, south: { name: 'cut' } }).south) === J(home), 'half of a pair stands for both');
  check(J(S.stopsRead({ ...home, extra: 'x' }).north) === J(home), 'nothing but a name and a point is read back');

  check(!S.stopsSplit(S.stopsWith(null, home, 'south')), 'with nothing saved yet, a stop is for both ways');
  check(J(S.stopsWith(one, work, 'south')) === J({ north: home, south: work }), 'one way changed leaves the other alone');
  check(!S.stopsSplit(S.stopsWith(two, work, 'both')) && S.stopsWith(two, work, 'both').north.name === 'One Ayala', 'both ways replaces both');
  check(one.south.name === 'Javalera' && two.north.name === 'Javalera', 'and what was there is never changed underneath');
  check(J(S.stopsWithout(two, 'south')) === J({ north: home, south: home }) && S.stopsWithout(two, 'both') === null && S.stopsWithout(one, 'north') === null,
    'taking one of two away leaves the other both ways; taking the only one leaves none');

  check(S.stopWayNow('south', 'north', 7) === 'south', 'the direction filter says which of the two is shown');
  check(S.stopWayNow('all', 'south', 7) === 'south', 'then the one tapped this visit');
  check(S.stopWayNow('all', null, 7) === 'north' && S.stopWayNow('all', null, 11) === 'north' && S.stopWayNow('all', null, 12) === 'south',
    'then the clock: north in the morning, south from noon');

  // Riding north from home: the stop picked on board is where they get off,
  // and where they will wait for the ride back.
  const at = kmOf('Javalera'), off = kmOf('New Imus City Hall');
  check(S.getOffWay(null, 'north', at, null) === 'both', 'on board with nothing saved, a stop is for both ways');
  check(S.getOffWay(one, 'north', at + 0.1, at) === 'south' && S.getOffWay(one, 'north', off, at) === 'south',
    'the stop they got on at stays theirs going north; the new one is where they get off');
  check(S.getOffWay(one, 'south', at - 3, at) === 'north' && S.getOffWay(one, 'south', at, at) === 'north', 'and the same going south');
  check(S.getOffWay(one, 'north', at, off) === 'both', 'a stop still ahead was the one to get off at, so changing it changes it both ways');
  check(S.getOffWay(two, 'north', at, off) === 'south' && S.getOffWay(two, 'south', off, at) === 'north', 'with two saved, getting off is the other way\'s stop');
  check(S.getOffWay(one, 'north', null, at) === 'both' && S.getOffWay(one, 'north', NaN, at) === 'both', 'a bus that cannot be placed changes nothing about which is which');
}

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
