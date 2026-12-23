import type { ReactNode } from "react";

/**
 * Colour drawings for the register's category tiles, picked from words in the
 * category's name (English or Bangla, staff type them freely, so common
 * misspellings count too). No match: the tile shows a product photo.
 */

export type ArtKind = "jersey" | "tshirt" | "shirt" | "shorts" | "trouser" | "racket" | "shuttle" | "badminton" | "bat" | "cricket" | "football" | "boot" | "gloves" | "bag" | "box";

/** First match wins: "badminton accessories" is gear, "badminton racket" a racket, "racket bat" a racket. */
const WORDS: [RegExp, ArtKind][] = [
  [/badminton.*(acces|gear|kit)|ব্যাডমিন্টন.*(এক্সেস|সামগ্রী)/, "badminton"],
  [/cricket.*(acces|gear|kit|ball)|ক্রিকেট.*(এক্সেস|সামগ্রী|বল)/, "cricket"],
  [/shutt|(^|\s)c(o|oc)ck|ecock|শাটল/, "shuttle"],
  [/racket|racquet|র‍্যাকেট|র্যাকেট/, "racket"],
  [/glove|গ্লাভ/, "gloves"],
  [/boot|shoe|বুট|জুতা/, "boot"],
  [/football|soccer|ফুটবল/, "football"],
  [/\bbats?\b|ব্যাট/, "bat"],
  [/cricket|ক্রিকেট/, "cricket"],
  [/badminton|ব্যাডমিন্টন/, "badminton"],
  [/jers[ei]y|জার্সি/, "jersey"],
  [/t.?shirt|\btee\b|টি.?শার্ট/, "tshirt"],
  [/shirt|polo|শার্ট|পোলো/, "shirt"],
  [/trous|track|jogger|ট্রাউজার/, "trouser"],
  [/pant|short|প্যান্ট/, "shorts"],
  [/acces|bag|এক্সেসরি|ব্যাগ/, "bag"],
];
export const artOf = (name: string): ArtKind | null => WORDS.find(([re]) => re.test(name.toLowerCase()))?.[1] ?? null;

const TINT: Record<ArtKind, string> = {
  jersey: "#fde8e8", tshirt: "#e3eefc", shirt: "#e6f4ea", shorts: "#ece9fb", trouser: "#e7ebf0", racket: "#fff3d6", shuttle: "#e2f3f8", badminton: "#fff3d6",
  bat: "#fbeedd", cricket: "#fbe6e4", football: "#e3f4e6", boot: "#fdeadb", gloves: "#e3f4e6", bag: "#e4ecfa", box: "#f3eee4",
};

const K = "#1d2733"; // outline
const line = { stroke: K, strokeWidth: 1.6, strokeLinejoin: "round", strokeLinecap: "round" } as const;

const Shuttle = () => (
  <g>
    <path d="M-7 5L-13-13l5 2.500L-4-15l4 3 4-3 4 4.500 5-2.500L7 5z" fill="#fff" {...line} />
    <path d="M-3.500 5L-6-11M3.500 5L6-11M0 5v-16M-9.500-4.500h19" fill="none" stroke="#8fa0ae" strokeWidth="1.200" />
    <path d="M-7 5H7v3a7 6 0 0 1-14 0z" fill="#e33b3b" {...line} />
  </g>
);
const Racket = () => (
  <g>
    <path d="M0 14v11" stroke={K} strokeWidth="4.500" strokeLinecap="round" />
    <path d="M0 14v11" stroke="#9aa7b3" strokeWidth="2" />
    <path d="M0 27v13" stroke={K} strokeWidth="7.500" strokeLinecap="round" />
    <path d="M0 27v13" stroke="#f2a71b" strokeWidth="4.600" strokeLinecap="round" />
    <ellipse cx="0" cy="-3" rx="13.500" ry="17" fill="#fff" stroke={K} strokeWidth="5" />
    <path d="M-10-12h20M-12.500-6.500h25M-13-1h26M-12 4.500h24M-9 10H9M-8-17V11M-4-19V13M0-20V14M4-19V13M8-17V11" stroke="#b9c4cd" strokeWidth="0.900" />
    <ellipse cx="0" cy="-3" rx="13.500" ry="17" fill="none" stroke="#e33b3b" strokeWidth="2.400" />
  </g>
);
const Bat = () => (
  <g>
    <path d="M0-25v13" stroke={K} strokeWidth="7" strokeLinecap="round" />
    <path d="M0-25v13" stroke="#2563c9" strokeWidth="4.200" strokeLinecap="round" />
    <path d="M-7-10Q0-15 7-10V21q0 5-7 5t-7-5z" fill="#f2d49b" {...line} />
    <path d="M0-11V25" stroke="#c99a55" strokeWidth="1.500" />
    <path d="M-7-2H7v9H-7z" fill="#e33b3b" stroke={K} strokeWidth="1.100" />
  </g>
);
const CricketBall = () => (
  <g>
    <circle r="8.500" fill="#c8202f" {...line} />
    <path d="M-3.500-7.500q6.500 7.500 0 15M0-8.300q6 8.300 0 16.600" fill="none" stroke="#fbe3c4" strokeWidth="1.300" strokeDasharray="1.800 1.500" />
  </g>
);
const Football = () => (
  <g>
    <circle r="15" fill="#fff" {...line} />
    <path d="M0-6l5.700 4.100-2.200 6.700h-7l-2.200-6.700z" fill={K} />
    <path d="M0-6v-8.500M5.700-1.900l8-2.800M3.500 4.800l5 7M-3.500 4.800l-5 7M-5.700-1.900l-8-2.800" stroke={K} strokeWidth="1.500" />
    <path d="M-4.500-14.200L0-11l4.500-3.200M14.500-3.500L11 0l2.500 5.500M9.500 11.500L5 10.500l-1.500 4M-9.500 11.500l4.500-1 1.500 4M-14.500-3.500L-11 0l-2.500 5.500" fill={K} stroke={K} strokeWidth="1" />
  </g>
);
const Glove = () => (
  <g>
    <path d="M-10 20v-9q-6-6-8-11 1-3.500 4.500-1.500L-9 4v-19q0-3 2.700-3t2.700 3v10-13q0-3 2.800-3t2.800 3v13-11q0-3 2.700-3t2.700 3V-2v-7q0-2.800 2.500-2.800t2.500 2.800V6Q11 11 9 13v7z" fill="#1fa35b" {...line} />
    <path d="M-10.500 15h20v7h-20z" fill="#fff" {...line} />
    <path d="M-6 3Q0-2 8 3" fill="none" stroke="#fff" strokeWidth="2.200" strokeLinecap="round" />
  </g>
);
/** Body and sleeves of every top; 60 wide, centred on 0,0. */
const TOP = "M-9-22l-12 4q-5 2-7 7l-5 13 11 5 4-9v23q0 2.500 2.500 2.500h31q2.500 0 2.500-2.500V-2l4 9 11-5-5-13q-2-5-7-7l-12-4q-9 7-18 0z";

function draw(kind: ArtKind): ReactNode {
  switch (kind) {
    case "jersey":
      return (
        <g transform="translate(40 30)">
          <path d={TOP} fill="#d3182c" {...line} />
          <path d="M-10-16v39h5v-40zM5-17v40h5v-39z" fill="#1d3f94" />
          <path d="M-9-22q9 7 18 0" fill="none" stroke="#fff" strokeWidth="2.600" />
          <text y="13" textAnchor="middle" fontSize="19" fontWeight="800" fill="#fff" stroke={K} strokeWidth="2.400" paintOrder="stroke" fontFamily="var(--font-oswald), sans-serif">10</text>
        </g>
      );
    case "tshirt":
      return (
        <g transform="translate(40 30)">
          <path d={TOP} fill="#2f7de1" {...line} />
          <path d="M-9-22q9 10 18 0" fill="none" stroke="#17519c" strokeWidth="2.600" />
          <path d="M-8-3H8v9H-8z" fill="#fff" opacity="0.9" />
        </g>
      );
    case "shirt":
      return (
        <g transform="translate(40 30)">
          <path d={TOP} fill="#2f9e62" {...line} />
          <path d="M0-16V-2" stroke="#fff" strokeWidth="4" />
          <path d="M0-13v.1M0-8v.1M0-4v.1" stroke={K} strokeWidth="2" strokeLinecap="round" />
          <path d="M-9-22l3 9 6-5 6 5 3-9q-9 5-18 0z" fill="#fff" {...line} />
        </g>
      );
    case "shorts":
      return (
        <g transform="translate(40 30)">
          <path d="M-19-18h38l7 34-20 4L0-1-6 20l-20-4z" fill="#5b45c9" {...line} />
          <path d="M-19-18h38l1 6h-40z" fill="#fff" {...line} />
          <path d="M-20-10l-4 25M20-10l4 25" stroke="#fff" strokeWidth="2.400" />
          <path d="M-2-12l-2 8M2-12l2 8" stroke={K} strokeWidth="1.300" strokeLinecap="round" />
        </g>
      );
    case "trouser":
      return (
        <g transform="translate(40 30)">
          <path d="M-13-25h26l4 50H4L0-6-4 25h-13z" fill="#2b3747" {...line} />
          <path d="M-13-25h26v5h-26z" fill="#9aa7b3" {...line} />
          <path d="M-12.500-17L-14.500 24M12.500-17l2 41" stroke="#fff" strokeWidth="2" />
        </g>
      );
    case "racket":
      return <g transform="translate(40 25) rotate(38) scale(0.86)"><Racket /></g>;
    case "shuttle":
      return <g transform="translate(40 31) rotate(24) scale(1.55)"><Shuttle /></g>;
    case "badminton":
      return (
        <>
          <g transform="translate(31 24) rotate(-32) scale(0.78)"><Racket /></g>
          <g transform="translate(58 38) rotate(20) scale(0.95)"><Shuttle /></g>
        </>
      );
    case "bat":
      return (
        <>
          <g transform="translate(37 30) rotate(36)"><Bat /></g>
          <g transform="translate(58 44) scale(0.85)"><CricketBall /></g>
        </>
      );
    case "cricket":
      return (
        <>
          <path d="M20 14v38M29 14v38M38 14v38" stroke={K} strokeWidth="6" strokeLinecap="round" />
          <path d="M20 14v38M29 14v38M38 14v38" stroke="#f2c879" strokeWidth="3.200" strokeLinecap="round" />
          <path d="M19 10h9M30 10h9" stroke={K} strokeWidth="4" strokeLinecap="round" />
          <path d="M19 10h9M30 10h9" stroke="#e8a63c" strokeWidth="1.800" strokeLinecap="round" />
          <g transform="translate(57 40) scale(1.35)"><CricketBall /></g>
        </>
      );
    case "football":
      return (
        <>
          <g transform="translate(29 32)"><Football /></g>
          <g transform="translate(59 32) scale(0.82)"><Glove /></g>
        </>
      );
    case "gloves":
      return <g transform="translate(41 30) scale(1.15)"><Glove /></g>;
    case "boot":
      return (
        <g transform="translate(40 30)">
          <path d="M-24-14h15q3 9 12 11l14 4q9 3 9 10h-50z" fill="#f2701b" {...line} />
          <path d="M-24 11h50v4h-50z" fill="#fff" {...line} />
          <path d="M-19 15v5M-10 15v5M6 15v5M15 15v5" stroke={K} strokeWidth="4" strokeLinecap="round" />
          <path d="M-6-6l5-4M0-2l5-4M7 0l4-4" stroke="#fff" strokeWidth="2.400" strokeLinecap="round" />
        </g>
      );
    case "bag":
      return (
        <g transform="translate(40 32)">
          <path d="M-13-8v-6q0-8 13-8t13 8v6" fill="none" stroke={K} strokeWidth="5.500" />
          <path d="M-13-8v-6q0-8 13-8t13 8v6" fill="none" stroke="#f5b81c" strokeWidth="2.800" />
          <rect x="-28" y="-9" width="56" height="28" rx="9" fill="#2456b8" {...line} />
          <path d="M-14-9v28M14-9v28" stroke="#f5b81c" strokeWidth="4" />
          <path d="M-22-3h44" stroke="#fff" strokeWidth="1.800" strokeDasharray="3 2" />
          <rect x="-9" y="3" width="18" height="10" rx="2.500" fill="#fff" {...line} />
        </g>
      );
    case "box":
      return (
        <g transform="translate(40 31)">
          <path d="M-22-9L0-18l22 9v22L0 22l-22-9z" fill="#dfb77c" {...line} />
          <path d="M-22-9L0 0l22-9M0 0v22" fill="none" {...line} />
          <path d="M-11-13.500L11-4.500v7" fill="none" stroke="#fff" strokeWidth="3" />
        </g>
      );
  }
}

export function CategoryArt({ kind }: { kind: ArtKind }) {
  return (
    <svg viewBox="0 0 80 60" className="w-full h-full" style={{ background: TINT[kind] }} aria-hidden focusable="false">
      {draw(kind)}
    </svg>
  );
}
