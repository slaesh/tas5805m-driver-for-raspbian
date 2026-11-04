# GEMINI.md

This file provides context and operational guidelines for Gemini coding agents interacting with the `tas5805m-driver-for-raspbian` repository.

## Project Summary

- **Name**: TAS58xx Linux ALSA SoC Codec Driver
- **Purpose**: High-fidelity out-of-tree Linux kernel driver and device tree overlays for Texas Instruments TAS5805M, TAS5825M, and TAS5830M digital audio amplifiers.
- **Repository Branch**: `testing` (active development branch with TAS5830M support and PPC3 configuration updates).
- **Primary Language**: C (Linux Kernel Module, GPL-2.0) and Device Tree Source (`.dts`).

## Core Components

1. **`tas58xx.c` & `tas58xx.h`**:
   - Implements the ASoC codec driver (`snd_soc_component_driver`, `snd_soc_dai_driver`).
   - Dynamic 15-band parametric EQ coefficient calculation and Linkwitz-Riley crossover tables.
   - 4-channel matrix mixer routing and per-channel gain control.
   - PurePath Console 3 (`.cfg`) firmware register dump parser.
   - Fault monitoring workqueue and ALSA controls.

2. **Device Tree Overlays**:
   - `tas58xx-overlay.dts`: Single DAC overlay supporting configurable I2C address, modulation mode, switching frequency, bridge mode, mixer presets, and firmware filename.
   - `tas58xx-dual-overlay.dts`: Dual DAC overlay (e.g. 2.1 stereo satellites + PBTL subwoofer).

3. **`TAS5830_FINDINGS.md`**:
   - Authoritative reference on TAS5830M differences vs TAS5805M/TAS5825M (switching frequency bits, loop bandwidth bits in `ANA_CTRL`, Hi-Z state requirements, and clock stability waiting).

## Agent Guidelines

- **Preserve Documentation & Comments**: Always maintain comments and technical notes in `tas58xx.c` and `tas58xx.h`.
- **Indentation & Formatting**: C source and headers use standard Linux kernel style (tabs, not spaces).
- **Target Environment Considerations**: Builds require Linux kernel headers (`linux-headers-$(uname -r)` or cross-compilation toolchain for ARM/ARM64). When testing on non-ARM x86 development hosts, full kernel module compilation may require cross-compilers or running on the target Raspberry Pi / SBC.
- **Userspace Interaction**: To interact with or test controls without modifying kernel space, use standard ALSA userspace utilities (`amixer`, `alsamixer`, `aplay`, `speaker-test`) or userspace ALSA libraries (`alsa-lib`, `pyalsaaudio`).
