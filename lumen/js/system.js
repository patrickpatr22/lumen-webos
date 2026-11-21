/*
 * Lumen – Eingriffe ins System (über den Homebrew Channel, als root):
 *   - Apps deinstallieren (lange drücken auf eine Kachel → Deinstallieren)
 *   - Lumen als Startseite von webOS (tvclean: homeapp on/off/status)
 */
(function (L) {
  'use strict';
  var TVC = '/var/lib/webosbrew/tvclean/tvclean.sh';

  function okId(id) { return /^[A-Za-z0-9._-]+$/.test(String(id || '')); }

  // ------------------------------------------------------------------
  // App deinstallieren. Erst der normale Weg (wie im LG-Menü), sonst der für selbst installierte
  // Apps; danach warten, bis webOS die App nicht mehr kennt.
  // Ergebnis: Promise mit true (weg) / false (webOS hat abgelehnt).
  // ------------------------------------------------------------------
  function uninstall(app) {
    if (!Luna.available() || !okId(app && app.id)) return Promise.resolve(false);
    var id = app.id;
    var sh = [
      'ID=' + id,
      "q() { luna-send -n 1 \"$1\" \"$2\" </dev/null 2>&1; }",
      'R=$(q luna://com.webos.appInstallService/remove "{\\"id\\":\\"$ID\\"}")',
      "case \"$R\" in *'\"returnValue\":true'*|*'\"returnValue\": true'*) ;; " +
        '*) R="$R | $(q luna://com.webos.appInstallService/dev/remove "{\\"id\\":\\"$ID\\"}")" ;; esac',
      'i=0; while [ $i -lt 30 ]; do',
      '  q luna://com.webos.applicationManager/getAppInfo "{\\"id\\":\\"$ID\\"}" | grep -q \'"appInfo"\' || { echo GONE; exit 0; }',
      '  sleep 1; i=$((i+1))',
      'done',
      'echo "FAIL $R"'
    ].join('\n');
    return Luna.exec(sh, 45000).then(function (out) { return /GONE/.test(String(out)); }, function () { return false; });
  }

  // ------------------------------------------------------------------
  // Lumen als Startseite von webOS
  // ------------------------------------------------------------------
  var ha = { state: null, error: '', src: '', at: 0, busy: false };
  // Ausgabe von „tvclean.sh homeapp …“ lesen: Zustandszeile (key=wert …), error=…, Meldungen [!!]
  function parse(out) {
    var lines = String(out || '').split('\n'), m = {};
    var line = lines.filter(function (l) { return /^state=/.test(l); }).pop() || '';
    line.replace(/(\w+)=(\S+)/g, function (_, k, v) { m[k] = v; });
    lines.forEach(function (l) {
      var e = /^error=(.*)$/.exec(l);
      if (e) m.error = e[1].trim();
      var b = /\[!!\]\s*(?:Hat nicht geklappt|Auf diesem webOS nicht möglich):\s*(.+)$/.exec(l);
      if (b && !m.error) m.error = b[1].trim();
    });
    if (/Unbekannter Befehl/.test(out) && !m.state) m.state = 'notvclean';
    return m;
  }
  function take(m, fallback) {
    ha.state = m.state || fallback;
    ha.error = ha.state === 'on' ? '' : (m.error || '');
    ha.src = m.src || '';
  }
  function finish() {
    ha.busy = false;
    ha.at = Date.now();
    if (L.ui && L.ui.refreshOpen) L.ui.refreshOpen();
  }
  function loadHome(force) {
    if (ha.busy || (!force && ha.at && Date.now() - ha.at < 15000)) return;
    if (!Luna.available()) { ha.state = 'notv'; return; }
    ha.busy = true;
    Luna.exec('if [ -f ' + TVC + ' ]; then sh ' + TVC + ' homeapp status 2>&1; else echo state=notvclean; fi', 15000)
      .then(function (out) { take(parse(out), 'notvclean'); },
        function (e) { ha.state = 'error'; ha.error = 'Homebrew Channel: ' + ((e && e.message) || 'keine Antwort'); })
      .then(finish);
  }
  function setHome(on) {
    if (!Luna.available()) { L.toast('Geht nur auf dem Fernseher'); return Promise.resolve(); }
    if (ha.busy) return Promise.resolve();
    ha.busy = true;
    L.toast(on ? 'Lumen wird Startseite von webOS …' : 'LG-Startseite wird wiederhergestellt …');
    // Ausgabe behalten: die Meldung von „homeapp on/off“ und danach den Zustand mit dem letzten Fehler
    var cmd = 'if [ -f ' + TVC + ' ]; then sh ' + TVC + ' homeapp ' + (on ? 'on' : 'off') + ' 2>&1; ' +
      'sh ' + TVC + ' homeapp status 2>&1; else echo state=notvclean; fi';
    return Luna.exec(cmd, 40000)
      .then(function (out) { take(parse(out), 'error'); },
        function (e) { ha.state = 'error'; ha.error = 'Homebrew Channel: ' + ((e && e.message) || 'keine Antwort'); })
      .then(function () {
        var s = ha.state;
        if (on && s === 'on') L.toast('Erledigt – webOS beendet Lumen nicht mehr im Hintergrund');
        else if (on && s === 'replaced') L.toast('Noch nach der alten Art eingerichtet – Grund unter dem Schalter');
        else if (!on && s === 'off') L.toast('LG-Startseite wiederhergestellt');
        else if (s === 'unsupported') L.toast('Auf diesem webOS nicht möglich – Grund unter dem Schalter');
        else if (s === 'notvclean') L.toast('Braucht das tvclean-Update 12');
        else L.toast('Hat nicht geklappt – der Grund steht unter dem Schalter');
        finish();
      });
  }
  function homeText() {
    var t;
    switch (ha.state) {
      case 'on': t = 'An: Lumen bleibt im Speicher, wird beim Hochfahren vorgeladen und beim Öffnen anderer Apps nicht mehr beendet. Die LG-Startseite bleibt daneben bereit, damit der Wechsel zu Lumen beim Einschalten unsichtbar bleibt. Ausschalten stellt die Einstellungen von LG wieder her.'; break;
      case 'off': t = 'Lumen bekommt in der Speicherverwaltung von webOS dieselbe Behandlung wie die LG-Startseite: webOS beendet Lumen dann nicht mehr im Hintergrund – zurück aus YouTube & Co. ist kein Neustart mehr – und lädt es beim Hochfahren vor. Lässt sich jederzeit zurücknehmen.'; break;
      case 'replaced': t = 'Noch nach der alten Art eingerichtet: Die LG-Startseite ist aus dem Speicher verdrängt, deshalb sieht man sie beim Einschalten kurz. Einmal aus- und wieder einschalten stellt es um.'; break;
      case 'unsupported': t = 'Auf diesem webOS nicht möglich: Die Speicherverwaltung kennt den Eintrag für die Startseite nicht.'; break;
      case 'nonode': t = 'Nicht möglich: Auf dem Fernseher fehlt node.'; break;
      case 'notvclean': t = 'Braucht tvclean Update 12 – mit dem Lumen-Installer einspielen.'; break;
      case 'notv': t = 'Nur auf dem Fernseher.'; break;
      case 'error': t = 'Zustand unbekannt.'; break;
      default: return 'Wird geprüft …';
    }
    if (ha.error) t += ' Letzter Fehler: ' + ha.error;
    else if (ha.state === 'on' && ha.src === 'live') t += ' (Direkt bei webOS nachgeprüft.)';
    return t;
  }

  L.system = {
    uninstall: uninstall,
    home: { load: loadHome, set: setHome, state: function () { return ha.state; }, error: function () { return ha.error; }, text: homeText, busy: function () { return ha.busy; } }
  };
})(window.Lumen);
