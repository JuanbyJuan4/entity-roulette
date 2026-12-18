/**
 * Sonidos de la ruleta, fijos e incluidos en la app (public/sounds):
 * - giro.wav: suena todo el giro; entra con un fundido y se apaga al frenar.
 * - ganador.wav: suena una vez al revelar al ganador.
 */

export const SPIN_SOUND_URL = '/sounds/giro.wav';
export const REVEAL_SOUND_URL = '/sounds/ganador.wav';

/** Duración del giro de muestra del botón «Probar». */
const PREVIEW_SECONDS = 4;

/** Volumen del fondo del giro y duración de sus fundidos. */
const BED_LEVEL = 0.85;
const BED_FADE_IN_S = 0.6;
/** Parte final del giro (0–1) en la que el fondo se va apagando. */
const BED_FADE_OUT = 0.3;

/** Volumen 0–100 a ganancia, con curva perceptual (0 = silencio). */
export function volumeToGain(volume: number): number {
  const v = Math.max(0, Math.min(100, volume)) / 100;
  return v * v;
}

/**
 * Nivel del fondo del giro: entra con un fundido y se apaga durante el último
 * tramo. `speed` es (1 − progreso)³, así que su raíz cúbica es lo que falta.
 */
export function bedLevel(elapsed: number, speed: number): number {
  const fadeIn = Math.min(1, Math.max(0, elapsed / BED_FADE_IN_S));
  const remaining = Math.cbrt(Math.max(0, speed));
  const fadeOut = Math.min(1, remaining / BED_FADE_OUT);
  return BED_LEVEL * fadeIn * fadeOut;
}

export interface SoundPlayer {
  setVolume(volume: number): void;
  /** Llamar desde un gesto del usuario o al empezar un giro para reanudar el audio. */
  unlock(): void;
  /** Prepara el audio y descarga los sonidos antes del primer giro. */
  preload(): void;
  /** Velocidad del giro en cada fotograma (1 = arranque, 0 = parado). */
  spinSpeed(speed: number): void;
  reveal(): void;
  /** Un giro de muestra: el fondo con sus fundidos y el sonido del ganador. */
  preview(): void;
}

interface Audio {
  ctx: AudioContext;
  master: GainNode;
}

interface Bed {
  set(speed: number, when: number): void;
  stop(when: number): void;
}

type Slot = 'spin' | 'reveal';
const URLS: Record<Slot, string> = { spin: SPIN_SOUND_URL, reveal: REVEAL_SOUND_URL };

type AudioContextCtor = new () => AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function startBed(a: Audio, buffer: AudioBuffer): Bed {
  const src = a.ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const gain = a.ctx.createGain();
  gain.gain.value = 0.0001;
  src.connect(gain).connect(a.master);
  let startedAt: number | null = null;
  return {
    set(speed, when) {
      if (startedAt === null) {
        startedAt = when;
        src.start(when);
      }
      gain.gain.setTargetAtTime(Math.max(0.0001, bedLevel(when - startedAt, speed)), when, 0.04);
    },
    stop(when) {
      gain.gain.setTargetAtTime(0.0001, when, 0.12);
      // Un nodo que nunca arrancó no se puede detener.
      if (startedAt !== null) src.stop(Math.max(when, startedAt) + 0.8);
    },
  };
}

function playOnce(a: Audio, buffer: AudioBuffer, when: number): void {
  const src = a.ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(a.master);
  src.start(when);
}

export function createSoundPlayer(initialVolume: number): SoundPlayer {
  let audio: Audio | null = null;
  let volume = initialVolume;
  let bed: Bed | null = null;
  const buffers: Partial<Record<Slot, AudioBuffer>> = {};

  /** Descarga y decodifica los sonidos; si alguno falla, ese momento queda en silencio. */
  function load(a: Audio): void {
    for (const slot of Object.keys(URLS) as Slot[]) {
      void fetch(URLS[slot])
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => a.ctx.decodeAudioData(data))
        .then((buffer) => {
          buffers[slot] = buffer;
        })
        .catch(() => {
          // Sin el archivo, ese momento no suena.
        });
    }
  }

  function ensure(): Audio | null {
    if (audio) return audio;
    const Ctor = audioContextCtor();
    if (!Ctor) return null;
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
    const master = ctx.createGain();
    master.gain.value = volumeToGain(volume);
    master.connect(ctx.destination);
    audio = { ctx, master };
    load(audio);
    return audio;
  }

  function ready(): Audio | null {
    if (volume <= 0) return null;
    const a = ensure();
    if (!a) return null;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    return a;
  }

  function stopBed(): void {
    if (bed && audio) bed.stop(audio.ctx.currentTime);
    bed = null;
  }

  return {
    setVolume(next: number): void {
      volume = next;
      if (audio) {
        audio.master.gain.setTargetAtTime(volumeToGain(next), audio.ctx.currentTime, 0.02);
      }
      if (next <= 0) stopBed();
    },

    preload(): void {
      ensure();
    },

    unlock(): void {
      const a = ensure();
      if (a && a.ctx.state === 'suspended') void a.ctx.resume();
    },

    spinSpeed(speed: number): void {
      if (speed <= 0) {
        stopBed();
        return;
      }
      const a = ready();
      if (!a) return;
      if (!bed) {
        if (!buffers.spin) return;
        bed = startBed(a, buffers.spin);
      }
      bed.set(speed, a.ctx.currentTime);
    },

    reveal(): void {
      const a = ready();
      if (!a || !buffers.reveal) return;
      playOnce(a, buffers.reveal, a.ctx.currentTime);
    },

    preview(): void {
      const a = ready();
      if (!a) return;
      const t0 = a.ctx.currentTime + 0.05;
      if (buffers.spin) {
        const b = startBed(a, buffers.spin);
        for (let i = 0; i <= 60; i += 1) {
          const p = i / 60;
          b.set((1 - p) ** 3, t0 + p * PREVIEW_SECONDS);
        }
        b.stop(t0 + PREVIEW_SECONDS);
      }
      if (buffers.reveal) playOnce(a, buffers.reveal, t0 + PREVIEW_SECONDS);
    },
  };
}
