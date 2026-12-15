#!/usr/bin/env python3
"""
Respaldo completo de Firefly III mediante su API REST (/api/v1/).

Exporta un snapshot JSON comprimido (.json.gz) por perfil:
  - personal  (usa FIREFLY_TOKEN)
  - household (opcional, usa HOUSEHOLD_FIREFLY_TOKEN si esta definido en el entorno)

Endpoints respaldados:
  about/user, accounts, categories, budgets, bills, piggy-banks, rules, transactions

Uso tipico:
  python3 scripts/finance/backup_firefly.py --dry-run
  python3 scripts/finance/backup_firefly.py --output-dir ~/.local/share/caudal-firefly-backups --keep 14
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from env_loader import load_env_file  # noqa: E402

DEFAULT_OUTPUT_DIR = Path.home() / ".local" / "share" / "caudal-firefly-backups"
DEFAULT_KEEP = 14
DEFAULT_PAGE_LIMIT = 100
MAX_PAGES = 1000
REQUEST_TIMEOUT_SECONDS = 30
USER_AGENT = "Caudal/1.0"

SINGLETON_ENDPOINTS: Tuple[str, ...] = ("about/user",)
PAGINATED_ENDPOINTS: Tuple[str, ...] = (
    "accounts",
    "categories",
    "budgets",
    "bills",
    "piggy-banks",
    "rules",
    "transactions",
)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Bloquea cualquier redireccion HTTP para no reenviar el Bearer token."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def validate_firefly_url(base_url: str) -> str:
    """Valida que FIREFLY_URL sea una URL HTTPS limpia sin credenciales, query ni fragment."""
    cleaned = (base_url or "").strip().rstrip("/")
    parsed = urllib.parse.urlsplit(cleaned)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
    ):
        raise RuntimeError("Configura FIREFLY_URL con una URL HTTPS valida de Firefly III.")
    return cleaned


def firefly_get(
    base_url: str,
    token: str,
    endpoint: str,
    *,
    timeout: int = REQUEST_TIMEOUT_SECONDS,
) -> Dict[str, Any]:
    """Ejecuta un GET autenticado hacia /api/v1/... sin seguir redirecciones."""
    safe_base = validate_firefly_url(base_url)
    clean_token = (token or "").strip()
    if not clean_token:
        raise RuntimeError("Token de Firefly III faltante.")
    if not endpoint.startswith("/api/v1/"):
        raise RuntimeError("Endpoint de Firefly III invalido.")

    url = f"{safe_base}{endpoint}"
    headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {clean_token}",
        "User-Agent": USER_AGENT,
    }
    req = urllib.request.Request(url, headers=headers, method="GET")
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8")
            parsed_body = json.loads(body) if body else {}
            if not isinstance(parsed_body, dict):
                raise RuntimeError("Respuesta JSON invalida de Firefly III.")
            return parsed_body
    except urllib.error.HTTPError as err:
        code = err.code
        err.close()
        raise RuntimeError(f"Firefly HTTP {code} GET") from None
    except urllib.error.URLError:
        raise RuntimeError("Error de red al conectar con Firefly III.") from None
    except json.JSONDecodeError:
        raise RuntimeError("Respuesta JSON malformada de Firefly III.") from None


def fetch_singleton_endpoint(base_url: str, token: str, resource: str) -> Any:
    """Obtiene un recurso no paginado (ej. about/user)."""
    res = firefly_get(base_url, token, f"/api/v1/{resource}")
    if "data" not in res:
        raise RuntimeError(f"Respuesta invalida en /api/v1/{resource}.")
    return res["data"]


def fetch_paginated_endpoint(
    base_url: str,
    token: str,
    resource: str,
    *,
    limit: int = DEFAULT_PAGE_LIMIT,
    max_pages: int = MAX_PAGES,
) -> List[Dict[str, Any]]:
    """Pagina completamente un endpoint de coleccion de Firefly III hasta total_pages."""
    items: List[Dict[str, Any]] = []
    page = 1
    while page <= max_pages:
        res = firefly_get(
            base_url,
            token,
            f"/api/v1/{resource}?limit={limit}&page={page}",
        )
        rows = res.get("data")
        if not isinstance(rows, list):
            raise RuntimeError(f"Respuesta paginada invalida en /api/v1/{resource}.")
        items.extend(rows)

        pagination = res.get("meta", {}).get("pagination", {})
        total_pages = pagination.get("total_pages", 1) if isinstance(pagination, dict) else 1
        if not isinstance(total_pages, int) or total_pages < 0 or total_pages > max_pages:
            raise RuntimeError(f"Paginacion invalida en /api/v1/{resource}.")
        if total_pages == 0:
            break
        if total_pages < page:
            raise RuntimeError(f"Paginacion inconsistente en /api/v1/{resource}.")
        if page >= total_pages:
            break
        page += 1
    return items


def export_profile_snapshot(
    profile: str,
    base_url: str,
    token: str,
    *,
    now: Optional[datetime] = None,
    page_limit: int = DEFAULT_PAGE_LIMIT,
) -> Dict[str, Any]:
    """Exporta todos los endpoints configurados de un perfil en un diccionario snapshot."""
    ts = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    data: Dict[str, Any] = {}
    counts: Dict[str, int] = {}

    for resource in SINGLETON_ENDPOINTS:
        payload = fetch_singleton_endpoint(base_url, token, resource)
        data[resource] = payload
        counts[resource] = 1 if payload is not None else 0

    for resource in PAGINATED_ENDPOINTS:
        rows = fetch_paginated_endpoint(base_url, token, resource, limit=page_limit)
        data[resource] = rows
        counts[resource] = len(rows)

    return {
        "schema_version": 1,
        "exported_at": ts.replace(microsecond=0).isoformat(),
        "profile": profile,
        "counts": counts,
        "data": data,
    }


def build_backup_filename(profile: str, now: Optional[datetime] = None) -> str:
    """Construye el nombre de archivo {profile}-YYYYMMDD-HHMMSS.json.gz en UTC."""
    ts = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    return f"{profile}-{ts.strftime('%Y%m%d-%H%M%S')}.json.gz"


def write_gzip_json_atomic(target_path: Path, payload: Dict[str, Any]) -> None:
    """
    Escribe un JSON comprimido con gzip de forma atomica:
      - Directorio padre con permisos 0700
      - Archivo final con permisos 0600
    """
    output_dir = target_path.parent
    output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(output_dir, 0o700)

    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{target_path.name}.",
        suffix=".tmp",
        dir=str(output_dir),
    )
    tmp_path = Path(tmp_name)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as raw_file:
            with gzip.GzipFile(filename="", mode="wb", fileobj=raw_file, mtime=0) as gz_file:
                serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                gz_file.write(serialized)
            raw_file.flush()
            os.fsync(raw_file.fileno())
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, target_path)
    finally:
        tmp_path.unlink(missing_ok=True)


def list_profile_backups(output_dir: Path, profile: str) -> List[Path]:
    """Lista los backups existentes de un perfil ordenados del mas reciente al mas antiguo."""
    if not output_dir.is_dir():
        return []
    pattern = re.compile(rf"^{re.escape(profile)}-\d{{8}}-\d{{6}}\.json\.gz$")
    matches = [p for p in output_dir.iterdir() if p.is_file() and pattern.fullmatch(p.name)]
    matches.sort(key=lambda p: p.name, reverse=True)
    return matches


def prune_old_backups(output_dir: Path, profile: str, keep: int) -> List[Path]:
    """Elimina backups antiguos de un perfil conservando los `keep` mas recientes."""
    if keep < 1:
        raise ValueError("--keep debe ser >= 1.")
    backups = list_profile_backups(output_dir, profile)
    to_remove = backups[keep:]
    removed: List[Path] = []
    for path in to_remove:
        path.unlink(missing_ok=True)
        removed.append(path)
    return removed


def resolve_profiles_from_env() -> List[Tuple[str, str, str]]:
    """
    Resuelve los perfiles a respaldar desde variables de entorno:
      - personal:  FIREFLY_URL + FIREFLY_TOKEN (obligatorio)
      - household: HOUSEHOLD_FIREFLY_URL (o FIREFLY_URL) + HOUSEHOLD_FIREFLY_TOKEN (opcional)
    """
    base_url = validate_firefly_url(os.environ.get("FIREFLY_URL", ""))
    personal_token = os.environ.get("FIREFLY_TOKEN", "").strip()
    if not personal_token:
        raise RuntimeError("FIREFLY_TOKEN no esta definido.")

    profiles: List[Tuple[str, str, str]] = [("personal", base_url, personal_token)]

    household_token = os.environ.get("HOUSEHOLD_FIREFLY_TOKEN", "").strip()
    if household_token:
        household_url_raw = os.environ.get("HOUSEHOLD_FIREFLY_URL", "").strip() or base_url
        household_url = validate_firefly_url(household_url_raw)
        profiles.append(("household", household_url, household_token))

    return profiles


def format_counts_summary(counts: Dict[str, int]) -> str:
    """Formatea solo nombres de endpoints y conteos numericos (sin PII ni secretos)."""
    ordered_keys = list(SINGLETON_ENDPOINTS) + list(PAGINATED_ENDPOINTS)
    parts = [f"{key}={counts.get(key, 0)}" for key in ordered_keys]
    return ", ".join(parts)


def run_backup(
    *,
    output_dir: Path,
    keep: int = DEFAULT_KEEP,
    dry_run: bool = False,
    now: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Ejecuta el respaldo para todos los perfiles configurados."""
    if keep < 1:
        raise ValueError("--keep debe ser >= 1.")

    profiles = resolve_profiles_from_env()
    ts = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    results: List[Dict[str, Any]] = []

    for profile, base_url, token in profiles:
        snapshot = export_profile_snapshot(profile, base_url, token, now=ts)
        target_path = output_dir / build_backup_filename(profile, now=ts)
        removed_count = 0

        if not dry_run:
            write_gzip_json_atomic(target_path, snapshot)
            removed = prune_old_backups(output_dir, profile, keep=keep)
            removed_count = len(removed)

        results.append(
            {
                "profile": profile,
                "path": target_path,
                "counts": snapshot["counts"],
                "pruned": removed_count,
                "dry_run": dry_run,
            }
        )

    return results


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Respaldo completo de Firefly III via API (/api/v1/) en JSON comprimido."
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=f"Directorio destino de backups (default: {DEFAULT_OUTPUT_DIR})",
    )
    parser.add_argument(
        "--keep",
        type=int,
        default=DEFAULT_KEEP,
        help=f"Cantidad de backups mas recientes a conservar por perfil (default: {DEFAULT_KEEP})",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Consulta la API y muestra conteos sin escribir archivos ni podar backups antiguos.",
    )
    parser.add_argument(
        "--env-file",
        type=Path,
        default=None,
        help="Ruta opcional al archivo .env (por defecto $CAUDAL_ENV o ~/.config/caudal/env).",
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    if args.keep < 1:
        print("[!] --keep debe ser un entero mayor o igual a 1.", file=sys.stderr)
        return 2

    load_env_file(args.env_file)
    output_dir = args.output_dir.expanduser()

    try:
        results = run_backup(
            output_dir=output_dir,
            keep=args.keep,
            dry_run=args.dry_run,
        )
    except Exception as err:
        print(f"[!] Error en respaldo de Firefly III: {err}", file=sys.stderr)
        return 1

    for entry in results:
        prefix = "[DRY-RUN]" if entry["dry_run"] else "[OK]"
        summary = format_counts_summary(entry["counts"])
        print(f"{prefix} perfil={entry['profile']} | {summary} | archivo={entry['path']} | podados={entry['pruned']}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
