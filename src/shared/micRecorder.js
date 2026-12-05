'use strict';
// Records an open mic stream into a 16 kHz mono WAV file for voice messages, which whisper on the Mac reads
// (main/voice.js). Used by the phone app (phone/recorder.js) and the window (renderer/dictation.js).
// Web Audio, not MediaRecorder: the iPhone's MediaRecorder gave pure silence, and the Mac cannot read the
// webm a computer's browser would make.

const MicRecorder = (() => {
  const TARGET_RATE = 16000; // what whisper reads, and a third of what mics give: less to send
  const BUFFER_SIZE = 4096;

  // Starts recording `stream`; onLevel(0..1) gets the loudest sample of each buffer, for a level bar. Answers a
  // handle: finish() → the WAV as a Blob (and closes the audio), cancel(), loudest(), and info() for reports.
  function record(stream, onLevel) {
    const context = audioContextFor(stream);
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(BUFFER_SIZE, 1, 1);
    const silent = context.createGain();
    silent.gain.value = 0; // the processor runs only while connected to an output; this one is not heard
    const taken = { chunks: [], loudest: 0, buffers: 0, contextAtStart: context.state };
    processor.onaudioprocess = (event) => takeBuffer(taken, event.inputBuffer.getChannelData(0), onLevel);
    source.connect(processor);
    processor.connect(silent);
    silent.connect(context.destination);
    context.resume();
    const close = () => {
      source.disconnect();
      processor.disconnect();
      context.close();
    };
    return {
      finish: () => finish(taken, context, close),
      cancel: close,
      loudest: () => taken.loudest,
      info: () => ({ contextAtStart: taken.contextAtStart, contextNow: context.state, sampleRate: context.sampleRate, buffers: taken.buffers }),
    };
  }

  // Made after the mic is open, at the mic's own rate when it tells it. Made before, on an iPhone with CarPlay,
  // it ran at 48 kHz while the car's mic ran slower, and "ses deneme bir iki üç" came out garbled.
  function audioContextFor(stream) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const track = stream.getAudioTracks()[0];
    const micRate = track && track.getSettings ? track.getSettings().sampleRate : null;
    if (micRate) {
      try {
        return new AudioContextClass({ sampleRate: micRate });
      } catch {}
    }
    return new AudioContextClass();
  }

  function takeBuffer(taken, samples, onLevel) {
    taken.buffers++;
    taken.chunks.push(new Float32Array(samples)); // copied: the browser fills the same buffer again
    let level = 0;
    for (const sample of samples) level = Math.max(level, Math.abs(sample));
    taken.loudest = Math.max(taken.loudest, level);
    if (onLevel) onLevel(level);
  }

  function finish(taken, context, close) {
    const rate = context.sampleRate;
    close();
    if (!taken.chunks.length) return null;
    return wavFile(downsample(joinChunks(taken.chunks), rate, TARGET_RATE), TARGET_RATE);
  }

  // ---------------------------------------------------------------- the WAV file

  function joinChunks(chunks) {
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    return samples;
  }

  // Each new sample is the average of the old ones it covers, which also keeps out the hiss that plain skipping
  // would fold in. Works for 48 and 44.1 kHz alike.
  function downsample(samples, fromRate, toRate) {
    if (fromRate <= toRate) return samples;
    const ratio = fromRate / toRate;
    const result = new Float32Array(Math.floor(samples.length / ratio));
    for (let index = 0; index < result.length; index++) {
      const first = Math.floor(index * ratio);
      const last = Math.min(samples.length, Math.floor((index + 1) * ratio));
      let sum = 0;
      for (let position = first; position < last; position++) sum += samples[position];
      result[index] = sum / Math.max(1, last - first);
    }
    return result;
  }

  // 16-bit mono PCM behind the 44-byte WAV header.
  function wavFile(samples, sampleRate) {
    const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const text = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true); // the size of this format part
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // bytes per second
    view.setUint16(32, 2, true); // bytes per sample
    view.setUint16(34, 16, true); // bits per sample
    text(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
    return new Blob([view.buffer], { type: 'audio/wav' });
  }

  // The recording as base64, the way calls carry it (main.js transcribe).
  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); // drops "data:audio/wav;base64,"
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  return { record, toBase64, downsample };
})();

if (typeof module !== 'undefined') module.exports = MicRecorder;
