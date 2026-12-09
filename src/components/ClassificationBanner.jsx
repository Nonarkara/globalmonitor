import React, { memo } from 'react';

/**
 * Classification Banner — RAMS status tag block at top and bottom of viewport.
 * Black ink tag + paper text per RAMS status banner pattern.
 */

const LEVELS = {
    UNCLASSIFIED: { label: 'UNCLASSIFIED' },
    CUI: { label: 'CUI // CONTROLLED UNCLASSIFIED INFORMATION' },
    FOUO: { label: 'UNCLASSIFIED // FOR OFFICIAL USE ONLY' },
    CONFIDENTIAL: { label: 'CONFIDENTIAL' },
    SECRET: { label: 'SECRET' },
    TOPSECRET: { label: 'TOP SECRET' }
};

const ClassificationBanner = ({ level = 'UNCLASSIFIED' }) => {
    const config = LEVELS[level] || LEVELS.UNCLASSIFIED;

    const bannerStyle = {
        position: 'fixed',
        left: 0,
        right: 0,
        height: 'var(--classification-band)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--ink)',
        color: 'var(--paper)',
        // One line inside the 18px band at every width and text size.
        fontSize: 'min(var(--type-micro), 2.9vw, 14px)',
        whiteSpace: 'nowrap',
        fontWeight: 700,
        letterSpacing: '0.12em',
        fontFamily: 'var(--font-sans)',
        zIndex: 1200,
        textTransform: 'uppercase',
        userSelect: 'none',
        pointerEvents: 'none',
        borderBottom: '1px solid var(--line-2)',
    };

    const bottomStyle = {
        ...bannerStyle,
        borderBottom: 'none',
        borderTop: '1px solid var(--line-2)',
    };

    return (
        <>
            <div className="classification-banner-top" style={{ ...bannerStyle, top: 0 }}>
                {config.label}
            </div>
            <div className="classification-banner-bottom" style={{ ...bottomStyle, bottom: 0 }}>
                {config.label}
            </div>
        </>
    );
};

export default memo(ClassificationBanner);
