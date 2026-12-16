// =========================================================================
// audio.js: procedural web audio api retro sound effects synthesizer
// =========================================================================

let soundEnabled = true;
let audioCtx = null;

// lazily creates or resumes the browser audiocontext after user interaction
function getAudioCtx() {
  if (!soundEnabled) return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

// synthesizes a short oscillator tone at a given frequency, waveform, volume, and delay
function playTone(freq, duration, type = "square", volume = 0.08, delay = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  gain.gain.setValueAtTime(volume, ctx.currentTime + delay);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration);
}

// collection of multi-note sound cues for ui clicks, hits, status ailments, heals, boosts, and kos
const SFX = {
  click() { playTone(520, 0.06, "triangle", 0.06); },
  hitNormal() {
    playTone(180, 0.09, "sawtooth", 0.09, 0);
    playTone(110, 0.12, "square", 0.08, 0.05);
  },
  hitSuper() {
    playTone(340, 0.08, "square", 0.09, 0);
    playTone(480, 0.08, "square", 0.09, 0.06);
    playTone(680, 0.16, "sawtooth", 0.1, 0.12);
  },
  hitResist() {
    playTone(140, 0.12, "triangle", 0.07, 0);
    playTone(95, 0.14, "triangle", 0.06, 0.07);
  },
  status() {
    playTone(290, 0.08, "sawtooth", 0.07, 0);
    playTone(240, 0.12, "sawtooth", 0.07, 0.07);
  },
  heal() {
    playTone(440, 0.09, "sine", 0.08, 0);
    playTone(554, 0.09, "sine", 0.08, 0.08);
    playTone(659, 0.18, "sine", 0.09, 0.16);
  },
  boost() {
    playTone(330, 0.07, "triangle", 0.08, 0);
    playTone(440, 0.07, "triangle", 0.08, 0.06);
    playTone(587, 0.14, "triangle", 0.09, 0.12);
  },
  faint() {
    playTone(300, 0.12, "sawtooth", 0.08, 0);
    playTone(220, 0.14, "sawtooth", 0.08, 0.1);
    playTone(130, 0.25, "sawtooth", 0.07, 0.22);
  },
  victory() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => playTone(n, i === 3 ? 0.35 : 0.11, "square", 0.07, i * 0.11));
  }
};

// flips sfx state and updates the top-bar button indicator
function toggleSound() {
  soundEnabled = !soundEnabled;
  const icon = document.getElementById("sound-icon");
  icon.textContent = soundEnabled ? "ON" : "OFF";
  icon.className = soundEnabled
    ? "text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300"
    : "text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-800 text-slate-400";
  if (soundEnabled) SFX.click();
}
