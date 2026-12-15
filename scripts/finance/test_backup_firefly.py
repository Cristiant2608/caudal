#!/usr/bin/env python3
"""Tests unitarios para scripts/finance/backup_firefly.py."""

from __future__ import annotations

import gzip
import io
import json
import os
import stat
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import backup_firefly as bf  # noqa: E402


class _FakeHTTPResponse:
    def __init__(self, payload: dict):
        self._body = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


class TestBackupFireflySecurity(unittest.TestCase):
    def test_validate_firefly_url_enforces_https_only(self):
        self.assertEqual(
            bf.validate_firefly_url("https://firefly.example.com/"),
            "https://firefly.example.com",
        )
        invalid_urls = [
            "",
            "http://firefly.example.com",
            "http://192.0.2.10:8080",
            "ftp://firefly.example.com",
            "https://user:pass@firefly.example.com",
            "https://user@firefly.example.com",
            "https://firefly.example.com?foo=bar",
            "https://firefly.example.com#section",
            "https://",
        ]
        for bad in invalid_urls:
            with self.subTest(url=bad):
                with self.assertRaises(RuntimeError):
                    bf.validate_firefly_url(bad)

    def test_no_redirect_handler_blocks_redirects(self):
        handler = bf.NoRedirect()
        self.assertIsNone(
            handler.redirect_request(None, None, 302, "Found", {}, "https://evil.example.com")
        )

    def test_firefly_get_rejects_non_api_v1_endpoint(self):
        with self.assertRaises(RuntimeError):
            bf.firefly_get("https://firefly.example.com", "tok", "/api/v2/accounts")
        with self.assertRaises(RuntimeError):
            bf.firefly_get("https://firefly.example.com", "tok", "/login")

    def test_firefly_get_sets_user_agent_and_no_redirect_opener(self):
        captured_req = {}

        class _FakeOpener:
            def open(self, req, timeout=None):
                captured_req["req"] = req
                captured_req["timeout"] = timeout
                return _FakeHTTPResponse({"data": []})

        with mock.patch("urllib.request.build_opener", return_value=_FakeOpener()) as mock_builder:
            res = bf.firefly_get("https://firefly.example.com", "secret-token-123", "/api/v1/accounts?page=1")

        self.assertEqual(res, {"data": []})
        mock_builder.assert_called_once_with(bf.NoRedirect)
        req = captured_req["req"]
        self.assertEqual(req.get_header("User-agent"), "Caudal/1.0")
        self.assertEqual(req.get_header("Authorization"), "Bearer secret-token-123")
        self.assertEqual(req.get_header("Accept"), "application/json")
        self.assertEqual(req.get_method(), "GET")


class TestBackupFireflyPagination(unittest.TestCase):
    def test_fetch_paginated_endpoint_collects_multiple_pages(self):
        pages = {
            1: {"data": [{"id": "1"}, {"id": "2"}], "meta": {"pagination": {"total_pages": 3}}},
            2: {"data": [{"id": "3"}, {"id": "4"}], "meta": {"pagination": {"total_pages": 3}}},
            3: {"data": [{"id": "5"}], "meta": {"pagination": {"total_pages": 3}}},
        }
        seen_endpoints = []

        def fake_get(base_url, token, endpoint):
            seen_endpoints.append(endpoint)
            qs = urllib.parse.parse_qs(urllib.parse.urlsplit(endpoint).query)
            page = int(qs["page"][0])
            return pages[page]

        with mock.patch.object(bf, "firefly_get", side_effect=fake_get):
            rows = bf.fetch_paginated_endpoint("https://firefly.example.com", "tok", "transactions", limit=2)

        self.assertEqual([r["id"] for r in rows], ["1", "2", "3", "4", "5"])
        self.assertEqual(
            seen_endpoints,
            [
                "/api/v1/transactions?limit=2&page=1",
                "/api/v1/transactions?limit=2&page=2",
                "/api/v1/transactions?limit=2&page=3",
            ],
        )

    def test_fetch_paginated_endpoint_handles_empty_zero_total_pages(self):
        with mock.patch.object(
            bf,
            "firefly_get",
            return_value={"data": [], "meta": {"pagination": {"total_pages": 0}}},
        ):
            rows = bf.fetch_paginated_endpoint("https://firefly.example.com", "tok", "bills")
        self.assertEqual(rows, [])

    def test_fetch_paginated_endpoint_rejects_invalid_pagination_or_data(self):
        with mock.patch.object(bf, "firefly_get", return_value={"data": {"not": "a list"}}):
            with self.assertRaises(RuntimeError):
                bf.fetch_paginated_endpoint("https://firefly.example.com", "tok", "accounts")

        with mock.patch.object(
            bf,
            "firefly_get",
            return_value={"data": [], "meta": {"pagination": {"total_pages": 99999}}},
        ):
            with self.assertRaises(RuntimeError):
                bf.fetch_paginated_endpoint("https://firefly.example.com", "tok", "accounts", max_pages=10)


class TestBackupFireflyAtomicWriteAndRetention(unittest.TestCase):
    def test_atomic_gzip_write_enforces_0700_dir_and_0600_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "backups"
            out_dir.mkdir(mode=0o755)
            os.chmod(out_dir, 0o755)

            target = out_dir / "personal-20261215-120000.json.gz"
            payload = {"schema_version": 1, "profile": "personal", "data": {"accounts": [{"id": "1"}]}}
            bf.write_gzip_json_atomic(target, payload)

            dir_mode = stat.S_IMODE(out_dir.stat().st_mode)
            file_mode = stat.S_IMODE(target.stat().st_mode)
            self.assertEqual(dir_mode, 0o700)
            self.assertEqual(file_mode, 0o600)

            with gzip.open(target, "rt", encoding="utf-8") as fh:
                loaded = json.load(fh)
            self.assertEqual(loaded, payload)

            leftovers = [p for p in out_dir.iterdir() if p.name.endswith(".tmp")]
            self.assertEqual(leftovers, [])

    def test_atomic_write_cleans_temp_file_on_serialization_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "backups"
            target = out_dir / "personal-20261215-120000.json.gz"
            with self.assertRaises(TypeError):
                bf.write_gzip_json_atomic(target, {"bad": object()})

            self.assertFalse(target.exists())
            leftovers = list(out_dir.iterdir())
            self.assertEqual(leftovers, [])

    def test_prune_old_backups_keeps_newest_per_profile_and_ignores_unrelated(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp)
            personal_names = [
                "personal-20261201-010000.json.gz",
                "personal-20261202-010000.json.gz",
                "personal-20261203-010000.json.gz",
                "personal-20261204-010000.json.gz",
            ]
            household_names = [
                "household-20261201-010000.json.gz",
                "household-20261202-010000.json.gz",
                "household-20261203-010000.json.gz",
            ]
            unrelated = out_dir / "notes.txt"
            unrelated.write_text("keep me", encoding="utf-8")

            for name in personal_names + household_names:
                (out_dir / name).write_bytes(b"gz")

            removed = bf.prune_old_backups(out_dir, "personal", keep=2)
            self.assertEqual(
                [p.name for p in removed],
                ["personal-20261202-010000.json.gz", "personal-20261201-010000.json.gz"],
            )

            remaining_personal = [p.name for p in bf.list_profile_backups(out_dir, "personal")]
            remaining_household = [p.name for p in bf.list_profile_backups(out_dir, "household")]
            self.assertEqual(
                remaining_personal,
                ["personal-20261204-010000.json.gz", "personal-20261203-010000.json.gz"],
            )
            self.assertEqual(len(remaining_household), 3)
            self.assertTrue(unrelated.exists())


class TestBackupFireflyEndToEndAndPrivacy(unittest.TestCase):
    SENTINEL_PERSONAL_TOKEN = "PERSONAL_SUPER_SECRET_TOKEN_987654"
    SENTINEL_HOUSEHOLD_TOKEN = "HOUSEHOLD_SUPER_SECRET_TOKEN_123456"
    SENTINEL_EMAIL = "usuario.privado@example.com"
    SENTINEL_HOUSEHOLD_EMAIL = "household@example.com"
    SENTINEL_AMOUNT = "4321987.65"
    SENTINEL_DESCRIPTION = "Compra Ultra Secreta Joyeria XYZ"

    def _fake_firefly_get(self, base_url: str, token: str, endpoint: str):
        is_household = token == self.SENTINEL_HOUSEHOLD_TOKEN
        email_val = self.SENTINEL_HOUSEHOLD_EMAIL if is_household else self.SENTINEL_EMAIL
        path = urllib.parse.urlsplit(endpoint).path
        qs = urllib.parse.parse_qs(urllib.parse.urlsplit(endpoint).query)
        page = int(qs.get("page", ["1"])[0])

        if path == "/api/v1/about/user":
            return {"data": {"type": "users", "id": "2" if is_household else "1", "attributes": {"email": email_val}}}

        if path == "/api/v1/transactions":
            if page == 1:
                return {
                    "data": [
                        {
                            "id": "tx-1",
                            "attributes": {
                                "transactions": [
                                    {
                                        "amount": self.SENTINEL_AMOUNT,
                                        "description": self.SENTINEL_DESCRIPTION,
                                    }
                                ]
                            },
                        }
                    ],
                    "meta": {"pagination": {"total_pages": 2}},
                }
            return {
                "data": [{"id": "tx-2", "attributes": {"transactions": [{"amount": "15000", "description": "Cafe"}]}}],
                "meta": {"pagination": {"total_pages": 2}},
            }

        resource = path.removeprefix("/api/v1/")
        return {
            "data": [{"id": f"{resource}-1", "type": resource}],
            "meta": {"pagination": {"total_pages": 1}},
        }

    def test_dual_profile_backup_and_zero_secret_or_pii_leakage(self):
        with tempfile.TemporaryDirectory() as tmp:
            env_file = Path(tmp) / "env"
            env_file.write_text(
                f'FIREFLY_URL="https://firefly.example.com"\n'
                f'FIREFLY_TOKEN="{self.SENTINEL_PERSONAL_TOKEN}"\n'
                f'HOUSEHOLD_FIREFLY_TOKEN="{self.SENTINEL_HOUSEHOLD_TOKEN}"\n',
                encoding="utf-8",
            )
            out_dir = Path(tmp) / "out"
            stdout_buf = io.StringIO()
            stderr_buf = io.StringIO()

            clean_env = {
                k: v
                for k, v in os.environ.items()
                if k not in {"FIREFLY_URL", "FIREFLY_TOKEN", "HOUSEHOLD_FIREFLY_TOKEN", "HOUSEHOLD_FIREFLY_URL"}
            }
            with mock.patch.dict(os.environ, clean_env, clear=True):
                with mock.patch.object(bf, "firefly_get", side_effect=self._fake_firefly_get):
                    with redirect_stdout(stdout_buf), redirect_stderr(stderr_buf):
                        rc = bf.main(["--output-dir", str(out_dir), "--keep", "5", "--env-file", str(env_file)])

            self.assertEqual(rc, 0)
            combined = stdout_buf.getvalue() + stderr_buf.getvalue()

            for forbidden in (
                self.SENTINEL_PERSONAL_TOKEN,
                self.SENTINEL_HOUSEHOLD_TOKEN,
                self.SENTINEL_EMAIL,
                self.SENTINEL_HOUSEHOLD_EMAIL,
                self.SENTINEL_AMOUNT,
                self.SENTINEL_DESCRIPTION,
            ):
                self.assertNotIn(forbidden, combined)

            self.assertIn("perfil=personal", combined)
            self.assertIn("perfil=household", combined)
            self.assertIn("transactions=2", combined)

            personal_files = bf.list_profile_backups(out_dir, "personal")
            household_files = bf.list_profile_backups(out_dir, "household")
            self.assertEqual(len(personal_files), 1)
            self.assertEqual(len(household_files), 1)

            with gzip.open(personal_files[0], "rt", encoding="utf-8") as fh:
                personal_snap = json.load(fh)
            expected_keys = {
                "about/user",
                "accounts",
                "categories",
                "budgets",
                "bills",
                "piggy-banks",
                "rules",
                "transactions",
            }
            self.assertEqual(set(personal_snap["data"].keys()), expected_keys)
            self.assertEqual(len(personal_snap["data"]["transactions"]), 2)
            self.assertEqual(personal_snap["data"]["about/user"]["attributes"]["email"], self.SENTINEL_EMAIL)

            with gzip.open(household_files[0], "rt", encoding="utf-8") as fh:
                household_snap = json.load(fh)
            self.assertEqual(household_snap["profile"], "household")
            self.assertEqual(
                household_snap["data"]["about/user"]["attributes"]["email"],
                self.SENTINEL_HOUSEHOLD_EMAIL,
            )

    def test_dry_run_does_not_write_or_prune(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "out"
            out_dir.mkdir(mode=0o700)
            old_file = out_dir / "personal-20260101-000000.json.gz"
            old_file.write_bytes(b"existing")

            env_vars = {
                "FIREFLY_URL": "https://firefly.example.com",
                "FIREFLY_TOKEN": self.SENTINEL_PERSONAL_TOKEN,
            }
            stdout_buf = io.StringIO()
            stderr_buf = io.StringIO()
            with mock.patch.dict(os.environ, env_vars, clear=True):
                with mock.patch.object(bf, "firefly_get", side_effect=self._fake_firefly_get):
                    with redirect_stdout(stdout_buf), redirect_stderr(stderr_buf):
                        rc = bf.main(["--dry-run", "--output-dir", str(out_dir), "--keep", "1"])

            self.assertEqual(rc, 0)
            self.assertIn("[DRY-RUN]", stdout_buf.getvalue())
            self.assertEqual([p.name for p in out_dir.iterdir()], [old_file.name])

    def test_http_error_does_not_leak_token_or_response_body(self):
        secret_body = io.BytesIO(
            f'{{"error":"invalid","token":"{self.SENTINEL_PERSONAL_TOKEN}","email":"{self.SENTINEL_EMAIL}"}}'.encode()
        )
        http_err = urllib.error.HTTPError(
            url="https://firefly.example.com/api/v1/about/user",
            code=401,
            msg="Unauthorized",
            hdrs={},
            fp=secret_body,
        )

        class _FailingOpener:
            def open(self, req, timeout=None):
                raise http_err

        stdout_buf = io.StringIO()
        stderr_buf = io.StringIO()
        env_vars = {
            "FIREFLY_URL": "https://firefly.example.com",
            "FIREFLY_TOKEN": self.SENTINEL_PERSONAL_TOKEN,
        }
        with mock.patch.dict(os.environ, env_vars, clear=True):
            with mock.patch("urllib.request.build_opener", return_value=_FailingOpener()):
                with redirect_stdout(stdout_buf), redirect_stderr(stderr_buf):
                    rc = bf.main(["--dry-run"])

        self.assertEqual(rc, 1)
        combined = stdout_buf.getvalue() + stderr_buf.getvalue()
        self.assertIn("Firefly HTTP 401 GET", combined)
        self.assertNotIn(self.SENTINEL_PERSONAL_TOKEN, combined)
        self.assertNotIn(self.SENTINEL_EMAIL, combined)


if __name__ == "__main__":
    unittest.main()
