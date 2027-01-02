import 'server-only'

import type { Locale } from '@/i18n/routing'

// The existing trail artwork is inline so positioning is the only client work for the compass.
export function CompassArtwork() {
  return (
    <>
      <g>
        <defs>
          <linearGradient id="home-compass-metal4" x1="0%" y1="0%" x2="95%" y2="100%">
            <stop offset="0" stopColor="#71482b" />
            <stop offset="0.2" stopColor="#d2a15d" />
            <stop offset="0.4" stopColor="#fff0bb" />
            <stop offset="0.6" stopColor="#c89141" />
            <stop offset="0.8" stopColor="#ffe6a3" />
            <stop offset="1" stopColor="#805126" />
          </linearGradient>
          <linearGradient id="home-compass-metal6" x1="0%" y1="0%" x2="95%" y2="100%">
            <stop offset="0" stopColor="#fffcf0" />
            <stop offset="0.5" stopColor="#fff7e2" />
            <stop offset="1" stopColor="#d7cdb5" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="12" r="9" fill="none" stroke="#473225" strokeWidth="5" />
        <circle cx="60" cy="12" r="9" fill="none" stroke="#edcc88" strokeWidth="3" />
        <path d="M53 12H67V23H53Z" fill="#ba914f" stroke="#654627" strokeWidth="1.3" />
        <circle cx="60" cy="72" r="54" fill="#392e21" />
        <circle
          cx="60"
          cy="70"
          r="54"
          fill="url(#home-compass-metal4)"
          stroke="#5e3d25"
          strokeWidth="1.6"
        />
        <circle cx="60" cy="70" r="50" fill="#243c30" stroke="#fff0c8" strokeWidth="1.6" />
        <circle
          cx="60"
          cy="70"
          r="44.5"
          fill="url(#home-compass-metal6)"
          stroke="#d4aa64"
          strokeWidth="1.3"
        />
        <path
          d="M70.87 110.57L70.09 107.67M81 106.37L79.5 103.77M85.57 103.32L83.74 100.94M93.32 95.57L90.94 93.74M96.37 91L93.77 89.5M100.57 80.87L97.67 80.09M100.57 59.13L97.67 59.91M96.37 49L93.77 50.5M93.32 44.43L90.94 46.26M85.57 36.68L83.74 39.06M81 33.63L79.5 36.23M70.87 29.43L70.09 32.33M49.13 29.43L49.91 32.33M39 33.63L40.5 36.23M34.43 36.68L36.26 39.06M26.68 44.43L29.06 46.26M23.63 49L26.23 50.5M19.43 59.13L22.33 59.91M19.43 80.87L22.33 80.09M23.63 91L26.23 89.5M26.68 95.57L29.06 93.74M34.43 103.32L36.26 100.94M39 106.37L40.5 103.77M49.13 110.57L49.91 107.67"
          fill="none"
          stroke="#5b6356"
          strokeWidth="1.3"
        />
        <path
          d="M76.07 108.8L73.78 103.26M89.7 99.7L85.46 95.46M98.8 86.07L93.26 83.78M98.8 53.93L93.26 56.22M89.7 40.3L85.46 44.54M76.07 31.2L73.78 36.74M43.93 31.2L46.22 36.74M30.3 40.3L34.54 44.54M21.2 53.93L26.74 56.22M21.2 86.07L26.74 83.78M30.3 99.7L34.54 95.46M43.93 108.8L46.22 103.26"
          fill="none"
          stroke="#253e34"
          strokeWidth="1.9"
        />
        <path d="M60 66L82 48L64 70L82 92L60 74L38 92L56 70L38 48Z" fill="#bdbba1" />
        <path d="M35 70L60 65L85 70L60 75Z" fill="#738272" />
        <path
          d="M56.2 39L56.2 28.5L63.6 39L63.6 28.5 M19 65L21.5 75L25 66L28.5 75L31 65 M99 65H92V75H99M92 70H98"
          fill="none"
          stroke="#253e34"
          strokeWidth="2.4"
        />
        <path
          d="M64 101C61 98 55 99 56 103C57 106 64 104 64 108C64 112 58 112 55.8 110"
          fill="none"
          stroke="#a44805"
          strokeWidth="2.9"
        />
      </g>
      <g data-needle="" style={{ transformOrigin: '60px 70px' }}>
        <defs>
          <linearGradient id="home-compass-metal18" x1="0%" y1="0%" x2="95%" y2="100%">
            <stop offset="0" stopColor="#f8eaca" />
            <stop offset="0.3333333333333333" stopColor="#efc479" />
            <stop offset="0.6666666666666666" stopColor="#a3672c" />
            <stop offset="1" stopColor="#fada8e" />
          </linearGradient>
        </defs>
        <path d="M54 46L60 50L66 46L65 65H73L60 98L47 65H55Z" fill="#443525" />
        <path d="M55 48L60 51V66H56Z" fill="#486b5c" />
        <path d="M60 51L65 48L64 66H60Z" fill="#152c26" />
        <path d="M60 96L72 66H60Z" fill="#d85606" />
        <path d="M60 96L48 66H60Z" fill="#ff9f0c" />
        <circle
          cx="60"
          cy="70"
          r="6"
          fill="url(#home-compass-metal18)"
          stroke="#49351c"
          strokeWidth="1.7"
        />
        <circle cx="60" cy="70" r="2" fill="#253e34" />
      </g>
    </>
  )
}

const labels = {
  en: (
    <>
      <g data-cue-label="wide" stroke="#fff9e8" strokeWidth="2.3">
        <path d="M13.7 19.8Q13.8 15.1 7.9 18.8C0.9 23.8 14.7 24.6 12.2 29.5Q9.8 34.3 4.1 30.9M28.7 20.5C28.2 13.4 17.7 22.1 18.2 29.2Q18.7 36.3 29.1 28.7M32.7 17.4L32.3 30.2Q36.3 13.6 43 16.5M51.9 17.5C46.6 17 42.3 31.8 49.8 29.9C57.4 28 59.6 13.4 51.9 17.5Q49.6 18.9 51.6 20.9M67.1 25.7Q58.4 36 63.2 13.8Q66.4 0.5 66.9 10.3Q67.6 16.9 61.5 23.8M77.2 24.3Q68.8 34.7 72.7 12.3Q75.3 -1.2 76.3 8.8Q77.4 15.4 71.4 22.4M100.3 14.6Q100.7 9.7 94.5 13.7C87.1 18.9 101.1 19.4 98.3 24.3Q95.6 29.3 90 26M109.8 11.9C104.3 11.2 99.6 26.9 107.6 25.1C115.5 23.3 117.9 7.7 109.8 11.9Q107.4 13.3 109.5 15.5M121 11.7C116.2 27.7 121.7 30.9 131.4 11.4Q126.6 27.4 132.7 23.8M141 1.8Q132.8 30.1 144 19.9M135.1 11.6L145.8 8.2M151.3 0.3L147.6 23.6C152.7 10.7 158.4 3.5 157.6 15.2Q155.9 24.5 160.4 20.8" />
      </g>
      <g data-cue-label="stacked" stroke="#fff9e8" strokeWidth="2.3">
        <g>
          <path d="M13 20.6Q13.1 16 7.7 19.7C1.2 24.7 13.8 25.2 11.5 30Q9.2 34.8 4.1 31.5M27.4 19.5C26.7 12.5 16.6 21 17.3 28Q18 35.1 28 27.7M32.6 17.7L31.6 31.1Q36.3 13.7 42.8 16.7M50.8 17.4C45.6 16.7 41.7 31.5 49.1 29.8C56.5 28.1 58.4 13.4 50.8 17.4Q48.7 18.7 50.7 20.8M66.2 25.7Q58.3 36.4 62.6 14.1Q65.4 0.7 65.9 10.5Q66.6 16.9 61.1 24.1M76.2 24.6Q68.2 36.2 72 11.8Q74.5 -2.9 75.4 7.9Q76.3 15 70.7 22.7" />
          <path
            transform="translate(6 28)"
            d="M13.7 20.9Q13.8 16.1 8 20.2C1.1 25.6 14.6 25.5 12.2 30.4Q9.8 35.4 4.2 32.4M23.9 19.4C18.3 18.6 14.1 33.5 22.2 31.9C30.2 30.2 32.1 15.4 23.9 19.4Q21.6 20.6 23.8 22.8M34.7 17.9C30.8 33.7 36.6 36.4 45.2 16.8Q41.4 32.6 47.3 28.7M55.6 8.8Q47 36.7 58.3 26.7M49.6 18.3L60.3 15.2M66.7 5L62.2 28.3C68 15.4 74.5 8.2 73.4 19.7Q71.4 29.1 76.4 25.4"
          />
        </g>
      </g>
    </>
  ),
  sv: (
    <>
      <g data-cue-label="wide" stroke="#fff9e8" strokeWidth="2.3">
        <g strokeWidth="2.65">
          <g transform="translate(83 16) rotate(-4) scale(0.8059701492537316 0.9188059701492539) translate(-100.49999999999997 -13)">
            <path
              transform="translate(0 0.00) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M10 11Q10 6 5 10C-2 15 11 15 9 20Q7 24 1 21"
            />
            <path
              transform="translate(12.6 0.21) rotate(-1.57 6 14)"
              vectorEffect="none"
              d="M3 1L1 22M12 9L2 17Q5 21 12 22"
            />
            <path
              transform="translate(27.2 -0.39) rotate(-0.35 6 14)"
              vectorEffect="none"
              d="M2 9L1 22Q6 6 12 10"
            />
            <path
              transform="translate(40.8 0.50) rotate(2.03 6 14)"
              vectorEffect="none"
              d="M8 10C2 8 -2 23 6 22C13 21 14 7 8 10Q6 11 8 13"
            />
            <path
              transform="translate(55.4 -0.52) rotate(-2.30 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(66 0.44) rotate(0.98 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(76.6 -0.29) rotate(1.02 6 14)"
              vectorEffect="none"
              d="M11 11C8 3 -2 17 2 21Q5 24 11 11Q8 25 13 20"
            />
            <path
              transform="translate(100.79999999999998 0.13) rotate(2.00 6 14)"
              vectorEffect="none"
              d="M10 11Q10 6 5 10C-2 15 11 15 9 20Q7 24 1 21"
            />
            <path
              transform="translate(113.39999999999998 -0.33) rotate(-0.31 6 14)"
              vectorEffect="none"
              d="M8 10C2 8 -2 23 6 22C13 21 14 7 8 10Q6 11 8 13M4.5 6l.4 -1M9.5 6l.4 -1"
            />
            <path
              transform="translate(127.99999999999997 0.46) rotate(-1.60 6 14)"
              vectorEffect="none"
              d="M11 12C8 4 -2 16 2 21Q6 24 13 1Q8 26 13 20"
            />
            <path
              transform="translate(143.59999999999997 -0.52) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M1 17C12 15 13 5 7 9C-2 14 0 28 12 19"
            />
            <path
              transform="translate(158.19999999999996 0.48) rotate(-1.54 6 14)"
              vectorEffect="none"
              d="M2 9L1 22Q6 6 12 10"
            />
            <path
              transform="translate(171.79999999999995 -0.36) rotate(-0.39 6 14)"
              vectorEffect="none"
              d="M3 10C-1 25 5 27 12 10Q9 25 14 20"
            />
            <path
              transform="translate(187.39999999999995 0.17) rotate(2.05 6 14)"
              vectorEffect="none"
              d="M7 2Q-1 28 11 20M1 12L11 9"
            />
          </g>
        </g>
      </g>
      <g data-cue-label="stacked" stroke="#fff9e8" strokeWidth="2.3">
        <g strokeWidth="2.65">
          <g transform="translate(45 14) rotate(-4) scale(0.9219088937093277 1.02) translate(-46.099999999999994 -13)">
            <path
              transform="translate(0 0.00) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M10 11Q10 6 5 10C-2 15 11 15 9 20Q7 24 1 21"
            />
            <path
              transform="translate(12.6 0.21) rotate(-1.57 6 14)"
              vectorEffect="none"
              d="M3 1L1 22M12 9L2 17Q5 21 12 22"
            />
            <path
              transform="translate(27.2 -0.39) rotate(-0.35 6 14)"
              vectorEffect="none"
              d="M2 9L1 22Q6 6 12 10"
            />
            <path
              transform="translate(40.8 0.50) rotate(2.03 6 14)"
              vectorEffect="none"
              d="M8 10C2 8 -2 23 6 22C13 21 14 7 8 10Q6 11 8 13"
            />
            <path
              transform="translate(55.4 -0.52) rotate(-2.30 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(66 0.44) rotate(0.98 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(76.6 -0.29) rotate(1.02 6 14)"
              vectorEffect="none"
              d="M11 11C8 3 -2 17 2 21Q5 24 11 11Q8 25 13 20"
            />
          </g>
          <g transform="translate(45 48) rotate(-4) scale(0.848303393213573 0.9670658682634731) translate(-50.099999999999994 -13)">
            <path
              transform="translate(0 0.00) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M10 11Q10 6 5 10C-2 15 11 15 9 20Q7 24 1 21"
            />
            <path
              transform="translate(12.6 0.21) rotate(-1.57 6 14)"
              vectorEffect="none"
              d="M8 10C2 8 -2 23 6 22C13 21 14 7 8 10Q6 11 8 13M4.5 6l.4 -1M9.5 6l.4 -1"
            />
            <path
              transform="translate(27.2 -0.39) rotate(-0.35 6 14)"
              vectorEffect="none"
              d="M11 12C8 4 -2 16 2 21Q6 24 13 1Q8 26 13 20"
            />
            <path
              transform="translate(42.8 0.50) rotate(2.03 6 14)"
              vectorEffect="none"
              d="M1 17C12 15 13 5 7 9C-2 14 0 28 12 19"
            />
            <path
              transform="translate(57.4 -0.52) rotate(-2.30 6 14)"
              vectorEffect="none"
              d="M2 9L1 22Q6 6 12 10"
            />
            <path
              transform="translate(71 0.44) rotate(0.98 6 14)"
              vectorEffect="none"
              d="M3 10C-1 25 5 27 12 10Q9 25 14 20"
            />
            <path
              transform="translate(86.6 -0.29) rotate(1.02 6 14)"
              vectorEffect="none"
              d="M7 2Q-1 28 11 20M1 12L11 9"
            />
          </g>
        </g>
      </g>
    </>
  ),
  cs: (
    <>
      <g data-cue-label="wide" stroke="#fff9e8" strokeWidth="2.3">
        <g strokeWidth="2.65">
          <g transform="translate(83 16) rotate(-4) scale(0.8950276243093925 1.0203314917127073) translate(-90.49999999999997 -13)">
            <path
              transform="translate(0 0.00) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M10 11Q10 6 5 10C-2 15 11 15 9 20Q7 24 1 21"
            />
            <path
              transform="translate(12.6 0.21) rotate(-1.57 6 14)"
              vectorEffect="none"
              d="M11 11C10 4 0 12 1 19Q2 25 12 19"
            />
            <path
              transform="translate(27.2 -0.39) rotate(-0.35 6 14)"
              vectorEffect="none"
              d="M2 9L1 22Q6 6 12 10"
            />
            <path
              transform="translate(40.8 0.50) rotate(2.03 6 14)"
              vectorEffect="none"
              d="M8 10C2 8 -2 23 6 22C13 21 14 7 8 10Q6 11 8 13"
            />
            <path
              transform="translate(55.4 -0.52) rotate(-2.30 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(66 0.44) rotate(0.98 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(76.6 -0.29) rotate(1.02 6 14)"
              vectorEffect="none"
              d="M3 10C-1 25 5 27 12 10Q9 25 14 20"
            />
            <path
              transform="translate(92.19999999999999 0.09) rotate(-2.31 6 14)"
              vectorEffect="none"
              d="M5 10Q5 36 -4 30M5 4L5.5 3"
            />
            <path
              transform="translate(109.39999999999998 -0.33) rotate(-0.31 6 14)"
              vectorEffect="none"
              d="M2 9L1 22C5 10 12 2 11 14Q9 24 14 20"
            />
            <path
              transform="translate(124.99999999999997 0.46) rotate(-1.60 6 14)"
              vectorEffect="none"
              d="M11 11C8 3 -2 17 2 21Q5 24 11 11Q8 25 13 20"
            />
            <path
              transform="translate(149.19999999999996 0.48) rotate(-1.54 6 14)"
              vectorEffect="none"
              d="M5 10Q5 36 -4 30M5 4L5.5 3"
            />
            <path
              transform="translate(157.79999999999995 -0.36) rotate(-0.39 6 14)"
              vectorEffect="none"
              d="M2 10Q0 24 5 20M3 4L3.4 3"
            />
            <path
              transform="translate(165.39999999999995 0.17) rotate(2.05 6 14)"
              vectorEffect="none"
              d="M5 1L1 22C6 10 12 4 11 15Q10 23 14 20"
            />
          </g>
        </g>
      </g>
      <g data-cue-label="stacked" stroke="#fff9e8" strokeWidth="2.3">
        <g strokeWidth="2.65">
          <g transform="translate(45 14) rotate(-4) scale(0.8432539682539684 0.9613095238095238) translate(-50.39999999999999 -13)">
            <path
              transform="translate(0 0.00) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M10 11Q10 6 5 10C-2 15 11 15 9 20Q7 24 1 21"
            />
            <path
              transform="translate(12.6 0.21) rotate(-1.57 6 14)"
              vectorEffect="none"
              d="M11 11C10 4 0 12 1 19Q2 25 12 19"
            />
            <path
              transform="translate(27.2 -0.39) rotate(-0.35 6 14)"
              vectorEffect="none"
              d="M2 9L1 22Q6 6 12 10"
            />
            <path
              transform="translate(40.8 0.50) rotate(2.03 6 14)"
              vectorEffect="none"
              d="M8 10C2 8 -2 23 6 22C13 21 14 7 8 10Q6 11 8 13"
            />
            <path
              transform="translate(55.4 -0.52) rotate(-2.30 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(66 0.44) rotate(0.98 6 14)"
              vectorEffect="none"
              d="M8 20Q-1 28 3 8Q6 -4 6 4Q6 11 2 18"
            />
            <path
              transform="translate(76.6 -0.29) rotate(1.02 6 14)"
              vectorEffect="none"
              d="M3 10C-1 25 5 27 12 10Q9 25 14 20"
            />
            <path
              transform="translate(92.19999999999999 0.09) rotate(-2.31 6 14)"
              vectorEffect="none"
              d="M5 10Q5 36 -4 30M5 4L5.5 3"
            />
          </g>
          <g transform="translate(45 48) rotate(-4) scale(1.03 1.03) translate(-35.8 -13)">
            <path
              transform="translate(0 0.00) rotate(2.40 6 14)"
              vectorEffect="none"
              d="M2 9L1 22C5 10 12 2 11 14Q9 24 14 20"
            />
            <path
              transform="translate(15.6 0.21) rotate(-1.57 6 14)"
              vectorEffect="none"
              d="M11 11C8 3 -2 17 2 21Q5 24 11 11Q8 25 13 20"
            />
            <path
              transform="translate(39.8 0.50) rotate(2.03 6 14)"
              vectorEffect="none"
              d="M5 10Q5 36 -4 30M5 4L5.5 3"
            />
            <path
              transform="translate(48.4 -0.52) rotate(-2.30 6 14)"
              vectorEffect="none"
              d="M2 10Q0 24 5 20M3 4L3.4 3"
            />
            <path
              transform="translate(56 0.44) rotate(0.98 6 14)"
              vectorEffect="none"
              d="M5 1L1 22C6 10 12 4 11 15Q10 23 14 20"
            />
          </g>
        </g>
      </g>
    </>
  ),
}

export function TrailCueLabel({ locale }: { locale: Locale }) {
  return labels[locale]
}
