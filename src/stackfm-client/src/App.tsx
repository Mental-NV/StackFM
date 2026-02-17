import { useEffect, useMemo, useRef, useState } from 'react';

type Vibe = {
  vibeKey: string;
  displayName: string;
  trackCount: number;
  coverUrl?: string;
};

type Track = {
  id: string;
  title: string;
  streamUrl: string;
};

type SequenceState = {
  seedBase: string;
  round: number;
  bag: Track[];
  index: number;
  lastPlayedId: string | null;
};

const LAST_VIBE_STORAGE_KEY = 'stackfm:last-vibe';
const VOLUME_STORAGE_KEY = 'stackfm:volume';
const DEFAULT_VOLUME = 0.75;

const hashStringFnv1a = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

const mulberry32 = (seed: number): (() => number) => {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const deterministicShuffle = (tracks: Track[], seed: number): Track[] => {
  const result = [...tracks];
  const random = mulberry32(seed);

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
};

const createShuffleBag = (
  tracks: Track[],
  seedBase: string,
  round: number,
  lastPlayedId: string | null
): Track[] => {
  if (tracks.length === 0) {
    return [];
  }

  const bagSeed = hashStringFnv1a(`${seedBase}|round:${round}`);
  const bag = deterministicShuffle(tracks, bagSeed);

  if (tracks.length > 1 && lastPlayedId && bag[0].id === lastPlayedId) {
    const replacementIndex = bag.findIndex((track) => track.id !== lastPlayedId);
    if (replacementIndex > 0) {
      [bag[0], bag[replacementIndex]] = [bag[replacementIndex], bag[0]];
    }
  }

  return bag;
};

const buildSeedBase = (vibeKey: string, tracks: Track[]): string => {
  const stableIds = [...tracks].map((track) => track.id).sort((a, b) => a.localeCompare(b));
  return `${vibeKey}|${stableIds.join('|')}`;
};

const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }

  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const getStoredVolume = (): number => {
  const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
  if (!raw) {
    return DEFAULT_VOLUME;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_VOLUME;
  }

  return Math.min(1, Math.max(0, parsed));
};

function App() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const prefetchRef = useRef<HTMLAudioElement | null>(null);
  const sequenceRef = useRef<SequenceState | null>(null);
  const tracksRef = useRef<Track[]>([]);

  const [vibes, setVibes] = useState<Vibe[]>([]);
  const [vibesLoading, setVibesLoading] = useState(true);
  const [vibesError, setVibesError] = useState<string | null>(null);

  const [selectedVibe, setSelectedVibe] = useState<Vibe | null>(null);
  const [tracksLoading, setTracksLoading] = useState(false);

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const [volume, setVolume] = useState<number>(() => getStoredVolume());
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [lastVibeKey, setLastVibeKey] = useState<string | null>(() => {
    return localStorage.getItem(LAST_VIBE_STORAGE_KEY);
  });

  const lastVibe = useMemo(() => {
    if (!lastVibeKey) {
      return null;
    }

    return vibes.find((vibe) => vibe.vibeKey === lastVibeKey) ?? null;
  }, [lastVibeKey, vibes]);

  useEffect(() => {
    const loadVibes = async () => {
      setVibesLoading(true);
      setVibesError(null);

      try {
        const response = await fetch('/api/vibes');
        if (!response.ok) {
          throw new Error(`Request failed: ${response.status}`);
        }

        const data = (await response.json()) as Vibe[];
        setVibes(data);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        setVibesError(`Unable to load vibes: ${message}`);
      } finally {
        setVibesLoading(false);
      }
    };

    void loadVibes();
  }, []);

  useEffect(() => {
    if (!prefetchRef.current) {
      prefetchRef.current = new Audio();
      prefetchRef.current.preload = 'auto';
      prefetchRef.current.volume = 0;
      prefetchRef.current.muted = true;
    }
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    audio.volume = volume;
    localStorage.setItem(VOLUME_STORAGE_KEY, volume.toString());
  }, [volume]);

  const getNextTrack = (): Track | null => {
    const sequence = sequenceRef.current;
    if (!sequence || sequence.bag.length === 0) {
      return null;
    }

    if (sequence.index + 1 < sequence.bag.length) {
      return sequence.bag[sequence.index + 1] ?? null;
    }

    const tracks = tracksRef.current;
    if (tracks.length === 0) {
      return null;
    }

    const lastPlayed = sequence.bag[sequence.index]?.id ?? sequence.lastPlayedId;
    const nextBag = createShuffleBag(tracks, sequence.seedBase, sequence.round + 1, lastPlayed ?? null);
    return nextBag[0] ?? null;
  };

  const prefetchNextTrack = () => {
    const nextTrack = getNextTrack();
    if (!nextTrack || !prefetchRef.current) {
      return;
    }

    prefetchRef.current.src = nextTrack.streamUrl;
  };

  const moveToNextTrack = () => {
    const sequence = sequenceRef.current;
    if (!sequence || sequence.bag.length === 0) {
      return;
    }

    const allTracks = tracksRef.current;
    if (allTracks.length === 0) {
      return;
    }

    const justPlayedId = sequence.bag[sequence.index]?.id ?? sequence.lastPlayedId;

    if (sequence.index + 1 < sequence.bag.length) {
      sequence.index += 1;
    } else {
      sequence.round += 1;
      sequence.bag = createShuffleBag(allTracks, sequence.seedBase, sequence.round, justPlayedId ?? null);
      sequence.index = 0;
    }

    sequence.lastPlayedId = justPlayedId ?? null;

    const nextTrack = sequence.bag[sequence.index] ?? null;
    setCurrentTrack(nextTrack);
  };

  const initializeSequence = (vibeKey: string, tracks: Track[]) => {
    const seedBase = buildSeedBase(vibeKey, tracks);
    const initialBag = createShuffleBag(tracks, seedBase, 0, null);

    sequenceRef.current = {
      seedBase,
      round: 0,
      bag: initialBag,
      index: 0,
      lastPlayedId: null
    };

    setCurrentTrack(initialBag[0] ?? null);
  };

  const startVibe = async (vibe: Vibe) => {
    setSelectedVibe(vibe);
    setTracksLoading(true);
    setPlayerError(null);
    setCurrentTrack(null);
    setProgress(0);
    setDuration(0);

    try {
      const response = await fetch(`/api/vibes/${encodeURIComponent(vibe.vibeKey)}/tracks`);
      if (!response.ok) {
        throw new Error(`Request failed: ${response.status}`);
      }

      const tracks = (await response.json()) as Track[];
      tracksRef.current = tracks;

      if (tracks.length === 0) {
        sequenceRef.current = null;
        setCurrentTrack(null);
        setPlayerError(`No tracks found for ${vibe.displayName}.`);
      } else {
        initializeSequence(vibe.vibeKey, tracks);
        setIsPlaying(true);
      }

      localStorage.setItem(LAST_VIBE_STORAGE_KEY, vibe.vibeKey);
      setLastVibeKey(vibe.vibeKey);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      setPlayerError(`Unable to load tracks: ${message}`);
    } finally {
      setTracksLoading(false);
    }
  };

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) {
      return;
    }

    if (audio.paused) {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) {
      return;
    }

    audio.src = currentTrack.streamUrl;
    audio.load();

    const run = async () => {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    };

    void run();
    prefetchNextTrack();
  }, [currentTrack]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>StackFM</h1>
        <p>Focus radio for developers</p>
      </header>

      <main className="layout">
        <section className="panel">
          <div className="panel-title-row">
            <h2>Vibes</h2>
            {lastVibe ? (
              <button className="continue-button" onClick={() => void startVibe(lastVibe)}>
                Continue {lastVibe.displayName}
              </button>
            ) : null}
          </div>

          {vibesLoading ? <p className="muted">Loading vibes...</p> : null}
          {vibesError ? <p className="error">{vibesError}</p> : null}

          <div className="vibe-grid">
            {vibes.map((vibe) => (
              <button
                key={vibe.vibeKey}
                className={`vibe-card ${selectedVibe?.vibeKey === vibe.vibeKey ? 'active' : ''}`}
                onClick={() => void startVibe(vibe)}
              >
                {vibe.coverUrl ? (
                  <div className="cover-wrap">
                    <img src={vibe.coverUrl} alt={`${vibe.displayName} cover`} loading="lazy" />
                  </div>
                ) : (
                  <div className="cover-placeholder">No cover</div>
                )}
                <div className="vibe-card-copy">
                  <strong>{vibe.displayName}</strong>
                  <span>{vibe.trackCount} tracks</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="panel">
          <h2>Player</h2>
          {!selectedVibe ? <p className="muted">Select a vibe to start radio playback.</p> : null}
          {selectedVibe ? <p className="muted">Vibe: {selectedVibe.displayName}</p> : null}
          {tracksLoading ? <p className="muted">Loading tracks...</p> : null}

          {currentTrack ? (
            <>
              <div className="track-meta">
                <strong>{currentTrack.title}</strong>
              </div>

              <div className="transport-row">
                <button onClick={() => void togglePlayback()}>{isPlaying ? 'Pause' : 'Play'}</button>
                <button onClick={moveToNextTrack}>Next</button>
              </div>

              <div className="progress-row">
                <span>{formatDuration(progress)}</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.1}
                  value={Math.min(progress, duration || 0)}
                  onChange={(event) => {
                    const audio = audioRef.current;
                    if (!audio) {
                      return;
                    }

                    const nextTime = Number(event.target.value);
                    audio.currentTime = nextTime;
                    setProgress(nextTime);
                  }}
                />
                <span>{formatDuration(duration)}</span>
              </div>

              <div className="volume-row">
                <label htmlFor="volume">Volume</label>
                <input
                  id="volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(event) => setVolume(Number(event.target.value))}
                />
              </div>
            </>
          ) : null}

          {playerError ? <p className="error">{playerError}</p> : null}
        </section>
      </main>

      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={() => {
          const audio = audioRef.current;
          if (!audio) {
            return;
          }

          setProgress(audio.currentTime);
          if (Number.isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
        }}
        onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (!audio) {
            return;
          }

          if (Number.isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
        }}
        onEnded={moveToNextTrack}
        onError={() => {
          setPlayerError('Track playback failed, skipping to the next track.');
          moveToNextTrack();
        }}
      />
    </div>
  );
}

export default App;
