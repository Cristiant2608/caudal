#!/usr/bin/env python3
"""
Cargador quote-safe de archivos .env para los scripts de finanzas de Caudal.

Soporta valores sin comillas con espacios (por ejemplo:
  CREDIT_CARD_ACCOUNT=Credit Card
), valores entre comillas simples o dobles, prefijo opcional `export `,
comentarios `#` y ruta configurable mediante CAUDAL_ENV.

No depende de `source` en bash ni de paquetes externos.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Dict, Iterable, Optional, Union

DEFAULT_ENV_PATH = Path.home() / ".config" / "caudal" / "env"
ENV_PATH_VAR = "CAUDAL_ENV"
KEY_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def resolve_env_path(env_path: Optional[Union[str, Path]] = None) -> Path:
    """Resuelve la ruta del archivo env usando argumento, $CAUDAL_ENV o default."""
    if env_path is not None:
        return Path(env_path).expanduser()
    override = os.environ.get(ENV_PATH_VAR, "").strip()
    if override:
        return Path(override).expanduser()
    return Path.home() / ".config" / "caudal" / "env"


def parse_env_value(raw_value: str) -> str:
    """
    Parsea un valor de archivo env preservando espacios internos y comillas:
      - Comillas dobles: soporta escapes (\", \\, \n, \r, \t) e ignora comentarios tras el cierre.
      - Comillas simples: valor literal hasta la siguiente comilla simple.
      - Sin comillas: conserva espacios internos y elimina comentarios inline precedidos de espacio.
    """
    value = raw_value.lstrip()
    if not value:
        return ""

    if value[0] == '"':
        chars = []
        escaped = False
        for idx in range(1, len(value)):
            ch = value[idx]
            if escaped:
                escape_map = {"n": "\n", "r": "\r", "t": "\t", '"': '"', "\\": "\\"}
                chars.append(escape_map.get(ch, ch))
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                return "".join(chars)
            else:
                chars.append(ch)
        # Comilla sin cerrar: devolver contenido literal limpio
        return value.strip()

    if value[0] == "'":
        end_idx = value.find("'", 1)
        if end_idx != -1:
            return value[1:end_idx]
        return value.strip()

    # Valor sin comillas: eliminar comentario inline solo si precede espacio/tab
    # (asi se preservan '#' literales dentro de contraseñas como pass#123).
    cleaned = re.sub(r"\s+#.*$", "", value)
    return cleaned.strip()


def parse_env_lines(lines: Iterable[str]) -> Dict[str, str]:
    """Parsea lineas de un archivo env a un diccionario {KEY: VALUE}."""
    parsed: Dict[str, str] = {}
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export") and len(line) > 6 and line[6].isspace():
            line = line[6:].lstrip()
        if "=" not in line:
            continue
        key, raw_val = line.split("=", 1)
        key = key.strip()
        if not KEY_PATTERN.fullmatch(key):
            continue
        parsed[key] = parse_env_value(raw_val)
    return parsed


def load_env_file(
    env_path: Optional[Union[str, Path]] = None,
    *,
    override: bool = False,
) -> Dict[str, str]:
    """
    Carga variables KEY=VALUE en os.environ desde env_path (o $CAUDAL_ENV
    o ~/.config/caudal/env). Por defecto no sobreescribe variables ya definidas.
    """
    path = resolve_env_path(env_path)
    if not path.is_file():
        return {}

    parsed = parse_env_lines(path.read_text(encoding="utf-8").splitlines())
    for key, val in parsed.items():
        if override or key not in os.environ:
            os.environ[key] = val
    return parsed
