#!/bin/bash
set -e

# Compile device tree overlay for NanoPi NEO3 / RK3328 (or RPi)
dtc -I dts -O dtb -o tas58xx.dtbo tas58xx-overlay.dts

echo "Built tas58xx.dtbo successfully."
if [ -d "/boot/overlay-user" ]; then
    echo "Installing to /boot/overlay-user/..."
    sudo cp tas58xx.dtbo /boot/overlay-user/
fi

# adjust dietpiEnv:

# >> root@nanopi-2:~/tas5805m_build# cat /boot/dietpiEnv.txt 
'''
rootdev=UUID=35468572-5b79-4354-b3d2-841b7d537c41
rootfstype=ext4
# The init system logs to the console defined last.
consoleargs=
extraargs=fsck.repair=yes net.ifnames=0
overlay_path=rockchip
# Multiple prefixes are supported separated by space
overlay_prefix=rockchip-rk3328 rockchip
overlays=
user_overlays=tas5805m
fdtfile=rockchip/rk3328-nanopi-neo3-rev02.dtb
'''

