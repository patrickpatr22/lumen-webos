# shellcheck shell=sh
# tvclean – Lumen als Startseite von webOS (Home-App-Modus, HOMEAPP=1)
#
# webOS hält seine eigene Startseite im Speicher, beendet sie nicht, wenn eine andere App startet,
# und lädt sie beim Hochfahren vor. Mit HOMEAPP=1 tritt Lumen an diese Stelle (Speicherverwaltung
# memchute und Vorlademanager, siehe homeapp.js). Folge: Lumen wird nicht mehr im Hintergrund
# beendet – zurück aus YouTube & Co. ist ein Zurückkehren, kein Neustart.
#
# Umkehrbar: die Originalwerte liegen in $TVC_STATE/homeapp.backup.json, „homeapp off“ stellt sie
# wieder her (auch bei „tvclean.sh uninstall“).

TVC_HOMEAPP_BAK="$TVC_STATE/homeapp.backup.json"
TVC_LIB="${TVC_LIB:-$TVC_DIR/lib}"

_ha_node() { find_node; }

_ha_tmo() {
    if command -v timeout >/dev/null 2>&1 && timeout 5 true 2>/dev/null; then echo "timeout 10"; fi
}

# Zustand als eine Zeile: state=on|off|partial|unsupported|nonode keep=… group=… preload=… backup=…
homeapp_status() {
    _hs_node=$(_ha_node) || { echo "state=nonode"; return 0; }
    "$_hs_node" "$TVC_LIB/homeapp.js" status "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>/dev/null || echo "state=unsupported"
}

# setConfigs mit dem JSON, das homeapp.js ausgibt
_ha_set() {
    # shellcheck disable=SC2046
    _hst_out=$($(_ha_tmo) luna-send -n 1 luna://com.webos.service.config/setConfigs "$1" </dev/null 2>&1)
    case $_hst_out in
        *'"returnValue":true'*|*'"returnValue": true'*) return 0 ;;
    esac
    log "homeapp: setConfigs fehlgeschlagen – $(echo "$_hst_out" | tr '\n' ' ' | cut -c1-160)"
    return 1
}

_ha_restart() {
    command -v systemctl >/dev/null 2>&1 || { log "homeapp: systemctl fehlt – Neustart nötig, damit es greift"; return 0; }
    for _hr_s in memchute.service preload-manager.service; do
        systemctl --no-block restart "$_hr_s" >/dev/null 2>&1 || log "homeapp: $_hr_s ließ sich nicht neu starten"
    done
}

# homeapp_on [quiet] → 0 = an, 1 = Fehler, 3 = auf diesem webOS nicht möglich
homeapp_on() {
    [ -n "$LAUNCHER_ID" ] || return 1
    _ho_node=$(_ha_node) || { log "homeapp: node fehlt"; return 3; }
    case $(homeapp_status) in
        state=on*) return 0 ;;                         # schon an: nichts neu starten
        state=unsupported*|state=nonode*) return 3 ;;
    esac
    _ho_json=$("$_ho_node" "$TVC_LIB/homeapp.js" on "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>>"$TVC_LOG") || return 3
    _ha_set "$_ho_json" || return 1
    _ha_restart
    # die LG-Startseite freigeben (Speicher) – sie wird nicht mehr gebraucht
    luna-send -n 1 luna://com.webos.applicationManager/closeByAppId '{"id":"com.webos.app.home"}' </dev/null >/dev/null 2>&1
    log "homeapp: Lumen ist jetzt die Startseite von webOS (bleibt im Speicher, wird vorgeladen)"
    return 0
}

homeapp_off() {
    [ -f "$TVC_HOMEAPP_BAK" ] || return 0
    _hf_node=$(_ha_node) || { log "homeapp: node fehlt – Sicherung bleibt liegen"; return 1; }
    _hf_json=$("$_hf_node" "$TVC_LIB/homeapp.js" off "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>>"$TVC_LOG") || return 1
    _ha_set "$_hf_json" || return 1
    rm -f "$TVC_HOMEAPP_BAK"
    _ha_restart
    log "homeapp: LG-Startseite wiederhergestellt"
    return 0
}

homeapp_describe() {
    case $(homeapp_status) in
        state=on*) echo "an – Lumen bleibt im Speicher und wird vorgeladen" ;;
        state=partial*) echo "teilweise (Lumen und LG-Startseite gleichzeitig) – 'tvclean.sh homeapp on' wiederholen" ;;
        state=off*) echo "aus" ;;
        state=nonode*) echo "nicht möglich (node fehlt)" ;;
        *) echo "auf diesem webOS nicht möglich" ;;
    esac
}

# HOMEAPP in tvclean.conf setzen (damit es nach jedem Start wieder gilt)
homeapp_conf() { # homeapp_conf 0|1
    [ -f "$TVC_CONF" ] || return 0
    if grep -q '^HOMEAPP=' "$TVC_CONF"; then
        sed -i "s/^HOMEAPP=.*/HOMEAPP=$1/" "$TVC_CONF"
    else
        printf '\n# Lumen als Startseite von webOS (bleibt im Speicher, wird vorgeladen): 1 = an\nHOMEAPP=%s\n' "$1" >> "$TVC_CONF"
    fi
}
