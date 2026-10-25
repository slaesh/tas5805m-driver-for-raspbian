# TAS5830M Driver Analysis & Sound Comparison (Linux / Rockchip vs. ESP32)

## Übersicht & Problemstellung
Bei identischer Audioquelle (Snapcast / Snapclient) und gleichem Verstärker-Chip (**TI TAS5830M**) klingt die Wiedergabe unter Linux (Rockchip RK3328 via `tas58xx.ko`) deutlich „voller“, wärmer und dynamischer als auf dem ESP32.

Diese Analyse dokumentiert alle technischen Ursachen, Register-Unterschiede, Timing-Eigenheiten und Implementierungsfallen zwischen dem Linux-Treiber (`tas58xx.c`) und der ESP32-Implementierung (`esp32-tas5805m.c`).

---

## Die 6 Hauptursachen im Detail

### 1. Registerkonfiguration im `PLAY`-Modus vs. `Hi-Z` (Kritisch!)
Der TAS5830M verfügt über eine interne Zustandsmaschine (`DEVICE_CTRL_2`, `0x03`):
* `0x00`: Deep Sleep
* `0x01`: Sleep
* `0x02`: **Hi-Z** (Ausgangsstufe hochohmig/tri-state)
* `0x03`: **PLAY** (Ausgangsstufe aktiv)
* `0x0B`: **PLAY + MUTE**

#### Linux-Implementierung (`tas58xx.c` -> `do_work()`):
1. **Wartet auf stabilen I2S-Takt**: Die DSP-Initialisierung startet erst nach `SNDRV_PCM_TRIGGER_START` + `5–10 ms` Wartezeit. Laut Texas Instruments **muss** der I2S-Takt vor dem Booten des DSP stabil anliegen!
2. **Preboot-Sequenz**:
   * Setzt `DEVICE_CTRL_2 = 0x02` (`Hi-Z`)
   * Schreibt `RESET_CTRL = 0x11` (Reset Control Port + Reset DSP)
   * Schreibt 5× Dummy auf Page 0, bleibt in `Hi-Z`, setzt `SDOUT_SEL`
3. **5–10 ms Pause in `Hi-Z`**, damit der interne DSP mit dem laufenden BCLK/LRCLK booten kann.
4. **Alle Register werden im `Hi-Z`-Zustand geschrieben**:
   * `VOL_CTRL`
   * `ANALOG_GAIN`
   * `DEVICE_CTRL_1` (Modulation, FSW)
   * `ANA_CTRL` (Loop Bandwidth)
   * Mixer-Matrix, Channel-Volumes, EQ-Gang/Bypass
5. **Clock-Lock Prüfung**: In `tas58xx_wait_clock_stable()` wird gepollt, bis das Clock-Fault-Bit (`GLOBAL_FAULT1` Bit 2) dauerhaft verschwindet.
6. Erst danach wird die Endstufe in `PLAY` (`0x03`) geschaltet.
7. **Re-Init bei jedem Stream**: Bricht der I2S-Clock ab oder wird pausiert, geht der Amp in `Hi-Z` und führt beim nächsten Start die gesamte Sequenz wieder sauber durch.

#### ESP32-Implementierung (`esp32-tas5805m.c` -> `tas5805m_init()`):
1. Zieht `PDN` hoch, setzt kurz `Hi-Z`, sendet `RESET_CTRL = 0x11` und schaltet nach 10 ms **sofort in `PLAY | MUTE` (`0x0B`)**.
2. **Das Problem**: Viele analoge und PWM-spezifische Register (`DEVICE_CTRL_1`, `ANA_CTRL`) dürfen laut TI **nur im `Hi-Z`-Zustand** konfiguriert werden. Werden sie nachträglich geschrieben, während der Chip bereits in `PLAY` steht, übernimmt die Hardware die Modulations- und Schaltfrequenzparameter teilweise nicht oder verbleibt in Standardwerten.
3. Wenn beim Booten des ESP32 noch kein I2S-Takt aktiv war (oder der Snapclient den I2S-Takt beim Starten kurz rekonfiguriert), bootet der DSP blind ohne I2S-Referenz und schlägt fehl (`Clock fault`). Der ESP32-Fault-Monitor quittiert das Bit zwar, führt aber keinen DSP-Reboot durch.

---

### 2. Modulationsmodus, Schaltfrequenz (`DEVICE_CTRL_1`) & Loop-Bandwidth (`ANA_CTRL`)

#### A. Read-Modify-Write vs. Full Overwrite auf `ANA_CTRL` (`0x53`)
* **Linux**:
  ```c
  regmap_update_bits(rm, TAS58XX_REG_ANA_CTRL, TAS58XX_ANA_CTRL_BD_FREQ_MASK,
                     tas58xx_bd_field(tas58xx) << 5);
  ```
  Es werden **nur Bits 6:5** modifiziert. Die restlichen analogen Steuerbits bleiben erhalten.
* **ESP32**:
  ```c
  tas5805m_write_byte(TAS5805M_ANA_CTRL_REGISTER, bd_freq);
  ```
  Überschreibt das **komplette Byte** und setzt alle anderen Bits in `0x53` hart auf `0`.

#### B. TAS5830M Bit-Mappings weichen vom TAS5805M/TAS5825M ab!
Der TAS5830M verwendet für `FSW_SEL` und `BW_CTL` andere Bit-Felder als der TAS5805M:

| Parameter | Frequenz | TAS5805M / TAS5825M Bitwert | TAS5830M Bitwert | Bemerkung |
| :--- | :--- | :--- | :--- | :--- |
| **Switching Freq** (`DEVICE_CTRL_1` [6:4]) | **384 kHz** | `001b` (`0x1`) | **`000b` (`0x0`)** | `001b` ist beim TAS5830M **Reserved**! |
| | **480 kHz** | `011b` (`0x3`) | **`010b` (`0x2`)** | |
| | **576 kHz** | `100b` (`0x4`) | **`011b` (`0x3`)** | |
| | **768 kHz** | `000b` (`0x0`) | **`100b` (`0x4`)** | |
| **Loop Bandwidth** (`ANA_CTRL` [6:5]) | **80 kHz** | `00b` (`0x0`) | **`01b` (`0x1`)** | Vertauscht! |
| | **100 kHz** | `01b` (`0x1`) | **`00b` (`0x0`)** | Vertauscht! |
| | **120 kHz** | `10b` (`0x2`) | **`10b` (`0x2`)** | |
| | **175 kHz** | `11b` (`0x3`) | **`11b` (`0x3`)** | |

*Wird auf dem ESP32 die alte Enum `SW_FREQ_384K = (0x01 << 4)` an den TAS5830M geschickt, landet der Chip in einer ungültigen/reservierten Schaltfrequenzkonfiguration.*

#### C. Klanglicher Einfluss: BD-Modulation @ 384 kHz vs. 1SPW / Hybrid @ 768 kHz
* Der Linux-Treiber ist fest konfiguriert auf:
  * **BD Modulation** (`0x0`)
  * **384 kHz Switching Frequency** (`0x0` beim TAS5830M)
  * **100 kHz Loop Bandwidth** (`0x0` beim TAS5830M)
* **Klangwirkung**: Bei Closed-Loop Class-D Endstufen mit Standard-Ausgangs-LC-Filtern (z.B. 10 µH + 0.68 µF) sorgt BD-Modulation bei niedrigerer Trägerfrequenz (384 kHz) und angepasster Regelschleife für wesentlich geringere Dämpfung im Sub- und Tieftonbereich und eine deutlich höhere Stromlieferfähigkeit der Endstufe („voller“, „wärmer“). 1SPW oder Hybrid bei 768 kHz klingt im direkten Vergleich oft steril, flach und bassarm.

---

### 3. DSP Register-Layout & 32-Bit Burst Writes

#### A. Adressunterschiede TAS5805M vs. TAS5825M / TAS5830M
| Funktion | TAS5805M (ESP32 Referenz) | TAS5825M / TAS5830M (Linux-Treiber) |
| :--- | :--- | :--- |
| **EQ Bypass / Gang** | Book 0, Page 0, Reg `0x66` (`DSP_MISC`) | **Book `0x8C`, Page `0x0B`, Reg `0x28` & `0x2C`** |
| **Mixer Matrix** | Book `0x8C`, **Page `0x29`**, Reg `0x18..0x24` | **Book `0x8C`, Page `0x0B`, Reg `0x14..0x20`** |
| **Channel Volume** | Book `0x8C`, **Page `0x2A`**, Reg `0x24, 0x28` | **Book `0x8C`, Page `0x0B`, Reg `0x0C, 0x10`** |
| **EQ Biquads (RAM)** | Book `0xAA`, **Page `0x24..0x26`** | **Book `0xAA`, Page `0x01..0x03`** |

*Schreibt der ESP32 auf Book `0x8C`, Page `0x29`, schreibt er beim TAS5830M nicht in den Mixer, sondern mitten in DSP-Koeffizientenspeicher!*

#### B. 4-Byte Big-Endian Schreibzugriffe
Im DSP-Bereich (Book `0x8C` und `0xAA`) müssen Parameter als **32-Bit (4-Byte)** Werte übertragen werden:
* **Linux**:
  ```c
  regmap_bulk_write(rm, TAS5825M_REG_EQ_GANG_ENABLE, (uint8_t[]){0x00, 0x00, 0x00, 0x01}, 4);
  ```
* Schreibt man auf dem ESP32 nur ein einzelnes Byte via `tas5805m_write_byte(0x28, 0x01)`, landet die `0x01` im MSB (`0x01000000`) statt im LSB (`0x00000001`), oder der Write wird vom internen DSP-Bus komplett verworfen.

---

### 4. Korrupte Biquad-Tabelle in `esp32-reference-code/tas5805m_eq.h`
In der Datei `esp32-reference-code/tas5805m_eq.h` weist das Array `tas5805m_eq_registers_left_mf` ab Zeile 38 einen schweren Datenfehler auf:
```c
static const reg_sequence_eq tas5805m_eq_registers_left_mf[TAS5805M_EQ_REG_PER_STEP] = {
    {0x24, 0x18, 0x07}, // BQ1 Left (20 Hz)
    {0x24, 0x19, 0xfc},
    {0x24, 0x56, 0xa2}, // <-- FEHLER: Offset springt von 0x19 direkt auf 0x56 (BQ4)!
    {0x24, 0x57, 0x71},
```
* **60 Zeilen fehlen**: Die kompletten Koeffizienten für die Bänder 20 Hz, 31.5 Hz, 50 Hz und 80 Hz fehlen mitten im Array.
* Das Array umfasst nur 240 statt 300 Einträge. Der Rest wird implizit mit Nullen gefüllt. Werden diese Tabellen genutzt, wird der gesamte Bassbereich des DSPs fehlerhaft parametriert.

---

### 5. Lautstärkeskalierung & Gain-Staging (`VOL_CTRL` & `ANALOG_GAIN`)

* **Linux**:
  * ALSA-Bereich: `0..127` (1 dB Schritte).
  * Minimum: `0xFE` (-103 dB).
  * 0 dB Punkt: `0x30` (ALSA-Wert `103` $\approx 81\%$).
  * Maximum: `0x00` (**+24 dB digitaler Boost!**).
  * `ANALOG_GAIN` (`0x54`): Fest auf `3` (-1.5 dB).
  * **Folge**: Bei z.B. 100% Snapclient-Volume liefert der Linux-Treiber `0x00` (+24 dB Headroom/Aussteuerung).
* **ESP32**:
  * `TAS5805M_VOLUME_MAX = 0x30` (**0 dB**).
  * Skaliert linear von `0xA8` (-60 dB) bis `0x30` (0 dB).
  * **Folge**: 100% auf dem ESP32 entspricht lediglich 0 dB. Bei 70% Snapclient-Volume ist der ESP32 bei ca. -18 dB, während Linux bei über -14 dB liegt. Der psychoakustische Lautheits- und Fülle-Unterschied ist beträchtlich.

---

### 6. I2S Bit-Breite & Clock-Jitter (Rockchip GPLL vs. ESP32 APLL)
* **Linux / Rockchip RK3328**:
  * Erzwingt **`S32_LE`** (32-Bit Slot Width, `BCLK = 64 × fs = 3.072 MHz`).
  * Die Masterclock wird über die RK3328 GPLL (`491.52 MHz`) exakt ganzzahlig durch 40 geteilt ($\rightarrow 12.288 \text{ MHz}$, 0,00% Abweichung, minimaler Phasenjitter).
* **ESP32**:
  * Der TAS5830M erwartet nach dem Reset laut `SAP_CTRL1` (`0x33`) standardmäßig **24-Bit I2S** (`0x02`).
  * Läuft der ESP32 mit 16-Bit Slots (`BCLK = 32 × fs = 1.536 MHz`), arbeitet die interne TAS5830-PLL an der absoluten unteren Frequenzgrenze.
  * Wenn im ESP32-I2S-Treiber `use_apll = false` gesetzt ist, wird der I2S-Takt aus der 80/160 MHz APB-Clock mit ungeradem Teiler erzeugt. Der resultierende Taktjitter führt bei PWM-Class-D-Endstufen direkt zu erhöhtem Rauschflur und verwaschener Basswiedergabe.

---

## Checkliste zur Korrektur auf dem ESP32

1. **Init-Sequenz überarbeiten**:
   * I2S-Audio-Pipeline starten $\rightarrow$ BCLK/LRCLK muss laufen!
   * `PDN` High $\rightarrow$ min. 10 ms warten.
   * `DEVICE_CTRL_2 = 0x02` (`Hi-Z`).
   * `RESET_CTRL = 0x11` (Reset Control Port + DSP).
   * 10 ms warten (DSP bootet im `Hi-Z`-Modus mit I2S-Takt).
   * **Im `Hi-Z`-Modus bleiben** und alle Register schreiben:
     * `DEVICE_CTRL_1` (`0x02`) = **`0x00`** (BD-Modulation, 384 kHz, Stereo BTL).
     * `ANA_CTRL` (`0x53`): Read-Modify-Write, Bits 6:5 auf **`00b`** (100 kHz Loop Bandwidth).
     * `ANALOG_GAIN` (`0x54`) = **`0x03`** (-1.5 dB).
     * DSP Book `0x8C`, Page `0x0B`: Reg `0x28` & `0x2C` als 4-Byte `{0x00, 0x00, 0x00, 0x01}` bzw. `{0x00, 0x00, 0x00, 0x00}`.
   * Erst jetzt `DEVICE_CTRL_2 = 0x03` (`PLAY`).
2. **I2S Konfiguration am ESP32**:
   * `use_apll = true`
   * `bits_per_chan = I2S_BITS_PER_CHAN_32BIT` (32-Bit Frame-Breite, BCLK = 64 × fs = 3.072 MHz).
3. **Volume-Kurve prüfen**:
   * Prüfen, ob das Mapping von Snapclient auf `VOL_CTRL` (`0x4C`) auf dem ESP32 zu aggressiv dämpft.
