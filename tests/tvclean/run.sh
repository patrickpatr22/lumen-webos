#!/bin/sh
# Testlauf: $1 = Shell (z. B. "busybox sh" oder dash), $2 = "nonode" für sed-Ersatzweg
SH=${1:-busybox sh}
T="$(cd "$(dirname "$0")" && pwd)/work"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir -p "$T"
FR=$T/root
BIN=$T/bin
sh "$(dirname "$T")/mkenv.sh" >/dev/null
export TVC_ROOT=$FR TVC_PROC_MOUNTS=$T/mounts TVC_MOUNT=$BIN/mount TVC_UMOUNT=$BIN/umount
export PATH="$BIN:$PATH"
export TVC_CONFIGD_DB=$T/configd_db.json TVC_CONFIGD_FACTORY=$T/configd_factory_db.json
export TVC_REFRESH_STATE=$T/refresh.state; rm -f $T/refresh.state $T/fg-none.log $T/fg.log
[ "${2:-}" = nonode ] && export TVC_NODE=none
TV="$SH $FR/var/lib/webosbrew/tvclean/tvclean.sh"
CONF=$FR/var/lib/webosbrew/tvclean/tvclean.conf
PASS=0; FAIL=0
t() { if eval "$2"; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "FAIL: $1"; fi; }
validjson() { node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$1" 2>/dev/null; }

echo "===== $SH ${2:-} ====="
echo "--- check"
$TV check; t "check meldet Devmode" "$TV check | grep -q 'Developer-Mode-App ist installiert'"
echo "--- apps"
$TV apps | head -12
t "apps listet Launcher" "$TV apps | grep -q com.free.launcher"

# Konfiguration setzen (mit Windows-Zeilenenden!)
sed -i \
  -e 's/^LAUNCHER_ID=""/LAUNCHER_ID="com.free.launcher"/' \
  -e 's/^HIDE_APPS="/HIDE_APPS="com.webos.app.discovery com.webos.app.lgchannels\n  com.webos.app.home bogus.app com.webos.app.hdmi1/' \
  -e 's/^REMOVE_APPS="/REMOVE_APPS="netflix com.webos.app.discovery com.palmdts.devmode/' \
  -e 's/^EXTRA_HOSTS="/EXTRA_HOSTS="ads.example.com bad_domain/' "$CONF"
sed -i 's/$/\r/' "$CONF"

# HBC hat beim Booten schon eine eigene hosts eingehängt
printf '127.0.0.1 localhost\n127.0.0.1 snu.lge.com\n' > $T/hbc_hosts
$BIN/mount --bind $T/hbc_hosts $FR/etc/hosts

echo "--- install"
$TV install
t "Links angelegt" "[ -L $FR/var/lib/webosbrew/init.d/10-tvclean-hosts ] && [ -L $FR/var/lib/webosbrew/init.d/30-tvclean-launcher ]"
t "Neustart-Hook verlinkt" "[ -L $FR/var/lib/webosbrew/init.d/50-tvclean-refresh ]"
t "webOS-Neustart erst nach 72 h (4320 min)" "[ \$(cat $T/qbd.min) = 4320 ] && grep -q 'qbd/setResetTime {\"timeMin\":4320}' $T/luna.calls"
t "status zeigt Neustart-Grenze" "$TV status | grep -q 'webOS-Neustart: 72 h Betrieb (qbd: 4320 min)'"
t "block_updates gesetzt" "[ -f $FR/var/luna/preferences/webosbrew_block_updates ]"
t "hosts enthält Marker" "grep -q '>>> tvclean >>>' $FR/etc/hosts"
t "hosts behält HBC-Eintrag" "grep -q '127.0.0.1 snu.lge.com' $FR/etc/hosts"
t "hosts sperrt lgsmartad" "grep -q '^0.0.0.0 info.lgsmartad.com' $FR/etc/hosts"
t "hosts sperrt ThinQ" "grep -q '^0.0.0.0 api.lgtviot.com' $FR/etc/hosts"
t "hosts EXTRA ok" "grep -q '^0.0.0.0 ads.example.com' $FR/etc/hosts"
t "hosts ungültige Domain verworfen" "! grep -q 'bad_domain' $FR/etc/hosts"
t "hosts keine \\r" "! grep -q \"\$(printf '\\r')\" $FR/etc/hosts"
t "discovery ausgeblendet+gültig" "grep -q '\"visible\": false' $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json && validjson $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json"
t "lgchannels ausgeblendet+gültig" "grep -Eq '\"visible\": ?false' $FR/usr/palm/applications/com.webos.app.lgchannels/appinfo.json && ! grep -q '\"visible\": *true' $FR/usr/palm/applications/com.webos.app.lgchannels/appinfo.json && validjson $FR/usr/palm/applications/com.webos.app.lgchannels/appinfo.json"
t "home geschützt" "! grep -q visible $FR/usr/palm/applications/com.webos.app.home/appinfo.json"
t "Launcher-Datei unverändert (Wächter-Modus)" "cmp -s $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json.ORIG"
t "Launcher NICHT als Eingang (Standard)" "! grep -q com.free.launcher $T/eim.registered 2>/dev/null"
t "deleteDevice aufgerufen" "grep -q 'eim/deleteDevice' $T/luna.calls"
t "Home-Wächter läuft" "[ -f $FR/var/lib/webosbrew/tvclean/state/homewatch.pid ] && kill -0 \$(cat $FR/var/lib/webosbrew/tvclean/state/homewatch.pid)"
sleep 1.5
t "keine Aktion, solange eine App läuft" "[ ! -s $T/launched ]"
echo com.webos.app.home > $T/fg.current
sleep 2
t "Home → Launcher gestartet" "[ \$(grep -c com.free.launcher $T/launched 2>/dev/null) = 1 ]"
t "Launcher jetzt im Vordergrund" "[ \$(cat $T/fg.current) = com.free.launcher ]"
sleep 1.5
t "kein unnötiger zweiter Start" "[ \$(grep -c com.free.launcher $T/launched) = 1 ]"
echo youtube.leanback.v4 > $T/fg.current; sleep 1
echo com.webos.app.home > $T/fg.current; sleep 2
t "erneutes Home → wieder Launcher" "[ \$(grep -c com.free.launcher $T/launched) = 2 ]"
echo "--- Home holt sich den Fokus zurück (Wiederholung mit wachsender Pause)"
touch $T/home.sticky
echo com.webos.app.home > $T/fg.current
sleep 6
N=$(grep -c com.free.launcher $T/launched)
t "Wiederholungen ohne Dauerfeuer (2 < $N <= 5)" "[ $N -gt 2 ] && [ $N -le 5 ]"
t "Wiederholung protokolliert" "grep -q 'erneut geöffnet' $FR/var/lib/webosbrew/tvclean/state/tvclean.log"
rm -f $T/home.sticky
echo "--- Start schlägt fehl"
echo netflix > $T/fg.current; sleep 1; : > $T/launched
touch $T/launch.fail
echo com.webos.app.home > $T/fg.current
sleep 2
t "Fehler protokolliert" "grep -q 'fehlgeschlagen' $FR/var/lib/webosbrew/tvclean/state/tvclean.log"
rm -f $T/launch.fail
sleep 6
t "nach Fehler doch noch geöffnet" "[ \$(cat $T/fg.current) = com.free.launcher ]"
echo "--- Kurzbefehle"
t "Kurzbefehle verlinkt" "[ -L $FR/home/root/go-home ] && [ -L $FR/home/root/go-inputs ] && [ -L $FR/home/root/go-settings ]"
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
$SH $FR/home/root/go-inputs
t "go-inputs: sofort Launcher mit focus=inputs,key=source" "grep -q '\"params\":{\"focus\":\"inputs\",\"key\":\"source\"}' $T/luna.calls && [ \$(cat $T/fg.current) = com.free.launcher ]"
t "go-inputs: keine Umwege (nur ein luna-Aufruf, kein Bild)" "[ \$(wc -l < $T/luna.calls) = 1 ] && [ ! -s $T/capture.calls ]"
echo "--- Source-Taste mit Lumen-Leiste"
mkdir -p $FR/var/lib/webosbrew/lumen; touch $FR/var/lib/webosbrew/lumen/leiste.on
echo netflix > $T/fg.current; : > $T/luna.calls
$SH $FR/home/root/go-inputs
t "Leiste nicht installiert: Lumen wie gehabt" "grep -q '\"focus\":\"inputs\"' $T/luna.calls && ! grep -q 'launch {\"id\":\"de.lumenhome.leiste' $T/luna.calls"
BARDIR=$FR/media/developer/apps/usr/palm/applications/de.lumenhome.leiste
mkdir -p $BARDIR && echo '{"id":"de.lumenhome.leiste"}' > $BARDIR/appinfo.json
echo com.webos.app.hdmi2 > $T/fg.current; : > $T/luna.calls
$SH $FR/home/root/go-inputs
t "Leiste installiert, HDMI läuft: Leiste mit from=hdmi2" "grep -q 'launch {\"id\":\"de.lumenhome.leiste\",\"params\":{\"from\":\"com.webos.app.hdmi2\"}}' $T/luna.calls && ! grep -q '\"focus\":\"inputs\"' $T/luna.calls"
t "Leiste: params sind gültiges JSON" "grep 'applicationManager/launch' $T/luna.calls | tail -n1 | sed 's/.*launch //' | node -e 'JSON.parse(require(\"fs\").readFileSync(0,\"utf8\"))'"
echo com.free.launcher > $T/fg.current; : > $T/luna.calls
$SH $FR/home/root/go-inputs
t "Leiste: in Lumen selbst springt Source in die Eingänge" "grep -q '\"focus\":\"inputs\"' $T/luna.calls && ! grep -q 'launch {\"id\":\"de.lumenhome.leiste' $T/luna.calls"
rm -f $FR/var/lib/webosbrew/lumen/leiste.on
echo netflix > $T/fg.current; : > $T/luna.calls
$SH $FR/home/root/go-inputs
t "Leiste ausgeschaltet: wieder Lumen" "grep -q '\"focus\":\"inputs\"' $T/luna.calls && ! grep -q 'launch {\"id\":\"de.lumenhome.leiste' $T/luna.calls"
rm -rf $BARDIR
echo "--- Einstellungen-Taste (go-settings)"
echo netflix > $T/fg.current; : > $T/luna.calls
$SH $FR/home/root/go-settings
t "go-settings ohne Leiste: normale TV-Einstellungen" "grep -q 'launch {\"id\":\"com.palm.app.settings\"}' $T/luna.calls"
mkdir -p $BARDIR && echo '{"id":"de.lumenhome.leiste"}' > $BARDIR/appinfo.json
echo com.webos.app.hdmi4 > $T/fg.current; : > $T/luna.calls
$SH $FR/home/root/go-settings
t "go-settings mit Leiste: Schnelleinstellungen über dem Bild" "grep -q 'launch {\"id\":\"de.lumenhome.leiste\",\"params\":{\"mode\":\"settings\",\"from\":\"com.webos.app.hdmi4\"}}' $T/luna.calls"
t "go-settings: params sind gültiges JSON" "grep 'applicationManager/launch' $T/luna.calls | tail -n1 | sed 's/.*launch //' | node -e 'JSON.parse(require(\"fs\").readFileSync(0,\"utf8\"))'"
rm -rf $BARDIR
echo "--- Home-Taste mit Vorschaubild"
export TVC_TMP=$T
export TVC_FG_LOG=$T/fg-none.log
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls; rm -rf $FR/var/lib/webosbrew/lumen
$SH $FR/home/root/go-home
t "go-home ohne Schalter: kein Bild, focus=apps" "grep -q '\"params\":{\"focus\":\"apps\"}' $T/luna.calls && [ ! -s $T/capture.calls ] && [ \$(cat $T/fg.current) = com.free.launcher ]"
mkdir -p $FR/var/lib/webosbrew/lumen; touch $FR/var/lib/webosbrew/lumen/autoshot.on
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: Bild dauerhaft gespeichert und gespiegelt" "[ -s $FR/var/lib/webosbrew/lumen/shots/netflix.jpg ] && [ -s $FR/media/developer/apps/usr/palm/applications/com.free.launcher/cache/shots/netflix.jpg ] && [ ! -e $T/lumen-shot.jpg ]"
t "go-home: Lumen erfährt vom frischen Bild" "grep -q '\"focus\":\"apps\",\"shot\":\"netflix\",\"t\":\"[0-9]*\"' $T/luna.calls"
t "go-home: params sind gültiges JSON" "grep 'applicationManager/launch' $T/luna.calls | tail -n1 | sed 's/.*launch //' | node -e 'JSON.parse(require(\"fs\").readFileSync(0,\"utf8\"))'"
echo youtube.leanback.v4 > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
$SH $FR/home/root/go-home
t "go-home: fast leeres Bild (Kopierschutz) wird verworfen" "[ ! -e $FR/var/lib/webosbrew/lumen/shots/youtube.leanback.v4.jpg ] && grep -q '\"params\":{\"focus\":\"apps\"}' $T/luna.calls"
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls; touch $T/capture.fail1
SHOT_MAX_AGE=0 SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: Ersatzdienst tv.capture" "[ \$(wc -l < $T/capture.calls) = 2 ] && grep -q 'tv.capture' $T/capture.calls && grep -q '\"shot\":\"netflix\"' $T/luna.calls"
rm -f $T/capture.fail1
touch $FR/var/lib/webosbrew/lumen/shots/netflix.pin
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: festgehaltenes Bild bleibt" "[ ! -s $T/capture.calls ] && ! grep -q shot $T/luna.calls"
echo com.free.launcher > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home aus Lumen heraus: kein Bild" "[ ! -s $T/capture.calls ] && grep -q 'focus.*apps' $T/luna.calls"
echo 'evil;id' > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: ungültige App-ID wird ignoriert" "[ ! -s $T/capture.calls ] && ! ls $FR/var/lib/webosbrew/lumen/shots | grep -q evil"
echo "--- go-home schneller"
rm -f $FR/var/lib/webosbrew/lumen/shots/netflix.pin
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: Bild jünger als 60 s → keine Aufnahme, sofort Lumen" "[ ! -s $T/capture.calls ] && grep -q '\"params\":{\"focus\":\"apps\"}' $T/luna.calls"
touch -d '10 minutes ago' $FR/var/lib/webosbrew/lumen/shots/netflix.jpg
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: zuletzt erfolgreicher Dienst zuerst (ein Aufruf)" "[ \$(wc -l < $T/capture.calls) = 1 ] && grep -q tv.capture $T/capture.calls && grep -q '\"shot\":\"netflix\"' $T/luna.calls"
t "go-home: Lumen-Start vor dem dauerhaften Speichern, Bild trotzdem da" "[ -s $FR/var/lib/webosbrew/lumen/shots/netflix.jpg ] && [ ! -e $T/lumen-shot.jpg ]"
export TVC_FG_LOG=$T/fg.log
echo "$(( $(date +%s) - 5 )) spotify-beehive" > $T/fg.log
echo netflix > $T/fg.current; : > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: Vordergrund aus dem Wächter-Verlauf (kein luna-Aufruf dafür)" "! grep -q getForegroundAppInfo $T/luna.calls && grep -q '\"shot\":\"spotify-beehive\"' $T/luna.calls"
echo "$(date +%s) youtube.leanback.v4" > $T/fg.log
: > $T/luna.calls; : > $T/capture.calls
SHOT_MIN_BYTES=4 $SH $FR/home/root/go-home
t "go-home: gerade gewechselt → doch beim App-Manager nachfragen" "grep -q getForegroundAppInfo $T/luna.calls"
unset TVC_FG_LOG                      # der Wächter (apply) soll wieder ins normale Protokoll schreiben
rm -rf $FR/var/lib/webosbrew/lumen
echo "--- webOS-Neustart: nicht verfügbar / aus"
touch $T/qbd.unsupported; rm -f $T/qbd.min; : > $T/luna.calls
$TV apply >/dev/null
t "nicht verfügbar: genau ein Versuch, protokolliert" "[ \$(grep -c setResetTime $T/luna.calls) = 1 ] && grep -q 'setResetTime nicht verfügbar' $FR/var/lib/webosbrew/tvclean/state/tvclean.log"
t "status: nicht einstellbar" "$TV status | grep -q 'nicht einstellbar'"
rm -f $T/qbd.unsupported
echo 'REFRESH_HOURS=0' >> "$CONF"; : > $T/luna.calls
$TV apply >/dev/null
t "REFRESH_HOURS=0: webOS-Vorgabe, kein Aufruf" "! grep -q setResetTime $T/luna.calls && $TV status | grep -q 'webOS-Vorgabe'"
sed -i '/^REFRESH_HOURS=0/d' "$CONF"
$TV apply >/dev/null
echo "--- watch-Befehl (gekürzt)"
WATCH_OUT=$(timeout 3 $TV watch 2>&1)
echo "$WATCH_OUT" | head -4
t "watch zeigt Vordergrund-App" "echo \"$WATCH_OUT\" | grep -q com.free.launcher"
t "Originale unverändert" "cmp -s $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json.__m0 $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json.ORIG"

echo "--- apply (Idempotenz)"
M1=$(wc -l < $T/mounts)
$TV apply >/dev/null
M2=$(wc -l < $T/mounts)
t "apply hängt nichts doppelt ein ($M1/$M2)" "[ $M1 = $M2 ]"
WATCH=$(for p in /proc/[0-9]*; do tr '\0' '\n' 2>/dev/null < $p/environ | grep -qx TVCLEAN_HOMEWATCH=1 && cat $p/cmdline 2>/dev/null | tr '\0' ' ' && echo; done | grep -c "homewatch-run")
t "genau ein Wächter nach apply ($WATCH)" "[ $WATCH = 1 ]"
t "hosts kein doppelter Block" "[ \$(grep -c '>>> tvclean >>>' $FR/etc/hosts) = 1 ]"

echo "--- lgchannels wieder einblenden"
sed -i 's/ com.webos.app.lgchannels//' "$CONF"
sed -i 's/^EXTRA_HOSTS="ads.example.com/EXTRA_HOSTS="ads2.example.com/' "$CONF"
$TV apply >/dev/null
t "lgchannels wieder original" "cmp -s $FR/usr/palm/applications/com.webos.app.lgchannels/appinfo.json $FR/usr/palm/applications/com.webos.app.lgchannels/appinfo.json.ORIG"
t "discovery weiter ausgeblendet" "grep -q '\"visible\": false' $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json"
t "hosts in place aktualisiert" "grep -q 'ads2.example.com' $FR/etc/hosts && ! grep -q ' ads.example.com' $FR/etc/hosts"

echo "--- remove -y"
$TV remove -y
t "netflix entfernt" "[ ! -d $FR/media/cryptofs/apps/usr/palm/applications/netflix ]"
t "devmode entfernt" "[ ! -d $FR/media/cryptofs/apps/usr/palm/applications/com.palmdts.devmode ]"
t "discovery (System) nicht entfernt" "[ -d $FR/usr/palm/applications/com.webos.app.discovery ]"

echo "--- status"
$TV status

echo "--- Neustart simulieren"
# alle Mounts lösen (umgekehrte Reihenfolge)
tac $T/mounts | while read -r _ tgt _; do $BIN/umount "$tgt"; done
t "nach 'Neustart' alles original" "cmp -s $FR/etc/hosts $FR/etc/hosts.ORIG && cmp -s $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json.ORIG"
for p in /proc/[0-9]*; do tr '\0' '\n' 2>/dev/null < $p/environ | grep -qx TVCLEAN_HOMEWATCH=1 && kill ${p##*/} 2>/dev/null; done
sleep 0.5
rm -f $T/eim.ready $T/eim.registered $T/launched
$BIN/mount --bind $T/hbc_hosts $FR/etc/hosts            # HBC zuerst
( sleep 3; touch $T/eim.ready ) &                          # eim kommt erst später hoch
rm -f $T/qbd.min; touch $T/qbd.notyet                        # qbd beim ersten Versuch noch nicht da
TVC_REG_TRIES=10 TVC_REG_WAIT=1 TVC_RF_WAIT=1 busybox run-parts $FR/var/lib/webosbrew/init.d
echo "run-parts exit: $?"
t "Boot: hosts aktiv" "grep -q '^0.0.0.0 info.lgsmartad.com' $FR/etc/hosts"
t "Boot: discovery ausgeblendet" "grep -q '\"visible\": false' $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json"
t "Boot: Launcher-Datei unverändert" "! grep -q supportGIP $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json"
sleep 6
t "Boot: Neustart-Grenze nach Wiederholung gesetzt" "[ \$(cat $T/qbd.min 2>/dev/null) = 4320 ]"
t "Boot: kein Eingang registriert (Standard)" "! grep -q com.free.launcher $T/eim.registered 2>/dev/null"
t "Boot: Wächter läuft" "kill -0 \$(cat $FR/var/lib/webosbrew/tvclean/state/homewatch.pid)"
echo com.webos.app.home > $T/fg.current
sleep 2
t "Boot: Home beim Einschalten → Launcher" "grep -q com.free.launcher $T/launched 2>/dev/null"
echo "--- Eingangs-Modus (LAUNCHER_AS_INPUT=1)"
echo 'LAUNCHER_AS_INPUT=1' >> "$CONF"
touch $T/eim.ready
$TV apply >/dev/null
t "Eingangs-Modus: registriert" "grep -q com.free.launcher $T/eim.registered"
t "Eingangs-Modus: supportGIP ergänzt + gültig" "grep -q '\"supportGIP\": true' $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json && validjson $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json"
sed -i '/^LAUNCHER_AS_INPUT=1/d' "$CONF"
$TV apply >/dev/null
t "zurück im Wächter-Modus: abgemeldet" "! grep -q com.free.launcher $T/eim.registered"

echo "--- Home-App-Modus (Lumen als Startseite von webOS)"
HA_BAK=$FR/var/lib/webosbrew/tvclean/state/homeapp.backup.json
HA_ERR=$FR/var/lib/webosbrew/tvclean/state/homeapp.err
TLOG=$FR/var/lib/webosbrew/tvclean/state/tvclean.log
FAC=$T/configd_factory_db.json
# gültiger Wert wie bei configd: Factory-Datei gewinnt vor configd_db.json
cfg_() { node -e "var fs=require('fs');function r(f){try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){return {}}}
var m=r('$T/configd_db.json'),f=r('$FAC'),n='$1',i=n.lastIndexOf('.'),c=n.slice(0,i),k=n.slice(i+1);
var v=f[c]&&k in f[c]?f[c][k]:m[c]?m[c][k]:undefined;console.log(JSON.stringify(v))"; }
fac_() { node -e "var f={};try{f=JSON.parse(require('fs').readFileSync('$FAC','utf8'))}catch(e){};console.log(JSON.stringify($1))"; }
ORIG_KEEP='["com.webos.app.home","com.webos.app.livetv"]'
ORIG_LIST='[{"id":"com.webos.app.home","preloadMode":"full","isEnabled":true},{"id":"netflix","preloadMode":"partial","isEnabled":true}]'
BOTH_LIST='[{"id":"com.webos.app.home","preloadMode":"full","isEnabled":true},{"id":"com.free.launcher","preloadMode":"partial","isEnabled":true},{"id":"netflix","preloadMode":"partial","isEnabled":true}]'
if [ "${2:-}" = nonode ]; then
  t "ohne node: Status sagt es" "$TV homeapp status | grep -q 'state=nonode'"
  $TV homeapp on >/dev/null; t "ohne node: an geht nicht, nichts geändert" "cmp -s $T/configd_db.json $T/configd_db.orig.json && [ ! -e $FAC ] && [ ! -e $HA_BAK ]"
else
  t "Status vorher: aus, LG-Startseite, direkt bei webOS gelesen" "$TV homeapp status | grep -q 'state=off keep=lg group=com.webos.app.home preload=lg:full backup=no src=live junk=no'"
  : > $T/luna.calls; : > $T/systemctl.calls
  $TV homeapp on >/dev/null; rc=$?
  t "an: Erfolg" "[ $rc = 0 ] && [ ! -e $HA_ERR ]"
  t "an: einzelne Schlüssel mit vollem Namen gesetzt (nicht die ganze Kategorie)" "grep 'setConfigs' $T/luna.calls | grep -q '\"com.webos.memorymanager.KeepOnLaunchEx\"' && ! grep 'setConfigs' $T/luna.calls | grep -q '\"com.webos.memorymanager\":{'"
  t "an: configd_db.json bleibt unberührt (webOS schreibt dort nicht)" "cmp -s $T/configd_db.json $T/configd_db.orig.json"
  t "an: Lumen zusätzlich zur LG-Startseite in KeepOnLaunchEx und HomeGroup" "[ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '[\"com.webos.app.home\",\"com.webos.app.livetv\",\"com.free.launcher\"]' ] && [ \"\$(cfg_ com.webos.memorymanager.HomeGroup)\" = '[\"com.webos.app.home\",\"com.free.launcher\"]' ]"
  t "an: übrige Speicher-Einstellungen unverändert" "[ \"\$(cfg_ com.webos.memorymanager.LowMemThreshold)\" = 120 ]"
  t "an: LG-Startseite bleibt vorgeladen, Lumen dahinter (partial), Netflix unverändert" "[ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$BOTH_LIST' ]"
  t "an: kein Eintrag unter falschem Namen (Kategorie com.webos)" "[ \"\$(fac_ 'f[\"com.webos\"]')\" = '' ] || [ \"\$(fac_ 'f[\"com.webos\"]')\" = 'undefined' ]"
  t "an: Dienste neu gestartet, LG-Startseite NICHT geschlossen" "grep -q 'restart memchute.service' $T/systemctl.calls && grep -q 'restart preload-manager.service' $T/systemctl.calls && ! grep -q 'closeByAppId' $T/luna.calls"
  t "an: Sicherung mit den LG-Werten angelegt, HOMEAPP=1 gemerkt" "[ -s $HA_BAK ] && grep -q 'com.webos.app.home' $HA_BAK && grep -q '^HOMEAPP=1' $CONF"
  t "Status: an (live), beide im Speicher" "$TV homeapp status | grep -q 'state=on keep=both group=com.webos.app.home,com.free.launcher preload=lumen:partial,lg:full backup=yes src=live junk=no' && $TV status | grep -q 'Startseite von webOS: an'"
  touch $T/configd.noget
  t "Status ohne getConfigs: aus beiden Dateien zusammengesetzt, trotzdem an" "$TV homeapp status | grep -q 'state=on keep=both.*src=files'"
  rm -f $T/configd.noget
  : > $T/systemctl.calls; $TV homeapp on >/dev/null
  t "nochmal an: nichts neu gestartet" "[ ! -s $T/systemctl.calls ]"
  $TV homeapp off >/dev/null; rc=$?
  t "aus: eigene Einträge gelöscht, es gilt wieder LG" "[ $rc = 0 ] && [ \"\$(fac_ 'f[\"com.webos.memorymanager\"]')\" = '' -o \"\$(fac_ 'f[\"com.webos.memorymanager\"]')\" = 'undefined' ] && [ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '$ORIG_KEEP' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$ORIG_LIST' ]"
  t "aus: Sicherung weg, HOMEAPP=0, Status aus" "[ ! -e $HA_BAK ] && grep -q '^HOMEAPP=0' $CONF && $TV homeapp status | grep -q '^state=off keep=lg'"
  # Zustand nach Update 10 nachstellen: ganze Kategorie unter falschem Namen, Vorladen schon richtig
  node -e "var o=JSON.parse(require('fs').readFileSync('$T/configd_db.orig.json','utf8'));var m=JSON.parse(JSON.stringify(o['com.webos.memorymanager']));m.KeepOnLaunchEx=['com.free.launcher','com.webos.app.livetv'];m.HomeGroup=['com.free.launcher'];
require('fs').writeFileSync('$FAC',JSON.stringify({'com.webos':{memorymanager:m},'com.webos.service.preloadmanager':{supportAppList:[{id:'com.free.launcher',preloadMode:'partial',isEnabled:true},{id:'netflix',preloadMode:'partial',isEnabled:true}]},'com.webos.service.config':{usrDefined:['com.webos.memorymanager','com.webos.service.preloadmanager.supportAppList']}}));
require('fs').writeFileSync('$HA_BAK',JSON.stringify({KeepOnLaunchEx:o['com.webos.memorymanager'].KeepOnLaunchEx,HomeGroup:o['com.webos.memorymanager'].HomeGroup,supportAppList:o['com.webos.service.preloadmanager'].supportAppList}))"
  t "nach Update 10: Status erkennt halbe Einrichtung und Fehleintrag" "$TV homeapp status | grep -q 'state=off keep=lg group=com.webos.app.home preload=lumen:partial backup=yes src=live junk=yes'"
  : > $T/systemctl.calls
  $TV homeapp on >/dev/null; rc=$?
  t "nach Update 10: an repariert es – Fehleintrag weg, beide gültig, LG wieder vorgeladen" "[ $rc = 0 ] && [ \"\$(fac_ 'f[\"com.webos\"]')\" = '' -o \"\$(fac_ 'f[\"com.webos\"]')\" = 'undefined' ] && [ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '[\"com.webos.app.home\",\"com.webos.app.livetv\",\"com.free.launcher\"]' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$BOTH_LIST' ] && grep -q 'alten Fehleintrag (Update 10) entfernt' $TLOG && grep -q 'restart memchute.service' $T/systemctl.calls"
  t "nach Update 10: Sicherung blieb die von LG" "grep -q 'com.webos.app.home' $HA_BAK"
  $TV homeapp off >/dev/null
  t "nach Update 10: aus stellt genau LG wieder her" "[ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '$ORIG_KEEP' ] && [ \"\$(cfg_ com.webos.memorymanager.HomeGroup)\" = '[\"com.webos.app.home\"]' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$ORIG_LIST' ]"
  # Zustand nach Update 11 nachstellen: Lumen hat die LG-Startseite verdrängt (beim Einschalten 2–3 s LG sichtbar)
  node -e "var o=JSON.parse(require('fs').readFileSync('$T/configd_db.orig.json','utf8'));
require('fs').writeFileSync('$FAC',JSON.stringify({'com.webos.memorymanager':{KeepOnLaunchEx:['com.free.launcher','com.webos.app.livetv'],HomeGroup:['com.free.launcher']},'com.webos.service.preloadmanager':{supportAppList:[{id:'com.free.launcher',preloadMode:'partial',isEnabled:true},{id:'netflix',preloadMode:'partial',isEnabled:true}]},'com.webos.service.config':{usrDefined:['com.webos.memorymanager.KeepOnLaunchEx','com.webos.memorymanager.HomeGroup','com.webos.service.preloadmanager.supportAppList']}}));
require('fs').writeFileSync('$HA_BAK',JSON.stringify({KeepOnLaunchEx:o['com.webos.memorymanager'].KeepOnLaunchEx,HomeGroup:o['com.webos.memorymanager'].HomeGroup,supportAppList:o['com.webos.service.preloadmanager'].supportAppList}))"
  sed -i 's/^HOMEAPP=.*/HOMEAPP=1/' $CONF
  t "nach Update 11: Status „verdrängt“" "$TV homeapp status | grep -q 'state=replaced keep=lumen group=com.free.launcher preload=lumen:partial backup=yes'"
  : > $T/systemctl.calls
  $TV apply >/dev/null
  t "Einspielen (apply) mit HOMEAPP=1 stellt um: beide im Speicher, LG wieder vorgeladen" "$TV homeapp status | grep -q '^state=on keep=both' && [ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '[\"com.webos.app.home\",\"com.webos.app.livetv\",\"com.free.launcher\"]' ] && [ \"\$(cfg_ com.webos.memorymanager.HomeGroup)\" = '[\"com.webos.app.home\",\"com.free.launcher\"]' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$BOTH_LIST' ] && grep -q 'restart preload-manager.service' $T/systemctl.calls"
  : > $T/systemctl.calls; $TV apply >/dev/null
  t "nochmal einspielen: nichts neu gestartet" "[ ! -s $T/systemctl.calls ]"
  # verdrängt, aber Sicherung fehlt: LG-Werte aus der Systemschicht
  $TV homeapp off >/dev/null; rm -f $HA_BAK
  node -e "require('fs').writeFileSync('$FAC',JSON.stringify({'com.webos.memorymanager':{KeepOnLaunchEx:['com.free.launcher','com.webos.app.livetv'],HomeGroup:['com.free.launcher']},'com.webos.service.preloadmanager':{supportAppList:[{id:'com.free.launcher',preloadMode:'partial',isEnabled:true},{id:'netflix',preloadMode:'partial',isEnabled:true}]}}))"
  $TV homeapp on >/dev/null
  t "verdrängt ohne Sicherung: LG-Startseite aus der Systemschicht zurück, Sicherung = LG" "[ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '[\"com.webos.app.home\",\"com.webos.app.livetv\",\"com.free.launcher\"]' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$BOTH_LIST' ] && grep -q '\"preloadMode\":\"full\"' $HA_BAK && ! grep -q com.free.launcher $HA_BAK"
  $TV homeapp off >/dev/null
  t "… und aus stellt genau LG wieder her" "[ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '$ORIG_KEEP' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$ORIG_LIST' ] && grep -q '^HOMEAPP=0' $CONF"
  # configd sagt ja, übernimmt aber nichts → ehrlich als Fehler melden, Grund für Lumen
  touch $T/configd.ignore; : > $T/systemctl.calls
  OUT=$($TV homeapp on); rc=$?
  t "webOS übernimmt nicht: Fehler statt „erledigt“, nichts neu gestartet" "[ $rc = 1 ] && echo \"\$OUT\" | grep -q 'Hat nicht geklappt: eingetragen, aber webOS meldet weiterhin' && [ ! -s $T/systemctl.calls ] && grep -q '^HOMEAPP=0' $CONF"
  t "webOS übernimmt nicht: Status liefert den Grund (error=)" "$TV homeapp status | grep -q '^error=eingetragen, aber webOS meldet weiterhin: state=off'"
  $TV homeapp on >/dev/null
  t "gleicher Fehler zweimal: nur einmal im Protokoll" "[ \$(grep -c 'webOS meldet weiterhin' $TLOG) = 1 ]"
  rm -f $T/configd.ignore $HA_BAK
  touch $T/configd.fail; $TV homeapp on >/dev/null; rc=$?
  t "configd verweigert: Fehler mit Antwort von webOS, nichts gemerkt" "[ $rc != 0 ] && grep -q '^HOMEAPP=0' $CONF && grep -q 'abgelehnt (setConfigs:.*configd down' $HA_ERR"
  rm -f $T/configd.fail
  $TV homeapp on >/dev/null
  t "danach geklappt: Fehler gelöscht" "[ ! -e $HA_ERR ] && ! $TV homeapp status | grep -q '^error='"
  $TV homeapp off >/dev/null
  rm -f $HA_BAK $FAC
  echo '{"com.webos.service.preloadmanager":{"supportAppList":[]}}' > $T/configd_db.json
  $TV homeapp on >/dev/null; rc=$?
  t "ohne Speicherverwaltung: „nicht möglich“ mit Grund, nichts angelegt" "[ $rc = 3 ] && [ ! -e $HA_BAK ] && $TV homeapp status | grep -q state=unsupported && grep -q 'kennt keine Startseite' $HA_ERR"
  cp $T/configd_db.orig.json $T/configd_db.json; rm -f $HA_BAK $HA_ERR
  # nach jedem Start sicherstellen (Boot-Hook)
  sed -i 's/^HOMEAPP=.*/HOMEAPP=1/' $CONF
  t "Boot-Hook verlinkt" "[ -L $FR/var/lib/webosbrew/init.d/60-tvclean-homeapp ]"
  touch $T/configd.fail; ( sleep 2; rm -f $T/configd.fail ) &
  TVC_HA_WAIT=1 sh $FR/var/lib/webosbrew/init.d/60-tvclean-homeapp; sleep 4
  t "Boot: nach Wiederholung als Startseite eingetragen" "$TV homeapp status | grep -q state=on"
  # uninstall stellt die LG-Startseite wieder her (siehe unten)
fi

echo "--- uninstall -y"
$TV uninstall -y
t "uninstall: Links weg" "[ ! -e $FR/var/lib/webosbrew/init.d/10-tvclean-hosts ] && [ ! -e $FR/home/root/go-home ]"
t "uninstall: hosts = HBC" "cmp -s $FR/etc/hosts $T/hbc_hosts"
t "uninstall: Apps original" "cmp -s $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json $FR/usr/palm/applications/com.webos.app.discovery/appinfo.json.ORIG && cmp -s $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json $FR/media/developer/apps/usr/palm/applications/com.free.launcher/appinfo.json.ORIG"
t "uninstall: Eingang abgemeldet" "! grep -q com.free.launcher $T/eim.registered 2>/dev/null"
[ "${2:-}" = nonode ] || t "uninstall: LG-Startseite wiederhergestellt" "[ \"\$(cfg_ com.webos.memorymanager.KeepOnLaunchEx)\" = '$ORIG_KEEP' ] && [ \"\$(cfg_ com.webos.service.preloadmanager.supportAppList)\" = '$ORIG_LIST' ] && [ ! -e $HA_BAK ]"
t "uninstall: nur HBC-Mount übrig" "[ \$(wc -l < $T/mounts) = 1 ]"
sleep 0.5
LEFT=$(for p in /proc/[0-9]*; do tr '\0' '\n' 2>/dev/null < $p/environ | grep -qx TVCLEAN_HOMEWATCH=1 && echo x; done | wc -l)
t "uninstall: kein Wächter-Prozess übrig ($LEFT)" "[ $LEFT = 0 ]"

echo "--- log (Auszug)"
$TV log 8
echo "===== Ergebnis: $PASS ok, $FAIL Fehler ====="
[ $FAIL = 0 ]
