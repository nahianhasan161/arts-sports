import { useId } from "react";

/**
 * Drawings in front of the sport page's hero photos. Decorative inline SVG
 * (illustration colours, not theme colours). `.sl-move` is the part that
 * moves (sport-hero.css).
 */

export function RacketAndShuttle() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const strings = Array.from({ length: 11 }, (_, i) => 18 + i * 8.4);
  return (
    <>
      <svg viewBox="0 0 120 330" className="sl-racket" focusable="false">
        <defs>
          <clipPath id={`${id}h`}>
            <ellipse cx="60" cy="72" rx="46" ry="60" />
          </clipPath>
          <linearGradient id={`${id}f`} x1="0" x2="1">
            <stop offset="0" stopColor="#ff6b57" />
            <stop offset=".5" stopColor="#d92b2b" />
            <stop offset="1" stopColor="#8f1219" />
          </linearGradient>
          <linearGradient id={`${id}s`} x1="0" x2="1">
            <stop offset="0" stopColor="#e8eef4" />
            <stop offset=".45" stopColor="#8d9aa8" />
            <stop offset="1" stopColor="#4d5865" />
          </linearGradient>
        </defs>
        <g clipPath={`url(#${id}h)`} stroke="#f5f9fc" strokeOpacity=".9" strokeWidth="1">
          <rect x="10" y="8" width="100" height="130" fill="#fff" fillOpacity=".1" stroke="none" />
          {strings.map((x) => (
            <path key={x} d={`M${x} 8V136`} />
          ))}
          {Array.from({ length: 15 }, (_, i) => (
            <path key={i} d={`M10 ${14 + i * 8.4}H110`} />
          ))}
        </g>
        <ellipse cx="60" cy="72" rx="49" ry="63" fill="none" stroke={`url(#${id}f)`} strokeWidth="7" />
        <path d="M22 44Q34 14 60 11" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
        <path d="M50 133h20l-6 15h-8z" fill="#8f1219" />
        <rect x="57" y="144" width="6" height="104" fill={`url(#${id}s)`} />
        <path d="M54 240h12l3 12H51z" fill="#20262e" />
        <rect x="50" y="250" width="20" height="76" rx="5" fill="#f4efe2" />
        {Array.from({ length: 7 }, (_, i) => (
          <path key={i} d={`M50 ${262 + i * 10}l20-7`} stroke="#b9ad90" strokeWidth="1.5" />
        ))}
        <rect x="48.500" y="320" width="23" height="8" rx="3" fill="#20262e" />
      </svg>
      <svg viewBox="0 0 90 110" className="sl-move sl-shuttle" focusable="false">
        <path d="M6 10l14 6 12-11 13 10L58 5l12 11 14-6-24 68H30z" fill="#fff" stroke="#6b7a89" strokeWidth="1.500" strokeLinejoin="round" />
        <path d="M20 16l15 62M32 5l8 73M45 15v63M58 5l-8 73M70 16L55 78" fill="none" stroke="#9aa8b5" strokeWidth="1.500" />
        <path d="M18 42q27 8 54 0M24 58q21 7 42 0" fill="none" stroke="#6b7a89" strokeWidth="2" />
        <path d="M30 76h30v8q0 21-15 21T30 84z" fill="#f3ead4" stroke="#a08c5f" strokeWidth="1.500" />
        <path d="M30 78h30v7H30z" fill="#1c6b46" />
      </svg>
    </>
  );
}

export function BatAndBall() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <>
      <svg viewBox="0 0 90 340" className="sl-bat" focusable="false">
        <defs>
          <linearGradient id={`${id}w`} x1="0" x2="1">
            <stop offset="0" stopColor="#f9ebcb" />
            <stop offset=".62" stopColor="#ecd09a" />
            <stop offset=".82" stopColor="#dcb476" />
            <stop offset=".83" stopColor="#b98441" />
            <stop offset="1" stopColor="#99692c" />
          </linearGradient>
          <linearGradient id={`${id}g`} x1="0" x2="1">
            <stop offset="0" stopColor="#3b7ddd" />
            <stop offset="1" stopColor="#12336f" />
          </linearGradient>
        </defs>
        <path d="M36 104Q34 122 18 128Q14 130 14 138V312Q16 334 45 334T76 312V138Q76 130 72 128Q56 122 54 104z" fill={`url(#${id}w)`} stroke="#7d5423" strokeWidth="1.500" />
        <path d="M26 142V318M38 150V326M50 146V324" stroke="#b9853f" strokeOpacity=".3" strokeWidth="1.500" />
        <path d="M38 104h14l-7 46z" fill="#d9ad69" stroke="#a87536" />
        <path d="M14 176l48-16v18l-48 16zM14 204l48-16v8l-48 16z" fill="#c92c3d" />
        <path d="M14 286h62v9H14z" fill="#0f6b3c" />
        <rect x="35" y="4" width="20" height="104" rx="7" fill={`url(#${id}g)`} />
        {Array.from({ length: 11 }, (_, i) => (
          <path key={i} d={`M35 ${14 + i * 8.500}l20 5`} stroke="#0b2350" strokeOpacity=".7" strokeWidth="2" />
        ))}
      </svg>
      <svg viewBox="0 0 80 80" className="sl-move sl-cricket-ball" focusable="false">
        <defs>
          <radialGradient id={`${id}b`} cx=".34" cy=".28" r=".85">
            <stop offset="0" stopColor="#f0606c" />
            <stop offset=".45" stopColor="#b91c2e" />
            <stop offset="1" stopColor="#5f0a16" />
          </radialGradient>
        </defs>
        <circle cx="40" cy="40" r="37" fill={`url(#${id}b)`} />
        <path d="M24 7q20 33 4 68M32 4q20 36 4 73" fill="none" stroke="#f6e2bd" strokeWidth="2.500" strokeDasharray="4 3" />
        <path d="M28 5q20 35 4 71" fill="none" stroke="#f6e2bd" strokeOpacity=".7" strokeWidth="1.500" />
      </svg>
    </>
  );
}
