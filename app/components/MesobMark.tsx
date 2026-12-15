/**
 * The logo: an open, colourful mesob (መሶብ) with its name written on the bowl. The lid lifts
 * open when the page loads (see .mesob-mark in globals.css). app/icon.svg is the same
 * drawing without the name, which is too small to read in a browser tab.
 */
export default function MesobMark() {
  return (
    <svg className="mesob-mark" viewBox="0 -32 136 154" aria-hidden="true">
      <ellipse cx="64" cy="55" rx="54" ry="9" fill="#5b1430"/>
      <circle cx="32" cy="50" r="8" fill="#ffc021"/>
      <circle cx="32" cy="50" r="3.04" fill="#fff4d6"/>
      <circle cx="47" cy="46" r="9" fill="#d4267f"/>
      <circle cx="47" cy="46" r="3.42" fill="#fff4d6"/>
      <circle cx="64" cy="44" r="10" fill="#12a35a"/>
      <circle cx="64" cy="44" r="3.8" fill="#fff4d6"/>
      <circle cx="81" cy="46" r="9" fill="#ff7a1a"/>
      <circle cx="81" cy="46" r="3.42" fill="#fff4d6"/>
      <circle cx="96" cy="50" r="8" fill="#1677d2"/>
      <circle cx="96" cy="50" r="3.04" fill="#fff4d6"/>
      <clipPath id="mesob-mark-bowl">
      <path d="M10 55C12 84 32 101 48 103H80C96 101 116 84 118 55Z"/>
      </clipPath>
      <g clipPath="url(#mesob-mark-bowl)">
      <rect x="8" y="54" width="112" height="50" fill="#e0243a"/>
      <rect x="8" y="54" width="112" height="9" fill="#ffc021"/>
      <path d="M8 61L12 56L16 61L20 56L24 61L28 56L32 61L36 56L40 61L44 56L48 61L52 56L56 61L60 56L64 61L68 56L72 61L76 56L80 61L84 56L88 61L92 56L96 61L100 56L104 61L108 56L112 61L116 56L120 61" fill="none" stroke="#12a35a" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round"/>
      <rect x="8" y="93" width="112" height="5" fill="#ffc021"/>
      <rect x="8" y="98" width="112" height="6" fill="#12a35a"/>
      </g>
      <path d="M48 103H80L84 108H44Z" fill="#1677d2"/>
      <path d="M44 108H84L89 113H39Z" fill="#ffc021"/>
      <path d="M39 113H89L95 120H33Z" fill="#d4267f"/>
      <text x="64" y="87" textAnchor="middle" lang="am">መሶብ</text>
      <g className="mesob-mark-lid"><g transform="translate(9 -3) rotate(13 64 22)"><path d="M62.9 -17H65.1L74.1 -9H53.9Z" fill="#d4267f"/>
      <path d="M53.9 -9H74.1L80.9 -3H47.1Z" fill="#ffc021"/>
      <path d="M47.1 -3H80.9L91 6H37Z" fill="#12a35a"/>
      <path d="M37 6H91L97.8 12H30.3Z" fill="#ff7a1a"/>
      <path d="M30.3 12H97.8L109 22H19Z" fill="#7a2fb5"/>
      <path d="M52 3.2L56 -0.8L60 3.2L64 -0.8L68 3.2L72 -0.8L76 3.2" fill="none" stroke="#fff4d6" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"/>
      <path d="M34 19.3L39 14.3L44 19.3L49 14.3L54 19.3L59 14.3L64 19.3L69 14.3L74 19.3L79 14.3L84 19.3L89 14.3L94 19.3" fill="none" stroke="#ffc021" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round"/>
      <rect x="16" y="20.5" width="96" height="6.5" rx="3.2" fill="#e0243a"/>
      <circle cx="64" cy="-19" r="5" fill="#1677d2"/></g></g>
    </svg>
  );
}
