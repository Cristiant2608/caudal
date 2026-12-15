#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
RECORD_LIB="$PROJECT_ROOT/scripts/ios-signing-record.sh"
INSTALL_SCRIPT="$PROJECT_ROOT/scripts/ios-personal-install.sh"
RENEW_SCRIPT="$PROJECT_ROOT/scripts/ios-personal-auto-renew.sh"

TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/caudal-ios-signing-test.XXXXXX")"
trap 'rm -rf -- "$TMP_ROOT"' EXIT

export DISPLAY=""
export WAYLAND_DISPLAY=""
export TZ="UTC"

UDID_A="00000000-000000000000000A"
UDID_B="00000000-000000000000000B"
APP_ID="XTL-TEST123.com.example.caudal"
APP_BUILD="42"

# Fake timestamps matching the real 2026-12-02 / 2026-12-10 incident
EPOCH_DEC_02=1796225219   # 2026-12-02 15:26:59 UTC
EPOCH_DEC_10=1796936614   # 2026-12-10 21:03:34 UTC
DAY=86400

pass_count=0
fail_count=0

pass() {
  pass_count=$((pass_count + 1))
  echo "PASS: $1"
}

fail() {
  fail_count=$((fail_count + 1))
  echo "FAIL: $1" >&2
}

assert_eq() {
  local expected="$1" actual="$2" label="$3"
  if [[ "$expected" == "$actual" ]]; then
    pass "$label"
  else
    fail "$label (expected='$expected', actual='$actual')"
  fi
}

assert_contains() {
  local haystack="$1" needle="$2" label="$3"
  if [[ "$haystack" == *"$needle"* ]]; then
    pass "$label"
  else
    fail "$label (missing '$needle' in output)"
  fi
}

assert_file_exists() {
  local path="$1" label="$2"
  if [[ -f "$path" ]]; then
    pass "$label"
  else
    fail "$label (missing file: $path)"
  fi
}

assert_file_absent() {
  local path="$1" label="$2"
  if [[ ! -e "$path" ]]; then
    pass "$label"
  else
    fail "$label (unexpected file exists: $path)"
  fi
}

# Build one synthetic valid IPA accepted by prepare-xtool-ipa.py
TEST_IPA="$TMP_ROOT/test.ipa"
python3 - "$TEST_IPA" "$APP_ID" "$APP_BUILD" <<'PY'
import plistlib, sys, zipfile
ipa_path, app_id, build = sys.argv[1], sys.argv[2], sys.argv[3]
root = "Payload/Caudal.app/"
app = {
    "CFBundleIdentifier": app_id,
    "CFBundleExecutable": "Caudal",
    "CFBundleVersion": build,
    "CFBundleURLTypes": [{"CFBundleURLSchemes": ["caudal"]}],
}
widget = {
    "CFBundleIdentifier": app_id + ".widget",
    "CFBundleExecutable": "Widget",
    "CFBundleVersion": build,
    "NSExtension": {"NSExtensionPointIdentifier": "com.apple.widgetkit-extension"},
}
with zipfile.ZipFile(ipa_path, "w") as z:
    z.writestr(root + "Info.plist", plistlib.dumps(app))
    z.writestr(root + "Caudal", b"host-binary")
    z.writestr(root + "PlugIns/Widget.appex/Info.plist", plistlib.dumps(widget, fmt=plistlib.FMT_BINARY))
    z.writestr(root + "PlugIns/Widget.appex/Widget", b"widget-binary")
    z.writestr(root + "Metadata.appintents/root.ssu.yaml", f"bundleIdentifier: {app_id}\n")
    z.writestr(root + "Metadata.appintents/extract.actionsdata", b'{"actions":{"Prepare":{}}}')
PY

make_mock_xtool() {
  local path="$1"
  cat > "$path" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${MOCK_XTOOL_LOG:-/dev/null}"
cmd="${1:-}"
shift || true
case "$cmd" in
  devices)
    mode="${1:-}"
    if [[ "$mode" == "--usb" && -n "${MOCK_USB_DEVICES:-}" ]]; then
      printf '%s\n' "$MOCK_USB_DEVICES"
    elif [[ "$mode" == "--network" && -n "${MOCK_NET_DEVICES:-}" ]]; then
      printf '%s\n' "$MOCK_NET_DEVICES"
    fi
    exit 0
    ;;
  install)
    if [[ -n "${MOCK_INSTALL_STDERR:-}" ]]; then
      printf '%s\n' "$MOCK_INSTALL_STDERR" >&2
    fi
    exit "${MOCK_INSTALL_RC:-0}"
    ;;
  *)
    echo "unexpected xtool call: $cmd $*" >&2
    exit 99
    ;;
esac
EOF
  chmod +x "$path"
}

make_mock_pymobiledevice3() {
  local path="$1"
  cat > "$path" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${MOCK_PMD_LOG:-/dev/null}"
printf '{"%s": {"CFBundleIdentifier": "%s", "CFBundleVersion": "%s"}}\n' \
  "${MOCK_INSTALLED_APP_ID:-$APP_ID}" \
  "${MOCK_INSTALLED_APP_ID:-$APP_ID}" \
  "${MOCK_INSTALLED_BUILD:-$APP_BUILD}"
EOF
  chmod +x "$path"
}

MOCK_XTOOL="$TMP_ROOT/mock-xtool"
MOCK_PMD="$TMP_ROOT/mock-pymobiledevice3"
make_mock_xtool "$MOCK_XTOOL"
make_mock_pymobiledevice3 "$MOCK_PMD"

# ------------------------------------------------------------------------------
# 1. Unit tests for scripts/ios-signing-record.sh
# ------------------------------------------------------------------------------
echo "=== 1. Unit tests: record write/read, expiry, margin, custom validity ==="
(
  export HOME="$TMP_ROOT/home1"
  unset XDG_STATE_HOME XDG_CONFIG_HOME CAUDAL_IOS_SIGNING_VALIDITY_SECONDS CAUDAL_IOS_RENEW_MARGIN_SECONDS RENEW_INTERVAL_SECONDS
  export CAUDAL_NOW_EPOCH="$EPOCH_DEC_10"
  # shellcheck source=scripts/ios-signing-record.sh
  source "$RECORD_LIB"

  caudal_signing_record_write "$UDID_A" "$EPOCH_DEC_10" usb-install usb "$APP_ID" "$APP_BUILD"
  rec="$(caudal_signing_record_path "$UDID_A")"
  [[ -f "$rec" ]] || exit 11
  [[ "$(caudal_kv_get "$rec" version)" == "1" ]] || exit 12
  [[ "$(caudal_kv_get "$rec" udid)" == "$UDID_A" ]] || exit 13
  [[ "$(caudal_kv_get "$rec" signed_epoch)" == "$EPOCH_DEC_10" ]] || exit 14
  [[ "$(caudal_kv_get "$rec" validity_seconds)" == "$((7 * DAY))" ]] || exit 15
  [[ "$(caudal_kv_get "$rec" expires_epoch)" == "$((EPOCH_DEC_10 + 7 * DAY))" ]] || exit 16
  [[ "$(caudal_kv_get "$rec" source)" == "usb-install" ]] || exit 17
  [[ "$(caudal_kv_get "$rec" transport)" == "usb" ]] || exit 18
  [[ "$(caudal_kv_get "$rec" app_id)" == "$APP_ID" ]] || exit 19
  [[ "$(caudal_kv_get "$rec" build)" == "$APP_BUILD" ]] || exit 20

  # No leftover temp files in devices dir
  leftovers="$(find "$(caudal_signing_devices_dir)" -name '.*.record.*' | wc -l)"
  [[ "$leftovers" -eq 0 ]] || exit 21

  # Before 4 days (3d 23h): no renewal needed
  export CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 4 * DAY - 3600))"
  ! caudal_signing_needs_renewal "$UDID_A" || exit 22

  # Exactly at 4 days (3 days remaining = margin): renewal needed
  export CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 4 * DAY))"
  caudal_signing_needs_renewal "$UDID_A" || exit 23

  # Future-dated record (clock skew) must be treated as invalid/expired
  export CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 - 100))"
  [[ "$(caudal_signing_last_epoch "$UDID_A")" == "0" ]] || exit 24
  caudal_signing_needs_renewal "$UDID_A" || exit 25

  # Invalid UDID rejected
  if caudal_signing_record_write "../bad" "$EPOCH_DEC_10" usb-install usb 2>/dev/null; then
    exit 26
  fi
) && pass "unit: atomic record write/read, 7d expiry, 3d margin, skew & UDID validation" \
  || fail "unit: atomic record write/read, 7d expiry, 3d margin, skew & UDID validation"

# Configurable validity and margin (and legacy RENEW_INTERVAL_SECONDS)
(
  export HOME="$TMP_ROOT/home1b"
  unset XDG_STATE_HOME XDG_CONFIG_HOME RENEW_INTERVAL_SECONDS
  export CAUDAL_IOS_SIGNING_VALIDITY_SECONDS="$((10 * DAY))"
  export CAUDAL_IOS_RENEW_MARGIN_SECONDS="$((2 * DAY))"
  export CAUDAL_NOW_EPOCH="$EPOCH_DEC_10"
  # shellcheck source=scripts/ios-signing-record.sh
  source "$RECORD_LIB"

  caudal_signing_record_write "$UDID_A" "$EPOCH_DEC_10" usb-install usb
  [[ "$(caudal_signing_expires_epoch "$UDID_A")" == "$((EPOCH_DEC_10 + 10 * DAY))" ]] || exit 31
  [[ "$(caudal_signing_renew_after_epoch "$UDID_A")" == "$((EPOCH_DEC_10 + 8 * DAY))" ]] || exit 32
  export CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 7 * DAY))"
  ! caudal_signing_needs_renewal "$UDID_A" || exit 33
  export CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 8 * DAY))"
  caudal_signing_needs_renewal "$UDID_A" || exit 34
) && pass "unit: configurable validity (10d) and margin (2d)" \
  || fail "unit: configurable validity (10d) and margin (2d)"

(
  export HOME="$TMP_ROOT/home1c"
  unset XDG_STATE_HOME XDG_CONFIG_HOME CAUDAL_IOS_SIGNING_VALIDITY_SECONDS CAUDAL_IOS_RENEW_MARGIN_SECONDS
  export RENEW_INTERVAL_SECONDS="$((5 * DAY))"
  export CAUDAL_NOW_EPOCH="$EPOCH_DEC_10"
  # shellcheck source=scripts/ios-signing-record.sh
  source "$RECORD_LIB"

  caudal_signing_record_write "$UDID_A" "$EPOCH_DEC_10" usb-install usb
  [[ "$CAUDAL_SIGNING_RENEW_MARGIN_SECONDS" == "$((2 * DAY))" ]] || exit 35
  [[ "$(caudal_signing_renew_after_epoch "$UDID_A")" == "$((EPOCH_DEC_10 + 5 * DAY))" ]] || exit 36
) && pass "unit: legacy RENEW_INTERVAL_SECONDS mapped to margin" \
  || fail "unit: legacy RENEW_INTERVAL_SECONDS mapped to margin"

# ------------------------------------------------------------------------------
# 2. Legacy migration: Dec 10 global + Dec 2 per-device (exact bug reproduction)
# ------------------------------------------------------------------------------
echo "=== 2. Legacy migration (Dec 10 global beats stale Dec 02 per-device) ==="
HOME_MIG="$TMP_ROOT/home-mig"
STATE_MIG="$HOME_MIG/.local/state/caudal-ios-renew"
mkdir -p "$STATE_MIG"
echo "$EPOCH_DEC_10" > "$STATE_MIG/last-signed-epoch"
echo "$EPOCH_DEC_02" > "$STATE_MIG/last-signed-epoch-$UDID_A"

# 2a. --status is strictly read-only and reports Dec 10 (not Dec 02)
status_out="$(
  HOME="$HOME_MIG" \
  XDG_STATE_HOME="$HOME_MIG/.local/state" \
  XDG_CONFIG_HOME="$HOME_MIG/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 3600))" \
  XTOOL_BIN="$TMP_ROOT/nonexistent-xtool" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  bash "$RENEW_SCRIPT" --status
)"
assert_contains "$status_out" "2026-12-10 21:03:34" "status picks newer Dec 10 global legacy timestamp"
assert_contains "$status_out" "Expira: 2026-12-17 21:03:34" "status computes Dec 17 expiry (+7d)"
assert_file_absent "$STATE_MIG/devices/$UDID_A.record" "status does not mutate/create record file"
assert_file_exists "$STATE_MIG/last-signed-epoch" "status leaves legacy global file untouched"
assert_file_exists "$STATE_MIG/last-signed-epoch-$UDID_A" "status leaves legacy per-device file untouched"

# 2b. Non-status auto-renew run migrates both legacy files and skips renewal
XTOOL_LOG_MIG="$TMP_ROOT/xtool-mig.log"
renew_mig_out="$(
  HOME="$HOME_MIG" \
  XDG_STATE_HOME="$HOME_MIG/.local/state" \
  XDG_CONFIG_HOME="$HOME_MIG/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 3600))" \
  XTOOL_BIN="$MOCK_XTOOL" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  DEVICE_CLI="$MOCK_PMD" \
  IPA_PATH="$TEST_IPA" \
  MOCK_XTOOL_LOG="$XTOOL_LOG_MIG" \
  bash "$RENEW_SCRIPT"
)"
assert_contains "$renew_mig_out" "Registro de $UDID_A migrado desde formato antiguo" "auto-renew logs migration"
assert_contains "$renew_mig_out" "tienen firma vigente" "auto-renew skips renewal after migrating Dec 10 stamp"
assert_file_exists "$STATE_MIG/devices/$UDID_A.record" "canonical v1 record created on migration"
assert_file_exists "$STATE_MIG/last-signed-epoch.migrated" "legacy global file retired to .migrated"
assert_file_exists "$STATE_MIG/last-signed-epoch-$UDID_A.migrated" "legacy per-device file retired to .migrated"
assert_file_absent "$XTOOL_LOG_MIG" "xtool not invoked when migrated record is still valid"

# 2c. Multi-device safety: global last-signed-epoch is NOT attributed when 2 devices configured
HOME_MULTI="$TMP_ROOT/home-multi"
STATE_MULTI="$HOME_MULTI/.local/state/caudal-ios-renew"
mkdir -p "$STATE_MULTI"
echo "$EPOCH_DEC_10" > "$STATE_MULTI/last-signed-epoch"
echo "$EPOCH_DEC_02" > "$STATE_MULTI/last-signed-epoch-$UDID_A"
multi_status="$(
  HOME="$HOME_MULTI" \
  XDG_STATE_HOME="$HOME_MULTI/.local/state" \
  XDG_CONFIG_HOME="$HOME_MULTI/.config" \
  CAUDAL_IOS_UDIDS="$UDID_A,$UDID_B" \
  CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 3600))" \
  XTOOL_BIN="$TMP_ROOT/nonexistent-xtool" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  bash "$RENEW_SCRIPT" --status
)"
assert_contains "$multi_status" "2026-12-02 15:26:59" "multi-device uses per-device legacy epoch for UDID_A"
assert_contains "$multi_status" "sin registro previo" "multi-device does not attribute global stamp to UDID_B"

# ------------------------------------------------------------------------------
# 3. Failure classification & actionable error (unregistered team device)
# ------------------------------------------------------------------------------
echo "=== 3. Failure classification & actionable error handling ==="
UNREG_ERR='Error: Unexpected response, expected status code: created, response: conflict(DeveloperAPI.Operations.ProfilesCreateInstance.Output.Conflict(body: DeveloperAPI.Operations.ProfilesCreateInstance.Output.Conflict.Body.json(DeveloperAPI.Components.Schemas.ErrorResponse(errors: Optional([DeveloperAPI.Components.Schemas.ErrorResponse.ErrorsPayloadPayload(id: Optional("ba3fe8f3"), status: "409", code: "ENTITY_ERROR", title: "There is a problem with the request entity", detail: "There are no current IOS devices on this team matching the provided device IDs.")])))))'

# Unit checks for classifier
(
  # shellcheck source=scripts/ios-signing-record.sh
  source "$RECORD_LIB"
  printf '%s\n' "$UNREG_ERR" > "$TMP_ROOT/err1.log"
  [[ "$(caudal_signing_classify_failure "$TMP_ROOT/err1.log" 1)" == "device_not_registered" ]] || exit 41
  printf 'maximum number of registered devices reached\n' > "$TMP_ROOT/err2.log"
  [[ "$(caudal_signing_classify_failure "$TMP_ROOT/err2.log" 1)" == "device_limit" ]] || exit 42
  printf 'Error: session has expired, run xtool auth login\n' > "$TMP_ROOT/err3.log"
  [[ "$(caudal_signing_classify_failure "$TMP_ROOT/err3.log" 1)" == "auth_required" ]] || exit 43
  [[ "$(caudal_signing_classify_failure "$TMP_ROOT/err3.log" 124)" == "timeout" ]] || exit 44
  printf 'some random failure\n' > "$TMP_ROOT/err4.log"
  [[ "$(caudal_signing_classify_failure "$TMP_ROOT/err4.log" 1)" == "unknown" ]] || exit 45
) && pass "unit: failure classifier covers unregistered/limit/auth/timeout/unknown" \
  || fail "unit: failure classifier covers unregistered/limit/auth/timeout/unknown"

# End-to-end auto-renew failure at day 5: preserves old record & logs actionable hint
set +e
fail_out="$(
  HOME="$HOME_MIG" \
  XDG_STATE_HOME="$HOME_MIG/.local/state" \
  XDG_CONFIG_HOME="$HOME_MIG/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 5 * DAY))" \
  XTOOL_BIN="$MOCK_XTOOL" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  DEVICE_CLI="$MOCK_PMD" \
  IPA_PATH="$TEST_IPA" \
  MOCK_NET_DEVICES="My iPhone [network]: $UDID_A" \
  MOCK_INSTALL_RC=1 \
  MOCK_INSTALL_STDERR="$UNREG_ERR" \
  bash "$RENEW_SCRIPT" 2>&1
)"
fail_rc=$?
set -e

assert_eq "1" "$fail_rc" "auto-renew exits non-zero when Apple rejects device"
assert_contains "$fail_out" "ERROR (device_not_registered)" "auto-renew logs classified error code"
assert_contains "$fail_out" "bash scripts/ios-personal-install.sh" "auto-renew prints actionable USB recovery hint"
assert_file_exists "$STATE_MIG/devices/$UDID_A.last-error" "last-error sidecar written on failure"

# Verify signing date did NOT move after failure
rec_after_fail="$(awk -F= '$1=="signed_epoch"{print $2}' "$STATE_MIG/devices/$UDID_A.record")"
assert_eq "$EPOCH_DEC_10" "$rec_after_fail" "failed renewal does not advance signed_epoch"

# Verify --status shows the last error
status_with_err="$(
  HOME="$HOME_MIG" \
  XDG_STATE_HOME="$HOME_MIG/.local/state" \
  XDG_CONFIG_HOME="$HOME_MIG/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$((EPOCH_DEC_10 + 5 * DAY + 60))" \
  XTOOL_BIN="$TMP_ROOT/nonexistent-xtool" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  bash "$RENEW_SCRIPT" --status
)"
assert_contains "$status_with_err" "Último error" "status surfaces last error"
assert_contains "$status_with_err" "device_not_registered" "status surfaces error code"

# ------------------------------------------------------------------------------
# 4. End-to-end: ios-personal-install.sh -> ios-personal-auto-renew.sh handoff
# ------------------------------------------------------------------------------
echo "=== 4. End-to-end: USB install -> skip -> Wi-Fi renew -> verify failure ==="
HOME_E2E="$TMP_ROOT/home-e2e"
STATE_E2E="$HOME_E2E/.local/state/caudal-ios-renew"
mkdir -p "$STATE_E2E/devices"
# Pre-seed an old error to verify successful USB install clears it
printf 'epoch=%s\ncode=device_not_registered\nmessage=old error\n' "$EPOCH_DEC_02" > "$STATE_E2E/devices/$UDID_A.last-error"
echo "$EPOCH_DEC_02" > "$STATE_E2E/last-signed-epoch"

T0="$EPOCH_DEC_10"
install_out="$(
  HOME="$HOME_E2E" \
  XDG_STATE_HOME="$HOME_E2E/.local/state" \
  XDG_CONFIG_HOME="$HOME_E2E/.config" \
  CAUDAL_NOW_EPOCH="$T0" \
  XTOOL_BIN="$MOCK_XTOOL" \
  DEVICE_CLI="$MOCK_PMD" \
  MOCK_USB_DEVICES="My iPhone [usb]: $UDID_A" \
  MOCK_INSTALL_RC=0 \
  MOCK_INSTALLED_APP_ID="$APP_ID" \
  MOCK_INSTALLED_BUILD="$APP_BUILD" \
  bash "$INSTALL_SCRIPT" "$TEST_IPA"
)"
assert_contains "$install_out" "Registro de firma actualizado para $UDID_A" "USB install reports updated signing record"
assert_file_exists "$STATE_E2E/devices/$UDID_A.record" "USB install writes per-device record"
assert_file_absent "$STATE_E2E/devices/$UDID_A.last-error" "USB install clears previous last-error"
assert_file_exists "$STATE_E2E/last-signed-epoch.migrated" "USB install retires legacy global file"
assert_eq "usb-install" "$(awk -F= '$1=="source"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "record source is usb-install"
assert_eq "$T0" "$(awk -F= '$1=="signed_epoch"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "record signed_epoch matches T0"

# 4b. Auto-renew at T0 + 2 days must NOT renew
XTOOL_LOG_E2E="$TMP_ROOT/xtool-e2e.log"
skip_out="$(
  HOME="$HOME_E2E" \
  XDG_STATE_HOME="$HOME_E2E/.local/state" \
  XDG_CONFIG_HOME="$HOME_E2E/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$((T0 + 2 * DAY))" \
  XTOOL_BIN="$MOCK_XTOOL" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  DEVICE_CLI="$MOCK_PMD" \
  IPA_PATH="$TEST_IPA" \
  MOCK_XTOOL_LOG="$XTOOL_LOG_E2E" \
  bash "$RENEW_SCRIPT"
)"
assert_contains "$skip_out" "tienen firma vigente" "auto-renew skips at T0 + 2d"
assert_file_absent "$XTOOL_LOG_E2E" "auto-renew does not run xtool when valid"

# 4c. Auto-renew at T0 + 4d + 60s renews over Wi-Fi and updates record
T1="$((T0 + 4 * DAY + 60))"
renew_ok_out="$(
  HOME="$HOME_E2E" \
  XDG_STATE_HOME="$HOME_E2E/.local/state" \
  XDG_CONFIG_HOME="$HOME_E2E/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$T1" \
  XTOOL_BIN="$MOCK_XTOOL" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  DEVICE_CLI="$MOCK_PMD" \
  IPA_PATH="$TEST_IPA" \
  MOCK_XTOOL_LOG="$XTOOL_LOG_E2E" \
  MOCK_NET_DEVICES="My iPhone [network]: $UDID_A" \
  MOCK_INSTALL_RC=0 \
  MOCK_INSTALLED_APP_ID="$APP_ID" \
  MOCK_INSTALLED_BUILD="$APP_BUILD" \
  bash "$RENEW_SCRIPT"
)"
assert_contains "$renew_ok_out" "Renovación verificada" "auto-renew verifies and completes at T0 + 4d"
assert_eq "auto-renew" "$(awk -F= '$1=="source"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "record source updated to auto-renew"
assert_eq "network" "$(awk -F= '$1=="transport"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "record transport updated to network"
assert_eq "$T1" "$(awk -F= '$1=="signed_epoch"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "record signed_epoch updated to T1"
assert_eq "$((T1 + 7 * DAY))" "$(awk -F= '$1=="expires_epoch"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "record expires_epoch updated to T1 + 7d"

# 4d. Verification mismatch does NOT advance signed_epoch
T2="$((T1 + 5 * DAY))"
set +e
mismatch_out="$(
  HOME="$HOME_E2E" \
  XDG_STATE_HOME="$HOME_E2E/.local/state" \
  XDG_CONFIG_HOME="$HOME_E2E/.config" \
  CAUDAL_IOS_UDID="$UDID_A" \
  CAUDAL_NOW_EPOCH="$T2" \
  XTOOL_BIN="$MOCK_XTOOL" \
  NETMUXD_BIN="$TMP_ROOT/nonexistent-netmuxd" \
  DEVICE_CLI="$MOCK_PMD" \
  IPA_PATH="$TEST_IPA" \
  MOCK_NET_DEVICES="My iPhone [network]: $UDID_A" \
  MOCK_INSTALL_RC=0 \
  MOCK_INSTALLED_APP_ID="$APP_ID" \
  MOCK_INSTALLED_BUILD="999" \
  bash "$RENEW_SCRIPT" 2>&1
)"
mismatch_rc=$?
set -e
assert_eq "1" "$mismatch_rc" "auto-renew fails when installed build mismatches"
assert_contains "$mismatch_out" "ERROR (verify_failed)" "auto-renew logs verify_failed"
assert_eq "$T1" "$(awk -F= '$1=="signed_epoch"{print $2}' "$STATE_E2E/devices/$UDID_A.record")" "verify_failed does not advance signed_epoch"

echo ""
echo "Summary: $pass_count passed, $fail_count failed"
((fail_count == 0))
