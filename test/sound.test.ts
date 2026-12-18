// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bedLevel,
  createSoundPlayer,
  REVEAL_SOUND_URL,
  SPIN_SOUND_URL,
  volumeToGain,
} from '../src/sound';

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
  setTargetAtTime = vi.fn((v: number) => {
    this.value = v;
  });
}

class FakeNode {
  gain = new FakeParam();
  frequency = new FakeParam();
  detune = new FakeParam();
  Q = new FakeParam();
  type = '';
  loop = false;
  buffer: unknown = null;
  playbackRate = new FakeParam();
  connect = vi.fn((next: FakeNode) => next);
  start = vi.fn();
  stop = vi.fn();
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  currentTime = 0;
  sampleRate = 8000;
  state: 'running' | 'suspended' = 'suspended';
  destination = new FakeNode();
  oscillators: FakeNode[] = [];
  sources: FakeNode[] = [];
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  gains: FakeNode[] = [];
  createGain = () => {
    const node = new FakeNode();
    this.gains.push(node);
    return node;
  };
  createBiquadFilter = () => new FakeNode();
  createOscillator = () => {
    const node = new FakeNode();
    this.oscillators.push(node);
    return node;
  };
  createBufferSource = () => {
    const node = new FakeNode();
    this.sources.push(node);
    return node;
  };
  createBuffer = (_channels: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
  decodeAudioData = vi.fn(async (data: ArrayBuffer) => ({ decoded: data.byteLength }));
}

afterEach(() => {
  FakeAudioContext.instances = [];
  vi.unstubAllGlobals();
});

describe('volumeToGain', () => {
  it('usa una curva perceptual y recorta fuera de rango', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(100)).toBe(1);
    expect(volumeToGain(50)).toBeCloseTo(0.25);
    expect(volumeToGain(-10)).toBe(0);
    expect(volumeToGain(250)).toBe(1);
  });
});

function stubFetch(ok = true) {
  const fetchMock = vi.fn(async (url: string) => ({
    ok,
    status: ok ? 200 : 404,
    arrayBuffer: async () => new ArrayBuffer(url === SPIN_SOUND_URL ? 32 : 16),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function readyPlayer(volume = 60) {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const fetchMock = stubFetch();
  const player = createSoundPlayer(volume);
  player.preload();
  await flush();
  return { player, fetchMock, ctx: FakeAudioContext.instances[0] };
}

describe('bedLevel', () => {
  it('entra con fundido, se mantiene y se apaga en el último tramo del giro', () => {
    expect(bedLevel(0, 1)).toBe(0);
    expect(bedLevel(0.3, 1)).toBeCloseTo(0.425);
    expect(bedLevel(2, 0.9 ** 3)).toBeCloseTo(0.85);
    // Falta el 15 % del giro: va por la mitad del fundido de salida.
    expect(bedLevel(4, 0.15 ** 3)).toBeCloseTo(0.425);
    expect(bedLevel(5, 0)).toBe(0);
  });
});

describe('createSoundPlayer', () => {
  it('sin Web Audio no falla', () => {
    vi.stubGlobal('AudioContext', undefined);
    const player = createSoundPlayer(60);
    expect(() => {
      player.preload();
      player.unlock();
      player.spinSpeed(1);
      player.reveal();
      player.preview();
    }).not.toThrow();
  });

  it('preload descarga los dos sonidos fijos', async () => {
    const { fetchMock, ctx } = await readyPlayer();
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual(
      [REVEAL_SOUND_URL, SPIN_SOUND_URL].sort(),
    );
    expect(ctx.decodeAudioData).toHaveBeenCalledTimes(2);
  });

  it('el fondo suena en bucle con fundido de entrada y se detiene al parar', async () => {
    const { player, ctx } = await readyPlayer();
    player.spinSpeed(1);
    expect(ctx.sources).toHaveLength(1);
    const bed = ctx.sources[0];
    expect(bed.loop).toBe(true);
    expect(bed.buffer).toEqual({ decoded: 32 });
    expect(bed.start).toHaveBeenCalledWith(0);

    const bedGain = ctx.gains.at(-1)!;
    expect(bedGain.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.0001, 0, 0.04);
    ctx.currentTime = 1;
    player.spinSpeed(0.8);
    expect(bedGain.gain.value).toBeCloseTo(0.85);
    expect(ctx.sources).toHaveLength(1);

    player.spinSpeed(0);
    expect(bed.stop).toHaveBeenCalledWith(1.8);
  });

  it('el ganador suena una vez con su archivo', async () => {
    const { player, ctx } = await readyPlayer();
    player.reveal();
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.sources[0].buffer).toEqual({ decoded: 16 });
    expect(ctx.sources[0].loop).toBe(false);
  });

  it('con volumen 0 no suena', async () => {
    const { player, ctx } = await readyPlayer(0);
    player.spinSpeed(1);
    player.reveal();
    expect(ctx.sources).toHaveLength(0);
  });

  it('setVolume ajusta la ganancia maestra con la curva perceptual', async () => {
    const { player, ctx } = await readyPlayer();
    player.setVolume(50);
    expect(ctx.gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(0.25, 0, 0.02);
  });

  it('si un archivo no carga, ese momento queda en silencio', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    stubFetch(false);
    const player = createSoundPlayer(60);
    player.preload();
    await flush();
    player.spinSpeed(1);
    player.reveal();
    expect(FakeAudioContext.instances[0].sources).toHaveLength(0);
  });

  it('preview programa el fondo y luego el ganador', async () => {
    const { player, ctx } = await readyPlayer();
    player.preview();
    expect(ctx.sources).toHaveLength(2);
    const [bed, reveal] = ctx.sources;
    expect(bed.loop).toBe(true);
    expect(bed.stop).toHaveBeenCalled();
    expect(reveal.start.mock.calls[0][0]).toBeCloseTo(4.05);
  });
});
