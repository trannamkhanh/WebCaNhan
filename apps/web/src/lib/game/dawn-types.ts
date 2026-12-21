export type WeaponId = "revolver" | "shotgun" | "crossbow";
export type SurvivalDurationMin = 5 | 10 | 20;
export type GamePhase =
  | "menu"
  | "playing"
  | "level_up"
  | "paused"
  | "gameover"
  | "victory";

export type UpgradeId =
  | "damage"
  | "fire_rate"
  | "multishot"
  | "pierce"
  | "reload_speed"
  | "lightning"
  | "orbitals"
  | "frost"
  | "swiftness"
  | "vitality"
  | "reload_nova";

export type EnemyKind = "crawler" | "eye" | "brute" | "boss";

export interface WeaponConfig {
  id: WeaponId;
  nameVi: string;
  taglineVi: string;
  damage: number;
  fireIntervalSec: number;
  magazineSize: number;
  reloadSec: number;
  bulletSpeed: number;
  projectiles: number;
  spreadRad: number;
  pierce: number;
  knockback: number;
  bulletRadius: number;
  accentHex: string;
}

export interface UpgradeDefinition {
  id: UpgradeId;
  titleVi: string;
  descVi: string;
  category: "Vũ khí" | "Nguyên tố" | "Sinh tồn";
  maxLevel: number;
  badgeColor: string;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  invulnTimer: number;
  moveSpeed: number;
  pickupRadius: number;
  // Combat stats
  weaponId: WeaponId;
  damage: number;
  fireIntervalSec: number;
  fireCooldown: number;
  magazineSize: number;
  ammo: number;
  reloadSec: number;
  reloadTimer: number;
  isReloading: boolean;
  bulletSpeed: number;
  projectiles: number;
  spreadRad: number;
  pierce: number;
  knockback: number;
  bulletRadius: number;
  // Special synergies
  lightningLevel: number;
  orbitalCount: number;
  orbitalAngle: number;
  frostLevel: number;
  reloadNovaLevel: number;
  // Progression
  level: number;
  xp: number;
  xpToNext: number;
}

export interface Bullet {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  pierceLeft: number;
  knockback: number;
  lifeSec: number;
  hitIds: Set<number>;
  frostLevel: number;
  lightningLevel: number;
  color: string;
}

export interface EnemyBullet {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  lifeSec: number;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  xpValue: number;
  hitFlash: number;
  slowTimer: number;
  shootCooldown: number;
  orbitalHitCooldown: number;
}

export interface XpGem {
  id: number;
  x: number;
  y: number;
  value: number;
  tier: "small" | "medium" | "large";
  magnetized: boolean;
}

export interface HeartPickup {
  id: number;
  x: number;
  y: number;
  lifeSec: number;
}

export interface LightningArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lifeSec: number;
  maxLifeSec: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  lifeSec: number;
  maxLifeSec: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  lifeSec: number;
  maxLifeSec: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  lifeSec: number;
  maxLifeSec: number;
}

export type GameSoundEvent =
  | "shoot_revolver"
  | "shoot_shotgun"
  | "shoot_crossbow"
  | "reload_start"
  | "reload_done"
  | "hit"
  | "kill"
  | "xp"
  | "level_up"
  | "hurt"
  | "lightning"
  | "heal"
  | "victory";

export interface GameInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimScreenX: number;
  aimScreenY: number;
  canvasWidth: number;
  canvasHeight: number;
  firing: boolean;
  autoFire: boolean;
  manualReload: boolean;
}

export interface GameWorld {
  phase: GamePhase;
  durationSec: number;
  elapsedSec: number;
  kills: number;
  nextId: number;
  spawnTimer: number;
  nextBossSec: number;
  screenShake: number;
  muzzleFlash: number;
  player: PlayerState;
  enemies: Enemy[];
  bullets: Bullet[];
  enemyBullets: EnemyBullet[];
  gems: XpGem[];
  hearts: HeartPickup[];
  lightningArcs: LightningArc[];
  shockwaves: ShockwaveRing[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  upgradeLevels: Partial<Record<UpgradeId, number>>;
  pendingChoices: UpgradeDefinition[];
  soundEvents: GameSoundEvent[];
}

export interface DawnRecords {
  bestElapsedSec: number;
  bestKills: number;
  bestLevel: number;
  victories: number;
}

export const WEAPON_CATALOG: readonly WeaponConfig[] = [
  {
    id: "revolver",
    nameVi: "Súng lục đôi",
    taglineVi: "Tốc bắn nhanh, nạp đạn gọn, linh hoạt mọi tình huống.",
    damage: 16,
    fireIntervalSec: 0.24,
    magazineSize: 10,
    reloadSec: 0.95,
    bulletSpeed: 640,
    projectiles: 1,
    spreadRad: 0.05,
    pierce: 0,
    knockback: 110,
    bulletRadius: 4,
    accentHex: "#fbbf24",
  },
  {
    id: "shotgun",
    nameVi: "Súng hoa cải",
    taglineVi: "Bắn 5 viên tỏa rộng, đẩy lùi đàn quái cực mạnh ở tầm gần.",
    damage: 10,
    fireIntervalSec: 0.56,
    magazineSize: 5,
    reloadSec: 1.2,
    bulletSpeed: 540,
    projectiles: 5,
    spreadRad: 0.42,
    pierce: 0,
    knockback: 185,
    bulletRadius: 3.5,
    accentHex: "#fb7185",
  },
  {
    id: "crossbow",
    nameVi: "Nỏ xuyên phá",
    taglineVi: "Mũi tên sát thương cao, xuyên thẳng 2 kẻ địch ngay từ đầu.",
    damage: 34,
    fireIntervalSec: 0.48,
    magazineSize: 6,
    reloadSec: 1.05,
    bulletSpeed: 760,
    projectiles: 1,
    spreadRad: 0.02,
    pierce: 2,
    knockback: 135,
    bulletRadius: 4.5,
    accentHex: "#a78bfa",
  },
] as const;

export const UPGRADE_CATALOG: readonly UpgradeDefinition[] = [
  {
    id: "damage",
    titleVi: "Đạn cường hóa",
    descVi: "Tăng +35% sát thương mỗi phát bắn.",
    category: "Vũ khí",
    maxLevel: 5,
    badgeColor: "#fbbf24",
  },
  {
    id: "fire_rate",
    titleVi: "Cò súng thần tốc",
    descVi: "Tăng +24% tốc độ bắn liên thanh.",
    category: "Vũ khí",
    maxLevel: 5,
    badgeColor: "#fb923c",
  },
  {
    id: "multishot",
    titleVi: "Đạn chùm tỏa",
    descVi: "Bắn thêm +1 viên đạn mỗi lượt bóp cò.",
    category: "Vũ khí",
    maxLevel: 4,
    badgeColor: "#f43f5e",
  },
  {
    id: "pierce",
    titleVi: "Đầu đạn xuyên giáp",
    descVi: "Đạn xuyên thêm +1 mục tiêu và bay nhanh hơn +15%.",
    category: "Vũ khí",
    maxLevel: 4,
    badgeColor: "#c084fc",
  },
  {
    id: "reload_speed",
    titleVi: "Băng đạn mở rộng",
    descVi: "Tăng +4 viên trong băng và rút ngắn 22% thời gian nạp đạn.",
    category: "Vũ khí",
    maxLevel: 4,
    badgeColor: "#facc15",
  },
  {
    id: "lightning",
    titleVi: "Sét lan chuỗi",
    descVi: "Mỗi phát trúng phóng tia sét giật sang kẻ địch lân cận.",
    category: "Nguyên tố",
    maxLevel: 4,
    badgeColor: "#38bdf8",
  },
  {
    id: "frost",
    titleVi: "Mũi đạn băng giá",
    descVi: "Làm chậm kẻ địch 45% và tăng sát thương lên mục tiêu bị đóng băng.",
    category: "Nguyên tố",
    maxLevel: 3,
    badgeColor: "#67e8f9",
  },
  {
    id: "orbitals",
    titleVi: "Lưỡi dao hộ vệ",
    descVi: "Triệu hồi thêm +2 ấn kiếm xoay quanh người chém kẻ địch áp sát.",
    category: "Nguyên tố",
    maxLevel: 4,
    badgeColor: "#a78bfa",
  },
  {
    id: "reload_nova",
    titleVi: "Sóng xung kích nạp đạn",
    descVi: "Mỗi khi nạp xong đạn, phát nổ vòng sóng đẩy lùi & gây sát thương diện rộng.",
    category: "Nguyên tố",
    maxLevel: 3,
    badgeColor: "#fb7185",
  },
  {
    id: "swiftness",
    titleVi: "Bước chân bóng đêm",
    descVi: "Tăng +14% tốc độ di chuyển và mở rộng +40% tầm hút ngọc kinh nghiệm.",
    category: "Sinh tồn",
    maxLevel: 4,
    badgeColor: "#34d399",
  },
  {
    id: "vitality",
    titleVi: "Tim bền bỉ",
    descVi: "Tăng +1 máu tối đa và hồi phục ngay +2 máu hiện tại.",
    category: "Sinh tồn",
    maxLevel: 4,
    badgeColor: "#f43f5e",
  },
] as const;
