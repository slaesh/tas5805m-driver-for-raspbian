dtc -I dts -O dtb -o tas5805m.dtbo tas5805m-overlay.dts && \
cp tas5805m.dtbo /boot/overlay-user/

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

