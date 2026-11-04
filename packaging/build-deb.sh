#!/bin/bash
set -e

# Script to build a standalone .deb package using dpkg-deb (no complex debhelper needed)
PKG_NAME="tas58xx-dkms"
PKG_VERSION="1.0.0"
ARCH="all"
BUILD_ROOT="build-deb/${PKG_NAME}_${PKG_VERSION}_${ARCH}"

echo "==> Preparing build tree in ${BUILD_ROOT}..."
rm -rf build-deb
mkdir -p "${BUILD_ROOT}/DEBIAN"
mkdir -p "${BUILD_ROOT}/usr/src/tas58xx-${PKG_VERSION}"

# Copy Debian control files
cp packaging/debian/control "${BUILD_ROOT}/DEBIAN/"
cp packaging/debian/postinst "${BUILD_ROOT}/DEBIAN/"
cp packaging/debian/prerm "${BUILD_ROOT}/DEBIAN/"
chmod 755 "${BUILD_ROOT}/DEBIAN/postinst" "${BUILD_ROOT}/DEBIAN/prerm"

# Copy driver source code to /usr/src/tas58xx-1.0.0
cp tas58xx.c tas58xx.h Makefile dkms.conf "${BUILD_ROOT}/usr/src/tas58xx-${PKG_VERSION}/"
cp tas58xx-overlay.dts "${BUILD_ROOT}/usr/src/tas58xx-${PKG_VERSION}/"
cp -r eq "${BUILD_ROOT}/usr/src/tas58xx-${PKG_VERSION}/"

echo "==> Building deb package..."
if [ -x "$(command -v dpkg-deb)" ]; then
    dpkg-deb --build --root-owner-group "${BUILD_ROOT}"
    mv "build-deb/${PKG_NAME}_${PKG_VERSION}_${ARCH}.deb" build-deb/ 2>/dev/null || true
else
    echo "==> dpkg-deb not found, using Python fallback builder..."
    python3 packaging/make_deb.py "${BUILD_ROOT}" "build-deb/${PKG_NAME}_${PKG_VERSION}_${ARCH}.deb"
fi

echo "==> Success! Package built at build-deb/${PKG_NAME}_${PKG_VERSION}_${ARCH}.deb"
