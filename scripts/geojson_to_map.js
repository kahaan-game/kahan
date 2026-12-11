// Turns the projected GeoJSON layers made by build_map.sh into docs/data/map.json:
// one SVG path per district, plus a single path for state borders.
// Usage: node scripts/geojson_to_map.js districts_proj.json states_proj.json docs/data/map.json
const fs = require('fs');
const [distFile, stateFile, outFile] = process.argv.slice(2);
const dist = JSON.parse(fs.readFileSync(distFile, 'utf8'));
const states = JSON.parse(fs.readFileSync(stateFile, 'utf8'));

// Fix 2011 names that have since changed, so players see the names they know.
const STATE_FIX = {
  'Arunanchal Pradesh': 'Arunachal Pradesh',
  'Andaman & Nicobar Island': 'Andaman and Nicobar Islands',
  'Dadara & Nagar Havelli': 'Dadra and Nagar Haveli and Daman and Diu',
  'Daman & Diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'NCT of Delhi': 'Delhi',
  'Jammu & Kashmir': 'Jammu and Kashmir',
};
const TELANGANA = new Set(['Adilabad','Nizamabad','Karimnagar','Medak','Hyderabad','Rangareddy','Mahbubnagar','Nalgonda','Warangal','Khammam']);
const LADAKH = new Set(['Leh (ladakh)','Kargil']);
const NAME_FIX = {
  'Gurgaon': 'Gurugram', 'Bangalore': 'Bengaluru Urban', 'Bangalore Rural': 'Bengaluru Rural',
  'Mysore': 'Mysuru', 'Darjiling': 'Darjeeling', 'Ahmadabad': 'Ahmedabad', 'Kachchh': 'Kutch (Kachchh)',
  'Leh (ladakh)': 'Leh', 'Uttar Bastar Kanker': 'Kanker', 'Dakshin Bastar Dantewada': 'Dantewada',
  'Belgaum': 'Belagavi', 'Bellary': 'Ballari', 'Bijapur': 'Vijayapura', 'Gulbarga': 'Kalaburagi',
  'Shimoga': 'Shivamogga', 'Tumkur': 'Tumakuru', 'Chikmagalur': 'Chikkamagaluru',
  'Allahabad': 'Prayagraj', 'Faizabad': 'Ayodhya', 'Mewat': 'Nuh', 'Hoshangabad': 'Narmadapuram',
};
const DELHI_NAMES = new Set(['Central','East','New Delhi','North','North East','North West','South','South West','West']);

let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
function eachPoint(geom, fn) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  for (const p of polys) for (const ring of p) for (const pt of ring) fn(pt);
}
for (const f of dist.features) if (f.geometry) eachPoint(f.geometry, ([x, y]) => {
  minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
});
const W = 1000, scale = W / (maxX - minX), H = Math.ceil((maxY - minY) * scale);
const px = x => +((x - minX) * scale).toFixed(1);
const py = y => +((maxY - y) * scale).toFixed(1);
function toPath(geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let d = '';
  for (const p of polys) for (const ring of p) {
    let prev = null, out = [];
    for (const [x, y] of ring) {
      const q = [px(x), py(y)];
      if (prev && prev[0] === q[0] && prev[1] === q[1]) continue;
      out.push(q); prev = q;
    }
    if (out.length < 3) continue;
    d += 'M' + out.map(q => q[0] + ' ' + q[1]).join('L') + 'Z';
  }
  return d;
}
const districts = [];
for (const f of dist.features) {
  if (!f.geometry) continue;
  const p = f.properties;
  let state = STATE_FIX[p.ST_NM] || p.ST_NM;
  if (p.ST_NM === 'Andhra Pradesh' && TELANGANA.has(p.DISTRICT)) state = 'Telangana';
  if (LADAKH.has(p.DISTRICT)) state = 'Ladakh';
  let name = NAME_FIX[p.DISTRICT] || p.DISTRICT;
  if (p.ST_NM === 'NCT of Delhi' && DELHI_NAMES.has(p.DISTRICT) && p.DISTRICT !== 'New Delhi') name = p.DISTRICT + ' Delhi';
  if (p.ST_NM === 'Sikkim') name = p.DISTRICT + ' Sikkim' + (p.DISTRICT === 'East' ? ' (Gangtok)' : '');
  districts.push({ c: +p.censuscode, n: name, s: state, lon: p.cx, lat: p.cy, d: toPath(f.geometry) });
}
const stateBorders = states.features.filter(f => f.geometry).map(f => toPath(f.geometry)).join('');
const out = { viewBox: [0, 0, W, H], districts, states: stateBorders,
  attribution: 'District boundaries: DataMeet, Census 2011, CC BY 2.5 India' };
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('districts', districts.length, 'size', fs.statSync(outFile).size, 'viewBox', out.viewBox);
