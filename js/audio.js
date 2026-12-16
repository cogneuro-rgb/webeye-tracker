// Audio cues: short beeps (Web Audio) and spoken instructions (speech synthesis), both optional and best-effort.
let ac = null;
export function unlockAudio() {
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch { ac = null; }
}
export function beep(freq = 880, dur = 0.09, vol = 0.18) {
  try {
    unlockAudio(); if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  } catch { /* no audio */ }
}
export function say(text, { voice = true, freq = 660 } = {}) {
  if (voice && window.speechSynthesis) {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05; u.lang = 'en-GB';
      speechSynthesis.speak(u);
      return;
    } catch { /* fall through */ }
  }
  beep(freq, 0.15);
}
