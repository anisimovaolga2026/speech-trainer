// Listens to the microphone during a full rehearsal and finds long pauses.
// Everything happens in the browser: the sound is measured, never recorded or sent anywhere.
// clock() gives the rehearsal time in seconds; running() says whether the rehearsal timer is going.
export const LONG_PAUSE = 3;

export function createPauseMonitor({clock, running}) {
  let stream = null, ctx = null, timer = null, state = null;

  function reset() {
    state = {pauses: [], speech: 0, noise: 0.01, silenceFrom: null, heard: false, loudFrames: 0};
  }
  reset();

  // One step every 100 ms: is there a voice right now, and how long has it been quiet?
  function step(analyser, buffer) {
    if (!running()) { state.silenceFrom = null; state.loudFrames = 0; return; }
    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (const v of buffer) sum += v * v;
    const level = Math.sqrt(sum / buffer.length);
    // The background noise level adapts quickly downwards and slowly upwards.
    state.noise = level < state.noise ? state.noise * 0.9 + level * 0.1 : state.noise * 0.999 + level * 0.001;
    const loud = level > Math.max(state.noise * 2.5, 0.004);
    state.loudFrames = loud ? state.loudFrames + 1 : 0;
    const t = clock();
    if (state.loudFrames >= 2) {
      state.speech += 0.1;
      if (state.heard && state.silenceFrom != null && t - state.silenceFrom >= LONG_PAUSE)
        state.pauses.push({at: Math.round(state.silenceFrom * 10) / 10, seconds: Math.round((t - state.silenceFrom) * 10) / 10});
      state.silenceFrom = null;
      state.heard = true;
    } else if (!loud && state.silenceFrom == null) state.silenceFrom = t;
  }

  return {
    active: () => !!ctx,
    async start() {
      if (ctx) return true;
      reset();
      stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
      ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      timer = setInterval(() => step(analyser, buffer), 100);
      return true;
    },
    // Stops listening and returns what was found. A silence at the very end is the end of the talk, not a pause.
    stop() {
      clearInterval(timer); timer = null;
      stream?.getTracks().forEach(track => track.stop()); stream = null;
      ctx?.close().catch(() => {}); ctx = null;
      const result = {pauses: state.pauses.slice(0, 200), speech: Math.round(state.speech)};
      reset();
      return result;
    },
  };
}
