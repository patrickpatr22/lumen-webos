# Lumen – Funktionstests mit nachgebildetem webOS-Bus (Luna, Homebrew-Exec) und WLED.
import asyncio, json, re, subprocess, os, time, sys
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
APPDIR = os.environ.get("LUMEN_DIR", os.path.join(REPO, "lumen"))
OUT = os.environ.get("TEST_OUT", "/tmp/lumen-test")
os.makedirs(OUT, exist_ok=True)
URL = "file://" + APPDIR + "/index.html"

FAKE = r"""
window.__calls = []; window.__execs = []; window.__activated = 0;
window.__bootId = %BOOTID%;
window.__listing = %LISTING%;
window.PalmSystem = { launchParams: %PARAMS%, activate: function(){ window.__activated++; } };
window.PalmServiceBridge = function(){ this.onservicecallback = null; };
window.PalmServiceBridge.prototype.call = function(uri, payload) {
  var self = this, res; window.__calls.push(uri + ' ' + payload);
  if (uri.indexOf('listApps') >= 0) res = { returnValue: true, apps: window.__apps.filter(function (a) { return (window.__removed || []).indexOf(a.id) < 0; }) };
  else if (uri.indexOf('getAllInputStatus') >= 0) res = { returnValue: true, devices: [
    { appId: 'com.webos.app.hdmi1', hdmiPlugIn: true }, { appId: 'com.webos.app.hdmi2', hdmiPlugIn: true },
    { appId: 'com.webos.app.hdmi3', hdmiPlugIn: window.__plug3 === true }, { appId: 'com.webos.app.hdmi4', hdmiPlugIn: false } ] };
  else if (uri.indexOf('tvpower/power/getPowerState') >= 0) { window.__power = self; res = { returnValue: true, state: 'Active', subscribed: true }; }
  else if (uri.indexOf('connectionmanager/getStatus') >= 0) res = { returnValue: true, wired: { state: 'connected', ipAddress: '192.168.178.45' } };
  else if (uri.indexOf('hbchannel.service/exec') >= 0) {
    var cmd = JSON.parse(payload).command; window.__execs.push(cmd);
    var out = 'ok';
    if (cmd.indexOf('boot_id') >= 0) out = window.__bootId + (cmd.indexOf('uptime') >= 0 ? '\n42.50 80.00' : '');
    else if (cmd.indexOf('stat -c %Y') >= 0) out = window.__listing;
    else if (cmd.indexOf('server.js') >= 0) out = 'started';
    else if (cmd.indexOf('appInstallService/remove') >= 0) {
      var rid = (/ID=([^\n]+)/.exec(cmd) || [])[1];
      if (window.__noRemove) out = 'FAIL {"returnValue":false,"errorText":"not removable"}';
      else { (window.__removed = window.__removed || []).push(rid); out = 'GONE'; }
    }
    else if (cmd.indexOf('tvclean.sh homeapp') >= 0) {
      // tvclean nachbilden: __haMode = ok | ignore (webOS übernimmt nicht) | unsupported | old (Update < 10)
      var mode = window.__haMode || 'ok', parts = [];
      if (mode === 'old') parts.push('Unbekannter Befehl: homeapp', 'Aufruf: tvclean.sh <Befehl>');
      else {
        if (cmd.indexOf('homeapp on') >= 0) {
          if (mode === 'ok') { window.__homeapp = 'on'; window.__haErr = ''; parts.push('  [OK]   Lumen ist jetzt die Startseite von webOS'); }
          else if (mode === 'unsupported') { window.__homeapp = 'unsupported'; window.__haErr = 'die Speicherverwaltung von webOS kennt keine Startseite (KeepOnLaunchEx fehlt)'; parts.push('  [!!]   Auf diesem webOS nicht möglich: ' + window.__haErr); }
          else { window.__haErr = 'eingetragen, aber webOS meldet weiterhin: state=off keep=lg'; parts.push('  [!!]   Hat nicht geklappt: ' + window.__haErr); }
        } else if (cmd.indexOf('homeapp off') >= 0) { window.__homeapp = 'off'; window.__haErr = ''; parts.push('  [OK]   LG-Startseite wiederhergestellt'); }
        if (cmd.indexOf('homeapp status') >= 0) {
          var hs = window.__homeapp || 'off';
          parts.push('state=' + hs + (hs === 'on' ? ' keep=both group=com.webos.app.home,de.lumenhome.launcher preload=lumen:partial,lg:full backup=yes src=live junk=no' : hs === 'replaced' ? ' keep=lumen group=de.lumenhome.launcher preload=lumen:partial backup=yes src=live junk=no' : ' keep=lg group=com.webos.app.home preload=lg:full backup=no src=live junk=no'));
          if (window.__haErr) parts.push('error=' + window.__haErr);
        }
      }
      out = parts.join('\n');
    }
    else if (cmd.indexOf('cat /proc/uptime; echo @@') >= 0) out = '93600.50 120000.00\n@@\n{"returnValue":true,"timeMin":4320}';
    else if (cmd.indexOf('getAppInfo') >= 0) out = window.__barInstalled ? '{"appInfo":{"folderPath":"/x"},"returnValue":true}' : '{"returnValue":false}';
    res = { returnValue: true, stdoutString: out };
  }
  else res = { returnValue: true };
  setTimeout(function(){ self.onservicecallback(JSON.stringify(res)); }, 12);
};
window.__apps = ['youtube.leanback.v4','netflix','amazon','com.webos.app.mediadiscovery','spotify-beehive','com.apple.appletv','com.disney.disneyplus-prod'].map(function(id, i){
  return { id: id, title: ['YouTube','Netflix','Prime Video','Media Player','Spotify','Apple TV','Disney+'][i],
           folderPath: '/usr/palm/applications/' + id, icon: 'icon.png', visible: true,
           iconColor: ['#ff0000','#e50914','#00a8e1','#3b82f6','#1db954','#222222','#113ccf'][i] };
});
window.__hidden = false;
Object.defineProperty(document, 'hidden', { configurable: true, get: function(){ return window.__hidden; } });
window.__setHidden = function(h){ window.__hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
window.__relaunch = function(params){ PalmSystem.launchParams = JSON.stringify(params); document.dispatchEvent(new Event('webOSRelaunch')); };
// Standby simulieren: die Wanduhr springt vor, die monotone Uhr (performance.now) stand still
(function(){ var orig = Date.now; window.__sleepMs = 0; Date.now = function(){ return orig.call(Date) + window.__sleepMs; }; })();
"""
STATE = {"on": True, "bri": 140, "transition": 7, "ps": -1, "pl": -1,
         "seg": [{"id": 0, "start": 0, "stop": 120, "len": 120, "on": True, "bri": 255, "grp": 1, "spc": 0, "of": 0,
                  "col": [[255, 160, 0], [0, 0, 0], [0, 0, 0]], "fx": 9, "sx": 128, "ix": 128, "pal": 11, "sel": True, "n": "TV"}]}
EFFECTS = ["Solid", "Blink", "Breathe", "Wipe"] + ["FX%d" % i for i in range(4, 17)] + ["Twinkle", "Dissolve", "Dissolve Rnd", "Sparkle"]
INFO = {"name": "TV-LEDs", "leds": {"count": 120, "maxseg": 16}, "ver": "0.15.0"}
CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Allow-Headers": "*"}

fails = []
def JSON_ORDER_OK(order, items):
    return list(order) == list(items)
def check(n, c, extra=''):
    print(("OK   " if c else "FAIL ") + n + (('  → ' + str(extra)[:700]) if (extra != '' and not c) else ''))
    if not c: fails.append(n)

import re as _re
LUMEN_VERSION = _re.search(r"L\.VERSION = '([^']+)'", open(os.path.join(os.environ.get('LUMEN_SRC', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'lumen')), 'js', 'core.js')).read()).group(1)
BOOT_TOTAL = 2200   # kurz: Intro 0,8 s + Flug 0,56 s + Reserve (lang wäre 3,5 s + 1 s)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome", args=["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])

        async def new_page(params=None, prefs=None, boot_id='"boot-1"', listing='""', local=None, wled=None, extra=''):
            ctx = await b.new_context(viewport={"width": 1920, "height": 1080})
            init = "localStorage.clear();"
            if prefs is not None: init += "localStorage.setItem('lumen.prefs.v1', %s);" % json.dumps(json.dumps(prefs))
            for k, v in (local or {}).items(): init += "localStorage.setItem(%s, %s);" % (json.dumps(k), json.dumps(v))
            await ctx.add_init_script(init)
            await ctx.add_init_script(FAKE.replace('%PARAMS%', json.dumps(json.dumps(params or {})))
                                      .replace('%BOOTID%', boot_id).replace('%LISTING%', listing) + extra)
            reqs = []
            if wled is not None:
                async def handler(route):
                    rq = route.request
                    reqs.append((rq.method, rq.url, rq.post_data, time.time()))
                    if wled == 'down': await route.abort(); return
                    if rq.method == 'OPTIONS': await route.fulfill(status=200, headers=CORS, body=''); return
                    if rq.url.endswith('/json'):
                        await route.fulfill(status=200, headers={**CORS, 'Content-Type': 'application/json'},
                                            body=json.dumps({"state": STATE, "info": INFO, "effects": EFFECTS})); return
                    if rq.url.endswith('/json/info'):
                        await route.fulfill(status=200, headers={**CORS, 'Content-Type': 'application/json'}, body=json.dumps(INFO)); return
                    await route.fulfill(status=200, headers={**CORS, 'Content-Type': 'application/json'}, body='{"success":true}')
                await ctx.route(re.compile(r"^http://(192\.168\.178\.60|10\.0\.0\.9)/"), handler)
            pg = await ctx.new_page()
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            await pg.goto(URL)
            return ctx, pg, reqs, errs

        st = lambda pg: pg.evaluate("""({mode: Lumen.S.mode, boot: !document.getElementById('boot').hidden, bootPlay: document.getElementById('boot').classList.contains('play'),
            exit: document.getElementById('boot').classList.contains('exit'), cls: document.body.className, row: Lumen.S.focus.row, col: Lumen.S.focus.col,
            title: document.getElementById('hero-title').textContent, tag: document.querySelector('#hero-tag span').textContent})""")

        # ---------- 1. Start-Animation ----------
        # Lang (wie bis 1.6, wählbar)
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"bootStyle": "long"}}, boot_id='"boot-A"')
        await pg.wait_for_timeout(600)
        s1 = await st(pg)
        check("Kaltstart nach Neustart: Start-Animation läuft", s1['boot'] and s1['bootPlay'] and s1['mode'] == 'boot', s1)
        await pg.wait_for_timeout(3200)
        s2 = await st(pg)
        check("nach dem Intro: Flug in die Startseite", s2['boot'] and s2['exit'], s2)
        await pg.wait_for_timeout(1300)
        s3 = await st(pg)
        check("danach Startseite, Overlay weg", (not s3['boot']) and s3['mode'] == 'home', s3)
        bid = await pg.evaluate("localStorage.getItem('lumen.bootid')")
        check("boot_id gemerkt", bid == 'boot-A', bid)
        check("keine Seitenfehler (1a)", not errs, errs)
        await ctx.close()

        # Lang, Laden dauert länger: Logo hält an, bis alles bereit ist
        SLOW = """
          (function(){ var orig = window.PalmServiceBridge.prototype.call;
            window.PalmServiceBridge.prototype.call = function(uri, payload) {
              var self = this;
              if (uri.indexOf('getAllInputStatus') >= 0) { var a = arguments; setTimeout(function(){ orig.apply(self, a); }, 3900); return; }
              return orig.apply(this, arguments); }; })();"""
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"bootStyle": "long"}}, boot_id='"boot-H"', extra="""
          (function(){ var orig = window.PalmServiceBridge.prototype.call;
            window.PalmServiceBridge.prototype.call = function(uri, payload) {
              var self = this;
              if (uri.indexOf('getAllInputStatus') >= 0) { var a = arguments; setTimeout(function(){ orig.apply(self, a); }, 3900); return; }
              return orig.apply(this, arguments); }; })();""")
        await pg.wait_for_timeout(3800)
        s1 = await st(pg)
        check("Laden noch nicht fertig: Logo hält an (kein Flug)", s1['boot'] and not s1['exit'], s1)
        await pg.wait_for_timeout(1500)
        s2 = await st(pg)
        check("sobald geladen: Flug beginnt", s2['exit'] or not s2['boot'], s2)
        await ctx.close()

        # Kurz (Standard seit 1.7)
        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-S"')
        await pg.wait_for_timeout(400)
        s1 = await st(pg)
        short = await pg.evaluate("document.getElementById('boot').classList.contains('short')")
        check("kurz: Start-Animation läuft (Standard)", s1['boot'] and s1['bootPlay'] and short and s1['mode'] == 'boot', s1)
        ex = await pg.evaluate("window.__execs.slice()")
        ib = next((i for i, c in enumerate(ex) if 'boot_id' in c), 99)
        isy = next((i for i, c in enumerate(ex) if 'stat -c %Y' in c), 99)
        check("Kaltstart-Prüfung zuerst, mit Systemlaufzeit", ib < isy and 'uptime' in ex[ib], ex[:3])
        check("Web-Backend/Schalter noch nicht angefasst", not any('autoshot.on' in c or 'leiste.on' in c for c in ex), ex)
        await pg.wait_for_timeout(650)
        s2 = await st(pg)
        check("kurz: nach ≈ 0,8 s Flug in die Startseite", s2['exit'] or not s2['boot'], s2)
        await pg.wait_for_timeout(700)
        s3 = await st(pg)
        check("kurz: nach ≈ 1,4 s bedienbar", (not s3['boot']) and s3['mode'] == 'home' and 'quick' in s3['cls'], s3)
        tm = await pg.evaluate("Lumen.timing.list()[0] || null")
        check("Startzeit gemessen (Kaltstart, Systemlaufzeit)", tm and tm['kind'] == 'cold' and 700 <= tm['total'] <= 2200
              and 40000 <= (tm.get('sys') or 0) <= 42600 and tm['anim'] > 500, tm)
        await pg.wait_for_timeout(2700)
        ex = await pg.evaluate("window.__execs.slice()")
        check("nach dem Start: Schalter abgeglichen", any('autoshot.on' in c for c in ex) and any('leiste.on' in c for c in ex), ex[-6:])
        log = [c for c in ex if 'start.log' in c]
        check("Startzeit ins Protokoll geschrieben", len(log) == 1 and 'kaltstart bedienbar=' in log[0] and 'tail -n 50' in log[0], log)
        txt = await pg.evaluate("Lumen.timing.describe()")
        check("Anzeige: letzter Kaltstart", 'Kaltstart' in txt and 'bedienbar nach' in txt and 'webOS brauchte' in txt, txt)
        cache = await pg.evaluate("localStorage.getItem(Lumen.CACHE_KEY)")
        check("keine Seitenfehler (1s)", not errs, errs)
        await ctx.close()

        # Kurz, ohne gespeicherten Stand, Laden dauert: höchstens 1,5 s halten
        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-T"', extra=SLOW)
        await pg.wait_for_timeout(1150)
        s1 = await st(pg)
        check("kurz, erster Start: hält kurz an", s1['boot'] and not s1['exit'], s1)
        await pg.wait_for_timeout(800)
        s2 = await st(pg)
        check("kurz, erster Start: spätestens nach 1,5 s weiter", s2['exit'] or not s2['boot'], s2)
        await ctx.close()

        # Kurz, mit gespeichertem Stand: kein Warten aufs Laden
        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-U"', extra=SLOW, local=({'lumen.cache.v1': cache} if cache else {}))
        await pg.wait_for_timeout(1100)
        s1 = await st(pg)
        check("kurz, mit Stand vom letzten Mal: kein Halten", bool(cache) and (s1['exit'] or not s1['boot']), s1)
        calls = await pg.evaluate("window.__calls.filter(c => c.indexOf('listApps') >= 0).length")
        check("App-Liste wird erst nach dem Start abgeglichen", calls == 0, calls)
        await pg.wait_for_timeout(2200)
        calls = await pg.evaluate("window.__calls.filter(c => c.indexOf('listApps') >= 0).length")
        check("… und dann abgeglichen", calls >= 1, calls)
        await ctx.close()

        # Einschalten aus dem Standby, Lumen war sichtbar: nach ≤ 0,5 s bemerkt
        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-W"', local={'lumen.bootid': 'boot-W'})
        await pg.wait_for_timeout(1500)
        await pg.evaluate("window.__sleepMs = 300000"); await pg.wait_for_timeout(700)
        s1 = await st(pg)
        check("Standby (sichtbar): Start-Animation nach ≤ 0,7 s", s1['boot'] and s1['bootPlay'], s1)
        await pg.wait_for_timeout(1600)
        tm = await pg.evaluate("Lumen.timing.list()[0] || null")
        check("Aufwachen gemessen", tm and tm['kind'] == 'wake' and tm['detect'] <= 600 and tm['total'] <= 2300, tm)
        txt = await pg.evaluate("Lumen.timing.describe()")
        check("Anzeige: letztes Einschalten aus dem Standby", 'Standby' in txt, txt)
        check("keine Seitenfehler (1w)", not errs, errs)
        await ctx.close()

        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-A"', local={'lumen.bootid': 'boot-A'})
        await pg.wait_for_timeout(500)
        s1 = await st(pg)
        check("Kaltstart ohne Neustart: kein Logo, Startseite taucht auf", (not s1['boot']) and 'build-reveal' in s1['cls'], s1)
        await ctx.close()

        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-B"')
        await pg.wait_for_timeout(450)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(450)
        s1 = await st(pg)
        check("Taste überspringt die Start-Animation", (not s1['boot']) and s1['mode'] == 'home' and s1['col'] == 0, s1)
        check("keine Seitenfehler (1b)", not errs, errs)
        await ctx.close()

        # ---------- 1p. Leistung: Ebenen, Rückkehr ohne Neuaufbau, Ein/Aus von webOS ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}})
        await pg.wait_for_timeout(1800)
        geo = await pg.evaluate("""(() => { const vp = getComputedStyle(document.querySelector('.dock .viewport'));
          const on = document.querySelector('.amb.on'), x = on.getContext('2d'), top = x.getImageData(96, 2, 1, 1).data, bot = x.getImageData(96, 105, 1, 1).data;
          return {sw: document.documentElement.scrollWidth, vis: [...document.querySelectorAll('.amb')].map(c => getComputedStyle(c).visibility),
            shade: getComputedStyle(document.querySelector('.shade')).display, ov: vp.overflow, clip: vp.clipPath,
            alpha: top[3], darker: (bot[0] + bot[1] + bot[2]) < (top[0] + top[1] + top[2]),
            plight: getComputedStyle(document.getElementById('plight')).visibility, guides: getComputedStyle(document.getElementById('guides')).display}; })()""")
        check("Seite genau 1920 px breit (Kacheln außerhalb sauber abgeschnitten, ohne clip-path)", geo['sw'] == 1920 and geo['ov'] == 'hidden' and geo['clip'] == 'none', geo)
        check("eine undurchsichtige Hintergrund-Leinwand mit eingezeichneter Abdunklung", geo['vis'].count('visible') == 1 and geo['shade'] == 'none' and geo['alpha'] == 255 and geo['darker'], geo)
        check("ungenutzte Ebenen (Zeigerlicht, Hilfslinien) gar nicht gezeichnet", geo['plight'] == 'hidden' and geo['guides'] == 'none', geo)
        sh = await pg.evaluate("""(() => { const g = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).borderImageSource : ''; };
          const bs = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).boxShadow : ''; };
          return {dock: g('.dock-bg'), time: g('#time'), card: g('.art-card'), chip: g('#row-inputs .chip'), tile: g('#row-apps .tile-face'),
            cardShadow: bs('.art-card'), tileShadow: bs('#row-apps .tile-face'), glass: bs('.dock-bg')}; })()""")
        check("weiche Schatten als Bild statt großem box-shadow (Dock, Uhr, Karte, Eingänge, Kacheln)",
              all('shadow-' + k + '.png' in sh[n] for k, n in [('dock', 'dock'), ('pill', 'time'), ('card', 'card'), ('chip', 'chip'), ('tile', 'tile')])
              and sh['cardShadow'] == 'none' and sh['tileShadow'] == 'none' and '70px' not in sh['glass'], sh)
        imgs = await pg.evaluate("""Promise.all(['dock','pill','card','chip','tile'].map(n => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = 'img/shadow-' + n + '.png'; })))""")
        check("Schattenbilder vorhanden", all(imgs), imgs)
        calls = await pg.evaluate("window.__calls.filter(c => c.indexOf('listApps') >= 0)")
        check("App-Liste nur mit den nötigen Feldern angefordert", calls and '"properties":["id","title"' in calls[0], calls[:1])
        pw = await pg.evaluate("window.__calls.filter(c => c.indexOf('getPowerState') >= 0)")
        check("Ein/Aus von webOS abonniert", pw and '"subscribe":true' in pw[0], pw)
        # Nur der Verbunden-Status ändert sich: keine neuen Kacheln
        await pg.evaluate("window.__t0 = document.querySelector('#row-apps .tile'); window.__plug3 = true; Lumen.data.refresh(false)")
        await pg.wait_for_timeout(400)
        r = await pg.evaluate("({same: window.__t0 === document.querySelector('#row-apps .tile'), dot: [...document.querySelectorAll('#row-inputs .chip')].map(c => !!c.querySelector('.chip-dot.on'))})")
        check("Eingangsstatus geändert: nur die Punkte, Kacheln bleiben (kein Neuaufbau)", r['same'] and r['dot'][:4] == [True, True, True, False], r)
        # Rückkehr aus einer App: erst einmal Ruhe
        await pg.evaluate("window.__gn = 0; (function(){ var o = Lumen.greet.next; Lumen.greet.next = function(){ window.__gn++; return o.apply(this, arguments); }; })()")
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(300)
        n0 = await pg.evaluate("window.__execs.filter(c => c.indexOf('stat -c %Y') >= 0).length")
        a0 = await pg.evaluate("window.__calls.filter(c => c.indexOf('getAllInputStatus') >= 0).length")
        on0 = await pg.evaluate("[...document.querySelectorAll('.amb')].findIndex(c => c.classList.contains('on'))")
        await pg.evaluate("window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); Lumen.home.setAmbient([34, 204, 136])"); await pg.wait_for_timeout(300)
        on1 = await pg.evaluate("[...document.querySelectorAll('.amb')].map(c => c.classList.contains('on') + '/' + getComputedStyle(c).visibility)")
        check("gleich nach der Rückkehr: neue Farbe ohne Überblenden (nur eine Ebene)", on1[on0] == 'true/visible' and on1[1 - on0] == 'false/hidden', (on0, on1))
        r = await pg.evaluate("({gn: window.__gn, settling: document.body.classList.contains('settling'), breathe: getComputedStyle(document.querySelector('.art-float')).animationPlayState})")
        check("Rückkehr: Gruß wartet, Animationen laufen einfach weiter (kein Anhalten/Wiederanlaufen)", r['gn'] == 0 and not r['settling'] and r['breathe'] == 'running', r)
        await pg.wait_for_timeout(1100)
        r = await pg.evaluate("({gn: window.__gn})")
        check("… danach neuer Gruß", r['gn'] == 1, r)
        await pg.wait_for_timeout(1000)
        a_mid = await pg.evaluate("window.__calls.filter(c => c.indexOf('getAllInputStatus') >= 0).length")
        check("Abgleich nicht in den ersten 2,5 s (blockiert sonst die Bedienung)", a_mid == a0, (a0, a_mid))
        l0 = await pg.evaluate("window.__calls.filter(c => c.indexOf('listApps') >= 0).length")
        await pg.wait_for_timeout(1700)
        n1 = await pg.evaluate("window.__execs.filter(c => c.indexOf('stat -c %Y') >= 0).length")
        a1 = await pg.evaluate("window.__calls.filter(c => c.indexOf('getAllInputStatus') >= 0).length")
        l1 = await pg.evaluate("window.__calls.filter(c => c.indexOf('listApps') >= 0).length")
        rt = await pg.evaluate("Lumen.timing.returns()[0] || null")
        check("nach gut 3 s (im Leerlauf): Eingänge abgeglichen, App-Liste und Vorschaubilder nicht", a1 > a0 and n1 == n0 and l1 == l0, (a0, a1, n0, n1, l0, l1))
        dr = await pg.evaluate("Lumen.timing.describeReturn()")
        check("Rückkehr gemessen: erstes Bild, Ruckler mit Zeitpunkt und Ursache, Zeit in der App", rt and rt['kind'] == 'return' and rt['first'] is not None
              and isinstance(rt.get('list'), list) and 'erstes Bild nach' in dr and rt.get('away') is not None and 'in der App' in dr, (rt, dr))
        check("keine Seitenfehler (1p)", not errs, errs)
        await ctx.close()

        # Animation aus: Start trotzdem einordnen (Fernseher neu oder nur Lumen?)
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}}, boot_id='"boot-N"', local={'lumen.bootid': 'boot-N'})
        await pg.wait_for_timeout(300)
        ex = await pg.evaluate("window.__execs.filter(c => c.indexOf('boot_id') >= 0).length")
        check("Animation aus: keine Prüfung vor dem ersten Bild", ex == 0, ex)
        await pg.wait_for_timeout(2200)
        txt = await pg.evaluate("Lumen.timing.describe()")
        check("… danach eingeordnet: Neustart von Lumen (Fernseher lief schon)", 'Neustart von Lumen' in txt, txt)
        await pg.evaluate("Lumen.ui.openSettings('anim')"); await pg.wait_for_timeout(400)
        rows = await pg.evaluate("[...document.querySelectorAll('.set-row, .set-note, .set-head')].map(n => n.textContent.trim())")
        check("Animation aus: keine „Länge“, Messwerte in eigenem Abschnitt", not any(r.startswith('Länge') for r in rows) and 'Messung' in ' '.join(rows), rows)
        await ctx.close()
        # Lumen lief schon, Version unverändert → webOS hat Lumen beendet (wird gezählt)
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}}, boot_id='"boot-K"', local={'lumen.bootid': 'boot-K', 'lumen.ver': LUMEN_VERSION})
        await pg.wait_for_timeout(2500)
        txt = await pg.evaluate("Lumen.timing.describe()")
        check("… Neustart ohne Update: von webOS beendet, gezählt", 'webOS hatte Lumen im Hintergrund beendet' in txt and '1×' in txt, txt)
        await ctx.close()
        # Lumen startet unsichtbar und wird dann gezeigt: keine „Rückkehr“
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}}, boot_id='"boot-H2"', local={'lumen.bootid': 'boot-H2'}, extra="window.__hidden = true;")
        await pg.wait_for_timeout(800)
        await pg.evaluate("window.__hidden = false; document.dispatchEvent(new Event('visibilitychange'))")
        await pg.wait_for_timeout(3400)
        rr = await pg.evaluate("Lumen.timing.returns().length")
        check("unsichtbar gestartet, dann gezeigt: zählt nicht als Rückkehr aus einer App", rr == 0, rr)
        await ctx.close()
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}}, boot_id='"boot-F"', local={'lumen.bootid': 'boot-alt'})
        await pg.wait_for_timeout(2500)
        txt = await pg.evaluate("Lumen.timing.describe()")
        check("… oder: Kaltstart des Fernsehers mit webOS-Zeit", 'Kaltstart des Fernsehers' in txt and 'webOS brauchte' in txt, txt)
        await ctx.close()

        # Ein/Aus direkt von webOS
        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-P"', local={'lumen.bootid': 'boot-P'})
        await pg.wait_for_timeout(1500)
        await pg.evaluate("window.__power.onservicecallback(JSON.stringify({returnValue: true, state: 'Active Standby'}))"); await pg.wait_for_timeout(100)
        bt = await pg.evaluate("({hidden: document.getElementById('boot').hidden, cls: document.getElementById('boot').className})")
        check("Ausschalten: sofort schwarz abgedeckt (kein altes Menü beim Einschalten)", not bt['hidden'] and 'pending' in bt['cls'], bt)
        await pg.evaluate("window.__power.onservicecallback(JSON.stringify({returnValue: true, state: 'Active'}))"); await pg.wait_for_timeout(150)
        s1 = await st(pg)
        check("Einschalten gemeldet: Start-Animation sofort (ohne Uhr-Sprung)", s1['boot'] and s1['bootPlay'], s1)
        await pg.wait_for_timeout(1700)
        tm = await pg.evaluate("Lumen.timing.list()[0] || null")
        s2 = await st(pg)
        check("danach bedienbar, gemessen (bemerkt nach 0 ms)", (not s2['boot']) and s2['mode'] == 'home' and tm and tm['kind'] == 'wake' and tm['detect'] == 0, (s2, tm))
        await pg.evaluate("window.__power.onservicecallback(JSON.stringify({returnValue: true, state: 'Screen Off'}))"); await pg.wait_for_timeout(100)
        await pg.evaluate("window.__power.onservicecallback(JSON.stringify({returnValue: true, state: 'Active'}))"); await pg.wait_for_timeout(200)
        s3 = await st(pg)
        check("nur Bild aus/an (Screen Off): keine Start-Animation", not s3['boot'] and s3['mode'] == 'home', s3)
        await pg.evaluate("window.__power.onservicecallback(JSON.stringify({returnValue: true, state: 'Active Standby'}))"); await pg.wait_for_timeout(100)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(150)
        s4 = await st(pg)
        check("abgedeckt, aber doch eine Taste gedrückt: sofort wieder frei", not s4['boot'] and s4['col'] == 1, s4)
        check("keine Seitenfehler (Ein/Aus)", not errs, errs)
        await ctx.close()

        # Blitz
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"bootStyle": "blitz"}}, boot_id='"boot-Z"')
        await pg.wait_for_timeout(250)
        s1 = await st(pg)
        bl = await pg.evaluate("document.getElementById('boot').classList.contains('blitz')")
        check("Blitz: Start-Animation läuft", s1['boot'] and s1['bootPlay'] and bl, s1)
        await pg.wait_for_timeout(950)
        s2 = await st(pg)
        tm = await pg.evaluate("Lumen.timing.list()[0] || null")
        check("Blitz: nach ≈ 0,8 s bedienbar", (not s2['boot']) and s2['mode'] == 'home' and tm and tm['anim'] < 1000, (s2, tm))
        # Einstellungen zeigen Laufzeit und nächsten webOS-Neustart
        await pg.evaluate("Lumen.ui.openSettings('anim')"); await pg.wait_for_timeout(500)
        txt = await pg.evaluate("[...document.querySelectorAll('.set-row, .set-note')].map(n => n.textContent).join(' | ')")
        check("Einstellungen: Startzeit, Laufzeit und nächster webOS-Neustart", 'bedienbar nach' in txt and 'webOS läuft seit 26 h' in txt and 'Nach weiteren 46 h' in txt, txt[-400:])
        check("Länge: Blitz / Kurz / Lang wählbar", 'Blitz' in txt, txt[:300])
        check("keine Seitenfehler (Blitz)", not errs, errs)
        await ctx.close()

        # ---------- 1s. System: Deinstallieren, Lumen als Startseite von webOS ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}})
        await pg.wait_for_timeout(1500)
        await pg.evaluate("Lumen.ui.openAppMenu(Lumen.S.rows[0].items[0])"); await pg.wait_for_timeout(300)
        labels = await pg.evaluate("[...document.querySelectorAll('#sheet .sheet-btn')].map(n => n.textContent.trim())")
        check("App-Menü: „Deinstallieren …“ vorhanden", any('Deinstallieren' in l for l in labels), labels)
        first = await pg.evaluate("Lumen.S.rows[0].items[0].id")
        # Eintrag wählen → Rückfrage, Auswahl auf „Abbrechen“
        idx = next(i for i, l in enumerate(labels) if 'Deinstallieren' in l)
        for _ in range(idx): await pg.keyboard.press('ArrowDown')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        sh = await pg.evaluate("({title: document.querySelector('#sheet .sheet-title').textContent, items: [...document.querySelectorAll('#sheet .sheet-btn')].map(n => n.textContent.trim()), mode: Lumen.S.mode})")
        check("Rückfrage vor dem Deinstallieren, „Abbrechen“ steht zuerst", 'deinstallieren?' in sh['title'] and sh['items'][:2] == ['Abbrechen', 'Deinstallieren'], sh)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ex = await pg.evaluate("window.__execs.filter(c => c.indexOf('appInstallService') >= 0).length")
        check("Abbrechen: nichts deinstalliert", ex == 0, ex)
        await pg.evaluate("Lumen.ui.openAppMenu(Lumen.S.rows[0].items[0])"); await pg.wait_for_timeout(300)
        for _ in range(idx): await pg.keyboard.press('ArrowDown')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
        ex = await pg.evaluate("window.__execs.filter(c => c.indexOf('appInstallService/remove') >= 0)")
        ids = await pg.evaluate("Lumen.S.rows[0].items.map(a => a.id)")
        check("Deinstallieren: webOS-Aufruf mit der App-ID, App verschwindet aus Lumen", ex and ('ID=' + first) in ex[0] and first not in ids, (ex[:1], ids[:3]))
        await pg.evaluate("window.__noRemove = true; Lumen.ui.openAppMenu(Lumen.S.rows[0].items[0])"); await pg.wait_for_timeout(300)
        for _ in range(idx): await pg.keyboard.press('ArrowDown')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(800)
        toast = await pg.evaluate("(document.getElementById('toast') || {}).textContent || ''")
        check("webOS lehnt ab: verständliche Meldung", 'nicht deinstallieren' in toast, toast)
        # Startseite von webOS
        await pg.evaluate("Lumen.ui.openSettings('general')"); await pg.wait_for_timeout(600)
        txt = await pg.evaluate("[...document.querySelectorAll('.set-row, .set-note, .set-head')].map(n => n.textContent.trim()).join(' | ')")
        check("Allgemein → System: Schalter und Erklärung", 'Lumen als Startseite von webOS' in txt and 'nicht mehr im Hintergrund' in txt, txt[-500:])
        notes = "[...document.querySelectorAll('.set-note')].map(n => n.textContent.trim()).join(' | ')"
        # altes tvclean (kennt „homeapp“ nicht)
        await pg.evaluate("window.__haMode = 'old'; Lumen.system.home.set(true)"); await pg.wait_for_timeout(500)
        toast = await pg.evaluate("(document.getElementById('toast') || {}).textContent || ''")
        check("altes tvclean: erkannt, Hinweis auf Update 12", await pg.evaluate("Lumen.system.home.state()") == 'notvclean' and 'Update 12' in toast and 'Update 12' in await pg.evaluate(notes), toast)
        # webOS nimmt die Einstellung an, liefert sie aber nicht aus → Grund unter dem Schalter
        await pg.evaluate("window.__haMode = 'ignore'; Lumen.system.home.set(true)"); await pg.wait_for_timeout(500)
        toast = await pg.evaluate("(document.getElementById('toast') || {}).textContent || ''")
        nt = await pg.evaluate(notes)
        check("Fehler: Meldung verweist auf den Grund, Zustand aus", await pg.evaluate("Lumen.system.home.state()") == 'off' and 'Grund steht unter dem Schalter' in toast, (toast,))
        check("Fehler: genauer Grund steht unter dem Schalter", 'Letzter Fehler: eingetragen, aber webOS meldet weiterhin' in nt, nt[-400:])
        await pg.evaluate("Lumen.system.home.load(true)"); await pg.wait_for_timeout(400)
        check("Fehler bleibt nach erneutem Prüfen sichtbar (error= aus dem Status)", 'Letzter Fehler: eingetragen' in await pg.evaluate(notes))
        await pg.evaluate("window.__haMode = 'unsupported'; Lumen.system.home.set(true)"); await pg.wait_for_timeout(500)
        check("nicht möglich: mit Grund", await pg.evaluate("Lumen.system.home.state()") == 'unsupported' and 'kennt keine Startseite' in await pg.evaluate(notes))
        # alte Einrichtung (Update 10/11: LG-Startseite verdrängt) → Schalter steht auf an, Hinweis zum Umstellen
        await pg.evaluate("window.__haMode = 'ok'; window.__haErr = ''; window.__homeapp = 'replaced'; Lumen.system.home.load(true)"); await pg.wait_for_timeout(400)
        nt = await pg.evaluate(notes)
        on_sw = await pg.evaluate("[...document.querySelectorAll('.set-row')].filter(r => r.textContent.indexOf('Startseite von webOS') >= 0).some(r => !!r.querySelector('.switch.on'))")
        check("verdrängt: Hinweis, dass einmal aus/an umstellt", 'alten Art' in nt and 'kurz' in nt, nt[-300:])
        check("verdrängt: Schalter steht auf an", await pg.evaluate("(function(){var st=Lumen.system.home.state();return st==='on'||st==='replaced';})()") and on_sw, on_sw)
        await pg.evaluate("window.__homeapp = 'off'")
        await pg.evaluate("Lumen.system.home.set(true)"); await pg.wait_for_timeout(500)
        st1 = await pg.evaluate("Lumen.system.home.state()")
        nt = await pg.evaluate(notes)
        check("an: kein alter Fehler mehr, „direkt bei webOS nachgeprüft“", 'Letzter Fehler' not in nt and 'Direkt bei webOS nachgeprüft' in nt, nt[-300:])
        check("an: erklärt, dass die LG-Startseite bereit bleibt", 'LG-Startseite bleibt daneben bereit' in nt, nt[-400:])
        ex = await pg.evaluate("window.__execs.filter(c => c.indexOf('homeapp on') >= 0)")
        toast = await pg.evaluate("(document.getElementById('toast') || {}).textContent || ''")
        check("einschalten: tvclean homeapp on, Zustand an, Meldung", st1 == 'on' and ex and 'tvclean.sh homeapp on' in ex[0] and 'nicht mehr im Hintergrund' in toast, (st1, ex[:1], toast))
        await pg.evaluate("Lumen.system.home.set(false)"); await pg.wait_for_timeout(500)
        st2 = await pg.evaluate("Lumen.system.home.state()")
        check("ausschalten: LG-Startseite zurück", st2 == 'off', st2)
        check("keine Seitenfehler (1s)", not errs, errs)
        await ctx.close()

        # Beim Hochfahren vorgeladen (unsichtbar): Start-Animation erst beim ersten Zeigen
        ctx, pg, reqs, errs = await new_page({}, None, boot_id='"boot-V"', extra="window.__hidden = true;")
        await pg.wait_for_timeout(1500)
        s1 = await st(pg)
        check("vorgeladen: keine Animation im Unsichtbaren", not s1['bootPlay'], s1)
        await pg.evaluate("window.__hidden = false; document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(400)
        s2 = await st(pg)
        check("… beim ersten Zeigen startet sie", s2['boot'] and s2['bootPlay'], s2)
        await pg.wait_for_timeout(1600)
        s3 = await st(pg)
        txt = await pg.evaluate("Lumen.timing.describe()")
        check("… danach bedienbar, als vorgeladen erkannt", (not s3['boot']) and s3['mode'] == 'home' and 'vorgeladen' in txt, (s3, txt))
        await ctx.close()

        # ---------- 2. Home / Source / Standby: nichts wird ausgeblendet oder neu aufgebaut ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "power"}}, boot_id='"boot-C"', local={'lumen.bootid': 'boot-C'})
        await pg.wait_for_timeout(1800)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(250); await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(500)
        await pg.evaluate("window.__relaunch({focus:'inputs', key:'source'})"); await pg.wait_for_timeout(150)
        s1 = await st(pg)
        check("Source (Lumen sichtbar): direkt in die Eingänge, ohne Aufbau", s1['row'] == 1 and s1['col'] == 0 and 'building' not in s1['cls'] and s1['mode'] == 'home', s1)
        await pg.keyboard.press("ArrowUp"); await pg.wait_for_timeout(200)
        for _ in range(2): await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(250)
        await pg.wait_for_timeout(400)
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(120)
        vis = await pg.evaluate("""(() => { const v = s => getComputedStyle(document.querySelector(s)); return [v('#hero').visibility, v('#art').visibility, v('#rows').visibility, v('#bg').opacity]; })()""")
        check("im Hintergrund bleibt alles stehen (kein Ausblenden)", vis == ['visible', 'visible', 'visible', '1'], vis)
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'apps'})"); await pg.wait_for_timeout(200)
        s1 = await st(pg)
        check("Home aus einer App: Auswahl bleibt, kein Aufbau, kein Logo", s1['row'] == 0 and s1['col'] == 2 and 'building' not in s1['cls'] and not s1['boot'], s1)
        act = await pg.evaluate("window.__activated")
        check("in den Vordergrund geholt (activate)", act >= 1, act)
        await pg.evaluate("window.__relaunch({focus:'apps'})"); await pg.wait_for_timeout(150)
        s1 = await st(pg)
        check("Home in Lumen selbst: zur ersten App", s1['row'] == 0 and s1['col'] == 0, s1)
        await pg.evaluate("Lumen.prefs.homeFocus = 'first'; window.__setHidden(true)"); await pg.wait_for_timeout(60)
        await pg.keyboard.press("ArrowRight")
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'apps'})"); await pg.wait_for_timeout(150)
        s1 = await st(pg)
        check("Einstellung „Erste App“: Home springt nach vorn", s1['col'] == 0 and s1['row'] == 0, s1)
        await pg.evaluate("Lumen.prefs.homeFocus = 'last'; Lumen.prefs.anim.build = 'soft'; window.__setHidden(true)"); await pg.wait_for_timeout(60)
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'apps'})"); await pg.wait_for_timeout(120)
        s1 = await st(pg)
        check("Rückkehr „Sanft“ wählbar", 'build-soft' in s1['cls'], s1)
        await pg.evaluate("Lumen.prefs.anim.build = 'none'"); await pg.wait_for_timeout(1600)
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(50)
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'inputs', key:'source'})"); await pg.wait_for_timeout(150)
        s1 = await st(pg)
        check("Source aus einer App: Hauptmenü mit Eingängen", s1['row'] == 1 and not s1['boot'], s1)
        await pg.evaluate("Lumen.prefs.sourceFocus = 'apps'; window.__setHidden(true)"); await pg.wait_for_timeout(50)
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'inputs', key:'source'})"); await pg.wait_for_timeout(150)
        s1 = await st(pg)
        check("Source-Taste = Apps auswählen", s1['row'] == 0 and s1['col'] == 0, s1)
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(50)
        await pg.evaluate("window.__sleepMs = 300000; window.__hidden = false; window.__relaunch({focus:'apps'})"); await pg.wait_for_timeout(250)
        s1 = await st(pg)
        check("nach dem Einschalten aus dem Standby: Start-Animation", s1['boot'] and s1['bootPlay'], s1)
        await pg.wait_for_timeout(BOOT_TOTAL)
        tm = await pg.evaluate("Lumen.timing.list()[0] || null")
        check("Einschalten (Rückkehr per Home) gemessen", tm and tm['kind'] == 'wake' and tm['total'] < 2500, tm)
        # frisches Bildschirmfoto der gerade gewählten App → weich überblenden
        os.makedirs(APPDIR + '/cache/shots', exist_ok=True)
        subprocess.run(['cp', os.path.join(HERE, 'fixtures', 'demo-a.jpg'), APPDIR + '/cache/shots/youtube.leanback.v4.jpg'])
        subprocess.run(['cp', os.path.join(HERE, 'fixtures', 'demo-b.jpg'), APPDIR + '/cache/shots/youtube2.jpg'])
        await pg.evaluate("Lumen.home.goFirst(0)"); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(50)
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'apps', shot:'youtube.leanback.v4', t:'1731600000'})"); await pg.wait_for_timeout(700)
        src = await pg.evaluate("[...document.querySelectorAll('#art .art-shot')].map(i => i.getAttribute('src'))")
        check("go-home-Bild sofort in der Karte", any('t=1731600000' in x for x in src), src)
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(50)
        await pg.evaluate("window.__hidden = false; window.__relaunch({focus:'apps', shot:'youtube.leanback.v4', t:'1731600999'})"); await pg.wait_for_timeout(250)
        xf = await pg.evaluate("({imgs: [...document.querySelectorAll('#art .art-shot')].map(i => i.className + '|' + i.getAttribute('src')), swap: document.getElementById('art').className})")
        check("neues Bild derselben App blendet über (kein Einfliegen)", any('xf' in x and '1731600999' in x for x in xf['imgs']), xf)
        await pg.wait_for_timeout(900)
        n = await pg.evaluate("document.querySelectorAll('#art .art-shot').length")
        check("nach dem Überblenden nur noch ein Bild", n == 1, n)
        vis = await pg.evaluate("({paused: document.body.classList.contains('paused'), op: getComputedStyle(document.querySelector('.art-card')).opacity})")
        check("nach der Rückkehr laufen Animationen wieder, Karte sichtbar", not vis['paused'] and vis['op'] == '1', vis)
        badge = await pg.evaluate("document.querySelector('#art .art-badge')")
        check("keine Zusatztexte mehr in der Karte", badge is None, badge)
        await pg.screenshot(path=os.path.join(OUT, 't-shot-card.png'), clip={'x': 1150, 'y': 120, 'width': 740, 'height': 470})
        subprocess.run(['rm', '-rf', APPDIR + '/cache'])
        check("keine Seitenfehler (2)", not errs, errs)
        await ctx.close()

        # ---------- 3. Vorschaubilder und Inhalt pro App ----------
        listing = json.dumps("shots/netflix.jpg 1731500000\nshots/netflix.pin 1731500001\nshots/amazon.jpg 1731400000\npreviews/amazon.png 1731600000\n"
                             "@@tiles\n{\"amazon\":{\"content\":\"shot\"},\"netflix\":{\"tag\":\"Serienabend\"}}\nend")
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}}, listing=listing)
        await pg.wait_for_timeout(1600)
        pv = await pg.evaluate("Lumen.S.previews")
        check("Bestand gelesen: Bildschirmfoto, festgehalten, eigenes Bild", pv['netflix'].get('pinned') and pv['netflix']['shot'] and pv['amazon']['custom']['src'].startswith('cache/previews/amazon.png'), pv)
        tl = await pg.evaluate("Lumen.S.tiles")
        check("Einstellungen pro App gelesen (tiles.json)", tl == {"amazon": {"content": "shot"}, "netflix": {"tag": "Serienabend"}}, tl)
        k = await pg.evaluate("Lumen.preview.keyFor(Lumen.S.rows[0].items.find(a => a.id === 'amazon'))")
        check("„Letzter Bildschirm“ zeigt das Foto, obwohl ein eigenes Bild da ist", 'cache/shots/amazon.jpg' in k, k)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(600)
        s1 = await st(pg)
        check("eigene Eigenschaft unter dem Titel", s1['title'] == 'Netflix' and s1['tag'] == 'Serienabend', s1)
        mk = [c for c in await pg.evaluate("window.__execs") if 'stat -c %Y' in c]
        check("Spiegeln aus dem dauerhaften Ordner, tiles.json mitgelesen", mk and 'cp -f' in mk[0] and 'tiles.json' in mk[0], mk[:1])
        # Kontextmenü: Netflix lange drücken
        await pg.keyboard.down("Enter"); await pg.wait_for_timeout(750); await pg.keyboard.up("Enter"); await pg.wait_for_timeout(300)
        labels = await pg.evaluate("[...document.querySelectorAll('#sheet .sheet-btn')].map(n => n.firstChild.textContent)")
        check("Kontextmenü: Inhalt der Karte, Foto freigeben/löschen", 'Inhalt der Karte' in labels and 'Bildschirmfoto freigeben' in labels and 'Bildschirmfoto löschen' in labels, labels)
        idx = labels.index('Inhalt der Karte')
        for _ in range(idx): await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(40)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        items = await pg.evaluate("[...document.querySelectorAll('.pop-item span')].map(n=>n.textContent)")
        check("Auswahl: Automatisch / Eigenes Bild / Letzter Bildschirm / App-Symbol", items == ['Automatisch', 'Eigenes Bild', 'Letzter Bildschirm', 'App-Symbol'], items)
        for _ in range(3): await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(40)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(500)
        w = [c for c in await pg.evaluate("window.__execs") if 'tiles.json.tmp' in c]
        check("App-Symbol gewählt → tiles.json geschrieben", w and '"content":"logo"' in w[-1] and '"tag":"Serienabend"' in w[-1], w[-1:] if w else w)
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(700)
        face = await pg.evaluate("({shot: !!document.querySelector('#art .art-shot'), icon: !!document.querySelector('#art .art-icon, #art .art-letter')})")
        check("Karte zeigt jetzt das App-Symbol", not face['shot'] and face['icon'], face)
        auto = [c for c in await pg.evaluate("window.__execs") if 'autoshot.on' in c]
        check("Schalter für go-home gesetzt (autoshot.on)", auto and 'touch' in auto[0], auto)
        check("Eingänge für die Leiste geteilt (inputs.json)", any('inputs.json' in c for c in await pg.evaluate("window.__execs")))
        check("keine Seitenfehler (3)", not errs, errs)
        await ctx.close()

        # ---------- 4. Einstellungen: Kategorien, Dropdown, Regler, Leiste ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}}, extra="window.__barInstalled = true;")
        await pg.wait_for_timeout(1500)
        await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(150)
        for _ in range(8): await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(50)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(500)
        u = await pg.evaluate("Lumen.ui.state()")
        check("Anpassen öffnet die Einstellungen (Allgemein, links)", u['open'] and u['cat'] == 'general' and u['area'] == 'side', u)
        cats = await pg.evaluate("[...document.querySelectorAll('.set-cat span')].map(n => n.textContent)")
        check("8 Kategorien", cats == ['Allgemein', 'Darstellung', 'Animationen', 'Vorschau', 'Apps', 'Eingänge', 'Licht (WLED)', 'Web-Backend'], cats)
        # Source-Taste → Leiste
        await pg.keyboard.press("ArrowRight"); await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(100)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        items = await pg.evaluate("[...document.querySelectorAll('.pop-item span')].map(n=>n.textContent)")
        check("Source-Taste: Lumen · Eingänge / Lumen · Apps / Leiste", items == ['Lumen · Eingänge', 'Lumen · Apps', 'Leiste über dem Bild (Test)'], items)
        await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(700)
        ex = await pg.evaluate("window.__execs")
        t = await pg.evaluate("document.getElementById('toast').textContent")
        check("Leiste eingeschaltet: leiste.on gesetzt, Installation geprüft", any('touch' in c and 'leiste.on' in c for c in ex) and any('getAppInfo' in c for c in ex) and 'Leiste' in t, [t])
        await pg.keyboard.press("ArrowLeft"); await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(150)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(100)
        await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(150)
        lab = await pg.evaluate("document.querySelector('.set-row.is-focused .set-label').textContent")
        check("Animationen: Regler „App-Reihe“ erreichbar", lab == 'App-Reihe', lab)
        tk0 = await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--tk').trim()")
        await pg.keyboard.press("ArrowLeft"); await pg.wait_for_timeout(80); await pg.keyboard.press("ArrowLeft"); await pg.wait_for_timeout(500)
        r = await pg.evaluate("({v: Lumen.prefs.anim.tileSpeed, tk: getComputedStyle(document.documentElement).getPropertyValue('--tk').trim(), area: Lumen.ui.state().area, txt: document.querySelector('.set-row.is-focused .set-val').textContent, saved: JSON.parse(localStorage.getItem('lumen.prefs.v1')).anim.tileSpeed})")
        check("Links verlangsamt (80 → 60 %), Zeitfaktor steigt, bleibt in der Liste", tk0 == '1.25' and r['v'] == 60 and r['tk'] == '1.667' and r['area'] == 'main' and r['txt'] == '60 %' and r['saved'] == 60, [tk0, r])
        dur = await pg.evaluate("getComputedStyle(document.querySelector('.track')).transitionDuration")
        check("App-Reihe läuft jetzt langsamer (Übergang ≈ 633 ms)", abs(float(dur.replace('s', '')) - 0.633) < 0.01, dur)
        await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(80)
        for _ in range(6): await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(40)
        await pg.wait_for_timeout(450)
        r = await pg.evaluate("({v: Lumen.prefs.anim.cardSpeed, ck: getComputedStyle(document.documentElement).getPropertyValue('--ck').trim()})")
        check("Regler „Vorschaukarte“ bis 140 %", r == {'v': 140, 'ck': '0.714'}, r)
        # Hauptschalter aus
        await pg.keyboard.press("ArrowUp"); await pg.keyboard.press("ArrowUp"); await pg.wait_for_timeout(100)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(450)
        a = await pg.evaluate("({on: Lumen.prefs.anim.on, cls: document.body.className, swap: document.body.dataset.swap, rows: document.querySelectorAll('.set-row').length})")
        check("Hauptschalter aus: alles aus, Unteroptionen versteckt", (not a['on']) and 'anim' not in a['cls'].split() and a['swap'] == 'off' and a['rows'] == 1, a)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(450)
        labels = await pg.evaluate("[...document.querySelectorAll('.set-row .set-label')].map(n=>n.textContent)")
        for _ in range(labels.index('Vorschau-Wechsel')): await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(30)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(250)
        items = await pg.evaluate("[...document.querySelectorAll('.pop-item span')].map(n=>n.textContent)")
        check("Vorschau-Wechsel mit „Aufsteigen“", 'Aufsteigen' in items and items[0] == 'Einfliegen & Drehen', items)
        await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(250)
        check("Aufsteigen gewählt", await pg.evaluate("Lumen.prefs.anim.swap === 'rise' && document.body.dataset.swap === 'rise'"))
        await pg.keyboard.press("Escape"); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
        u = await pg.evaluate("({ui: Lumen.ui.state(), mode: Lumen.S.mode})")
        check("Zurück, Zurück → geschlossen", (not u['ui']['open']) and u['mode'] == 'home', u)
        check("keine Seitenfehler (4)", not errs, errs)
        await ctx.close()

        # Leiste-Erkennung: nur in der App-Liste (unsichtbar), nur im Ordner, gar nicht
        async def bar_case(extra):
            c, pg2, _, e2 = await new_page({}, {"anim": {"boot": "off"}}, extra=extra)
            await pg2.wait_for_timeout(1400)
            await pg2.evaluate("Lumen.prefs.sourceFocus = 'bar'; Lumen.bar.sync(true)"); await pg2.wait_for_timeout(700)
            r = await pg2.evaluate("({t: document.getElementById('toast').textContent, on: window.__execs.some(c => c.indexOf('touch') >= 0 && c.indexOf('leiste.on') >= 0), tiles: Lumen.S.rows[0].items.map(a => a.id)})")
            await c.close()
            return r, e2
        r, e2 = await bar_case("window.__apps.push({id:'de.lumenhome.leiste', title:'Lumen Leiste', visible:false, folderPath:'/x', icon:'icon.png'});")
        check("Leiste erkannt über die App-Liste (unsichtbare App), keine Kachel", 'Leiste über dem laufenden Bild' in r['t'] and 'de.lumenhome.leiste' not in r['tiles'] and not e2, r)
        r, e2 = await bar_case("""(function(){ var o = window.PalmServiceBridge.prototype.call;
            window.PalmServiceBridge.prototype.call = function(uri, payload) {
              if (uri.indexOf('hbchannel.service/exec') >= 0 && payload.indexOf('dir:$d') >= 0) { var self = this; window.__execs.push(JSON.parse(payload).command);
                setTimeout(function(){ self.onservicecallback(JSON.stringify({returnValue: true, stdoutString: 'dir:/media/developer/apps/usr/palm/applications'})); }, 10); return; }
              return o.apply(this, arguments); }; })();""")
        check("Leiste erkannt über den Installationsordner", 'Leiste über dem laufenden Bild' in r['t'] and not e2, r)
        r, e2 = await bar_case("")
        check("Leiste fehlt: klarer Hinweis, Einstellung trotzdem aktiv (leiste.on)", 'nicht gefunden' in r['t'] and 'gespeichert' in r['t'] and r['on'] and not e2, r)

        # Darstellung: Hintergrund-Design + Zitate (Mono gibt es nicht mehr)
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}})
        await pg.wait_for_timeout(1400)
        await pg.evaluate("Lumen.ui.openSettings('look')"); await pg.wait_for_timeout(300)
        # Zeilen: Darstellung · Hintergrund · Eigenes Bild hochladen · Web-Backend einschalten · Begrüßung
        await pg.keyboard.press("ArrowRight"); await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(400)
        for _ in range(3): await pg.keyboard.press("ArrowDown")
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        await pg.keyboard.press("ArrowDown"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(2200)
        g = await pg.evaluate("({theme: document.body.dataset.theme, bg: document.body.dataset.bg, layer: document.getElementById('bg-image').className, pref: Lumen.prefs.bg, mode: Lumen.prefs.greet, text: document.getElementById('greet').textContent, quote: document.getElementById('greet').classList.contains('quote'), ui: window.__execs.filter(c => c.indexOf('ui.json') >= 0 && c.indexOf('printf') >= 0).pop() || ''})")
        check("Hintergrund „Polarlicht“ + Meme-Zitate", g['theme'] == 'glas' and g['bg'] == 'design' and g['layer'] == 'bgd-aurora' and g['pref'] == 'design:aurora' and g['mode'] == 'quotes' and g['quote'] and g['text'].startswith('„'), g)
        check("Auswahl landet in ui.json fürs Web-Backend", '"bg":"design:aurora"' in g['ui'], g['ui'])
        sel = await pg.evaluate("Lumen.bg.options().map(o => o[1])")
        check("Hintergrund-Auswahl: App-Farbe + 6 Designs + 3 eingebaute Bilder", sel == ['App-Farbe', 'Polarlicht', 'Tiefsee', 'Abendrot', 'Nebel', 'Graphit', 'Mitternacht', 'Bild: Gipfel', 'Bild: Abendsonne', 'Bild: Sternennacht'], sel)
        img = await pg.evaluate("getComputedStyle(document.getElementById('bg-image')).backgroundImage")
        amb = await pg.evaluate("[...document.querySelectorAll('.amb')].map(n => getComputedStyle(n).visibility).join()")
        check("Design ist sichtbar gezeichnet (Verlauf), App-Licht aus", 'gradient' in img and amb and set(amb.split(',')) == {'hidden'}, [img[:80], amb])
        check("keine Mono-Datei mehr geladen", not await pg.evaluate("[...document.styleSheets].some(s => /mono\\.css/.test(s.href || ''))"))
        await ctx.close()

        # eigenes Bild aus dem Web-Backend (über ui.json gewählt) + alte Mono-Einstellung → Glas
        LIST = "backgrounds/Urlaub.jpg 1700000000\nbackgrounds/Berge.png 1700000500\n@@tiles\n{}\n@@ui\n" + json.dumps({"bg": "image:Urlaub.jpg", "stamp": 9999999999999}) + "\nend"
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "theme": "mono", "pv": 15}, listing=json.dumps(LIST))
        await pg.wait_for_timeout(1800)
        g = await pg.evaluate("({theme: document.body.dataset.theme, saved: Lumen.prefs.theme, bg: document.body.dataset.bg, img: document.getElementById('bg-image').style.backgroundImage, opts: Lumen.bg.options().map(o => o[1]), cur: Lumen.bg.current()})")
        check("alte Mono-Einstellung wird zu Glas", g['theme'] == 'glas' and g['saved'] == 'glas', g)
        check("Bild aus dem Web-Backend als Hintergrund", g['bg'] == 'image' and 'cache/backgrounds/Urlaub.jpg' in g['img'] and g['cur'] == 'image:Urlaub.jpg', g)
        check("eigene Bilder in der Auswahl (neueste zuerst)", g['opts'][-2:] == ['Bild: Berge', 'Bild: Urlaub'], g['opts'])
        check("keine Seitenfehler (4b)", not errs, errs)
        await ctx.close()

        # ---------- 5. WLED: Spot atmet + funkelt, Zonen, Wiederherstellen ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "wled": {"speed": "fast", "ip": "192.168.178.60"}}, wled='ok')
        await pg.wait_for_timeout(2200)
        posts = [r for r in reqs if r[0] == 'POST']
        gets = [r for r in reqs if r[0] == 'GET']
        check("vor der ersten Änderung: Zustand gelesen (/json)", gets and gets[0][1].endswith('/json'), gets[:2])
        body = json.loads(posts[0][2]) if posts else {}
        segs = [s for s in body.get('seg', []) if 'start' in s]
        check("Zonen als Segmente angelegt (fein: 12)", len(segs) == 12 and segs[0]['start'] == 0 and segs[-1]['stop'] == 120, [len(segs)])
        plan = await pg.evaluate("Lumen.wled.plan(Lumen.prefs.wled).map(s => s.zone)")
        spot = [i for i, s in enumerate(segs) if s['fx'] == 20]
        rest = [i for i, s in enumerate(segs) if s['fx'] == 0]
        check("Standard „Spot“: rechts oben funkelt (Sparkle), Rest ruhig", spot and all(plan[i] in ('t', 'r') for i in spot) and len(spot) + len(rest) == 12, [(plan[i], segs[i]['fx']) for i in range(12)])
        sp = max((segs[i] for i in spot), key=lambda x: sum(x['col'][1]))
        check("Funkeln heller als die Grundfarbe, hellste Spot-Zone kräftig", all(sum(segs[i]['col'][0]) > sum(segs[i]['col'][1]) for i in spot) and max(sp['col'][1]) >= 240, [segs[i]['col'] for i in spot])
        await pg.wait_for_timeout(4300)
        br = [json.loads(r[2]) for r in reqs if r[0] == 'POST' and '"bri"' in (r[2] or '') and '"tt":16' in (r[2] or '')]
        bris = [tuple((s['id'], s['bri']) for s in x['seg']) for x in br]
        ids = sorted(set(s[0] for x in bris for s in x))
        check("Atmen: Helligkeit der Spot-Zonen gleitet auf und ab (tt = Halbperiode)", len(br) >= 2 and ids == spot and {s[1] for x in bris for s in x} == {150, 255}, bris[:3])
        n0 = len([r for r in reqs if r[0] == 'POST'])
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(600)
        last = json.loads([r for r in reqs if r[0] == 'POST'][-1][2])
        orig = [s for s in last['seg'] if s.get('id') == 0 and 'start' in s]
        check("beim Verlassen: Original-Segment zurück", orig and orig[0]['stop'] == 120 and orig[0]['fx'] == 9 and last.get('bri') == 140, last)
        await pg.wait_for_timeout(2500)
        later = [r for r in reqs if r[0] == 'POST'][n0 + 1:]
        check("im Hintergrund atmet nichts weiter", not later, later[:2])
        await pg.evaluate("window.__hidden = false; Lumen.prefs.wled.effect = 'combo'; window.__relaunch({focus:'apps'})"); await pg.wait_for_timeout(1600)
        b3 = json.loads([r for r in reqs if r[0] == 'POST' and '"start"' in (r[2] or '')][-1][2])
        fxs = sorted(set(s['fx'] for s in b3['seg'] if 'fx' in s))
        check("Atmen + Funkeln: Breathe (2) vorn, Twinkle (17) dahinter", fxs == [2, 17], fxs)
        check("bei „Atmen + Funkeln“ kein zusätzliches Helligkeits-Atmen", await pg.evaluate("Lumen.wled.breathing() === null"))
        await pg.evaluate("Lumen.prefs.wled.layout = 'single'; Lumen.prefs.wled.effect = 'spot'; Lumen.wled.refresh()"); await pg.wait_for_timeout(1500)
        b4 = json.loads([r for r in reqs if r[0] == 'POST' and '"fx"' in (r[2] or '')][-1][2])
        check("„Eine Farbe“ + Spot: ganzer Streifen funkelt und atmet", isinstance(b4.get('seg'), dict) and b4['seg']['fx'] == 20 and await pg.evaluate("Lumen.wled.breathing() === 'all'"), b4)
        await pg.evaluate("Lumen.prefs.wled.layout = 'zones'; Lumen.prefs.wled.fine = false; Lumen.wled.zoneTest()"); await pg.wait_for_timeout(500)
        b5 = json.loads([r for r in reqs if r[0] == 'POST'][-1][2])
        cols = [tuple(s['col'][0]) for s in b5['seg'] if 'start' in s]
        check("Zonentest: 5 Zonen in 5 Farben, Atmen pausiert", len(cols) == 5 and len(set(cols)) == 5 and await pg.evaluate("Lumen.wled.breathing() === null"), cols)
        check("keine Seitenfehler (5)", not errs, errs)
        await ctx.close()

        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "wled": {"ip": "192.168.178.60"}}, wled='down')
        await pg.wait_for_timeout(1500)
        await pg.evaluate("Lumen.wled.test()"); await pg.wait_for_timeout(600)
        t = await pg.evaluate("document.getElementById('toast').textContent")
        check("WLED nicht erreichbar wird gemeldet", 'nicht erreichbar' in t, t)
        check("keine Seitenfehler (6)", not errs, errs)
        await ctx.close()

        # ---------- 6. Magic Remote ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}})
        await pg.wait_for_timeout(1500)
        g0 = await pg.evaluate("(() => { const r = document.querySelectorAll('#row-apps .tile')[2].getBoundingClientRect(); return [r.left + r.width/2, r.top + 40]; })()")
        await pg.mouse.move(g0[0] + 100, g0[1] - 20); await pg.wait_for_timeout(120)
        await pg.mouse.move(g0[0] + 110, g0[1] - 25); await pg.wait_for_timeout(200)
        rot = await pg.evaluate("[...document.querySelectorAll('#row-apps .tile-mag')].map(m => m.style.transform)")
        check("Kacheln nahe am Zeiger drehen sich zu ihm, ferne nicht", rot[2] != '' and rot[0] == '', rot)
        await pg.keyboard.press("ArrowLeft"); await pg.wait_for_timeout(2700)
        rot = await pg.evaluate("[...document.querySelectorAll('#row-apps .tile-mag')].map(m => m.style.transform)")
        check("nach kurzer Ruhe wieder gerade", all(r == '' for r in rot), rot)
        await ctx.close()

        # ---------- 7. Web-Backend (echter Server) ----------
        tmp = '/tmp/lb15'
        subprocess.run(['rm', '-rf', tmp]); os.makedirs(tmp + '/app'); os.makedirs(tmp + '/data')
        subprocess.run(['cp', '-r', APPDIR + '/backend', APPDIR + '/appinfo.json', APPDIR + '/img', tmp + '/app/'])
        srv = subprocess.Popen(['node', 'server.js', '8484', tmp + '/data'], cwd=tmp + '/app/backend', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.8)
        try:
            ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "backend": {"on": True}}, extra="window.LUMEN_FORCE_BACKEND = true;")
            await pg.wait_for_timeout(1300)
            started = [c for c in await pg.evaluate("window.__execs") if 'server.js' in c]
            check("Backend wird gestartet (Node, eigener Prozess)", started and 'setsid' in started[0] and '8484' in started[0], started[:1])
            await pg.evaluate("Lumen.ui.openSettings('web')"); await pg.wait_for_timeout(1500)
            vals = await pg.evaluate("[...document.querySelectorAll('.set-row')].map(n => n.textContent)")
            check("Einstellungen zeigen Adresse und Status", any('http://' in v and ':8484' in v for v in vals) and any('läuft' in v for v in vals), vals)
            await pg.evaluate("Lumen.ui.closeSettings()")
            # Backend-Seite: Inhalt und Eigenschaft setzen
            r = await pg.evaluate("""fetch('http://127.0.0.1:8484/api/tiles/youtube.leanback.v4', {method: 'PUT', body: JSON.stringify({content: 'logo', tag: 'Clips & Musik'})}).then(r => r.json())""")
            check("Backend speichert Inhalt und Eigenschaft", r.get('ok') and r['tile'] == {'content': 'logo', 'tag': 'Clips & Musik'}, r)
            on_disk = json.load(open(tmp + '/data/tiles.json'))
            check("tiles.json im dauerhaften Ordner", on_disk == {'youtube.leanback.v4': {'content': 'logo', 'tag': 'Clips & Musik'}}, on_disk)
            bad = await pg.evaluate("""fetch('http://127.0.0.1:8484/api/tiles/x', {method: 'PUT', body: JSON.stringify({content: 'blau'})}).then(r => r.status)""")
            bad2 = await pg.evaluate("""fetch('http://127.0.0.1:8484/api/tiles/..%2Fetc', {method: 'PUT', body: '{}'}).then(r => r.status)""")
            check("ungültiger Inhalt / ungültige ID abgelehnt", bad == 400 and bad2 == 400, [bad, bad2])
            # Lumen merkt die Änderung (Änderungszähler) und lädt neu – hier liefert der Bus die neue Datei
            await pg.evaluate("window.__listing = 'end\\n@@tiles\\n' + JSON.stringify({'youtube.leanback.v4': {content: 'logo', tag: 'Clips & Musik'}}) + '\\nend'")
            await pg.evaluate("fetch('http://127.0.0.1:8484/api/tiles/netflix', {method: 'PUT', body: JSON.stringify({content: 'auto'})})")
            await pg.wait_for_timeout(9000)
            s1 = await st(pg)
            check("Lumen übernimmt Änderungen aus dem Backend von selbst", s1['tag'] == 'Clips & Musik', s1)
            B = 'http://127.0.0.1:8484'
            up = await pg.evaluate("""fetch('%s/api/background/Mein%%20Urlaub.jpeg', {method: 'PUT', body: new Uint8Array([0xFF,0xD8,0xFF,0xE0,1,2,3,4,5,6])}).then(r => r.json())""" % B)
            up2 = await pg.evaluate("""fetch('%s/api/background/Mein%%20Urlaub.jpg', {method: 'PUT', body: new Uint8Array([0xFF,0xD8,0xFF,0xE0,9,9,9,9])}).then(r => r.json())""" % B)
            check("Bild hochgeladen (Name bereinigt, Doppel bekommt „2“)", up.get('file') == 'Mein Urlaub.jpg' and up2.get('file') == 'Mein Urlaub 2.jpg', [up, up2])
            check("Bild im dauerhaften Ordner und in Lumens Zwischenspeicher", os.path.exists(tmp + '/data/backgrounds/Mein Urlaub.jpg') and os.path.exists(tmp + '/app/cache/backgrounds/Mein Urlaub.jpg'))
            nope = await pg.evaluate("""fetch('%s/api/background/x.jpg', {method: 'PUT', body: 'kein Bild'}).then(r => r.status)""" % B)
            evil = await pg.evaluate("""fetch('%s/api/background/..%%2F..%%2Fetc.jpg', {method: 'DELETE'}).then(r => r.status)""" % B)
            check("kein Bild / böser Name abgelehnt", nope == 415 and evil == 400, [nope, evil])
            ls_ = await pg.evaluate("fetch('%s/api/backgrounds').then(r => r.json())" % B)
            check("Liste der eigenen Hintergründe", sorted(x['file'] for x in ls_['backgrounds']) == ['Mein Urlaub 2.jpg', 'Mein Urlaub.jpg'], ls_)
            r1 = await pg.evaluate("""fetch('%s/api/ui', {method: 'PUT', body: JSON.stringify({bg: 'image:Mein Urlaub.jpg'})}).then(r => r.json())""" % B)
            r2 = await pg.evaluate("""fetch('%s/api/ui', {method: 'PUT', body: JSON.stringify({bg: 'image:../x.jpg'})}).then(r => r.status)""" % B)
            ui = json.load(open(tmp + '/data/ui.json'))
            check("Auswahl im Backend → ui.json mit Zeitstempel", r1.get('ok') and ui['bg'] == 'image:Mein Urlaub.jpg' and ui['stamp'] > 0 and r2 == 400, [r1, ui, r2])
            med = await pg.evaluate("fetch('%s/media/backgrounds/Mein%%20Urlaub.jpg').then(r => r.status + ' ' + r.headers.get('content-type'))" % B)
            check("Bild lässt sich in der Backend-Seite anzeigen", med == '200 image/jpeg', med)
            await pg.evaluate("fetch('%s/api/background/Mein%%20Urlaub.jpg', {method: 'DELETE'})" % B)
            ui = json.load(open(tmp + '/data/ui.json'))
            check("aktives Bild gelöscht → zurück auf App-Farbe", ui['bg'] == 'accent' and not os.path.exists(tmp + '/data/backgrounds/Mein Urlaub.jpg'), ui)
            page_html = await pg.evaluate("fetch('http://127.0.0.1:8484/').then(r => r.text())")
            check("Backend-Seite hat den Bereich Hintergrund mit Upload und Designs", 'id="bgs"' in page_html and 'id="bgup"' in page_html and page_html.count('bgd-') >= 6)
            check("Backend-Seite hat Inhalt der Kachel und Eigenschaft", 'Inhalt der Kachel' in page_html and 'Eigenschaft' in page_html)
            # Eigene Logos (Galerie) und eingebaute Hintergründe
            png = await pg.evaluate("""(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 20; const x = c.getContext('2d');
                x.fillStyle = '#e50914'; x.fillRect(0, 0, 60, 20);
                return new Promise(r => c.toBlob(b => b.arrayBuffer().then(a => r(Array.from(new Uint8Array(a)))), 'image/png')); })()""")
            lg = await pg.evaluate("""(bytes) => fetch('%s/api/logo/netflix', {method: 'PUT', body: new Uint8Array(bytes)}).then(r => r.json())""" % B, png)
            check("Logo hochgeladen (dauerhaft + Lumens Zwischenspeicher)", lg.get('ok') and os.path.exists(tmp + '/data/logos/netflix.png') and os.path.exists(tmp + '/app/cache/logos/netflix.png'), lg)
            lgbad = await pg.evaluate("""fetch('%s/api/logo/netflix', {method: 'PUT', body: new Uint8Array([0xFF,0xD8,0xFF,0xE0,1,2])}).then(r => r.status)""" % B)
            lgevil = await pg.evaluate("""fetch('%s/api/logo/..%%2Fx', {method: 'PUT', body: new Uint8Array([1])}).then(r => r.status)""" % B)
            check("Logo: nur PNG, böse ID abgelehnt", lgbad == 415 and lgevil == 400, [lgbad, lgevil])
            stt = await pg.evaluate("fetch('%s/api/status').then(r => r.json())" % B)
            nm = [m for m in stt['media'] if m['id'] == 'netflix']
            check("Status meldet das Logo und die eingebauten Hintergründe", nm and nm[0].get('logo') and [w['id'] for w in stt.get('walls', [])] == ['abend', 'gipfel', 'nacht'], [nm, stt.get('walls')])
            lt = await pg.evaluate("""fetch('%s/api/tiles/netflix', {method: 'PUT', body: JSON.stringify({logo: 'icon'})}).then(r => r.json())""" % B)
            ltbad = await pg.evaluate("""fetch('%s/api/tiles/netflix', {method: 'PUT', body: JSON.stringify({logo: 'bunt'})}).then(r => r.status)""" % B)
            check("Logo-Art pro App (weiß/farbig) in tiles.json", lt.get('ok') and lt['tile'].get('logo') == 'icon' and ltbad == 400, [lt, ltbad])
            wl = await pg.evaluate("""fetch('%s/api/ui', {method: 'PUT', body: JSON.stringify({bg: 'wall:gipfel'})}).then(r => r.status)""" % B)
            wlbad = await pg.evaluate("""fetch('%s/api/ui', {method: 'PUT', body: JSON.stringify({bg: 'wall:mond'})}).then(r => r.status)""" % B)
            wimg = await pg.evaluate("fetch('%s/media/walls/gipfel.jpg').then(r => r.status + ' ' + r.headers.get('content-type'))" % B)
            check("eingebauter Hintergrund wählbar und anzeigbar, unbekannter abgelehnt", wl == 200 and wlbad == 400 and wimg == '200 image/jpeg', [wl, wlbad, wimg])
            ldel = await pg.evaluate("fetch('%s/api/logo/netflix', {method: 'DELETE'}).then(r => r.json())" % B)
            check("Logo entfernen", ldel.get('ok') and not os.path.exists(tmp + '/data/logos/netflix.png') and not os.path.exists(tmp + '/app/cache/logos/netflix.png'), ldel)
            check("Backend-Seite hat Logo-Upload und Logo-Art", 'logoup' in page_html and 'Logo (Galerie)' in page_html and '/media/walls/' in page_html)
            check("keine Seitenfehler (7)", not errs, errs)
            await ctx.close()
        finally:
            srv.terminate()

        # ---------- 8. Layout ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}})
        await pg.wait_for_timeout(1500)
        s1 = await st(pg)
        check("Titel ohne „App“, mit Eigenschaft „Video“", s1['title'] == 'YouTube' and s1['tag'] == 'Video' and not await pg.evaluate("!!document.getElementById('hero-kicker')"), s1)
        cut = []
        for i in range(8):
            await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(560)
            cut.append(await pg.evaluate("""(() => { const vp = document.querySelector('#row-apps .viewport').getBoundingClientRect();
              const vis = [...document.querySelectorAll('#row-apps .tile-face')].map(f => f.getBoundingClientRect()).filter(r => r.right > vp.left + 2 && r.left < vp.right - 2);
              return {n: vis.length, cut: vis.filter(r => r.left < vp.left - 1 || r.right > vp.right + 1).length}; })()"""))
        check("immer 5 ganze Kacheln, nie angeschnitten", all(c['cut'] == 0 for c in cut) and all(c['n'] == 5 for c in cut), cut)
        await pg.wait_for_timeout(700)
        sz = await pg.evaluate("""(() => { const dock = document.querySelector('#row-apps').getBoundingClientRect();
          const f = document.querySelector('#row-apps .tile.is-focused .tile-face').getBoundingClientRect();
          const o = document.querySelector('#row-apps .tile:not(.is-focused) .tile-face').getBoundingClientRect();
          const art = document.getElementById('art').getBoundingClientRect();
          return {fw: Math.round(f.width), ow: Math.round(o.width), top: Math.round(f.top - dock.top), bottom: Math.round(dock.bottom - f.bottom), art: Math.round(art.width) + 'x' + Math.round(art.height)}; })()""")
        check("ausgewählte App größer als die anderen (≥ 14 %)", sz['fw'] >= sz['ow'] * 1.14, sz)
        check("ausgewählte App bleibt im Reiter-Hintergrund (oben/unten Luft)", sz['top'] >= 6 and sz['bottom'] >= 6, sz)
        check("Vorschaukarte etwas größer (640×384)", sz['art'] == '640x384', sz)
        tags = await pg.evaluate("Lumen.S.rows[0].items.map(a => a.title + ':' + Lumen.data.tagFor(a))")
        check("Eigenschaften passen", 'Netflix:Filme & Serien' in tags and 'Spotify:Musik' in tags and 'Media Player:Multimedia' in tags and 'Disney+:Filme & Serien' in tags, tags)
        await pg.evaluate("Lumen.S.rows[0].items[0].title='Ein wirklich sehr langer App-Name'; Lumen.home.goFirst(0)")
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(300); await pg.keyboard.press("ArrowLeft"); await pg.wait_for_timeout(700)
        fit = await pg.evaluate("(() => { const t = document.getElementById('hero-title'); return {sw: t.scrollWidth, cw: t.clientWidth, fs: getComputedStyle(t).fontSize}; })()")
        check("langer Titel wird verkleinert statt abgeschnitten", fit['sw'] <= fit['cw'] + 2 and float(fit['fs'][:-2]) < 152, fit)
        check("keine Seitenfehler (8)", not errs, errs)
        await ctx.close()

        # neuer Fernseher: keine fremden Vorgaben; auch ältere Einstellungen ohne Name/WLED bekommen keine
        ctx, pg, reqs, errs = await new_page({}, None)
        await pg.wait_for_timeout(600)
        m = await pg.evaluate("({n: Lumen.prefs.name, ip: Lumen.prefs.wled.ip})")
        check("neuer Fernseher: kein Name, keine WLED-Adresse vorbelegt", m == {'n': '', 'ip': ''}, m)
        await ctx.close()
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "pv": 15})
        await pg.wait_for_timeout(600)
        m = await pg.evaluate("({n: Lumen.prefs.name, ip: Lumen.prefs.wled.ip})")
        check("bestehende Einstellungen ohne Name/WLED: keine fremden Vorgaben", m == {'n': '', 'ip': ''}, m)
        await ctx.close()

        # ---------- 9. Einstellungen von 1.4 werden übernommen ----------
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"on": True, "build": "structured", "ambient": True, "float": True, "boot": "off"}, "wled": {"effect": "static", "ip": "10.0.0.9"}, "theme": "glas"})
        await pg.wait_for_timeout(800)
        m = await pg.evaluate("({b: Lumen.prefs.anim.build, a: Lumen.prefs.anim.ambient, f: Lumen.prefs.anim.float, e: Lumen.prefs.wled.effect, ip: Lumen.prefs.wled.ip, pv: Lumen.prefs.pv, ts: Lumen.prefs.anim.tileSpeed})")
        check("1.4-Einstellungen: kein Neuaufbau, Spot-Effekt, Rest bleibt", m == {'b': 'none', 'a': False, 'f': False, 'e': 'spot', 'ip': '10.0.0.9', 'pv': 17, 'ts': 80}, m)
        await ctx.close()

        # ---------- 10. Lumen Leiste: Eingänge, laufende Apps, Schließen ----------
        LEISTE = "file://" + os.environ.get("LEISTE_DIR", os.path.join(REPO, "leiste")) + "/index.html"
        INPUTS_J = json.dumps([{"id": "com.webos.app.hdmi1", "n": 1, "title": "PC", "show": True, "glyph": "monitor"},
                               {"id": "com.webos.app.hdmi2", "n": 2, "title": "PlayStation", "show": True, "glyph": "gamepad"},
                               {"id": "com.webos.app.hdmi3", "n": 3, "title": "HDMI 3", "show": False, "glyph": "hdmi"},
                               {"id": "com.webos.app.hdmi4", "n": 4, "title": "HDMI 4", "show": True, "glyph": "hdmi"}])
        APPS_J = json.dumps([{"id": "youtube.leanback.v4", "title": "YouTube", "color": "#e00", "icon": None},
                             {"id": "netflix", "title": "Netflix", "color": "#b00", "icon": None},
                             {"id": "spotify-beehive", "title": "Spotify", "color": "#1db954", "icon": None}])
        def leiste_fake(params, running=None, devices=None, panel=None, fg=None, look=None):
            return FAKE.replace('%PARAMS%', json.dumps(json.dumps(params))).replace('%BOOTID%', '""').replace('%LISTING%', '""') + """
          window.__closed = 0; window.close = function(){ window.__closed++; };
          window.FG_LOG = %FG%;
          (function(){ var orig = window.PalmServiceBridge.prototype.call;
            window.__RUN = %RUN%; var DEVICES = %DEV%, PANEL = %PANEL%;
            window.PalmServiceBridge.prototype.call = function(uri, payload) {
              var self = this, res = null;
              function reply(r){ setTimeout(function(){ self.onservicecallback(JSON.stringify(r)); }, 10); }
              if (uri.indexOf('hbchannel.service/exec') >= 0) {
                var cmd = JSON.parse(payload).command;
                if (cmd.indexOf('inputs.json') >= 0 && cmd.indexOf('apps.json') >= 0) {
                  window.__execs.push(cmd); reply({returnValue: true, stdoutString: %INPUTS% + '\\n@@\\n' + %APPS% + '\\n@@\\n' + (window.FG_LOG != null ? window.FG_LOG + '\\n@@\\n' : '') + 'ok'}); return; }
                if (cmd.indexOf('closeByAppId') >= 0) { window.__execs.push(cmd); reply({returnValue: true, stdoutString: window.CLOSE_OUT || 'closed'}); return; }
                if (%LOOK% != null && cmd.indexOf('look.json') >= 0) { window.__execs.push(cmd); reply({returnValue: true, stdoutString: %LOOK%}); return; }
                if (cmd.indexOf('/cache/wall.') >= 0) { window.__execs.push(cmd); reply({returnValue: true, stdoutString: '1700000000'}); return; }
                if (PANEL && cmd.indexOf('getSystemSettings') >= 0) { window.__execs.push(cmd); reply({returnValue: true, stdoutString: PANEL}); return; }
              }
              if (window.__RUN && uri.indexOf('applicationManager/running') >= 0) { window.__calls.push(uri); reply({returnValue: true, running: window.__RUN}); return; }
              if (DEVICES && uri.indexOf('getAllInputStatus') >= 0) { window.__calls.push(uri); reply({returnValue: true, devices: DEVICES}); return; }
              return orig.apply(this, arguments); }; })();""".replace('%RUN%', json.dumps(running)).replace('%DEV%', json.dumps(devices)) \
                .replace('%PANEL%', json.dumps(panel)).replace('%FG%', json.dumps(fg)).replace('%LOOK%', json.dumps(look)).replace('%INPUTS%', json.dumps(INPUTS_J)).replace('%APPS%', json.dumps(APPS_J))

        async def leiste_page(params, **kw):
            c = await b.new_context(viewport={"width": 1920, "height": 1080})
            await c.add_init_script(leiste_fake(params, **kw))
            lp = await c.new_page()
            le = []; lp.on("pageerror", lambda e: le.append(str(e)))
            await lp.goto(LEISTE); await lp.wait_for_timeout(700)
            return c, lp, le
        titles = lambda lp: lp.evaluate("[...document.querySelectorAll('#bar .chip-title')].map(n=>n.textContent)")
        focused = lambda lp: lp.evaluate("(document.querySelector('#bar .chip.is-focused .chip-title')||{}).textContent")

        ctx, lp, lerrs = await leiste_page({"from": "com.webos.app.hdmi2"})
        ls = await lp.evaluate("({cur: document.querySelector('.chip.current .chip-sub').textContent, bg: getComputedStyle(document.body).backgroundColor, in: document.body.classList.contains('bar-in')})")
        check("Leiste: Namen aus Lumen, ausgeblendete fehlen, kein Lumen-Eintrag mehr", await titles(lp) == ['PC', 'PlayStation', 'HDMI 4'], await titles(lp))
        check("Leiste: kein Hinweistext mehr", await lp.evaluate("!document.getElementById('bar-hint') && !/OK wechselt/.test(document.body.textContent)"))
        check("Leiste: laufender Eingang ausgewählt und markiert", await focused(lp) == 'PlayStation' and ls['cur'] == 'läuft gerade', ls)
        check("Leiste: Hintergrund durchsichtig, Leiste fährt ein", ls['bg'] in ('rgba(0, 0, 0, 0)', 'transparent') and ls['in'], ls)
        await lp.evaluate("window.__relaunch({from: 'com.webos.app.hdmi2'})"); await lp.wait_for_timeout(200)
        check("Leiste: Source nochmal → nächster Eintrag", await focused(lp) == 'HDMI 4', await focused(lp))
        await lp.keyboard.press("ArrowLeft"); await lp.keyboard.press("ArrowLeft"); await lp.wait_for_timeout(100)
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(600)
        calls = await lp.evaluate("window.__calls.filter(c => c.indexOf('applicationManager/launch') >= 0)")
        check("Leiste: OK schaltet auf PC und schließt sich", any('com.webos.app.hdmi1' in c for c in calls) and await lp.evaluate("window.__closed") == 1, calls)
        check("keine Seitenfehler (Leiste)", not lerrs, lerrs)
        await ctx.close()

        # Verbunden-Anzeige: hdmiPlugIn entscheidet, nicht „connected“
        ctx, lp, lerrs = await leiste_page({"from": "netflix"}, devices=[
            {"appId": "com.webos.app.hdmi1", "hdmiPlugIn": True, "connected": True},
            {"appId": "com.webos.app.hdmi2", "hdmiPlugIn": False, "connected": True},
            {"appId": "com.webos.app.hdmi4", "hdmiPlugIn": "false", "connected": True}])
        dots = await lp.evaluate("[...document.querySelectorAll('#bar .chip')].filter(c => c.querySelector('.chip-dot')).map(c => c.querySelector('.chip-title').textContent + ':' + c.querySelector('.chip-dot').classList.contains('on'))")
        check("Verbunden-Punkt nur bei eingestecktem Gerät (PlayStation aus)", dots == ['PC:true', 'PlayStation:false', 'HDMI 4:false'], dots)
        check("über einer App ohne laufende App-Liste: erster verbundener Eingang", await focused(lp) == 'PC', await focused(lp))
        await lp.keyboard.press("Escape"); await lp.wait_for_timeout(500)
        check("Leiste: Zurück schließt ohne Umschalten", await lp.evaluate("window.__closed === 1 && !window.__calls.some(c => c.indexOf('applicationManager/launch') >= 0)"))
        await ctx.close()

        # Laufende Apps: nur echte Apps, die aktuelle zuerst; schließen einzeln und alle anderen
        ctx, lp, lerrs = await leiste_page({"from": "netflix"}, running=[
            {"id": "youtube.leanback.v4"}, {"id": "com.webos.app.hdmi2"}, {"id": "com.webos.surfacemanager"},
            {"id": "de.lumenhome.launcher"}, {"id": "netflix"}, {"id": "spotify-beehive"}])
        await lp.wait_for_timeout(300)
        t = await titles(lp)
        check("Leiste zeigt offene Apps (ohne Systemdienste, Lumen, Eingänge), aktuelle zuerst",
              t == ['PC', 'PlayStation', 'HDMI 4', 'Netflix', 'YouTube', 'Spotify', 'Andere schließen'], t)
        check("über einer App ist diese App ausgewählt", await focused(lp) == 'Netflix', await focused(lp))
        await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(100)
        await lp.keyboard.press("ArrowUp"); await lp.wait_for_timeout(150)
        xs = await lp.evaluate("({sel: !!document.querySelector('#bar .chip.is-focused.x-sel')})")
        check("Hoch auf einer App wählt „Schließen“", xs['sel'], xs)
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(450)
        ex = await lp.evaluate("window.__execs.filter(c => c.indexOf('closeByAppId') >= 0)")
        t = await titles(lp)
        check("YouTube geschlossen (closeByAppId als root), Kachel weg", any('youtube.leanback.v4' in c for c in ex) and 'YouTube' not in t and await lp.evaluate("window.__closed") == 0, [ex, t])
        await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(100)
        f = await focused(lp)
        if f == 'Spotify':
            await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(100)
        f2 = await focused(lp)
        await ctx.close()
        ctx, lp, lerrs = await leiste_page({"from": "netflix"}, running=[{"id": "youtube.leanback.v4"}, {"id": "netflix"}, {"id": "spotify-beehive"}])
        await lp.wait_for_timeout(300)
        for _ in range(3): await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(60)
        check("„Andere schließen“ erreichbar", await focused(lp) == 'Andere schließen', await focused(lp))
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(600)
        ex = await lp.evaluate("window.__execs.filter(c => c.indexOf('closeByAppId') >= 0).join(' ')")
        t = await titles(lp)
        check("„Andere schließen“: YouTube und Spotify zu, Netflix bleibt", 'youtube.leanback.v4' in ex and 'spotify-beehive' in ex and '"netflix"' not in ex and t == ['PC', 'PlayStation', 'HDMI 4', 'Netflix'], [ex, t])
        check("keine Seitenfehler (Apps)", not lerrs, lerrs)
        await ctx.close()

        # webOS hält die App nach dem Schließen vorgeladen → die Leiste merkt sie sich als geschlossen
        ctx, lp, lerrs = await leiste_page({"from": "netflix"}, running=[{"id": "youtube.leanback.v4"}, {"id": "netflix"}, {"id": "spotify-beehive", "preloadMode": "full"}])
        await lp.wait_for_timeout(300)
        t = await titles(lp)
        check("vorgeladene Apps (preloadMode) stehen nicht als offen da", 'Spotify' not in t and 'YouTube' in t, t)
        await lp.evaluate("window.CLOSE_OUT = 'still'")
        await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(80)
        await lp.keyboard.press("ArrowUp"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(500)
        ex = await lp.evaluate("window.__execs.filter(c => c.indexOf('closeByAppId') >= 0)")
        check("Schließen prüft nach und versucht es ein zweites Mal", ex and 'applicationManager/running' in ex[0] and 'service.applicationmanager/closeByAppId' in ex[0] and 'leiste-close.log' in ex[0], ex[:1])
        closed = await lp.evaluate("Object.keys(JSON.parse(localStorage.getItem('leiste.closed') || '{}'))")
        check("App läuft im Hintergrund weiter → als geschlossen gemerkt", closed == ['youtube.leanback.v4'], closed)
        await lp.evaluate("LeisteBar.start({from: 'netflix'})"); await lp.wait_for_timeout(500)
        t = await titles(lp)
        check("Leiste neu geöffnet: geschlossene App taucht nicht wieder auf", 'YouTube' not in t, t)
        await lp.evaluate("LeisteBar.start({from: 'youtube.leanback.v4'})"); await lp.wait_for_timeout(500)
        t = await titles(lp)
        closed = await lp.evaluate("Object.keys(JSON.parse(localStorage.getItem('leiste.closed') || '{}'))")
        check("wieder geöffnet (läuft vorne) → wieder in der Leiste", 'YouTube' in t and closed == [], [t, closed])
        # ohne Verlauf: App wirklich beendet, Sekunden später von webOS wieder vorgeladen → bleibt weg
        await lp.evaluate("window.CLOSE_OUT = 'closed'; window.__RUN = [{id: 'netflix'}, {id: 'youtube.leanback.v4'}]; LeisteBar.start({from: 'netflix'})"); await lp.wait_for_timeout(500)
        await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(80)
        f0 = await focused(lp)
        await lp.keyboard.press("ArrowUp"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(500)
        await lp.evaluate("window.__RUN = [{id: 'netflix'}]; LeisteBar.start({from: 'netflix'})"); await lp.wait_for_timeout(500)
        await lp.evaluate("window.__RUN = [{id: 'netflix'}, {id: 'youtube.leanback.v4'}]; LeisteBar.start({from: 'netflix'})"); await lp.wait_for_timeout(500)
        t = await titles(lp)
        check("ohne Verlauf: beendet und von webOS neu vorgeladen → bleibt geschlossen", f0 == 'YouTube' and 'YouTube' not in t, [f0, t])
        fgn = await lp.evaluate("window.__execs.filter(c => c.indexOf('tvclean-foreground.log') >= 0 && c.indexOf('echo \"$(date +%s) netflix\"') >= 0).length")
        check("Leiste trägt die App hinter sich in den Verlauf ein", fgn >= 1, fgn)
        check("keine Seitenfehler (Schließen)", not lerrs, lerrs)
        await ctx.close()

        # mit Vordergrund-Verlauf (tvclean): nur vorgeladene Apps erscheinen nicht, geschlossene bleiben weg
        import time as _t
        now = int(_t.time())
        RUN = [{"id": "youtube.leanback.v4"}, {"id": "netflix"}, {"id": "spotify-beehive"}, {"id": "com.webos.app.hdmi2"}]
        FG = "%d com.webos.app.home\n%d de.lumenhome.launcher\n%d spotify-beehive\n%d com.webos.app.hdmi2" % (now - 300, now - 290, now - 200, now - 10)
        ctx, lp, lerrs = await leiste_page({"from": "com.webos.app.hdmi2"}, running=RUN, fg=FG)
        await lp.wait_for_timeout(300)
        t = await titles(lp)
        check("Verlauf: nur wirklich geöffnete Apps (Spotify), vorgeladene YouTube/Netflix fehlen", t == ['PC', 'PlayStation', 'HDMI 4', 'Spotify'], t)
        for _ in range(2): await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(60)
        await lp.keyboard.press("ArrowUp"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(500)
        closed = await lp.evaluate("Object.keys(JSON.parse(localStorage.getItem('leiste.closed') || '{}'))")
        check("Spotify geschlossen und gemerkt (auch wenn webOS sie behält)", closed == ['spotify-beehive'], closed)
        await lp.evaluate("LeisteBar.start({from: 'com.webos.app.hdmi2'})"); await lp.wait_for_timeout(500)
        t = await titles(lp)
        check("Leiste neu: geschlossene App bleibt weg, obwohl „running“ sie meldet", 'Spotify' not in t, t)
        await lp.evaluate("window.FG_LOG += '\\n' + (Math.floor(Date.now()/1000) + 2) + ' spotify-beehive'")
        await lp.evaluate("LeisteBar.start({from: 'com.webos.app.hdmi2'})"); await lp.wait_for_timeout(500)
        t = await titles(lp)
        closed = await lp.evaluate("Object.keys(JSON.parse(localStorage.getItem('leiste.closed') || '{}'))")
        check("Spotify wieder geöffnet (neu im Verlauf) → wieder in der Leiste", 'Spotify' in t and closed == [], [t, closed])
        check("keine Seitenfehler (Verlauf)", not lerrs, lerrs)
        await ctx.close()

        ctx, lp, lerrs = await leiste_page({})
        await lp.wait_for_timeout(10300)
        check("Leiste: schließt sich nach 10 s ohne Taste", await lp.evaluate("window.__closed === 1"))
        await ctx.close()

        # ---------- 11. Schnelleinstellungen (Einstellungen-Taste) ----------
        PANEL = "\n@@\n".join([
            json.dumps({"returnValue": True, "settings": {"backlight": "13", "pictureMode": "expert1", "eyeComfortMode": "on"}}),
            json.dumps({"returnValue": True, "settings": {"soundMode": "game", "soundOutput": "external_optical"}}),
            json.dumps({"returnValue": True, "results": [{"key": "pictureMode", "values": {"arrayExt": [
                {"value": "vivid", "visible": True, "active": True}, {"value": "expert1", "visible": True, "active": True},
                {"value": "hdrGame", "visible": False, "active": True}]}}]}),
            json.dumps({"returnValue": False}),
            json.dumps({"returnValue": True, "settings": {}}),
            "app:com.webos.app.multiview\nend"])
        ctx, lp, lerrs = await leiste_page({"mode": "settings", "from": "netflix"}, panel=PANEL)
        await lp.wait_for_timeout(300)
        pst = lambda: lp.evaluate("""({in: document.body.classList.contains('panel-in'), bar: document.body.classList.contains('bar-in'),
            tiles: [...document.querySelectorAll('.p-tile')].map(t => t.querySelector('.p-label').textContent + '=' + t.querySelector('.p-value').textContent),
            icons: [...document.querySelectorAll('.p-ico .p-tip')].map(n => n.textContent),
            focus: (document.querySelector('#panel .is-focused .p-label, #panel .is-focused .p-tip, #panel .is-focused .p-rec-v')||{}).textContent,
            editing: !!document.querySelector('.p-tile.is-editing')})""")
        s1 = await pst()
        check("Schnelleinstellungen fahren links ein, Leiste unten nicht", s1['in'] and not s1['bar'], s1)
        check("Kacheln mit echten Werten", s1['tiles'] == ['OLED-Helligkeit=13', 'Bildmodus=Experte (heller Raum)', 'Augenschonend=Ein', 'Klangmodus=Spiele-Optimierer',
              'Audioausgabe=Optischer Ausgang', 'Schlummerfunktion=Einstellen', 'Bildschirm aus=', 'Multi View='], s1['tiles'])
        check("Symbolleiste: ohne KI-App nur Einstellungen, Barrierefreiheit, Netzwerk, Anpassen", s1['icons'] == ['Alle Einstellungen', 'Barrierefreiheit', 'Netzwerk', 'Anpassen'], s1['icons'])
        check("Start auf der OLED-Helligkeit", s1['focus'] == 'OLED-Helligkeit', s1)
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(80)
        for _ in range(3): await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(40)
        await lp.wait_for_timeout(300)
        cmds = await lp.evaluate("window.__execs.filter(c => c.indexOf('setSystemSettings') >= 0)")
        s1 = await pst()
        check("OK + Rechts: Helligkeit 16, an den Fernseher gesendet", s1['editing'] and s1['tiles'][0] == 'OLED-Helligkeit=16' and any('"backlight":"16"' in c for c in cmds) and len(cmds) <= 3, [s1['tiles'][0], cmds])
        await lp.keyboard.press("Enter"); await lp.keyboard.press("ArrowDown"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(250)
        items = await lp.evaluate("[...document.querySelectorAll('.pp-item span')].map(n=>n.textContent)")
        check("Bildmodus-Auswahl nur mit den Modi, die der Fernseher gerade anbietet", items == ['Lebhaft', 'Experte (heller Raum)'], items)
        await lp.keyboard.press("ArrowUp"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(300)
        cmds = await lp.evaluate("window.__execs.filter(c => c.indexOf('setSystemSettings') >= 0)")
        s1 = await pst()
        check("Bildmodus „Lebhaft“ gesetzt", any('"pictureMode":"vivid"' in c for c in cmds) and s1['tiles'][1] == 'Bildmodus=Lebhaft', s1['tiles'][1])
        await lp.keyboard.press("ArrowRight"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(250)
        cmds = await lp.evaluate("window.__execs.filter(c => c.indexOf('setSystemSettings') >= 0)")
        check("Augenschonend ausgeschaltet", any('"eyeComfortMode":"off"' in c for c in cmds) and (await pst())['tiles'][2] == 'Augenschonend=Aus')
        await lp.keyboard.press("ArrowDown"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(250)
        await lp.keyboard.press("ArrowUp"); await lp.wait_for_timeout(50)
        items = await lp.evaluate("[...document.querySelectorAll('.pp-item')].map(n=>n.textContent + (n.classList.contains('is-focused') ? '*' : ''))")
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(300)
        cmds = await lp.evaluate("window.__execs.filter(c => c.indexOf('changeSoundOutput') >= 0)")
        check("Audioausgabe umgestellt (Fernbedienungs-API, sonst Einstellungen)", cmds and 'setSystemSettings' in cmds[-1] and '"soundOutput"' in cmds[-1], [items, cmds[-1:]])
        st_ = await lp.evaluate("localStorage.getItem('leiste.recent')")
        check("„Zuletzt geändert“ gemerkt", st_ == 'output', st_)
        await lp.keyboard.press("ArrowDown"); await lp.keyboard.press("Enter"); await lp.wait_for_timeout(500)
        ex = await lp.evaluate("window.__execs.filter(c => c.indexOf('turnOffScreen') >= 0)")
        check("Bildschirm aus: turnOffScreen, Seitenleiste schließt", ex and await lp.evaluate("window.__closed") == 1, ex)
        check("keine Seitenfehler (Schnelleinstellungen)", not lerrs, lerrs)
        await ctx.close()

        # ---------- 11b. Leiste im Stil von Lumens Startbildschirm ----------
        check("weiße Logos: logos.js in der Leiste ist dieselbe Datei wie in Lumen",
              open(os.path.join(REPO, 'leiste/js/logos.js')).read() == open(os.path.join(REPO, 'lumen/js/logos.js')).read())
        LDIR = os.environ.get("LEISTE_DIR", os.path.join(REPO, "leiste"))
        os.makedirs(LDIR + '/cache', exist_ok=True)
        subprocess.run(['cp', os.path.join(HERE, 'fixtures', 'icon-wordmark.png'), LDIR + '/cache/icon-wordmark.png'])
        APPS_J = json.dumps([{"id": "youtube.leanback.v4", "title": "YouTube", "color": "#e00", "icon": "icon-wordmark.png"},
                             {"id": "netflix", "title": "Netflix", "color": "#b00", "icon": "icon-wordmark.png"},
                             {"id": "spotify-beehive", "title": "Spotify", "color": "#1db954", "icon": None}])
        LOOK_J = '{"tint":"dark","logos":"auto","wall":null}\n@@\n{"netflix":{"logo":"icon"}}\n@@\nend'
        ctx, lp, lerrs = await leiste_page({"from": "netflix"}, look=LOOK_J, running=[{"id": "netflix"}, {"id": "youtube.leanback.v4"}],
            devices=[{"appId": "com.webos.app.hdmi1", "hdmiPlugIn": True}, {"appId": "com.webos.app.hdmi2", "hdmiPlugIn": False}])
        await lp.wait_for_timeout(700)
        g1 = await lp.evaluate("""(() => { const bar = document.getElementById('bar'), f = document.querySelector('#bar .chip.is-focused');
            const num = s => (getComputedStyle(s).transform.match(/-?[\\d.]+/g) || [0,0,0,0,0,0]).map(Number);
            const hl = num(document.querySelector('#bar .hl')), lb = num(document.getElementById('bar-label')), r = bar.getBoundingClientRect(), Z = LeisteBar.dims();
            const name = document.querySelector('#bar-label .bl-name').getBoundingClientRect(), fr = f.getBoundingClientRect();
            return {widths: [...document.querySelectorAll('#bar .chip')].map(c => c.offsetWidth), slot: Z.slot, t: Z.t, mid: r.left + r.width / 2,
              whole: r.left === Math.round(r.left) && hl[4] === Math.round(hl[4]) && lb[4] === Math.round(lb[4]),
              ftr: getComputedStyle(f).transform, hlx: hl[4], fx: f.offsetLeft, fw: f.offsetWidth, hlw: Z.hlW,
              label: document.querySelector('#bar-label .bl-name').textContent, labelMid: name.left + name.width / 2, fMid: fr.left + fr.width / 2,
              pill: getComputedStyle(document.querySelector('#bar-label .bl-x')).display,
              text: getComputedStyle(document.querySelector('#bar .chip-text')).display,
              off: [...document.querySelectorAll('#bar .chip.off .chip-title')].map(n => n.textContent),
              look: JSON.parse(localStorage.getItem('leiste.look') || 'null')}; })()""")
        check("Source-Leiste wie Lumens Leiste: gleich große Plätze (Maße wie unten in Lumen), mittig auf ganzen Pixeln, Auswahl nicht skaliert",
              len(set(g1['widths'])) == 1 and g1['widths'][0] == g1['slot'] and g1['whole'] and abs(g1['mid'] - 960) <= 1 and g1['ftr'] in ('none', 'matrix(1, 0, 0, 1, 0, 0)'), g1)
        check("Source-Leiste: Name nur über der Auswahl (mittig), bei Apps „Schließen“ daneben; helle Fläche auf dem Platz",
              g1['text'] == 'none' and g1['label'] == 'Netflix' and abs(g1['labelMid'] - g1['fMid']) <= 2 and g1['pill'] == 'flex'
              and abs(g1['hlx'] - (g1['fx'] + (g1['fw'] - g1['hlw']) / 2)) <= 1, g1)
        check("Source-Leiste: nicht verbundener Eingang blass; Aussehen aus Lumen gemerkt", g1['off'] == ['PlayStation'] and g1['look'] and g1['look']['tint'] == 'dark', g1)
        await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(120)
        g2 = await lp.evaluate("""(() => { const hl = document.querySelector('#bar .hl'); return {cls: hl.className,
            anim: document.getAnimations().map(a => a.animationName).filter(Boolean), label: document.querySelector('#bar-label .bl-name').textContent}; })()""")
        check("Source-Leiste: Fläche gleitet weiter, dehnt sich kurz, Lichtstreif; Name wechselt mit",
              ('sa' in g2['cls'] or 'sb' in g2['cls']) and any(a.startswith('lgStretch') for a in g2['anim']) and g2['label'] == 'YouTube', g2)
        await lp.wait_for_timeout(700)
        g3 = await lp.evaluate("""(() => { const by = t => [...document.querySelectorAll('#bar .chip')].find(c => c.querySelector('.chip-title').textContent === t);
            const yt = by('YouTube'), nf = by('Netflix'), cv = yt && yt.querySelector('.chip-lg'), c2 = yt && yt.querySelector('.chip-lg2');
            return {logo: !!cv && cv.width === parseFloat(cv.style.width), pop: !!c2 && Math.abs(c2.width / parseFloat(c2.style.width) - 1.1) < 0.04,
              nf: nf && nf.classList.contains('no-logo')}; })()""")
        check("Source-Leiste: Apps mit weißem Logo, pixelgenau; „farbiges Symbol“ aus Lumen gilt auch hier", g3['logo'] and g3['pop'] and g3['nf'], g3)
        await lp.keyboard.press("ArrowUp"); await lp.wait_for_timeout(150)
        xs = await lp.evaluate("document.getElementById('bar-label').classList.contains('x-sel')")
        check("Source-Leiste: Hoch färbt „Schließen“ rot", xs)
        check("keine Seitenfehler (Source-Leiste)", not lerrs, lerrs)
        await ctx.close()
        ctx, lp, lerrs = await leiste_page({"mode": "settings", "from": "netflix"}, panel=PANEL, look=LOOK_J)
        await lp.wait_for_timeout(500)
        gp = await lp.evaluate("""(() => { const f = document.querySelector('#panel .p-tile.is-focused'), P = document.getElementById('panel');
            return {glass: P.classList.contains('glass'), frosted: P.classList.contains('frosted'), tr: getComputedStyle(f).transform, bg: getComputedStyle(f).backgroundImage,
              before: getComputedStyle(f, '::before').transform, title: getComputedStyle(document.querySelector('.p-title')).textTransform}; })()""")
        check("Schnelleinstellungen im Stil des Startbildschirms: Glas, Kachel unskaliert, nur die Fläche federt; über einer App getönt",
              gp['glass'] and not gp['frosted'] and gp['tr'] in ('none', 'matrix(1, 0, 0, 1, 0, 0)') and gp['bg'] == 'none' and gp['before'].startswith('matrix(1.02') and gp['title'] == 'none', gp)
        await ctx.close()
        # über Lumen: das Hintergrundbild weich hinter dem Glas (wie Lumens Leiste)
        subprocess.run(['cp', os.path.join(HERE, 'fixtures', 'demo-a.jpg'), LDIR + '/cache/wall.jpg'])
        LOOK_W = '{"tint":"dark","logos":"auto","wall":"/x/img/walls/gipfel.jpg"}\n@@\n{}\n@@\nend'
        ctx, lp, lerrs = await leiste_page({"mode": "settings", "from": "de.lumenhome.launcher"}, panel=PANEL, look=LOOK_W)
        await lp.wait_for_timeout(800)
        gw = await lp.evaluate("""(() => { const P = document.getElementById('panel'), cv = P.querySelector('canvas.frost');
            return {frosted: P.classList.contains('frosted'), cv: !!cv && cv.width === P.offsetWidth && cv.height === P.offsetHeight,
              wall: (JSON.parse(localStorage.getItem('leiste.look') || '{}').wall || ''), copy: window.__execs.some(c => c.indexOf('gipfel.jpg') >= 0 && c.indexOf('cp -f') >= 0)}; })()""")
        check("über Lumen: Milchglas aus dem Hintergrundbild (aus Lumen übernommen), so groß wie die Fläche", gw['frosted'] and gw['cv'] and gw['wall'].startswith('cache/wall.jpg') and gw['copy'], gw)
        check("keine Seitenfehler (Schnelleinstellungen Glas)", not lerrs, lerrs)
        await ctx.close()

        PANEL_LCD = PANEL.replace("\n@@\napp:", "\n@@\n" + json.dumps({"returnValue": True, "modelName": "55QNED826RE"}) + "\n@@\napp:")
        ctx, lp, lerrs = await leiste_page({"mode": "settings"}, panel=PANEL_LCD)
        await lp.wait_for_timeout(400)
        lab = await lp.evaluate("document.querySelector('.p-tile.k-slider .p-label').textContent")
        check("LCD-Fernseher: Regler heißt „Helligkeit“ statt „OLED-Helligkeit“", lab == 'Helligkeit', lab)
        await ctx.close()

        ctx, lp, lerrs = await leiste_page({"mode": "settings"}, panel=PANEL)
        await lp.wait_for_timeout(300)
        s1 = await pst()
        # Anpassen: Kachel ausblenden
        for _ in range(3): await lp.keyboard.press("ArrowUp"); await lp.wait_for_timeout(40)
        for _ in range(4): await lp.keyboard.press("ArrowRight"); await lp.wait_for_timeout(40)
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(200)
        check("Stift: Anpassen-Modus", await lp.evaluate("document.getElementById('panel').classList.contains('custom')"))
        await lp.keyboard.press("ArrowDown"); await lp.keyboard.press("ArrowDown"); await lp.keyboard.press("ArrowDown"); await lp.wait_for_timeout(100)
        lab = await lp.evaluate("document.querySelector('.p-tile.is-focused .p-label').textContent")
        await lp.keyboard.press("Enter"); await lp.wait_for_timeout(150)
        await lp.keyboard.press("Escape"); await lp.wait_for_timeout(200)
        s1 = await pst()
        hid = await lp.evaluate("JSON.parse(localStorage.getItem('leiste.hidden'))")
        check("Kachel ausgeblendet und gemerkt", hid and not any(x.startswith(lab + '=') for x in s1['tiles']) and len(s1['tiles']) == 7, [lab, hid, s1['tiles']])
        await lp.evaluate("window.__relaunch({mode: 'settings'})"); await lp.wait_for_timeout(500)
        check("Einstellungen-Taste nochmal: schließt", await lp.evaluate("window.__closed === 1"))
        await ctx.close()

        # Magic Remote: Zeigen wählt, Klicken löst aus, Regler ziehen, 0/100-Knöpfe
        ctx, lp, lerrs = await leiste_page({"mode": "settings"}, panel=PANEL)
        await lp.wait_for_timeout(300)
        sets = lambda: lp.evaluate("window.__execs.filter(c => c.indexOf('setSystemSettings') >= 0)")
        foc = lambda: lp.evaluate("(document.querySelector('#panel .is-focused .p-label, #panel .is-focused .p-tip')||{}).textContent")
        tile = lambda name: lp.locator('.p-tile', has_text=name).first
        await tile('Klangmodus').hover(); await lp.wait_for_timeout(120)
        check("Maus: Zeigen auf eine Kachel wählt sie aus", await foc() == 'Klangmodus', await foc())
        await lp.locator('.p-ico').nth(1).hover(); await lp.wait_for_timeout(120)
        check("Maus: Zeigen auf ein Symbol zeigt dessen Namen", await foc() == 'Barrierefreiheit', await foc())
        await tile('Bildmodus').click(); await lp.wait_for_timeout(250)
        items = await lp.evaluate("[...document.querySelectorAll('.pp-item span')].map(n=>n.textContent)")
        check("Maus: Klick auf Bildmodus öffnet die Auswahl", items == ['Lebhaft', 'Experte (heller Raum)'], items)
        await lp.locator('.pp-item', has_text='Lebhaft').hover(); await lp.wait_for_timeout(80)
        hf = await lp.evaluate("(document.querySelector('.pp-item.is-focused span')||{}).textContent")
        await lp.locator('.pp-item', has_text='Lebhaft').click(); await lp.wait_for_timeout(300)
        check("Maus: Eintrag zeigen und klicken setzt den Bildmodus", hf == 'Lebhaft' and any('"pictureMode":"vivid"' in c for c in await sets()) and await lp.evaluate("document.getElementById('p-pop').hidden"), hf)
        await tile('Augenschonend').click(); await lp.wait_for_timeout(250)
        check("Maus: Klick schaltet Augenschonend um", any('"eyeComfortMode":"off"' in c for c in await sets()))
        bar = await lp.locator('.p-bar').bounding_box()
        y = bar['y'] + bar['height'] / 2
        n0 = len(await sets())
        await lp.mouse.move(bar['x'] + bar['width'] * 0.2, y); await lp.mouse.down()
        for k in range(1, 21):
            await lp.mouse.move(bar['x'] + bar['width'] * (0.2 + k * 0.03), y); await lp.wait_for_timeout(16)
        await lp.mouse.up(); await lp.wait_for_timeout(300)
        new = [c for c in (await sets())[n0:] if 'backlight' in c]
        val = await lp.evaluate("document.querySelector('.p-tile.k-slider .p-value').textContent")
        check("Maus: Helligkeit am Regler ziehen (80), gedrosselt gesendet, Endwert kommt an", val in ('79', '80', '81') and new and ('"backlight":"%s"' % val) in new[-1] and len(new) <= 6, [val, len(new), new[-1:]])
        knob = await lp.evaluate("document.querySelector('.p-bar b').style.left")
        check("Regler-Knopf folgt", knob == val + '%', knob)
        await lp.locator('.p-max').click(); await lp.wait_for_timeout(250)
        v1 = await lp.evaluate("document.querySelector('.p-tile.k-slider .p-value').textContent")
        ok1 = '"backlight":"100"' in (await sets())[-1]
        await lp.locator('.p-min').click(); await lp.wait_for_timeout(250)
        v2 = await lp.evaluate("document.querySelector('.p-tile.k-slider .p-value').textContent")
        check("Knöpfe an den Enden: 100 % und 0 %", v1 == '100' and ok1 and v2 == '0' and '"backlight":"0"' in (await sets())[-1], [v1, v2])
        await lp.mouse.click(bar['x'] + bar['width'] * 0.5, y); await lp.wait_for_timeout(250)
        v3 = await lp.evaluate("document.querySelector('.p-tile.k-slider .p-value').textContent")
        check("Tippen auf den Regler springt dorthin (50)", v3 in ('49', '50', '51') and ('"backlight":"%s"' % v3) in (await sets())[-1], v3)
        check("Panel bleibt nach Mausbedienung offen", await lp.evaluate("window.__closed === 0 && document.body.classList.contains('panel-in')"))
        check("keine Seitenfehler (Maus)", not lerrs, lerrs)
        await ctx.close()

        ctx, lp, lerrs = await leiste_page({"mode": "settings"}, panel=PANEL)
        await lp.evaluate("window.__relaunch({from: 'netflix'})"); await lp.wait_for_timeout(400)
        s1 = await pst()
        check("Source während der Schnelleinstellungen: wechselt zur Leiste", s1['bar'] and not s1['in'], s1)
        check("keine Seitenfehler (Umschalten)", not lerrs, lerrs)
        await ctx.close()

        # ---------- 12. Darstellung „Galerie“ ----------
        from PIL import Image as _Im, ImageDraw as _Dr
        import io as _io, math as _m
        C = os.path.join(APPDIR, "cache"); os.makedirs(os.path.join(C, "logos"), exist_ok=True)
        def ico(name, draw):
            im = _Im.new("RGBA", (256, 256), (0, 0, 0, 0)); draw(_Dr.Draw(im), im); im.save(os.path.join(C, name))
        W_ = (255, 255, 255, 255)
        # Symbol-Arten wie auf dem Fernseher (keine echten Marken): Platte + Zeichen, Abzeichen, freie Form, Foto
        ico("youtube.leanback.v4.png", lambda d, im: (d.rectangle([0, 0, 256, 256], fill=W_), d.rounded_rectangle([52, 78, 204, 178], radius=30, fill=(255, 0, 0, 255)),
                                                   d.polygon([(114, 104), (114, 152), (156, 128)], fill=W_)))
        ico("netflix.png", lambda d, im: (d.rectangle([0, 0, 256, 256], fill=(0, 0, 0, 255)), d.polygon([(80, 60), (110, 60), (150, 150), (150, 60), (176, 60), (176, 196), (146, 196), (106, 106), (106, 196), (80, 196)], fill=(229, 9, 20, 255))))
        ico("amazon.png", lambda d, im: (d.rectangle([0, 0, 256, 256], fill=(15, 42, 69, 255)), d.rectangle([60, 100, 196, 130], fill=W_), d.arc([70, 120, 186, 176], 20, 160, fill=(0, 168, 225, 255), width=8)))
        ico("com.webos.app.mediadiscovery.png", lambda d, im: ([d.line([(0, y), (256, y)], fill=(40 + y // 8, 90, 200 - y // 6, 255)) for y in range(256)], d.polygon([(110, 96), (110, 160), (164, 128)], fill=W_)))
        ico("spotify-beehive.png", lambda d, im: (d.rectangle([0, 0, 256, 256], fill=(18, 18, 18, 255)), d.ellipse([38, 38, 218, 218], fill=(29, 185, 84, 255)),
                                               [d.arc([128 - r, y - 18, 128 + r, y + 40], 200, 340, fill=(18, 18, 18, 255), width=12) for y, r in [(104, 66), (134, 52), (160, 40)]]))
        import random as _rnd
        _rnd.seed(4)
        ico("com.apple.appletv.png", lambda d, im: [d.rectangle([x, y, x + 16, y + 16], fill=(_rnd.randrange(256), _rnd.randrange(256), _rnd.randrange(256), 255)) for x in range(0, 256, 16) for y in range(0, 256, 16)])
        ico("com.disney.disneyplus-prod.png", lambda d, im: d.polygon([(128 + (90 if i % 2 == 0 else 38) * _m.cos(-_m.pi / 2 + i * _m.pi / 5), 132 + (90 if i % 2 == 0 else 38) * _m.sin(-_m.pi / 2 + i * _m.pi / 5)) for i in range(10)], fill=(255, 210, 0, 255)))
        # eigenes Logo aus dem Web-Backend: breiter roter Balken auf durchsichtigem Grund
        lg_ = _Im.new("RGBA", (300, 100), (0, 0, 0, 0)); _Dr.Draw(lg_).rounded_rectangle([10, 20, 290, 80], radius=20, fill=(229, 9, 20, 255)); lg_.save(os.path.join(C, "logos", "netflix.png"))
        GA_LIST = "logos/netflix.png 1700000000\n@@tiles\n{}\n@@ui\n{}\nend"
        GA_PREFS = {"anim": {"boot": "off"}, "layout": "galerie", "bg": "wall:gipfel", "bgStamp": 1}
        ICONS = "window.__apps.forEach(function (a) { a.icon = 'icon.png'; });"
        gst = lambda pg: pg.evaluate("""({cls: document.body.className, row: Lumen.S.focus.row, col: Lumen.S.focus.col, all: Lumen.galerie.allOpen(),
            fdock: [...document.querySelectorAll('#ga-items .ga-di')].findIndex(n => n.classList.contains('f')),
            fmenu: [...document.querySelectorAll('#ga-menu .ga-mi')].findIndex(n => n.classList.contains('f')),
            fgrid: [...document.querySelectorAll('#ga-grid .ga-gt')].findIndex(n => n.classList.contains('f')),
            label: document.querySelector('#ga-label span').textContent, labelOn: document.getElementById('ga-label').classList.contains('on'),
            hl: document.getElementById('ga-dhl').style.transform, hlOn: document.getElementById('ga-dhl').classList.contains('on'), item: (Lumen.home.currentItem() || {}).id})""")
        ctx, pg, reqs, errs = await new_page({}, GA_PREFS, listing=json.dumps(GA_LIST), extra=ICONS)
        await pg.wait_for_timeout(2600)
        g = await pg.evaluate("""({cls: document.body.className, ga: !document.getElementById('ga').hidden, rows: getComputedStyle(document.getElementById('rows')).display,
            dock: document.querySelectorAll('#ga-items .ga-di').length, menu: document.querySelectorAll('#ga-menu .ga-mi').length, sep: document.querySelectorAll('#ga-menu .ga-sep').length,
            time: document.getElementById('time').parentNode.id, date: getComputedStyle(document.getElementById('date')).display,
            bg: document.getElementById('bg-image').style.backgroundImage, frosted: document.getElementById('ga').classList.contains('frosted'),
            gfx: typeof Lumen.gfx, glass: typeof Lumen.glass})""")
        check("Galerie: eigener Aufbau statt der klassischen Reihen (7 Apps in der Leiste, Menü mit Trennstrich)",
              'layout-galerie' in g['cls'] and g['ga'] and g['rows'] == 'none' and g['dock'] == 7 and g['menu'] == 8 and g['sep'] == 1, g)
        check("Galerie: Uhr oben links (ohne Datum), Glas-Darstellung ist entfernt", g['time'] == 'ga-top' and g['date'] == 'none' and g['gfx'] == 'undefined' and g['glass'] == 'undefined', g)
        fr = await pg.evaluate("""(() => { const c = document.querySelector('#ga-frost canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            let s = 0, q = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 37) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; s += v; q += v * v; n++; }
            const m = s / n; return {mean: m, sd: Math.sqrt(q / n - m * m)}; })()""")
        check("Galerie: Hintergrund = eingebautes Bild, mattes Glas der Leiste daraus vorgerechnet",
              'img/walls/gipfel.jpg' in g['bg'] and g['frosted'] and fr['sd'] > 4 and fr['mean'] > 40, [g['bg'], g['frosted'], fr])
        lg = await pg.evaluate("""[...document.querySelectorAll('#ga-items .ga-di')].map(n => { const c = n.querySelector('canvas.ga-lg'), i = n.querySelector('img.ga-ico');
            if (!c) return {ico: !!i};
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0, bad = 0;
            for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 40) { ink++; if (d[k] < 250 || d[k + 1] < 250 || d[k + 2] < 250) bad++; }
            return {w: c.width, h: c.height, cssW: parseFloat(c.style.width), cssH: parseFloat(c.style.height), ink: ink, bad: bad}; })""")
        whites = [x for x in lg if 'ink' in x]
        check("Galerie: Logos weiß aus den Symbolen (Platte, Abzeichen, freie Form), Foto-Symbol farbig",
              len(whites) == 6 and all(x['ink'] > 200 and x['bad'] == 0 for x in whites) and lg[4].get('ico'), lg)
        check("Galerie: eigenes Logo aus dem Web-Backend geht vor (breit statt „N“)", lg[1].get('w', 0) > 2.2 * lg[1].get('h', 1), lg[1])
        gm = await pg.evaluate("(() => { const z = Lumen.galerie.geom(); return {s: z.s, k: z.k, slot: z.slot, lw: z.logo.w, lh: z.logo.h, w: document.getElementById('ga-dock').offsetWidth}; })()")
        check("Galerie: Leiste größer (7 Apps), auf Bildschirmbreite begrenzt, Logos gleich gewichtet und im Platz",
              abs(gm['s'] - 1.085) < 1e-6 and gm['w'] <= 1802 and 0.95 < gm['k'] <= 1 and all(x['cssH'] <= gm['lh'] + 0.5 and x['cssW'] <= gm['lw'] + 0.5 for x in whites)
              and gm['lw'] * 1.1 < gm['slot'] - 26 * gm['s'], [gm, [(x['cssW'], x['cssH']) for x in whites]])
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(60)
        mo = await pg.evaluate("""({hl: document.getElementById('ga-dhl').className, txt: document.querySelector('#ga-label b').className,
            run: document.getAnimations().filter(a => a.playState === 'running').map(a => a.animationName || a.transitionProperty)})""")
        await pg.wait_for_timeout(700)
        s1 = await gst(pg)
        pos = await pg.evaluate("""(() => { const h = document.querySelector('#ga-dhl .ga-hlb').getBoundingClientRect(), d = document.querySelectorAll('#ga-items .ga-di')[1].getBoundingClientRect();
            return [h.left + h.width / 2, d.left + d.width / 2]; })()""")
        check("Galerie: rechts → helle Fläche gleitet zur 2. App, Name darüber", s1['col'] == 1 and s1['fdock'] == 1 and s1['hlOn'] and abs(pos[0] - pos[1]) < 3 and s1['label'] == 'Netflix' and s1['labelOn'], [s1, pos])
        check("Galerie: Bewegung – Fläche dehnt sich unterwegs, Lichtstreif läuft darüber, neuer Name taucht auf",
              ('sa' in mo['hl'].split() or 'sb' in mo['hl'].split()) and any(n.startswith('gaStretch') for n in mo['run']) and any(n.startswith('gaSheen') for n in mo['run']) and mo['txt'] in ('ta', 'tb'), mo)
        await pg.keyboard.press("ArrowUp"); await pg.wait_for_timeout(500)
        s2 = await gst(pg)
        lab = await pg.evaluate("+getComputedStyle(document.querySelector('#ga-menu .ga-mi.f .ga-ml')).opacity")
        check("Galerie: hoch → Menü oben rechts (erster Eingang), Name darunter, Leiste ohne Fläche", s2['row'] == 1 and s2['fmenu'] == 0 and s2['item'] == 'com.webos.app.hdmi1' and lab > 0.9 and not s2['hlOn'], [s2, lab])
        mn = await pg.evaluate("""(() => { const its = [...document.querySelectorAll('#ga-menu .ga-mi')], sep = document.querySelector('#ga-menu .ga-sep').getBoundingClientRect();
            const r = n => n.getBoundingClientRect(); const ins = its.filter(n => n.classList.contains('in')).map(r), acts = its.filter(n => !n.classList.contains('in')).map(r);
            return {inR: ins[ins.length - 1].right, sepX: sep.left, actL: acts[0].left, actR: acts[acts.length - 1].right, top: acts[0].top}; })()""")
        check("Galerie: Menü – Eingänge links vom Trennstrich, Hintergrund/Alle Apps/Einstellungen/Anpassen rechts, bündig am rechten Rand",
              mn['inR'] <= mn['sepX'] <= mn['actL'] and abs(mn['actR'] - 1820) < 3 and mn['top'] < 120, mn)
        for _ in range(4): await pg.keyboard.press("ArrowRight")
        await pg.wait_for_timeout(300)
        it = (await gst(pg))['item']
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(600)
        se = await pg.evaluate("({mode: Lumen.S.mode, st: Lumen.ui.state(), row: (document.querySelector('.set-row.is-focused .set-label') || {}).textContent})")
        check("Galerie: „Hintergrund“ im Menü → Anpassen › Darstellung, gleich auf der Zeile Hintergrund", it == 'bg' and se['mode'] == 'settings' and se['st']['cat'] == 'look' and se['row'] == 'Hintergrund', [it, se])
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(400)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(200)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(90)
        stag = await pg.evaluate("document.getAnimations().filter(a => a.playState === 'running' && a.animationName === 'gaTileIn').length")
        await pg.wait_for_timeout(1100)
        s3 = await gst(pg)
        tiles = await pg.evaluate("document.querySelectorAll('#ga-grid .ga-gt').length")
        check("Galerie: „Alle Apps“ → Raster mit allen Apps (taucht gestaffelt auf), Auswahl auf der ersten",
              s3['all'] and s3['row'] == 0 and s3['col'] == 0 and s3['fgrid'] == 0 and tiles == 7 and stag >= 6, [s3, tiles, stag])
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(200); await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(400)
        s4 = await gst(pg)
        check("Galerie: im Raster rechts und runter (letzte Reihe nur teils gefüllt)", s4['all'] and s4['col'] == 6 and s4['fgrid'] == 6, s4)
        await pg.keyboard.press("ArrowUp"); await pg.wait_for_timeout(200); await pg.keyboard.press("ArrowUp"); await pg.wait_for_timeout(600)
        s5 = await gst(pg)
        hid = await pg.evaluate("document.getElementById('ga-all').hidden")
        check("Galerie: aus der obersten Reihe hoch → Raster zu, zurück in der Leiste", not s5['all'] and s5['row'] == 0 and s5['col'] == 0 and s5['fdock'] == 0 and hid, [s5, hid])
        await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(500)
        down = (await gst(pg))['all']
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(600)
        s6 = await gst(pg)
        check("Galerie: runter in der Leiste öffnet Alle Apps, Zurück schließt es", down and not s6['all'] and s6['row'] == 0 and await pg.evaluate("Lumen.S.mode") == 'home', [down, s6])
        # Mausrad der Magic Remote
        await pg.evaluate("document.dispatchEvent(new WheelEvent('wheel', {deltaY: 120}))"); await pg.wait_for_timeout(250)
        w1 = await gst(pg)
        await pg.evaluate("document.dispatchEvent(new WheelEvent('wheel', {deltaY: -120}))"); await pg.wait_for_timeout(250)
        w2 = await gst(pg)
        check("Galerie: Mausrad der Magic Remote blättert durch die Leiste", w1['col'] == 1 and w2['col'] == 0 and w2['row'] == 0 and not w2['all'], [w1['col'], w2['col']])
        # Zeiger zieht das gewählte Logo ein Stück mit
        r0 = await pg.evaluate("(() => { const b = document.querySelectorAll('#ga-items .ga-di')[0].getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()")
        await pg.mouse.move(r0[0] + r0[2] * 0.5, r0[1] + r0[3] * 0.5); await pg.wait_for_timeout(120)
        await pg.mouse.move(r0[0] + r0[2] * 0.88, r0[1] + r0[3] * 0.5); await pg.wait_for_timeout(300)
        mg = await pg.evaluate("""(() => { const n = document.querySelectorAll('#ga-items .ga-di')[0];
            return {mx: +n.style.getPropertyValue('--mx'), mag: n.classList.contains('mag'), hl: +document.getElementById('ga-dhl').style.getPropertyValue('--mx'), col: Lumen.S.focus.col}; })()""")
        await pg.mouse.move(1915, 6); await pg.wait_for_timeout(150)
        await pg.evaluate("document.dispatchEvent(new CustomEvent('cursorStateChange', {detail: {visibility: false}}))")
        mg2 = await pg.evaluate("document.querySelectorAll('#ga-items .ga-di')[0].style.getPropertyValue('--mx')")
        check("Galerie: Zeiger zieht das gewählte Logo und die Fläche ein Stück mit, danach zurück", mg['mag'] and mg['mx'] > 0.5 and mg['hl'] > 0.5 and mg['col'] == 0 and mg2 == '', [mg, mg2])
        n0 = len(await pg.evaluate("window.__calls"))
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(120)
        pr = await pg.evaluate("document.getAnimations().filter(a => a.animationName === 'gaPress').length")
        await pg.wait_for_timeout(200)
        calls = (await pg.evaluate("window.__calls"))[n0:]
        check("Galerie: OK startet die gewählte App (Logo gibt kurz nach)", any('applicationManager/launch' in c and 'youtube.leanback.v4' in c for c in calls) and pr >= 1, [calls[-3:], pr])
        await pg.keyboard.press("ArrowUp"); await pg.wait_for_timeout(200)
        await pg.evaluate("Lumen.S.focus = {row: 1, col: 0}; Lumen.home.applyFocus(true)")
        n0 = len(await pg.evaluate("window.__calls"))
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(300)
        calls = (await pg.evaluate("window.__calls"))[n0:]
        check("Galerie: OK auf einem Eingang schaltet um", any('applicationManager/launch' in c and 'com.webos.app.hdmi1' in c for c in calls), calls[-3:])
        # Verschieben über das Menü (OK lange drücken)
        await pg.evaluate("Lumen.S.focus = {row: 0, col: 4}; Lumen.home.applyFocus(true)")
        await pg.wait_for_timeout(300)
        await pg.keyboard.down("Enter"); await pg.wait_for_timeout(1300); await pg.keyboard.up("Enter"); await pg.wait_for_timeout(400)
        labels = await pg.evaluate("[...document.querySelectorAll('#sheet .sheet-btn')].map(n => n.textContent)")
        check("Galerie: Menü der App mit „Verschieben“ und „Logo“ (statt Inhalt der Karte)",
              any(l.startswith('Verschieben') for l in labels) and any(l.startswith('Logo') for l in labels) and not any('Inhalt der Karte' in l for l in labels), labels)
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(400)
        before = await pg.evaluate("Lumen.S.rows[0].items.map(a => a.id)")
        mv = await pg.evaluate("Lumen.home.moving()")
        await pg.keyboard.press("ArrowLeft"); await pg.wait_for_timeout(500)
        after = await pg.evaluate("Lumen.S.rows[0].items.map(a => a.id)")
        mark = await pg.evaluate("document.getElementById('ga-dhl').classList.contains('mv') && document.getElementById('ga').classList.contains('moving')")
        check("Galerie: Verschieben – Pfeil links tauscht die App nach vorne, Reihenfolge gespeichert, Fläche markiert",
              mv == before[4] and after.index(mv) == 3 and mark and JSON_ORDER_OK(await pg.evaluate("Lumen.prefs.order"), after), [mv, before, after, mark])
        n1 = len(await pg.evaluate("window.__calls"))
        await pg.keyboard.press("Enter"); await pg.wait_for_timeout(400)
        calls = (await pg.evaluate("window.__calls"))[n1:]
        ended = await pg.evaluate("Lumen.home.moving() === null && !document.getElementById('ga').classList.contains('moving')")
        check("Galerie: OK legt ab (startet nichts)", ended and not any('applicationManager/launch' in c for c in calls), [ended, calls[-2:]])
        # Logo pro App: farbiges Symbol statt weiß
        await pg.evaluate("Lumen.preview.setTile('com.apple.appletv', {logo: 'icon'}); Lumen.preview.setTile('amazon', {logo: 'icon'}); Lumen.home.refreshInfo()")
        await pg.wait_for_timeout(500)
        ic = await pg.evaluate("(() => { const i = Lumen.S.rows[0].items.findIndex(a => a.id === 'amazon'); return !!document.querySelectorAll('#ga-items .ga-di')[i].querySelector('img.ga-ico'); })()")
        check("Galerie: Logo pro App umstellbar (App-Symbol in Farbe)", ic, ic)
        # Einstellungen
        await pg.evaluate("Lumen.ui.openSettings('look')"); await pg.wait_for_timeout(500)
        txt = await pg.evaluate("[...document.querySelectorAll('.set-row, .set-note, .set-head')].map(n => n.textContent.trim()).join(' | ')")
        check("Galerie: Einstellungen – Darstellung, Leiste, Glas, Logos; eingebaute Bilder; keine Begrüßung",
              'Galerie – Bild mit Leiste' in txt and 'Apps in der Leiste' in txt and 'Glas der Leiste' in txt and 'Logos' in txt and 'Bild: Gipfel' in txt and 'Begrüßung' not in txt, txt[:400])
        await pg.evaluate("Lumen.ui.closeSettings()"); await pg.wait_for_timeout(300)
        # Leiste links
        await pg.evaluate("Lumen.prefs.galerie.dock = 'left'; Lumen.home.relayout(); Lumen.S.focus = {row: 0, col: 0}; Lumen.home.applyFocus(true)")
        await pg.wait_for_timeout(500)
        v = await pg.evaluate("""(() => { const d = document.getElementById('ga-dock').getBoundingClientRect(), m = document.getElementById('ga-menu').getBoundingClientRect();
            return {v: document.getElementById('ga').classList.contains('v'), w: d.width, h: d.height, left: d.left, n: document.querySelectorAll('#ga-items .ga-di').length, mBottom: m.bottom, mRight: m.right,
                    time: document.getElementById('time').getBoundingClientRect().left}; })()""")
        await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(300)
        vd = await gst(pg)
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(300)
        vr = await gst(pg)
        check("Galerie: Leiste links – senkrecht (höchstens 7 Apps), runter = nächste App, rechts = Menü unten rechts, Uhr rechts",
              v['v'] and v['h'] > v['w'] and v['left'] < 100 and v['n'] == 7 and v['mBottom'] > 950 and v['mRight'] > 1800 and v['time'] > 1500 and vd['col'] == 1 and vr['row'] == 1, [v, vd['col'], vr['row']])
        await pg.evaluate("Lumen.prefs.galerie.dock = 'bottom'; Lumen.prefs.galerie.tint = 'light'; Lumen.home.relayout()"); await pg.wait_for_timeout(300)
        check("Galerie: helles Glas wählbar", await pg.evaluate("document.getElementById('ga').classList.contains('light') && !document.getElementById('ga').classList.contains('v')"))
        # Zahl der Apps in der Leiste: weniger = schlanker und etwas größer
        b5 = await pg.evaluate("({h: document.getElementById('ga-dock').offsetHeight, w: document.getElementById('ga-dock').offsetWidth, s: Lumen.galerie.scale()})")
        await pg.evaluate("Lumen.prefs.galerie.count = 5; Lumen.home.relayout()"); await pg.wait_for_timeout(300)
        c5 = await pg.evaluate("""({n: document.querySelectorAll('#ga-items .ga-di').length, h: document.getElementById('ga-dock').offsetHeight, w: document.getElementById('ga-dock').offsetWidth,
            s: Lumen.galerie.scale(), all: Lumen.S.rows[0].items.length})""")
        await pg.evaluate("Lumen.prefs.galerie.count = 4; Lumen.home.relayout()"); await pg.wait_for_timeout(200)
        c4 = await pg.evaluate("Lumen.galerie.scale()")
        await pg.evaluate("Lumen.prefs.galerie.count = 5; Lumen.home.relayout()"); await pg.wait_for_timeout(200)
        z5 = await pg.evaluate("(() => { const z = Lumen.galerie.geom(); return {s: z.s, k: z.k, slot: z.slot, lw: z.logo.w}; })()")
        check("Galerie: Leiste 28 % breiter und Logos 25 % größer als in 1.13 (5 Apps)",
              z5['k'] == 1 and abs(z5['slot'] / (184 * z5['s']) - 1.28) < 0.01 and abs(z5['lw'] / (124 * z5['s']) - 1.25) < 0.001, z5)
        await pg.evaluate("Lumen.prefs.galerie.count = 8; Lumen.home.relayout()"); await pg.wait_for_timeout(200)
        check("Galerie: „Apps in der Leiste“ 5 → schlanker und ein wenig größer, bei 4 höchstens +16 %, übrige unter Alle Apps",
              c5['n'] == 5 and c5['w'] < b5['w'] and c5['h'] > b5['h'] and abs(c5['s'] - 1.135) < 1e-6 and abs(c4 - 1.16) < 1e-6 and c5['all'] == 7, [b5, c5, c4])
        # sparsam: kein backdrop-filter, keine laufenden Animationen im Ruhezustand
        await pg.wait_for_timeout(1500)
        perf = await pg.evaluate("""({bf: [...document.querySelectorAll('#ga, #ga *')].filter(n => { const b = getComputedStyle(n).backdropFilter; return b && b !== 'none'; }).length,
            run: document.getAnimations().filter(a => a.playState === 'running').map(a => a.animationName || a.transitionProperty)})""")
        check("Galerie: sparsam – kein backdrop-filter, im Ruhezustand keine laufende Animation", perf['bf'] == 0 and not perf['run'], perf)
        # Bildqualität: Logos 1 : 1 gezeichnet (+ Fassung für den Fokus-Zoom), Glas in voller Auflösung ohne Körnung,
        # Name und Fläche auf ganzen Pixeln, Menü-Symbol wird nicht mitskaliert
        await pg.evaluate("Lumen.S.focus = {row: 0, col: 1}; Lumen.home.applyFocus(true)"); await pg.wait_for_timeout(700)
        q = await pg.evaluate("""(() => {
            const cv = [...document.querySelectorAll('#ga-items .ga-lg')];
            const one = cv.length > 0 && cv.every(c => c.width === parseFloat(c.style.width) && c.height === parseFloat(c.style.height));
            const pop = [...document.querySelectorAll('#ga-items .ga-lg2')].every(c => Math.abs(c.width / parseFloat(c.style.width) - 1.1) < 0.03);
            const fr = document.querySelector('#ga-frost canvas'), dock = document.getElementById('ga-dock').getBoundingClientRect();
            const tint = getComputedStyle(document.getElementById('ga-tint')).backgroundImage;
            const lab = getComputedStyle(document.getElementById('ga-label')).transform.match(/-?[\d.]+/g).map(Number);
            const hl = getComputedStyle(document.getElementById('ga-dhl')).transform.match(/-?[\d.]+/g).map(Number);
            return {one, pop, n2: document.querySelectorAll('#ga-items .ga-lg2').length,
                    frost: fr.width === Math.ceil(dock.width) && fr.height === Math.ceil(dock.height), tint,
                    whole: [lab[4], lab[5], hl[4], hl[5]].every(v => v === Math.round(v))};
        })()""")
        check("Galerie: Logos pixelgenau gezeichnet (keine hochgezogenen Mini-Symbole), Fokus-Fassung 1,1×", q['one'] and q['pop'] and q['n2'] > 0, q)
        check("Galerie: Glas der Leiste in voller Auflösung, ohne Körnungsbild; Name und Fläche auf ganzen Pixeln", q['frost'] and q['tint'] == 'none' and q['whole'], q)
        await pg.evaluate("Lumen.S.focus = {row: 1, col: 0}; Lumen.home.applyFocus(true)"); await pg.wait_for_timeout(600)
        mi = await pg.evaluate("""(() => { const f = document.querySelector('.ga-mi.f .ga-mc');
            return {mc: getComputedStyle(f).transform, bg: getComputedStyle(f, '::before').transform}; })()""")
        check("Galerie: Menü – nur die Kreisfläche wächst, Symbol bleibt unskaliert (scharf)",
              mi['mc'] in ('none', 'matrix(1, 0, 0, 1, 0, 0)') and mi['bg'].startswith('matrix(1.08'), mi)
        # Animationen aus (Hauptschalter) → keine Bewegungs-Animationen
        await pg.evaluate("Lumen.prefs.anim.on = false; Lumen.anim.apply(); Lumen.S.focus = {row: 0, col: 0}; Lumen.home.applyFocus(true)")
        await pg.keyboard.press("ArrowRight"); await pg.wait_for_timeout(60)
        aoff = await pg.evaluate("document.getAnimations().filter(a => a.playState === 'running' && a.animationName).map(a => a.animationName)")
        await pg.evaluate("Lumen.prefs.anim.on = true; Lumen.anim.apply()")
        check("Galerie: Animationen aus → keine Bewegungs-Animationen", not aoff, aoff)
        # App-Farbe/Design: kein Bild → kein mattes Bild, ruhige Tönung
        await pg.evaluate("Lumen.bg.set('design:aurora')"); await pg.wait_for_timeout(500)
        check("Galerie: Hintergrund ohne Bild (Design) → Leiste nur getönt", not await pg.evaluate("document.getElementById('ga').classList.contains('frosted')"))
        # Umschalten auf klassisch und zurück
        await pg.evaluate("Lumen.layout.set('classic')"); await pg.wait_for_timeout(600)
        c1 = await pg.evaluate("""({cls: document.body.className, rows: getComputedStyle(document.getElementById('rows')).display, ga: document.getElementById('ga').hidden,
            tiles: document.querySelectorAll('#row-apps .tile').length, time: document.getElementById('time').parentNode.id, date: getComputedStyle(document.getElementById('date')).display})""")
        check("Umschalten auf klassisch: Reihen wieder da, Uhr mit Datum zurück in der Kopfzeile", 'layout-galerie' not in c1['cls'] and c1['rows'] != 'none' and c1['ga'] and c1['tiles'] == 7 and c1['time'] == 'top' and c1['date'] != 'none', c1)
        await pg.evaluate("Lumen.layout.set('galerie')"); await pg.wait_for_timeout(700)
        c2 = await pg.evaluate("({cls: document.body.className, dock: document.querySelectorAll('#ga-items .ga-di').length, time: document.getElementById('time').parentNode.id})")
        check("… und zurück auf Galerie", 'layout-galerie' in c2['cls'] and c2['dock'] == 7 and c2['time'] == 'ga-top', c2)
        await pg.evaluate("Lumen.bg.set('wall:abend')"); await pg.wait_for_timeout(700)
        lk = await pg.evaluate("window.__execs.filter(c => c.indexOf('look.json') >= 0).pop() || ''")
        check("Lumen teilt Glas, Logos und Hintergrundbild mit der Leiste (look.json)", '"tint":"dark"' in lk and '"logos":"auto"' in lk and 'img/walls/abend.jpg"' in lk, lk[-200:])
        await pg.evaluate("Lumen.bg.set('wall:gipfel')"); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__setHidden(true)"); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__setHidden(false)"); await pg.wait_for_timeout(600)
        check("keine Seitenfehler (Galerie)", not errs, errs)
        await ctx.close()

        # Wechsel auf Galerie mit „App-Farbe“ → eingebautes Bild; alte Einstellung „Glas“ wird zu „Galerie“
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "bg": "accent"})
        await pg.wait_for_timeout(1200)
        await pg.evaluate("Lumen.layout.set('galerie')"); await pg.wait_for_timeout(700)
        w1 = await pg.evaluate("({bg: Lumen.prefs.bg, img: document.getElementById('bg-image').style.backgroundImage})")
        check("Galerie gewählt bei Hintergrund „App-Farbe“ → eingebautes Bild „Gipfel“", w1['bg'] == 'wall:gipfel' and 'gipfel.jpg' in w1['img'], w1)
        await ctx.close()
        ctx, pg, reqs, errs = await new_page({}, {"anim": {"boot": "off"}, "layout": "glass", "glass": {"stage": "app", "look": "clear"}, "bg": "accent", "pv": 16},
                                             local={"lumen.glscale": "0.834"})
        await pg.wait_for_timeout(1500)
        mg = await pg.evaluate("({layout: Lumen.prefs.layout, glass: Lumen.prefs.glass, bg: Lumen.prefs.bg, cls: document.body.className, scale: localStorage.getItem('lumen.glscale')})")
        check("Einstellung „Glas“ von 1.11 wird zu „Galerie“ (mit Bild, alte Glas-Werte weg)", mg['layout'] == 'galerie' and mg['glass'] is None and mg['bg'] == 'wall:gipfel' and 'layout-galerie' in mg['cls'] and mg['scale'] is None, mg)
        check("keine Seitenfehler (Umstellung)", not errs, errs)
        await ctx.close()
        await b.close()
    print("\n%d Fehler" % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
