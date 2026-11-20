# shellcheck shell=sh
# tvclean – webOS-Auffrisch-Neustart seltener (Quick Start+)
#
# webOS (ab webOS 22) startet den Fernseher kurz nach dem Ausschalten neu, sobald er seit dem
# letzten Neustart 24 Stunden in Betrieb war (Standby zählt nicht mit). Danach ist das nächste
# Einschalten ein Kaltstart – etwa 20 s statt 1–2 s. Die Grenze kennt der Dienst qbd
# (getResetTime/setResetTime, Minuten). Sie gilt nur bis zum nächsten Neustart, deshalb setzt
# tvclean sie bei jedem Start neu (init.d/50-tvclean-refresh).
#
# REFRESH_HOURS in tvclean.conf: Betriebsstunden bis zum Neustart (Standard 72), 0 = webOS-Vorgabe.
# Quelle: Messungen des Homebrew-Projekts „Glasshouse“ auf webOS 10.3.1 (G4/C4).

TVC_REFRESH_STATE="${TVC_REFRESH_STATE:-/tmp/tvclean-refresh}"

_rf_luna() { # _rf_luna <methode> <json> → Antwort (ohne Terminal braucht luna-send </dev/null)
    if command -v timeout >/dev/null 2>&1 && timeout 5 true 2>/dev/null; then
        timeout 5 luna-send -n 1 "luna://com.webos.service.qbd/$1" "$2" </dev/null 2>&1
    else
        luna-send -n 1 "luna://com.webos.service.qbd/$1" "$2" </dev/null 2>&1
    fi
}

# Aktuelle Grenze in Minuten (leer, wenn unbekannt)
refresh_get() {
    _rf_luna getResetTime '{}' | tr -d '\n' |
        sed -n 's/.*[Tt]ime[A-Za-z]*"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' | head -n 1
}

# refresh_apply <stunden> [versuche] [pause]
# Wiederholt, bis der Dienst nach dem Booten bereit ist (Standard 30 × 10 s).
refresh_apply() {
    _ra_h=$1
    _ra_min=$((_ra_h * 60))
    _ra_i=0
    _ra_out=""
    while [ "$_ra_i" -lt "${2:-30}" ]; do
        _ra_out=$(_rf_luna setResetTime "{\"timeMin\":$_ra_min}")
        case $_ra_out in
            *'"returnValue":true'*|*'"returnValue": true'*)
                _ra_now=$(refresh_get)
                echo "$_ra_min ${_ra_now:-?}" > "$TVC_REFRESH_STATE" 2>/dev/null
                log "webOS-Neustart erst nach $_ra_h h Betrieb (statt 24 h)${_ra_now:+, qbd meldet $_ra_now min}"
                return 0
                ;;
            *'nknown method'*|*'enied'*|*'not allowed'*)
                # Dienst da, aber ohne diese Funktion (anderes webOS) – nicht weiter versuchen
                echo "unsupported" > "$TVC_REFRESH_STATE" 2>/dev/null
                log "webOS-Neustart: qbd/setResetTime nicht verfügbar – $(echo "$_ra_out" | tr '\n' ' ' | cut -c1-120)"
                return 1
                ;;
        esac
        _ra_i=$((_ra_i + 1))
        [ "$_ra_i" -lt "${2:-30}" ] && sleep "${3:-10}"
    done
    echo "failed" > "$TVC_REFRESH_STATE" 2>/dev/null
    log "webOS-Neustart: Grenze nicht gesetzt – $(echo "$_ra_out" | tr '\n' ' ' | cut -c1-120)"
    return 1
}

# Für status: "72 h" | "webOS-Vorgabe" | "nicht verfügbar" …
refresh_describe() {
    if [ "${REFRESH_HOURS:-0}" -le 0 ] 2>/dev/null; then echo "webOS-Vorgabe (24 h)"; return; fi
    _rd=$(cat "$TVC_REFRESH_STATE" 2>/dev/null)
    case $_rd in
        unsupported) echo "auf diesem webOS nicht einstellbar" ;;
        failed) echo "nicht gesetzt (siehe: tvclean.sh log)" ;;
        "") echo "$REFRESH_HOURS h (wird beim nächsten Start gesetzt)" ;;
        *) echo "$REFRESH_HOURS h Betrieb (qbd: ${_rd#* } min)" ;;
    esac
}
