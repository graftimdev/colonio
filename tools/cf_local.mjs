// Runs the Cloudflare version on this PC with a stand-in for Google's sign-in keys, so accounts can be tested without Google.
//   node tools/cf_local.mjs          runs the checks
//   node tools/cf_local.mjs serve    serves the game on http://localhost:8788 (test sign-in tokens at /test-token?uid=...)
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { webcrypto as wc } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..'), PROJECT = 'jopium-243b1', KEY = 'test-import-key-123';
const alg = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
const good = await wc.subtle.generateKey(alg, true, ['sign', 'verify']), evil = await wc.subtle.generateKey(alg, true, ['sign', 'verify']);
const jwk = { ...(await wc.subtle.exportKey('jwk', good.publicKey)), kid: 'k1' };
const enc = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function token(uid, over = {}, key = good, head = {}) {
  const now = Math.floor(Date.now() / 1000), p = enc({ alg: 'RS256', kid: 'k1', ...head }) + '.' + enc({ aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, sub: uid, iat: now - 10, auth_time: now - 10, exp: now + 3600, ...over });
  return p + '.' + Buffer.from(await wc.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, Buffer.from(p))).toString('base64url');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.png': 'image/png' };
const serve = process.argv[2] === 'serve';
const mf = new Miniflare(convertV4MiniflareOptions({
  ...(serve ? { port: 8788 } : {}),
  workers: [{ name: 'colonio', modules: true, scriptPath: path.join(ROOT, 'cloudflare/worker.js'), compatibilityDate: '2026-12-01',
  durableObjects: { HUB: { className: 'Hub', useSQLite: true } }, bindings: { IMPORT_KEY: KEY },
  serviceBindings: { ASSETS: async req => {
    const u = new URL(req.url);
    if (serve && u.pathname === '/test-token') return new Response(await token(u.searchParams.get('uid')));
    const f = path.join(ROOT, 'client', u.pathname === '/' ? 'index.html' : u.pathname);
    return fs.existsSync(f) ? new Response(fs.readFileSync(f), { headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' } }) : new Response('Not found', { status: 404 });
  } },
  outboundService: req => {
    const u = new URL(req.url);
    if (u.hostname === 'www.googleapis.com') return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'max-age=3600' } });
    return new Response(`proxied ${u.host}${u.pathname}${u.search}`);
  } }],
}));
const base = String(await mf.ready).replace(/\/$/, '');
if (serve) console.log('Colonio (Cloudflare version) on', base);
else {
  let fails = 0; const ok = (n, v, got) => { console.log((v ? 'ok   ' : 'FAIL ') + n + (v ? '' : ' -> ' + JSON.stringify(got))); if (!v) fails++; };
  const api = async (p, tok, body, h = {}) => { const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...h }, body: body && JSON.stringify(body) }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
  const A = await token('alice'), B = await token('bob'); let r;
  // sign-in
  r = await api('/api/me', A); ok('new account', r.fresh && r.user.elo === 1000 && r.user.games === 0 && /^player\d+$/.test(r.user.name), r);
  r = await api('/api/me', A); ok('second visit is the same account', r.fresh === false, r);
  await api('/api/me', B);
  for (const [n, t] of [['no token', ''], ['forged signature', await token('alice', {}, evil)], ['expired', await token('alice', { exp: 1000 })], ['another project', await token('alice', { aud: 'x' })],
    ['wrong issuer', await token('alice', { iss: 'https://evil' })], ['alg none', enc({ alg: 'none', kid: 'k1' }) + '.' + A.split('.')[1] + '.'], ['garbage', 'a.b.c'], ['changed account id', A.split('.')[0] + '.' + enc({ ...JSON.parse(Buffer.from(A.split('.')[1], 'base64url')), sub: 'bob' }) + '.' + A.split('.')[2]]])
    { r = await api('/api/me', t); ok('refused: ' + n, r.s === 401, r); }
  // profile rules
  r = await api('/api/name', A, { name: 'Alice_1' }); ok('rename', r.ok, r);
  r = await api('/api/name', B, { name: 'Alice_1' }); ok('taken nickname', r.s === 409 && r.err === 'taken', r);
  r = await api('/api/name', B, { name: 'alice_1' }); ok('capitals count as different', r.ok, r);
  r = await api('/api/name', B, { name: '<b>x</b>' }); ok('bad nickname refused', r.s === 400, r);
  r = await api('/api/me', A, { elo: 9999, games: 50, score: 1, uid: 'bob' }); r = await api('/api/me', A); ok('players cannot set their own Elo', r.user.elo === 1000 && r.user.games === 0, r);
  r = await api('/api/me', A, { pic: 'javascript:alert(1)' }); ok('bad picture refused', r.s === 400, r);
  r = await api('/api/me', A, { ach: { x: 'a'.repeat(9999) } }); ok('odd achievements refused', r.s === 400, r);
  r = await api('/api/me', A, { pic: 'data:image/png;base64,AAAA', ach: { 5: true, 9: true }, tuts: { starter: true }, tut: true }); r = await api('/api/me', A);
  ok('picture, achievements and tutorials saved', r.user.pic.endsWith('AAAA') && r.user.ach[9] === true && r.user.tuts.starter && r.user.tut, r);
  r = await api('/api/board'); ok('leaderboard empty before rated games', r.top.length === 0 && r.me === null, r);
  // matches
  const player = async (tok, name) => { const ws = new WebSocket(base.replace('http', 'ws') + '/ws'), got = []; ws.onmessage = e => got.push(JSON.parse(e.data)); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
    const p = { ws, got, send: m => ws.send(JSON.stringify(m)), wait: async (t, ms = 4000) => { const end = Date.now() + ms; for (;;) { const i = got.findIndex(m => m.t === t); if (i >= 0) return got.splice(i, 1)[0]; if (Date.now() > end) return null; await new Promise(z => setTimeout(z, 10)); } } };
    p.send({ t: 'hello', name, ver: 'v', token: tok }); await new Promise(z => setTimeout(z, 120)); return p; };
  const match = async (tA, tB) => { const a = await player(tA, 'A'), b = await player(tB, 'B'); a.send({ t: 'host', opp: 1, timer: 0 }); const room = (await a.wait('lobby')).room; b.send({ t: 'join', code: room.code }); await b.wait('lobby'); a.send({ t: 'start' }); const s = [await a.wait('start'), await b.wait('start')]; return { a, b, s, room }; };
  let m = await match(A, B);
  ok('both start with the same seed, different seats', m.s[0].seed === m.s[1].seed && m.s[0].you === 0 && m.s[1].you === 1, m.s);
  m.a.send({ t: 'ping' }); ok('ping answered', !!(await m.a.wait('pong')));
  m.a.send({ t: 'end', turn: 1, cmds: [{ t: 'x' }] }); ok('one player ready does not end the turn', !(await m.a.wait('turn', 300)));
  m.b.send({ t: 'end', turn: 1, cmds: [] }); r = await m.b.wait('turn'); ok('turn sent with orders', r && r.cmds[0][0].t === 'x', r);
  m.a.send({ t: 'result', winner: 0 }); m.b.send({ t: 'result', winner: 0 }); r = [await m.a.wait('elo'), await m.b.wait('elo')]; ok('agreed result: +20 and -20', r[0]?.after === 1020 && r[1]?.after === 980, r);
  m.a.ws.close(); m.b.ws.close();
  m = await match(A, B); m.a.send({ t: 'result', winner: 0 }); m.b.send({ t: 'result', winner: 1 }); ok('players disagree: not rated', !(await m.a.wait('elo', 400))); m.a.ws.close(); m.b.ws.close();
  m = await match(A, B); m.a.send({ t: 'hash', turn: 1, h: 'q' }); m.b.send({ t: 'hash', turn: 1, h: 'w' }); ok('drifting games are reported', !!(await m.a.wait('desync'))); m.a.send({ t: 'result', winner: 0 }); m.b.send({ t: 'result', winner: 0 }); ok('drifting games are not rated', !(await m.a.wait('elo', 400))); m.a.ws.close(); m.b.ws.close();
  m = await match(A, B); m.b.ws.close(); r = await m.a.wait('elo'); ok('opponent leaves: the one who stayed wins', r?.after === 1040, r); m.a.ws.close();
  m = await match(A, A); m.b.ws.close(); ok('same account twice: not rated', !(await m.a.wait('elo', 400))); m.a.ws.close();
  m = await match(A, ''); m.b.ws.close(); ok('guest opponent: not rated', !(await m.a.wait('elo', 400))); m.a.ws.close();
  m = await match(A, B); for (const p of [m.a, m.b]) p.send({ t: 'end', turn: 1, cmds: [{ t: 'resign' }] }); r = await m.a.wait('elo'); ok('everyone resigns: everyone -20', r?.after === 1020, r); m.a.ws.close(); m.b.ws.close();
  r = await api('/api/board', B); ok('leaderboard order', r.top[0].uid === 'alice' && r.top[0].elo === 1020 && r.top[1].uid === 'bob' && r.top[1].elo === 940, r);
  // copying players over, using the real tool against a stand-in for Firebase
  r = await api('/api/import', A, { users: [], reset: true }, { 'x-import-key': 'wrong-key-12345' }); ok('import with a wrong key refused', r.s === 403, r);
  const S = v => ({ stringValue: v }), I = v => ({ integerValue: String(v) }), docs = [...Array(45)].map((_, i) => ({ name: 'x/users/fb' + i, fields: { name: S(i ? 'Player_' + i : 'Alice_1'), pic: S(''), elo: I(1000 + i), games: I(i), ...(i ? { score: I((1000 + i) * 1e10 + 5) } : {}), tut: { booleanValue: true }, ach: { mapValue: { fields: { 9: { booleanValue: true } } } }, created: { timestampValue: '2026-11-10T10:00:00Z' } } }));
  const fb = http.createServer((q, s) => { const p = +(new URL(q.url, 'http://x').searchParams.get('pageToken') || 0); s.end(JSON.stringify({ documents: docs.slice(p, p + 30), ...(p + 30 < docs.length ? { nextPageToken: String(p + 30) } : {}) })); }).listen(0);
  const { spawn } = await import('node:child_process');
  const run = () => new Promise(z => { let o = ''; const c = spawn(process.execPath, [path.join(ROOT, 'tools/copy_players.mjs'), base], { env: { ...process.env, IMPORT_KEY: KEY, FIRESTORE_URL: `http://localhost:${fb.address().port}/users` } }); c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('close', () => z(o)); });
  r = await run(); ok('45 players copied', /now has 45 players/.test(r), r);
  r = await run(); ok('copying again gives the same 45', /now has 45 players/.test(r), r); fb.close();
  r = await api('/api/me', await token('fb7')); ok('copied player keeps everything', r.fresh === false && r.user.name === 'Player_7' && r.user.elo === 1007 && r.user.games === 7 && r.user.ach[9] && r.user.tut, r);
  r = await api('/api/board', await token('fb3')); ok('leaderboard after the copy', r.top.length === 44 && r.top[0].elo === 1044, r.top?.length);
  // website parts
  r = await (await fetch(base + '/__/auth/handler?a=1')).text(); ok('Google sign-in pages passed on', r === `proxied ${PROJECT}.firebaseapp.com/__/auth/handler?a=1`, r);
  r = await fetch(base + '/api/me', { method: 'OPTIONS' }); ok('works from itch.io (CORS)', r.status === 204 && r.headers.get('access-control-allow-origin') === '*');
  console.log(fails ? `\n${fails} FAILED` : '\nAll checks passed'); await mf.dispose(); process.exit(fails ? 1 : 0);
}
