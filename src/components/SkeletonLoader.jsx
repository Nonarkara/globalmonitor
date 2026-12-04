import React from 'react';

/**
 * Skeleton loading state — pulsing placeholder bars.
 * Matches panel layouts for seamless loading transitions.
 * Red Dot: loading states must feel designed, not empty.
 */

const SkeletonLoader = ({ lines = 4, showKpi = false }) => (
    <div style={{ padding: '8px 10px' }}>
        {showKpi && (
            <div className="skeleton-kpi" style={{ marginBottom: '10px' }}>
                <div /><div /><div />
            </div>
        )}
        {Array.from({ length: lines }, (_, slot) => ({
            id: `skeleton-line-${slot}`,
            width: `${85 - slot * 8 + (slot % 3) * 4}%`,
            delay: `${slot * 0.1}s`,
        })).map((row) => (
            <div key={row.id} className="skeleton-line" style={{
                width: row.width,
                animationDelay: row.delay
            }} />
        ))}
    </div>
);

export default SkeletonLoader;
