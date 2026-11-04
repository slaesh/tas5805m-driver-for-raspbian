package main

import (
	"encoding/json"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// -------------------------------------------------------------
// Constants & Metadata
// -------------------------------------------------------------

var eqBands = []string{
	"00020 Hz", "00032 Hz", "00050 Hz", "00080 Hz", "00125 Hz",
	"00200 Hz", "00315 Hz", "00500 Hz", "00800 Hz", "01250 Hz",
	"02000 Hz", "03150 Hz", "05000 Hz", "08000 Hz", "16000 Hz",
}

var faultControls = []string{
	"Fault Right Channel OC", "Fault Left Channel OC",
	"Fault Right Channel DC", "Fault Left Channel DC",
	"Fault PVDD Undervoltage", "Fault PVDD Overvoltage",
	"Fault Clock", "Fault EEPROM Boot Load",
	"Fault BQ Write Failed", "Fault OTP CRC Error",
	"Fault Over Temperature Shutdown",
	"Fault Left Channel CBC OC", "Fault Right Channel CBC OC",
}

// -------------------------------------------------------------
// Data Structures
// -------------------------------------------------------------

type ControlMeta struct {
	Name     string   `json:"name"`
	Value    any      `json:"value"`
	Min      *int     `json:"min,omitempty"`
	Max      *int     `json:"max,omitempty"`
	Type     string   `json:"type"` // "integer", "boolean", "enum"
	Unit     string   `json:"unit,omitempty"`
	Options  []string `json:"options,omitempty"`
	ReadOnly bool     `json:"readonly,omitempty"`
}

type AppSettings struct {
	PVDD             float64        `json:"pvdd"`
	SpeakerImpedance float64        `json:"speaker_impedance"`
	SpeakerPowerRMS  float64        `json:"speaker_power_rms"`
	Controls         map[string]any `json:"controls,omitempty"`
}

type HardwareState struct {
	mu             sync.RWMutex
	CardName       string                 `json:"card_name"`
	IsMock         bool                   `json:"is_mock"`
	ChipVariant    string                 `json:"chip"`
	BridgeMode     bool                   `json:"bridge_mode"`
	Modulation     string                 `json:"modulation"`
	Controls       map[string]ControlMeta `json:"controls"`
	ActiveFaults   []string               `json:"active_faults"`
}

var hw HardwareState

func initHardwareState() {
	hw.mu.Lock()
	defer hw.mu.Unlock()

	hw.CardName = os.Getenv("ALSA_CARD_NAME")
	if hw.CardName == "" {
		hw.CardName = "LouderRaspberry"
	}
	forceMock := os.Getenv("MOCK_MODE") == "1"

	hw.Controls = make(map[string]ControlMeta)
	hw.ChipVariant = "TAS5830M"
	hw.Modulation = "BD Modulation (384 kHz)"
	hw.BridgeMode = false

	// Initialize standard defaults
	zero := 0
	min110 := -110
	max127 := 127
	max31 := 31
	min15 := -15
	max15 := 15

	hw.Controls["Digital Volume"] = ControlMeta{
		Name: "Digital Volume", Value: 102, Min: &zero, Max: &max127, Type: "integer", Unit: "dB (0-127)",
	}
	hw.Controls["Analog Gain"] = ControlMeta{
		Name: "Analog Gain", Value: 0, Min: &zero, Max: &max31, Type: "integer", Unit: "0.5dB step (0=0dB, 31=-15.5dB)",
	}
	hw.Controls["Equalizer"] = ControlMeta{
		Name: "Equalizer", Value: 1, Type: "boolean",
	}
	hw.Controls["Channel Left Gain"] = ControlMeta{
		Name: "Channel Left Gain", Value: 0, Min: &min110, Max: &zero, Type: "integer", Unit: "dB",
	}
	hw.Controls["Channel Right Gain"] = ControlMeta{
		Name: "Channel Right Gain", Value: 0, Min: &min110, Max: &zero, Type: "integer", Unit: "dB",
	}
	hw.Controls["Mixer Mode"] = ControlMeta{
		Name: "Mixer Mode", Value: 0, Type: "enum", Options: []string{"Stereo", "Mono", "Left", "Right"},
	}
	hw.Controls["Mixer L2L Gain"] = ControlMeta{Name: "Mixer L2L Gain", Value: 0, Min: &min110, Max: &zero, Type: "integer", Unit: "dB"}
	hw.Controls["Mixer R2L Gain"] = ControlMeta{Name: "Mixer R2L Gain", Value: -110, Min: &min110, Max: &zero, Type: "integer", Unit: "dB"}
	hw.Controls["Mixer L2R Gain"] = ControlMeta{Name: "Mixer L2R Gain", Value: -110, Min: &min110, Max: &zero, Type: "integer", Unit: "dB"}
	hw.Controls["Mixer R2R Gain"] = ControlMeta{Name: "Mixer R2R Gain", Value: 0, Min: &min110, Max: &zero, Type: "integer", Unit: "dB"}
	hw.Controls["Crossover Frequency"] = ControlMeta{
		Name: "Crossover Frequency", Value: "OFF", Type: "enum",
		Options: []string{"OFF", "60Hz", "70Hz", "80Hz", "90Hz", "100Hz", "110Hz", "120Hz", "130Hz", "140Hz", "150Hz"},
	}

	for _, band := range eqBands {
		hw.Controls[band] = ControlMeta{
			Name: band, Value: 0, Min: &min15, Max: &max15, Type: "integer", Unit: "dB",
		}
	}

	for _, fault := range faultControls {
		hw.Controls[fault] = ControlMeta{
			Name: fault, Value: 0, Type: "boolean", ReadOnly: true,
		}
	}

	if forceMock {
		hw.IsMock = true
		log.Println("[ALSA] Running in forced MOCK MODE")
		return
	}

	// Test real ALSA card
	cmd := exec.Command("amixer", "-c", hw.CardName, "info")
	if err := cmd.Run(); err != nil {
		hw.IsMock = true
		log.Printf("[ALSA] Sound card '%s' not accessible or running on non-target host. Activating MOCK MODE.\n", hw.CardName)
	} else {
		hw.IsMock = false
		log.Printf("[ALSA] Successfully connected to ALSA card '%s'\n", hw.CardName)
		detectChipFromDmesg()
	}
}

func detectChipFromDmesg() {
	out, err := exec.Command("dmesg").Output()
	if err == nil {
		str := string(out)
		if strings.Contains(str, "TAS5830") || strings.Contains(str, "tas5830") {
			hw.ChipVariant = "TAS5830M"
		} else if strings.Contains(str, "TAS5825") || strings.Contains(str, "tas5825") {
			hw.ChipVariant = "TAS5825M"
		} else if strings.Contains(str, "TAS5805") || strings.Contains(str, "tas5805") {
			hw.ChipVariant = "TAS5805M"
		}
	}
}

// -------------------------------------------------------------
// Settings & Persistence Logic
// -------------------------------------------------------------

func getConfigFilePath() string {
	path := os.Getenv("CONFIG_PATH")
	if path != "" {
		return path
	}
	if err := os.MkdirAll("/data", 0755); err == nil {
		return "/data/settings.json"
	}
	return "./settings.json"
}

func loadSettings() AppSettings {
	defaults := AppSettings{
		PVDD:             24.0,
		SpeakerImpedance: 8.0,
		SpeakerPowerRMS:  50.0,
		Controls:         make(map[string]any),
	}

	path := getConfigFilePath()
	data, err := os.ReadFile(path)
	if err != nil {
		return defaults
	}

	var s AppSettings
	if err := json.Unmarshal(data, &s); err != nil {
		return defaults
	}

	if s.PVDD <= 0 {
		s.PVDD = defaults.PVDD
	}
	if s.SpeakerImpedance <= 0 {
		s.SpeakerImpedance = defaults.SpeakerImpedance
	}
	if s.SpeakerPowerRMS <= 0 {
		s.SpeakerPowerRMS = defaults.SpeakerPowerRMS
	}
	if s.Controls == nil {
		s.Controls = make(map[string]any)
	}
	return s
}

func saveSettings(s AppSettings) error {
	path := getConfigFilePath()
	dir := "/data"
	if idx := strings.LastIndex(path, "/"); idx != -1 {
		dir = path[:idx]
	}
	if dir != "" {
		_ = os.MkdirAll(dir, 0755)
	}

	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0644)
}

func restoreSavedControls() {
	settings := loadSettings()
	if len(settings.Controls) == 0 {
		return
	}
	log.Printf("[Settings] Restoring %d saved controls from %s...\n", len(settings.Controls), getConfigFilePath())
	for name, val := range settings.Controls {
		hw.mu.Lock()
		meta, exists := hw.Controls[name]
		hw.mu.Unlock()
		if exists && !meta.ReadOnly {
			_ = setALSAControl(name, val)
		}
	}
}

// -------------------------------------------------------------
// ALSA Read & Write Operations
// -------------------------------------------------------------

func getALSAControls() map[string]ControlMeta {
	hw.mu.Lock()
	defer hw.mu.Unlock()

	if hw.IsMock {
		hw.ActiveFaults = nil
		for _, f := range faultControls {
			if v, ok := hw.Controls[f]; ok {
				if v.Value == 1 || v.Value == true || fmt.Sprintf("%v", v.Value) == "1" {
					hw.ActiveFaults = append(hw.ActiveFaults, f)
				}
			}
		}
		// Return copy
		res := make(map[string]ControlMeta)
		for k, v := range hw.Controls {
			res[k] = v
		}
		return res
	}

	// Read real contents from amixer
	out, err := exec.Command("amixer", "-c", hw.CardName, "contents").Output()
	if err == nil {
		lines := strings.Split(string(out), "\n")
		var currentName string
		var currentAccess string
		var currentType string
		var currentMin *int
		var currentMax *int
		var currentOptions []string

		reName := regexp.MustCompile(`name='([^']+)'`)
		reAccess := regexp.MustCompile(`access=([rw\-v]+)`)
		reType := regexp.MustCompile(`type=([A-Z]+)`)
		reLimits := regexp.MustCompile(`,min=(-?\d+),max=(-?\d+)`)
		reItem := regexp.MustCompile(`Item #\d+ '([^']+)'`)

		newControls := make(map[string]ControlMeta)

		for _, line := range lines {
			if m := reName.FindStringSubmatch(line); len(m) > 1 {
				currentName = m[1]
				currentAccess = ""
				currentType = "integer"
				currentMin = nil
				currentMax = nil
				currentOptions = nil
			}
			if currentName != "" && strings.Contains(line, "; type=") {
				if tm := reType.FindStringSubmatch(line); len(tm) > 1 {
					switch tm[1] {
					case "BOOLEAN":
						currentType = "boolean"
					case "ENUMERATED":
						currentType = "enum"
					default:
						currentType = "integer"
					}
				}
				if am := reAccess.FindStringSubmatch(line); len(am) > 1 {
					currentAccess = am[1]
				}
				if lm := reLimits.FindStringSubmatch(line); len(lm) > 2 {
					if minVal, err := strconv.Atoi(lm[1]); err == nil {
						if maxVal, err := strconv.Atoi(lm[2]); err == nil {
							currentMin = &minVal
							currentMax = &maxVal
						}
					}
				}
			}
			if currentName != "" && strings.Contains(line, "; Item #") {
				if im := reItem.FindStringSubmatch(line); len(im) > 1 {
					currentOptions = append(currentOptions, im[1])
				}
			}
			if currentName != "" && strings.Contains(line, ": values=") {
				parts := strings.Split(line, ": values=")
				valStr := strings.TrimSpace(parts[1])
				subVals := strings.Split(valStr, ",")
				firstVal := strings.TrimSpace(subVals[0])

				var val any
				if n, err := strconv.Atoi(firstVal); err == nil {
					val = n
				} else if strings.EqualFold(firstVal, "on") || strings.EqualFold(firstVal, "true") {
					val = 1
				} else if strings.EqualFold(firstVal, "off") || strings.EqualFold(firstVal, "false") {
					val = 0
				} else {
					val = firstVal
				}

				readOnly := !strings.Contains(currentAccess, "w")

				meta := ControlMeta{
					Name:     currentName,
					Value:    val,
					Type:     currentType,
					Min:      currentMin,
					Max:      currentMax,
					ReadOnly: readOnly,
					Options:  currentOptions,
				}
				if old, exists := hw.Controls[currentName]; exists {
					if meta.Unit == "" {
						meta.Unit = old.Unit
					}
					if len(meta.Options) == 0 {
						meta.Options = old.Options
					}
				}
				newControls[currentName] = meta
			}
		}
		if len(newControls) > 0 {
			hw.Controls = newControls
		}
	}

	hw.ActiveFaults = nil
	for _, f := range faultControls {
		if v, ok := hw.Controls[f]; ok {
			if v.Value == 1 || v.Value == true || fmt.Sprintf("%v", v.Value) == "1" {
				hw.ActiveFaults = append(hw.ActiveFaults, f)
			}
		}
	}

	res := make(map[string]ControlMeta)
	for k, v := range hw.Controls {
		res[k] = v
	}
	return res
}

func persistControlsAsync() {
	hw.mu.RLock()
	ctrls := make(map[string]any)
	for k, v := range hw.Controls {
		if !v.ReadOnly {
			ctrls[k] = v.Value
		}
	}
	hw.mu.RUnlock()

	settings := loadSettings()
	if settings.Controls == nil {
		settings.Controls = make(map[string]any)
	}
	for k, v := range ctrls {
		settings.Controls[k] = v
	}
	_ = saveSettings(settings)
}

func setALSAControl(name string, value any) error {
	hw.mu.Lock()
	defer hw.mu.Unlock()

	meta, exists := hw.Controls[name]
	if !exists {
		return fmt.Errorf("control '%s' not found", name)
	}

	meta.Value = value
	hw.Controls[name] = meta

	if hw.IsMock {
		return nil
	}

	valStr := fmt.Sprintf("%v", value)
	if b, ok := value.(bool); ok {
		if b {
			valStr = "on"
		} else {
			valStr = "off"
		}
	}

	cmd := exec.Command("amixer", "-c", hw.CardName, "cset", fmt.Sprintf("name='%s'", name), "--", valStr)
	out, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("[ALSA Error] cset %s -> %v: %s", name, err, string(out))
		return err
	}
	return nil
}

// -------------------------------------------------------------
// Gain Calculation Logic
// -------------------------------------------------------------

type GainRequest struct {
	PVDD             float64 `json:"pvdd"`
	SpeakerImpedance float64 `json:"speaker_impedance"`
	SpeakerPowerRMS  float64 `json:"speaker_power_rms"`
	BridgeMode       bool    `json:"bridge_mode"`
}

type VoltageStep struct {
	AlsaVal     int     `json:"alsa_val"`
	HwReg       int     `json:"hw_reg"`
	Step        int     `json:"step"`
	DB          string  `json:"db"`
	VoltagePeak float64 `json:"voltage_peak"`
	Safe        bool    `json:"safe"`
	Status      string  `json:"status"`
}

type GainResponse struct {
	RecommendedAlsaVal  int           `json:"recommended_alsa_val"`
	RecommendedReg      int           `json:"recommended_analog_gain_reg"`
	RecommendedDB       string        `json:"recommended_analog_gain_db"`
	SpeakerMaxPeak      float64       `json:"speaker_max_peak_voltage"`
	SpeakerMaxRMS       float64       `json:"speaker_max_rms_voltage"`
	RailMaxPeak         float64       `json:"rail_max_peak_voltage"`
	ActualMaxOutput     float64       `json:"actual_max_output_voltage"`
	ActualMaxPower      float64       `json:"actual_max_delivered_power"`
	LimitingFactor      string        `json:"limiting_factor"`
	Explanation         string        `json:"explanation"`
	VoltageLookupTable  []VoltageStep `json:"table"`
}

func computeSafeGain(req GainRequest) GainResponse {
	if req.PVDD <= 0 {
		req.PVDD = 24.0
	}
	if req.SpeakerImpedance <= 0 {
		req.SpeakerImpedance = 8.0
	}
	if req.SpeakerPowerRMS <= 0 {
		req.SpeakerPowerRMS = 50.0
	}

	vSpeakerRMS := math.Sqrt(req.SpeakerPowerRMS * req.SpeakerImpedance)
	vSpeakerPeak := vSpeakerRMS * math.Sqrt(2)
	vRailPeak := math.Max(0, req.PVDD-0.6)

	effectiveMaxPeak := math.Min(vSpeakerPeak, vRailPeak)
	vDacRefPeak := 29.5 // TAS58xx full scale 0 dBFS output at 0dB gain (Reg 0 / ALSA 31)

	var recommendedReg int
	var recommendedAlsaVal int
	var recommendedDB float64
	var limitingFactor string

	if effectiveMaxPeak >= vDacRefPeak {
		recommendedReg = 0
		recommendedAlsaVal = 31
		recommendedDB = 0.0
		limitingFactor = "Kein Limit (0 dB / Hardware Maximum ist sicher)"
	} else {
		neededDB := 20 * math.Log10(effectiveMaxPeak/vDacRefPeak)
		steps := math.Ceil(math.Abs(neededDB) / 0.5)
		if steps > 31 {
			steps = 31
		}
		recommendedReg = int(steps)
		recommendedAlsaVal = 31 - recommendedReg
		recommendedDB = -(float64(recommendedReg) * 0.5)

		if vSpeakerPeak < vRailPeak {
			limitingFactor = fmt.Sprintf("Lautsprecher Nennbelastbarkeit (%.1fW @ %.0fΩ)", req.SpeakerPowerRMS, req.SpeakerImpedance)
		} else {
			limitingFactor = fmt.Sprintf("Netzteil-Spannung PVDD (%.1fV Rail)", req.PVDD)
		}
	}

	actualPeak := vDacRefPeak * math.Pow(10, recommendedDB/20.0)
	actualRMS := actualPeak / math.Sqrt(2)
	actualPower := (actualRMS * actualRMS) / req.SpeakerImpedance

	var table []VoltageStep
	for alsaVal := 0; alsaVal < 32; alsaVal++ {
		hwReg := 31 - alsaVal
		db := float64(alsaVal-31) * 0.5
		vPeak := vDacRefPeak * math.Pow(10, db/20.0)
		isOverRail := vPeak > (vRailPeak + 0.1)
		isOverSpeaker := vPeak > (vSpeakerPeak + 0.1)
		safe := !isOverRail && !isOverSpeaker

		status := "Sicher"
		if isOverRail && isOverSpeaker {
			status = "Clipping & Überlast"
		} else if isOverRail {
			status = "Clipping (PVDD)"
		} else if isOverSpeaker {
			status = "Überlast (Speaker)"
		}

		table = append(table, VoltageStep{
			AlsaVal:     alsaVal,
			HwReg:       hwReg,
			Step:        alsaVal,
			DB:          fmt.Sprintf("%.1f dB", db),
			VoltagePeak: math.Round(vPeak*100) / 100,
			Safe:        safe,
			Status:      status,
		})
	}

	return GainResponse{
		RecommendedAlsaVal:  recommendedAlsaVal,
		RecommendedReg:      recommendedReg,
		RecommendedDB:       fmt.Sprintf("%.1f dB", recommendedDB),
		SpeakerMaxPeak:      math.Round(vSpeakerPeak*100) / 100,
		SpeakerMaxRMS:       math.Round(vSpeakerRMS*100) / 100,
		RailMaxPeak:         math.Round(vRailPeak*100) / 100,
		ActualMaxOutput:     math.Round(actualPeak*100) / 100,
		ActualMaxPower:      math.Round(actualPower*100) / 100,
		LimitingFactor:      limitingFactor,
		Explanation:         fmt.Sprintf("Bei ALSA-Stufe %d (Hardware-Register 0x%02X / %.1f dB) erzeugt ein 0 dBFS Signal max. %.1fV Peak (%.1fW RMS an %.0fΩ). Dies verhindert Verzerrung durch %s.", recommendedAlsaVal, recommendedReg, recommendedDB, actualPeak, actualPower, req.SpeakerImpedance, limitingFactor),
		VoltageLookupTable:  table,
	}
}

// -------------------------------------------------------------
// HTTP Handlers
// -------------------------------------------------------------

func jsonResponse(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func handleStatus(w http.ResponseWriter, r *http.Request) {
	ctrls := getALSAControls()

	vol := 102
	gain := 0
	eq := true
	var pvddMeasured float64

	if v, ok := ctrls["Digital Volume"]; ok {
		if n, ok := v.Value.(int); ok {
			vol = n
		}
	}
	if v, ok := ctrls["Analog Gain"]; ok {
		if n, ok := v.Value.(int); ok {
			gain = n
		}
	}
	if v, ok := ctrls["Equalizer"]; ok {
		eq = fmt.Sprintf("%v", v.Value) != "0"
	}
	if v, ok := ctrls["PVDD Voltage"]; ok {
		if n, ok := v.Value.(int); ok && n > 0 {
			pvddMeasured = math.Round((float64(n)/1000.0)*10) / 10.0 // e.g. 24240 -> 24.2
		}
	}

	settings := loadSettings()

	hw.mu.RLock()
	resp := map[string]any{
		"connected":        true,
		"is_mock":          hw.IsMock,
		"chip":             hw.ChipVariant,
		"card_name":        hw.CardName,
		"bridge_mode":      hw.BridgeMode,
		"modulation":       hw.Modulation,
		"has_faults":       len(hw.ActiveFaults) > 0,
		"active_faults":    hw.ActiveFaults,
		"digital_volume":   vol,
		"analog_gain":      gain,
		"eq_enabled":       eq,
		"pvdd_measured":    pvddMeasured,
		"speaker_settings": map[string]any{
			"pvdd":              settings.PVDD,
			"speaker_impedance": settings.SpeakerImpedance,
			"speaker_power_rms": settings.SpeakerPowerRMS,
		},
	}
	hw.mu.RUnlock()

	jsonResponse(w, http.StatusOK, resp)
}

func handleControls(w http.ResponseWriter, r *http.Request) {
	ctrls := getALSAControls()
	jsonResponse(w, http.StatusOK, ctrls)
}

func handleSetControl(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name  string `json:"name"`
		Value any    `json:"value"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}

	if err := setALSAControl(body.Name, body.Value); err != nil {
		jsonResponse(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	go persistControlsAsync()

	jsonResponse(w, http.StatusOK, map[string]any{"status": "ok", "name": body.Name, "value": body.Value})
}

func handleBatchControls(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Controls map[string]any `json:"controls"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}

	for k, v := range body.Controls {
		_ = setALSAControl(k, v)
	}

	go persistControlsAsync()

	jsonResponse(w, http.StatusOK, map[string]string{"status": "ok"})
}

func handleSaveALSA(w http.ResponseWriter, r *http.Request) {
	var body struct {
		PVDD             *float64 `json:"pvdd"`
		SpeakerImpedance *float64 `json:"speaker_impedance"`
		SpeakerPowerRMS  *float64 `json:"speaker_power_rms"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	settings := loadSettings()
	if body.PVDD != nil && *body.PVDD > 0 {
		settings.PVDD = *body.PVDD
	}
	if body.SpeakerImpedance != nil && *body.SpeakerImpedance > 0 {
		settings.SpeakerImpedance = *body.SpeakerImpedance
	}
	if body.SpeakerPowerRMS != nil && *body.SpeakerPowerRMS > 0 {
		settings.SpeakerPowerRMS = *body.SpeakerPowerRMS
	}

	ctrls := getALSAControls()
	if settings.Controls == nil {
		settings.Controls = make(map[string]any)
	}
	for k, v := range ctrls {
		if !v.ReadOnly {
			settings.Controls[k] = v.Value
		}
	}
	if err := saveSettings(settings); err != nil {
		log.Printf("[Settings Warning] Failed to save settings to %s: %v\n", getConfigFilePath(), err)
	} else {
		log.Printf("[Settings] Successfully saved settings to %s\n", getConfigFilePath())
	}

	hw.mu.RLock()
	isMock := hw.IsMock
	hw.mu.RUnlock()

	if !isMock {
		_ = os.MkdirAll("/run/lock", 0755)
		_ = os.MkdirAll("/var/lib/alsa", 0755)
		cmd := exec.Command("alsactl", "store")
		if err := cmd.Run(); err != nil {
			log.Printf("[ALSA Warning] alsactl store returned: %v\n", err)
		}
	}
	jsonResponse(w, http.StatusOK, map[string]string{
		"status":  "saved",
		"message": "Einstellungen in settings.json und ALSA dauerhaft gesichert.",
	})
}

func handleGetConfig(w http.ResponseWriter, r *http.Request) {
	settings := loadSettings()
	jsonResponse(w, http.StatusOK, settings)
}

func handleSetConfig(w http.ResponseWriter, r *http.Request) {
	var body AppSettings
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	settings := loadSettings()
	if body.PVDD > 0 {
		settings.PVDD = body.PVDD
	}
	if body.SpeakerImpedance > 0 {
		settings.SpeakerImpedance = body.SpeakerImpedance
	}
	if body.SpeakerPowerRMS > 0 {
		settings.SpeakerPowerRMS = body.SpeakerPowerRMS
	}
	if err := saveSettings(settings); err != nil {
		jsonResponse(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	jsonResponse(w, http.StatusOK, settings)
}

func handleCalculateGain(w http.ResponseWriter, r *http.Request) {
	var req GainRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	res := computeSafeGain(req)
	jsonResponse(w, http.StatusOK, res)
}

func handleMockConfig(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Chip           string `json:"chip"`
		SimulateFault  string `json:"simulate_fault"`
		ToggleMockMode bool   `json:"toggle_mock"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		jsonResponse(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}

	hw.mu.Lock()
	if body.Chip != "" {
		hw.ChipVariant = body.Chip
	}
	if body.ToggleMockMode {
		hw.IsMock = !hw.IsMock
	}
	if body.SimulateFault != "" {
		if c, ok := hw.Controls[body.SimulateFault]; ok {
			if c.Value == 1 || c.Value == true {
				c.Value = 0
			} else {
				c.Value = 1
			}
			hw.Controls[body.SimulateFault] = c
		}
	}
	hw.mu.Unlock()

	jsonResponse(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"chip":    hw.ChipVariant,
		"is_mock": hw.IsMock,
	})
}

// -------------------------------------------------------------
// Main Server Setup & Static File Fallback
// -------------------------------------------------------------

func main() {
	initHardwareState()
	restoreSavedControls()

	mux := http.NewServeMux()

	// API routes
	mux.HandleFunc("GET /api/status", handleStatus)
	mux.HandleFunc("GET /api/controls", handleControls)
	mux.HandleFunc("GET /api/config", handleGetConfig)
	mux.HandleFunc("POST /api/config", handleSetConfig)
	mux.HandleFunc("POST /api/control", handleSetControl)
	mux.HandleFunc("POST /api/batch", handleBatchControls)
	mux.HandleFunc("POST /api/save", handleSaveALSA)
	mux.HandleFunc("POST /api/calculate-gain", handleCalculateGain)
	mux.HandleFunc("POST /api/mock/configure", handleMockConfig)

	// Static file serving (SPA support)
	staticPath := os.Getenv("STATIC_DIR")
	if staticPath == "" {
		staticPath = "./static"
	}

	fsHandler := http.FileServer(http.Dir(staticPath))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			http.NotFound(w, r)
			return
		}

		path := staticPath + r.URL.Path
		info, err := os.Stat(path)
		if err == nil && !info.IsDir() {
			fsHandler.ServeHTTP(w, r)
			return
		}

		// Fallback to index.html for React SPA
		indexPath := staticPath + "/index.html"
		if _, err := os.Stat(indexPath); err == nil {
			http.ServeFile(w, r, indexPath)
			return
		}

		// Minimal fallback page if frontend not yet built
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprintf(w, `<!DOCTYPE html>
<html>
<head><title>TAS58xx Backend Running</title>
<style>body{font-family:sans-serif;background:#090d16;color:#e2e8f0;padding:2rem;text-align:center;}</style>
</head>
<body>
<h1>🔊 TAS58xx DSP Studio Backend</h1>
<p>API is live on <code>/api/status</code></p>
<p>Frontend static files can be built with <code>npm run build</code> in <code>web/frontend</code>.</p>
</body>
</html>`)
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	log.Printf("====================================================\n")
	log.Printf(" TAS58xx DSP Studio Server starting on :%s\n", port)
	log.Printf(" Simulated/Real Chip: %s | Mock Mode: %v\n", hw.ChipVariant, hw.IsMock)
	log.Printf("====================================================\n")

	server := &http.Server{
		Addr:         ":" + port,
		Handler:      mux,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
	}

	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("Server error: %v", err)
	}
}
