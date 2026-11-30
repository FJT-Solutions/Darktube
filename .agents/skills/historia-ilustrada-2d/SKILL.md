---
name: darktube-illustrated-2d-story
description: "Monta vídeos longos ou episódicos de histórias narradas em 2D ilustrado (suspense/drama, estilo 'O Sinal das 23h58' ou 'A Passageira') no palco html_svg_3d_stage do DarkTube, em partes de 30–55 s (para longa de 8–10 min no YouTube) ou >= 61 s (para TikTok Creator Rewards). Cobre bíblia da história, roteiro aprovado, referências em chroma verde, placas consistentes no Google Flow, personagem colado por código (paste_character.mjs), seleção explícita de voz (Edge TTS no narrador, ElevenLabs nos personagens), corte de silêncios, legendas com palavras exatas sem símbolos, câmera por foco e zoom, SFX com loop contínuo, renderização resumível por partes, QA por pranchas de contato e junção sem barra superior. Também responde pelo apelido historia-ilustrada-2d. Use para criar, continuar ou corrigir histórias ilustradas no DarkTube."
---

# 🎬 DarkTube Illustrated 2D Story Engine (`historia-ilustrada-2d`)

Método completo e consolidado de ponta a ponta para produção de histórias narradas em ilustração 2D com profundidade multi-camada no palco `html_svg_3d_stage` do DarkTube (`1920×1080`, `30fps`, `libx264 + aac`).  
Consolida todas as regras, parâmetros técnicos, scripts de automação e lições aprendidas nas 14 partes de *"O Sinal das 23h58"* e nas produções de suspense/drama do canal.

---

## 📌 Regras Inegociáveis do Nathan (Diretrizes Operacionais)

1. **O que é dito aparece:** Se a fala cita um personagem, um objeto ou uma ação, isso deve estar visível no take *no momento exato da palavra*. A fala de um personagem mostra quem está falando. Se a fala muda de ação ou foco no meio, divida o take em dois (shots com `cut` na palavra exata).
2. **Roteiro aprovado antes de gerar:** O plano de takes deve ser estruturado em tabela (`cena`, `fala`, `o que aparece`, `origem da imagem`), explicitando o sentido dramático de cada elemento. Mesmo sob delegação total (*"crie o vídeo inteiro"*), o roteiro deve respeitar estritamente a bíblia da história.
3. **Bíblia da história:** Antes de escrever partes novas de uma série, liste o texto de TODAS as partes anteriores e fixe os fatos imutáveis: datas, anos decorridos, nomes, locais, estado dos objetos (ex.: *"locomotiva de manobra, sozinha, inteira e sem energia no túnel"*, *"37 anos"*, *"quem acendia o sinal"*). Nenhuma cena nova pode contradizer a bíblia.
4. **Geração de Imagens estritamente no Google Flow:** Usar `darktube_generate_image` (motor `Nano Banana Pro` / Imagen 3). É terminantemente proibido trocar para DALL-E/OpenAI. Enfileirar 1 pedido por vez, mantendo intervalo humano (`>= 18s`) para evitar alertas de atividade incomum. Se `unusualRetries > 0`, pausar e avisar.
5. **Correção cirúrgica e mínima:** Modificar apenas o elemento pontuado pelo Nathan; nunca refazer câmera, enquadramento ou takes já aprovados sem solicitação explícita.
6. **Personagem colado por código (`scripts/paste_character.mjs`):** O Flow frequentemente erra altura relativa, proporção e posicionamento em cenários fechados. Para tomadas onde a posição/altura importa, recorte o sprite em chroma e cole por código no cenário. Deixe o Flow gerar a cena apenas quando houver interação física complexa (dois personagens se abraçando, segurando objeto compartilhado).
7. **Referências em Chroma Key verde plano `#00FF00`:** Folhas de personagem de corpo inteiro em 360° (frente, perfil, 3/4 costas), expressões e poses. Somente o cenário base leva fundo.
8. **Seleção Explícita de Voz (Proibida Cascata Silenciosa):**
   - **Narrador (`n`):** Edge TTS neural em português (`pt-BR-AntonioNeural`, rate `-6%`, pitch `-10Hz`).
   - **Personagens:** ElevenLabs (`eleven_multilingual_v2`) com voz dedicada e fixa por ID (ex.: tom cansado e grave para idosos, jovem e enérgico para flashbacks).
   - **Rádio / Comunicação:** Áudio filtrado via bandpass (`highpass=f=400,lowpass=f=3200,acompressor=threshold=-18dB:ratio=6,volume=1.6`).
9. **Legendas com Palavras Exatas & Zero Símbolos:**
   - Sempre repassar `words` oficiais no render JSON para não depender de re-transcrição automática.
   - Números falados sempre convertidos em dígitos nos tokens visuais (`87`, `1987`, `23h58`).
   - Horário falado (*"vinte e três e cinquenta e oito"*) é unificado no token único `"23h58"`.
   - Máximo de **2 linhas** na tela (fonte ajustada até caber).
   - **Zero símbolos monetários ou gráficos** (`[$€£%#*@&_=+<>|\/]`).
10. **Textos em Objetos (Caderno, Calendário, Placa de Metal):** Gerar a placa base **em branco** no Flow e estampar o texto em alta definição por código (SVG/Sharp), surgindo no milissegundo em que a palavra correspondente é pronunciada.
11. **Inspeção Visual Obrigatória por Folhas de Contato (Contact Sheet):**
    - Verificar cada parte por pranchas de contato antes de entregar.
    - Relatar de forma transparente o que foi verificado (frames, sincronia de cortes, áudio).
12. **Auditoria de Áudio Pré-Entrega:** Ouvir e verificar SFX e trilha. Efeitos de passos e ambiências longas **devem ter `loop: true`** e volume contido (`0.45–0.52`). Locomotivas desligadas e enferrujadas não têm som de motor ligado!
13. **Remoção da Barra Superior (~17px):** Aplicar filtro de corte `crop=1890:1063:15:17,scale=1920:1080` para remover a barra procedural do canvas.
14. **TikTok Creator Rewards vs. Longa YouTube:**
    - **TikTok (Monetização / Creator Rewards):** Cortes verticais (`9:16`) DEVEM ter no mínimo **61 segundos** (ideal: 65–75 s), com gancho forte nos primeiros 3 s.
    - **YouTube (Série / Longa):** Partes de **35–55 s** garantem excelente dinamismo antes da junção no longa-metragem (`merge_all.mjs`).
15. **Flashback & Consistência Temporal:** Para flashbacks (ex.: Jair e Osvaldo jovens nos anos 80), gerar folhas de personagem dedicadas de época (sem cabelos brancos/rugas, roupas da época), mantendo a mesma paleta visual.
16. **Proibição de Comandos Destrutivos:** Nunca fazer `git commit`, `git push` ou deploy sem autorização direta.
17. **Portão de entrega (`scripts/final_check.mjs`):** antes de entregar qualquer parte, rodar o script com o spec e o MP4. Ele bloqueia (exit 1) se faltar legenda, símbolo proibido na legenda, voz, faixa de áudio, duração mínima ou volume. Avisa quando a fala cita um nome que a descrição da cena não mostra. Ele confere arquivos e faixas, **não a imagem**: a prancha de contato (regra 11) continua obrigatória. Ouvir o mix para SFX e chuva, porque o spec resolvido não os lista.
18. **Roteiro de retenção:** a 1ª frase é o ato mais estranho da história; depois, uma ação visível por frase; o motivo só aparece no fim ("Você vê,"). Cada parte termina no ponto mais tenso, com chamada para a parte seguinte e, se for série, contador de partes. Nenhum take dura mais de 3 s sem mudar a imagem (corte, zoom, novo elemento ou estado do objeto).
19. **Ameaça visível:** em cena de suspense, a ameaça tem que ser legível na imagem (silhueta, posição, objeto), não só no som. Antes de gerar, escrever no plano de takes **onde** e **quando** ela aparece. Quando a fala cita o personagem ameaçador (ex.: Severino), ele aparece no take, sem exceção.
20. **Anatomia e contato:** conferir braço inteiro (ombro, cotovelo, pulso coerentes), pernas saindo da mesma pélvis e mão realmente tocando o objeto (volante, bebê). Não esticar o braço para alcançar objeto: reposicionar o objeto ou simplificar a pose.
21. **Comparar com a referência, não só com o plano:** depois de renderizar, colocar quadros do vídeo ao lado de quadros da referência (história aprovada) e comparar enquadramento, quantidade de cenário, céu e proporção do personagem. Se ficou mais pobre, corrigir o prompt e refazer, em vez de remendar à mão.
22. **Kit de publicação:** depois da aprovação do vídeo, gerar o kit (ver [`references/PUBLISHING_KIT.md`](./references/PUBLISHING_KIT.md)): 5 títulos, descrição, comentário fixado e checklist. Postar continua dependendo do Nathan.
23. **Ângulo antes do tema:** tema conhecido sem nada faltando não gera clique; o ângulo gera. Antes do roteiro, escrever em uma frase o ângulo ("o que o público acha que sabe" x "o que não encaixa"). A história tem que caber em uma frase que a pessoa repete ao enviar para alguém.
24. **Teste das 2 frases:** título e capa saem antes do roteiro, e as 2 primeiras frases da fala têm que bater com a promessa do título. Contexto vai para depois. Definir antes de escrever **o único momento** para o qual a parte constrói e **a última frase** que fica.
25. **Costura causal:** cada cena se liga à seguinte por "mas" ou "então", nunca por "e depois". Tudo o que aparece tem consequência (a arma de Tchekhov: objeto mostrado e nunca usado é cortado). Take que não traz informação nova é cortado.
26. **Capa por quadro congelado:** a capa é o quadro mais estranho da parte (ameaça visível, objeto fora do lugar), com 3 camadas (fundo, assunto, texto curto). Teste do texto: se tirar a palavra "segredo" ou equivalente mata a curiosidade, o texto é bom. Capa não revela o final.

---

## 🛠️ Ferramentas & Scripts da Skill (`scripts/`)

| Script | Função Principal |
| :--- | :--- |
| [`render_part.mjs`](./scripts/render_part.mjs) | Renderizador genérico de parte visual via spec JSON (`parts/pN.json`). Valida cuts, converte coordenadas normalizadas `(u, v, z)` em pan/zoom, ajusta takes curtos ($< 1.55\text{s}$) e envia para `html_svg_3d_stage`. |
| [`paste_character.mjs`](./scripts/paste_character.mjs) | Cola sprite 2D com erosão de borda anti-franja verde e modulação de brilho/saturação para integrar com a luz da placa. Suporta `--flip` para ajustar o olhar em diálogos. |
| [`flowgen.mjs`](./scripts/flowgen.mjs) | Cria e aguarda jobs no Google Flow via banco Postgres (`DATABASE_URL`) com intervalos seguros anti-bloqueio. |
| [`mcp_client.mjs`](./scripts/mcp_client.mjs) / [`mcp.mjs`](./scripts/mcp.mjs) | Conectores HTTP para chamadas locais diretas às tools MCP do DarkTube (`darktube_render_html_svg_video`, `darktube_generate_image`, etc.). |
| [`trim_pauses.mjs`](./scripts/trim_pauses.mjs) | Detector e podador de silêncios desnecessários em faixas unificadas, gerando mapa de cortes (`cuts`) e `timeline_pN_trim.json`. |
| [`chroma_cutout.py`](./scripts/chroma_cutout.py) | Recorte alfa de alta precisão em `#00FF00` com proteção `is_ink` para traços pretos e despill de borda. |
| [`merge_parts.mjs`](./scripts/merge_parts.mjs) | Junta partes sequenciais com normalização de vídeo (`1920×1080@30fps`, lanczos) e áudio stereo 44.1kHz AAC. |
| [`final_check.mjs`](./scripts/final_check.mjs) | Portão de entrega: legenda, voz, áudio, duração, volume e aviso de nome citado que a cena não mostra. Exit 1 bloqueia. |
| [`merge_all.mjs`](./scripts/merge_all.mjs) | Compila o filme completo com prancha de contato 14-tiles e upload automático para o storage. |

---

## 📋 Especificação de Cena (`parts/pN.json`)

Estrutura padrão consumida pelo [`render_part.mjs`](./scripts/render_part.mjs):

```json
{
  "part": 8,
  "title": "O Sinal das 23h58 - Parte 8",
  "timeline": "timeline_p8_final_trim.json",
  "words": "words_p8_final.json",
  "audioKey": "part8_final",
  "names": { "raf": "Rafael", "osv": "Osvaldo", "jair": "Jair" },
  "ambient": [{ "k": "rain_roof", "vol": 0.25 }],
  "shots": {
    "s1": [
      {
        "plate": "@p8_14_plates.p8_mesa",
        "from": [0.5, 0.5, 1.0],
        "to": [0.5, 0.45, 1.15]
      }
    ],
    "s6": [
      {
        "plate": "@p8_14_plates.p8_sala",
        "from": [0.55, 0.55, 1.9],
        "to": [0.55, 0.5, 2.0]
      },
      {
        "plate": "@p8_14_plates.p8_detalhe",
        "cut": "era",
        "from": [0.5, 0.48, 1.6],
        "to": [0.29, 0.47, 2.0],
        "overlays": [{ "url": "<url_svg_texto>", "at": "não" }],
        "sfx": [{ "k": "clock_tick", "at": "relógio", "vol": 0.42, "loop": true }]
      }
    ]
  }
}
```

* **`from` / `to` `[u, v, z]`**: Ponto normalizado $(0.0\text{ a }1.0)$ mantido no centro da tela e zoom óptico ($1.0 = \text{placa inteira}$, $1.6\text{ a }2.2 = \text{close no rosto}$).
* **`cut`**: Palavra da narração ou tempo relativo em segundos para trocar de shot na mesma fala.
* **`sfx` / `loop: true`**: Garante continuidade do efeito sonoro em takes de caminhada ou chuva.

---

## ⚠️ Armadilhas Técnicas Conhecidas (E Como Evitá-las)

1. **Take $< 1.5\text{s}$ no Servidor:** O motor `html-svg-templates.ts` estica artificialmente takes com menos de 1.5s (`Math.max(1.5, ...)`), dessincronizando todos os cortes subsequentes da voz. O [`render_part.mjs`](./scripts/render_part.mjs) contorna isso emprestando automaticamente tempo do take vizinho (garantindo mínimo de $1.55\text{s}$).
2. **Zoom Ease-Out vs. Pan Linear:** Pan grande combinado com zoom forte desloca o rosto do centro no meio da transição. **Solução:** comece a câmera já próxima do ponto de foco e limite variações de zoom a no máximo $\approx 1.3\times$.
3. **Número 23h58 em Pedaços:** Whisper divide *"vinte e três e cinquenta e oito"* em *"23 e 58"*. O renderizador unifica automaticamente em um único token `"23h58"`.
4. **Camada $z = 0$:** No palco, `z: 0` cai no fallback `300` (fundo). Use sempre $z \ge 10$ ($z: 20$ primeiro plano, $z: 60$ personagem, $z: 140$ médio plano, $z: 300$ placa de fundo).
5. **Passos Curtos Cortados:** Passos em brita ou assoalho têm duração curta ($\approx 2.5\text{s}$). Se a tomada durar 6 segundos, **exige `loop: true`**, senão o áudio do passo corta no meio da fala.
6. **Sombra no Centro vs. Pés:** O palco projeta sombras no centro do quadro; desenhe ou embute a sombra de contato nos próprios pés do sprite PNG.
7. **Perda de Alfa no Sharp:** `sharp.joinChannel` pode perder canal alfa em composições com máscara. A erosão de 2px anti-franja verde deve ser feita diretamente nos bytes brutos da máscara (conforme implementado em [`paste_character.mjs`](./scripts/paste_character.mjs)).
8. **Olhar em Direção Errada:** Se dois personagens dialogam, quem está à direita deve olhar para a esquerda (`--flip` via `paste_character.mjs`). Se entram no túnel, usar sprite de costas 3/4.
9. **Ambiente Windows / PowerShell / Cockpit:** Comandos em segundo plano que acessam o banco Postgres precisam de `node --env-file=.../.env.local`. Se um script cair por falta de env, não gere novamente no Flow: recupere o job pelo ID existente no banco.
10. **Chuva por cima copia a chuva da imagem (nada fixo):** só entra em cena externa cuja placa já mostra chuva. Direção, espessura e brilho vêm da própria placa: rode `python scripts/measure_rain.py <placa-ou-quadro>.png` (use a placa realmente usada no take, ou um quadro do vídeo; placas parecidas dão inclinações diferentes) e passe o resultado ao script. `tilt` 0 = vertical, negativo = inclinada para a esquerda. Uso: `node scripts/rain_overlay.mjs --in v.mp4 --out v_rain.mp4 --scenes "0-21.9,49.8-63.2" --tilt -0.21 --width 2.25 --alpha 0.7`. Cena interna ou placa sem chuva (`has_rain: false`): sem camada. Inclinações diferentes entre cenas: rode uma vez por inclinação. Conferir o resultado em ampliação ao lado da chuva da imagem antes de aprovar. Limite: o medidor confunde bordas fortes (cédula, janelas) com chuva em placas internas; só vale em cena externa, e a espessura medida varia pouco, então confirme a olho.

---

## 🎯 Documentos de Referência Complementares
- [`references/STAGE_3D_CONTRACT.md`](./references/STAGE_3D_CONTRACT.md) — Contrato de camadas Z, animação física, safe zone e pipeline de legendas.
- [`references/PROMPTS_AND_CHROMA.md`](./references/PROMPTS_AND_CHROMA.md) — Engenharia de prompts e bíblia visual para personagens e placas no Google Flow.
