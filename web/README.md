# TAS58xx DSP Studio (Web UI)

A modern, responsive web application and REST API for controlling Texas Instruments **TAS5805M**, **TAS5825M**, and **TAS5830M** audio amplifier DACs on Linux SBCs (Raspberry Pi, Rockchip RK3328, etc.).

## Highlights

- ⚡ **Zero External Backend Dependencies**: Written in **Go** (`net/http`) — compiles to a single, hyper-efficient binary (~8MB RAM footprint).
- 🎛️ **Dual-Mode UI**:
  - **Assistant Mode ("Für Dummies / Safe Mode")**:
    - **Smart Analog Gain & Speaker Safety Calculator**: Input your power supply voltage (PVDD) and speaker specs (Ohms + Watts RMS); the app calculates exact safe analog gain attenuation to protect voice coils from burnout and prevent power rail clipping.
    - **Master Digital Volume & Mute**: Large fader with dB readout.
    - **15-Band Visual Equalizer**: Interactive Bézier frequency curve with 1-click sound presets (*Flat*, *Warm & Dynamic*, *Bass Boost*, *Dialogue*, *Loudness*).
    - **Hardware Fault Monitoring**: Real-time health LEDs (Overcurrent, DC fault, PVDD UV/OV, Over-temp, Clock halt).
  - **Expert Mode ("Raw ALSA Controls")**: Full 2x2 matrix mixer sliders (`L2L`, `R2L`, `L2R`, `R2R`), Crossover frequency cutoff selectors, and raw ALSA control table.
- 🧪 **Automatic Mock Mode for PC Development**:
  - Automatically activates when running on a host or container without real TAS58xx hardware.
  - Allows full testing, UI experimentation, chip variant switching, and error simulation on non-ARM development machines.

---

## Starten mit Docker Compose

### 1. Auf dem Raspberry Pi / Target-SBC (Echte Hardware)

Um die reale Soundkarte (`/dev/snd`) mit Rechten in den Container durchzureichen, nutzt du einfach [`docker-compose.prod.yml`](file:///home/slaesh/work/repos/tas5805m-driver-for-raspbian/web/docker-compose.prod.yml):

```bash
cd web
docker compose -f docker-compose.prod.yml up -d
# bzw. podman compose -f docker-compose.prod.yml up -d
```

### 2. Lokal auf dem PC / Entwicklungs-Host (Mock-Modus)

Für Tests auf x86-PCs ohne TAS58xx Hardware:

```bash
cd web
docker compose up -d
# bzw. podman compose up -d
```

Dann einfach im Browser **`http://<IP-oder-localhost>:8080`** aufrufen.
