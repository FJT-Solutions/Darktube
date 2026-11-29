# Contrato do Palco `html_svg_3d_stage` (Lições Validadas em Produção)

Este documento reúne os comportamentos reais do renderer `html_svg_3d_stage` observados na renderização das Partes 1 a 6 e deve ser consultado ao escrever qualquer roteiro visual JSON.

---

## 1. Camadas e Profundidade (`z`)
1. **Armadilha do `z: 0`:** O motor avalia `Number(layer.z) || 300`. Passar `z: 0` faz `0` cair no fallback `300` (atrás de tudo!). **Use sempre `z >= 10`** (ex.: `z: 20` para frente imediata, `z: 60` para personagem em primeiro plano, `z: 140` para médio plano, `z: 300` para placa de fundo).
2. **Ordem de câmera e parallax:** Quanto maior `z`, mais lento o deslocamento lateral/zoom da câmera (`cam.panX`, `cam.zoom`), criando profundidade real 2.5D.
3. **Ancoragem nos pés:** Para personagens andando ou em pé sobre o chão, defina `anchor: 'bottom-center'` (ou alinhe o `y` pela base) e **não** coloque sombra/margem transparente falsa abaixo dos pés na imagem recortada.

---

## 2. Caminhada sem Tremor (`walkLayers`) e Recorte em Duas Etapas
- Evite deformar sprites estáticos com rotação/escala senoidal exagerada — prefira **`walkLayers`** alternando 2–3 sprites discretos (`passo esquerdo`, `meio`, `passo direito`) recortados do mesmo cast sheet 360° ou de costas 3/4.
- **Padronize os sprites do ciclo antes de subir:**
  1. Use `sharp(buf).trim({ threshold: 18 })` para remover sobras transparentes.
  2. Meça as dimensões de cada pose e padronize para a mesma altura/canvas ancorando sempre `bottom: totalHeight` e alinhando o eixo horizontal do tronco. Sem isso, o personagem "pula" 15px a cada troca de frame!
- **Lupa / Lanterna acompanhando caminhada (`walkLens`):** Quando uma luz/lupa segue um personagem caminhando, passe os dois IDs sincronizados pela mesma curva temporal `startSec -> endSec`.

---

## 3. Direcionalidade e Olhar em Diálogos (`flipX` e Seleção de Sprite)
- Antes de fechar a cena, confira **para que lado cada personagem olha**:
  - Personagem à direita conversando com alguém à esquerda -> deve olhar/apontar para a **esquerda** (ex.: `flipX: true` ou sprite `left`).
  - Lendo caderno ou analisando objeto na mesa -> direção dos olhos deve apontar para o objeto (`scaleX` negativo se o sprite original olha para a direita).
- Quando um personagem caminha entrando em um prédio/túnel/mata, use sprite de **costas em 3/4 (`back-3/4`)** em vez de perfil lateral caminhando de lado como caranguejo.

---

## 4. Contrato de Legendas e Sincronização de Áudio
1. **Fragmentação de chunks (`html-svg-3d-stage.ts`):**
   - Máximo de **6 palavras** por legenda na tela.
   - A quebra ocorre em `[.!?…]$` (observe que `:` **não** força quebra isolada — cuide de textos terminados em dois-pontos como *"Na última página, estava escrito:"* garantindo espaço/timing contínuo para a fala seguinte), pausa `> 0.5s`, troca de `speaker` ou troca de cena.
2. **Regra Híbrida de Timestamps (`words_pN.json`):**
   - **Narrador (Edge TTS):** nunca dependa só de Whisper para português literário rápido! Salve os eventos `WordBoundary` (`offset / 1e7`, `duration / 1e7`) na geração do áudio e remapeie cada palavra pelos intervalos removidos em `TL.cuts` após rodar `trim_pauses.mjs`.
   - **Personagens (ElevenLabs):** transcreva `aud/trim/pN.mp3` com `whisper-1` (`verbose_json`, `word`), filtre as palavras apenas dentro das janelas dos personagens, e execute `reconcile` contra os tokens exatos do roteiro para preservar acentos, nomes próprios (*Osvaldo*, *Rafael*, *Jair*, *Serra Negra*) e pontuação.
3. **Filtro de caracteres proibidos:** Antes de enviar o JSON para o renderer, valide `words` inteira contra `/[$€£%#*@&_=+<>|\/]/`. Se houver qualquer match, corrija imediatamente antes de renderizar.

---

## 5. Efeitos Sonoros (`sfx`) e Mixagem Físico-Narrativa
- **Formato em `stage.audio.sfx`:**
  ```json
  {
    "url": "https://darktube.fjt-solutions.com/api/storage/...",
    "startSec": 0.4,
    "endSec": 9.8,
    "volume": 0.52,
    "loop": true
  }
  ```
- **Regra do `loop: true`:** Clipes curtos de passos (`~2.5s`), chuva (`~4s`) ou zumbido elétrico devem SEMPRE usar `loop: true` sempre que `endSec - startSec` exceder a duração do arquivo de SFX; caso contrário o som acaba no meio da caminhada!
- **Coerência Física (Sem Alucinação Sonora):**
  - Trem/vagão abandonado, enferrujado e sem energia **não** tem `rumble` de motor diesel nem apito mecânico vivo!
  - Volume de passos em brita deve ficar baixo o bastante para não competir com o narrador (`volume: 0.45–0.56`).
  - Rádio antigo / estática com fala: aplicar bandpass `highpass=f=400,lowpass=f=3200,acompressor=threshold=-18dB:ratio=6` direto no `.mp3` da voz antes de montar a timeline.

---

## 6. Remoção Obrigatória da Barra Superior (`~17px`)
O compositor `html_svg_3d_stage` desenha uma linha fina de progresso no topo do frame (`~17px`). Em **toda** renderização individual de parte, aplique pós-processamento antes da entrega ou concatenação:
```text
crop=1890:1063:15:17,scale=1920:1080:flags=lanczos,setsar=1
```
*(Em filmes já recortados anteriormente, não aplique o crop uma segunda vez durante o merge final — controle isso explicitamente por parte em `merge_parts.mjs`!)*
