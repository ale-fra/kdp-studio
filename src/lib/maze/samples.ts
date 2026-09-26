export type Sample = {
  id: string;
  name: string;
  svg: string;
};

const xmlns = `xmlns="http://www.w3.org/2000/svg"`;

export const SAMPLES: Sample[] = [
  {
    id: "pesce",
    name: "Pesce",
    svg: `<svg ${xmlns} viewBox="0 0 480 260">
      <path fill="#172433" d="M68 138 C68 78 150 48 236 86 C292 52 352 62 378 104 C404 78 446 96 438 132 C446 168 404 186 378 162 C352 206 292 214 236 182 C150 220 68 198 68 138 Z"/>
    </svg>`,
  },
  {
    id: "ciambella",
    name: "Ciambella",
    svg: `<svg ${xmlns} viewBox="0 0 400 400">
      <path fill="#172433" fill-rule="evenodd" d="M200 36 A164 164 0 1 0 200.1 36 Z M200 118 A82 82 0 1 1 199.9 118 Z"/>
    </svg>`,
  },
  {
    id: "tagliato",
    name: "Tagliato",
    svg: `<svg ${xmlns} viewBox="0 0 320 320">
      <circle cx="160" cy="160" r="132" fill="#172433"/>
      <line x1="28" y1="160" x2="292" y2="160" stroke="#172433" stroke-width="16" stroke-linecap="round"/>
    </svg>`,
  },
  {
    id: "stella",
    name: "Stella",
    svg: `<svg ${xmlns} viewBox="0 0 320 320">
      <path fill="#172433" d="M160 24 198 116 296 122 220 184 246 280 160 226 74 280 100 184 24 122 122 116Z"/>
    </svg>`,
  },
];
