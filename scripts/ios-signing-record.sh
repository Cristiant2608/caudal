# shellcheck shell=bash
# Per-device iOS signing record shared by ios-personal-install.sh (USB) and
# ios-personal-auto-renew.sh (systemd timer). Source this file; do not execute.
#
# Record: $STATE_DIR/devices/<UDID>.record, plain key=value lines (never sourced):
#   version=1
#   udid=<UDID>
#   signed_epoch=<epoch of last verified sign+install>
#   validity_seconds=<profile validity assumed at write time>
#   expires_epoch=<signed_epoch + validity_seconds>
#   source=usb-install|auto-renew|migrated-legacy
#   transport=usb|network|unknown
#   app_id=<bundle id>
#   build=<CFBundleVersion>
#   written_at=<ISO-8601 UTC>
# Failures are kept apart in $STATE_DIR/devices/<UDID>.last-error so a failed
# renewal never moves the signing date.
#
# Legacy formats migrated on read/write: $STATE_DIR/last-signed-epoch-<UDID>
# (old renewer) and the global $STATE_DIR/last-signed-epoch (old USB installer,
# only attributed to CAUDAL_SIGNING_LEGACY_GLOBAL_UDID when that is set).
#
# Config (env): CAUDAL_IOS_SIGNING_VALIDITY_SECONDS (default 7 days, free/personal
# team), CAUDAL_IOS_RENEW_MARGIN_SECONDS (default 3 days before expiry; the legacy
# RENEW_INTERVAL_SECONDS is honoured as validity - interval). CAUDAL_NOW_EPOCH
# overrides the clock (tests only).

CAUDAL_SIGNING_STATE_DIR="${CAUDAL_SIGNING_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/caudal-ios-renew}"

CAUDAL_SIGNING_VALIDITY_EXPLICIT=0
if [[ -n "${CAUDAL_IOS_SIGNING_VALIDITY_SECONDS:-}" ]]; then
  CAUDAL_SIGNING_VALIDITY_EXPLICIT=1
  CAUDAL_SIGNING_VALIDITY_SECONDS="$CAUDAL_IOS_SIGNING_VALIDITY_SECONDS"
else
  CAUDAL_SIGNING_VALIDITY_SECONDS="$((7 * 24 * 3600))"
fi
if [[ ! "$CAUDAL_SIGNING_VALIDITY_SECONDS" =~ ^[0-9]+$ ]] || ((10#$CAUDAL_SIGNING_VALIDITY_SECONDS <= 0)); then
  echo "CAUDAL_IOS_SIGNING_VALIDITY_SECONDS inválido: $CAUDAL_SIGNING_VALIDITY_SECONDS" >&2
  return 1 2>/dev/null || exit 1
fi
CAUDAL_SIGNING_VALIDITY_SECONDS="$((10#$CAUDAL_SIGNING_VALIDITY_SECONDS))"

if [[ -n "${CAUDAL_IOS_RENEW_MARGIN_SECONDS:-}" ]]; then
  CAUDAL_SIGNING_RENEW_MARGIN_SECONDS="$CAUDAL_IOS_RENEW_MARGIN_SECONDS"
elif [[ -n "${RENEW_INTERVAL_SECONDS:-}" ]]; then
  if [[ ! "$RENEW_INTERVAL_SECONDS" =~ ^[0-9]+$ ]]; then
    echo "RENEW_INTERVAL_SECONDS inválido: $RENEW_INTERVAL_SECONDS" >&2
    return 1 2>/dev/null || exit 1
  fi
  CAUDAL_SIGNING_RENEW_MARGIN_SECONDS="$((CAUDAL_SIGNING_VALIDITY_SECONDS - 10#$RENEW_INTERVAL_SECONDS))"
  if ((CAUDAL_SIGNING_RENEW_MARGIN_SECONDS < 0)); then
    CAUDAL_SIGNING_RENEW_MARGIN_SECONDS=0
  fi
else
  CAUDAL_SIGNING_RENEW_MARGIN_SECONDS="$((3 * 24 * 3600))"
fi
if [[ ! "$CAUDAL_SIGNING_RENEW_MARGIN_SECONDS" =~ ^[0-9]+$ ]]; then
  echo "CAUDAL_IOS_RENEW_MARGIN_SECONDS inválido: $CAUDAL_SIGNING_RENEW_MARGIN_SECONDS" >&2
  return 1 2>/dev/null || exit 1
fi
CAUDAL_SIGNING_RENEW_MARGIN_SECONDS="$((10#$CAUDAL_SIGNING_RENEW_MARGIN_SECONDS))"

CAUDAL_SIGNING_LEGACY_GLOBAL_UDID="${CAUDAL_SIGNING_LEGACY_GLOBAL_UDID:-}"

caudal_now() {
  if [[ "${CAUDAL_NOW_EPOCH:-}" =~ ^[0-9]+$ ]]; then
    printf '%s\n' "$((10#$CAUDAL_NOW_EPOCH))"
  else
    date +%s
  fi
}

caudal_valid_udid() {
  [[ "$1" =~ ^[[:xdigit:]-]{8,64}$ ]]
}

caudal_signing_devices_dir() {
  printf '%s\n' "$CAUDAL_SIGNING_STATE_DIR/devices"
}

caudal_signing_record_path() {
  printf '%s/%s.record\n' "$(caudal_signing_devices_dir)" "$1"
}

caudal_signing_error_path() {
  printf '%s/%s.last-error\n' "$(caudal_signing_devices_dir)" "$1"
}

# Prints a value from a key=value file, or nothing. Never evaluates the file.
caudal_kv_get() {
  local file="$1" key="$2" k v
  [[ -r "$file" ]] || return 0
  while IFS='=' read -r k v || [[ -n "$k" ]]; do
    if [[ "$k" == "$key" ]]; then
      printf '%s\n' "$v"
      return 0
    fi
  done < "$file"
}

# Epoch from a legacy single-line file, or 0 when missing/invalid.
caudal_read_legacy_epoch() {
  local epoch=""
  if [[ -r "$1" ]] && read -r epoch < "$1" 2>/dev/null; then :; fi
  if [[ "$epoch" =~ ^[0-9]{1,12}$ ]]; then
    printf '%s\n' "$((10#$epoch))"
  else
    echo 0
  fi
}

caudal_signing_record_epoch() {
  local v
  v="$(caudal_kv_get "$(caudal_signing_record_path "$1")" signed_epoch)"
  if [[ "$v" =~ ^[0-9]{1,12}$ ]]; then printf '%s\n' "$((10#$v))"; else echo 0; fi
}

# Newest valid legacy epoch for a UDID (ignores timestamps in the future).
caudal_signing_legacy_epoch() {
  local udid="$1" now best candidate
  now="$(caudal_now)"
  best=0
  candidate="$(caudal_read_legacy_epoch "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch-$udid")"
  ((candidate <= now && candidate > best)) && best="$candidate"
  if [[ -n "$CAUDAL_SIGNING_LEGACY_GLOBAL_UDID" && "$udid" == "$CAUDAL_SIGNING_LEGACY_GLOBAL_UDID" ]]; then
    candidate="$(caudal_read_legacy_epoch "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch")"
    ((candidate <= now && candidate > best)) && best="$candidate"
  fi
  printf '%s\n' "$best"
}

# Effective last signing epoch: the newest of the record and any legacy file.
# Read-only (safe for --status).
caudal_signing_last_epoch() {
  local recorded legacy now
  now="$(caudal_now)"
  recorded="$(caudal_signing_record_epoch "$1")"
  ((recorded > now)) && recorded=0
  legacy="$(caudal_signing_legacy_epoch "$1")"
  if ((legacy > recorded)); then printf '%s\n' "$legacy"; else printf '%s\n' "$recorded"; fi
}

caudal_signing_expires_epoch() {
  local udid="$1" signed stored
  signed="$(caudal_signing_last_epoch "$udid")"
  ((signed == 0)) && { echo 0; return 0; }
  if ((CAUDAL_SIGNING_VALIDITY_EXPLICIT == 0)); then
    stored="$(caudal_kv_get "$(caudal_signing_record_path "$udid")" expires_epoch)"
    if [[ "$stored" =~ ^[0-9]{1,12}$ && "$(caudal_signing_record_epoch "$udid")" == "$signed" ]] &&
      ((10#$stored > signed)); then
      printf '%s\n' "$((10#$stored))"
      return 0
    fi
  fi
  printf '%s\n' "$((signed + CAUDAL_SIGNING_VALIDITY_SECONDS))"
}

# Epoch from which the timer should renew (expiry minus margin).
caudal_signing_renew_after_epoch() {
  local expires
  expires="$(caudal_signing_expires_epoch "$1")"
  ((expires == 0)) && { echo 0; return 0; }
  printf '%s\n' "$((expires - CAUDAL_SIGNING_RENEW_MARGIN_SECONDS))"
}

# Exit 0 when the device has no usable record or is inside the renewal margin.
caudal_signing_needs_renewal() {
  local renew_after
  renew_after="$(caudal_signing_renew_after_epoch "$1")"
  ((renew_after == 0 || $(caudal_now) >= renew_after))
}

# Moves obsolete legacy stamp files out of the way after a v1 record exists.
caudal_signing_retire_legacy() {
  local udid="$1"
  if [[ -f "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch-$udid" ]]; then
    mv -f -- "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch-$udid" \
      "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch-$udid.migrated"
  fi
  if [[ -n "$CAUDAL_SIGNING_LEGACY_GLOBAL_UDID" && "$udid" == "$CAUDAL_SIGNING_LEGACY_GLOBAL_UDID" &&
    -f "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch" ]]; then
    mv -f -- "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch" \
      "$CAUDAL_SIGNING_STATE_DIR/last-signed-epoch.migrated"
  fi
}

# Atomic write (temp file in the same directory + rename).
# Usage: caudal_signing_record_write UDID EPOCH SOURCE [TRANSPORT] [APP_ID] [BUILD]
caudal_signing_record_write() {
  local udid="$1" epoch="$2" source="$3" transport="${4:-unknown}" app_id="${5:-}" build="${6:-}"
  local dir tmp
  caudal_valid_udid "$udid" || { echo "UDID inválido para el registro de firma: $udid" >&2; return 1; }
  [[ "$epoch" =~ ^[0-9]{1,12}$ ]] || { echo "Epoch inválido para el registro de firma: $epoch" >&2; return 1; }
  epoch="$((10#$epoch))"
  dir="$(caudal_signing_devices_dir)"
  mkdir -p "$dir"
  tmp="$(mktemp "$dir/.$udid.record.XXXXXX")"
  {
    echo "version=1"
    echo "udid=$udid"
    echo "signed_epoch=$epoch"
    echo "validity_seconds=$CAUDAL_SIGNING_VALIDITY_SECONDS"
    echo "expires_epoch=$((epoch + CAUDAL_SIGNING_VALIDITY_SECONDS))"
    echo "source=${source//[$'\n'=]/_}"
    echo "transport=${transport//[$'\n'=]/_}"
    echo "app_id=${app_id//[$'\n'=]/_}"
    echo "build=${build//[$'\n'=]/_}"
    echo "written_at=$(date -u -d "@$epoch" '+%Y-%m-%dT%H:%M:%SZ')"
  } > "$tmp" || { rm -f -- "$tmp"; return 1; }
  chmod 0644 "$tmp"
  mv -f -- "$tmp" "$(caudal_signing_record_path "$udid")"
  rm -f -- "$(caudal_signing_error_path "$udid")"
  caudal_signing_retire_legacy "$udid"
}

# Persists the effective epoch into the record when a legacy file is newer, then
# retires the legacy files. Call while holding signing.lock.
caudal_signing_migrate_legacy() {
  local udid="$1" now recorded legacy
  now="$(caudal_now)"
  recorded="$(caudal_signing_record_epoch "$udid")"
  ((recorded > now)) && recorded=0
  legacy="$(caudal_signing_legacy_epoch "$udid")"
  if ((legacy > recorded)); then
    caudal_signing_record_write "$udid" "$legacy" migrated-legacy unknown || return 1
    echo "[caudal-ios-signing] Registro de $udid migrado desde formato antiguo ($(date -d "@$legacy" '+%Y-%m-%d %H:%M'))."
  else
    caudal_signing_retire_legacy "$udid"
  fi
}

# Usage: caudal_signing_record_error UDID CODE MESSAGE
caudal_signing_record_error() {
  local udid="$1" code="$2" message="$3" dir tmp
  caudal_valid_udid "$udid" || { echo "UDID inválido para registrar error: $udid" >&2; return 1; }
  dir="$(caudal_signing_devices_dir)"
  mkdir -p "$dir"
  tmp="$(mktemp "$dir/.$udid.last-error.XXXXXX")"
  {
    echo "epoch=$(caudal_now)"
    echo "code=${code//[$'\n'=]/_}"
    echo "message=${message//$'\n'/ }"
  } > "$tmp" || { rm -f -- "$tmp"; return 1; }
  chmod 0644 "$tmp"
  mv -f -- "$tmp" "$(caudal_signing_error_path "$udid")"
}

# Classifies an xtool log (and optional exit code). Prints an error code:
# device_not_registered, device_limit, auth_required, timeout, or unknown.
caudal_signing_classify_failure() {
  local log="$1" rc="${2:-1}"
  if [[ "$rc" == "124" ]]; then
    echo timeout
    return 0
  fi
  [[ -r "$log" ]] || { echo unknown; return 0; }
  if grep -qiE 'no current ios devices on this team|matching the provided device ids|device is not registered|unregistered device' "$log"; then
    echo device_not_registered
  elif grep -qiE 'maximum number of (registered )?devices|device limit' "$log"; then
    echo device_limit
  elif grep -qiE 'not logged in|xtool auth|authentication (failed|required)|invalid credentials|session (has )?expired|unauthorized' "$log"; then
    echo auth_required
  else
    echo unknown
  fi
}

# Actionable explanation for a failure code (Spanish, user-facing).
caudal_signing_failure_hint() {
  local code="$1" udid="$2"
  case "$code" in
    device_not_registered)
      printf '%s\n' \
        "Apple no reconoce el iPhone $udid en el equipo de firma (\"There are no current IOS devices on this team\"). Acción: conéctalo por USB, desbloquéalo y ejecuta 'bash scripts/ios-personal-install.sh' (xtool registra el UDID al firmar por USB); verifica que xtool usa el mismo Apple ID ('xtool auth status') y que el UDID figure en developer.apple.com > Certificates, IDs & Profiles > Devices."
      ;;
    device_limit)
      printf '%s\n' \
        "El equipo de Apple alcanzó el máximo de dispositivos (cuenta gratuita: 3). Libera uno en developer.apple.com o usa otro Apple ID y luego firma $udid por USB con 'bash scripts/ios-personal-install.sh'."
      ;;
    auth_required)
      printf '%s\n' \
        "xtool no tiene una sesión válida de Apple ID. Ejecuta '.tools/xtool.AppImage --appimage-extract-and-run auth login' de forma interactiva y vuelve a intentar."
      ;;
    timeout)
      printf '%s\n' \
        "La instalación/firma de $udid excedió el tiempo límite (${INSTALL_TIMEOUT_SECONDS:-180}s). Verifica que el iPhone esté desbloqueado y en la misma red Wi-Fi (o conectado por USB) y reintenta."
      ;;
    *)
      printf '%s\n' \
        "Fallo no clasificado al firmar $udid; revisa 'journalctl --user -u caudal-ios-renew.service -n 50 --no-pager'."
      ;;
  esac
}
