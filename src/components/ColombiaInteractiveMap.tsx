import React, { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import {
  COLOMBIA_DEPARTMENTS,
  COLOMBIA_MAP_HEIGHT,
  COLOMBIA_MAP_WIDTH,
  type ColombiaDepartment,
} from '../data/colombiaDepartments';

interface ColombiaInteractiveMapProps {
  mapSrc: string;
}

const MOBILE_MEDIA_QUERY = '(max-width: 767px), (pointer: coarse)';
const AUTO_CYCLE_INTERVAL_MS = 2800;
const MANUAL_PAUSE_DURATION_MS = 6500;

export default function ColombiaInteractiveMap({ mapSrc }: ColombiaInteractiveMapProps) {
  const [imageError, setImageError] = useState(false);
  const [activeDept, setActiveDept] = useState<ColombiaDepartment | null>(null);
  const [isMobileView, setIsMobileView] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  });
  const [mobilePauseUntil, setMobilePauseUntil] = useState<number>(0);

  // Detect mobile viewport or touch device
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    const updateMatch = () => setIsMobileView(mql.matches);
    updateMatch();

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', updateMatch);
      return () => mql.removeEventListener('change', updateMatch);
    }
    mql.addListener(updateMatch);
    return () => mql.removeListener(updateMatch);
  }, []);

  // Auto-cycle through departments one by one on mobile as if clicked
  useEffect(() => {
    if (!isMobileView || COLOMBIA_DEPARTMENTS.length === 0) return;

    setActiveDept((prev) => prev ?? COLOMBIA_DEPARTMENTS[0]);

    const timer = window.setInterval(() => {
      if (Date.now() < mobilePauseUntil) return;
      setActiveDept((prev) => {
        if (!prev) return COLOMBIA_DEPARTMENTS[0];
        const currentIndex = COLOMBIA_DEPARTMENTS.findIndex((d) => d.id === prev.id);
        const nextIndex = (currentIndex + 1) % COLOMBIA_DEPARTMENTS.length;
        return COLOMBIA_DEPARTMENTS[nextIndex];
      });
    }, AUTO_CYCLE_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [isMobileView, mobilePauseUntil]);

  if (imageError) {
    return (
      <div className="w-full max-w-[190px] sm:max-w-sm aspect-[3/4] rounded-2xl bg-surface-secondary border border-border-subtle flex flex-col items-center justify-center p-6 sm:p-8 text-center">
        <MapPin className="w-10 h-10 text-brand mb-3" />
        <p className="text-base font-bold text-ink">Presencia en toda Colombia</p>
        <p className="text-xs text-ink-muted mt-1">
          Desde Popayán, Cauca hacia todos los departamentos del país.
        </p>
      </div>
    );
  }

  const getTooltipPositionClasses = (dept: ColombiaDepartment) => {
    const horizontal =
      dept.cx < 270
        ? 'left-0 translate-x-0'
        : dept.cx > 610
        ? 'right-0 translate-x-0'
        : 'left-1/2 -translate-x-1/2';

    const showBelow = dept.cy < 300;
    return {
      isHorizontalAnchored: dept.cx < 270 || dept.cx > 610,
      horizontal,
      showBelow,
    };
  };

  const selectDepartmentImmediately = (dept: ColombiaDepartment) => {
    setActiveDept(dept);
    if (isMobileView) {
      setMobilePauseUntil(Date.now() + MANUAL_PAUSE_DURATION_MS);
    }
  };

  return (
    <div className="w-full max-w-[190px] sm:max-w-sm mx-auto">
      <div
        className="relative w-full select-none touch-manipulation"
        onMouseLeave={() => {
          if (!isMobileView) {
            setActiveDept(null);
          }
        }}
      >
        <img
          src={mapSrc}
          alt="Mapa de Colombia representando el alcance educativo nacional de la FUNDACIÓN ULEP"
          referrerPolicy="no-referrer"
          onError={() => setImageError(true)}
          className="w-full h-auto block object-contain mix-blend-multiply"
        />

        {/* Pixel-aligned SVG department hotspots directly over the map image */}
        <svg
          viewBox={`0 0 ${COLOMBIA_MAP_WIDTH} ${COLOMBIA_MAP_HEIGHT}`}
          className="absolute inset-0 w-full h-full touch-manipulation"
          aria-label="Mapa interactivo de los departamentos de Colombia"
          role="img"
        >
          {COLOMBIA_DEPARTMENTS.map((dept) => {
            const isActive = activeDept?.id === dept.id;
            return (
              <g
                key={dept.id}
                role="button"
                tabIndex={0}
                aria-label={`${dept.name}: ${dept.educationalMessage}`}
                onMouseEnter={() => {
                  if (!isMobileView) {
                    setActiveDept(dept);
                  }
                }}
                onFocus={() => selectDepartmentImmediately(dept)}
                onPointerDown={(e) => {
                  if (e.pointerType === 'touch' || isMobileView) {
                    selectDepartmentImmediately(dept);
                  }
                }}
                onClick={() => selectDepartmentImmediately(dept)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectDepartmentImmediately(dept);
                  } else if (e.key === 'Escape' && !isMobileView) {
                    setActiveDept(null);
                  }
                }}
                className="cursor-pointer outline-none"
              >
                {dept.paths.map((d, idx) => (
                  <path
                    key={idx}
                    d={d}
                    fill={isActive ? 'rgba(56, 189, 248, 0.30)' : 'rgba(255, 255, 255, 0.001)'}
                    stroke={isActive ? '#0284C7' : 'transparent'}
                    strokeWidth={isActive ? 3 : 0}
                    strokeLinejoin="round"
                    className="transition-all duration-150"
                  />
                ))}
              </g>
            );
          })}
        </svg>

        {/* Floating Educational Tooltip */}
        {activeDept &&
          (() => {
            const pos = getTooltipPositionClasses(activeDept);
            const leftPct = (activeDept.cx / COLOMBIA_MAP_WIDTH) * 100;
            const topPct = (activeDept.cy / COLOMBIA_MAP_HEIGHT) * 100;

            return (
              <div
                role="status"
                aria-live="polite"
                className={`pointer-events-none absolute z-30 w-52 sm:w-64 max-w-[94%] rounded-xl bg-surface/95 backdrop-blur-sm border border-border-subtle border-t-2 border-t-brand shadow-md p-2.5 sm:p-3.5 transition-opacity duration-150 ${
                  pos.isHorizontalAnchored ? pos.horizontal : '-translate-x-1/2'
                } ${pos.showBelow ? 'mt-2 sm:mt-3' : '-translate-y-full -mt-2 sm:-mt-3'}`}
                style={{
                  top: `${topPct}%`,
                  ...(pos.isHorizontalAnchored ? {} : { left: `${leftPct}%` }),
                }}
              >
                <p className="text-[11px] sm:text-[11.5px] font-semibold text-brand">
                  {activeDept.capital}{' '}
                  <span aria-hidden="true" className="text-brand font-bold">
                    ·
                  </span>{' '}
                  <span className="text-brand-dark">Colombia</span>
                </p>
                <p className="font-display text-[13px] sm:text-sm font-bold text-ink mt-0.5 leading-snug">
                  {activeDept.name}
                </p>
                <p className="text-[12px] sm:text-[12.5px] text-ink-muted mt-1 sm:mt-1.5 leading-relaxed">
                  {activeDept.educationalMessage}
                </p>
              </div>
            );
          })()}
      </div>
    </div>
  );
}
