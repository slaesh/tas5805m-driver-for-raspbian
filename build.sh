#!/bin/bash
set -e  # Exit immediately if any command fails

echo "==> Stopping snapclient service to release audio locks..."
sudo systemctl stop snapclient 2>/dev/null || true

echo "==> Cleaning old build artifacts..."
make clean

echo "==> Compiling driver..."
make

echo "==> Compressing module with XZ..."
xz -fk snd-soc-tas5805m.ko

echo "==> Copying compressed module to system updates folder..."
sudo cp snd-soc-tas5805m.ko.xz /lib/modules/$(uname -r)/updates/

echo "==> Updating kernel module dependencies..."
sudo depmod -a

echo "==> Unbinding active sound card and I2C audio devices..."
if [ -e /sys/bus/platform/drivers/asoc-simple-card/sound ]; then
    echo "sound" | sudo tee /sys/bus/platform/drivers/asoc-simple-card/unbind > /dev/null 2>&1 || true
fi
if [ -e /sys/bus/i2c/devices/0-0060/driver/unbind ]; then
    echo "0-0060" | sudo tee /sys/bus/i2c/devices/0-0060/driver/unbind > /dev/null 2>&1 || true
fi

echo "==> Unloading existing kernel module..."
sudo rmmod snd_soc_tas5805m 2>/dev/null || true
sudo rmmod snd_soc_tas58xx 2>/dev/null || true

echo "==> Loading new snd-soc-tas5805m module..."
sudo modprobe snd_soc_tas5805m

echo "==> Rebinding I2C device and sound card..."
if [ -e /sys/bus/i2c/drivers/tas58xx/bind ]; then
    echo "0-0060" | sudo tee /sys/bus/i2c/drivers/tas58xx/bind > /dev/null 2>&1 || true
elif [ -e /sys/bus/i2c/drivers/tas5805m/bind ]; then
    echo "0-0060" | sudo tee /sys/bus/i2c/drivers/tas5805m/bind > /dev/null 2>&1 || true
fi
if [ -e /sys/bus/platform/drivers/asoc-simple-card/bind ]; then
    echo "sound" | sudo tee /sys/bus/platform/drivers/asoc-simple-card/bind > /dev/null 2>&1 || true
fi

echo "==> Restarting snapclient service..."
sudo systemctl start snapclient 2>/dev/null || true

echo "==> Build and Install Complete! Current dmesg logs:"
dmesg | grep -iE "tas58|tas58xx" | tail -n 10
