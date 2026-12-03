// Catálogo, Tipos, Retimer de Palavras TTS, Cena Exemplo (Black Bart) e Validador de Câmera
// do Template "Toon 3D (estilo RicksClips)" — compartilhado entre Front (React) e Back (Node).

export type Toon3dSet = 'street' | 'trail' | 'interior' | 'city';
export type Toon3dKit = 'saloon' | 'office' | 'laundry' | 'dinner' | 'jail';
export type Toon3dLightMode = 'ricksday' | 'sunset' | 'tavern' | 'teal' | 'suspense';
export type Toon3dFx = 'gold' | 'dust' | 'both';

export type Toon3dActorId =
  | 'bart'
  | 'bolton'
  | 'eddie'
  | 'you'
  | 'driver'
  | 'det1'
  | 'det2'
  | 'laund'
  | 'e1'
  | 'e2'
  | 'e3';

export type Toon3dPose =
  | 'idle'
  | 'walk'
  | 'run'
  | 'beer'
  | 'shock'
  | 'aim'
  | 'draw'
  | 'showgun'
  | 'shotgun'
  | 'polite'
  | 'throw'
  | 'chop'
  | 'place'
  | 'point'
  | 'wag'
  | 'wave'
  | 'shrug'
  | 'crossarms'
  | 'cane'
  | 'canewalk'
  | 'dazedhead'
  | 'lookhand'
  | 'tremble'
  | 'sit'
  | 'sitgrab'
  | 'dine'
  | 'drive'
  | 'telegraph'
  | 'fall'
  | 'fallback';

export type Toon3dFace =
  | 'stoic'
  | 'smirk'
  | 'sweat'
  | 'shock'
  | 'dazed'
  | 'tongue'
  | 'grit'
  | 'eyebig';

export type Toon3dPropKind =
  | 'coach'
  | 'strongbox'
  | 'flourbag'
  | 'poem'
  | 'hanky'
  | 'map'
  | 'board'
  | 'laundry'
  | 'counter'
  | 'dinner'
  | 'sheriffsign'
  | 'bars';

export interface Toon3dActorPlacement {
  p: [number, number];
  q?: [number, number];
  y?: number;
  ry?: number;
  pose?: Toon3dPose;
  face?: Toon3dFace;
  hat?: boolean;
  sack?: boolean;
  ride?: string;
  off?: [number, number, number];
}

export interface Toon3dPropPlacement {
  k: Toon3dPropKind;
  id?: string;
  p: [number, number, number];
  q?: [number, number, number];
  rx?: number;
  ry?: number;
  rz?: number;
  s?: number;
  linear?: boolean;
  arc?: number;
  spin?: boolean;
  gallop?: boolean;
  open?: boolean;
  openAt?: number;
  fly?: boolean;
  flutter?: number;
  n?: [number, number];
  top?: string;
  lines?: string[];
  sig?: string;
  mark?: string;
  label?: string;
}

export interface Toon3dCameraSpec {
  from: [number, number, number];
  to?: [number, number, number];
  look: [number, number, number];
  lookTo?: [number, number, number];
  fov?: number;
}

export interface Toon3dTakeSpec {
  id: number;
  dialogue: string;
  title?: string;
  set?: Toon3dSet;
  kit?: Toon3dKit;
  lightMode?: Toon3dLightMode;
  room?: number;
  window?: number;
  roundWindow?: boolean;
  fx?: Toon3dFx;
  fxAt?: [number, number];
  bullet?: [number, number, number];
  actors?: Partial<Record<Toon3dActorId, Toon3dActorPlacement>>;
  props?: Toon3dPropPlacement[];
  cam: Toon3dCameraSpec;
  focus?: number;
  aperture?: number;
  start?: number;
  _dur?: number;
  _words?: Array<[string, number, number]>;
  range?: string;
}

export interface Toon3dSceneSpec {
  slug?: string;
  title: string;
  format?: '9:16' | '16:9' | '1:1';
  world?: 'western';
  duration: number;
  takes: Toon3dTakeSpec[];
}

export const TOON3D_SET_OPTIONS: Array<{ value: Toon3dSet; label: string; hint: string }> = [
  { value: 'trail', label: 'Estrada da Serra / Floresta', hint: 'Trilha com pinheiros, pedras e penhasco' },
  { value: 'street', label: 'Rua do Velho Oeste', hint: 'Saloon, Banco, Hotel, postes de telégrafo e deserto' },
  { value: 'city', label: 'Rua Urbana Colorida', hint: 'Casas coloridas, calçadas, postes, árvores e carros' },
  { value: 'interior', label: 'Interior (Saloon / Escritório / Cela)', hint: 'Ambiente fechado de madeira com kits internos' },
];

export const TOON3D_KIT_OPTIONS: Array<{ value: Toon3dKit; label: string }> = [
  { value: 'saloon', label: 'Saloon (Mesa de Pôquer + Bar)' },
  { value: 'office', label: 'Escritório / Investigação' },
  { value: 'laundry', label: 'Loja / Lavanderia' },
  { value: 'dinner', label: 'Restaurante / Jantar' },
  { value: 'jail', label: 'Delegacia / Cela' },
];

export const TOON3D_LIGHT_OPTIONS: Array<{ value: Toon3dLightMode; label: string }> = [
  { value: 'ricksday', label: 'Dia RicksClips (Azul Saturado)' },
  { value: 'sunset', label: 'Golden Hour / Pôr do Sol' },
  { value: 'tavern', label: 'Taverna Quente (Âmbar)' },
  { value: 'teal', label: 'Verde-Petróleo (Raio-X / Clímax)' },
  { value: 'suspense', label: 'Noite Suspense (Azul Escuro)' },
];

export const TOON3D_ACTOR_OPTIONS: Array<{ id: Toon3dActorId; label: string; role: string }> = [
  { id: 'bart', label: 'Bandido Mascarado (Bart)', role: 'Terno marrom, chapéu-coco e saco de farinha na cabeça' },
  { id: 'bolton', label: 'Cavalheiro Elegante (Bolton)', role: 'Terno marrom, colete, chapéu-coco e bigode' },
  { id: 'eddie', label: 'Veterano / Xerife (Eddie)', role: 'Camisa verde-azulada, colete marrom, chapéu claro e charuto' },
  { id: 'you', label: 'Desafiante / Jovem', role: 'Camisa vermelha com franjas e chapéu preto' },
  { id: 'driver', label: 'Cocheiro / Trabalhador', role: 'Camisa vermelha, chapéu marrom e bigode' },
  { id: 'det1', label: 'Detetive Chefe', role: 'Camisa roxa, colete escuro e chapéu preto' },
  { id: 'det2', label: 'Detetive Assistente', role: 'Camisa verde, chapéu bege e estatura menor' },
  { id: 'laund', label: 'Comerciante / Dono de Loja', role: 'Roupa clara de algodão' },
  { id: 'e1', label: 'Figurante 1 (Amarelo)', role: 'Multidão / testemunha camisa amarela' },
  { id: 'e2', label: 'Figurante 2 (Azul)', role: 'Multidão / testemunha camisa azul' },
  { id: 'e3', label: 'Figurante 3 (Verde)', role: 'Multidão / testemunha camisa verde' },
];

export const TOON3D_POSE_OPTIONS: Array<{ value: Toon3dPose; label: string }> = [
  { value: 'idle', label: 'Parado (Respirando)' },
  { value: 'walk', label: 'Caminhando' },
  { value: 'run', label: 'Correndo' },
  { value: 'point', label: 'Apontando' },
  { value: 'wag', label: 'Dedo "Nunca"' },
  { value: 'wave', label: 'Gesto "Depois de Você"' },
  { value: 'shrug', label: 'Dando de Ombros' },
  { value: 'crossarms', label: 'Braços Cruzados' },
  { value: 'shock', label: 'Choque / Pânico' },
  { value: 'dazedhead', label: 'Mãos na Cabeça (Louco)' },
  { value: 'lookhand', label: 'Olhando para Baixo / Detalhe' },
  { value: 'tremble', label: 'Mão Tremendo' },
  { value: 'aim', label: 'Apontando Revólver' },
  { value: 'draw', label: 'Sacando Revólver' },
  { value: 'showgun', label: 'Erguendo Revólver' },
  { value: 'shotgun', label: 'Segurando Espingarda' },
  { value: 'polite', label: 'Reverência Educada c/ Espingarda' },
  { value: 'chop', label: 'Golpeando c/ Machado' },
  { value: 'throw', label: 'Arremessando Objeto' },
  { value: 'place', label: 'Agachando p/ Colocar no Chão' },
  { value: 'cane', label: 'Apoiado na Bengala' },
  { value: 'canewalk', label: 'Andando de Bengala' },
  { value: 'beer', label: 'Andando c/ Braço Erguido' },
  { value: 'sit', label: 'Sentado (Olhando Objeto/Celular)' },
  { value: 'sitgrab', label: 'Sentado (Reflexo Rápido)' },
  { value: 'dine', label: 'Sentado Jantando' },
  { value: 'telegraph', label: 'Sentado no Telégrafo' },
  { value: 'drive', label: 'Conduzindo Diligência' },
  { value: 'fall', label: 'Caindo de Frente' },
  { value: 'fallback', label: 'Caindo de Costas' },
];

export const TOON3D_FACE_OPTIONS: Array<{ value: Toon3dFace; label: string }> = [
  { value: 'stoic', label: 'Sério / Calmo' },
  { value: 'smirk', label: 'Sorriso Irônico' },
  { value: 'sweat', label: 'Suando / Nervoso' },
  { value: 'shock', label: 'Assustado (:O)' },
  { value: 'grit', label: 'Dentes Cerrados' },
  { value: 'dazed', label: 'Tonto (Olhos X)' },
  { value: 'tongue', label: 'Língua de Fora' },
  { value: 'eyebig', label: 'Olho Gigante (Close)' },
];

export const TOON3D_PROP_OPTIONS: Array<{ value: Toon3dPropKind; label: string }> = [
  { value: 'coach', label: 'Diligência com 4 Cavalos' },
  { value: 'strongbox', label: 'Cofre Forte com Ouro' },
  { value: 'flourbag', label: 'Saco de Farinha' },
  { value: 'poem', label: 'Papel / Carta / Poema' },
  { value: 'hanky', label: 'Lenço com Marca Bordada' },
  { value: 'map', label: 'Mesa com Mapa Marcado' },
  { value: 'board', label: 'Mural de Investigação' },
  { value: 'laundry', label: 'Balcão e Varal de Roupas' },
  { value: 'counter', label: 'Placa Contadora Animada' },
  { value: 'dinner', label: 'Mesa de Jantar à Luz de Vela' },
  { value: 'sheriffsign', label: 'Placa XERIFE' },
  { value: 'bars', label: 'Grades de Prisão' },
];

export const TOON3D_SETS: readonly Toon3dSet[] = ['street', 'trail', 'interior', 'city'];
export const TOON3D_KITS: readonly Toon3dKit[] = ['saloon', 'office', 'laundry', 'dinner', 'jail'];
export const TOON3D_LIGHTS: readonly Toon3dLightMode[] = ['ricksday', 'sunset', 'tavern', 'teal', 'suspense'];
export const TOON3D_ACTORS: readonly Toon3dActorId[] = ['bart', 'bolton', 'eddie', 'you', 'driver', 'det1', 'det2', 'laund', 'e1', 'e2', 'e3'];
export const TOON3D_POSES: readonly Toon3dPose[] = TOON3D_POSE_OPTIONS.map((o) => o.value);
export const TOON3D_FACES: readonly Toon3dFace[] = TOON3D_FACE_OPTIONS.map((o) => o.value);
export const TOON3D_PROPS: readonly Toon3dPropKind[] = TOON3D_PROP_OPTIONS.map((o) => o.value);

export type Toon3dCameraPresetId =
  | 'medium_34'
  | 'closeup_chest'
  | 'wide_low'
  | 'over_shoulder'
  | 'hero_prop'
  | 'crane_down';

export const TOON3D_CAMERA_PRESETS: Array<{ id: Toon3dCameraPresetId; label: string; desc: string }> = [
  { id: 'medium_34', label: 'Médio 3/4 Frontal (Padrão Rick)', desc: 'Altura do peito, rosto 3/4 legível com push-in suave' },
  { id: 'closeup_chest', label: 'Close-up Peito / Rosto', desc: 'Enquadramento próximo de reação sem cortar o chapéu' },
  { id: 'wide_low', label: 'Plano Aberto Baixo', desc: 'Mostra corpo inteiro, chão e ambiente ao redor' },
  { id: 'over_shoulder', label: 'Over-the-Shoulder (Diálogo)', desc: 'Por trás de um personagem focando o rosto do outro' },
  { id: 'hero_prop', label: 'Foco no Objeto Protagonista', desc: 'Enquadra e crava o foco (DOF) no objeto de cena' },
  { id: 'crane_down', label: 'Grua Descendo (Chegada)', desc: 'Desce suavemente do alto revelando a ação' },
];

export function formatTimeRange(startSec: number, durSec: number): string {
  const fmt = (s: number) => {
    const clamped = Math.max(0, Math.floor(s));
    const m = Math.floor(clamped / 60);
    const r = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };
  return `${fmt(startSec)} - ${fmt(startSec + durSec)}`;
}

/**
 * Aplica um preset de câmera rápido a um take existente, respeitando a direção (ry) do ator principal
 * ou a posição do objeto protagonista, além das paredes quando set === 'interior'.
 */
export function applyToon3dCameraPreset(take: Toon3dTakeSpec, preset: Toon3dCameraPresetId): Toon3dTakeSpec {
  const next: Toon3dTakeSpec = JSON.parse(JSON.stringify(take));
  const actorEntries = Object.entries(next.actors || {}).filter(([, a]) => Boolean(a)) as Array<[Toon3dActorId, Toon3dActorPlacement]>;
  const firstProp = (next.props || [])[0];
  const isInterior = next.set === 'interior';

  const clampInterior = (v: [number, number, number]): [number, number, number] => {
    if (!isInterior) return [+v[0].toFixed(2), +v[1].toFixed(2), +v[2].toFixed(2)];
    return [
      +Math.max(-3.9, Math.min(3.9, v[0])).toFixed(2),
      +Math.max(0.45, Math.min(3.8, v[1])).toFixed(2),
      +Math.max(-3.9, Math.min(3.9, v[2])).toFixed(2),
    ];
  };

  if (preset === 'hero_prop' && firstProp) {
    const [px, py, pz] = firstProp.p;
    const targetY = Math.max(0.2, py + 0.35);
    const from = clampInterior([px + 0.45, Math.max(0.75, targetY + 0.55), pz + 1.45]);
    const to = clampInterior([px + 0.25, Math.max(0.65, targetY + 0.38), pz + 0.95]);
    const look: [number, number, number] = [+px.toFixed(2), +targetY.toFixed(2), +pz.toFixed(2)];
    const dist = Math.hypot(from[0] - look[0], from[1] - look[1], from[2] - look[2]);
    next.cam = { from, to, look, fov: 45 };
    next.focus = +Math.max(0.5, dist * 0.85).toFixed(2);
    next.aperture = 0.65;
    return next;
  }

  const main = actorEntries[0]?.[1];
  const ax = main ? main.p[0] : 0;
  const az = main ? main.p[1] : 0;
  const ry = main?.ry ?? 0;
  const seated = main?.pose ? /^(sit|sitgrab|dine|telegraph)$/.test(main.pose) : false;
  const chestY = seated ? 1.25 : 1.55;
  const headY = seated ? 1.32 : 1.65;
  const fwdX = Math.sin(ry);
  const fwdZ = Math.cos(ry);
  const sideX = Math.cos(ry);
  const sideZ = -Math.sin(ry);

  if (preset === 'closeup_chest') {
    next.cam = {
      from: clampInterior([ax + fwdX * 2.35 + sideX * 0.45, chestY + 0.05, az + fwdZ * 2.35 + sideZ * 0.45]),
      to: clampInterior([ax + fwdX * 1.85 + sideX * 0.32, chestY + 0.08, az + fwdZ * 1.85 + sideZ * 0.32]),
      look: [+ax.toFixed(2), +headY.toFixed(2), +az.toFixed(2)],
      fov: 45,
    };
    delete next.focus;
    return next;
  }

  if (preset === 'wide_low') {
    next.cam = {
      from: clampInterior([ax + fwdX * 5.2 + sideX * 1.4, 0.95, az + fwdZ * 5.2 + sideZ * 1.4]),
      to: clampInterior([ax + fwdX * 4.1 + sideX * 1.0, 1.15, az + fwdZ * 4.1 + sideZ * 1.0]),
      look: [+ax.toFixed(2), +(chestY - 0.1).toFixed(2), +az.toFixed(2)],
      fov: 54,
    };
    delete next.focus;
    return next;
  }

  if (preset === 'crane_down') {
    next.cam = {
      from: clampInterior([ax + fwdX * 5.4 + sideX * 2.0, isInterior ? 3.4 : 4.2, az + fwdZ * 5.4 + sideZ * 2.0]),
      to: clampInterior([ax + fwdX * 3.5 + sideX * 1.1, chestY + 0.35, az + fwdZ * 3.5 + sideZ * 1.1]),
      look: [+ax.toFixed(2), +chestY.toFixed(2), +az.toFixed(2)],
      fov: 50,
    };
    delete next.focus;
    return next;
  }

  if (preset === 'over_shoulder' && actorEntries.length >= 2) {
    const [, second] = actorEntries[1];
    const bx = second.p[0];
    const bz = second.p[1];
    next.cam = {
      from: clampInterior([bx - fwdX * 1.4 + sideX * 0.7, chestY + 0.15, bz - fwdZ * 1.4 + sideZ * 0.7]),
      to: clampInterior([bx - fwdX * 1.0 + sideX * 0.55, chestY + 0.15, bz - fwdZ * 1.0 + sideZ * 0.55]),
      look: [+ax.toFixed(2), +headY.toFixed(2), +az.toFixed(2)],
      fov: 48,
    };
    return next;
  }

  // medium_34 (default RicksClips framing)
  next.cam = {
    from: clampInterior([ax + fwdX * 3.3 + sideX * 0.85, chestY, az + fwdZ * 3.3 + sideZ * 0.85]),
    to: clampInterior([ax + fwdX * 2.5 + sideX * 0.6, chestY + 0.05, az + fwdZ * 2.5 + sideZ * 0.6]),
    look: [+ax.toFixed(2), +headY.toFixed(2), +az.toFixed(2)],
    fov: 50,
  };
  delete next.focus;
  return next;
}

// ============================================================================
// VALIDADOR DE CÂMERA E ESPAÇO 3D (ESPECIFICAÇÃO ITEM 6)
// Regras:
// 1. Rosto de frente ou 3/4 (nunca ator sozinho de costas; costas só em OTS com outro rosto de frente)
// 2. Câmera na altura do peito / levemente baixa (sem varar chão nem paredes do interior)
// 3. Nada de take só de pernas/chão (e queda sempre em plano aberto mostrando corpo inteiro)
// 4. Foco no objeto (focus + aperture) quando ele é o protagonista do take
// 5. Nada atravessando objeto (mesa de pôquer, balcão, paredes, fachadas, pedras, diligência ou outro ator)
// ============================================================================

export type Toon3dRuleCode =
  | 'face_visibility'
  | 'chest_height'
  | 'no_legs_only'
  | 'hero_object_focus'
  | 'spatial_collision';

export interface Toon3dValidationIssue {
  takeId: number;
  takeIndex: number;
  rule: Toon3dRuleCode;
  severity: 'error' | 'warning';
  message: string;
}

export interface Toon3dValidationReport {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  issues: Toon3dValidationIssue[];
}

const TRAIL_ROCKS: Array<[number, number, number]> = [
  [-3.4, -2, 1.1],
  [3.6, -6, 1.4],
  [-3.6, 10, 0.9],
  [4.2, 16, 1.2],
  [-8, -16, 2.2],
  [10, 0, 2.6],
];

const CITY_CARS: Array<[number, number]> = [
  [-1.38, -7.5],
  [1.38, 6.5],
  [-1.38, 11.5],
];

function resolveActorWorldXZ(
  actor: Toon3dActorPlacement,
  props: Toon3dPropPlacement[],
  progress = 0
): [number, number, number] {
  if (actor.ride) {
    const ridden = props.find((pr) => pr.k + (pr.id || '') === actor.ride || pr.k === actor.ride);
    if (ridden) {
      const q = ridden.q || ridden.p;
      const px = ridden.p[0] + (q[0] - ridden.p[0]) * progress;
      const py = ridden.p[1] + (q[1] - ridden.p[1]) * progress;
      const pz = ridden.p[2] + (q[2] - ridden.p[2]) * progress;
      const off = actor.off || [0, 1.55, 1.5];
      const ry = ridden.ry || 0;
      const c = Math.cos(ry);
      const s = Math.sin(ry);
      return [px + off[0] * c + off[2] * s, py + off[1], pz - off[0] * s + off[2] * c];
    }
  }
  const q = actor.q || actor.p;
  const ax = actor.p[0] + (q[0] - actor.p[0]) * progress;
  const az = actor.p[1] + (q[1] - actor.p[1]) * progress;
  return [ax, actor.y || 0, az];
}

function getTargetPropDistance(camPos: [number, number, number], lookPos: [number, number, number], take: Toon3dTakeSpec): { isHeroProp: boolean; propDist: number } {
  const candidates: Array<[number, number, number]> = [];
  for (const pr of take.props || []) {
    if (pr.k === 'board' || pr.k === 'sheriffsign' || pr.k === 'bars' || pr.k === 'laundry') continue;
    const mid: [number, number, number] = pr.q
      ? [(pr.p[0] + pr.q[0]) * 0.5, (pr.p[1] + pr.q[1]) * 0.5, (pr.p[2] + pr.q[2]) * 0.5]
      : pr.p;
    candidates.push(mid);
  }
  if (take.bullet) candidates.push(take.bullet);
  if (!candidates.length) return { isHeroProp: false, propDist: 0 };

  let bestDistToLook = Infinity;
  let bestCamDist = 0;
  for (const c of candidates) {
    const dLook = Math.hypot(c[0] - lookPos[0], (c[1] + 0.4) - lookPos[1], c[2] - lookPos[2]);
    if (dLook < bestDistToLook) {
      bestDistToLook = dLook;
      bestCamDist = Math.hypot(c[0] - camPos[0], (c[1] + 0.35) - camPos[1], c[2] - camPos[2]);
    }
  }
  return { isHeroProp: bestDistToLook <= 1.85, propDist: bestCamDist };
}

export function validateToon3dScene(scene: Toon3dSceneSpec): Toon3dValidationReport {
  const issues: Toon3dValidationIssue[] = [];
  const takes = Array.isArray(scene?.takes) ? scene.takes : [];

  takes.forEach((take, idx) => {
    const takeId = take.id ?? idx + 1;
    const cam = take.cam;
    if (!cam || !Array.isArray(cam.from) || !Array.isArray(cam.look)) {
      issues.push({
        takeId,
        takeIndex: idx,
        rule: 'chest_height',
        severity: 'error',
        message: `Take ${takeId}: Câmera ausente ou incompleta (defina cam.from e cam.look).`,
      });
      return;
    }

    const from = cam.from;
    const to = cam.to || cam.from;
    const look = cam.look;
    const lookTo = cam.lookTo || cam.look;
    const midCam: [number, number, number] = [(from[0] + to[0]) * 0.5, (from[1] + to[1]) * 0.5, (from[2] + to[2]) * 0.5];
    const midLook: [number, number, number] = [(look[0] + lookTo[0]) * 0.5, (look[1] + lookTo[1]) * 0.5, (look[2] + lookTo[2]) * 0.5];

    const props = take.props || [];
    const actorEntries = Object.entries(take.actors || {}).filter(([, a]) => Boolean(a)) as Array<[Toon3dActorId, Toon3dActorPlacement]>;
    const set: Toon3dSet = take.set || 'street';
    const isSaloon = set === 'interior' && (!take.kit || take.kit === 'saloon');

    // 1) Altura da câmera & limites de piso/teto
    if (from[1] < 0.22 || to[1] < 0.22) {
      issues.push({
        takeId,
        takeIndex: idx,
        rule: 'chest_height',
        severity: 'error',
        message: `Take ${takeId}: Câmera abaixo do chão (y=${Math.min(from[1], to[1]).toFixed(2)}m). Mantenha câmera na altura do peito ou contra-plongée acima de 0.35m.`,
      });
    }

    // 2) Objeto protagonista e foco manual (DOF)
    const heroCheck = getTargetPropDistance(midCam, midLook, take);
    if (actorEntries.length === 0 && (props.length > 0 || take.bullet)) {
      if (heroCheck.isHeroProp && heroCheck.propDist < 3.2 && take.focus == null) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'hero_object_focus',
          severity: 'error',
          message: `Take ${takeId}: Objeto protagonista em close (${heroCheck.propDist.toFixed(1)}m) sem "focus" manual — o foco padrão (6m) vai borrar o objeto.`,
        });
      }
    } else if (actorEntries.length > 0 && heroCheck.isHeroProp) {
      let nearestActorDist = Infinity;
      for (const [, a] of actorEntries) {
        const [ax, ay, az] = resolveActorWorldXZ(a, props, 0.5);
        const d = Math.hypot(ax - midCam[0], (ay + 1.5) - midCam[1], az - midCam[2]);
        if (d < nearestActorDist) nearestActorDist = d;
      }
      if (Math.abs(heroCheck.propDist - nearestActorDist) > 2.4 && take.focus == null) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'hero_object_focus',
          severity: 'error',
          message: `Take ${takeId}: Câmera mira no objeto protagonista a ${heroCheck.propDist.toFixed(1)}m, mas há ator a ${nearestActorDist.toFixed(1)}m sem "focus" definido (o DOF automático borrará o objeto).`,
        });
      }
    }

    // 3) Regras com atores em cena: Rosto de frente/3/4 + Altura do peito + Proibido só pernas/costas
    if (actorEntries.length > 0) {
      let anyFrontOr34 = false;
      for (const [, a] of actorEntries) {
        const [ax, , az] = resolveActorWorldXZ(a, props, 0.5);
        const ry = (a.ry || 0) + (a.ride ? (props.find((p) => p.k === a.ride)?.ry || 0) : 0);
        const fx = Math.sin(ry);
        const fz = Math.cos(ry);
        const vx = midCam[0] - ax;
        const vz = midCam[2] - az;
        const vLen = Math.hypot(vx, vz) || 1;
        const dot = (fx * vx + fz * vz) / vLen;
        // dot >= -0.15 cobre frente pura (1.0), 3/4 (~0.7) e perfil aberto
        if (dot >= -0.15) {
          anyFrontOr34 = true;
        }
      }

      if (!anyFrontOr34 && !heroCheck.isHeroProp) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'face_visibility',
          severity: 'error',
          message: `Take ${takeId}: Personagem(ns) de costas para a câmera sem outro rosto de frente (over-the-shoulder exige interlocutor visível de frente/3/4).`,
        });
      }

      const maxLookY = Math.max(look[1], lookTo[1]);
      const hasFall = actorEntries.some(([, a]) => a.pose === 'fall' || a.pose === 'fallback');
      const hasCrouch = actorEntries.some(([, a]) => a.pose === 'place');

      if (!heroCheck.isHeroProp && !hasFall && !hasCrouch && maxLookY < 0.85) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'no_legs_only',
          severity: 'error',
          message: `Take ${takeId}: Enquadramento mirando abaixo da cintura (look.y=${maxLookY.toFixed(2)}m — take só de pernas/chão). Aponte para o peito/rosto (1.1m–1.85m).`,
        });
      }

      if (hasFall) {
        for (const [id, a] of actorEntries) {
          if (a.pose !== 'fall' && a.pose !== 'fallback') continue;
          const [ax, , az] = resolveActorWorldXZ(a, props, 0.5);
          const camDist = Math.hypot(midCam[0] - ax, midCam[2] - az);
          if (camDist < 2.2 || midCam[1] < 0.55) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'no_legs_only',
              severity: 'error',
              message: `Take ${takeId}: Queda do ator "${id}" muito colada no chão (${camDist.toFixed(1)}m). Queda exige plano aberto (>= 2.4m) mostrando o corpo inteiro.`,
            });
          }
        }
      }

      const anyRidingOrCoach = actorEntries.some(([, a]) => Boolean(a.ride)) || props.some((p) => p.k === 'coach' || p.k === 'map');
      if (!anyRidingOrCoach && from[1] > 3.3 && to[1] > 3.3) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'chest_height',
          severity: 'warning',
          message: `Take ${takeId}: Câmera muito alta (${from[1].toFixed(1)}m -> ${to[1].toFixed(1)}m). No estilo RicksClips, prefira câmera na altura do peito (0.7m–2.2m).`,
        });
      }
    }

    // 4) Colisões espaciais: nada atravessando objetos ou paredes
    if (set === 'interior') {
      const camPts = [from, to];
      if (camPts.some((pt) => Math.abs(pt[0]) > 4.35 || Math.abs(pt[2]) > 4.35 || pt[1] > 4.35)) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'spatial_collision',
          severity: 'error',
          message: `Take ${takeId}: Câmera fora das paredes da sala interna (limite [-4.2, +4.2] em X/Z e teto 4.3m).`,
        });
      }
      for (const [id, a] of actorEntries) {
        for (const prog of [0, 1]) {
          const [ax, , az] = resolveActorWorldXZ(a, props, prog);
          if (Math.abs(ax) > 4.15 || Math.abs(az) > 4.15) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'error',
              message: `Take ${takeId}: Ator "${id}" atravessando parede do interior em (${ax.toFixed(1)}, ${az.toFixed(1)}).`,
            });
            break;
          }
          const seated = a.pose ? /^(sit|sitgrab|dine|telegraph)$/.test(a.pose) : false;
          if (isSaloon && !seated && Math.hypot(ax, az) < 1.05) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'error',
              message: `Take ${takeId}: Ator "${id}" em pé atravessando a mesa de pôquer central em (${ax.toFixed(1)}, ${az.toFixed(1)}).`,
            });
            break;
          }
          if (isSaloon && ax < -2.85 && az >= -3.3 && az <= 2.1) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'error',
              message: `Take ${takeId}: Ator "${id}" atravessando o balcão do bar em x=${ax.toFixed(1)}.`,
            });
            break;
          }
        }
      }
    } else if (set === 'street') {
      if ([from, to].some((pt) => Math.abs(pt[0]) > 3.75 && Math.abs(pt[2]) < 25)) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'spatial_collision',
          severity: 'error',
          message: `Take ${takeId}: Câmera atravessando fachada dos prédios da rua (mantenha |cam.x| <= 3.6).`,
        });
      }
      for (const [id, a] of actorEntries) {
        if (a.ride) continue;
        for (const prog of [0, 1]) {
          const [ax, , az] = resolveActorWorldXZ(a, props, prog);
          if (Math.abs(ax) > 2.7 && Math.abs(az) < 25) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'warning',
              message: `Take ${takeId}: Ator "${id}" muito perto das fachadas/barris laterais (x=${ax.toFixed(1)}; corredor livre é [-2.5, +2.5]).`,
            });
            break;
          }
        }
      }
    } else if (set === 'trail') {
      for (const [id, a] of actorEntries) {
        if (a.ride) continue;
        for (const prog of [0, 0.5, 1]) {
          const [ax, , az] = resolveActorWorldXZ(a, props, prog);
          const hitRock = TRAIL_ROCKS.find(([rx, rz, rr]) => Math.hypot(ax - rx, az - rz) < rr * 0.95);
          if (hitRock) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'error',
              message: `Take ${takeId}: Ator "${id}" atravessando rocha do cenário em (${ax.toFixed(1)}, ${az.toFixed(1)}).`,
            });
            break;
          }
        }
      }
    } else if (set === 'city') {
      if ([from, to].some((pt) => Math.abs(pt[0]) > 2.55 && Math.abs(pt[2]) < 16)) {
        issues.push({
          takeId,
          takeIndex: idx,
          rule: 'spatial_collision',
          severity: 'error',
          message: `Take ${takeId}: Câmera atravessando prédios da rua urbana (mantenha |cam.x| <= 2.45).`,
        });
      }
      for (const [id, a] of actorEntries) {
        for (const prog of [0, 1]) {
          const [ax, , az] = resolveActorWorldXZ(a, props, prog);
          const hitCar = CITY_CARS.find(([cx, cz]) => Math.abs(ax - cx) < 0.52 && Math.abs(az - cz) < 0.95);
          if (hitCar) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'error',
              message: `Take ${takeId}: Ator "${id}" atravessando carro estacionado em (${hitCar[0]}, ${hitCar[1]}).`,
            });
            break;
          }
        }
      }
    }

    // Colisão ator contra diligência (coach) quando não está montado nela
    const coachProp = props.find((p) => p.k === 'coach');
    if (coachProp) {
      for (const [id, a] of actorEntries) {
        if (a.ride) continue;
        for (const prog of [0, 0.5, 1]) {
          const [ax, , az] = resolveActorWorldXZ(a, props, prog);
          const cq = coachProp.q || coachProp.p;
          const cx = coachProp.p[0] + (cq[0] - coachProp.p[0]) * prog;
          const cz = coachProp.p[2] + (cq[2] - coachProp.p[2]) * prog;
          if (Math.abs(ax - cx) < 0.92 && az > cz - 1.35 && az < cz + 5.1) {
            issues.push({
              takeId,
              takeIndex: idx,
              rule: 'spatial_collision',
              severity: 'error',
              message: `Take ${takeId}: Ator "${id}" atravessando a diligência/cavalos em (${ax.toFixed(1)}, ${az.toFixed(1)}).`,
            });
            break;
          }
        }
      }
    }

    // Sobreposição entre dois atores no mesmo lugar
    for (let i = 0; i < actorEntries.length; i++) {
      for (let j = i + 1; j < actorEntries.length; j++) {
        const [aId, a1] = actorEntries[i];
        const [bId, a2] = actorEntries[j];
        if (a1.ride || a2.ride) continue;
        const p1 = resolveActorWorldXZ(a1, props, 0.5);
        const p2 = resolveActorWorldXZ(a2, props, 0.5);
        if (Math.hypot(p1[0] - p2[0], p1[2] - p2[2]) < 0.48) {
          issues.push({
            takeId,
            takeIndex: idx,
            rule: 'spatial_collision',
            severity: 'error',
            message: `Take ${takeId}: Atores "${aId}" e "${bId}" sobrepostos na mesma posição (${p1[0].toFixed(1)}, ${p1[2].toFixed(1)}).`,
          });
        }
      }
    }
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return {
    passed: errorCount === 0,
    errorCount,
    warningCount,
    issues,
  };
}

/**
 * Corrige automaticamente violações geométricas e de câmera nos takes preservando a intenção criativa.
 */
export function autoFixToon3dScene(scene: Toon3dSceneSpec): { scene: Toon3dSceneSpec; fixes: string[] } {
  const copy: Toon3dSceneSpec = JSON.parse(JSON.stringify(scene));
  const fixes: string[] = [];

  copy.takes.forEach((take, idx) => {
    const tId = take.id ?? idx + 1;
    if (!take.cam) {
      take.cam = { from: [0.8, 1.55, 3.2], to: [0.5, 1.6, 2.5], look: [0, 1.6, 0], fov: 50 };
      fixes.push(`Take ${tId}: câmera padrão criada.`);
    }
    const cam = take.cam;
    const set: Toon3dSet = take.set || 'street';
    const props = take.props || [];
    const actorEntries = Object.entries(take.actors || {}).filter(([, a]) => Boolean(a)) as Array<[Toon3dActorId, Toon3dActorPlacement]>;

    // 1. Piso mínimo da câmera
    if (cam.from[1] < 0.35) {
      cam.from[1] = 0.55;
      fixes.push(`Take ${tId}: cam.from[1] elevado acima do chão (0.55m).`);
    }
    if (cam.to && cam.to[1] < 0.35) {
      cam.to[1] = 0.55;
      fixes.push(`Take ${tId}: cam.to[1] elevado acima do chão (0.55m).`);
    }

    // 2. Paredes de interior e rua
    if (set === 'interior') {
      const clampRoom = (v: [number, number, number]) => {
        v[0] = +Math.max(-4.0, Math.min(4.0, v[0])).toFixed(2);
        v[1] = +Math.max(0.45, Math.min(3.9, v[1])).toFixed(2);
        v[2] = +Math.max(-4.0, Math.min(4.0, v[2])).toFixed(2);
      };
      const before = JSON.stringify([cam.from, cam.to]);
      clampRoom(cam.from);
      if (cam.to) clampRoom(cam.to);
      if (JSON.stringify([cam.from, cam.to]) !== before) {
        fixes.push(`Take ${tId}: câmera ajustada para dentro das paredes da sala interna.`);
      }
      const isSaloon = !take.kit || take.kit === 'saloon';
      for (const [id, a] of actorEntries) {
        a.p[0] = +Math.max(-3.8, Math.min(3.8, a.p[0])).toFixed(2);
        a.p[1] = +Math.max(-3.8, Math.min(3.8, a.p[1])).toFixed(2);
        if (isSaloon && a.p[0] < -2.65) a.p[0] = -2.4;
        const seated = a.pose ? /^(sit|sitgrab|dine|telegraph)$/.test(a.pose) : false;
        const d = Math.hypot(a.p[0], a.p[1]);
        if (isSaloon && !seated && d < 1.18) {
          const ux = d > 0.01 ? a.p[0] / d : 0;
          const uz = d > 0.01 ? a.p[1] / d : 1;
          a.p = [+(ux * 1.35).toFixed(2), +(uz * 1.35).toFixed(2)];
          fixes.push(`Take ${tId}: ator "${id}" afastado da mesa de pôquer.`);
        }
      }
    } else if (set === 'street') {
      cam.from[0] = +Math.max(-3.5, Math.min(3.5, cam.from[0])).toFixed(2);
      if (cam.to) cam.to[0] = +Math.max(-3.5, Math.min(3.5, cam.to[0])).toFixed(2);
    } else if (set === 'city') {
      cam.from[0] = +Math.max(-2.35, Math.min(2.35, cam.from[0])).toFixed(2);
      if (cam.to) cam.to[0] = +Math.max(-2.35, Math.min(2.35, cam.to[0])).toFixed(2);
      for (const [id, a] of actorEntries) {
        for (const [cx, cz] of CITY_CARS) {
          if (Math.abs(a.p[0] - cx) < 0.6 && Math.abs(a.p[1] - cz) < 1.05) {
            a.p[0] = cx < 0 ? -0.35 : 0.35;
            fixes.push(`Take ${tId}: ator "${id}" desviado do carro estacionado.`);
          }
        }
      }
    } else if (set === 'trail') {
      for (const [id, a] of actorEntries) {
        if (a.ride) continue;
        for (const [rx, rz, rr] of TRAIL_ROCKS) {
          if (Math.hypot(a.p[0] - rx, a.p[1] - rz) < rr * 1.05) {
            a.p[0] = rx < 0 ? +(rx + rr + 0.5).toFixed(2) : +(rx - rr - 0.5).toFixed(2);
            fixes.push(`Take ${tId}: ator "${id}" desviado da rocha da trilha.`);
          }
        }
      }
    }

    // Desvio de diligência (coach) e separação entre atores sobrepostos
    const coachProp = props.find((p) => p.k === 'coach');
    if (coachProp) {
      for (const [id, a] of actorEntries) {
        if (a.ride) continue;
        const cx = coachProp.p[0];
        const cz = coachProp.p[2];
        if (Math.abs(a.p[0] - cx) < 1.05 && a.p[1] > cz - 1.4 && a.p[1] < cz + 5.2) {
          a.p[0] = a.p[0] >= cx ? +(cx + 1.45).toFixed(2) : +(cx - 1.45).toFixed(2);
          fixes.push(`Take ${tId}: ator "${id}" movido para fora da trajetória da diligência.`);
        }
      }
    }

    for (let i = 0; i < actorEntries.length; i++) {
      for (let j = i + 1; j < actorEntries.length; j++) {
        const [, a1] = actorEntries[i];
        const [bId, a2] = actorEntries[j];
        if (a1.ride || a2.ride) continue;
        if (Math.hypot(a1.p[0] - a2.p[0], a1.p[1] - a2.p[1]) < 0.55) {
          a2.p = [+(a2.p[0] + 0.85).toFixed(2), a2.p[1]];
          fixes.push(`Take ${tId}: ator "${bId}" separado para não sobrepor outro personagem.`);
        }
      }
    }

    const to = cam.to || cam.from;
    const lookTo = cam.lookTo || cam.look;
    const midCam: [number, number, number] = [(cam.from[0] + to[0]) * 0.5, (cam.from[1] + to[1]) * 0.5, (cam.from[2] + to[2]) * 0.5];
    const midLook: [number, number, number] = [(cam.look[0] + lookTo[0]) * 0.5, (cam.look[1] + lookTo[1]) * 0.5, (cam.look[2] + lookTo[2]) * 0.5];
    const heroCheck = getTargetPropDistance(midCam, midLook, take);

    // 3. Foco manual quando objeto é protagonista
    if (heroCheck.isHeroProp && take.focus == null) {
      take.focus = +Math.max(0.5, heroCheck.propDist).toFixed(2);
      if (take.aperture == null) take.aperture = 0.55;
      fixes.push(`Take ${tId}: foco manual cravado no objeto protagonista (${take.focus}m).`);
    }

    // 4. Rosto de frente/3/4 e altura do olhar para atores
    if (actorEntries.length > 0 && !heroCheck.isHeroProp) {
      let anyFront = false;
      for (const [, a] of actorEntries) {
        const [ax, , az] = resolveActorWorldXZ(a, props, 0.5);
        const ry = (a.ry || 0) + (a.ride ? (props.find((p) => p.k === a.ride)?.ry || 0) : 0);
        const vLen = Math.hypot(midCam[0] - ax, midCam[2] - az) || 1;
        const dot = (Math.sin(ry) * (midCam[0] - ax) + Math.cos(ry) * (midCam[2] - az)) / vLen;
        if (dot >= -0.15) anyFront = true;
      }
      if (!anyFront) {
        const [mainId, mainActor] = actorEntries[0];
        const [ax, , az] = resolveActorWorldXZ(mainActor, props, 0.5);
        mainActor.ry = +(Math.atan2(midCam[0] - ax, midCam[2] - az) + 0.25).toFixed(3);
        fixes.push(`Take ${tId}: ator "${mainId}" girado em 3/4 para a câmera mostrar o rosto.`);
      }

      const hasFall = actorEntries.some(([, a]) => a.pose === 'fall' || a.pose === 'fallback');
      const hasCrouch = actorEntries.some(([, a]) => a.pose === 'place');
      if (!hasFall && !hasCrouch && Math.max(cam.look[1], lookTo[1]) < 0.85) {
        cam.look[1] = 1.5;
        if (cam.lookTo) cam.lookTo[1] = 1.55;
        fixes.push(`Take ${tId}: cam.look[1] elevado para altura do peito/rosto (1.5m).`);
      }

      if (hasFall) {
        const [, fa] = actorEntries.find(([, a]) => a.pose === 'fall' || a.pose === 'fallback')!;
        const [ax, , az] = resolveActorWorldXZ(fa, props, 0.5);
        const dist = Math.hypot(midCam[0] - ax, midCam[2] - az);
        if (dist < 2.4 || midCam[1] < 0.65) {
          cam.from = [+(ax + 1.2).toFixed(2), 1.45, +(az + 3.1).toFixed(2)];
          cam.to = [+(ax + 0.9).toFixed(2), 1.35, +(az + 2.6).toFixed(2)];
          cam.look = [+ax.toFixed(2), 0.75, +az.toFixed(2)];
          fixes.push(`Take ${tId}: câmera da queda aberta para plano geral mostrando o corpo inteiro.`);
        }
      }
    }
  });

  return { scene: copy, fixes };
}

// ============================================================================
// RETIMING PRECISO PELOS TEMPOS DE PALAVRA DO TTS (ESPECIFICAÇÃO ITEM 4)
// ============================================================================

export interface TtsTimedWord {
  palavra: string;
  inicio: number;
  fim: number;
}

function normWord(w: string): string {
  return String(w || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function tokenizeDialogueDisplay(dialogue: string): string[] {
  return String(dialogue || '')
    .replace(/[—–]/g, ' ')
    .split(/\s+/)
    .map((tok) => tok.replace(/^["'“”‘’([{-]+|["'“”‘’)\]}.,!?;:…-]+$/g, '').trim())
    .filter(Boolean);
}

/**
 * Realinha start, _dur e _words de cada take usando os timestamps reais de palavra devolvidos pelo TTS
 * (Edge WordBoundary, ElevenLabs alignment ou OpenAI + Whisper), eliminando escorregamento em vídeos longos.
 */
export function retimeToon3dSceneWithWords(
  scene: Toon3dSceneSpec,
  words: TtsTimedWord[],
  totalAudioDurationSec?: number
): Toon3dSceneSpec {
  const copy: Toon3dSceneSpec = JSON.parse(JSON.stringify(scene));
  if (!Array.isArray(copy.takes) || copy.takes.length === 0) return copy;

  const cleanWords = (words || []).filter((w) => w && String(w.palavra || '').trim() && Number.isFinite(w.inicio) && Number.isFinite(w.fim));
  if (cleanWords.length === 0) {
    // Fallback proporcional por contagem de palavras caso não venham timestamps
    let cur = 0;
    for (const tk of copy.takes) {
      const toks = tokenizeDialogueDisplay(tk.dialogue);
      const dur = Math.max(1.8, +(toks.length / 2.55 + 0.45).toFixed(2));
      tk.start = +cur.toFixed(3);
      tk._dur = dur;
      tk.range = formatTimeRange(tk.start, dur);
      cur += dur;
    }
    copy.duration = +Math.max(cur, totalAudioDurationSec || cur).toFixed(3);
    return copy;
  }

  // Alinhamento guloso com janela de busca por similaridade de token para absorver pequenas diferenças de tokenização do Whisper/TTS
  const takeTokens = copy.takes.map((tk) => tokenizeDialogueDisplay(tk.dialogue));
  const totalExpected = Math.max(1, takeTokens.reduce((s, arr) => s + arr.length, 0));
  const sliceRanges: Array<{ startIdx: number; endIdx: number }> = [];

  let cursor = 0;
  let consumedExpected = 0;

  for (let i = 0; i < copy.takes.length; i++) {
    const toks = takeTokens[i];
    if (i === copy.takes.length - 1) {
      sliceRanges.push({ startIdx: Math.min(cursor, cleanWords.length - 1), endIdx: cleanWords.length - 1 });
      break;
    }
    if (toks.length === 0) {
      sliceRanges.push({ startIdx: cursor, endIdx: cursor - 1 });
      continue;
    }

    consumedExpected += toks.length;
    const idealEnd = Math.round((consumedExpected / totalExpected) * cleanWords.length) - 1;
    const minEnd = Math.max(cursor, Math.min(cleanWords.length - (copy.takes.length - i), cursor + Math.max(1, toks.length - 3) - 1));
    const maxEnd = Math.min(cleanWords.length - 2, Math.max(minEnd, Math.max(idealEnd + 3, cursor + toks.length + 2)));

    const lastTarget = normWord(toks[toks.length - 1]);
    const nextFirstTarget = takeTokens[i + 1]?.[0] ? normWord(takeTokens[i + 1][0]) : '';

    let bestEnd = Math.max(minEnd, Math.min(maxEnd, cursor + toks.length - 1));
    let bestScore = -1e9;

    for (let cand = minEnd; cand <= maxEnd; cand++) {
      let score = -Math.abs(cand - (cursor + toks.length - 1)) * 1.2;
      const candNorm = normWord(cleanWords[cand]?.palavra || '');
      const nextNorm = normWord(cleanWords[cand + 1]?.palavra || '');
      if (lastTarget && candNorm === lastTarget) score += 6;
      else if (lastTarget && (candNorm.startsWith(lastTarget) || lastTarget.startsWith(candNorm))) score += 3;
      if (nextFirstTarget && nextNorm === nextFirstTarget) score += 6;
      else if (nextFirstTarget && (nextNorm.startsWith(nextFirstTarget) || nextFirstTarget.startsWith(nextNorm))) score += 3;
      // Bônus para pausa natural entre frases
      const gap = (cleanWords[cand + 1]?.inicio ?? 0) - (cleanWords[cand]?.fim ?? 0);
      if (gap > 0.08) score += Math.min(3.5, gap * 8);
      if (score > bestScore) {
        bestScore = score;
        bestEnd = cand;
      }
    }

    sliceRanges.push({ startIdx: cursor, endIdx: bestEnd });
    cursor = bestEnd + 1;
  }

  // Calcula os pontos de corte exatos nas pausas naturais entre takes
  const cutStarts: number[] = [0];
  for (let i = 1; i < copy.takes.length; i++) {
    const prevRange = sliceRanges[i - 1];
    const curRange = sliceRanges[i];
    const prevEnd = prevRange.endIdx >= prevRange.startIdx ? cleanWords[prevRange.endIdx].fim : cutStarts[i - 1] + 1.5;
    const curStart = curRange.endIdx >= curRange.startIdx ? cleanWords[curRange.startIdx].inicio : prevEnd + 0.1;
    const midpoint = curStart > prevEnd ? prevEnd + (curStart - prevEnd) * 0.55 : curStart;
    cutStarts.push(+Math.max(cutStarts[i - 1] + 0.6, midpoint).toFixed(3));
  }

  const lastWordFim = cleanWords[cleanWords.length - 1].fim;
  const finalDuration = +Math.max(
    lastWordFim + 0.35,
    totalAudioDurationSec || 0,
    cutStarts[cutStarts.length - 1] + 1.2
  ).toFixed(3);

  for (let i = 0; i < copy.takes.length; i++) {
    const tk = copy.takes[i];
    const st = cutStarts[i];
    const en = i + 1 < copy.takes.length ? cutStarts[i + 1] : finalDuration;
    const dur = +Math.max(0.6, en - st).toFixed(3);
    tk.start = st;
    tk._dur = dur;
    tk.range = formatTimeRange(st, dur);

    const { startIdx, endIdx } = sliceRanges[i];
    const slice = endIdx >= startIdx ? cleanWords.slice(startIdx, endIdx + 1) : [];
    const dispTokens = takeTokens[i];

    if (slice.length > 0) {
      tk._words = slice.map((w, k) => {
        const label = slice.length === dispTokens.length ? dispTokens[k] : w.palavra;
        const relStart = +Math.max(0, w.inicio - st).toFixed(3);
        const relEnd = +Math.min(dur, Math.max(relStart + 0.05, w.fim - st)).toFixed(3);
        return [label, relStart, relEnd];
      });
    } else if (dispTokens.length > 0) {
      tk._words = dispTokens.map((tok, k) => {
        const rs = +((k / dispTokens.length) * dur).toFixed(3);
        const re = +(((k + 1) / dispTokens.length) * dur).toFixed(3);
        return [tok, rs, re];
      });
    } else {
      tk._words = [];
    }
  }

  copy.duration = finalDuration;
  return copy;
}

// ============================================================================
// CENA DE REFERÊNCIA OFICIAL: BLACK BART (15 TAKES • ESTILO RICKSCLIPS)
// ============================================================================

export const BLACK_BART_SCENE: Toon3dSceneSpec = {
  slug: 'black_bart',
  title: 'O ladrão que nunca carregou a arma (estilo RicksClips, 9:16)',
  format: '9:16',
  world: 'western',
  duration: 68.29,
  takes: [
    {
      id: 1,
      dialogue: 'Ele assaltou vinte e oito diligências, e a arma dele nunca teve uma bala.',
      title: '1. Gancho com Paradoxo',
      set: 'trail',
      lightMode: 'ricksday',
      actors: { bart: { p: [-1.2, 0.5], pose: 'shotgun', face: 'stoic', ry: 0.5 } },
      props: [{ k: 'coach', p: [0, 0, -38], q: [0, 0, -16], ry: 0, linear: true }],
      cam: { from: [2.2, 0.55, 5.5], to: [1.4, 0.8, 4.2], look: [-0.8, 1.5, 0], lookTo: [-0.9, 1.6, -0.5], fov: 52 },
      start: 0,
      _dur: 4.54,
      range: '00:00 - 00:04',
    },
    {
      id: 2,
      dialogue: 'Califórnia, mil oitocentos e setenta e sete. Na estrada da serra, a diligência da Wells Fargo freia.',
      title: '2. Contexto na Serra',
      set: 'trail',
      lightMode: 'ricksday',
      fx: 'dust',
      fxAt: [0, -10],
      actors: { driver: { p: [0, 0], pose: 'drive', face: 'shock', ride: 'coach', off: [0, 1.6, 1.5] } },
      props: [{ k: 'coach', p: [0, 0, -28], q: [0, 0, -12], ry: 0 }],
      cam: { from: [5, 4.5, -4], to: [3.2, 2.2, -6], look: [0, 1.6, -16], lookTo: [0, 1.8, -11], fov: 48 },
      start: 4.54,
      _dur: 7.06,
      range: '00:04 - 00:11',
    },
    {
      id: 3,
      dialogue: 'Um homem com um saco de farinha na cabeça aponta uma espingarda.',
      title: '3. O Saco de Farinha',
      set: 'trail',
      lightMode: 'ricksday',
      actors: { bart: { p: [0, 0], pose: 'shotgun', face: 'stoic', ry: 3.1416 } },
      props: [
        { k: 'coach', p: [0, 0, -12], ry: 0 },
        { k: 'flourbag', p: [0.75, 0, -0.9], ry: 0.4 },
      ],
      cam: { from: [1.9, 0.75, -2.6], to: [1.0, 1.5, -2.9], look: [0.75, 0.35, -0.9], lookTo: [0, 1.75, 0], fov: 48 },
      start: 11.6,
      _dur: 3.98,
      range: '00:11 - 00:15',
    },
    {
      id: 4,
      dialogue: 'Educado, ele pede: por favor, jogue o cofre.',
      title: '4. Pedido Educado',
      set: 'trail',
      lightMode: 'ricksday',
      actors: { bart: { p: [0, 0], pose: 'polite', face: 'stoic', ry: 3.1416 } },
      props: [{ k: 'coach', p: [0, 0, -12], ry: 0 }],
      cam: { from: [-0.9, 1.7, -2.6], to: [-0.6, 1.75, -2.1], look: [0, 1.85, 0], fov: 44 },
      start: 15.58,
      _dur: 4.08,
      range: '00:15 - 00:19',
    },
    {
      id: 5,
      dialogue: 'O cocheiro, tremendo, joga o cofre no chão.',
      title: '5. Cofre Jogado',
      set: 'trail',
      lightMode: 'ricksday',
      actors: {
        bart: { p: [0, 0], pose: 'shotgun', face: 'stoic', ry: 3.1416 },
        driver: { p: [0, 0], pose: 'throw', face: 'sweat', ride: 'coach', off: [0, 2.2, 1.4] },
      },
      props: [
        { k: 'coach', p: [0, 0, -12], ry: 0 },
        { k: 'strongbox', p: [0, 2.6, -10.4], q: [2.4, 0, -9.8], arc: 1.4, spin: true },
      ],
      cam: { from: [1.0, 1.9, 1.2], to: [0.7, 2.0, -0.6], look: [0, 2.9, -10.5], lookTo: [1.6, 1.6, -9.8], fov: 40 },
      focus: 10.5,
      aperture: 0.4,
      start: 19.66,
      _dur: 3.6,
      range: '00:19 - 00:23',
    },
    {
      id: 6,
      dialogue: 'Ele arromba o cofre com um machado e pega o ouro.',
      title: '6. Machado e Ouro',
      set: 'trail',
      lightMode: 'ricksday',
      fx: 'gold',
      fxAt: [2.4, -9.8],
      actors: { bart: { p: [1.45, -9.8], pose: 'chop', face: 'stoic', ry: 1.5708 } },
      props: [
        { k: 'coach', p: [0, 0, -12], ry: 0 },
        { k: 'strongbox', p: [2.4, 0, -9.8], open: true, openAt: 1.2 },
      ],
      cam: { from: [5.3, 1.4, -11.4], to: [5.0, 1.25, -11.0], look: [2.0, 1.0, -9.8], fov: 55 },
      start: 23.26,
      _dur: 3.19,
      range: '00:23 - 00:26',
    },
    {
      id: 7,
      dialogue: 'E, em alguns assaltos, deixava um poema assinado: Black Bart.',
      title: '7. O Poema Assinado',
      set: 'trail',
      lightMode: 'sunset',
      props: [{ k: 'poem', p: [0, 0.45, -1], rx: -0.35 }],
      cam: { from: [0.25, 1.25, 0.4], to: [0.05, 1.0, -0.15], look: [0, 0.8, -1], fov: 45 },
      focus: 1.1,
      start: 26.45,
      _dur: 4.73,
      range: '00:26 - 00:31',
    },
    {
      id: 8,
      dialogue: 'Oito anos. Vinte e oito assaltos. Nenhum tiro.',
      title: '8. Mapa dos 28 Assaltos',
      set: 'interior',
      kit: 'office',
      lightMode: 'tavern',
      room: 4863012,
      roundWindow: false,
      actors: { det1: { p: [0, -1.7], pose: 'point', face: 'grit', ry: 0 } },
      props: [{ k: 'map', p: [0, 0, 0], n: [0, 28] }],
      cam: { from: [0.4, 2.6, 2.6], to: [0.2, 2.3, 2.0], look: [0, 1.1, -0.7], fov: 55 },
      start: 31.18,
      _dur: 5.11,
      range: '00:31 - 00:36',
    },
    {
      id: 9,
      dialogue: 'Os detetives da Wells Fargo estavam ficando loucos.',
      title: '9. Detetives Enlouquecendo',
      set: 'interior',
      kit: 'office',
      lightMode: 'tavern',
      room: 4863012,
      roundWindow: false,
      actors: {
        det1: { p: [-0.8, -2.6], pose: 'dazedhead', face: 'shock', ry: 0.15 },
        det2: { p: [0.9, -2.3], pose: 'shrug', face: 'sweat', ry: -0.2 },
      },
      props: [{ k: 'board', p: [0, 0, -4.3] }],
      cam: { from: [0.4, 1.6, 2.6], to: [0.1, 1.55, 1.8], look: [0, 1.6, -3], fov: 55 },
      start: 36.29,
      _dur: 3.48,
      range: '00:36 - 00:39',
    },
    {
      id: 10,
      dialogue: 'Até que, num assalto, ele foge rápido demais e deixa cair um lenço.',
      title: '10. O Lenço Cai na Fuga',
      set: 'trail',
      lightMode: 'sunset',
      actors: { bart: { p: [1.6, -9], q: [0.3, 0.2], pose: 'run', face: 'stoic', ry: -0.15 } },
      props: [{ k: 'hanky', p: [1.3, 1.3, -5.5], q: [0.9, 0.05, -2.5], fly: true, linear: true, s: 0.8 }],
      cam: { from: [-1.6, 1.1, 5.5], to: [-1.3, 1.0, 4.6], look: [1.3, 1.3, -5], lookTo: [1.0, 1.1, -1], fov: 48 },
      start: 39.77,
      _dur: 4.7,
      range: '00:39 - 00:44',
    },
    {
      id: 11,
      dialogue: 'No canto do lenço, uma marca de lavanderia: F, X, zero, sete.',
      title: '11. Raio-X da Marca F.X.0.7',
      set: 'trail',
      lightMode: 'sunset',
      props: [{ k: 'hanky', p: [0, 0.04, 0], rx: -1.5708, flutter: 0.015 }],
      cam: { from: [0.35, 0.95, 0.7], to: [0.2, 0.6, 0.38], look: [0.08, 0, 0.06], fov: 45 },
      focus: 0.7,
      start: 44.47,
      _dur: 5.88,
      range: '00:44 - 00:50',
    },
    {
      id: 12,
      dialogue: 'Os detetives batem em noventa lavanderias de San Francisco.',
      title: '12. Escalada: 90 Lavanderias',
      set: 'street',
      lightMode: 'ricksday',
      actors: {
        det1: { p: [-0.5, -12], q: [-0.5, -3], pose: 'walk', face: 'grit', ry: 0 },
        det2: { p: [0.6, -12.8], q: [0.6, -3.8], pose: 'walk', face: 'sweat', ry: 0 },
      },
      props: [{ k: 'counter', p: [2.6, 0.6, -4], ry: -1.0, n: [1, 91], top: 'LAVANDERIA' }],
      cam: { from: [1.0, 1.7, -6.5], to: [1.1, 1.7, 1.0], look: [0, 1.7, -11], lookTo: [0, 1.6, -3], fov: 52 },
      start: 50.35,
      _dur: 3.86,
      range: '00:50 - 00:54',
    },
    {
      id: 13,
      dialogue: 'Na última, o dono olha a marca e diz: esse é do senhor Bolton.',
      title: '13. A Lavanderia Revela',
      set: 'interior',
      kit: 'laundry',
      lightMode: 'tavern',
      room: 8030874,
      roundWindow: false,
      actors: {
        laund: { p: [0, -1.8], pose: 'point', face: 'smirk', ry: 0, hat: false },
        det1: { p: [1.4, 0.1], pose: 'idle', face: 'shock', ry: -2.4 },
      },
      props: [
        { k: 'laundry', p: [0, 0, -2] },
        { k: 'hanky', p: [-0.3, 1.12, -0.95], rx: -1.5708, flutter: 0.01, s: 0.7 },
      ],
      cam: { from: [-0.9, 1.6, 2.1], to: [-0.6, 1.65, 1.5], look: [0.2, 1.6, -1.8], fov: 50 },
      start: 54.21,
      _dur: 4.7,
      range: '00:54 - 00:58',
    },
    {
      id: 14,
      dialogue: 'Bolton era um senhor elegante, de bengala, que jantava toda noite ao lado da delegacia.',
      title: '14. O Jantar ao Lado do Xerife',
      set: 'interior',
      kit: 'dinner',
      lightMode: 'tavern',
      room: 6957604,
      actors: { bolton: { p: [0, -0.95], pose: 'dine', face: 'smirk', ry: 0 } },
      props: [
        { k: 'dinner', p: [0, 0, 0] },
        { k: 'sheriffsign', p: [2.6, 0, -4.35] },
      ],
      cam: { from: [1.1, 1.4, 2.3], to: [0.6, 1.35, 1.6], look: [0, 1.3, -1], fov: 48 },
      start: 58.91,
      _dur: 5.4,
      range: '00:58 - 01:04',
    },
    {
      id: 15,
      dialogue: 'Preso, ele só admitiu um único assalto: o último.',
      title: '15. Final Seco na Cela',
      set: 'interior',
      kit: 'jail',
      lightMode: 'suspense',
      room: 3424346,
      roundWindow: false,
      actors: { bolton: { p: [0, -0.6], pose: 'crossarms', face: 'smirk', ry: 0 } },
      props: [{ k: 'bars', p: [0, 0, 0.9] }],
      cam: { from: [0.5, 1.6, 3.2], to: [0.3, 1.62, 2.3], look: [0, 1.65, -0.6], fov: 46 },
      start: 64.31,
      _dur: 3.98,
      range: '01:04 - 01:08',
    },
  ],
};
