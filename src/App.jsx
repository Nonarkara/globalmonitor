import React, { useState, useCallback, useEffect, useLayoutEffect, useRef, Suspense } from 'react';
import Sidebar from './components/Sidebar';
import WorldClock from './components/WorldClock';
import LiveIntelligenceFeed from './components/LiveIntelligenceFeed';
import SettingsModal from './components/SettingsModal';
import ErrorBoundary from './components/ErrorBoundary';
import { getDefaultSourceIdsForRegion } from './services/liveNews';
import { REGIONS, REGION_VIEW_STATES } from './data/regions';
import { fetchCopernicusPreview } from './services/copernicus';
import { fetchAlphaEarthForRegion } from './services/alphaearth';
import { useLiveResource } from './hooks/useLiveResource';
import { Settings, RefreshCw, Network, Database, FileText, Printer, Info, Menu, ChevronDown, Layers, BarChart3 } from 'lucide-react';

import EscalationGauge from './components/EscalationGauge';
import AlertBanner from './components/AlertBanner';
import ClassificationBanner from './components/ClassificationBanner';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import SourceHealthModal from './components/SourceHealthModal';
import ActivityLogModal from './components/ActivityLogModal';
import BraunManualModal from './components/BraunManualModal';
import PapersModal from './components/PapersModal';
import LegalModal from './components/LegalModal';
import { LazyMapContainer, LazyPanel } from './components/LazyPanels';
import { logActivity, LOG_TYPES } from './services/activityLog';
import { useEscapeKey } from './hooks/useEscapeKey';
import { DASHBOARD_VERSION } from './data/dashboardMeta';
import './styles/print.css';
import { openResearchTools } from './research/research-tools.js';
import { selectedResearchContext } from './research/selection.js';
import './research/research-tools.css';
import './styles/tactical-optics.css';

// The opening map is a cartographic instrument, not a satellite picture.
// The two GIBS rasters (aerosol, city lights) are opaque composites that
// bury the basemap and every plotted mark underneath them, so they are
// offered in the LAYERS panel and off by default.
// Air quality and surface wind ARE on by default: they are the live haze
// reading for the theater, and a map that omits them is not answering the
// question the dashboard is opened to answer.
const DEFAULT_MAP_LAYERS = ['conflicts', 'firms', 'kinetic', 'blackouts', 'cables', 'dams', 'range-rings', 'military', 'vessels', 'flights', 'aqi', 'wind', 'typhoon'];
// Derived from the region registry rather than hardcoded, so the opening camera
// can never drift away from the opening theater again (it was pinned to the Gulf
// while the default tab said Southeast Asia).
const DEFAULT_VIEW_TARGET = { ...REGION_VIEW_STATES.indopacific };

function App() {
  // First paint should read as a composed war-room map. Dense live traffic stays opt-in.
  const [activeLayers, setActiveLayers] = useState(DEFAULT_MAP_LAYERS);
  const headerRef = useRef(null);

  /**
   * The chrome row fits itself.
   *
   * ONE line carries partners, name, the reference clock, the theater it
   * keeps time for, the index of the world's time, the theater tabs and the
   * controls. When there is not enough room, something gives way — and the
   * order is fixed and MEASURED at run time.
   *
   * Not by a ladder of viewport widths: that is wrong the moment the title
   * grows a word, the theater gains a tab, or a phone is 390px wide instead
   * of 393. The first version of this row was built on such a ladder and it
   * overflowed at EVERY width from 320 to 1920, with the last two buttons
   * pushed off the side of the screen where nobody can reach them. The row
   * now asks what it has and is told the truth.
   *
   * The order of sacrifice: the world-clock index goes first, from the tail,
   * WHOLE clocks and never half of one — the far-flung clocks are the ones
   * that say least about the theater being watched. Then the theater's name.
   * Then the subtitle, then the product's own wordmark, then the partner
   * marks, and PMUA last because it is the anchor. The reference clock is
   * the instrument and it is never the thing that is sacrificed.
   *
   * A DROP HAS TO WIN. The theater label is styled `display:flex!important`
   * in the compact shell, and a plain inline `display:none` LOSES to an
   * important stylesheet declaration: the label stayed in the row, the row
   * kept measuring it, the fit kept giving things up, and the last control
   * sat off the side of the screen at every width from 721 to 840. The
   * drop is therefore an IMPORTANT inline declaration, which outranks the
   * stylesheet — and the row is measured again after each one.
   */
  useLayoutEffect(() => {
    const row = headerRef.current;
    if (!row) return undefined;

    const drop = (el) => el.style.setProperty('display', 'none', 'important');
    const undrop = (el) => el.style.removeProperty('display');

    /* THE ROW IS ASKED, NOT GUESSED.
     *
     * The old check added up the cells and the gaps between them. But a gap
     * belongs to every cell that is still IN the row: a cell whose content
     * was given up sits there at zero width and still takes its gap, so the
     * sum came out short and the fit believed it had made room. At 721 and
     * 744 pixels that gap was the whole difference between a row that fits
     * and a control one pixel off the side of the screen.
     *
     * And the row's own scrollWidth is not the answer either: it is rounded
     * to whole pixels, so a row that is 1.2 pixels too wide reads as one
     * pixel of overflow — which the gate forgives, while the button it
     * pushes off the side of the screen is not forgiven. So the row is
     * asked where its content actually ends.
     *
     * The row knows. Ask it. */
    const overflows = () => {
      const cs = getComputedStyle(row);
      const limit = row.getBoundingClientRect().left
        + (parseFloat(cs.borderLeftWidth) || 0)
        + row.clientWidth;
      for (const cell of row.children) {
        if (getComputedStyle(cell).display === 'none') continue;
        if (cell.getBoundingClientRect().right > limit + 0.5) return true;
      }
      return false;
    };

    /* THE ORDER OF SACRIFICE. The world clock's index goes first, from the
     * tail, whole clocks and never half of one — the far-flung clocks are the
     * ones that say least about the theater being watched. Then the
     * theater's name. Then the subtitle, then the product's own wordmark —
     * and with it the cell that held it, because a cell of nothing still
     * takes a gap, and space nobody can read is not space. Then the partner
     * marks, and PMUA last because it is the anchor. */
    const fit = () => {
      /* THE ROW IS PUT WHOLE AGAIN, EVERY TIME.
       *
       * The row's state must be a function of the WIDTH, not of the way the
       * reader came to it. A fit that only ever gave things up kept a
       * sacrifice because it had made it at 700 pixels — so the row at 1200
       * showed a different row than the same 1200 reached from the left,
       * with the theater's name gone in one and present in the other.
       * A chrome row that lies about itself once a minute is a chrome row
       * that lies. So the row starts whole, every time, and gives things
       * up again in order. */
      const shell = row.parentElement;
      if (shell) delete shell.dataset.chromeWrapped;
      row.querySelectorAll('[data-chrome-drop]').forEach(undrop);
      const clocks = [...row.querySelectorAll('[data-chrome-drop="clock"]')];

      /* GIVE THINGS UP UNTIL THE ROW FITS.
       *
       * A drop that frees nothing is not a drop. The stylesheet already
       * hides most of the world's clocks below 1200 pixels, and giving up
       * what is already gone frees no space and tells the reader nothing. */
      for (const el of [...clocks].reverse()) {
        if (!overflows()) break;
        if (getComputedStyle(el).display === 'none') continue;
        drop(el);
      }
      for (const kind of ['theater', 'subtitle', 'wordmark', 'brand']) {
        if (!overflows()) break;
        for (const el of row.querySelectorAll(`[data-chrome-drop="${kind}"]`)) {
          if (!overflows()) break;
          if (getComputedStyle(el).display === 'none') continue;
          drop(el);
        }
      }
      if (shell && row.clientWidth <= 720 && overflows()) shell.dataset.chromeWrapped = 'true';
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    for (const child of row.children) observer.observe(child);
    /* THE ROW WAITS FOR ITS WORDS.
     *
     * The first fit measured the row while the webfont was still on its
     * way, and a fallback font is WIDER than the real one. The row gave
     * up the wordmark, and the clocks, for a width the reader never saw
     * — and gave them back a moment later, when the font landed and the
     * row changed shape. A row that takes things away and puts them back
     * is a row that blinks.
     *
     * `fonts.ready` resolves when the font files have arrived, which is
     * not the same moment as the row having been laid out with them.
     * `loadingdone` is that moment: the words are the words they will
     * be, and the row is measured against them. */
    if (document.fonts?.ready) {
      document.fonts.ready.then(fit).catch(() => {});
      document.fonts.addEventListener?.('loadingdone', fit);
    }
    return () => observer.disconnect();
  }, []);

  const [mapStyle, setMapStyle] = useState('topographic');
  const [tacticalOptics, setTacticalOptics] = useState('standard');
  const [selectedEvent, setSelectedEvent] = useState(null);
  // Three-way region nav: 'middleeast' | 'indopacific' | 'thailand'
  // Asia dashboard: open on Southeast Asia, not the Gulf.
  const [viewMode, setViewMode] = useState('indopacific');
  // Selected country (Indo-Pacific) or province (Thailand) — drives CountryNewsPanel
  const [selectedCountryCode, writeSelectedCountryCode] = useState(null);
  const setSelectedCountryCode = useCallback(code => {
    writeSelectedCountryCode(code);
    setSelectedEvent(null);
  }, []);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);
  const [isPapersOpen, setIsPapersOpen] = useState(false);
  const [isSourceHealthOpen, setIsSourceHealthOpen] = useState(false);
  const [isActivityLogOpen, setIsActivityLogOpen] = useState(false);
  const [isLegalOpen, setIsLegalOpen] = useState(false);
  const [legalInitialTab, setLegalInitialTab] = useState('about');
  const openLegalModal = useCallback((tab = 'about') => {
    setLegalInitialTab(tab);
    setIsLegalOpen(true);
  }, []);
  useEscapeKey(isLegalOpen, () => setIsLegalOpen(false));
  const [toolsOpen, setToolsOpen] = useState(false);
  useEffect(() => {
    if (!toolsOpen) return undefined;
    const closeTools = event => {
      if (event.key !== 'Escape') return;
      setToolsOpen(false);
      document.querySelector('[aria-label="Tools and advanced options"]')?.focus();
    };
    document.addEventListener('keydown', closeTools);
    return () => document.removeEventListener('keydown', closeTools);
  }, [toolsOpen]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState('none');
  useEscapeKey(sidebarOpen || mobileDrawer !== 'none', () => {
    const openControl = headerRef.current?.querySelector('[aria-pressed="true"]:is(.map-first-header-layers,.map-first-header-intel,.map-first-header-markets)');
    setSidebarOpen(false);
    setMobileDrawer('none');
    openControl?.focus();
  });
  const toolsRef = useRef(null);
  useEffect(() => {
    const onDocClick = (e) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target)) setToolsOpen(false);
    };
    if (toolsOpen) document.addEventListener('pointerdown', onDocClick);
    return () => document.removeEventListener('pointerdown', onDocClick);
  }, [toolsOpen]);
  const [activeSources, setActiveSources] = useState(getDefaultSourceIdsForRegion('middleeast'));
  const [copernicusMode, setCopernicusMode] = useState('true-color');
  const [showCopernicusOverlay, setShowCopernicusOverlay] = useState(false);
  const [showAlphaEarthOverlay, setShowAlphaEarthOverlay] = useState(false);
  const [showStrategicContext, setShowStrategicContext] = useState(false);

  const { backendUp } = useOnlineStatus();

  // Global refresh — broadcasts to every useLiveResource consumer in one shot.
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const handleRefreshAll = useCallback(() => {
    setIsRefreshingAll(true);
    window.dispatchEvent(new CustomEvent('gm:refresh-all'));
    logActivity(LOG_TYPES.USER_ACTION, 'Global refresh triggered');
    // Visual feedback window — actual refreshes complete asynchronously.
    setTimeout(() => setIsRefreshingAll(false), 1500);
  }, []);

  const [viewTarget, setViewTarget] = useState(DEFAULT_VIEW_TARGET);

  const [timeMachineDate, setTimeMachineDate] = useState(null);
  const [mapRecoverKey, setMapRecoverKey] = useState(0);

  const handleMapRecover = useCallback(() => {
    console.warn('Map crashed — remounting map (traffic layers kept)');
    setMapRecoverKey((key) => key + 1);
  }, []);

  const toggleLayer = useCallback((layerId) => {
    setActiveLayers((prev) => {
      const next = prev.includes(layerId)
        ? prev.filter((id) => id !== layerId)
        : [...prev, layerId];
      logActivity(LOG_TYPES.USER_ACTION, `Layer ${layerId}: ${next.includes(layerId) ? 'on' : 'off'}`);
      return next;
    });
  }, []);

  const resetCoreLayers = useCallback(() => {
    setActiveLayers(DEFAULT_MAP_LAYERS);
    logActivity(LOG_TYPES.USER_ACTION, 'Core operational map layers restored');
  }, []);

  const handleMapFlyTo = useCallback((target) => {
    setViewTarget(prev => ({
      ...prev,
      ...target,
      transitionDuration: target.transitionDuration || 1500,
    }));
  }, []);

  const toggleSource = (sourceId) => {
    setActiveSources(prev =>
      prev.includes(sourceId) ? prev.filter(id => id !== sourceId) : [...prev, sourceId]
    );
  };

  const setAllSources = (enable) => {
    setActiveSources(enable ? getDefaultSourceIdsForRegion(viewMode) : []);
  };

  const sourceSetKey = activeSources.join(',');
  const copernicusFetcher = useCallback(
    () => fetchCopernicusPreview(viewMode, copernicusMode),
    [viewMode, copernicusMode]
  );
  const copernicusResource = useLiveResource(copernicusFetcher, {
    cacheKey: `copernicus:${viewMode}:${copernicusMode}`,
    intervalMs: 30 * 60 * 1000,
    isUsable: (payload) => Boolean(payload && typeof payload === 'object')
  });
  const copernicusRuntimeSource = copernicusResource.data?.source === 'copernicus' && copernicusResource.data?.available
    ? 'copernicus'
    : 'public';

  const alphaEarthFetcher = useCallback(
    () => fetchAlphaEarthForRegion(viewMode),
    [viewMode]
  );
  const alphaEarthResource = useLiveResource(alphaEarthFetcher, {
    cacheKey: `alphaearth:${viewMode}`,
    intervalMs: 24 * 60 * 60 * 1000,
    freezeAfterLoad: true,
    isUsable: (payload) => Boolean(payload?.primary?.sidecar)
  });
  const alphaEarthLayer = alphaEarthResource.data?.primary || null;

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'o') {
        const OPTICS_MODES = ['standard', 'flir', 'nvg', 'crt'];
        setTacticalOptics((prev) => {
          const idx = OPTICS_MODES.indexOf(prev);
          return OPTICS_MODES[(idx + 1) % OPTICS_MODES.length];
        });
      } else if (key === 'm') {
        toggleLayer('military');
      } else if (key === 'c') {
        toggleLayer('cables');
      } else if (key === 'd') {
        toggleLayer('dams');
      } else if (key === 'r') {
        toggleLayer('range-rings');
      } else if (e.key === '?') {
        setIsManualOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const stampPrintDate = () => {
      const el = document.getElementById('main-content');
      if (el) el.setAttribute('data-print-date', `${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`);
    };
    window.addEventListener('beforeprint', stampPrintDate);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeprint', stampPrintDate);
    };
  }, [toggleLayer]);

  return (
    <>
      {/* Alert Banner — fixed position at top */}
      {viewMode === 'middleeast' && (
        <ErrorBoundary inline label="Alert Banner">
          <AlertBanner />
        </ErrorBoundary>
      )}

      <div
        className="app-container"
        id="main-content"
        role="main"
        data-layout="map-first"
        data-shell="compact"
        data-optics={tacticalOptics}
        data-sidebar-open={sidebarOpen ? 'true' : 'false'}
        data-layers-open={sidebarOpen || mobileDrawer === 'layers' ? 'true' : 'false'}
        data-mobile-drawer={mobileDrawer}
      >
        {/* Full-screen map underneath */}
        <ErrorBoundary inline label="Map" recoverKey={mapRecoverKey} onRecover={handleMapRecover}>
          <Suspense fallback={<div className="map-loading" />}>
            <LazyMapContainer
              key={mapRecoverKey}
              viewTarget={viewTarget}
              activeLayers={activeLayers}
              onMarkerClick={event => { writeSelectedCountryCode(null); setSelectedEvent(event); }}
              copernicusPreview={copernicusResource.data}
              copernicusMode={copernicusMode}
              copernicusRuntimeSource={copernicusRuntimeSource}
              showCopernicusOverlay={showCopernicusOverlay}
              showStrategicContext={showStrategicContext}
              alphaEarthLayer={alphaEarthLayer}
              showAlphaEarthOverlay={showAlphaEarthOverlay}
              mapStyle={mapStyle}
              timeMachineDate={timeMachineDate}
              viewMode={viewMode}
              onRegionDotClick={(props) => {
                const code = props?.countryCode || props?.regionCode;
                if (code) setSelectedCountryCode(code);
                if (typeof props?.latitude === 'number' && typeof props?.longitude === 'number') {
                  setViewTarget((prev) => ({
                    ...prev,
                    longitude: props.longitude,
                    latitude: props.latitude,
                    zoom: Math.max(prev.zoom, viewMode === 'thailand' ? 6.5 : 4.5),
                    transitionDuration: 800,
                  }));
                }
              }}
            />
          </Suspense>
        </ErrorBoundary>

        {/* The chrome is ONE row: partners, name, reference clock, world
            clocks, theater tabs, controls. The clock is an instrument inside
            that row, not a band above it. */}
        <div className="header-bar grid-panel" ref={headerRef}>
          {/* Left: Sponsor marks directly on paper surface (LG-01) */}
          {/* THE MARKS RESERVE THEIR SPACE.
           *
           * A logo with a height and no width is in the layout at ZERO
           * width until its bytes arrive, and it takes its real width
           * when they do. Four marks arriving one at a time made the row
           * change width four times, and the row's fit — which is
           * measured, not guessed — was asked the question at four
           * different widths. The row gave up the theater's name on the
           * strength of a row that had not finished arriving, and kept
           * the give-up: the same width showed the name on one road and
           * not on another.
           *
           * The intrinsic size is declared, so the space is reserved
           * before the first paint and the row's width is the width it
           * will stay. The rendered box is unchanged — the CSS height
           * and max-width still decide it, and the declared ratio is the
           * picture's own ratio, so nothing is stretched. */}
          <div className="header-brand-strip" aria-label="Project partners">
            <img src={`${import.meta.env.BASE_URL}pmua-logo.webp`} alt="PMUA" width="2560" height="1233" className="header-brand-logo header-brand-logo-pmua" />
            <img data-chrome-drop="brand" src={`${import.meta.env.BASE_URL}depa-logo.png`} alt="depa" width="1182" height="1182" className="header-brand-logo header-brand-logo-depa" />
            <img data-chrome-drop="brand" src={`${import.meta.env.BASE_URL}axiom-logo.png`} alt="Axiom" width="1080" height="2392" className="header-brand-logo header-brand-logo-axiom" />
            <img data-chrome-drop="brand" src={`${import.meta.env.BASE_URL}retl-logo.svg`} alt="ReTL" width="200" height="120" className="header-brand-logo header-brand-logo-retl" />
          </div>

          {/* Center: Title */}
          <div className="header-status" data-chrome-drop="wordmark">
            {/* The wordmark is the next thing to give way. Between 341 and
                390 pixels a phone row cannot hold the mark, the name, the
                reference clock and four 44px touch targets — the row was
                14 to 48 pixels too wide there, with the last button off the
                side of the screen. The name goes; the sponsor's anchor
                mark, the instrument and the controls stay.
                THE CELL GOES WITH THE NAME. It is the cell that holds it,
                and a cell whose content has gone is a cell of nothing: it
                sat in the row at zero width and still took its gap, and
                that gap was the whole difference between a row that fits at
                721 and 744 pixels and a control one pixel off the side of
                the screen. Space nobody can read is not space. */}
            <div className="header-title-lockup">
              <span className="header-title">
                AsiaWatch
              </span>
              <span className="header-subtitle" data-chrome-drop="subtitle">
                Pan-Asian Sentinel · Chokepoints
              </span>
            </div>
          </div>

          {/* The reference clock, the theater it keeps time for, and the index
              of the world's time around it — instruments in the row. */}
          <ErrorBoundary inline label="World Clock">
            <WorldClock viewMode={viewMode} theaterLabel={REGIONS[viewMode]?.shortLabel || ''} />
          </ErrorBoundary>

          {/* The theater tabs. They carry the short label so the row holds its
              line; the full label stays in the accessible name and the
              tooltip, so nothing is lost. */}
          <div
            className="header-region-tabs"
            role="tablist"
            aria-label="Theater region selector"
          >
            {Object.values(REGIONS).map((r) => {
              const isActive = viewMode === r.id;
              return (
                <button
                  key={r.id}
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Switch dashboard to ${r.label}`}
                  title={r.label}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => {
                    setViewMode(r.id);
                    setViewTarget({ ...r.viewState, transitionDuration: 1200 });
                    setActiveSources(getDefaultSourceIdsForRegion(r.id));
                    setSelectedCountryCode(null);
                  }}
                  className={`header-region-tab ${isActive ? 'is-active' : ''}`}
                >
                  {r.shortLabel || r.label}
                </button>
              );
            })}
          </div>

          {/* Right: Controls */}
          <div className="header-controls">
            <select className="compact-region-select" aria-label="Choose theater" value={viewMode} onChange={event => { const id = event.target.value; setViewMode(id); setViewTarget({ ...(REGIONS[id].viewState || REGIONS[id]), transitionDuration: 800 }); setActiveSources(getDefaultSourceIdsForRegion(id)); setSelectedCountryCode(null); }}>{Object.values(REGIONS).map(region => <option key={region.id} value={region.id}>{region.label}</option>)}</select>
            <button
              type="button"
              onClick={() => {
                const opening = mobileDrawer !== 'layers' || !sidebarOpen;
                setSidebarOpen(opening);
                setMobileDrawer(opening ? 'layers' : 'none');
              }}
              aria-pressed={sidebarOpen || mobileDrawer === 'layers'}
              aria-label="Toggle map layers panel"
              className="header-icon-button map-first-header-layers"
            >
              <Layers size={13} aria-hidden="true" />
              <span className="header-icon-label">Layers</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileDrawer((d) => (d === 'intel' ? 'none' : 'intel'));
                setSidebarOpen(false);
              }}
              aria-pressed={mobileDrawer === 'intel'}
              aria-label="Toggle intelligence panels"
              className="header-icon-button map-first-header-intel"
            >
              <Network size={13} aria-hidden="true" />
              <span className="header-icon-label">Intel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileDrawer((d) => (d === 'markets' ? 'none' : 'markets'));
                setSidebarOpen(false);
              }}
              aria-pressed={mobileDrawer === 'markets'}
              aria-label="Toggle markets panel strip"
              className="header-icon-button map-first-header-markets"
            >
              <BarChart3 size={13} aria-hidden="true" />
              <span className="header-icon-label">Markets</span>
            </button>
            <button
              onClick={() => setIsManualOpen(true)}
              aria-label="Open System Manual"
              className="header-button header-button-manual"
            >
              <Info size={11} aria-hidden="true" /> Manual
            </button>
            <button
              onClick={() => setIsPapersOpen(true)}
              aria-label="About this dashboard"
              className="header-button header-button-manual header-button-papers"
            >
              <FileText size={11} aria-hidden="true" /> About
            </button>

            {/* Tools dropdown — collapses secondary operator actions to reduce header noise */}
            <div className="header-tools-dropdown" ref={toolsRef}>
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={toolsOpen}
                aria-label="Tools and advanced options"
                className={`header-icon-button header-tools-trigger ${!backendUp ? 'has-warning' : ''}`}
              >
                <Menu size={13} aria-hidden="true" />
                <span className="header-icon-label">Tools</span>
                <ChevronDown size={10} aria-hidden="true" className={`header-tools-chevron ${toolsOpen ? 'open' : ''}`} />
              </button>
              {toolsOpen && (
                <div className="header-tools-menu" role="menu">
                  <label className="compact-region-menu">Choose theater <select aria-label="Choose theater from tools" value={viewMode} onChange={event => { const id = event.target.value; setViewMode(id); setViewTarget({ ...(REGIONS[id].viewState || REGIONS[id]), transitionDuration: 800 }); setActiveSources(getDefaultSourceIdsForRegion(id)); setSelectedCountryCode(null); }}>{Object.values(REGIONS).map(region => <option key={region.id} value={region.id}>{region.label}</option>)}</select></label>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); setIsManualOpen(true); }}>System manual</button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); openResearchTools({ system: 'asiawatch', context: selectedResearchContext(selectedEvent, selectedCountryCode, viewMode), returnFocus: toolsRef.current?.querySelector('button') }); }}>Investigate place / event</button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); setIsPapersOpen(true); }}>
                    <FileText size={12} aria-hidden="true" /> Papers
                  </button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); setIsSourceHealthOpen(true); }}>
                    <Database size={12} aria-hidden="true" /> Data health
                  </button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); setIsActivityLogOpen(true); }}>
                    <FileText size={12} aria-hidden="true" /> Session log
                  </button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); setIsSettingsOpen(true); }}>
                    <Settings size={12} aria-hidden="true" /> News sources
                  </button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); logActivity(LOG_TYPES.USER_ACTION, 'Print briefing initiated'); window.print(); }}>
                    <Printer size={12} aria-hidden="true" /> Print briefing
                  </button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); openLegalModal('about'); }}>
                    <Info size={12} aria-hidden="true" /> About
                  </button>
                  <button role="menuitem" onClick={() => { setToolsOpen(false); handleRefreshAll(); }} disabled={isRefreshingAll}>
                    <RefreshCw size={12} aria-hidden="true" className={isRefreshingAll ? 'spin-anim' : ''} /> Refresh data
                    {!backendUp && <span className="header-tools-warning-dot" aria-hidden="true" />}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 3: Multi-Front Status Board */}


        {/* Row 3-5: Left sidebar — layer controls drawer */}
        <button
          type="button"
          className="map-first-backdrop"
          aria-label="Close layers panel"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawer('none');
          }}
        />
        <div className="map-first-layers-rail" aria-label="Map controls">
          <button
            type="button"
            className="map-first-rail-btn"
            aria-pressed={sidebarOpen}
            aria-label="Toggle layers panel"
            onClick={() => {
              const next = !sidebarOpen;
              setSidebarOpen(next);
              setMobileDrawer(next ? 'layers' : 'none');
            }}
          >
            <Layers size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="left-sidebar">
          <ErrorBoundary inline label="Sidebar">
            <Sidebar
              activeLayers={activeLayers}
              toggleLayer={toggleLayer}
              viewMode={viewMode}
              copernicusMode={copernicusMode}
              setCopernicusMode={setCopernicusMode}
              copernicusRuntimeSource={copernicusRuntimeSource}
              showCopernicusOverlay={showCopernicusOverlay}
              setShowCopernicusOverlay={setShowCopernicusOverlay}
              showStrategicContext={showStrategicContext}
              setShowStrategicContext={setShowStrategicContext}
              copernicusResource={copernicusResource}
              alphaEarthLayer={alphaEarthLayer}
              showAlphaEarthOverlay={showAlphaEarthOverlay}
              setShowAlphaEarthOverlay={setShowAlphaEarthOverlay}
              onMapFlyTo={handleMapFlyTo}
              mapStyle={mapStyle}
              setMapStyle={setMapStyle}
              tacticalOptics={tacticalOptics}
              setTacticalOptics={setTacticalOptics}
              dashboardVersion={DASHBOARD_VERSION}
              onResetCoreLayers={resetCoreLayers}
            />
          </ErrorBoundary>
          {viewMode === 'middleeast' && (
            <ErrorBoundary inline label="Flight Radar">
              <LazyPanel
                name="FlightRadarEmbed"
                flightsActive={activeLayers.includes('flights')}
                onToggleFlights={() => toggleLayer('flights')}
              />
            </ErrorBoundary>
          )}
          {/* Live TV is always present so switching regions just swaps channels
              instead of unmounting the iframe — keeps panel stable across nav. */}
          <ErrorBoundary inline label="Live TV">
            <LazyPanel name="LiveTVPanel" viewMode={viewMode} />
          </ErrorBoundary>
        </div>

        {/* Intelligence panels — right rail + bottom strip (mobile drawer) */}
        <div className="intel-zone">
          <div className="intel-drawer-host">
            <div className="right-sidebar">
              <ErrorBoundary inline label="Escalation"><EscalationGauge viewMode={viewMode} /></ErrorBoundary>
              {viewMode === 'middleeast' && (
          <div className="compact-front-board">
            <ErrorBoundary inline label="Multi-Front Board">
              <LazyPanel name="MultiFrontBoard" viewMode={viewMode} />
            </ErrorBoundary>
          </div>
        )}
              {selectedEvent && (
                <LazyPanel
                  name="EventDetailsPanel"
                  event={selectedEvent}
                  onClose={() => setSelectedEvent(null)}
                />
              )}
              {viewMode === 'middleeast' && (
                <>
                  <ErrorBoundary inline label="Iran War Theater">
                    <LazyPanel name="IranWarPanel" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Humanitarian Impact">
                    <LazyPanel name="HumanitarianPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Conflict Analytics">
                    <LazyPanel name="AcledAnalytics" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="TimesFM Forecast">
                    <LazyPanel name="TimesFMPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Key Figures">
                    <LazyPanel name="KeyFiguresPanel" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="International Response">
                    <LazyPanel name="InternationalResponsePanel" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Displacement Tracker">
                    <LazyPanel name="RefugeePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Arms & Defense">
                    <LazyPanel name="ArmsDefensePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Gulf Security">
                    <LazyPanel name="IntelligencePanel" panelKey={`gulfSecurity:${sourceSetKey}`} briefingId="gulfSecurity" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Energy & Oil Impact">
                    <LazyPanel name="IntelligencePanel" panelKey={`energyMarkets:${sourceSetKey}`} briefingId="energyMarkets" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Gulf & Middle East News">
                    <LazyPanel name="CountryNewsPanel" mode="middleeast"
                      selectedCode={selectedCountryCode}
                      onSelect={setSelectedCountryCode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Regional Headlines">
                    <LazyPanel name="RegionalNewsPanel" regionName="Middle East" title="Regional Headlines" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'indopacific' && (
                <>
                  <ErrorBoundary inline label="ASEAN Country News">
                    <LazyPanel name="CountryNewsPanel" mode="indopacific"
                      selectedCode={selectedCountryCode}
                      onSelect={setSelectedCountryCode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="South China Sea">
                    <LazyPanel name="IntelligencePanel" panelKey={`southChinaSea:${sourceSetKey}`} briefingId="southChinaSea" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="ASEAN Geopolitics">
                    <LazyPanel name="IntelligencePanel" panelKey={`aseanDiplomacy:${sourceSetKey}`} briefingId="aseanDiplomacy" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Myanmar Conflict">
                    <LazyPanel name="IntelligencePanel" panelKey={`myanmarConflict:${sourceSetKey}`} briefingId="myanmarConflict" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Humanitarian Crisis">
                    <LazyPanel name="HumanitarianPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Displacement Tracker">
                    <LazyPanel name="RefugeePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Conflict Analytics">
                    <LazyPanel name="AcledAnalytics" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="TimesFM Forecast">
                    <LazyPanel name="TimesFMPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Arms & Defense">
                    <LazyPanel name="ArmsDefensePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'thailand' && (
                <>
                  <ErrorBoundary inline label="Thailand Region News">
                    <LazyPanel name="CountryNewsPanel" mode="thailand"
                      selectedCode={selectedCountryCode}
                      onSelect={setSelectedCountryCode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thailand Security">
                    <LazyPanel name="IntelligencePanel" panelKey={`thaiSecurity:${sourceSetKey}`} briefingId="thaiSecurity" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thailand Border Conflict Monitor">
                    <LazyPanel name="ThailandBorderConflictTracker" onFlyToBorder={handleMapFlyTo} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thailand Oil Shipment Tracker">
                    <LazyPanel name="ThailandOilShipmentTracker" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Myanmar Border Crisis">
                    <LazyPanel name="IntelligencePanel" panelKey={`myanmarConflict:${sourceSetKey}`} briefingId="myanmarConflict" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Humanitarian Crisis">
                    <LazyPanel name="HumanitarianPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Displacement Tracker">
                    <LazyPanel name="RefugeePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Conflict Analytics">
                    <LazyPanel name="AcledAnalytics" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="TimesFM Forecast">
                    <LazyPanel name="TimesFMPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thai Tech Ecosystem">
                    <LazyPanel name="RegionalNewsPanel" regionName="Thailand" title="Thailand Tech Ecosystem" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="depa Directives">
                    <LazyPanel name="RegionalNewsPanel" regionName="DEPA" title="depa & MDES Directives" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'eastasia' && (
                <>
                  <ErrorBoundary inline label="Taiwan Strait">
                    <LazyPanel name="IntelligencePanel" panelKey={`taiwanStrait:${sourceSetKey}`} briefingId="taiwanStrait" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Korean Peninsula">
                    <LazyPanel name="IntelligencePanel" panelKey={`koreanPeninsula:${sourceSetKey}`} briefingId="koreanPeninsula" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="South China Sea">
                    <LazyPanel name="IntelligencePanel" panelKey={`southChinaSea:${sourceSetKey}`} briefingId="southChinaSea" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Humanitarian Crisis">
                    <LazyPanel name="HumanitarianPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Conflict Analytics">
                    <LazyPanel name="AcledAnalytics" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="TimesFM Forecast">
                    <LazyPanel name="TimesFMPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Arms & Defense">
                    <LazyPanel name="ArmsDefensePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'southasia' && (
                <>
                  <ErrorBoundary inline label="India–Pakistan">
                    <LazyPanel name="IntelligencePanel" panelKey={`indiaPakistan:${sourceSetKey}`} briefingId="indiaPakistan" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Indian Ocean">
                    <LazyPanel name="IntelligencePanel" panelKey={`indianOcean:${sourceSetKey}`} briefingId="indianOcean" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Humanitarian Crisis">
                    <LazyPanel name="HumanitarianPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Displacement Tracker">
                    <LazyPanel name="RefugeePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Conflict Analytics">
                    <LazyPanel name="AcledAnalytics" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="TimesFM Forecast">
                    <LazyPanel name="TimesFMPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Arms & Defense">
                    <LazyPanel name="ArmsDefensePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'global' && (
                <>
                  <ErrorBoundary inline label="Global Macro">
                    <LazyPanel name="RegionalNewsPanel" regionName="Global" title="Global Macro & Policy" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Humanitarian Impact">
                    <LazyPanel name="HumanitarianPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Conflict Analytics">
                    <LazyPanel name="AcledAnalytics" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="TimesFM Forecast">
                    <LazyPanel name="TimesFMPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Displacement Tracker">
                    <LazyPanel name="RefugeePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Maritime Warnings">
                    <LazyPanel name="MaritimeWarningsPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Arms & Defense">
                    <LazyPanel name="ArmsDefensePanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
            </div>
            <div className="bottom-bar">
              <ErrorBoundary inline label="Crisis Radio">
                <LazyPanel key={`crisis-radio:${viewMode}`} name="CrisisRadioPanel" viewMode={viewMode} />
              </ErrorBoundary>
              <ErrorBoundary inline label="Market Radar">
                <LazyPanel name="MarketRadarPanel" viewMode={viewMode} />
              </ErrorBoundary>
              {viewMode === 'middleeast' && (
                <>
                  {/* Row 1: Economics & Markets */}
                  <ErrorBoundary inline label="Oil Price Chart">
                    <LazyPanel name="OilPriceChart" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="ME Oil Dependence">
                    <LazyPanel name="MiddleEastOilDependency" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="War Cost">
                    <LazyPanel name="WarCostTracker" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Sanctions Tracker">
                    <LazyPanel name="SanctionsPanel" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Hormuz Crisis">
                    <LazyPanel name="HormuzTracker" />
                  </ErrorBoundary>
                  {/* Row 2: Military & Intelligence */}
                  <ErrorBoundary inline label="Nuclear Program">
                    <LazyPanel name="NuclearTrackerPanel" onFlyTo={handleMapFlyTo} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Diplomacy & Sanctions">
                    <LazyPanel name="IntelligencePanel" panelKey={`iranDiplomacy:${sourceSetKey}`} briefingId="iranDiplomacy" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Proxy Theater">
                    <LazyPanel name="IntelligencePanel" panelKey={`proxyTheater:${sourceSetKey}`} briefingId="proxyTheater" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Media Sentiment">
                    <LazyPanel name="SentimentChart" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Seismic Activity">
                    <LazyPanel name="SeismicPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'indopacific' && (
                <>
                  <ErrorBoundary inline label="South China Sea Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="SouthChinaSea" title="South China Sea Watch" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Taiwan Strait">
                    <LazyPanel name="RegionalNewsPanel" regionName="Taiwan" title="Taiwan Strait" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="ASEAN Diplomacy">
                    <LazyPanel name="RegionalNewsPanel" regionName="ASEAN" title="ASEAN Diplomacy" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Global Tech News">
                    <LazyPanel name="RegionalNewsPanel" regionName="SEA" title="Indo-Pacific Tech" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Global Macro">
                    <LazyPanel name="RegionalNewsPanel" regionName="Global" title="Global Macro & Policy" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Maritime Warnings">
                    <LazyPanel name="MaritimeWarningsPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Media Sentiment">
                    <LazyPanel name="SentimentChart" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Seismic Activity">
                    <LazyPanel name="SeismicPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'thailand' && (
                <>
                  <ErrorBoundary inline label="Thailand Border Conflict Monitor">
                    <LazyPanel name="ThailandBorderConflictTracker" onFlyToBorder={handleMapFlyTo} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thailand Oil Shipment Tracker">
                    <LazyPanel name="ThailandOilShipmentTracker" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thailand Flight Tracker">
                    <LazyPanel name="ThailandFlightTracker" />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Myanmar Border Crisis">
                    <LazyPanel name="RegionalNewsPanel" regionName="Myanmar" title="Myanmar Border Crisis" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="ASEAN Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="ASEAN" title="ASEAN Watch" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Thailand Tech">
                    <LazyPanel name="RegionalNewsPanel" regionName="Thailand" title="Thailand Tech Ecosystem" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="depa Directives">
                    <LazyPanel name="RegionalNewsPanel" regionName="DEPA" title="depa & MDES" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Media Sentiment">
                    <LazyPanel name="SentimentChart" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Seismic Activity">
                    <LazyPanel name="SeismicPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'eastasia' && (
                <>
                  <ErrorBoundary inline label="Taiwan Strait Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="Taiwan" title="Taiwan Strait" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Korean Peninsula Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="KoreanPeninsula" title="Korean Peninsula" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="East China Sea">
                    <LazyPanel name="RegionalNewsPanel" regionName="EastChinaSea" title="East China Sea" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Maritime Warnings">
                    <LazyPanel name="MaritimeWarningsPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Media Sentiment">
                    <LazyPanel name="SentimentChart" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Seismic Activity">
                    <LazyPanel name="SeismicPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'southasia' && (
                <>
                  <ErrorBoundary inline label="India–Pakistan Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="IndiaPakistan" title="India–Pakistan" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Indian Ocean Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="IndianOcean" title="Indian Ocean" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Afghanistan Watch">
                    <LazyPanel name="RegionalNewsPanel" regionName="Afghanistan" title="Afghanistan" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Media Sentiment">
                    <LazyPanel name="SentimentChart" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Seismic Activity">
                    <LazyPanel name="SeismicPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
              {viewMode === 'global' && (
                <>
                  <ErrorBoundary inline label="Global Macro">
                    <LazyPanel name="RegionalNewsPanel" regionName="Global" title="Global Macro & Policy" activeSourceIds={activeSources} viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Maritime Warnings">
                    <LazyPanel name="MaritimeWarningsPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Media Sentiment">
                    <LazyPanel name="SentimentChart" viewMode={viewMode} />
                  </ErrorBoundary>
                  <ErrorBoundary inline label="Seismic Activity">
                    <LazyPanel name="SeismicPanel" viewMode={viewMode} />
                  </ErrorBoundary>
                </>
              )}
            </div>
          </div>
        </div>

        <nav className="map-first-mobile-tabs" aria-label="Panel navigation">
          <button
            type="button"
            className="map-first-mobile-tab"
            role="tab"
            aria-selected={mobileDrawer === 'layers'}
            onClick={() => {
              const next = mobileDrawer === 'layers' ? 'none' : 'layers';
              setMobileDrawer(next);
              setSidebarOpen(next === 'layers');
            }}
          >
            Layers
          </button>
          <button
            type="button"
            className="map-first-mobile-tab"
            role="tab"
            aria-selected={mobileDrawer === 'intel'}
            onClick={() => {
              setMobileDrawer((d) => (d === 'intel' ? 'none' : 'intel'));
              setSidebarOpen(false);
            }}
          >
            Intel
          </button>
          <button
            type="button"
            className="map-first-mobile-tab"
            role="tab"
            aria-selected={mobileDrawer === 'markets'}
            onClick={() => {
              setMobileDrawer((d) => (d === 'markets' ? 'none' : 'markets'));
              setSidebarOpen(false);
            }}
          >
            <BarChart3 size={12} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Markets
          </button>
        </nav>

        <ErrorBoundary inline label="Live Feed">
          <LiveIntelligenceFeed key={`ticker:${viewMode}:${sourceSetKey}`} activeSourceIds={activeSources} viewMode={viewMode} onOpenSection={openLegalModal} />
        </ErrorBoundary>

        {/* Time Machine — date slider for historical data */}
        {viewMode === 'middleeast' && (
          <ErrorBoundary inline label="Time Machine">
            <LazyPanel name="TimeMachine" onDateChange={setTimeMachineDate} />
          </ErrorBoundary>
        )}

        {/* Modal: Settings */}
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          activeSources={activeSources}
          toggleSource={toggleSource}
          setAllSources={setAllSources}
        />

        {/* Modal: Manual */}
        <BraunManualModal
          isOpen={isManualOpen}
          onClose={() => setIsManualOpen(false)}
        />
        <PapersModal
          isOpen={isPapersOpen}
          onClose={() => setIsPapersOpen(false)}
          systemId="asia"
        />

        {/* Modal: Source Health */}
        <SourceHealthModal
          isOpen={isSourceHealthOpen}
          onClose={() => setIsSourceHealthOpen(false)}
        />

        {/* Modal: Activity Log */}
        <ActivityLogModal
          isOpen={isActivityLogOpen}
          onClose={() => setIsActivityLogOpen(false)}
        />

        {isLegalOpen && (
          <LegalModal
            isOpen
            onClose={() => setIsLegalOpen(false)}
            initialTab={legalInitialTab}
            onOpenDataProvenance={() => {
              setIsLegalOpen(false);
              setIsSourceHealthOpen(true);
            }}
          />
        )}
      </div>

      {/* Classification Banner — always visible, top and bottom of viewport */}
      <ClassificationBanner level="FOUO" />
    </>
  );
}

export default App;
