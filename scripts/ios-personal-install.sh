#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
DEFAULT_XTOOL_BIN="$PROJECT_ROOT/.tools/xtool.AppImage"
XTOOL_BIN="${XTOOL_BIN:-$DEFAULT_XTOOL_BIN}"
DEVICE_CLI="${DEVICE_CLI:-$PROJECT_ROOT/.tools/mobile-device/bin/pymobiledevice3}"
IPA_PATH="${1:-$PROJECT_ROOT/artifacts/caudal-unsigned.ipa}"
DEFAULT_UDID="${CAUDAL_IOS_UDID:-}"
DEVICES_CONF="${XDG_CONFIG_HOME:-$HOME/.config}/caudal-ios-renew/devices.conf"

if [[ -z "${FALLBACK_XTOOL+x}" ]]; then
  if [[ "$XTOOL_BIN" == "$DEFAULT_XTOOL_BIN" ]]; then
    FALLBACK_XTOOL="$PROJECT_ROOT/.tools/xtool-1.24.0.AppImage.bak"
  else
    FALLBACK_XTOOL=""
  fi
fi

if [[ ! -x "$XTOOL_BIN" ]]; then
  echo 'Falta xtool. Consulta docs/ios-personal.md.' >&2
  exit 1
fi
if [[ ! -f "$IPA_PATH" ]]; then
  echo "No se encontró el IPA: $IPA_PATH" >&2
  exit 1
fi
if [[ ! -x "$DEVICE_CLI" ]]; then
  echo "Falta pymobiledevice3 para verificar la instalación." >&2
  exit 1
fi

xtool_args=()
if [[ "$XTOOL_BIN" == *.AppImage || "$XTOOL_BIN" == *.AppImage.* ]]; then
  xtool_args+=(--appimage-extract-and-run)
fi

STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/caudal-signing.XXXXXX")"
trap 'rm -rf -- "$STAGING_DIR"' EXIT
python3 "$PROJECT_ROOT/scripts/prepare-xtool-ipa.py" "$IPA_PATH" "$STAGING_DIR/install.ipa" > "$STAGING_DIR/identity.json"
EXPECTED_APP_ID="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["app_id"])' "$STAGING_DIR/identity.json")"
EXPECTED_BUILD="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["build"])' "$STAGING_DIR/identity.json")"
echo "IPA preparado para firma: $EXPECTED_APP_ID (build $EXPECTED_BUILD)"

echo 'Desbloquea el iPhone y conéctalo por USB. La firma de Apple se realiza localmente.'
devices_output="$("$XTOOL_BIN" "${xtool_args[@]}" devices --usb --wait)"
mapfile -t usb_udids < <(awk '{ sub(/\r$/, "") } $(NF-1) == "[usb]:" && $NF ~ /^[[:xdigit:]-]+$/ { print $NF }' <<< "$devices_output")
target_udid="${CAUDAL_IOS_UDID:-}"
if [[ -z "$target_udid" && "${#usb_udids[@]}" -eq 1 ]]; then
  target_udid="${usb_udids[0]}"
fi
if [[ -z "$target_udid" ]] || ! printf '%s\n' "${usb_udids[@]}" | grep -Fxq -- "$target_udid"; then
  echo 'No se pudo identificar un único iPhone USB. Indica su UDID en CAUDAL_IOS_UDID.' >&2
  exit 1
fi

# Retire the legacy global stamp file only when this is a single-device setup.
is_single_device=1
if [[ -n "${CAUDAL_IOS_UDIDS:-}" && "$CAUDAL_IOS_UDIDS" == *,* ]]; then
  is_single_device=0
elif [[ -f "$DEVICES_CONF" ]]; then
  configured_count="$(awk '{ sub(/#.*/, ""); gsub(/^[[:space:]]+|[[:space:]]+$/, "") } NF { c++ } END { print c+0 }' "$DEVICES_CONF")"
  ((configured_count > 1)) && is_single_device=0
fi
if [[ "$is_single_device" -eq 1 && ( -z "$DEFAULT_UDID" || "$target_udid" == "$DEFAULT_UDID" ) ]]; then
  CAUDAL_SIGNING_LEGACY_GLOBAL_UDID="$target_udid"
fi

# shellcheck source=scripts/ios-signing-record.sh
source "$PROJECT_ROOT/scripts/ios-signing-record.sh"

if ! caudal_valid_udid "$target_udid"; then
  echo "UDID inválido: $target_udid" >&2
  exit 1
fi

mkdir -p "$CAUDAL_SIGNING_STATE_DIR"
exec {renew_lock}>"$CAUDAL_SIGNING_STATE_DIR/signing.lock"
flock "$renew_lock"

install_log="$STAGING_DIR/install.log"
install_rc=0
set +e
"$XTOOL_BIN" "${xtool_args[@]}" install --usb --udid "$target_udid" "$STAGING_DIR/install.ipa" 2>&1 | tee "$install_log"
install_rc="${PIPESTATUS[0]}"
set -e

if [[ "$install_rc" -ne 0 && -n "$FALLBACK_XTOOL" && "$XTOOL_BIN" != "$FALLBACK_XTOOL" && -x "$FALLBACK_XTOOL" ]]; then
  fallback_args=()
  if [[ "$FALLBACK_XTOOL" == *.AppImage || "$FALLBACK_XTOOL" == *.AppImage.* ]]; then
    fallback_args+=(--appimage-extract-and-run)
  fi
  echo "Aviso: $XTOOL_BIN falló al firmar/instalar; reintentando con $FALLBACK_XTOOL..." >&2
  set +e
  "$FALLBACK_XTOOL" "${fallback_args[@]}" install --usb --udid "$target_udid" "$STAGING_DIR/install.ipa" 2>&1 | tee "$install_log"
  install_rc="${PIPESTATUS[0]}"
  set -e
fi

if [[ "$install_rc" -ne 0 ]]; then
  err_code="$(caudal_signing_classify_failure "$install_log" "$install_rc")"
  err_hint="$(caudal_signing_failure_hint "$err_code" "$target_udid")"
  caudal_signing_record_error "$target_udid" "$err_code" "$err_hint"
  echo "[caudal-ios-install] ERROR ($err_code) al firmar/instalar en $target_udid: $err_hint" >&2
  exit "$install_rc"
fi

# An upload is only recorded after checking the installed app on the same iPhone.
if ! "$DEVICE_CLI" apps query --udid "$target_udid" "$EXPECTED_APP_ID" > "$STAGING_DIR/installed.json" ||
  ! python3 - "$STAGING_DIR/identity.json" "$STAGING_DIR/installed.json" <<'PY'
import json, sys
expected = json.load(open(sys.argv[1]))
installed = json.load(open(sys.argv[2])).get(expected['app_id'], {})
if installed.get('CFBundleIdentifier') != expected['app_id'] or str(installed.get('CFBundleVersion')) != str(expected['build']):
    sys.exit('La identidad o versión instalada no coincide con los metadatos de Atajos. No se considera verificada.')
print('Identidad y versión instaladas verificadas: ' + expected['app_id'] + ' (' + str(expected['build']) + ')')
PY
then
  err_hint="La instalación en $target_udid terminó, pero la verificación de identidad/versión ($EXPECTED_APP_ID / $EXPECTED_BUILD) falló. No se actualizó el registro de firma."
  caudal_signing_record_error "$target_udid" "verify_failed" "$err_hint"
  echo "[caudal-ios-install] ERROR (verify_failed): $err_hint" >&2
  exit 1
fi

signed_now="$(caudal_now)"
caudal_signing_record_write "$target_udid" "$signed_now" usb-install usb "$EXPECTED_APP_ID" "$EXPECTED_BUILD"
expires_at="$(caudal_signing_expires_epoch "$target_udid")"
echo "Registro de firma actualizado para $target_udid: válida hasta $(date -d "@$expires_at" '+%Y-%m-%d %H:%M:%S') ($(caudal_signing_record_path "$target_udid"))."
