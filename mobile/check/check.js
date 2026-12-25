// Runs the app on an Android emulator and locks its screen: the one thing the
// website's own tests cannot do. By hand, from the Actions tab ("android", Run
// workflow), which builds the app against this commit's page instead of the
// live site and then runs this.
//
//   node mobile/check/check.js path/to/app-debug.apk output-directory
//
// It answers the page's requests itself, with one made-up bus, so nothing here
// touches the real database. What it looks at is Android's side of three
// promises: the bus alert goes on asking and rings with the phone locked and
// in Doze, past the minutes after which Android freezes a hidden page; it
// says so when it ends early; and the reminder to share comes with the app
// closed, and again after a restart. It leaves screenshots of each.
//
// An emulator is stock Android. It says nothing about battery, nor about the
// phone makers whose battery savers stop apps stock Android leaves alone.
const http = require('http'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..'), APK = process.argv[2], OUT = process.argv[3] || 'check-out', PART = process.argv[4] || 'alert';
const PKG = 'org.communitybustracker.app', PORT = 8080, DB = 8081;
fs.mkdirSync(OUT, { recursive: true });

let fail = 0;
const t0 = Date.now(), clock = () => ((Date.now() - t0) / 1000).toFixed(0).padStart(4) + 's ';
const say = m => console.log(clock() + m);
const check = (c, label, note) => { console.log((c ? 'PASS  ' : 'FAIL  ') + label + (note ? '   ' + note : '')); if (!c) fail++; };
const MIN = 60000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 120000 });
const sh = (...a) => { try { return adb('shell', ...a); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); } };
const shot = name => { fs.writeFileSync(path.join(OUT, name + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })); say('picture: ' + name); };

// ---- the site, and a database with one bus in it ------------------------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain', '.woff2': 'font/woff2', '.png': 'image/png' };
const stop = n => { const l = fs.readFileSync(path.join(ROOT, 'config.txt'), 'utf8').split(/\r?\n/).find(x => x.startsWith('STOP') && x.includes(n)); const p = l.split('=')[1].split('|'); return { name: p[0].trim(), lat: +p[1], lng: +p[2] }; };
let bus = null, asked = [], wrote = [];
const answer = (req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]), fn = (/\/rpc\/(\w+)/.exec(u) || [])[1];
  if (fn) {
    if (fn === 'get_positions') asked.push(Date.now());
    if (/position/.test(fn) && /^set/.test(fn)) wrote.push(Date.now());
    const body = fn === 'get_positions' ? (bus ? [{ pub_id: 'c1'.repeat(16), direction: 'north', bus_label: '98018', speed: 9, is_self: false, thanks: 0, ...bus, updated_at: new Date().toISOString() }] : [])
      : fn === 'get_settings' ? { settings: { open_sharing: true }, notice: null } : fn === 'get_sightings' ? [] : null;
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' });
    return res.end(JSON.stringify(body));
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }); return res.end(); }
  const f = path.join(ROOT, u === '/' ? 'index.html' : u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  let b = fs.readFileSync(f);
  if (u === '/config.txt') b = String(b).replace(/^(SUPABASE_URL\s*=).*$/m, '$1 http://127.0.0.1:' + DB);
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  res.end(b);
};
// The database answers on a port of its own, as the real one is on a site of
// its own: Capacitor sends only another site's requests through Android, and
// that is what keeps them going on a locked phone.
http.createServer(answer).listen(PORT); http.createServer(answer).listen(DB);

// ---- the page inside the app, through the WebView's own debugger --------
async function page() {
  for (let i = 0; i < 60; i++) {
    try {
      const pid = sh('pidof', PKG).trim().split(/\s+/)[0];
      if (pid) {
        adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
        const list = await (await fetch('http://127.0.0.1:9222/json')).json();
        const p = list.find(x => x.type === 'page' && /127\.0\.0\.1/.test(x.url));
        if (p) {
          const ws = new WebSocket(p.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]*/, 'ws://127.0.0.1:9222'));
          await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
          let n = 0; const wait = {};
          ws.onmessage = m => { const d = JSON.parse(m.data); if (wait[d.id]) { wait[d.id](d); delete wait[d.id]; } };
          const ev = (expr, ms) => new Promise((ok, no) => {
            const id = ++n; setTimeout(() => no(new Error('no answer to ' + expr.slice(0, 60))), ms || 20000); wait[id] = d => d.result && !d.result.exceptionDetails ? ok(d.result.result.value) : no(new Error(JSON.stringify(d.result || d.error)));
            ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true } }));
          });
          if (await ev('typeof mapReady !== "undefined" && mapReady && !!window.Capacitor')) return { ev, close: () => ws.close() };
          ws.close();
        }
      }
    } catch (e) { if (i === 59) say(String(e)); }
    await sleep(1000);
  }
  throw new Error('the page never came up in the app');
}
const open = () => sh('am', 'start', '-W', '-n', PKG + '/.MainActivity');
const lock = () => { sh('input', 'keyevent', 'KEYCODE_SLEEP'); };
const wake = async () => { sh('input', 'keyevent', 'KEYCODE_WAKEUP'); await sleep(2500); };
const unlock = async () => { await wake(); sh('wm', 'dismiss-keyguard'); await sleep(1500); };
// Only this app's notifications, with their words.
const notes = () => sh('dumpsys', 'notification', '--noredact').split('NotificationRecord(').slice(1)
  .filter(x => x.includes('pkg=' + PKG) || x.includes(PKG))
  .map(x => ({ title: (/android\.title=String \(([^\n]*)\)/.exec(x) || [])[1] || '', text: (/android\.text=String \(([^\n]*)\)/.exec(x) || [])[1] || '', channel: (/channel=(\S+)/.exec(x) || [])[1] || '' }));
const waitNote = async (re, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const n = notes().find(x => re.test(x.title)); if (n) return n; await sleep(2000); } return null; };
const swipeAway = async () => {
  sh('input', 'keyevent', 'KEYCODE_HOME'); await sleep(1500);
  const task = (new RegExp('taskId=(\\d+): ' + PKG.replace(/\./g, '\\.')).exec(sh('am', 'stack', 'list')) || [])[1];
  if (task) sh('am', 'stack', 'remove', task);
  return task;
};
const between = (a, b, f) => ({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });

(async () => {
  adb('install', '-r', '-g', APK);
  for (const port of [PORT, DB]) adb('reverse', 'tcp:' + port, 'tcp:' + port);
  sh('settings', 'put', 'secure', 'lock_screen_allow_private_notifications', '1');
  sh('settings', 'put', 'secure', 'lock_screen_show_notifications', '1');
  // The emulator comes with no lock screen at all. This is the plain one.
  sh('locksettings', 'set-disabled', 'false');
  say('Android ' + sh('getprop', 'ro.build.version.release').trim() + ', ' + sh('date').trim());
  await unlock();
  open();
  let p = await page();
  // No map pictures from anybody's servers, and no first-visit note.
  await p.ev(`localStorage.setItem('wt-lowdata','1'); localStorage.setItem('wt-guide-seen','1'); location.reload()`).catch(() => {});
  p.close(); await sleep(4000); p = await page();

  if (PART === 'trip') { await trip(p); return done(); }
  if (PART === 'reminder') { await reminder(p); return done(); }
  console.log('\n=== the bus alert, on a locked phone ===');
  const me = stop('Javalera'), far = stop('Amadeo (Highway)'), mid = stop('Banaybanay'), near = stop('Panungyanan');
  bus = far;
  await p.ev(`setMyStop(${JSON.stringify(me.name)}, ${me.lat}, ${me.lng}); lastPositionsAt = 0; pollPositions()`);
  await sleep(1500);
  await p.ev(`document.querySelector('#myStop').scrollIntoView({ block:'center' }); document.querySelector('#myStop .buzz input').click()`);
  await sleep(4000);
  shot('1-alert-on-the-card');
  let w = notes().find(n => /Watching for your bus/.test(n.title));
  check(!!w, 'switched on, Android shows its notification', w && w.text);
  check(/isForeground=true/.test(sh('dumpsys', 'activity', 'services', PKG)), 'and it is a foreground service');

  lock(); await sleep(3000);
  sh('dumpsys', 'battery', 'unplug');
  sh('dumpsys', 'deviceidle', 'enable'); sh('dumpsys', 'deviceidle', 'force-idle');
  say('locked, ' + sh('dumpsys', 'deviceidle', 'get', 'deep').trim());
  asked = [];
  const from = Date.now();
  await sleep(7 * MIN);
  const gaps = asked.map((x, i) => (x - (i ? asked[i - 1] : from)) / 1000);
  check(asked.length >= 6 && Math.max(...gaps) < 90 && Date.now() - asked[asked.length - 1] < 90000,
    'seven minutes locked and in Doze, it asks every minute, well past the five after which Android freezes a hidden page', gaps.map(g => g.toFixed(0)).join(', ') + ' s apart');
  if (process.env.DIAG) {
    for (const [name, x] of [['time', 'Date.now()'], ['hidden', 'document.hidden'], ['alert', 'JSON.stringify(ALERT)'], ['promise', 'Promise.resolve(1)'],
      ['timer', 'new Promise(r => setTimeout(() => r(1), 50))'], ['locks', "navigator.locks ? navigator.locks.request('x', () => 1) : 'none'"],
      ['response', "new Response('hi').text()"], ['plugin', 'Capacitor.Plugins.LocalNotifications.checkPermissions().then(JSON.stringify)'],
      ['rpc', "rpc('get_positions', { p_slug:'x' }).then(r => JSON.stringify(r).length)"], ['beat', "Capacitor.Plugins.BusWatch.beat({ text:'x', every:60 }).then(() => 'ok')"]])
      say('  ' + name + ': ' + await p.ev(x, 6000).catch(e => 'STUCK ' + e.message.slice(0, 80)));
    say(notes().map(n => n.title + ' / ' + n.text).join(' | '));
    console.log(adb('logcat', '-d', '-v', 'time').split('\n').filter(l => /BusWatch|event tick|freez|frozen|chromium|ForegroundService|FGS/i.test(l) || (/Capacitor/.test(l) && /beat|CapacitorHttp/.test(l))).slice(-160).map(l => 'LOG ' + l.slice(0, 220)).join('\n'));
  }
  check(/^(IDLE|IDLE_MAINTENANCE)$/m.test(sh('dumpsys', 'deviceidle', 'get', 'deep')), 'the phone was still in Doze');
  bus = mid; await sleep(65000);
  asked = []; await sleep(65000);
  check(asked.length >= 3, 'nearer, it asks every 20 seconds', asked.length + ' in 65 s');
  await wake(); shot('2-locked-watching'); lock(); await sleep(2000);
  w = notes().find(n => /Watching for your bus/.test(n.title));
  check(!!w && /^About \d+ stops before Javalera · /.test(w.text), 'and the lock screen says where the bus is', w && w.text);
  bus = between(near, me, .1);
  const moved = Date.now(), ring = await waitNote(/na!$/, 60000);
  check(!!ring, 'two stops away it rings, with the phone still locked', ring ? ring.title + ' ' + ring.text + ' ' + ((Date.now() - moved) / 1000).toFixed(0) + ' s after' : 'never');
  check(!!ring && ring.channel === 'bus-near', 'on the channel that sounds', ring && ring.channel);
  await sleep(1500);
  await wake(); await sleep(1000); shot('3-locked-alert');
  check(!notes().some(n => /Watching/.test(n.title)) && !/BusWatchService/.test(sh('dumpsys', 'activity', 'services', PKG).split('\n').filter(l => /ServiceRecord/.test(l)).join()),
    'then the service is gone');
  check(!/fibi:buswatch/.test((sh('dumpsys', 'power').split('Wake Locks:')[1] || '').split('\n\n')[0]), 'and the wake lock with it, so the phone can sleep');
  sh('dumpsys', 'deviceidle', 'unforce'); sh('dumpsys', 'battery', 'reset');

  console.log('\n=== closed while it is on ===');
  await unlock(); open(); await sleep(2000);
  bus = far;
  await p.ev(`lastPositionsAt = 0; pollPositions().then(function(){ return toggleAlert(true); })`);
  await sleep(2000);
  const task = await swipeAway();
  const off = await waitNote(/Bus alert is off/, 20000);
  check(!!off, 'the app swiped away, a notification says the alert is off', off ? off.text : 'task ' + task);
  done();
})().catch(broke);

async function reminder(p) {
  console.log('\n=== the reminder to share ===');
  const inMin = async m => p.ev(`(function(){ var d = new Date(Date.now() + ${m} * 60000), z = function(n){ return (n < 10 ? '0' : '') + n; };
    localStorage.setItem('wt-remind', JSON.stringify({ days:[0,1,2,3,4,5,6], north:z(d.getHours()) + ':' + z(d.getMinutes()), south:'' }));
    d.setSeconds(0, 0); return armRemind().then(function(ok){ syncRemindRow(); return ok ? d.getTime() : 0; }); })()`);
  await p.ev(`switchTab('share')`); await sleep(800);
  let due = await inMin(3);
  check(due > 0, 'the app hands Android the reminder');
  await p.ev(`window.scrollTo(0, 9999)`); await sleep(1000); shot('4-reminder-row');
  await p.ev(`openRemind()`); await sleep(1500); shot('5-reminder-window');
  await p.ev(`closeModal('remindModal'); switchTab('track')`);
  p.close();
  await swipeAway();
  // Not force-stop, which would take the reminder with it, as it does by hand.
  for (let i = 0; i < 20 && sh('pidof', PKG).trim(); i++) { sh('am', 'kill', PKG); await sleep(3000); }
  check(!sh('pidof', PKG).trim(), 'the app is closed, with nothing of it left running');
  lock();
  const late = () => ((Date.now() - due) / 1000).toFixed(0) + ' s after its minute';
  let r = await waitNote(/Share your bus/, due - Date.now() + 5 * MIN);
  check(!!r, 'it comes with the app closed and the phone locked', r ? r.title + ' ' + r.text + ' ' + late() : 'never');
  await sleep(1000); await wake(); shot('6-reminder-locked');
  // Tapped, it opens on the sharing tab with the direction picked.
  await unlock(); sh('cmd', 'statusbar', 'expand-notifications'); await sleep(2000);
  sh('uiautomator', 'dump', '/sdcard/ui.xml');
  const b = /text="Riding today\? Share your bus\."[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(sh('cat', '/sdcard/ui.xml'));
  if (b) sh('input', 'tap', String((+b[1] + +b[3]) >> 1), String((+b[2] + +b[4]) >> 1));
  await sleep(4000); p = await page(); await sleep(1500);
  const where = await p.ev(`JSON.stringify([!document.getElementById('onbusView').classList.contains('hidden'), shareDir, sharing])`);
  check(!!b && where === '[true,"north",false]', 'tapped, it opens the sharing tab with its direction picked, sharing nothing', where);
  shot('7-reminder-tapped');
  if (where !== '[true,"north",false]') console.log(adb('logcat', '-d', '-v', 'time').split('\n').filter(l => /LocalNotif|ActionPerformed|START u0.*communitybus|Loading app|chromium/i.test(l)).slice(-50).map(l => 'LOG ' + l.slice(0, 260)).join('\n'), !!b);

  // After a restart, without opening the app.
  due = await inMin(5); p.close(); await sleep(1500);
  say('restarting'); adb('reboot'); adb('wait-for-device');
  for (let i = 0; i < 120 && sh('getprop', 'sys.boot_completed').trim() !== '1'; i++) await sleep(1000);
  say('back'); await sleep(5000);
  r = await waitNote(/Share your bus/, Math.max(30000, due - Date.now() + 5 * MIN));
  check(!!r, 'and after a restart, without opening the app', r ? late() : 'never');
}

// A trip with the phone locked, which the app has done since October and
// nothing had ever watched from here: the bus keeps being sent, past the same
// five minutes.
async function trip(p) {
  console.log('\n=== sharing a bus, on a locked phone ===');
  const a = stop('Javalera'), b = stop('SM City General Trias');
  let f = 0;
  const move = setInterval(() => { f = Math.min(1, f + .004); const at = between(a, b, f); try { adb('emu', 'geo', 'fix', String(at.lng), String(at.lat)); } catch (e) {} }, 3000);
  await sleep(4000);
  await p.ev(`switchTab('share'); pickDir('north'); startSharing()`);
  await sleep(15000);
  shot('8-trip');
  check(wrote.length > 0, 'a trip starts', wrote.length + ' positions sent');
  lock(); await sleep(3000);
  sh('dumpsys', 'battery', 'unplug'); sh('dumpsys', 'deviceidle', 'enable'); sh('dumpsys', 'deviceidle', 'force-idle');
  const from = Date.now(); wrote = [];
  await sleep(9 * 60000);
  const per = []; wrote.forEach(t => { const m = Math.floor((t - from) / 60000); per[m] = (per[m] || 0) + 1; });
  const each = Array.from({ length: 9 }, (_, i) => per[i] || 0);
  check(each.every(n => n > 0), 'nine minutes locked and in Doze, the bus is still being sent every minute', each.join(', ') + ' a minute');
  clearInterval(move);
}

function done() {
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
}
function broke(e) { console.log('FAIL  ' + (e && e.stack || e)); try { shot('error'); fs.writeFileSync(path.join(OUT, 'logcat.txt'), adb('logcat', '-d', '-t', '3000')); } catch (x) {} process.exit(1); }
