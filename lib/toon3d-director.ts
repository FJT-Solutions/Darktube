import { callFlowLLM, type FlowProvider } from '@/lib/flow-llm';
import { resolveDirectorCandidates } from '@/lib/threejs-director';
import {
  BLACK_BART_SCENE,
  TOON3D_ACTOR_OPTIONS,
  TOON3D_CAMERA_PRESETS,
  TOON3D_FACE_OPTIONS,
  TOON3D_KIT_OPTIONS,
  TOON3D_LIGHT_OPTIONS,
  TOON3D_POSE_OPTIONS,
  TOON3D_PROP_OPTIONS,
  TOON3D_SET_OPTIONS,
  applyToon3dCameraPreset,
  autoFixToon3dScene,
  retimeToon3dSceneWithWords,
  validateToon3dScene,
  type Toon3dCameraPresetId,
  type Toon3dSceneSpec,
  type Toon3dTakeSpec,
  type Toon3dValidationReport,
} from '@/lib/toon3d-catalog';

const list = (items: Array<{ value?: string; id?: string; label: string }>) =>
  items.map((o) => `${o.value || o.id} (${o.label})`).join(', ');

// RicksClips formula learned frame by frame (skill ricksclips-style in the Cockpit vault)
const SYSTEM_PROMPT = `Você é o roteirista e diretor do template "Toon 3D" do DarkTube (estilo RicksClips: mundo 3D toon de faroeste, bonecos de perna longa, legenda palavra a palavra).
Escreva em português do Brasil e devolva APENAS JSON puro.

FÓRMULA DO ROTEIRO (cerca de 55 segundos, 12 a 15 frases curtas, cerca de 140 palavras):
1. Gancho com paradoxo na 1ª frase.
2. Contexto em 1 frase (lugar e época).
3. Rejeição ou obstáculo com humor.
4. Ação escondida.
5. Escalada com várias pessoas reagindo.
6. Raio-X do mecanismo (como o truque funciona), com um objeto em close.
7. Final seco, sem moral da história.
Conte em 3ª pessoa uma história com ação. Cada frase é UMA ação visível na tela. Nada de aula abstrata em 2ª pessoa. Números por extenso, sem símbolos.

DIREÇÃO (obrigatória):
- Rosto sempre de frente ou em 3/4; nunca um take só de costas ou só de pernas.
- Troque de lugar a cada ideia (pelo menos 4 combinações de set/kit no vídeo).
- Quando o objeto é o assunto da frase, use camPreset "hero_prop" com esse objeto em cena.
- Figurantes (e1, e2, e3) reagem com rostos diferentes nas cenas de multidão.
- Nada atravessa objeto: personagens a pelo menos 1.2 de distância entre si e dos adereços.

CATÁLOGO (use SOMENTE estes valores):
- set: ${list(TOON3D_SET_OPTIONS)}
- kit (só com set "interior"): ${list(TOON3D_KIT_OPTIONS)}
- lightMode: ${list(TOON3D_LIGHT_OPTIONS)}
- atores: ${TOON3D_ACTOR_OPTIONS.map((a) => `${a.id} (${a.label}: ${a.role})`).join('; ')}
- pose: ${list(TOON3D_POSE_OPTIONS)}
- face: ${list(TOON3D_FACE_OPTIONS)}
- props (k): ${list(TOON3D_PROP_OPTIONS)}
- camPreset: ${TOON3D_CAMERA_PRESETS.map((c) => `${c.id} (${c.desc})`).join('; ')}

FORMATO:
{"title":"...","takes":[{"id":1,"dialogue":"frase falada","title":"1. Gancho","set":"trail","lightMode":"ricksday","camPreset":"medium_34",
"actors":{"bart":{"p":[0,0],"pose":"shotgun","face":"stoic","ry":0}},"props":[{"k":"coach","p":[0,0,-12],"ry":0}]}]}
Coordenadas: p de ator é [x,z] no chão, perto da origem (|x|<=3, |z|<=4); ry em radianos (0 = de frente para a câmera padrão). p de prop é [x,y,z].`;

function extractJson(raw: string): any {
  const s = raw.replace(/```json|```/g, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('A IA não devolveu um JSON de cena válido.');
  return JSON.parse(s.slice(a, b + 1));
}

/** Turns LLM output into a playable scene: camera presets applied, catalog auto-fixes and provisional timing. */
export function normalizeToon3dScene(raw: any, topic: string): Toon3dSceneSpec {
  const presetIds = new Set(TOON3D_CAMERA_PRESETS.map((c) => c.id));
  const takes: Toon3dTakeSpec[] = (Array.isArray(raw?.takes) ? raw.takes : []).slice(0, 18).map((t: any, i: number) => {
    const { camPreset, ...rest } = t || {};
    let take: Toon3dTakeSpec = {
      ...rest,
      id: i + 1,
      dialogue: String(rest.dialogue || '').trim(),
      cam: rest.cam || { from: [0, 1.6, 5], look: [0, 1.5, 0], fov: 46 },
    };
    const preset = (presetIds.has(camPreset) ? camPreset : 'medium_34') as Toon3dCameraPresetId;
    take = applyToon3dCameraPreset(take, preset);
    return take;
  }).filter((t: Toon3dTakeSpec) => t.dialogue);
  if (!takes.length) throw new Error('A IA não gerou nenhum take com fala.');
  const scene: Toon3dSceneSpec = {
    slug: 'toon3d_user',
    title: String(raw?.title || topic).slice(0, 120),
    format: '9:16',
    world: 'western',
    duration: 0,
    takes,
  };
  const { scene: fixed } = autoFixToon3dScene(scene);
  return retimeToon3dSceneWithWords(fixed, []); // word-count timing until the real voice arrives
}

export async function generateToon3dScene(input: {
  userId: string;
  topic: string;
  provider?: FlowProvider;
}): Promise<{ scene: Toon3dSceneSpec; providerUsed: FlowProvider; validation: Toon3dValidationReport }> {
  const candidates = await resolveDirectorCandidates(input.userId, input.provider);
  const example = { title: BLACK_BART_SCENE.title, takes: BLACK_BART_SCENE.takes.slice(0, 3).map(({ start, _dur, _words, range, cam, ...t }) => ({ ...t, camPreset: 'medium_34' })) };
  const userPrompt = `Ideia do vídeo: ${input.topic}\n\nExemplo do formato (início de "Black Bart"):\n${JSON.stringify(example)}\n\nCrie agora o JSON completo.`;
  let lastErr: any = null;
  for (const cand of candidates) {
    try {
      const raw = await callFlowLLM(cand.provider, cand.apiKey, SYSTEM_PROMPT, userPrompt);
      const scene = normalizeToon3dScene(extractJson(raw), input.topic);
      return { scene, providerUsed: cand.provider, validation: validateToon3dScene(scene) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Falha ao gerar a cena Toon 3D.');
}
