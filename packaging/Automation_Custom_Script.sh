#!/bin/bash
# ==============================================================================
# DietPi First-Boot Custom Script (Automation_Custom_Script.sh)
# Target: NanoPi NEO 3 (Rockchip RK3328) with TI TAS5830M Audio Amplifier
# ==============================================================================
# Platzierung: Kopiere diese Datei als 'Automation_Custom_Script.sh' direkt
# auf die FAT32-Bootpartition der frisch geflashten DietPi SD-Karte.
# DietPi fuehrt dieses Skript am Ende des allerersten Boots automatisch aus.
# ==============================================================================

set -e

echo "=================================================="
echo " DietPi First-Boot: Setup TI TAS5830M Audio"
echo "=================================================="

# 1. Benoetigte Kernel-Header & Build-Tools fuer DKMS installieren
echo "==> Installing Linux headers and DKMS..."
apt-get update
apt-get install -y linux-headers-$(uname -r) dkms device-tree-compiler alsa-utils

# 2. Treiber-Paket installieren
# Option A: Lokal von der SD-Boot-Partition installieren (falls mit draufkopiert):
if [ -f "/boot/tas58xx-dkms_1.0.0_all.deb" ]; then
    echo "==> Installing local deb package from /boot..."
    apt-get install -y /boot/tas58xx-dkms_1.0.0_all.deb
# Option B: Automatisch von GitHub Release herunterladen:
else
    echo "==> Downloading latest deb from GitHub..."
    # URL hier anpassen, sobald GitHub Release existiert:
    DEB_URL="https://github.com/<DEIN-USER-ODER-ORG>/<DEIN-REPO>/releases/latest/download/tas58xx-dkms_1.0.0_all.deb"
    curl -sSL "$DEB_URL" -o /tmp/tas58xx.deb || true
    if [ -f "/tmp/tas58xx.deb" ]; then
        apt-get install -y /tmp/tas58xx.deb
        rm -f /tmp/tas58xx.deb
    fi
fi

# 3. Optional: Snapclient oder Audio-Services aktivieren
# apt-get install -y snapclient

echo "=================================================="
echo " TAS5830M Setup abgeschlossen! Starte neu..."
echo "=================================================="
# DietPi fuehrt nach dem First-Boot Skript automatisch den finalen Reboot durch.
exit 0
