// Tests du moteur : node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import '../src/engine.js';
import { smallFeed, bigFeed, C0 } from './fixture.mjs';

const E = globalThis.Engine;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const T = (h, m = 0) => h * 3600 + m * 60;
const hhmm = s => String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0');
const TUE = '20261208', SAT = '20261212', SUN = '20261213', XMAS = '20261225';

let feed;
test('chargement du flux', async () => {
  feed = await E.loadFeed(ab(smallFeed()));
  assert.equal(feed.validFrom, '20260101'); assert.equal(feed.validTo, '20261231');
  assert.ok(!feed.stops.some(s => s.id === 'STA'), 'station parente ignorée');
  assert.ok(!feed.routes.get('TAD1').color);
  assert.equal(feed.routes.get('A').color, '#C8102E');
  assert.equal(feed.routes.get('C').text, null, 'texte absent -> null (le contraste est calculé côté interface)');
  assert.equal(feed.tripsByRoute.get('TAD1'), undefined, 'transport à la demande exclu');
  const g = feed.groups.find(x => x.key === 'gare montauban');
  assert.equal(g.name, 'Gare, Montauban'); assert.ok(g.ids.length >= 2, 'quais regroupés par nom');
  assert.equal(feed.groups.find(x => x.key === 'place nationale').ids.length, 3);
});

test('parseTime et csv', () => {
  assert.equal(E.parseTime('24:10:30'), 24 * 3600 + 630); assert.equal(E.parseTime(''), -1); assert.equal(E.parseTime('xx'), -1);
  const rows = E.table('﻿a,b,c\r\n1,"x, y",3\r\n4,"multi\nligne",6\r\n7,"il dit ""oui""",9\r\n');
  assert.deepEqual(rows.map(r => r.b), ['x, y', 'multi\nligne', 'il dit "oui"']); assert.equal(rows[2].c, '9');
});

test('inflate JS identique à zlib (repli sans DecompressionStream)', () => {
  for (const size of [0, 1, 100, 70000, 600000]) {
    let s = ''; while (s.length < size) s += 'abc,def,ghi 12:30:00 \n' + (s.length % 97) + 'é';
    const raw = Buffer.from(s.slice(0, size));
    for (const level of [0, 1, 6, 9]) {
      const def = zlib.deflateRawSync(raw, { level });
      assert.ok(Buffer.from(E.inflateRaw(new Uint8Array(def), raw.length)).equals(raw), `size=${size} level=${level}`);
    }
  }
  // blocs « fixed Huffman » (petites données) et aléatoire (peu compressible)
  const rnd = Buffer.alloc(5000); for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 2654435761 >>> 24) & 255;
  assert.ok(Buffer.from(E.inflateRaw(new Uint8Array(zlib.deflateRawSync(rnd)), rnd.length)).equals(rnd));
  assert.ok(Buffer.from(E.inflateRaw(new Uint8Array(zlib.deflateRawSync(Buffer.from('a'), { strategy: zlib.constants.Z_FIXED })), 1)).equals(Buffer.from('a')));
});

test('unzip : zip invalide', async () => {
  await assert.rejects(() => E.loadFeed(new ArrayBuffer(100)), /ZIP/);
});

const near = (id) => ({ stopIdxs: feed.groups.find(g => g.key === id).ids, lat: 0, lon: 0 });

test('trajet direct A, semaine', () => {
  const res = E.search(feed, TUE, near('saint etienne'), near('terminus est'), T(8, 0), 3);
  assert.ok(res.length >= 1);
  const j = res[0];
  assert.equal(j.rides, 1); assert.equal(j.legs.length, 1);
  assert.equal(j.legs[0].route.short, 'A'); assert.equal(j.legs[0].headsign, 'Terminus Est');
  assert.equal(hhmm(j.leave), '08:00');
  // 11 intervalles de 120 s (100 s de trajet + 20 s d'arrêt)
  assert.equal(j.arrive - j.leave, 11 * 120);
  assert.equal(j.legs[0].stops.length, 12); assert.equal(j.legs[0].times.length, 12);
  assert.equal(j.legs[0].times[0], j.leave); assert.equal(j.legs[0].times[11], j.arrive);
  // les passages sont toutes les 15 min
  assert.deepEqual(res.slice(0, 3).map(x => hhmm(x.leave)), ['08:00', '08:15', '08:30']);
});

test('correspondance à pied A -> B à « Place Nationale »', () => {
  const res = E.search(feed, TUE, near('saint etienne'), near('piscine'), T(9, 0), 2);
  assert.ok(res.length);
  const j = res[0];
  assert.equal(j.rides, 2);
  assert.deepEqual(j.legs.filter(l => l.type === 'ride').map(l => l.route.short), ['A', 'B']);
  const wk = j.legs.find(l => l.type === 'walk' && l.kind === 'transfer'); assert.ok(wk && wk.sec > 0 && wk.sec < 120);
  const [r1, r2] = j.legs.filter(l => l.type === 'ride');
  assert.ok(r2.dep >= r1.arr + wk.sec + 45, 'marge de correspondance respectée');
});

test('adresse -> adresse (marche aux extrémités)', () => {
  const o = { lat: C0.lat + 0.001, lon: 1.3000 }, d = { lat: C0.lat - 0.001, lon: 1.4100 };
  const [j] = E.search(feed, TUE, o, d, T(10, 0), 2);
  assert.ok(j); assert.equal(j.legs[0].kind, 'access'); assert.equal(j.legs[j.legs.length - 1].kind, 'egress');
  assert.ok(j.leave >= T(10, 0));
  const total = j.legs.reduce((s, l) => s + (l.type === 'walk' ? l.sec : 0), 0); assert.ok(total > 0);
});

test('trop loin du réseau -> aucun résultat', () => {
  assert.deepEqual(E.search(feed, TUE, { lat: 45.5, lon: 2.5 }, near('piscine'), T(9), 2), []);
});

test('dimanche : aucun service ; samedi : toutes les 30 min ; Noël = horaires du samedi', () => {
  // dimanche : seuls des départs du lundi matin (après minuit, « +1 j ») sont proposés
  const dim = E.search(feed, SUN, near('saint etienne'), near('terminus est'), T(8), 2);
  assert.ok(dim.every(j => j.leave >= 86400), 'aucun départ le dimanche lui-même');
  const sat = E.search(feed, SAT, near('saint etienne'), near('terminus est'), T(8), 3);
  assert.deepEqual(sat.slice(0, 2).map(x => hhmm(x.leave)), ['08:00', '08:30']);
  const noel = E.search(feed, XMAS, near('saint etienne'), near('terminus est'), T(8), 3);
  assert.deepEqual(noel.slice(0, 2).map(x => hhmm(x.leave)), ['08:00', '08:30']);
});

test('« Arriver avant » : dernier départ qui arrive à temps', () => {
  const target = T(9, 0);
  const res = E.searchArrive(feed, TUE, near('saint etienne'), near('terminus est'), target);
  assert.ok(res.length >= 1 && res.length <= 3);
  for (const j of res) assert.ok(j.arrive <= target);
  const last = res[res.length - 1];
  // le départ suivant (+15 min) arriverait trop tard
  const next = E.search(feed, TUE, near('saint etienne'), near('terminus est'), last.leave + 60, 1)[0];
  assert.ok(next.arrive > target, 'aucun départ plus tardif ne convient');
  assert.deepEqual(res.map(j => j.leave), [...res.map(j => j.leave)].sort((a, b) => a - b));
  assert.deepEqual(E.searchArrive(feed, TUE, near('saint etienne'), near('terminus est'), T(5, 0)), [], 'rien avant le début du service');
});

test('horaires après minuit (24:xx) et service de la veille', () => {
  // le dernier départ de B (23:40/23:50) arrive après minuit -> trajet affiché en +1 j
  const res = E.search(feed, TUE, near('bressols mairie'), near('piscine'), T(23, 30), 2);
  assert.ok(res.length);
  const late = res[res.length - 1];
  assert.ok(late.arrive > 86400, 'arrivée après minuit : ' + hhmm(late.arrive));
  // le lendemain à 00:10, on retrouve ce bus (service de la veille)
  const after = E.search(feed, '20261209', near('bressols mairie'), near('piscine'), T(0, 5), 2);
  assert.ok(after.length && after[0].leave < T(1), 'bus de la veille encore en circulation');
});

test('prochains départs d\'un arrêt', () => {
  const ids = near('place nationale').stopIdxs;
  const d = E.departures(feed, TUE, ids, T(12, 0), 40);
  assert.equal(d.length, 40);
  assert.deepEqual(d.map(x => x.dep), [...d.map(x => x.dep)].sort((a, b) => a - b));
  assert.ok(d.every(x => x.dep >= T(12)));
  assert.ok(d.some(x => x.route.short === 'A') && d.some(x => x.route.short === 'B') && d.some(x => x.route.short === '27'));
  assert.ok(!d.some(x => x.route.short === 'TAD1'));
});

test('lignes et fiche horaire', () => {
  const ls = E.lines(feed); assert.deepEqual(ls.map(l => l.short), ['A', 'B', 'C', '27']);
  const det = E.lineDetail(feed, 'A', TUE);
  assert.equal(det.dirs.length, 2);
  const d0 = det.dirs[0];
  assert.equal(d0.rows.length, 12); assert.ok(d0.cols.length >= 60);
  assert.ok(d0.shape && d0.shape.length === 12, 'tracé (shapes.txt)');
  assert.ok(d0.cols[0].t.every(x => x !== null));
  const sun = E.lineDetail(feed, 'A', SUN); assert.ok(sun.dirs.every(d => d.cols.length === 0));
  assert.ok(E.lineDetail(feed, 'C', TUE).dirs[0].mapStops.length >= 4);
});

test('service : même résultat que les appels directs', async () => {
  const svc = E.makeService();
  assert.throws(() => svc.call('search', [TUE, {}, {}, 0, 1]), /non chargés/);
  const sum = await svc.call('load', [ab(smallFeed())]);
  assert.ok(sum.stops.length > 30 && sum.groups.length && sum.lines.length === 4 && sum.validTo === '20261231');
  const gi = sum.groups.find(g => g.key === 'piscine'), go = sum.groups.find(g => g.key === 'saint etienne');
  const r = svc.call('search', [TUE, { stopIdxs: go.ids, lat: go.lat, lon: go.lon }, { stopIdxs: gi.ids, lat: gi.lat, lon: gi.lon }, T(9), 2]);
  assert.ok(r.length && r[0].rides === 2);
  assert.doesNotThrow(() => structuredClone(r), 'résultats transférables entre Worker et page');
  assert.doesNotThrow(() => structuredClone(sum));
  assert.throws(() => svc.call('nope', []), /inconnue/);
});

test('recherche d\'arrêts insensible aux accents', () => {
  const s = E.searchStops(feed, 'hopital'); assert.equal(s[0].name, 'Hôpital');
  assert.equal(E.searchStops(feed, 'gare mont')[0].name, 'Gare, Montauban');
  assert.deepEqual(E.searchStops(feed, '   '), []);
  assert.equal(E.searchStops(feed, 'zzzz').length, 0);
});

test('performance : gros réseau', async () => {
  const buf = ab(bigFeed()); const t0 = performance.now();
  const f = await E.loadFeed(buf); const tLoad = performance.now() - t0;
  const t1 = performance.now(); const day = E.buildDay(f, TUE); const tDay = performance.now() - t1;
  const g = f.groups;
  const o = { lat: C0.lat + 0.02, lon: C0.lon - 0.05 }, d = { lat: C0.lat - 0.03, lon: C0.lon + 0.06 };
  const t2 = performance.now(); const res = E.search(f, TUE, o, d, T(8), 4); const tSearch = performance.now() - t2;
  const t3 = performance.now(); const arr = E.searchArrive(f, TUE, o, d, T(9)); const tArr = performance.now() - t3;
  console.log(`  [perf] ${(buf.byteLength / 1e6).toFixed(1)} Mo zip · ${f.stops.length} arrêts · ${f.trips.length} voyages · ${day.n} connexions\n` +
    `  [perf] chargement ${tLoad.toFixed(0)} ms · connexions du jour ${tDay.toFixed(0)} ms · recherche ${tSearch.toFixed(0)} ms · arriver-avant ${tArr.toFixed(0)} ms (${res.length}/${arr.length} résultats)`);
  assert.ok(res.length > 0 && arr.length > 0);
  assert.ok(tLoad < 15000 && tSearch < 3000 && tArr < 5000);
});

test('sens d\'une ligne déduits de l\'ordre des arrêts quand direction_id est absent', async () => {
  const f = await E.loadFeed(ab(smallFeed())); f.trips.forEach(t => { t.dir = ''; t.headsign = ''; });
  const det = E.lineDetail(f, 'A', TUE);
  assert.equal(det.dirs.length, 2, 'deux sens détectés');
  assert.notEqual(det.dirs[0].to, det.dirs[1].to, 'terminus opposés');
  assert.equal(det.dirs[0].from, det.dirs[1].to);
});
