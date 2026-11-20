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
  var ha = { state: null, at: 0, busy: false };
  function parse(out) {
    var line = String(out || '').split('\n').filter(function (l) { return /state=/.test(l); }).pop() || '', m = {};
    line.replace(/(\w+)=(\S+)/g, function (_, k, v) { m[k] = v; });
    return m;
  }
  function loadHome(force) {
    if (ha.busy || (!force && ha.at && Date.now() - ha.at < 15000)) return;
    if (!Luna.available()) { ha.state = 'notv'; return; }
    ha.busy = true;
    Luna.exec('if [ -f ' + TVC + ' ]; then sh ' + TVC + ' homeapp status 2>&1; else echo state=notvclean; fi', 15000)
      .then(function (out) { ha.state = parse(out).state || 'notvclean'; }, function () { ha.state = 'error'; })
      .then(function () {
        ha.busy = false;
        ha.at = Date.now();
        if (L.ui && L.ui.refreshOpen) L.ui.refreshOpen();
      });
  }
  function setHome(on) {
    if (!Luna.available()) { L.toast('Geht nur auf dem Fernseher'); return Promise.resolve(); }
    if (ha.busy) return Promise.resolve();
    ha.busy = true;
    L.toast(on ? 'Lumen wird Startseite von webOS …' : 'LG-Startseite wird wiederhergestellt …');
    return Luna.exec('sh ' + TVC + ' homeapp ' + (on ? 'on' : 'off') + ' >/dev/null 2>&1; sh ' + TVC + ' homeapp status 2>&1', 40000)
      .then(function (out) { ha.state = parse(out).state || 'error'; }, function () { ha.state = 'error'; })
      .then(function () {
        ha.busy = false;
        ha.at = Date.now();
        var s = ha.state;
        if (on && s === 'on') L.toast('Erledigt – webOS beendet Lumen nicht mehr im Hintergrund');
        else if (!on && s === 'off') L.toast('LG-Startseite wiederhergestellt');
        else if (s === 'unsupported') L.toast('Auf diesem webOS nicht möglich');
        else if (s === 'notvclean') L.toast('Braucht das tvclean-Update 10');
        else L.toast('Hat nicht geklappt – Protokoll: tvclean.sh log');
        if (L.ui && L.ui.refreshOpen) L.ui.refreshOpen();
      });
  }
  function homeText() {
    switch (ha.state) {
      case 'on': return 'An: Lumen ist die Startseite von webOS. Es bleibt im Speicher, wird beim Hochfahren vorgeladen und beim Öffnen anderer Apps nicht mehr beendet. Ausschalten stellt die LG-Startseite wieder her.';
      case 'off': return 'Lumen tritt in der Speicherverwaltung von webOS an die Stelle der LG-Startseite: webOS beendet Lumen dann nicht mehr im Hintergrund – zurück aus YouTube & Co. ist kein Neustart mehr – und lädt es beim Hochfahren vor. Lässt sich jederzeit zurücknehmen.';
      case 'partial': return 'Nur teilweise eingerichtet – bitte noch einmal einschalten.';
      case 'unsupported': return 'Auf diesem webOS nicht möglich: Die Speicherverwaltung kennt den Eintrag für die Startseite nicht.';
      case 'nonode': return 'Nicht möglich: Auf dem Fernseher fehlt node.';
      case 'notvclean': return 'Braucht tvclean Update 10 – mit dem Lumen-Installer einspielen.';
      case 'notv': return 'Nur auf dem Fernseher.';
      case 'error': return 'Zustand unbekannt (keine Antwort vom Homebrew Channel).';
      default: return 'Wird geprüft …';
    }
  }

  L.system = {
    uninstall: uninstall,
    home: { load: loadHome, set: setHome, state: function () { return ha.state; }, text: homeText, busy: function () { return ha.busy; } }
  };
})(window.Lumen);
