// Génère un flux GTFS (zip) synthétique mais réaliste, pour tester le moteur et l'appli sans réseau.
import zlib from 'node:zlib';

export const C0 = { lat: 44.0176, lon: 1.3550 };   // centre de Montauban

function zip(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8'), def = zlib.deflateRawSync(raw), crc = zlib.crc32(raw);
    const nm = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc >>> 0, 14); lh.writeUInt32LE(def.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, def);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc >>> 0, 16); ch.writeUInt32LE(def.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, nm);
    off += 30 + nm.length + def.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const q = s => /[",\n]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
const csv = (hdr, rows) => '﻿' + hdr.join(',') + '\r\n' + rows.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
const hms = s => String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');

/** Petit réseau déterministe :
 *  A  (urbaine, rouge)  : Ouest↔Est, 12 arrêts, toutes les 15 min en semaine (06:00-21:00), 30 min le samedi
 *  B  (urbaine, bleue)  : Nord↔Sud, 10 arrêts, toutes les 20 min, jusqu'à 24:20 (circule après minuit : horaires 24:xx)
 *  C  (urbaine, jaune, sans couleur de texte) : navette courte autour du centre
 *  27 (périurbaine)     : Place Nationale → Villebrumier, 3 passages par jour (semaine)
 *  TAD1 (à la demande)  : doit être ignoré
 *  « Place Nationale » = 2 quais (A et B) distants d'environ 30 m → correspondance à pied
 */
export function smallFeed() {
  const stops = [], trips = [], st = [], shapes = [];
  const addStop = (id, name, lat, lon) => stops.push([id, name, lat.toFixed(6), lon.toFixed(6), 0]);
  // ligne A : lon de 1.300 à 1.410
  const A = ['Saint-Étienne', 'Lycée Ingres', 'Hôpital', 'Gare, Montauban', 'Église Sapiac', 'Pont Vieux', 'Place Nationale', 'Cours Foucault', 'Collège Gaston Doumergue', 'Zone Commerciale', 'Cimetière', 'Terminus Est'];
  const B = ['Bressols Mairie', 'Les Chênes', 'Parc des Sports', 'Palais des Sports', 'Place Nationale', 'Lycée Bourdelle', 'Médiathèque', 'Technopole', 'Les Coquelicots', 'Piscine'];
  A.forEach((n, i) => addStop('A' + i, n, C0.lat, 1.300 + i * 0.0100));
  // B : lat de 44.070 à 43.975 ; « Place Nationale » côté B décalé de 30 m
  B.forEach((n, i) => { const lat = 44.070 - i * 0.0105; if (n === 'Place Nationale') addStop('B' + i, n, C0.lat + 0.00028, 1.3550 + 0.0002); else addStop('B' + i, n, lat, 1.3550 + (i % 2) * 0.0006); });
  // on force la place de B4 sur le centre pour que la correspondance soit réaliste
  stops.find(s => s[0] === 'B4')[2] = (C0.lat + 0.00028).toFixed(6);
  stops.find(s => s[0] === 'A6')[3] = (1.3550).toFixed(6);
  stops.find(s => s[0] === 'A6')[2] = C0.lat.toFixed(6);
  // ligne C : 5 arrêts autour de la gare
  const Cn = ['Gare, Montauban', 'Rue de la République', 'Musée Ingres', 'Quai de Montmurat', 'Gare, Montauban'];
  Cn.forEach((n, i) => addStop('C' + i, n + (i === 4 ? '' : ''), C0.lat + (i % 3) * 0.002, 1.3320 + i * 0.003));
  stops.find(s => s[0] === 'C0')[2] = stops.find(s => s[0] === 'A3')[2]; stops.find(s => s[0] === 'C0')[3] = (1.3300 + 0.0001).toFixed(6);
  stops.find(s => s[0] === 'C4')[2] = stops.find(s => s[0] === 'A3')[2]; stops.find(s => s[0] === 'C4')[3] = (1.3300 + 0.0001).toFixed(6);
  // ligne 27 : 3 arrêts
  addStop('P0', 'Place Nationale', C0.lat - 0.0003, 1.3552); addStop('P1', 'Les Chênes', 44.0420, 1.3556); addStop('P2', 'Villebrumier', 43.9400, 1.3900);
  addStop('T0', 'Arrêt TAD', 44.0, 1.30); addStop('T1', 'Autre TAD', 44.01, 1.31);
  // arrêt station parente (à ignorer)
  stops.push(['STA', 'Station parente', C0.lat.toFixed(6), '1.355000', 1]);

  const routes = [
    ['A', 'A', 'Saint-Étienne - Terminus Est', 3, 'C8102E', 'FFFFFF'],
    ['B', 'B', 'Bressols - Piscine', 3, '0057B8', 'FFFFFF'],
    ['C', 'C', 'Navette Centre-Ville', 3, 'FFD400', ''],
    ['R27', '27', 'Montauban - Villebrumier', 3, '', ''],
    ['TAD1', 'TAD1', 'Transport à la demande', 3, '', '']
  ];
  const shape = (id, pts) => pts.forEach((p, i) => shapes.push([id, p[0].toFixed(6), p[1].toFixed(6), i]));
  const lineShape = (ids, extra) => ids.map(i => { const s = stops.find(x => x[0] === i); return [+s[2], +s[3]]; });
  shape('SH_A', lineShape(A.map((_, i) => 'A' + i)));
  shape('SH_B', lineShape(B.map((_, i) => 'B' + i)));

  let tid = 0;
  const dwell = 20, hop = 100;
  function addTrip(route, service, dir, ids, startSec, head, shapeId, hopSec = hop) {
    const id = `${route}_${service}_${dir}_${tid++}`;
    trips.push([route, service, id, head, dir, shapeId || '']);
    let t = startSec;
    ids.forEach((sid, k) => { st.push([id, hms(t), hms(t + (k === 0 || k === ids.length - 1 ? 0 : dwell)), sid, k + 1, 0, 0]); t += hopSec + dwell; });
  }
  const Aids = A.map((_, i) => 'A' + i), Bids = B.map((_, i) => 'B' + i);
  for (let t = 6 * 3600; t <= 21 * 3600; t += 900) { addTrip('A', 'WK', 0, Aids, t, 'Terminus Est', 'SH_A'); addTrip('A', 'WK', 1, [...Aids].reverse(), t + 300, 'Saint-Étienne', 'SH_A'); }
  for (let t = 7 * 3600; t <= 20 * 3600; t += 1800) { addTrip('A', 'SA', 0, Aids, t, 'Terminus Est', 'SH_A'); addTrip('A', 'SA', 1, [...Aids].reverse(), t + 300, 'Saint-Étienne', 'SH_A'); }
  for (let t = 6 * 3600; t <= 24 * 3600 + 1800; t += 1200) { addTrip('B', 'WK', 0, Bids, t, 'Piscine', 'SH_B', 120); addTrip('B', 'WK', 1, [...Bids].reverse(), t + 600, 'Bressols Mairie', 'SH_B', 120); }
  // trip qui passe minuit : départ 23:50, arrivée > 24:00
  for (let t = 8 * 3600; t <= 18 * 3600; t += 3600) addTrip('C', 'WK', 0, ['C0', 'C1', 'C2', 'C3', 'C4'], t, 'Gare, Montauban', '', 180);
  for (const t of [7 * 3600 + 1800, 12 * 3600 + 1800, 17 * 3600 + 1800]) addTrip('R27', 'WK', 0, ['P0', 'P1', 'P2'], t, 'Villebrumier', '', 600);
  addTrip('TAD1', 'WK', 0, ['T0', 'T1'], 9 * 3600, 'TAD', '', 600);

  const calendar = [['WK', 1, 1, 1, 1, 1, 0, 0, '20260101', '20261231'], ['SA', 0, 0, 0, 0, 0, 1, 0, '20260101', '20261231']];
  const cdates = [['WK', '20261225', 2], ['SA', '20261225', 1]];   // Noël : horaires du samedi
  return zip({
    'stops.txt': csv(['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'location_type'], stops),
    'routes.txt': csv(['route_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'route_text_color'], routes),
    'trips.txt': csv(['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id', 'shape_id'], trips),
    'stop_times.txt': csv(['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence', 'pickup_type', 'drop_off_type'], st),
    'calendar.txt': csv(['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'], calendar),
    'calendar_dates.txt': csv(['service_id', 'date', 'exception_type'], cdates),
    'shapes.txt': csv(['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence'], shapes)
  });
}

/** Gros réseau pour mesurer la performance : ~ nLines lignes rayonnantes, nStops arrêts chacune. */
export function bigFeed({ nLines = 40, nStops = 28, headway = 600 } = {}) {
  const stops = [], routes = [], trips = [], st = [];
  let tid = 0;
  for (let l = 0; l < nLines; l++) {
    const ang = (l / nLines) * Math.PI, ids = [];
    for (let k = 0; k < nStops; k++) {
      const r = (k - nStops / 2) * 0.0055;
      const id = `L${l}S${k}`; ids.push(id);
      stops.push([id, `Arrêt ${l}-${k}`, (C0.lat + r * Math.sin(ang)).toFixed(6), (C0.lon + r * Math.cos(ang) * 1.4).toFixed(6), 0]);
    }
    routes.push([`R${l}`, String(l + 1), `Ligne ${l + 1}`, 3, '', '']);
    for (const dir of [0, 1]) {
      const seq = dir ? [...ids].reverse() : ids;
      for (let t = 5 * 3600 + l * 37; t < 22 * 3600; t += headway) {
        const id = `T${tid++}`; trips.push([`R${l}`, 'WK', id, 'Terminus', dir, '']);
        let c = t; seq.forEach((sid, k) => { st.push([id, hms(c), hms(c + 20), sid, k + 1, 0, 0]); c += 110; });
      }
    }
  }
  return zip({
    'stops.txt': csv(['stop_id', 'stop_name', 'stop_lat', 'stop_lon'], stops),
    'routes.txt': csv(['route_id', 'route_short_name', 'route_long_name', 'route_type'], routes),
    'trips.txt': csv(['route_id', 'service_id', 'trip_id', 'trip_headsign', 'direction_id'], trips),
    'stop_times.txt': csv(['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence', 'pickup_type', 'drop_off_type'], st),
    'calendar.txt': csv(['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'], [['WK', 1, 1, 1, 1, 1, 1, 1, '20260101', '20261231']])
  });
}
