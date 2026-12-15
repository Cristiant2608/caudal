#!/usr/bin/env bash
set -euo pipefail

export EXPO_HOME="${EXPO_HOME:-/tmp/.expo}"
export EXPO_NO_TELEMETRY=1
mkdir -p "$EXPO_HOME"

PROJECT_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
IPA_PATH="${1:-$PROJECT_ROOT/artifacts/caudal-unsigned.ipa}"
HERMESC="$PROJECT_ROOT/node_modules/react-native/sdks/hermesc/linux64-bin/hermesc"
PACKAGE_JSON="$PROJECT_ROOT/package.json"
CAUDAL_ICON="$PROJECT_ROOT/src/images/icon-caudal.png"

echo "=== 0. Verificando prerrequisitos (package.json, IPA base, Hermes e icono Caudal) ==="
if [[ ! -f "$PACKAGE_JSON" ]]; then
  echo "ERROR: No se encontró $PACKAGE_JSON" >&2
  exit 1
fi
if [[ ! -f "$IPA_PATH" ]]; then
  echo "ERROR: No se encontró el IPA base en $IPA_PATH" >&2
  exit 1
fi
if [[ ! -x "$HERMESC" ]]; then
  echo "ERROR: No se encontró el compilador Hermes en $HERMESC (ejecuta npm install)." >&2
  exit 1
fi
if [[ ! -f "$CAUDAL_ICON" ]]; then
  echo "ERROR: No se encontró el icono de Caudal en $CAUDAL_ICON" >&2
  exit 1
fi

PKG_META="$(python3 -c 'import json, sys; p = json.load(open(sys.argv[1])); print(p.get("name", ""), p.get("version", ""), sep="\t")' "$PACKAGE_JSON")"
PKG_NAME="${PKG_META%%$'\t'*}"
PKG_VERSION="${PKG_META#*$'\t'}"
if [[ -z "$PKG_NAME" || -z "$PKG_VERSION" ]]; then
  echo "ERROR: package.json no contiene name/version válidos." >&2
  exit 1
fi
echo "Paquete verificado: ${PKG_NAME}@${PKG_VERSION}"

echo "=== 1. Exportando bundle React Native para iOS ==="
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/caudal-ios-bundle.XXXXXX")"
trap 'rm -rf -- "$TEMP_DIR"' EXIT

npx expo export:embed \
  --platform ios \
  --dev false \
  --entry-file index.js \
  --bundle-output "$TEMP_DIR/raw.jsbundle" \
  --assets-dest "$TEMP_DIR/assets"

if [[ ! -s "$TEMP_DIR/raw.jsbundle" ]]; then
  echo "ERROR: Metro no generó un bundle JS válido en $TEMP_DIR/raw.jsbundle" >&2
  exit 1
fi

ASSET_COUNT="$(find "$TEMP_DIR/assets" -type f 2>/dev/null | wc -l)"
if [[ "$ASSET_COUNT" -eq 0 ]]; then
  echo "ERROR: Metro no exportó ningún asset en $TEMP_DIR/assets" >&2
  exit 1
fi
echo "Metro exportó $ASSET_COUNT archivos de assets."

echo "=== 2. Compilando bytecode con Hermes (HBC 96) ==="
"$HERMESC" -emit-binary -out "$TEMP_DIR/main.jsbundle" "$TEMP_DIR/raw.jsbundle"
if [[ ! -s "$TEMP_DIR/main.jsbundle" ]]; then
  echo "ERROR: Hermes no generó bytecode válido en $TEMP_DIR/main.jsbundle" >&2
  exit 1
fi

echo "=== 3. Inyectando bundle compilado, assets, marca Caudal e iconos en $IPA_PATH ==="
python3 - "$IPA_PATH" "$TEMP_DIR/main.jsbundle" "$CAUDAL_ICON" "$TEMP_DIR/assets" "$PKG_NAME" "$PKG_VERSION" <<'PY'
import io, os, plistlib, re, shutil, sys, zipfile
from pathlib import Path

ipa_path = sys.argv[1]
bundle_path = sys.argv[2]
icon_src = Path(sys.argv[3])
assets_root = Path(sys.argv[4])
pkg_name = sys.argv[5]
pkg_version = sys.argv[6]
backup_path = ipa_path + '.bak'

REQUIRED_ICONS = (
    ('AppIcon60x60@2x.png', 120),
    ('AppIcon60x60@3x.png', 180),
    ('AppIcon76x76@2x~ipad.png', 152),
)

asset_files = {}
if assets_root.is_dir():
    for fpath in assets_root.rglob('*'):
        if fpath.is_file():
            rel = fpath.relative_to(assets_root).as_posix()
            asset_files[rel] = fpath.read_bytes()

if not asset_files:
    raise RuntimeError('No se encontraron assets exportados por Metro para empaquetar')

icon_bytes = {}
if not icon_src.is_file():
    raise RuntimeError(f'Falta el icono fuente de Caudal: {icon_src}')

try:
    from PIL import Image
except Exception as exc:
    raise RuntimeError(f'Pillow (PIL) es requerido para generar los iconos de Caudal: {exc}') from exc

base_img = Image.open(icon_src).convert('RGB')
for fname, size in REQUIRED_ICONS:
    buf = io.BytesIO()
    base_img.resize((size, size), Image.Resampling.LANCZOS).save(buf, format='PNG', optimize=True)
    icon_bytes[fname] = buf.getvalue()

shutil.copyfile(backup_path if not os.path.exists(ipa_path) else ipa_path, backup_path)
temp_ipa = ipa_path + '.tmp'

with zipfile.ZipFile(backup_path, 'r') as zin:
    app_plist_path = next(
        (n for n in zin.namelist() if n.startswith('Payload/') and n.endswith('.app/Info.plist') and n.count('/') == 2),
        None,
    )
    if not app_plist_path:
        raise RuntimeError('No se encontró Payload/*.app/Info.plist en el IPA')
    app_prefix = app_plist_path.removesuffix('Info.plist')
    bundle_target = app_prefix + 'main.jsbundle'

    written = set()
    with zipfile.ZipFile(temp_ipa, 'w', compression=zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            fname = item.filename
            if fname == bundle_target:
                with open(bundle_path, 'rb') as f:
                    zout.writestr(item, f.read())
                written.add(fname)
            elif fname == app_plist_path:
                raw = zin.read(fname)
                plist = plistlib.loads(raw)
                plist['CFBundleDisplayName'] = 'Caudal'
                plist['CFBundleName'] = 'Caudal'
                plist['CFBundleShortVersionString'] = pkg_version
                if icon_bytes:
                    plist['CFBundleIcons'] = {
                        'CFBundlePrimaryIcon': {
                            'CFBundleIconFiles': ['AppIcon60x60', 'AppIcon76x76'],
                        }
                    }
                    plist['CFBundleIcons~ipad'] = {
                        'CFBundlePrimaryIcon': {
                            'CFBundleIconFiles': ['AppIcon60x60', 'AppIcon76x76'],
                        }
                    }
                url_types = plist.get('CFBundleURLTypes') or []
                if url_types and isinstance(url_types[0], dict):
                    schemes = list(url_types[0].get('CFBundleURLSchemes') or [])
                    if 'caudal' not in schemes:
                        schemes.append('caudal')
                    url_types[0]['CFBundleURLSchemes'] = schemes
                    plist['CFBundleURLTypes'] = url_types
                fmt = plistlib.FMT_BINARY if raw.startswith(b'bplist') else plistlib.FMT_XML
                zout.writestr(item, plistlib.dumps(plist, fmt=fmt))
                written.add(fname)
            elif fname.startswith(app_prefix) and fname[len(app_prefix):] in icon_bytes:
                zout.writestr(item, icon_bytes[fname[len(app_prefix):]])
                written.add(fname)
            elif fname.startswith(app_prefix) and fname[len(app_prefix):] in asset_files:
                zout.writestr(item, asset_files[fname[len(app_prefix):]])
                written.add(fname)
            else:
                zout.writestr(item, zin.read(fname))
                written.add(fname)

        # Add any new icon resolutions (e.g. AppIcon60x60@3x.png for iPhone 16 Pro) not previously in IPA
        for icon_name, data in icon_bytes.items():
            full_name = app_prefix + icon_name
            if full_name not in written:
                zout.writestr(full_name, data)
                written.add(full_name)

        # Add any newly bundled Metro image assets (e.g. Caudal splash/privacy icon)
        for rel_asset, data in asset_files.items():
            full_name = app_prefix + rel_asset
            if full_name not in written:
                zout.writestr(full_name, data)
                written.add(full_name)

os.replace(temp_ipa, ipa_path)
if os.path.exists(backup_path):
    os.remove(backup_path)

# Post-package verification & pre-install identity summary
with zipfile.ZipFile(ipa_path, 'r') as zcheck:
    names = set(zcheck.namelist())
    if bundle_target not in names or zcheck.getinfo(bundle_target).file_size == 0:
        raise RuntimeError('Verificación fallida: main.jsbundle ausente o vacío en el IPA')
    missing_icons = [name for name, _ in REQUIRED_ICONS if (app_prefix + name) not in names or zcheck.getinfo(app_prefix + name).file_size == 0]
    if missing_icons:
        raise RuntimeError(f'Verificación fallida: faltan iconos de Caudal en el IPA: {missing_icons}')
    missing_assets = [rel for rel in asset_files if (app_prefix + rel) not in names]
    if missing_assets:
        raise RuntimeError(f'Verificación fallida: faltan {len(missing_assets)} assets de Metro en el IPA')

    verified_plist = plistlib.loads(zcheck.read(app_plist_path))
    bundle_id = verified_plist.get('CFBundleIdentifier', '')
    display_name = verified_plist.get('CFBundleDisplayName', '')
    short_version = verified_plist.get('CFBundleShortVersionString', '')
    build_number = str(verified_plist.get('CFBundleVersion', ''))
    if not bundle_id or display_name != 'Caudal' or short_version != pkg_version:
        raise RuntimeError(
            f'Verificación fallida en Info.plist: id={bundle_id!r}, display={display_name!r}, version={short_version!r}'
        )
    ssu_path = app_prefix + 'Metadata.appintents/root.ssu.yaml'
    if ssu_path in names:
        ssu_text = zcheck.read(ssu_path).decode('utf-8', errors='replace')
        if f'bundleIdentifier: {bundle_id}' not in ssu_text:
            raise RuntimeError(f'Verificación fallida: App Intents metadata no coincide con {bundle_id}')

    unprefixed_id = re.sub(r'^XTL-[A-Z0-9]+\.', '', bundle_id)
    bundle_kb = zcheck.getinfo(bundle_target).file_size / 1024.0
    print('IPA verificado y empaquetado correctamente:')
    print(f'  Paquete:        {pkg_name}@{pkg_version}')
    print(f'  Display Name:   {display_name}')
    print(f'  Bundle ID:      {bundle_id} (base: {unprefixed_id})')
    print(f'  Versión/Build:  {short_version} (build {build_number})')
    print(f'  Hermes Bundle:  {bundle_kb:.1f} KiB')
    print(f'  Metro Assets:   {len(asset_files)} archivos verificados')
    print(f'  Iconos Caudal:  {", ".join(name for name, _ in REQUIRED_ICONS)}')
PY

echo "=== 4. Firmando e instalando en el iPhone conectado (USB o Wi-Fi) vía xtool ==="
DEVICE_CLI="$PROJECT_ROOT/.tools/mobile-device/bin/pymobiledevice3"
HAS_USB_DEVICE=0
if [[ -x "$DEVICE_CLI" ]]; then
  DEVICE_INFO=$("$DEVICE_CLI" usbmux list 2>/dev/null || true)
  if [[ -n "$DEVICE_INFO" && "$DEVICE_INFO" != "[]" ]]; then
    HAS_USB_DEVICE=1
    DEV_NAME=$(python3 -c "import json, sys; d = json.loads(sys.argv[1]); print(d[0].get('DeviceName', 'iPhone') if d else 'iPhone')" "$DEVICE_INFO" 2>/dev/null || echo "iPhone")
    echo "Dispositivo USB detectado: $DEV_NAME"
  fi
fi

if [[ "$HAS_USB_DEVICE" -eq 1 ]]; then
  bash "$PROJECT_ROOT/scripts/ios-personal-install.sh" "$IPA_PATH"
else
  echo "Sin dispositivo USB; instalando por Wi-Fi vía netmuxd + xtool..."
  IPA_PATH="$IPA_PATH" bash "$PROJECT_ROOT/scripts/ios-personal-auto-renew.sh" --force
fi

echo "=== Instalación completada con éxito en el dispositivo! ==="
