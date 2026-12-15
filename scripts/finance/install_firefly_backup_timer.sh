#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONFIG_DIR="${HOME}/.config/caudal"
ENV_FILE="${CAUDAL_ENV:-${CONFIG_DIR}/env}"
SYSTEMD_DIR="${HOME}/.config/systemd/user"
BACKUP_DIR="${CAUDAL_FIREFLY_BACKUP_DIR:-${HOME}/.local/share/caudal-firefly-backups}"
KEEP_COUNT="${CAUDAL_FIREFLY_BACKUP_KEEP:-14}"

mkdir -p "$(dirname "${ENV_FILE}")" "${SYSTEMD_DIR}"
mkdir -p -m 700 "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

if [[ ! -f "${ENV_FILE}" ]]; then
  cat > "${ENV_FILE}" <<'EOF'
# Configuracion de credenciales para respaldo diario de Firefly III (Caudal)
# Usa siempre HTTPS en FIREFLY_URL.
FIREFLY_URL="https://firefly.example.com"
FIREFLY_TOKEN="REEMPLAZA_CON_TU_FIREFLY_TOKEN"

# Opcional: token del perfil de hogar (household@example.com) para respaldar ambos perfiles
# HOUSEHOLD_FIREFLY_TOKEN="REEMPLAZA_CON_EL_TOKEN_DEL_HOGAR"
# HOUSEHOLD_FIREFLY_URL="https://firefly.example.com"
EOF
  chmod 600 "${ENV_FILE}"
  echo "[+] Creada plantilla de credenciales en: ${ENV_FILE}"
  echo "    Editala antes de activar el timer."
fi

cat > "${SYSTEMD_DIR}/caudal-firefly-backup.service" <<EOF
[Unit]
Description=Caudal Firefly III Daily API Backup
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=${REPO_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=/usr/bin/python3 ${REPO_DIR}/scripts/finance/backup_firefly.py --output-dir "${BACKUP_DIR}" --keep ${KEEP_COUNT}
EOF

cat > "${SYSTEMD_DIR}/caudal-firefly-backup.timer" <<'EOF'
[Unit]
Description=Ejecuta respaldo diario de Firefly III (Caudal)

[Timer]
OnCalendar=daily
RandomizedDelaySec=15m
Persistent=true

[Install]
WantedBy=timers.target
EOF

echo "[+] Unidades systemd creadas en ${SYSTEMD_DIR}:"
echo "    - caudal-firefly-backup.service"
echo "    - caudal-firefly-backup.timer (OnCalendar=daily, Persistent=true)"
echo "    - Directorio de respaldos (0700): ${BACKUP_DIR} (retencion: ${KEEP_COUNT})"
echo ""
echo "Siguientes pasos:"
echo "  1. Verifica que ${ENV_FILE} tenga FIREFLY_URL (HTTPS) y FIREFLY_TOKEN (y opcionalmente HOUSEHOLD_FIREFLY_TOKEN)."
echo "  2. Prueba primero en modo simulacion:"
echo "     python3 scripts/finance/backup_firefly.py --dry-run"
echo "  3. Activa el timer diario:"
echo "     systemctl --user daemon-reload"
echo "     systemctl --user enable --now caudal-firefly-backup.timer"
echo "  4. Revisa el estado y logs:"
echo "     systemctl --user list-timers caudal-firefly-backup.timer"
echo "     journalctl --user -u caudal-firefly-backup.service -n 20"
