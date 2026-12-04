import React, { useState } from 'react';
import { Shield, ChevronDown, ChevronUp, Crosshair } from 'lucide-react';
import armsData from '../data/armsDefense.json';

const STATUS_COLORS = {
    active: '#1a7444',
    degraded: '#f59e0b',
    destroyed: '#a72144',
    surge: '#006eb8',
    covert: '#f59e0b',
    restricted: '#f37420'
};

// Hand-maintained reference file — stamp the header with its git date, never "now".
const AS_OF = new Date(`${armsData.asOf}T00:00:00Z`)
    .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .toUpperCase();

const ArmsDefensePanel = ({ viewMode = 'middleeast' }) => {
    const [showFlows, setShowFlows] = useState(false);
    const { arsenalUsage } = armsData;
    const isMiddleEast = viewMode === 'middleeast';

    return (
        <div className="bottom-card" style={{ padding: '10px 12px' }}>
            <div className="panel-header" style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                paddingBottom: '5px', marginBottom: '6px',
                borderBottom: '1px solid var(--line)',
                borderLeft: '2px solid var(--ink-2)', paddingLeft: '8px'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Shield size={12} style={{ color: 'var(--ink-2)' }} />
                    <span style={{ fontSize: 'var(--type-micro)', fontWeight: 700, letterSpacing: '1.2px', textTransform: 'uppercase', color: 'var(--ink)' }}>
                        Arms & Defense
                    </span>
                </div>
                <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                    AS OF {AS_OF} · {isMiddleEast ? 'MIDDLE EAST' : 'THEATER SNAPSHOT'}
                </span>
            </div>

            {/* Arsenal figures are Middle East only — never render them under another theater's label. */}
            {!isMiddleEast && (
                <div style={{
                    padding: '8px', marginBottom: '6px',
                    background: 'var(--line)', borderRadius: '0',
                    border: '1px solid var(--line)', fontSize: 'var(--type-micro)',
                    color: 'var(--ink-3)', textAlign: 'center', lineHeight: 1.5
                }}>
                    Detailed arsenal tracking is focused on the Middle East theater.<br />
                    Switch to <strong style={{ color: 'var(--ink-2)' }}>Middle East</strong> view for the SIPRI transfer log and OSINT launch counts.
                </div>
            )}

            {isMiddleEast && (
                <>
                    {/* Arsenal usage KPIs */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginBottom: '6px' }}>
                        {[
                            { label: 'Iran Missiles', value: arsenalUsage.iraniMissilesLaunched, color: '#a72144' },
                            { label: 'Iran Drones', value: arsenalUsage.iraniDronesLaunched, color: '#f37420' },
                            { label: 'Intercepted', value: arsenalUsage.interceptionsTotal, color: '#006eb8' }
                        ].map(k => (
                            <div key={k.label} style={{
                                textAlign: 'center', padding: '4px',
                                background: 'var(--line)', borderRadius: '0'
                            }}>
                                <div style={{ fontSize: 'var(--type-micro)', fontWeight: 700, color: k.color, fontFamily: 'var(--font-mono)' }}>{k.value}</div>
                                <div style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', letterSpacing: '0.3px', textTransform: 'uppercase' }}>{k.label}</div>
                            </div>
                        ))}
                    </div>

                    {/* Interception rate bar */}
                    <div style={{
                        padding: '4px 8px', marginBottom: '6px',
                        background: 'rgba(99,102,241,0.06)', borderRadius: '0',
                        border: '1px solid rgba(99,102,241,0.1)'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                            <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                                Overall Interception Rate
                            </span>
                            <span style={{ fontSize: 'var(--type-micro)', fontWeight: 700, color: 'var(--ink-2)', fontFamily: 'var(--font-mono)' }}>
                                {arsenalUsage.interceptionRate}
                            </span>
                        </div>
                        <div style={{ height: '4px', background: 'var(--line)', borderRadius: '0', overflow: 'hidden' }}>
                            <div style={{
                                width: arsenalUsage.interceptionRate,
                                height: '100%', borderRadius: '0',
                                background: 'var(--ink-2)'
                            }} />
                        </div>
                    </div>

                    {/* Defense systems */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginBottom: '4px' }}>
                        {armsData.defenseSystems.map((sys) => (
                            <div key={sys.name} style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '2px 0' }}>
                                <div style={{
                                    width: '5px', height: '5px', borderRadius: '50%',
                                    background: STATUS_COLORS[sys.status] || '#6b665e', flexShrink: 0
                                }} />
                                <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-2)', flex: 1 }}>
                                    {sys.name}
                                </span>
                                <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)' }}>
                                    {sys.operator}
                                </span>
                                <span style={{
                                    fontSize: 'var(--type-micro)', fontWeight: 700, fontFamily: 'var(--font-mono)',
                                    color: STATUS_COLORS[sys.status] || '#6b665e'
                                }}>
                                    {sys.interceptRate}
                                </span>
                            </div>
                        ))}
                    </div>

                    {/* Arms flows toggle */}
                    <button
                        onClick={() => setShowFlows(!showFlows)}
                        style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            gap: '4px', width: '100%', marginTop: '2px',
                            padding: '3px', background: 'var(--line)',
                            border: '1px solid var(--line)',
                            borderRadius: '0', color: 'var(--ink-3)',
                            fontSize: 'var(--type-micro)', cursor: 'pointer', fontFamily: 'inherit'
                        }}
                    >
                        {showFlows ? <ChevronUp size={8} /> : <ChevronDown size={8} />}
                        Arms Flows ({armsData.armsFlows.length} routes)
                    </button>

                    {showFlows && (
                        <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            {armsData.armsFlows.map((flow) => (
                                <div key={`${flow.from}-${flow.to}-${flow.type}`} style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '2px 0' }}>
                                    <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-2)', width: '32px', flexShrink: 0 }}>{flow.from}</span>
                                    <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)' }}>&rarr;</span>
                                    <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-2)', width: '40px', flexShrink: 0 }}>{flow.to}</span>
                                    <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', flex: 1 }}>{flow.type}</span>
                                    <span style={{
                                        fontSize: 'var(--type-micro)', fontWeight: 700,
                                        color: STATUS_COLORS[flow.status] || '#6b665e',
                                        letterSpacing: '0.3px', textTransform: 'uppercase'
                                    }}>
                                        {flow.status}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Source note — split attribution: SIPRI for transfers, OSINT compilation for counts */}
                    <div style={{
                        fontSize: 'var(--type-micro)', color: 'var(--ink-3)',
                        marginTop: '4px', lineHeight: 1.3, fontStyle: 'italic'
                    }}>
                        {armsData.sources}
                    </div>
                </>
            )}
        </div>
    );
};

export default ArmsDefensePanel;
