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
TVC_HOMEAPP_ERR="$TVC_STATE/homeapp.err"
TVC_HOMEAPP_LIVE="$TVC_STATE/homeapp.live.json"
TVC_LIB="${TVC_LIB:-$TVC_DIR/lib}"

_ha_node() { find_node; }

_ha_tmo() {
    if command -v timeout >/dev/null 2>&1 && timeout 5 true 2>/dev/null; then echo "timeout 10"; fi
}

# Fehler merken (Lumen zeigt ihn unter dem Schalter) – ins Protokoll nur, wenn er neu ist
_ha_err() {
    mkdir -p "$TVC_STATE" 2>/dev/null
    [ "$(cat "$TVC_HOMEAPP_ERR" 2>/dev/null)" = "$1" ] || log "homeapp: $1"
    printf '%s\n' "$1" > "$TVC_HOMEAPP_ERR" 2>/dev/null
}
_ha_clear() { rm -f "$TVC_HOMEAPP_ERR"; }

# Was configd den Diensten gerade liefert (getConfigs) → Datei für homeapp.js; leer, wenn nicht da
_ha_live() {
    have_luna || return 0
    mkdir -p "$TVC_STATE" 2>/dev/null
    # shellcheck disable=SC2046
    $(_ha_tmo) luna-send -n 1 luna://com.webos.service.config/getConfigs \
        '{"configNames":["com.webos.memorymanager.KeepOnLaunchEx","com.webos.memorymanager.HomeGroup","com.webos.service.preloadmanager.supportAppList"]}' \
        </dev/null > "$TVC_HOMEAPP_LIVE" 2>/dev/null || { rm -f "$TVC_HOMEAPP_LIVE"; return 0; }
    echo "$TVC_HOMEAPP_LIVE"
}

# Zustand als Zeile  state=on|off|partial|unsupported|nonode keep=… group=… preload=… backup=… src=… junk=…
# danach ggf. eine Zeile  error=<letzter Fehler>
homeapp_status() {
    _hs_node=$(_ha_node) || { echo "state=nonode"; return 0; }
    _hs_live=$(_ha_live)
    TVC_HA_LIVE="$_hs_live" "$_hs_node" "$TVC_LIB/homeapp.js" status "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>/dev/null \
        || echo "state=unsupported"
    [ -s "$TVC_HOMEAPP_ERR" ] && printf 'error=%s\n' "$(head -n 1 "$TVC_HOMEAPP_ERR")"
    return 0
}

# setConfigs mit dem JSON, das homeapp.js ausgibt
_ha_set() {
    # shellcheck disable=SC2046
    _hst_out=$($(_ha_tmo) luna-send -n 1 luna://com.webos.service.config/setConfigs "$1" </dev/null 2>&1)
    case $_hst_out in
        *'"returnValue":true'*|*'"returnValue": true'*) return 0 ;;
    esac
    _ha_err "webOS hat die Einstellung abgelehnt (setConfigs: $(echo "$_hst_out" | tr '\n' ' ' | cut -c1-140))"
    return 1
}

# Fehleintrag aus Update 10 entfernen (com.webos.memorymanager als Ganzes – landete unter falschem Namen)
_ha_cleanup() {
    _hc_json=$("$1" "$TVC_LIB/homeapp.js" cleanup "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>/dev/null) || return 0
    luna-send -n 1 luna://com.webos.service.config/setConfigs "$_hc_json" </dev/null >/dev/null 2>&1 \
        && log "homeapp: alten Fehleintrag (Update 10) entfernt"
    return 0
}

_ha_restart() {
    command -v systemctl >/dev/null 2>&1 || { log "homeapp: systemctl fehlt – Neustart nötig, damit es greift"; return 0; }
    for _hr_s in memchute.service preload-manager.service; do
        systemctl --no-block restart "$_hr_s" >/dev/null 2>&1 || log "homeapp: $_hr_s ließ sich nicht neu starten"
    done
}

# homeapp_on → 0 = an, 1 = Fehler, 3 = auf diesem webOS nicht möglich
homeapp_on() {
    [ -n "$LAUNCHER_ID" ] || { _ha_err "keine Launcher-ID in tvclean.conf"; return 1; }
    _ho_node=$(_ha_node) || { _ha_err "node fehlt auf dem Fernseher"; return 3; }
    _ha_cleanup "$_ho_node"
    _ho_st=$(homeapp_status)
    case $_ho_st in
        state=on*) _ha_clear; return 0 ;;              # schon an: nichts neu starten
        state=unsupported*) _ha_err "die Speicherverwaltung von webOS kennt keine Startseite (KeepOnLaunchEx fehlt)"; return 3 ;;
    esac
    _ho_json=$("$_ho_node" "$TVC_LIB/homeapp.js" on "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>&1) \
        || { _ha_err "homeapp.js: $(echo "$_ho_json" | tr '\n' ' ' | cut -c1-140)"; return 3; }
    _ha_set "$_ho_json" || return 1
    # nachprüfen, ob webOS es jetzt so liefert
    _ho_st=$(homeapp_status)
    case $_ho_st in
        state=on*) ;;
        *) _ha_err "eingetragen, aber webOS meldet weiterhin: $(echo "$_ho_st" | head -n 1)"; return 1 ;;
    esac
    _ha_clear
    _ha_restart
    # die LG-Startseite freigeben (Speicher) – sie wird nicht mehr gebraucht
    luna-send -n 1 luna://com.webos.applicationManager/closeByAppId '{"id":"com.webos.app.home"}' </dev/null >/dev/null 2>&1
    log "homeapp: Lumen ist jetzt die Startseite von webOS (bleibt im Speicher, wird vorgeladen)"
    return 0
}

homeapp_off() {
    _hf_node=$(_ha_node) || { [ -f "$TVC_HOMEAPP_BAK" ] || return 0; _ha_err "node fehlt – Sicherung bleibt liegen"; return 1; }
    _ha_cleanup "$_hf_node"
    [ -f "$TVC_HOMEAPP_BAK" ] || { _ha_clear; return 0; }
    _hf_json=$("$_hf_node" "$TVC_LIB/homeapp.js" off "$LAUNCHER_ID" "$TVC_HOMEAPP_BAK" 2>&1) \
        || { _ha_err "homeapp.js: $(echo "$_hf_json" | tr '\n' ' ' | cut -c1-140)"; return 1; }
    _ha_set "$_hf_json" || return 1
    case $(homeapp_status) in
        state=on*|state=partial*) _ha_err "zurückgesetzt, aber webOS meldet weiterhin Lumen als Startseite"; return 1 ;;
    esac
    rm -f "$TVC_HOMEAPP_BAK"
    _ha_clear
    _ha_restart
    log "homeapp: LG-Startseite wiederhergestellt"
    return 0
}

homeapp_describe() {
    _hd_st=$(homeapp_status)
    case $_hd_st in
        state=on*) echo "an – Lumen bleibt im Speicher und wird vorgeladen" ;;
        state=partial*) echo "teilweise (Lumen und LG-Startseite gleichzeitig) – 'tvclean.sh homeapp on' wiederholen" ;;
        state=off*) echo "aus" ;;
        state=nonode*) echo "nicht möglich (node fehlt)" ;;
        *) echo "auf diesem webOS nicht möglich" ;;
    esac
    case $_hd_st in
        state=on*) ;;
        *error=*) echo "  letzter Fehler: ${_hd_st##*error=}" ;;
    esac
}

homeapp_lasterr() { head -n 1 "$TVC_HOMEAPP_ERR" 2>/dev/null; }

# HOMEAPP in tvclean.conf setzen (damit es nach jedem Start wieder gilt)
homeapp_conf() { # homeapp_conf 0|1
    [ -f "$TVC_CONF" ] || return 0
    if grep -q '^HOMEAPP=' "$TVC_CONF"; then
        sed -i "s/^HOMEAPP=.*/HOMEAPP=$1/" "$TVC_CONF"
    else
        printf '\n# Lumen als Startseite von webOS (bleibt im Speicher, wird vorgeladen): 1 = an\nHOMEAPP=%s\n' "$1" >> "$TVC_CONF"
    fi
}
