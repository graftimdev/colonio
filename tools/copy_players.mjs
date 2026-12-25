// Copies every player (nickname, picture, Elo, games, tutorials, achievements) from Firebase to the Cloudflare version.
// Firebase is only read, never changed. Profiles are publicly readable there, so no Firebase key is needed.
//
//   node tools/copy_players.mjs                                   only counts the players in Firebase
//   node tools/copy_players.mjs https://colonio.NAME.workers.dev  REPLACES all players on the Cloudflare version
//
// The second form needs the IMPORT_KEY secret set in Cloudflare and the same value in the IMPORT_KEY variable here.
// Don't run it after the switch: Elo earned on the new site would be lost.
const SRC = process.env.FIRESTORE_URL || 'https://firestore.googleapis.com/v1/projects/jopium-243b1/databases/(default)/documents/users';
const dest = process.argv[2] && process.argv[2].replace(/\/$/, ''), key = process.env.IMPORT_KEY;

const val = v => 'stringValue' in v ? v.stringValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue
  : 'timestampValue' in v ? Date.parse(v.timestampValue) : 'mapValue' in v ? obj(v.mapValue.fields) : null;
const obj = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, val(v)]));

const users = []; let page = '';
do {
  const r = await fetch(`${SRC}?pageSize=100${page && '&pageToken=' + encodeURIComponent(page)}`);
  if (!r.ok) { console.error('Could not read Firebase:', r.status, (await r.text()).slice(0, 300)); process.exit(1); }
  const d = await r.json();
  for (const x of d.documents || []) users.push({ uid: x.name.split('/').pop(), ...obj(x.fields) });
  page = d.nextPageToken || '';
} while (page);
console.log(`Firebase has ${users.length} players, ${users.filter(u => u.games > 0).length} of them with rated games.`);
if (!dest) process.exit(0);
if (!key) { console.error('Set IMPORT_KEY first (see private/Moving to Cloudflare.md).'); process.exit(1); }
if (!users.length) { console.error('Nothing to copy, so nothing was changed.'); process.exit(1); }

let total = 0; const bad = [];
for (let i = 0; i < users.length; i += 20) {
  const r = await fetch(dest + '/api/import', { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-key': key }, body: JSON.stringify({ reset: i === 0, users: users.slice(i, i + 20) }) });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) { console.error(`Stopped after ${i} players:`, r.status, d.err || '', '\nFix the problem and run it again; it starts over.'); process.exit(1); }
  total = d.total; bad.push(...d.bad);
}
console.log(`Done. The Cloudflare version now has ${total} players.`);
if (bad.length) console.log('Skipped (no valid nickname):', bad.join(', '));
