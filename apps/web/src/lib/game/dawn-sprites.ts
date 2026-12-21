/**
 * Hand-crafted 16-bit Gothic Pixel Art sprite atlas inspired by 20 Minutes Till Dawn.
 * Every sprite uses a uniform integer pixel scale (PIXEL = 3) for crisp, zero-mixel
 * 60 FPS rendering with pre-baked offscreen canvases.
 */

export const PIXEL_SCALE = 3;

export interface DawnSpriteAtlas {
  supported: boolean;
  hunter: [HTMLCanvasElement, HTMLCanvasElement];
  weaponRevolver: HTMLCanvasElement;
  weaponShotgun: HTMLCanvasElement;
  weaponCrossbow: HTMLCanvasElement;
  crawler: [HTMLCanvasElement, HTMLCanvasElement];
  crawlerFlash: [HTMLCanvasElement, HTMLCanvasElement];
  eye: [HTMLCanvasElement, HTMLCanvasElement];
  eyeFlash: [HTMLCanvasElement, HTMLCanvasElement];
  brute: [HTMLCanvasElement, HTMLCanvasElement];
  bruteFlash: [HTMLCanvasElement, HTMLCanvasElement];
  boss: [HTMLCanvasElement, HTMLCanvasElement];
  bossFlash: [HTMLCanvasElement, HTMLCanvasElement];
  gemSmall: HTMLCanvasElement;
  gemMedium: HTMLCanvasElement;
  gemLarge: HTMLCanvasElement;
  heart: HTMLCanvasElement;
  blade: HTMLCanvasElement;
  treeDead: HTMLCanvasElement;
  treePine: HTMLCanvasElement;
  tombstone: HTMLCanvasElement;
  grassTuft: HTMLCanvasElement;
  skullProp: HTMLCanvasElement;
  mushroomProp: HTMLCanvasElement;
  runeStone: HTMLCanvasElement;
}

export interface DawnPreviewUrls {
  hunter: string;
  revolver: string;
  shotgun: string;
  crossbow: string;
}

function bakePixelSprite(
  rows: readonly string[],
  palette: Record<string, string>,
  scale: number = PIXEL_SCALE,
  forceColor?: string
): { canvas: HTMLCanvasElement; supported: boolean } {
  const h = rows.length;
  const w = Math.max(1, ...rows.map((r) => r.length));
  const canvas = document.createElement("canvas");
  canvas.width = w * scale;
  canvas.height = h * scale;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  if (!ctx) return { canvas, supported: false };

  for (let y = 0; y < h; y += 1) {
    const row = rows[y];
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x];
      if (ch === "." || ch === " ") continue;
      const color = forceColor ?? palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return { canvas, supported: true };
}

// ============================================================================
// 1. NIGHT HUNTER (Pointed Gothic Hat + Pale Ivory Trim + Flowing Crimson Scarf)
// ============================================================================
const HUNTER_PALETTE: Record<string, string> = {
  o: "#07090e", // crisp ink outline
  h: "#263142", // hat dark slate
  H: "#445772", // hat moonlit highlight
  i: "#f2e9dc", // iconic pale ivory trim/hair
  g: "#fbbf24", // golden hat buckle
  s: "#fef08a", // glowing hunter eyes
  f: "#141a24", // face shadow
  r: "#d91b42", // crimson scarf
  R: "#ff5c7a", // scarf moonlit highlight
  c: "#1f2937", // trenchcoat
  C: "#344459", // coat rim highlight
  b: "#0d121a", // boots
};

const HUNTER_F1 = [
  ".....oooo.....",
  "....ohHHho....",
  "...oohHHhoo...",
  "...ohhhhhho...",
  ".ooohiggghooo.",
  "ohhhhhhhhhhhho",
  ".ooooffffoooo.",
  "...offsfsfo...",
  "..ooRRRRRRoo..",
  ".orrrRRRRrrro.",
  ".orooCCCCooro.",
  "..oocCiiCcoo..",
  "..oocCCCCcoo..",
  "...ooccccoo...",
  "...oob..boo...",
  "...ooo..ooo...",
];

const HUNTER_F2 = [
  ".....oooo.....",
  "....ohHHho....",
  "...oohHHhoo...",
  "...ohhhhhho...",
  ".ooohiggghooo.",
  "ohhhhhhhhhhhho",
  ".ooooffffoooo.",
  "...offsfsfo...",
  ".oooRRRRRRoo..",
  "orrrrRRRRrroo.",
  "orrooCCCCooo..",
  "..oocCiiCcoo..",
  "..oocCCCCcoo..",
  "...ooccccoo...",
  "..oob....boo..",
  "..ooo....ooo..",
];

// ============================================================================
// 2. WEAPONS (Uniform PIXEL = 3, chunky & unmistakable silhouettes)
// ============================================================================
const WEAPON_PALETTE: Record<string, string> = {
  o: "#07090e",
  m: "#94a3b8",
  M: "#f2e9dc", // ivory steel glint
  d: "#475569",
  w: "#7c2d12",
  W: "#d97706",
  g: "#fbbf24",
  p: "#c084fc",
  P: "#f5d0fe",
};

const WEAPON_REVOLVER = [
  "...oooooooo.",
  "..oMMMMMMMMo",
  ".oMmggmmmmmo",
  "oWWooddoooo.",
  "oWwo.oo.....",
  "ooo.........",
];

const WEAPON_SHOTGUN = [
  "..oooooooooo",
  ".oMMMMMMMMMo",
  "oWWddWWddooo",
  "oWwoooooo...",
  "ooo.........",
];

const WEAPON_CROSSBOW = [
  "......oo...",
  ".....oMpo..",
  ".oooooMpo..",
  "oWWddpPMpo.",
  ".oooooMpo..",
  ".....oMpo..",
  "......oo...",
];

// ============================================================================
// 3. ELDRITCH ENEMIES (Ivory Rim + Deep Shadow + Blazing Crimson Eyes)
// ============================================================================
const CRAWLER_PALETTE: Record<string, string> = {
  o: "#07090e",
  d: "#1a2533",
  m: "#2d3f54",
  h: "#607d9b",
  i: "#cbd5e1", // pale bone dome rim
  e: "#e11d48", // blazing crimson eye
  E: "#ffe4e6", // white-hot eye glint
};

const CRAWLER_F1 = [
  "...oooooo...",
  ".oomhiihmoo.",
  "ommmhhhhmmmo",
  "ommddddddmmo",
  "omdeEooEedmo",
  "omdeeooeedmo",
  "omddddddddmo",
  ".oomdmmddoo.",
  "..omd.oo.mo.",
  ".omd..oo..mo",
  ".oo...oo..oo",
];

const CRAWLER_F2 = [
  "...oooooo...",
  ".oomhiihmoo.",
  "ommmhhhhmmmo",
  "ommddddddmmo",
  "omdeEooEedmo",
  "omdeeooeedmo",
  "omddddddddmo",
  "..omdmmddo..",
  "..oodm..moo.",
  "...omd..mo..",
  "...oo...oo..",
];

const EYE_PALETTE: Record<string, string> = {
  o: "#07090e",
  w: "#4c1d34",
  W: "#9d174d",
  s: "#f2e9dc", // bone sclera
  S: "#94a3b8",
  r: "#e11d48",
  R: "#ff5c7a",
  p: "#190610",
};

const EYE_F1 = [
  "oo..........oo",
  "oWo..oooo..oWo",
  "oWWosSSSSsoWWo",
  ".oWossssssoWo.",
  ".ooossRRsssoo.",
  "..oossRpsssso.",
  "..oossrrssso..",
  "...oosSSSso...",
  "....oooooo....",
  ".....o..o.....",
];

const EYE_F2 = [
  "....oooooo....",
  "...osSSSSso...",
  "..osssssssso..",
  "ooossRRsssooo.",
  "oWossRpssssoWo",
  "oWossrrsssoWWo",
  "oWoosSSSSsoWWo",
  "oo..oooooo..oo",
  "..............",
  "..............",
];

const BRUTE_PALETTE: Record<string, string> = {
  o: "#07090e",
  h: "#f2e9dc", // ivory bone horns
  H: "#94a3b8",
  a: "#3b1d5e", // dark violet carapace
  A: "#7c3aed", // bright violet ridge
  d: "#18102a",
  e: "#ff2a55", // blazing crimson visor
  E: "#fef08a", // fiery gold core
};

const BRUTE_F1 = [
  ".oo............oo.",
  ".oho..oooooo..oho.",
  "..oHooAAAAAAooHo..",
  "..oHooAaaaaAooHo..",
  "...oooaddddaooo...",
  "..oAAadEeeEdaAAo..",
  ".oAAaaddddddaaAAo.",
  ".oAaaAAddddAAaaAo.",
  ".oAaAAddEEddAAaAo.",
  "..oaAaddddddaAao..",
  "..oaaaddddddaaao..",
  "...oaaadoodaaao...",
  "...oaaa.oo.aaao...",
  "...oaa..oo..aao...",
  "...ooo......ooo...",
];

const BRUTE_F2 = [
  ".oo............oo.",
  ".oho..oooooo..oho.",
  "..oHooAAAAAAooHo..",
  "..oHooAaaaaAooHo..",
  "...oooaddddaooo...",
  "..oAAadEeeEdaAAo..",
  ".oAAaaddddddaaAAo.",
  ".oAaaAAddddAAaaAo.",
  ".oAaAAddEEddAAaAo.",
  "..oaAaddddddaAao..",
  "..oaaaddddddaaao..",
  "...oaaadoodaaao...",
  "..oaaa......aaao..",
  "..oaa........aao..",
  "..ooo........ooo..",
];

const BOSS_PALETTE: Record<string, string> = {
  o: "#07090e",
  c: "#fbbf24", // crown gold
  C: "#fef08a",
  r: "#881337", // crimson cloak
  R: "#e11d48",
  b: "#f2e9dc", // ivory skull
  B: "#cbd5e1",
  d: "#240a16",
  e: "#fde047", // blazing eye
  f: "#ff5c7a", // fire glow
};

const BOSS_F1 = [
  "......oo....oo....oo......",
  ".....ocCo..ocCo..ocCo.....",
  ".....occcooccccooccco.....",
  "..oo..oooccccccccooo..oo..",
  ".oRRo.orRRRRRRRRRRro.oRRo.",
  "oRffRorRbbbbbbbbbbRroRffRo",
  "oRRRrRbbbbbbbbbbbbbbRrRRRo",
  ".oRRrRbbBbbbbbbbbBbbRrRRo.",
  "..oRrRbboodbbbbdoobbRrRo..",
  "..orRRbbodeebbbedobbRRro..",
  "..orRRbbodeebbbedobbRRro..",
  "..orRRbbboodbbbdoobbRRro..",
  "..orRbbbbbbboodbbbbbRRro..",
  "...orRbbbbbbbbbbbbbRRro...",
  "...orRRbbobobobobbRRro....",
  "....orRRbbobobobbRRro.....",
  "....orrRRbbbbbbbRRrro.....",
  "...orrRrrRRRRRRRrrRrro....",
  "..orrR..orRRrRRo..Rrrro...",
  "..ooo....oo...oo....ooo...",
];

const BOSS_F2 = [
  "......oo....oo....oo......",
  ".....oCCo..oCCo..oCCo.....",
  ".....occcooccccooccco.....",
  "..oo..oooccccccccooo..oo..",
  ".oRRo.orRRRRRRRRRRro.oRRo.",
  "oRffRorRbbbbbbbbbbRroRffRo",
  "oRRRrRbbbbbbbbbbbbbbRrRRRo",
  ".oRRrRbbBbbbbbbbbBbbRrRRo.",
  "..oRrRbboodbbbbdoobbRrRo..",
  "..orRRbbodeebbbedobbRRro..",
  "..orRRbbodeebbbedobbRRro..",
  "..orRRbbboodbbbdoobbRRro..",
  "..orRbbbbbbboodbbbbbRRro..",
  "...orRbbbbbbbbbbbbbRRro...",
  "...orRRbbobobobobbRRro....",
  "...orrRRbbddddddbbRRrro...",
  "....orrRbbobobobbRRrro....",
  "...orrRrrRRRRRRRrrRrro....",
  "...oRrr..oRRoRRo..rrRo....",
  "...ooo....oo.oo....ooo....",
];

// ============================================================================
// 4. PICKUPS, ORBITALS & MIDNIGHT FOREST SCENERY (Uniform PIXEL = 3)
// ============================================================================
const GEM_SMALL = [
  "..oo..",
  ".oGgo.",
  "oGgggo",
  "oggddo",
  ".oddo.",
  "..oo..",
];

const GEM_LARGE = [
  "...oo...",
  "..oGGo..",
  ".oGgggo.",
  "oGgggddo",
  "ogggdddo",
  ".oggddo.",
  "..oddo..",
  "...oo...",
];

const HEART_PIXELS = [
  ".oo.oo.",
  "oRRoRRo",
  "oWRRRRo",
  "oRRRRRo",
  ".oRRRo.",
  "..oRo..",
  "...o...",
];

const BLADE_PIXELS = [
  "...oo...",
  "..oWWo..",
  ".oWPPWo.",
  "oWPPPPWo",
  ".oPppPo.",
  "..oPpo..",
  "...oo...",
];

const TREE_DEAD = [
  "....oo.......oo.....",
  "...oTo...oo..oTo....",
  "...oTTo..oTo.oTo....",
  ".oo.oTToTToTo...oo..",
  ".oTooTTTTTTTToooTo..",
  "..ooTTTTTTTTTTToo...",
  "....ooTTTTTTToo.....",
  "......oTTTTTo.......",
  "......oTTtTTo.......",
  "......oTTtTTo.......",
  "......oTTtTTo.......",
  "......oTTtTTo.......",
  ".....ooTTtTToo......",
  "....oTTtttTTTTo.....",
  "...ooTTTTTTTTTTo....",
  "..ooo..ooooo..ooo...",
];

const TREE_PINE = [
  ".......oo.......",
  "......oPPo......",
  ".....oPppPo.....",
  "....oPppppPo....",
  ".....ooPPoo.....",
  "...ooPppppPoo...",
  "..oPppppppppPo..",
  "....ooPppPoo....",
  "..ooPppppppPoo..",
  ".oPppppppppppPo.",
  "oPPppppppppppPPo",
  ".oooooddddooooo.",
  "......oddo......",
  "......oddo......",
  ".....ooddoo.....",
];

const TOMBSTONE = [
  "..oooooo..",
  ".oSSSSSSo.",
  "oSSssssSSo",
  "oSssCCssSo",
  "oSsCCCCsSo",
  "oSssCCssSo",
  "oSssCCssSo",
  "oSssddssSo",
  "ooSssssSoo",
  "oGGGGGGGG.",
];

const GRASS_TUFT = [
  ".g....g..",
  "gGg..gGg.",
  "gGggGgGgg",
];

const SKULL_PROP = [
  ".ooooo.",
  "oSSSSSo",
  "oSoSoSo",
  "oSSSSSo",
  ".oSoSo.",
];

const MUSHROOM_PROP = [
  "..oooo...",
  ".oRrrRo..",
  "oRrWRrRo.",
  ".ooSSoo..",
  "...SS..o.",
  "..oSSoRRo",
  "...oo.oo.",
];

const RUNE_STONE = [
  "..oooooo..",
  ".oSSSSSSo.",
  "oSsBBBBsSo",
  "oSBsBBsBSo",
  "oSssBBssSo",
  ".oSSSSSSo.",
  "..oooooo..",
];

let cachedAtlas: DawnSpriteAtlas | null = null;
let cachedPreviewUrls: DawnPreviewUrls | null = null;

export function getDawnSpriteAtlas(): DawnSpriteAtlas | null {
  if (typeof document === "undefined") return null;
  if (cachedAtlas) return cachedAtlas;

  const h1 = bakePixelSprite(HUNTER_F1, HUNTER_PALETTE, PIXEL_SCALE);
  const supported = h1.supported;
  const bake = (
    rows: readonly string[],
    palette: Record<string, string>,
    forceColor?: string
  ) => bakePixelSprite(rows, palette, PIXEL_SCALE, forceColor).canvas;

  cachedAtlas = {
    supported,
    hunter: [h1.canvas, bake(HUNTER_F2, HUNTER_PALETTE)],
    weaponRevolver: bake(WEAPON_REVOLVER, WEAPON_PALETTE),
    weaponShotgun: bake(WEAPON_SHOTGUN, WEAPON_PALETTE),
    weaponCrossbow: bake(WEAPON_CROSSBOW, WEAPON_PALETTE),
    crawler: [
      bake(CRAWLER_F1, CRAWLER_PALETTE),
      bake(CRAWLER_F2, CRAWLER_PALETTE),
    ],
    crawlerFlash: [
      bake(CRAWLER_F1, CRAWLER_PALETTE, "#f8fafc"),
      bake(CRAWLER_F2, CRAWLER_PALETTE, "#f8fafc"),
    ],
    eye: [bake(EYE_F1, EYE_PALETTE), bake(EYE_F2, EYE_PALETTE)],
    eyeFlash: [
      bake(EYE_F1, EYE_PALETTE, "#f8fafc"),
      bake(EYE_F2, EYE_PALETTE, "#f8fafc"),
    ],
    brute: [bake(BRUTE_F1, BRUTE_PALETTE), bake(BRUTE_F2, BRUTE_PALETTE)],
    bruteFlash: [
      bake(BRUTE_F1, BRUTE_PALETTE, "#f8fafc"),
      bake(BRUTE_F2, BRUTE_PALETTE, "#f8fafc"),
    ],
    boss: [bake(BOSS_F1, BOSS_PALETTE), bake(BOSS_F2, BOSS_PALETTE)],
    bossFlash: [
      bake(BOSS_F1, BOSS_PALETTE, "#f8fafc"),
      bake(BOSS_F2, BOSS_PALETTE, "#f8fafc"),
    ],
    gemSmall: bake(GEM_SMALL, {
      o: "#052e16",
      G: "#bbf7d0",
      g: "#34d399",
      d: "#059669",
    }),
    gemMedium: bake(GEM_SMALL, {
      o: "#082f49",
      G: "#e0f2fe",
      g: "#38bdf8",
      d: "#0284c7",
    }),
    gemLarge: bake(GEM_LARGE, {
      o: "#2e1065",
      G: "#fae8ff",
      g: "#c084fc",
      d: "#7e22ce",
    }),
    heart: bake(HEART_PIXELS, {
      o: "#4c0519",
      R: "#f43f5e",
      W: "#ffe4e6",
    }),
    blade: bake(BLADE_PIXELS, {
      o: "#2e1065",
      W: "#f5f3ff",
      P: "#c084fc",
      p: "#7c3aed",
    }),
    treeDead: bake(TREE_DEAD, {
      o: "#080d14",
      T: "#1d293a",
      t: "#2a3b52",
    }),
    treePine: bake(TREE_PINE, {
      o: "#080d14",
      P: "#223842",
      p: "#172832",
      d: "#1c2432",
    }),
    tombstone: bake(TOMBSTONE, {
      o: "#080d14",
      S: "#475569",
      s: "#2d3b4e",
      C: "#64748b",
      d: "#16202e",
      G: "#1c3234",
    }),
    grassTuft: bake(GRASS_TUFT, {
      g: "#1b2c39",
      G: "#274152",
    }),
    skullProp: bake(SKULL_PROP, {
      o: "#080d14",
      S: "#64748b",
    }),
    mushroomProp: bake(MUSHROOM_PROP, {
      o: "#080d14",
      R: "#e11d48",
      r: "#9f1239",
      W: "#fda4af",
      S: "#cbd5e1",
    }),
    runeStone: bake(RUNE_STONE, {
      o: "#080d14",
      S: "#263547",
      s: "#1b2736",
      B: "#38bdf8",
    }),
  };

  return cachedAtlas;
}

/**
 * Generates crisp pixel-art data URLs for the Start Menu weapon/hunter cards.
 * Returns null safely in SSR or headless jsdom environments without 2D canvas.
 */
export function getDawnPreviewUrls(): DawnPreviewUrls | null {
  if (cachedPreviewUrls) return cachedPreviewUrls;
  const atlas = getDawnSpriteAtlas();
  if (!atlas || !atlas.supported) return null;
  try {
    cachedPreviewUrls = {
      hunter: atlas.hunter[0].toDataURL(),
      revolver: atlas.weaponRevolver.toDataURL(),
      shotgun: atlas.weaponShotgun.toDataURL(),
      crossbow: atlas.weaponCrossbow.toDataURL(),
    };
    return cachedPreviewUrls;
  } catch {
    return null;
  }
}
