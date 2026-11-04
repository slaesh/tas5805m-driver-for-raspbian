import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Volume2,
  VolumeX,
  Sliders,
  ShieldAlert,
  ShieldCheck,
  Cpu,
  Save,
  RefreshCw,
  Sparkles,
  Layers,
  Activity,
  Zap,
  Info,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

const EQ_FREQUENCIES = [
  { name: "00020 Hz", label: "20 Hz", f: 20 },
  { name: "00032 Hz", label: "32 Hz", f: 32 },
  { name: "00050 Hz", label: "50 Hz", f: 50 },
  { name: "00080 Hz", label: "80 Hz", f: 80 },
  { name: "00125 Hz", label: "125 Hz", f: 125 },
  { name: "00200 Hz", label: "200 Hz", f: 200 },
  { name: "00315 Hz", label: "315 Hz", f: 315 },
  { name: "00500 Hz", label: "500 Hz", f: 500 },
  { name: "00800 Hz", label: "800 Hz", f: 800 },
  { name: "01250 Hz", label: "1.25k", f: 1250 },
  { name: "02000 Hz", label: "2 kHz", f: 2000 },
  { name: "03150 Hz", label: "3.15k", f: 3150 },
  { name: "05000 Hz", label: "5 kHz", f: 5000 },
  { name: "08000 Hz", label: "8 kHz", f: 8000 },
  { name: "16000 Hz", label: "16 kHz", f: 16000 },
];

const PRESETS = {
  "Flat (Linear)": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Warm & Dynamic (Rockchip)": [4, 4, 3, 2, 1, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3],
  "Bass Boost": [6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Vocal & Dialogue": [-2, -2, -1, 0, 0, 1, 2, 3, 3, 2, 1, 0, 0, -1, -2],
  "Treble Crisp": [-1, -1, 0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 4, 5, 5],
  "Loudness": [5, 4, 3, 1, 0, -1, -1, 0, 0, 1, 2, 3, 4, 4, 5],
};

export default function App() {
  const [tab, setTab] = useState('assistant'); // 'assistant' | 'expert'
  const [status, setStatus] = useState(null);
  const [controls, setControls] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  // Gain Calculator State (default RMS 50W)
  const [calcPvdd, setCalcPvdd] = useState(24.0);
  const [calcImpedance, setCalcImpedance] = useState(8.0);
  const [calcPower, setCalcPower] = useState(50.0);
  const [calcResult, setCalcResult] = useState(null);
  const [showTable, setShowTable] = useState(false);

  // Mute memory
  const [prevVolume, setPrevVolume] = useState(200);
  const initialLoaded = useRef(false);

  const fetchStatusAndControls = async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        fetch('/api/status'),
        fetch('/api/controls')
      ]);
      if (sRes.ok && cRes.ok) {
        const sData = await sRes.json();
        const cData = await cRes.json();
        setStatus(sData);
        setControls(cData);

        if (!initialLoaded.current && sData.speaker_settings) {
          initialLoaded.current = true;
          if (sData.speaker_settings.pvdd) setCalcPvdd(sData.speaker_settings.pvdd);
          if (sData.speaker_settings.speaker_impedance) setCalcImpedance(sData.speaker_settings.speaker_impedance);
          if (sData.speaker_settings.speaker_power_rms) setCalcPower(sData.speaker_settings.speaker_power_rms);
        }
      }
    } catch (err) {
      console.error('Fetch error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatusAndControls();
    const interval = setInterval(fetchStatusAndControls, 3000);
    return () => clearInterval(interval);
  }, []);

  // Run gain calculator on param changes
  useEffect(() => {
    const runCalc = async () => {
      try {
        const res = await fetch('/api/calculate-gain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pvdd: calcPvdd,
            speaker_impedance: calcImpedance,
            speaker_power_rms: calcPower,
            bridge_mode: status?.bridge_mode || false,
          }),
        });
        if (res.ok) {
          setCalcResult(await res.json());
        }
      } catch (e) {
        console.error(e);
      }
    };
    runCalc();
  }, [calcPvdd, calcImpedance, calcPower, status?.bridge_mode]);

  // Automatically persist speaker parameters in settings.json with 800ms debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pvdd: calcPvdd,
          speaker_impedance: calcImpedance,
          speaker_power_rms: calcPower,
        }),
      }).catch(console.error);
    }, 800);
    return () => clearTimeout(timer);
  }, [calcPvdd, calcImpedance, calcPower]);

  const updateControl = async (name, value) => {
    // Optimistic UI update
    setControls((prev) => ({
      ...prev,
      [name]: { ...prev[name], value }
    }));

    try {
      await fetch('/api/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, value }),
      });
    } catch (e) {
      console.error(e);
    }
  };

  const applyPreset = async (presetName) => {
    const values = PRESETS[presetName];
    if (!values) return;

    const batch = {};
    EQ_FREQUENCIES.forEach((band, idx) => {
      batch[band.name] = values[idx];
    });

    // Optimistic UI
    setControls((prev) => {
      const next = { ...prev };
      Object.keys(batch).forEach((k) => {
        if (next[k]) next[k] = { ...next[k], value: batch[k] };
      });
      return next;
    });

    try {
      await fetch('/api/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ controls: batch }),
      });
      showMessage(`EQ-Profil "${presetName}" erfolgreich angewendet!`);
    } catch (e) {
      console.error(e);
    }
  };

  const saveAlsaState = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pvdd: calcPvdd,
          speaker_impedance: calcImpedance,
          speaker_power_rms: calcPower,
        }),
      });
      if (res.ok) {
        showMessage('Einstellungen & ALSA-Zustand dauerhaft gespeichert (bleibt nach Neustart erhalten)!');
      }
    } catch (e) {
      showMessage('Fehler beim Speichern');
    } finally {
      setSaving(false);
    }
  };

  const showMessage = (msg) => {
    setMessage(msg);
    setTimeout(() => setMessage(null), 4000);
  };

  const toggleMockChip = async () => {
    if (!status?.is_mock) return;
    const chips = ['TAS5830M', 'TAS5825M', 'TAS5805M'];
    const nextChip = chips[(chips.indexOf(status.chip) + 1) % chips.length];
    await fetch('/api/mock/configure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chip: nextChip }),
    });
    fetchStatusAndControls();
  };

  const toggleSimulateFault = async (faultName) => {
    if (!status?.is_mock) return;
    await fetch('/api/mock/configure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ simulate_fault: faultName }),
    });
    fetchStatusAndControls();
  };

  const digitalVol = controls['Digital Volume']?.value ?? 102;
  const isMuted = digitalVol === 0;

  const toggleMute = () => {
    if (isMuted) {
      updateControl('Digital Volume', prevVolume || 102);
    } else {
      setPrevVolume(digitalVol);
      updateControl('Digital Volume', 0);
    }
  };

  // Convert digital volume (0..127) to dB and percentage
  // In tas58xx.c: hw_vol = 254 - (alsa_vol * 2), db = 24 - (hw_vol / 2) = alsa_vol - 103 dB
  const volDb = useMemo(() => {
    if (digitalVol === 0) return 'Mute (-∞ dB / 0%)';
    const db = digitalVol - 103;
    const pct = Math.round((digitalVol / 127) * 100);
    const dbStr = `${db > 0 ? '+' : ''}${db.toFixed(0)} dB`;
    if (digitalVol === 102 || digitalVol === 103) {
      return `${dbStr} (${pct}% • 0 dB Ideal)`;
    }
    return `${dbStr} (${pct}%)`;
  }, [digitalVol]);

  // Visual EQ curve generator
  const curvePoints = useMemo(() => {
    return EQ_FREQUENCIES.map((band, idx) => {
      const val = controls[band.name]?.value ?? 0;
      // map idx (0..14) to x (20..580)
      const x = 30 + idx * ((580 - 30) / (EQ_FREQUENCIES.length - 1));
      // map val (-15..+15) to y (110..20)
      const y = 65 - (val / 15) * 45;
      return { x, y };
    });
  }, [controls]);

  // Active EQ preset matching (detects active preset across page reloads)
  const activePreset = useMemo(() => {
    if (!controls) return null;
    for (const [name, values] of Object.entries(PRESETS)) {
      const match = EQ_FREQUENCIES.every((band, idx) => {
        const currentVal = controls[band.name]?.value ?? 0;
        return currentVal === values[idx];
      });
      if (match) {
        return name;
      }
    }
    return null;
  }, [controls]);

  const pathD = useMemo(() => {
    if (curvePoints.length === 0) return '';
    let d = `M ${curvePoints[0].x} ${curvePoints[0].y}`;
    for (let i = 0; i < curvePoints.length - 1; i++) {
      const p0 = curvePoints[i];
      const p1 = curvePoints[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [curvePoints]);

  if (loading && !status) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-950 text-slate-300">
        <RefreshCw className="w-8 h-8 animate-spin text-cyan-400 mr-3" />
        <span className="text-xl">Verbinde mit TAS58xx Audio DSP...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation & Status Bar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-50 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-tr from-cyan-600 to-blue-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <Zap className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-lg font-bold text-white tracking-wide">TAS58xx DSP Studio</h1>
                <span
                  onClick={toggleMockChip}
                  title={status?.is_mock ? "Klicken um simulierten Chip zu wechseln" : "Echter erkannter Hardware-Chip"}
                  className={`text-xs font-mono px-2 py-0.5 rounded cursor-pointer border ${
                    status?.chip === 'TAS5830M'
                      ? 'bg-purple-950/80 text-purple-300 border-purple-700 hover:bg-purple-900'
                      : status?.chip === 'TAS5825M'
                      ? 'bg-blue-950/80 text-blue-300 border-blue-700 hover:bg-blue-900'
                      : 'bg-emerald-950/80 text-emerald-300 border-emerald-700 hover:bg-emerald-900'
                  }`}
                >
                  TI {status?.chip || 'TAS58xx'}
                </span>
                {status?.is_mock && (
                  <span className="text-xs bg-amber-950/60 text-amber-400 border border-amber-800 px-2 py-0.5 rounded">
                    Mock-Modus (PC)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                ASoC Codec: <span className="text-slate-200">{status?.card_name}</span> | Modus: <span className="text-slate-300">{status?.modulation}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            {/* View Mode Buttons */}
            <div className="bg-slate-800 p-1 rounded-lg flex space-x-1 border border-slate-700 text-xs font-medium">
              <button
                onClick={() => setTab('assistant')}
                className={`px-3 py-1.5 rounded flex items-center space-x-1.5 transition ${
                  tab === 'assistant' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Assistent & Übersicht</span>
              </button>
              <button
                onClick={() => setTab('expert')}
                className={`px-3 py-1.5 rounded flex items-center space-x-1.5 transition ${
                  tab === 'expert' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Experten-Modus (Alle Werte)</span>
              </button>
            </div>

            {/* Save Button */}
            <button
              onClick={saveAlsaState}
              disabled={saving}
              className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs px-3 py-2 rounded-lg flex items-center space-x-1.5 transition"
              title="Speichert alle Mixer- und EQ-Einstellungen dauerhaft via alsactl store"
            >
              <Save className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
              <span>{saving ? 'Speichere...' : 'ALSA Speichern'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {message && (
        <div className="bg-cyan-950 border border-cyan-800 text-cyan-200 px-4 py-2 text-center text-sm font-medium animate-fade-in shadow-lg">
          {message}
        </div>
      )}

      {/* Fault Alert Banner */}
      {status?.has_faults && (
        <div className="bg-red-950/90 border-b border-red-700 px-4 py-2.5 text-red-200 flex items-center justify-between">
          <div className="flex items-center space-x-2 text-sm font-semibold max-w-7xl mx-auto w-full">
            <ShieldAlert className="w-5 h-5 text-red-400 animate-pulse flex-shrink-0" />
            <span>Hardware-Warnung aktiv:</span>
            <div className="flex flex-wrap gap-1">
              {status.active_faults.map((f) => (
                <span key={f} className="bg-red-900/80 border border-red-600 text-red-100 text-xs px-2 py-0.5 rounded font-mono">
                  {f}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 py-6 flex-1 w-full space-y-6">
        {tab === 'assistant' ? (
          <>
            {/* ROW 1: Smart Gain & Speaker Protection Calculator */}
            <section className="studio-card p-5 border border-cyan-900/40 relative overflow-hidden">
              <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
                <ShieldCheck className="w-32 h-32 text-cyan-400" />
              </div>

              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center space-x-2">
                  <ShieldCheck className="w-5 h-5 text-cyan-400" />
                  <h2 className="text-base font-semibold text-white">
                    Lautsprecher-Schutz &amp; Analog Gain Assistent
                  </h2>
                </div>
                <span className="text-xs text-slate-400 bg-slate-800/80 px-2.5 py-1 rounded-full border border-slate-700 flex items-center space-x-1">
                  <Info className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Berechnet optimale Headroom- &amp; Verzerrungsgrenzen</span>
                </span>
              </div>

              <p className="text-xs text-slate-300 mb-5 max-w-3xl leading-relaxed">
                Der TAS58xx liefert bei Standard-Gain (0 dB) bis zu <strong>29.5V Peak</strong>. Wenn deine Lautsprecher weniger vertragen oder das Netzteil begrenzt ist, schützt die richtige analoge Dämpfung vor Clipping und thermischer Zerstörung:
              </p>

              {/* Calculator Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-5 bg-slate-900/60 p-4 rounded-xl border border-slate-800/80">
                {/* PVDD Voltage */}
                <div>
                  <div className="flex justify-between items-center text-xs mb-1">
                    <span className="text-slate-300 font-medium">Netzteil-Spannung (PVDD):</span>
                    <div className="flex items-center space-x-2">
                      {status?.pvdd_measured ? (
                        <button
                          type="button"
                          onClick={() => setCalcPvdd(status.pvdd_measured)}
                          className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] px-1.5 py-0.5 rounded font-mono hover:bg-emerald-500/30 transition cursor-pointer"
                          title="Klicken, um die vom TAS5830 intern gemessene Versorgungsspannung zu übernehmen"
                        >
                          ⚡ Gemessen: {status.pvdd_measured.toFixed(1)}V
                        </button>
                      ) : null}
                      <span className="text-cyan-400 font-mono font-bold">{calcPvdd.toFixed(1)} V</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min="12.0"
                    max="26.4"
                    step="0.5"
                    value={calcPvdd}
                    onChange={(e) => setCalcPvdd(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
                    <span>12V (Auto/Akku)</span>
                    <span>19V (Laptop)</span>
                    <span>24V (Standard)</span>
                  </div>
                </div>

                {/* Speaker Impedance */}
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300 font-medium">Lautsprecher-Impedanz:</span>
                    <span className="text-cyan-400 font-mono font-bold">{calcImpedance.toFixed(0)} Ω</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-1">
                    {[4, 6, 8].map((ohm) => (
                      <button
                        key={ohm}
                        onClick={() => setCalcImpedance(ohm)}
                        className={`text-xs py-1.5 rounded font-mono font-semibold transition border ${
                          calcImpedance === ohm
                            ? 'bg-cyan-600/30 border-cyan-500 text-cyan-300'
                            : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                        }`}
                      >
                        {ohm} Ohm
                      </button>
                    ))}
                  </div>
                </div>

                {/* Speaker Rated Power */}
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300 font-medium">Lautsprecher Nennbelastbarkeit (RMS):</span>
                    <span className="text-cyan-400 font-mono font-bold">{calcPower.toFixed(0)} Watt</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="100"
                    step="1"
                    value={calcPower}
                    onChange={(e) => setCalcPower(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
                    <span>10W (Kompakt)</span>
                    <span>25W (Regalbox)</span>
                    <span>50W (Standard)</span>
                    <span>100W (Max)</span>
                  </div>
                </div>
              </div>

              {/* Calculator Output Card */}
              {calcResult && (
                <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-cyan-950/40 p-4 rounded-xl border border-cyan-800/60 flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">Empfohlenes Analog Gain:</span>
                      <span className="text-xl font-bold font-mono text-cyan-300 bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-700">
                        {calcResult.recommended_analog_gain_db}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        (Registerwert {calcResult.recommended_analog_gain_reg})
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-normal">
                      {calcResult.explanation}
                    </p>
                    <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-400">
                      <span>Max. Speaker Peak: <strong className="text-slate-200">{calcResult.speaker_max_peak_voltage} V</strong></span>
                      <span>PVDD Rail Limit: <strong className="text-slate-200">{calcResult.rail_max_peak_voltage} V</strong></span>
                      <span>Lieferbare Leistung: <strong className="text-cyan-400">{calcResult.actual_max_delivered_power} W RMS</strong></span>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 flex-shrink-0 w-full md:w-auto">
                    <button
                      onClick={() => updateControl('Analog Gain', calcResult.recommended_alsa_val ?? (31 - calcResult.recommended_analog_gain_reg))}
                      className="bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-xs px-4 py-2.5 rounded-lg shadow-lg shadow-cyan-600/30 flex items-center justify-center space-x-2 transition"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Empfohlenen Gain anwenden</span>
                    </button>
                    <button
                      onClick={() => setShowTable(!showTable)}
                      className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-3 py-2.5 rounded-lg border border-slate-700 flex items-center justify-center space-x-1"
                    >
                      <span>Gain-Tabelle</span>
                      {showTable ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}

              {/* Expandable Gain Table */}
              {showTable && calcResult?.table && (
                <div className="mt-4 pt-4 border-t border-slate-800 max-h-64 overflow-y-auto">
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2 text-center text-xs font-mono">
                    {calcResult.table.map((row) => {
                      const alsaVal = row.alsa_val ?? row.step;
                      const hwReg = row.hw_reg ?? (31 - alsaVal);
                      const isSelected = controls['Analog Gain']?.value === alsaVal;
                      return (
                        <div
                          key={alsaVal}
                          onClick={() => updateControl('Analog Gain', alsaVal)}
                          className={`p-2 rounded border cursor-pointer transition ${
                            isSelected
                              ? 'bg-cyan-600/40 border-cyan-400 text-white shadow-md shadow-cyan-500/20 ring-1 ring-cyan-400'
                              : row.safe
                              ? 'bg-slate-900 border-emerald-900/50 text-slate-300 hover:border-emerald-500'
                              : 'bg-red-950/20 border-red-900/40 text-red-300 hover:border-red-600'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] text-slate-400 border-b border-slate-800 pb-0.5 mb-1">
                            <span className="font-semibold text-cyan-300">Stufe {alsaVal}</span>
                            <span className="text-slate-500 font-mono text-[9px]">Reg {hwReg}</span>
                          </div>
                          <div className="font-bold text-xs">{row.db}</div>
                          <div className="text-[10px] opacity-75">{row.voltage_peak}V Peak</div>
                          <div className="text-[9px] mt-0.5 truncate" title={row.status || (row.safe ? 'Sicher' : 'Clipping')}>
                            {row.safe ? (
                              <span className="text-emerald-400">Sicher</span>
                            ) : (
                              <span className="text-red-400 font-semibold">{row.status || 'Clipping'}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* ROW 2: Master Volume, Analog Gain & Per-Channel Gain */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Digital Volume Card */}
              <div className="studio-card p-5 lg:col-span-2 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center space-x-2">
                      <Volume2 className="w-5 h-5 text-cyan-400" />
                      <h3 className="text-base font-semibold text-white">Master Digital Volume</h3>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span className="font-mono text-sm font-bold text-cyan-300 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                        {volDb}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        ({digitalVol} / 127 • {Math.round((digitalVol / 127) * 100)}%)
                      </span>
                    </div>
                  </div>

                  {/* Volume Slider */}
                  <div className="flex items-center space-x-4 my-6">
                    <button
                      onClick={toggleMute}
                      className={`p-3 rounded-xl border transition ${
                        isMuted
                          ? 'bg-red-950 border-red-700 text-red-400'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                      }`}
                      title={isMuted ? 'Stummschaltung aufheben' : 'Mute'}
                    >
                      {isMuted ? <VolumeX className="w-6 h-6" /> : <Volume2 className="w-6 h-6" />}
                    </button>
                    <div className="flex-1">
                      <input
                        type="range"
                        min="0"
                        max="127"
                        value={digitalVol}
                        onChange={(e) => updateControl('Digital Volume', parseInt(e.target.value, 10))}
                        className="w-full h-3 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                      />
                      <div className="flex justify-between text-[11px] text-slate-500 mt-1 font-mono">
                        <span>0 (Mute / 0%)</span>
                        <span>50 (-53 dB / ~39%)</span>
                        <span className="text-cyan-400 font-semibold">102 (-1 dB / 80% • 0dB Ideal)</span>
                        <span className="text-amber-500">127 (+24 dB / 100% Boost)</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Per-Channel Gain Controls (hidden on TAS5830M which lacks per-channel volume in ROM mode) */}
                {controls['Channel Left Gain'] && status?.chip !== 'TAS5830M' && (
                  <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-800/80">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-300 font-medium">Linker Kanal (L):</span>
                        <span className="font-mono text-cyan-400">
                          {controls['Channel Left Gain']?.value ?? 0} dB ({Math.round(Math.pow(10, (controls['Channel Left Gain']?.value ?? 0) / 20) * 100)}%)
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-110"
                        max="0"
                        value={controls['Channel Left Gain']?.value ?? 0}
                        onChange={(e) => updateControl('Channel Left Gain', parseInt(e.target.value, 10))}
                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-300 font-medium">Rechter Kanal (R):</span>
                        <span className="font-mono text-cyan-400">
                          {controls['Channel Right Gain']?.value ?? 0} dB ({Math.round(Math.pow(10, (controls['Channel Right Gain']?.value ?? 0) / 20) * 100)}%)
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-110"
                        max="0"
                        value={controls['Channel Right Gain']?.value ?? 0}
                        onChange={(e) => updateControl('Channel Right Gain', parseInt(e.target.value, 10))}
                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Analog Gain Card */}
              <div className="studio-card p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center space-x-2">
                      <Sliders className="w-5 h-5 text-cyan-400" />
                      <h3 className="text-base font-semibold text-white">Analog Gain</h3>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-mono font-bold text-slate-300 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                        Reg {31 - (controls['Analog Gain']?.value ?? 0)} (0x{(31 - (controls['Analog Gain']?.value ?? 0)).toString(16).toUpperCase().padStart(2, '0')})
                      </span>
                      <span className="text-xs font-mono font-bold text-cyan-300 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                        {((controls['Analog Gain']?.value ?? 0) - 31) * 0.5 === 0 ? '0.0' : (((controls['Analog Gain']?.value ?? 0) - 31) * 0.5).toFixed(1)} dB ({Math.round(((controls['Analog Gain']?.value ?? 0) / 31) * 100)}%)
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 mb-3 leading-normal">
                    Hardware-Gain der Class-D Endstufe (Register 0x54). Begrenzt die max. Ausgangsspannung passend zur Versorgungsspannung &amp; Lautsprecher.
                  </p>
                  <div className="flex justify-between items-center text-xs mb-1 font-mono">
                    <span className="text-slate-400">Aktive ALSA-Stufe:</span>
                    <span className="text-cyan-400 font-bold">
                      Stufe {controls['Analog Gain']?.value ?? 0} von 31 • Reg {31 - (controls['Analog Gain']?.value ?? 0)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="31"
                    value={controls['Analog Gain']?.value ?? 0}
                    onChange={(e) => updateControl('Analog Gain', parseInt(e.target.value, 10))}
                    className="w-full h-2.5 bg-slate-800 rounded-lg appearance-none cursor-pointer mb-2"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                    <span>0 (-15.5 dB / ~5.0V Peak • Leise)</span>
                    <span>16 (-7.5 dB / ~12.4V Peak)</span>
                    <span>31 (0 dB / 29.5V Peak • Laut)</span>
                  </div>
                </div>

                <div className="mt-4 p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-[11px] text-slate-300">
                  <div className="flex items-center space-x-1.5 text-cyan-400 font-semibold mb-1">
                    <Info className="w-3.5 h-3.5" />
                    <span>Tipp für besten Klang:</span>
                  </div>
                  Analog Gain auf Lautsprecher-Limit begrenzen und Digital Volume hoch halten minimiert Verzerrungen und Rauschen.
                </div>
              </div>
            </div>

            {/* ROW 3: 15-Band Parametric Equalizer & Visual Response Curve */}
            <section className="studio-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center space-x-3">
                  <Activity className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-base font-semibold text-white">15-Band Graphic Equalizer</h3>
                  <button
                    onClick={() => updateControl('Equalizer', controls['Equalizer']?.value ? 0 : 1)}
                    className={`text-xs px-2.5 py-1 rounded-full font-semibold transition border flex items-center space-x-1 ${
                      controls['Equalizer']?.value
                        ? 'bg-emerald-950 border-emerald-600 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span className={`led-indicator ${controls['Equalizer']?.value ? 'led-green' : 'bg-slate-500'}`} />
                    <span>{controls['Equalizer']?.value ? 'Aktiviert' : 'Bypass (Aus)'}</span>
                  </button>
                </div>

                {/* Preset Selector */}
                <div className="flex items-center space-x-1.5 overflow-x-auto pb-1">
                  <span className="text-xs text-slate-400 mr-1 flex items-center shrink-0">
                    <Sparkles className="w-3.5 h-3.5 mr-1 text-cyan-400" />
                    Profile:
                  </span>
                  {Object.keys(PRESETS).map((preset) => {
                    const isActive = activePreset === preset;
                    return (
                      <button
                        key={preset}
                        onClick={() => applyPreset(preset)}
                        className={`text-[11px] px-2.5 py-1 rounded transition whitespace-nowrap flex items-center space-x-1 border ${
                          isActive
                            ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200 font-semibold shadow-[0_0_12px_rgba(6,182,212,0.3)] ring-1 ring-cyan-500/50'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                      >
                        {isActive && <CheckCircle2 className="w-3 h-3 text-cyan-400 shrink-0" />}
                        <span>{preset}</span>
                      </button>
                    );
                  })}
                  {!activePreset && (
                    <span className="text-[10px] text-slate-400 italic px-2 py-0.5 rounded bg-slate-900 border border-slate-800 shrink-0">
                      Benutzerdefiniert
                    </span>
                  )}
                </div>
              </div>

              {/* Dynamic SVG Curve Display */}
              <div className="bg-slate-950 rounded-xl p-3 border border-slate-800 mb-6 relative overflow-hidden">
                <div className="absolute inset-0 flex flex-col justify-between p-3 pointer-events-none opacity-20">
                  <div className="border-b border-slate-500 w-full" />
                  <div className="border-b border-cyan-400 border-dashed w-full" />
                  <div className="border-b border-slate-500 w-full" />
                </div>
                <div className="flex justify-between text-[10px] text-slate-500 px-4 font-mono select-none">
                  <span>+15 dB</span>
                  <span className="text-cyan-500">0 dB (Flat)</span>
                  <span>-15 dB</span>
                </div>
                <svg viewBox="0 0 600 90" className="w-full h-24 stroke-cyan-400 fill-none">
                  {/* Fill gradient area under curve */}
                  <defs>
                    <linearGradient id="eqGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>
                  <path d={`${pathD} L 580 90 L 30 90 Z`} fill="url(#eqGrad)" stroke="none" />
                  <path d={pathD} strokeWidth="2.5" strokeLinecap="round" />
                  {curvePoints.map((pt, idx) => (
                    <circle key={idx} cx={pt.x} cy={pt.y} r="3" fill="#38bdf8" />
                  ))}
                </svg>
              </div>

              {/* 15 Vertical Sliders */}
              <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-15 gap-2 text-center">
                {EQ_FREQUENCIES.map((band) => {
                  const val = controls[band.name]?.value ?? 0;
                  return (
                    <div key={band.name} className="flex flex-col items-center bg-slate-900/40 p-2 rounded-lg border border-slate-800/60">
                      <span className="text-[11px] font-mono font-bold text-cyan-400 mb-2">
                        {val > 0 ? `+${val}` : val}
                      </span>
                      <input
                        type="range"
                        min="-15"
                        max="15"
                        value={val}
                        onChange={(e) => updateControl(band.name, parseInt(e.target.value, 10))}
                        className="vertical-slider"
                      />
                      <span className="text-[10px] font-mono text-slate-300 mt-2 font-semibold">
                        {band.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* ROW 4: Hardware Fault Monitoring Dashboard */}
            <section className="studio-card p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center space-x-2">
                  <ShieldAlert className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-base font-semibold text-white">Hardware Schutz &amp; Fehlerüberwachung</h3>
                </div>
                {status?.is_mock && (
                  <button
                    onClick={() => toggleSimulateFault('Fault Left Channel OC')}
                    className="text-xs bg-amber-950/70 hover:bg-amber-900 border border-amber-700 text-amber-300 px-2.5 py-1 rounded transition"
                  >
                    Simuliere Fehler (Test)
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {Object.keys(controls)
                  .filter((k) => k.startsWith('Fault'))
                  .map((faultName) => {
                    const val = controls[faultName]?.value;
                    const isFault = val === 1 || val === '1' || val === true || val === 'on';
                    const cleanName = faultName.replace('Fault ', '');
                    return (
                      <div
                        key={faultName}
                        onClick={() => status?.is_mock && toggleSimulateFault(faultName)}
                        className={`p-2.5 rounded-lg border text-xs flex items-center space-x-2.5 transition ${
                          status?.is_mock ? 'cursor-pointer' : ''
                        } ${
                          isFault
                            ? 'bg-red-950/50 border-red-700 text-red-200'
                            : 'bg-slate-900/60 border-slate-800 text-slate-300'
                        }`}
                      >
                        <span className={`led-indicator ${isFault ? 'led-red' : 'led-green'}`} />
                        <span className="truncate" title={faultName}>{cleanName}</span>
                      </div>
                    );
                  })}
              </div>
            </section>
          </>
        ) : (
          /* ========================================================================= */
          /* EXPERT MODE: Raw ALSA Controls Matrix */
          /* ========================================================================= */
          <div className="space-y-6">
            {/* Mixer Matrix */}
            <section className="studio-card p-5">
              <h3 className="text-base font-semibold text-white mb-4 flex items-center space-x-2">
                <Layers className="w-5 h-5 text-cyan-400" />
                <span>Audio Routing Matrix &amp; Mixer</span>
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                <div className="space-y-4">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-300">Mixer Mode Preset:</span>
                    <select
                      value={controls['Mixer Mode']?.value ?? 0}
                      onChange={(e) => updateControl('Mixer Mode', parseInt(e.target.value, 10))}
                      className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded px-2.5 py-1.5"
                    >
                      <option value={0}>0: Stereo (L→L, R→R)</option>
                      <option value={1}>1: Mono (L+R -6dB Sum)</option>
                      <option value={2}>2: Left Only</option>
                      <option value={3}>3: Right Only</option>
                    </select>
                  </div>

                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-300">Crossover Cutoff Frequenz:</span>
                    <select
                      value={controls['Crossover Frequency']?.value ?? 'OFF'}
                      onChange={(e) => updateControl('Crossover Frequency', e.target.value)}
                      className="bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded px-2.5 py-1.5 font-mono"
                    >
                      {['OFF', '60Hz', '70Hz', '80Hz', '90Hz', '100Hz', '110Hz', '120Hz', '130Hz', '140Hz', '150Hz'].map((cf) => (
                        <option key={cf} value={cf}>{cf}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 2x2 Matrix Sliders */}
                <div className="grid grid-cols-2 gap-3 bg-slate-900/60 p-3 rounded-xl border border-slate-800">
                  {['Mixer L2L Gain', 'Mixer R2L Gain', 'Mixer L2R Gain', 'Mixer R2R Gain'].map((m) => (
                    <div key={m} className="p-2 bg-slate-800/50 rounded border border-slate-700/60 text-xs">
                      <div className="flex justify-between mb-1">
                        <span className="font-mono text-slate-300">{m.replace('Mixer ', '')}</span>
                        <span className="font-mono text-cyan-400">{controls[m]?.value ?? 0} dB</span>
                      </div>
                      <input
                        type="range"
                        min="-110"
                        max="0"
                        value={controls[m]?.value ?? 0}
                        onChange={(e) => updateControl(m, parseInt(e.target.value, 10))}
                        className="w-full h-1 bg-slate-700 rounded appearance-none cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Complete Raw Controls Table */}
            <section className="studio-card p-5">
              <h3 className="text-base font-semibold text-white mb-4">Alle ALSA KControls (Kernel Interface)</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="p-2.5">ALSA Control Name</th>
                      <th className="p-2.5">Typ</th>
                      <th className="p-2.5">Min / Max</th>
                      <th className="p-2.5">Wert</th>
                      <th className="p-2.5">Aktion / Input</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {Object.entries(controls).map(([name, meta]) => (
                      <tr key={name} className="hover:bg-slate-900/40">
                        <td className="p-2.5 font-mono text-cyan-300">{name}</td>
                        <td className="p-2.5 text-slate-400">{meta.type || 'integer'}</td>
                        <td className="p-2.5 font-mono text-slate-500">
                          {meta.min !== undefined ? `${meta.min} .. ${meta.max}` : '-'}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-white">
                          {String(meta.value)}
                        </td>
                        <td className="p-2.5">
                          {meta.readonly ? (
                            <span className="text-[11px] text-slate-500 italic">Read-only</span>
                          ) : meta.type === 'boolean' ? (
                            <input
                              type="checkbox"
                              checked={!!meta.value}
                              onChange={(e) => updateControl(name, e.target.checked ? 1 : 0)}
                              className="rounded bg-slate-800 border-slate-700 text-cyan-500"
                            />
                          ) : meta.type === 'integer' ? (
                            <input
                              type="number"
                              min={meta.min}
                              max={meta.max}
                              value={meta.value}
                              onChange={(e) => updateControl(name, parseInt(e.target.value, 10) || 0)}
                              className="w-24 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-right font-mono text-white"
                            />
                          ) : (
                            <span className="text-slate-400 font-mono">{String(meta.value)}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 bg-slate-900/40 py-4 px-4 text-center text-xs text-slate-500">
        TAS58xx Linux ALSA SoC Codec Web Controller | Zero External Backend Deps (Go + React)
      </footer>
    </div>
  );
}
