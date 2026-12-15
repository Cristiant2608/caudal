"""Regression tests for xtool IPA staging and Caudal iOS Bundle ID consistency."""
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile
import unittest
import zipfile

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO_ROOT / "scripts"

spec = importlib.util.spec_from_file_location("prepare", SCRIPTS_DIR / "prepare-xtool-ipa.py")
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)

PREFIX = "XTL-TEAMID."
APP_ID = PREFIX + "com.caudal.firefly"


def load_app_config(extra_env=None):
    env = os.environ.copy()
    for key in ("APP_VARIANT", "IOS_BUNDLE_ID", "PERSONAL_APP_IDENTIFIER", "XTOOL_TEAM_PREFIX"):
        env.pop(key, None)
    if extra_env:
        env.update(extra_env)
    script = (
        "import('./app.config.js').then((m) => {"
        "  process.stdout.write(JSON.stringify(m.default || m));"
        "});"
    )
    res = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(res.stdout)


class SigningIdentityTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.source = Path(self.directory.name) / "original.ipa"
        self.staged = Path(self.directory.name) / "staged.ipa"
        self.create_ipa(APP_ID)

    def create_ipa(self, app_id, metadata_id=None):
        root = "Payload/Caudal.app/"
        app = {
            "CFBundleIdentifier": app_id,
            "CFBundleDisplayName": "Caudal",
            "CFBundleExecutable": "Caudal",
            "CFBundleVersion": "13",
            "CFBundleShortVersionString": "1.0.0",
            "CFBundleURLTypes": [{"CFBundleURLSchemes": ["caudal"]}],
        }
        widget = {
            "CFBundleIdentifier": app_id + ".quickaccess",
            "CFBundleExecutable": "CaudalQuickAccessWidget",
            "CFBundleVersion": "13",
            "NSExtension": {"NSExtensionPointIdentifier": "com.apple.widgetkit-extension"},
        }
        with zipfile.ZipFile(self.source, "w") as archive:
            archive.writestr(root + "Info.plist", plistlib.dumps(app))
            archive.writestr(root + "Caudal", b"host-executable")
            archive.writestr(
                root + "PlugIns/CaudalQuickAccessWidget.appex/Info.plist",
                plistlib.dumps(widget, fmt=plistlib.FMT_BINARY),
            )
            archive.writestr(
                root + "PlugIns/CaudalQuickAccessWidget.appex/CaudalQuickAccessWidget",
                b"widget-executable",
            )
            archive.writestr(
                root + "Metadata.appintents/root.ssu.yaml",
                "bundleIdentifier: " + (metadata_id or app_id) + "\n",
            )
            archive.writestr(
                root + "Metadata.appintents/extract.actionsdata",
                b'{"actions":{"Prepare":{}}}',
            )

    def test_staging_preserves_metadata_and_restores_compiled_identity_after_signing(self):
        identity = prepare.prepare(self.source, self.staged)
        self.assertEqual(identity["app_id"], APP_ID)
        self.assertEqual(identity["widget_id"], APP_ID + ".quickaccess")
        self.assertEqual(identity["build"], "13")
        signed = Path(self.directory.name) / "signed.ipa"
        with (
            zipfile.ZipFile(self.source) as original,
            zipfile.ZipFile(self.staged) as staged,
            zipfile.ZipFile(signed, "w") as output,
        ):
            changed = []
            for name in original.namelist():
                data = staged.read(name)
                if data != original.read(name):
                    changed.append(name)
                    info = plistlib.loads(data)
                    self.assertFalse(info["CFBundleIdentifier"].startswith("XTL-"))
                    # Model the actual xtool upsertApp behavior: always prefix.
                    info["CFBundleIdentifier"] = PREFIX + info["CFBundleIdentifier"]
                    self.assertEqual(info, plistlib.loads(original.read(name)))
                    data = plistlib.dumps(info)
                output.writestr(name, data)
            self.assertEqual(len(changed), 2)
        verifier_spec = importlib.util.spec_from_file_location(
            "verify", SCRIPTS_DIR / "verify-ios-probe.py"
        )
        verifier = importlib.util.module_from_spec(verifier_spec)
        verifier_spec.loader.exec_module(verifier)
        verifier.verify(signed, APP_ID, APP_ID + ".quickaccess", "caudal")

    def test_rejects_duplicate_or_missing_prefix(self):
        for identifier in [PREFIX + APP_ID, "com.caudal.firefly"]:
            self.create_ipa(identifier)
            with self.assertRaises(ValueError):
                prepare.prepare(self.source, self.staged)

    def test_rejects_mismatched_compiled_metadata(self):
        self.create_ipa(APP_ID, "com.caudal.firefly")
        with self.assertRaises(ValueError):
            prepare.prepare(self.source, self.staged)

    def test_never_overwrites_original(self):
        with self.assertRaises(ValueError):
            prepare.prepare(self.source, self.source)


class BundleIdConsistencyTests(unittest.TestCase):
    def test_default_production_uses_caudal_bundle_id_with_caudal_branding(self):
        cfg = load_app_config()
        self.assertEqual(cfg["ios"]["bundleIdentifier"], "com.caudal.firefly")
        self.assertEqual(cfg["ios"]["infoPlist"]["CFBundleDisplayName"], "Caudal")
        self.assertEqual(cfg["ios"]["icon"], "./src/images/icon-caudal.png")

    def test_personal_variant_uses_xtl_prefixed_bundle_id(self):
        cfg = load_app_config({"APP_VARIANT": "personal"})
        self.assertEqual(
            cfg["ios"]["bundleIdentifier"],
            "XTL-TEAMID.com.caudal.firefly",
        )
        self.assertEqual(cfg["ios"]["infoPlist"]["CFBundleDisplayName"], "Caudal")

    def test_ios_bundle_id_env_override_for_custom_caudal_install(self):
        cfg_default = load_app_config({"IOS_BUNDLE_ID": "com.example.caudal"})
        self.assertEqual(cfg_default["ios"]["bundleIdentifier"], "com.example.caudal")

        cfg_personal = load_app_config(
            {"APP_VARIANT": "personal", "IOS_BUNDLE_ID": "com.example.caudal"}
        )
        self.assertEqual(
            cfg_personal["ios"]["bundleIdentifier"],
            "XTL-TEAMID.com.example.caudal",
        )

    def test_explicit_personal_app_identifier_override_takes_precedence(self):
        cfg = load_app_config(
            {
                "APP_VARIANT": "personal",
                "IOS_BUNDLE_ID": "com.example.caudal",
                "PERSONAL_APP_IDENTIFIER": "XTL-CUSTOM1.com.example.caudal",
            }
        )
        self.assertEqual(
            cfg["ios"]["bundleIdentifier"],
            "XTL-CUSTOM1.com.example.caudal",
        )


if __name__ == "__main__":
    unittest.main()
