# AGENTS.md

This document provides operational context and development guidelines for AI coding agents working in this repository.

## Repository Overview

This repository contains an out-of-tree Linux ALSA SoC (ASoC) codec driver and device tree overlays for Texas Instruments TAS58xx digital input Class-D audio amplifiers:
- **TI TAS5805M**
- **TI TAS5825M**
- **TI TAS5830M**

Target platforms: Raspberry Pi (Zero, Zero W, Zero 2W, 3, 4, 5) and other ARM Linux SBCs (e.g., Rockchip RK3328).

## Key Files & Directory Structure

```
├── tas58xx.c               # Core Linux ASoC codec driver (GPL-2.0)
├── tas58xx.h               # Register definitions, bit masks, and data structures
├── tas58xx-overlay.dts     # Device tree overlay for single DAC configuration
├── tas58xx-dual-overlay.dts# Device tree overlay for dual DAC (2.1 stereo + sub) configuration
├── tas58xx-overlay-test.dts# Test overlay configuration
├── compile-overlay.sh      # Helper script to compile DTS overlays with dtc
├── Makefile                # Kernel module Kbuild makefile (`snd-soc-tas5805m.ko`)
├── build.sh                # Target-host helper script (compiles, installs, rebinds driver)
├── TAS5830_FINDINGS.md     # Detailed hardware, register mapping, and comparison analysis
├── config-examples/        # Sample PurePath Console 3 (PPC3) DSP text configuration dumps
├── eq/                     # Pre-calculated biquad filter tables and header profiles
└── esp32-reference-code/   # ESP32 reference implementation for cross-platform comparison
```

## Architecture & Hardware Interaction

1. **Hardware Interfaces**:
   - **I2S**: Digital audio stream (BCLK, LRCLK/FS, SDIN). The TAS58xx internal DSP requires a stable I2S clock *before* taking the DSP out of reset.
   - **I2C**: Control port (register reads/writes using `regmap`).
   - **PDN GPIO**: Hardware power-down / reset pin.

2. **DSP Lifecycle & Register Rules**:
   - **Hi-Z Requirement**: Analog configuration registers (`DEVICE_CTRL_1`, `ANA_CTRL`, `VOL_CTRL`, `ANALOG_GAIN`) and DSP initialization **must** happen while the chip is in **Hi-Z mode** (`DEVICE_CTRL_2 = 0x02`), never while in `PLAY` (`0x03`).
   - **Clock Stability**: Initialization (`do_work`) defers DSP boot until `SNDRV_PCM_TRIGGER_START` occurs and `tas58xx_wait_clock_stable()` confirms the I2S clock is locked without clock faults (`GLOBAL_FAULT1` Bit 2).
   - **Register Books & Pages**:
     - Book `0x00`: Control registers (device state, volume, analog gain, fault registers).
     - Book `0x8C`: DSP mixer, channel volumes, EQ bypass/gang registers (written as 32-bit big-endian).
     - Book `0xAA`: DSP RAM biquad coefficient registers (written as 32-bit big-endian).

3. **ALSA Controls Exposed**:
   - Standard Mixer Controls (`SNDRV_CTL_ELEM_IFACE_MIXER`):
     - `Digital Volume` (0 to 255)
     - `Analog Gain` (0 to 31)
     - `Equalizer` (Toggle On/Off)
     - `Channel Left Gain` / `Channel Right Gain` (Stereo) or `Mono Channel Gain` (Bridge mode)
     - 15 Frequency Band EQ controls (`00020 Hz` through `16000 Hz`, -15 dB to +15 dB)
     - `Crossover Frequency` (for LF or HF crossover modes)
     - `Mixer Mode` and individual routing matrix gains (`Mixer L2L Gain`, `Mixer R2L Gain`, etc.)
     - 13 Fault monitoring read-only controls (`Fault Right Channel OC`, `Fault PVDD Undervoltage`, etc.)

## Development & Build Commands

- **Build kernel module (host/target)**:
  ```bash
  make all
  ```
- **Install module on target system**:
  ```bash
  sudo make install
  # or use build.sh on active test systems with snapclient:
  ./build.sh
  ```
- **Compile Device Tree Overlays**:
  ```bash
  ./compile-overlay.sh
  ```
- **Inspect kernel logs**:
  ```bash
  dmesg | grep -iE "tas58|tas58xx"
  ```
- **Interact with ALSA controls**:
  ```bash
  alsamixer
  amixer -c LouderRaspberry contents
  amixer -c LouderRaspberry cset name='Digital Volume' 200
  ```

## Coding Conventions

- **Kernel C Style**: Linux kernel coding guidelines (K&R style, 8-space tabs, do not use spaces for indentation in C files).
- **Safety**: Never switch bridge mode or modulation parameters dynamically on the fly if it risks hardware damage; use device tree configuration for hardware topology constraints.
- **ALSA Control Naming**: Retain standard ALSA control naming conventions so userspace applications (`amixer`, `alsactl`, web UIs) discover controls reliably.
