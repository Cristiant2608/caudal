#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
DEFAULT_XTOOL_BIN="$PROJECT_ROOT/.tools/xtool.AppImage"
XTOOL_BIN="${XTOOL_BIN:-$DEFAULT_XTOOL_BIN}"
NETMUXD_BIN="${NETMUXD_BIN:-$PROJECT_ROOT/.tools/netmuxd}"
DEVICE_CLI="${DEVICE_CLI:-$PROJECT_ROOT/.tools/mobile-device/bin/pymobiledevice3}"
IPA_PATH="${IPA_PATH:-$PROJECT_ROOT/artifacts/caudal-unsigned.ipa}"

if [[ -z "${FALLBACK_XTOOL+x}" ]]; then
  if [[ "$XTOOL_BIN" == "$DEFAULT_XTOOL_BIN" ]]; then
    FALLBACK_XTOOL="$PROJECT_ROOT/.tools/xtool-1.24.0.AppImage.bak"
  else
    FALLBACK_XTOOL=""
  fi
fi

# Soporta uno o varios iPhones separados por coma (ej. varios dispositivos iOS)
# También puede definirse en ~/.config/caudal-ios-renew/devices.conf (una línea por UDID).
DEFAULT_UDID="${CAUDAL_IOS_UDID:-}"
DEVICES_CONF="${XDG_CONFIG_HOME:-$HOME/.config}/caudal-ios-renew/devices.conf"
LOCKDOWN_DIR="${LOCKDOWN_DIR:-/var/lib/lockdown}"
NETMUXD_PORT="${NETMUXD_PORT:-27015}"
MDNS_WAIT_SECONDS="${MDNS_WAIT_SECONDS:-6}"
INSTALL_TIMEOUT_SECONDS="${CAUDAL_IOS_INSTALL_TIMEOUT_SECONDS:-180}"

FORCE=0
STATUS_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --force|-f) FORCE=1 ;;
    --status|-s) STATUS_ONLY=1 ;;
    --help|-h)
      echo "Uso: bash scripts/ios-personal-auto-renew.sh [--force] [--status]"
      echo "  --force   Renueva inmediatamente todos los iPhones alcanzables sin esperar al margen."
      echo "  --status  Muestra vigencia por dispositivo, errores recientes y visibilidad Wi-Fi/USB."
      echo "  Configuración multi-iPhone: agrega UDIDs en $DEVICES_CONF o CAUDAL_IOS_UDIDS=\"udid1,udid2\"."
      echo "  Vigencia/margen: CAUDAL_IOS_SIGNING_VALIDITY_SECONDS (por defecto 7d) y CAUDAL_IOS_RENEW_MARGIN_SECONDS (por defecto 3d)."
      exit 0
      ;;
    *)
      echo "Opción desconocida: $arg (usa --help)" >&2
      exit 2
      ;;
  esac
done

# Construir lista de UDIDs objetivo
declare -a TARGET_UDIDS=()
if [[ -n "${CAUDAL_IOS_UDIDS:-}" ]]; then
  IFS=',' read -r -a raw_udids <<< "$CAUDAL_IOS_UDIDS"
  for item in "${raw_udids[@]}"; do
    clean="$(printf '%s' "$item" | xargs)"
    [[ -n "$clean" ]] && TARGET_UDIDS+=("$clean")
  done
elif [[ -f "$DEVICES_CONF" ]]; then
  while IFS= read -r line || [[ -n "$line" ]]; do
    clean="$(printf '%s' "$line" | sed 's/#.*//' | xargs)"
    [[ -n "$clean" ]] && TARGET_UDIDS+=("$clean")
  done < "$DEVICES_CONF"
fi
if [[ "${#TARGET_UDIDS[@]}" -eq 0 && -n "$DEFAULT_UDID" ]]; then
  TARGET_UDIDS=("$DEFAULT_UDID")
fi
if [[ "${#TARGET_UDIDS[@]}" -eq 0 ]]; then
  echo "[caudal-ios-renew] Configura al menos un UDID en CAUDAL_IOS_UDID, CAUDAL_IOS_UDIDS o $DEVICES_CONF." >&2
  exit 1
fi

# En configuración de un único dispositivo, el antiguo archivo global last-signed-epoch
# corresponde al UDID predeterminado.
if [[ "${#TARGET_UDIDS[@]}" -eq 1 && -n "$DEFAULT_UDID" && "${TARGET_UDIDS[0]}" == "$DEFAULT_UDID" ]]; then
  CAUDAL_SIGNING_LEGACY_GLOBAL_UDID="$DEFAULT_UDID"
fi

# shellcheck source=scripts/ios-signing-record.sh
source "$PROJECT_ROOT/scripts/ios-signing-record.sh"

for udid in "${TARGET_UDIDS[@]}"; do
  if ! caudal_valid_udid "$udid"; then
    echo "UDID inválido: $udid" >&2
    exit 1
  fi
done

notify_user() {
  local title="$1"
  local body="$2"
  if command -v notify-send >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    notify-send "$title" "$body" 2>/dev/null || true
  fi
}

if [[ "$STATUS_ONLY" -eq 0 ]]; then
  mkdir -p "$CAUDAL_SIGNING_STATE_DIR"
  exec {renew_lock}>"$CAUDAL_SIGNING_STATE_DIR/signing.lock"
  flock "$renew_lock"
  for udid in "${TARGET_UDIDS[@]}"; do
    caudal_signing_migrate_legacy "$udid"
  done
fi

now_epoch="$(caudal_now)"
needs_any_renewal=0

for udid in "${TARGET_UDIDS[@]}"; do
  last_epoch="$(caudal_signing_last_epoch "$udid")"
  expires_epoch="$(caudal_signing_expires_epoch "$udid")"
  renew_after="$(caudal_signing_renew_after_epoch "$udid")"
  elapsed=$((now_epoch - last_epoch))
  remaining=$((expires_epoch - now_epoch))

  if [[ "$STATUS_ONLY" -eq 1 ]]; then
    rec_path="$(caudal_signing_record_path "$udid")"
    err_path="$(caudal_signing_error_path "$udid")"
    echo "Dispositivo $udid:"
    if [[ "$last_epoch" -gt 0 ]]; then
      rec_epoch="$(caudal_signing_record_epoch "$udid")"
      if [[ "$rec_epoch" == "$last_epoch" && -r "$rec_path" ]]; then
        rec_source="$(caudal_kv_get "$rec_path" source)"
        rec_transport="$(caudal_kv_get "$rec_path" transport)"
        rec_app="$(caudal_kv_get "$rec_path" app_id)"
        rec_build="$(caudal_kv_get "$rec_path" build)"
        echo "  Última firma: $(date -d "@$last_epoch" '+%Y-%m-%d %H:%M:%S') (origen: ${rec_source:-desconocido}, transporte: ${rec_transport:-unknown})"
        if [[ -n "$rec_app" || -n "$rec_build" ]]; then
          echo "  App verificada: ${rec_app:-?} (build ${rec_build:-?})"
        fi
      else
        echo "  Última firma: $(date -d "@$last_epoch" '+%Y-%m-%d %H:%M:%S') (registro antiguo pendiente de migrar)"
      fi
      echo "  Transcurrido: $((elapsed / 3600))h ($((elapsed / 86400)) días)"
      echo "  Expira: $(date -d "@$expires_epoch" '+%Y-%m-%d %H:%M:%S')"
      if [[ "$remaining" -gt 0 ]]; then
        echo "  Vigencia estimada restante: $((remaining / 3600))h ($((remaining / 86400)) días)"
        if ((now_epoch >= renew_after)); then
          echo "  Renovación: pendiente (dentro del margen de $((CAUDAL_SIGNING_RENEW_MARGIN_SECONDS / 3600))h)"
        else
          echo "  Próxima renovación automática: $(date -d "@$renew_after" '+%Y-%m-%d %H:%M:%S')"
        fi
      else
        echo "  Vigencia estimada: EXPIRADA (requiere renovación)"
      fi
    else
      echo "  Última firma: sin registro previo"
    fi
    if [[ -r "$err_path" ]]; then
      err_epoch="$(caudal_kv_get "$err_path" epoch)"
      err_code="$(caudal_kv_get "$err_path" code)"
      err_msg="$(caudal_kv_get "$err_path" message)"
      if [[ "$err_epoch" =~ ^[0-9]+$ ]]; then
        echo "  Último error ($(date -d "@$err_epoch" '+%Y-%m-%d %H:%M:%S'), ${err_code:-unknown}): ${err_msg:-sin detalle}"
      else
        echo "  Último error (${err_code:-unknown}): ${err_msg:-sin detalle}"
      fi
    fi
  fi

  if [[ "$FORCE" -eq 1 ]] || caudal_signing_needs_renewal "$udid"; then
    needs_any_renewal=1
  fi
done

if [[ "$STATUS_ONLY" -eq 0 && "$needs_any_renewal" -eq 0 ]]; then
  echo "[caudal-ios-renew] Todos los dispositivos (${#TARGET_UDIDS[@]}) tienen firma vigente (margen de renovación: $((CAUDAL_SIGNING_RENEW_MARGIN_SECONDS / 3600))h antes de expirar)."
  exit 0
fi

if [[ "$STATUS_ONLY" -eq 1 && ! -x "$XTOOL_BIN" ]]; then
  echo "Dispositivos detectados (USB/Wi-Fi):"
  echo "  (xtool no disponible en $XTOOL_BIN)"
  exit 0
fi

if [[ ! -x "$XTOOL_BIN" ]]; then
  echo "[caudal-ios-renew] Falta xtool en $XTOOL_BIN" >&2
  exit 1
fi
if [[ "$STATUS_ONLY" -eq 0 && ! -f "$IPA_PATH" ]]; then
  echo "[caudal-ios-renew] Falta el IPA en $IPA_PATH" >&2
  exit 1
fi
if [[ "$STATUS_ONLY" -eq 0 && ! -x "$DEVICE_CLI" ]]; then
  echo "[caudal-ios-renew] Falta pymobiledevice3 en $DEVICE_CLI" >&2
  exit 1
fi

xtool_args=()
if [[ "$XTOOL_BIN" == *.AppImage || "$XTOOL_BIN" == *.AppImage.* ]]; then
  xtool_args+=(--appimage-extract-and-run)
fi

NM_PID=""
STAGING_DIR=""
cleanup() {
  if [[ -n "$NM_PID" ]]; then
    kill "$NM_PID" 2>/dev/null || true
    wait "$NM_PID" 2>/dev/null || true
  fi
  if [[ -n "$STAGING_DIR" && -d "$STAGING_DIR" ]]; then
    rm -rf -- "$STAGING_DIR"
  fi
}
trap cleanup EXIT

USB_DEVICES=""
if ! USB_DEVICES="$("$XTOOL_BIN" "${xtool_args[@]}" devices --usb --no-wait)"; then
  echo '[caudal-ios-renew] No se pudo consultar los dispositivos por USB.' >&2
fi
network_socket="${USBMUXD_SOCKET_ADDRESS:-/var/run/usbmuxd}"

if [[ -x "$NETMUXD_BIN" ]]; then
  "$NETMUXD_BIN" \
    --upstream-usbmuxd /var/run/usbmuxd \
    --disable-unix \
    --host 127.0.0.1 \
    -p "$NETMUXD_PORT" \
    --plist-storage "$LOCKDOWN_DIR" \
    >/dev/null 2>&1 &
  NM_PID=$!
  network_socket="127.0.0.1:$NETMUXD_PORT"
  sleep "$MDNS_WAIT_SECONDS"
fi

NETWORK_DEVICES=""
if ! NETWORK_DEVICES="$(USBMUXD_SOCKET_ADDRESS="$network_socket" "$XTOOL_BIN" "${xtool_args[@]}" devices --network --no-wait)"; then
  echo '[caudal-ios-renew] No se pudo consultar los dispositivos por Wi-Fi.' >&2
fi
if [[ "$STATUS_ONLY" -eq 1 ]]; then
  echo "Dispositivos detectados (USB/Wi-Fi):"
  if [[ -n "$USB_DEVICES" || -n "$NETWORK_DEVICES" ]]; then
    printf '%s\n' "$USB_DEVICES" "$NETWORK_DEVICES" | awk 'NF'
  else
    echo "  (ninguno detectado ahora mismo)"
  fi
  exit 0
fi

STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/caudal-renew.XXXXXX")"
python3 "$PROJECT_ROOT/scripts/prepare-xtool-ipa.py" "$IPA_PATH" "$STAGING_DIR/install.ipa" > "$STAGING_DIR/identity.json"
EXPECTED_APP_ID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["app_id"])' "$STAGING_DIR/identity.json")"
EXPECTED_BUILD="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["build"])' "$STAGING_DIR/identity.json")"
echo "[caudal-ios-renew] IPA preparado para firma: $EXPECTED_APP_ID (build $EXPECTED_BUILD)"
renewal_failed=0
renewed_count=0

run_xtool_install() {
  local transport="$1" udid="$2" log_file="$3"
  local rc=0
  local -a env_prefix=()
  if [[ "$transport" == "network" ]]; then
    env_prefix=(env "USBMUXD_SOCKET_ADDRESS=$network_socket")
  fi
  set +e
  "${env_prefix[@]}" timeout "$INSTALL_TIMEOUT_SECONDS" \
    "$XTOOL_BIN" "${xtool_args[@]}" install "--$transport" --udid "$udid" "$STAGING_DIR/install.ipa" \
    > "$log_file" 2>&1
  rc=$?
  set -e
  [[ -s "$log_file" ]] && cat "$log_file"
  if [[ "$rc" -ne 0 && -n "$FALLBACK_XTOOL" && "$XTOOL_BIN" != "$FALLBACK_XTOOL" && -x "$FALLBACK_XTOOL" ]]; then
    local -a fallback_args=()
    if [[ "$FALLBACK_XTOOL" == *.AppImage || "$FALLBACK_XTOOL" == *.AppImage.* ]]; then
      fallback_args+=(--appimage-extract-and-run)
    fi
    echo "[caudal-ios-renew] Aviso: $XTOOL_BIN falló (rc=$rc); reintentando con $FALLBACK_XTOOL..." >&2
    set +e
    "${env_prefix[@]}" timeout "$INSTALL_TIMEOUT_SECONDS" \
      "$FALLBACK_XTOOL" "${fallback_args[@]}" install "--$transport" --udid "$udid" "$STAGING_DIR/install.ipa" \
      > "$log_file" 2>&1
    rc=$?
    set -e
    [[ -s "$log_file" ]] && cat "$log_file"
  fi
  return "$rc"
}

for udid in "${TARGET_UDIDS[@]}"; do
  if [[ "$FORCE" -eq 0 ]] && ! caudal_signing_needs_renewal "$udid"; then
    last_epoch="$(caudal_signing_last_epoch "$udid")"
    elapsed=$((now_epoch - last_epoch))
    echo "[caudal-ios-renew] $udid aún vigente ($((elapsed / 3600))h); omitiendo."
    continue
  fi

  usb_device="$(awk -v udid="$udid" '{ sub(/\r$/, "") } $NF == udid && $(NF-1) == "[usb]:" { print; exit }' <<< "$USB_DEVICES")"
  network_device="$(awk -v udid="$udid" '{ sub(/\r$/, "") } $NF == udid && $(NF-1) == "[network]:" { print; exit }' <<< "$NETWORK_DEVICES")"
  if [[ -z "$usb_device" && -z "$network_device" ]]; then
    echo "[caudal-ios-renew] $udid no detectado en Wi-Fi ni USB en este momento. Se reintentará en el próximo ciclo."
    continue
  fi

  transport_info=""
  transport_kind=""
  last_err_log=""
  last_err_rc=0

  if [[ -n "$usb_device" ]]; then
    usb_log="$STAGING_DIR/install-$udid-usb.log"
    echo "[caudal-ios-renew] Renovando $usb_device..."
    if run_xtool_install usb "$udid" "$usb_log"; then
      transport_info="$usb_device"
      transport_kind="usb"
    else
      last_err_rc=$?
      last_err_log="$usb_log"
      echo "[caudal-ios-renew] Falló la instalación por USB de $udid (rc=$last_err_rc)." >&2
    fi
  fi

  if [[ -z "$transport_info" && -n "$network_device" ]]; then
    net_log="$STAGING_DIR/install-$udid-network.log"
    echo "[caudal-ios-renew] Renovando $network_device por Wi-Fi..."
    if run_xtool_install network "$udid" "$net_log"; then
      transport_info="$network_device"
      transport_kind="network"
    else
      last_err_rc=$?
      last_err_log="$net_log"
      echo "[caudal-ios-renew] Falló la instalación por Wi-Fi de $udid (rc=$last_err_rc)." >&2
    fi
  fi

  if [[ -z "$transport_info" ]]; then
    err_code="$(caudal_signing_classify_failure "$last_err_log" "$last_err_rc")"
    err_hint="$(caudal_signing_failure_hint "$err_code" "$udid")"
    caudal_signing_record_error "$udid" "$err_code" "$err_hint"
    echo "[caudal-ios-renew] ERROR ($err_code) al renovar $udid: $err_hint" >&2
    notify_user "Caudal: error de firma ($err_code)" "$err_hint"
    renewal_failed=1
    continue
  fi

  query_args=()
  if [[ "$transport_kind" == "network" ]]; then
    query_args=(--usbmux "$network_socket")
  fi
  if ! timeout 30 "$DEVICE_CLI" apps query "${query_args[@]}" --udid "$udid" "$EXPECTED_APP_ID" > "$STAGING_DIR/installed-$udid.json" ||
    ! python3 - "$STAGING_DIR/identity.json" "$STAGING_DIR/installed-$udid.json" <<'PY'
import json, sys
expected = json.load(open(sys.argv[1]))
installed = json.load(open(sys.argv[2])).get(expected['app_id'], {})
if installed.get('CFBundleIdentifier') != expected['app_id'] or str(installed.get('CFBundleVersion')) != str(expected['build']):
    sys.exit('La identidad o versión instalada no coincide tras la renovación.')
print('[caudal-ios-renew] Identidad verificada: ' + expected['app_id'] + ' (' + str(expected['build']) + ')')
PY
  then
    err_hint="La instalación en $udid terminó, pero falló la verificación de identidad/versión ($EXPECTED_APP_ID / $EXPECTED_BUILD). No se actualizó el registro de firma."
    caudal_signing_record_error "$udid" "verify_failed" "$err_hint"
    echo "[caudal-ios-renew] ERROR (verify_failed): $err_hint" >&2
    notify_user "Caudal: fallo al verificar firma" "$err_hint"
    renewal_failed=1
    continue
  fi

  signed_now="$(caudal_now)"
  caudal_signing_record_write "$udid" "$signed_now" auto-renew "$transport_kind" "$EXPECTED_APP_ID" "$EXPECTED_BUILD"
  expires_at="$(caudal_signing_expires_epoch "$udid")"
  validity_days="$(( (expires_at - signed_now) / 86400 ))"
  renewed_count=$((renewed_count + 1))
  echo "[caudal-ios-renew] Renovación verificada para $transport_info. Válida hasta $(date -d "@$expires_at" '+%Y-%m-%d %H:%M:%S')."
  notify_user "Caudal renovada" "Firma iOS renovada automáticamente ($transport_info). Válida hasta $(date -d "@$expires_at" '+%Y-%m-%d %H:%M') (${validity_days}d)."
done

if [[ "$FORCE" -eq 1 && "$renewed_count" -eq 0 ]]; then
  echo '[caudal-ios-renew] No se pudo verificar ninguna renovación.' >&2
  exit 1
fi
exit "$renewal_failed"
