import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Radio, Volume2, VolumeX, Play, Square, RadioTower, Globe2 } from 'lucide-react';
import { CRISIS_RADIO_STATIONS, getStationForTheater } from '../services/crisisRadio.js';

const SIGNAL_BAR_HEIGHTS = [34, 52, 68, 42, 76, 58, 30, 64, 48, 72, 40, 66, 54, 78, 36, 60];
const SIGNAL_BARS = Array.from({ length: 32 }, (_, slot) => ({
    id: `signal-bar-${slot}`,
    height: SIGNAL_BAR_HEIGHTS[slot % SIGNAL_BAR_HEIGHTS.length],
}));

const REGION_FILTERS = [
    { id: 'all', label: 'ALL THEATERS' },
    { id: 'middleeast', label: 'MIDDLE EAST' },
    { id: 'thailand', label: 'THAILAND / MEKONG' },
    { id: 'indopacific', label: 'INDO-PACIFIC' },
];

/**
 * Crisis Radio Intelligence Tuner — Braun T1000CD Aesthetic
 * Real-time local broadcast audio monitoring in conflict flashpoints.
 */
const CrisisRadioPanel = ({ viewMode = 'middleeast' }) => {
    const [selectedStation, setSelectedStation] = useState(() => getStationForTheater(viewMode));
    const [regionFilter, setRegionFilter] = useState('all');
    const [isPlaying, setIsPlaying] = useState(false);
    const [usingBackup, setUsingBackup] = useState(false);
    const [isMuted, setIsMuted] = useState(() => {
        try {
            return localStorage.getItem('tech-monitor:radio-muted') === 'true';
        } catch {
            return false;
        }
    });
    const [volume, setVolume] = useState(() => {
        try {
            const saved = localStorage.getItem('tech-monitor:radio-volume');
            return saved ? Number(saved) : 0.7;
        } catch {
            return 0.7;
        }
    });
    const [streamError, setStreamError] = useState(false);
    const [stationTheater, setStationTheater] = useState(viewMode);
    const audioRef = useRef(null);

    // When the map theater changes, retune to that theater's default station
    // during render (React's recommended "adjust state when props change" path)
    // instead of setState inside an effect.
    if (stationTheater !== viewMode) {
        const defaultStation = getStationForTheater(viewMode);
        setStationTheater(viewMode);
        if (defaultStation) {
            setSelectedStation(defaultStation);
            setIsPlaying(false);
            setStreamError(false);
            setUsingBackup(false);
        }
    }

    useEffect(() => {
        if (!audioRef.current) return;
        audioRef.current.volume = isMuted ? 0 : volume;
    }, [volume, isMuted]);

    const handleVolumeChange = (newVol) => {
        setVolume(newVol);
        try {
            localStorage.setItem('tech-monitor:radio-volume', String(newVol));
        } catch {
            // Ignore quota / private-mode failures; volume still applies in-session.
        }
    };

    const handleToggleMute = () => {
        const next = !isMuted;
        setIsMuted(next);
        try {
            localStorage.setItem('tech-monitor:radio-muted', String(next));
        } catch {
            // Ignore quota / private-mode failures; mute still applies in-session.
        }
    };

    const handleTogglePlay = () => {
        if (!audioRef.current) return;
        if (isPlaying) {
            audioRef.current.pause();
            setIsPlaying(false);
        } else {
            setStreamError(false);
            audioRef.current.play()
                .then(() => setIsPlaying(true))
                .catch(() => {
                    handleStreamError();
                });
        }
    };

    const handleStreamError = () => {
        if (!usingBackup && selectedStation.backupUrl) {
            setUsingBackup(true);
            setStreamError(false);
            if (audioRef.current) {
                audioRef.current.src = selectedStation.backupUrl;
                audioRef.current.load();
                audioRef.current.play()
                    .then(() => setIsPlaying(true))
                    .catch(() => {
                        setStreamError(true);
                        setIsPlaying(false);
                    });
            }
        } else {
            setStreamError(true);
            setIsPlaying(false);
        }
    };

    const handleSelectStation = (station) => {
        setSelectedStation(station);
        setStreamError(false);
        setUsingBackup(false);
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.src = station.streamUrl;
            audioRef.current.load();
            if (isPlaying) {
                audioRef.current.play()
                    .then(() => setIsPlaying(true))
                    .catch(() => handleStreamError());
            }
        }
    };

    const filteredStations = useMemo(() => {
        if (regionFilter === 'all') return CRISIS_RADIO_STATIONS;
        return CRISIS_RADIO_STATIONS.filter(s => s.region === regionFilter);
    }, [regionFilter]);

    return (
        <div className="bottom-card" style={{ padding: '12px 14px', background: 'rgba(12, 16, 26, 0.88)', backdropFilter: 'none' }}>
            <audio
                ref={audioRef}
                src={usingBackup ? selectedStation.backupUrl : selectedStation.streamUrl}
                preload="none"
                onError={handleStreamError}
            />

            {/* Header */}
            <div className="panel-header" style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                paddingBottom: '8px', marginBottom: '10px',
                borderBottom: '1px solid var(--line-2)',
                borderLeft: '3px solid #8a5a00',
                paddingLeft: '8px'
            }}>
                <div>
                    <div style={{
                        fontSize: 'var(--type-micro)', fontWeight: 700, letterSpacing: '1.2px',
                        textTransform: 'uppercase', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: '6px'
                    }}>
                        <Radio size={14} style={{ color: '#8a5a00' }} />
                        Crisis Radio Monitor · Braun T-1000
                    </div>
                    <div style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', marginTop: '2px' }}>
                        Local Shortwave &amp; News Broadcasts · Open Audio Stream {usingBackup && '· [BACKUP STREAM]'}
                    </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{
                        fontSize: 'var(--type-micro)', fontWeight: 700, letterSpacing: '0.8px',
                        color: isPlaying ? '#1a7444' : '#8a5a00', padding: '2px 8px',
                        background: isPlaying ? 'rgba(34, 197, 94, 0.12)' : 'rgba(234, 179, 8, 0.12)',
                        borderRadius: '0', border: `1px solid ${isPlaying ? 'rgba(34, 197, 94, 0.3)' : 'rgba(234, 179, 8, 0.3)'}`
                    }}>
                        {isPlaying ? 'STREAMING LIVE' : 'TUNER STANDBY'}
                    </span>
                </div>
            </div>

            {/* Tuner Display */}
            <div style={{
                background: 'rgba(0,0,0,0.4)', padding: '8px 10px',
                borderRadius: '0', border: '1px solid var(--line-2)', marginBottom: '8px'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <RadioTower size={12} style={{ color: '#8a5a00' }} />
                        <span style={{ fontSize: 'var(--type-micro)', fontWeight: 700, color: 'var(--ink)', fontFamily: 'var(--font-mono)' }}>
                            {selectedStation.name}
                        </span>
                    </div>
                    <span style={{
                        fontSize: 'var(--type-micro)', fontWeight: 700, color: '#8a5a00',
                        fontFamily: 'var(--font-mono)', letterSpacing: '0.5px'
                    }}>
                        {selectedStation.freq}
                    </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 'var(--type-micro)', color: 'var(--ink-3)' }}>
                    <span>Location: {selectedStation.city} ({selectedStation.country})</span>
                    <span>Lang: {selectedStation.language}</span>
                </div>

                {/* Simulated Audio Signal Visualizer */}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '14px', marginTop: '6px' }}>
                    {SIGNAL_BARS.map((bar) => (
                        <div
                            key={bar.id}
                            style={{
                                flex: 1,
                                height: isPlaying ? `${bar.height}%` : '15%',
                                background: isPlaying ? '#8a5a00' : 'rgba(255,255,255,0.1)',
                                borderRadius: '0',
                                transition: 'height 0.1s ease'
                            }}
                        />
                    ))}
                </div>
            </div>

            {/* Controls Bar */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <button
                    type="button"
                    onClick={handleTogglePlay}
                    style={{
                        background: isPlaying ? '#a72144' : '#8a5a00',
                        color: isPlaying ? '#fff' : '#000',
                        border: 'none', borderRadius: '0',
                        padding: '5px 12px', fontSize: 'var(--type-micro)', fontWeight: 700,
                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px'
                    }}
                >
                    {isPlaying ? <Square size={10} /> : <Play size={10} />}
                    {isPlaying ? 'STOP BROADCAST' : 'TUNE IN'}
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                        type="button"
                        onClick={handleToggleMute}
                        style={{
                            background: 'transparent', border: 'none',
                            color: 'var(--ink-2)', cursor: 'pointer'
                        }}
                    >
                        {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    </button>
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={volume}
                        onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                        style={{ width: '60px', height: '4px', accentColor: '#8a5a00' }}
                    />
                </div>
            </div>

            {/* Region Filter Chips */}
            <div style={{ display: 'flex', gap: '4px', marginBottom: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
                {REGION_FILTERS.map(f => (
                    <button
                        key={f.id}
                        type="button"
                        onClick={() => setRegionFilter(f.id)}
                        style={{
                            padding: '2px 6px',
                            background: regionFilter === f.id ? 'rgba(234, 179, 8, 0.2)' : 'rgba(255,255,255,0.03)',
                            border: `1px solid ${regionFilter === f.id ? '#8a5a00' : 'var(--line)'}`,
                            borderRadius: '0',
                            color: regionFilter === f.id ? '#8a5a00' : 'var(--ink-3)',
                            fontSize: 'var(--type-micro)',
                            fontWeight: 700,
                            letterSpacing: '0.4px',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {/* Station Preset Switcher */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                {filteredStations.map((station) => {
                    const isCurrent = station.id === selectedStation.id;
                    return (
                        <button
                            key={station.id}
                            type="button"
                            onClick={() => handleSelectStation(station)}
                            style={{
                                padding: '3px 6px',
                                background: isCurrent ? 'rgba(234, 179, 8, 0.15)' : 'rgba(255,255,255,0.02)',
                                border: `1px solid ${isCurrent ? '#8a5a00' : 'var(--line)'}`,
                                borderRadius: '0',
                                color: isCurrent ? '#8a5a00' : 'var(--ink-2)',
                                fontSize: 'var(--type-micro)',
                                textAlign: 'left',
                                cursor: 'pointer',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center'
                            }}
                        >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '90px' }}>
                                {station.name}
                            </span>
                            <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)' }}>{station.city.split('/')[0]}</span>
                        </button>
                    );
                })}
            </div>

            {streamError && (
                <div style={{ fontSize: 'var(--type-micro)', color: '#a72144', marginTop: '6px', textAlign: 'center' }}>
                    Station stream unreachable or network restricted. Select an alternate station.
                </div>
            )}
        </div>
    );
};

export default CrisisRadioPanel;
