import React, { useState } from 'react';
import { Shield, ChevronDown, ChevronUp } from 'lucide-react';
import sanctionsData from '../data/sanctions.json';
import { WAR_START } from '../data/warConstants';

const IMPACT_COLORS = {
    severe: '#a72144',
    high: '#f59e0b',
    moderate: '#006eb8'
};

const TYPE_ICONS = {
    Financial: '🏦',
    Energy: '⛽',
    Individual: '👤',
    Maritime: '🚢',
    Technology: '🔧',
    Comprehensive: '📋',
    'Arms Embargo': '🔫',
    Industrial: '🏭',
    Secondary: '🔗',
    Cyber: '💻'
};

// Hand-maintained log — stamp the header with its git date, never "now".
const { items: sanctions } = sanctionsData;
const AS_OF = new Date(`${sanctionsData.asOf}T00:00:00Z`)
    .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .toUpperCase();

const SanctionsPanel = () => {
    const [expanded, setExpanded] = useState(false);
    const sorted = [...sanctions].sort((a, b) => b.date.localeCompare(a.date));
    const displayed = expanded ? sorted : sorted.slice(0, 4);

    const severeCount = sanctions.filter(s => s.impact === 'severe').length;
    const totalCount = sanctions.length;
    const uniqueTargets = new Set(sanctions.map(s => s.target)).size;

    const byImposer = {};
    sanctions.forEach(s => { byImposer[s.imposedBy] = (byImposer[s.imposedBy] || 0) + 1; });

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
                        Sanctions Tracker
                    </span>
                </div>
                <span style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)' }}>
                    {totalCount} LOGGED · AS OF {AS_OF}
                </span>
            </div>

            {/* KPI strip */}
            <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                <div style={{
                    flex: 1, textAlign: 'center', padding: '4px',
                    background: 'var(--line)', borderRadius: '0'
                }}>
                    <div style={{ fontSize: 'var(--type-body)', fontWeight: 700, color: 'var(--ink-2)', fontFamily: 'var(--font-mono)' }}>{totalCount}</div>
                    <div style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>Total</div>
                </div>
                <div style={{
                    flex: 1, textAlign: 'center', padding: '4px',
                    background: 'var(--line)', borderRadius: '0'
                }}>
                    <div style={{ fontSize: 'var(--type-body)', fontWeight: 700, color: '#a72144', fontFamily: 'var(--font-mono)' }}>{severeCount}</div>
                    <div style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>Severe</div>
                </div>
                <div style={{
                    flex: 1, textAlign: 'center', padding: '4px',
                    background: 'var(--line)', borderRadius: '0'
                }}>
                    <div style={{ fontSize: 'var(--type-body)', fontWeight: 700, color: '#f59e0b', fontFamily: 'var(--font-mono)' }}>{uniqueTargets}</div>
                    <div style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>Targets</div>
                </div>
            </div>

            {/* Imposer breakdown */}
            <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
                {Object.entries(byImposer).sort((a, b) => b[1] - a[1]).map(([who, count]) => (
                    <span key={who} style={{
                        fontSize: 'var(--type-micro)', fontWeight: 600,
                        padding: '2px 6px', borderRadius: '0',
                        background: 'rgba(139,92,246,0.1)',
                        border: '1px solid rgba(139,92,246,0.15)',
                        color: 'var(--ink-2)',
                        letterSpacing: '0.3px'
                    }}>
                        {who} ({count})
                    </span>
                ))}
            </div>

            {/* Sanctions list */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {displayed.map((s) => (
                    <div key={`${s.date}-${s.imposedBy}-${s.target}`} style={{
                        display: 'flex', alignItems: 'center', gap: '6px',
                        padding: '3px 0',
                        borderBottom: '1px solid var(--line)'
                    }}>
                        <span style={{ fontSize: 'var(--type-micro)', width: '16px', textAlign: 'center' }}>
                            {TYPE_ICONS[s.type] || '📄'}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{
                                fontSize: 'var(--type-micro)', color: 'var(--ink-2)',
                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                            }}>
                                {s.target}
                            </div>
                            <div style={{ fontSize: 'var(--type-micro)', color: 'var(--ink-3)' }}>
                                {s.imposedBy} · {s.date}
                            </div>
                        </div>
                        <div style={{
                            width: '6px', height: '6px', borderRadius: '50%',
                            background: IMPACT_COLORS[s.impact] || '#006eb8',
                            flexShrink: 0
                        }} />
                    </div>
                ))}
            </div>

            {sorted.length > 4 && (
                <button
                    onClick={() => setExpanded(!expanded)}
                    style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        gap: '4px', width: '100%', marginTop: '4px',
                        padding: '3px', background: 'var(--line)',
                        border: '1px solid var(--line)',
                        borderRadius: '0', color: 'var(--ink-3)',
                        fontSize: 'var(--type-micro)', cursor: 'pointer', fontFamily: 'inherit',
                        transition: 'all 0.2s'
                    }}
                >
                    {expanded ? <ChevronUp size={8} /> : <ChevronDown size={8} />}
                    {expanded ? 'Show less' : `Show all ${sorted.length}`}
                </button>
            )}

            {/* Source note */}
            <div style={{
                fontSize: 'var(--type-micro)', color: 'var(--ink-3)',
                marginTop: '4px', lineHeight: 1.3, fontStyle: 'italic'
            }}>
                {sanctionsData.sources}
            </div>
        </div>
    );
};

export default SanctionsPanel;
