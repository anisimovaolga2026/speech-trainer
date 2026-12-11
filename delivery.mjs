// Finds long pauses in speech: live from the microphone during a rehearsal or a timed slide,
// and afterwards in a saved slide recording.
// Everything happens in the browser: the sound is measured, never sent anywhere.
export const LONG_PAUSE = 3;
const FRAME = 0.1;

// Takes one loudness value every 100 ms and keeps track of speech and silence.
// The background noise level adapts quickly downwards and slowly upwards, so a quiet room
// and a noisy one both work. A silence at the very end is the end of the talk, not a pause.
function makeDetector() {
  let noise = 0.01, loudFrames = 0, silenceFrom = null, heard = false, speech = 0;
  const pauses = [];
  return {
    push(level, t) {
      noise = level < noise ? noise * 0.9 + level * 0.1 : noise * 0.999 + level * 0.001;
      const loud = level > Math.max(noise * 2.5, 0.004);
      loudFrames = loud ? loudFrames + 1 : 0;
      if (loudFrames >= 2) {
        speech += FRAME;
        if (heard && silenceFrom != null && t - silenceFrom >= LONG_PAUSE)
          pauses.push({at: Math.round(silenceFrom * 10) / 10, seconds: Math.round((t - silenceFrom) * 10) / 10});
        silenceFrom = null;
        heard = true;
      } else if (!loud && silenceFrom == null) silenceFrom = t;
    },
    // A pause of the rehearsal timer is not a pause in speech.
    interrupt() { silenceFrom = null; loudFrames = 0; },
    result: () => ({pauses: pauses.slice(0, 200), speech: Math.round(speech)}),
  };
}
const rms = (data, from, to) => { let sum = 0; for (let i = from; i < to; i++) sum += data[i] * data[i]; return Math.sqrt(sum / (to - from)); };
const AudioCtx = () => new (globalThis.AudioContext || globalThis.webkitAudioContext)();

// clock() gives the current time in seconds; running() says whether the timer is going.
export function createPauseMonitor({clock, running}) {
  let stream = null, ctx = null, timer = null, detector = makeDetector();
  return {
    active: () => !!ctx,
    async start() {
      if (ctx) return true;
      detector = makeDetector();
      stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
      ctx = AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      timer = setInterval(() => {
        if (!running()) return detector.interrupt();
        analyser.getFloatTimeDomainData(buffer);
        detector.push(rms(buffer, 0, buffer.length), clock());
      }, FRAME * 1000);
      return true;
    },
    stop() {
      clearInterval(timer); timer = null;
      stream?.getTracks().forEach(track => track.stop()); stream = null;
      ctx?.close().catch(() => {}); ctx = null;
      const result = detector.result();
      detector = makeDetector();
      return result;
    },
  };
}

// Long pauses in a saved recording (an audio Blob).
export async function pausesInRecording(blob) {
  const ctx = AudioCtx();
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const data = audio.getChannelData(0), step = Math.round(audio.sampleRate * FRAME), detector = makeDetector();
    for (let i = 0, f = 0; i + step <= data.length; i += step, f++) detector.push(rms(data, i, i + step), f * FRAME);
    return detector.result();
  } finally { ctx.close().catch(() => {}); }
}
