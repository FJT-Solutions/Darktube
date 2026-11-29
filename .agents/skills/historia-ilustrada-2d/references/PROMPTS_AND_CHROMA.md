# Engenharia de Prompts no Google Flow & Chroma Cutout

Este guia documenta os templates validados para manter consistência de traço, cor, figurino e iluminação entre dezenas de cenas geradas no Google Flow.

---

## 1. Cast Sheet 360° e Poses de Caminhada (Chroma `#00FF00`)
### Regras Críticas de Prompt para Chroma
- **NUNCA** aceite "fundo branco" ou "luz verde de recorte/neon green rim light" — peças de roupa escuras com reflexo verde são destruídas no despill!
- Exija explicitamente: `solid flat pure #00FF00 chromakey green background, zero green rim light, zero floor shadow, studio flat even lighting on character, clean black ink outlines`.
- Separe as poses em arquivo único limpo (**cast sheet 360°**: front, 3/4 front, profile, 3/4 back, back) + folha de expressões/caminhada (**3/4 back walk cycle**, **flashlight hold**, **seated/listening**) em grade bem espaçada para recorte automático sem sobreposição.

### Exemplo de Prompt Base (Protagonista)
> `Clean 2D graphic novel character turnaround sheet of [PERSONAGEM], [IDADE, ROUPAS FIXAS], multiple full-body views (front view, left profile, right 3/4 front view, rear 3/4 walking away view, back view), spaced apart cleanly, crisp black ink line art, cel-shaded warm tones, completely isolated on a solid flat uniform #00FF00 chromakey green background, no drop shadows on floor, no green bounce light on skin or jacket.`

---

## 2. Placas de Cenário com Continuidade Estrita (`refs`)
Sempre passe **no mínimo 1 placa âncora do mesmo ambiente** + a folha de personagem no array `refs` do Google Flow. Nunca gere cena contínua sem referência visual!

### Estrutura Recomendada do Prompt de Cena
```text
In the exact same 2D inked graphic novel art style and matching the character design/outfit from the reference images:
[SUJEITO + AÇÃO EXATA + ORIENTAÇÃO PARA ESQUERDA/DIREITA],
inside/at [CENÁRIO REFERENCIADO, MESMOS DETALHES ARQUITETÔNICOS],
[HORÁRIO / CLIMA: e.g., foggy cold night lit by a warm amber lantern and distant cold cyan moonbeam / overcast late afternoon light],
camera angle [e.g., medium over-the-shoulder shot / wide establishing shot leaving empty dark foreground space for narration captions].
No text, no watermarks, no speech bubbles, clean composition.
```

### Regra Especial para Placas com Texto em Português
Modelos generativos erram acentos ou deslocam números em quadros/jornais/calendários.
- **Solução obrigatória:** Gere no Flow o objeto com a área de escrita **em branco / vazia** (ex.: *blank open aged cream notebook page*, *blank white header strip under vintage train photo on wall calendar*) e estampe o texto oficial via **SVG + Sharp composite** em alta resolução.
- Após compor com Sharp, faça obrigatoriamente **QA visual via `read_file`** para confirmar que a coordenada `(x, y)` e o ângulo (`rotate`) coincidiram com a perspectiva da foto!

---

## 3. Pipeline de Recorte Chroma (`chroma_cutout.py`) & Grade Cromática
1. **Máscara de fundo:** converte para HSV/Lab e mede distância cromática ao verde puro `#00FF00` (`G - max(R, B)`).
2. **Proteção de nanquim (`is_ink`):** pixels com luminância baixa e baixa saturação (`max(R,G,B) < 68` e `max-min < 28`) são travados contra erosão e contra troca de matiz — mantendo os contornos pretos 100% nítidos!
3. **Despill de 3px na borda:** reduz excesso de canal verde (`G = min(G, (R+B)/2 + margem)`) apenas nos pixels de borda semitransparente onde não é `is_ink`.
4. **Habilitação de Color Grade (`--grade`):** opcionalmente aplica ajuste suave de temperatura (Reinhard leve com placa alvo `ref_bg.webp`) nas cores internas do personagem sem tocar no nanquim nem no alpha.
5. **Recorte de Sprites:** ao fatiar `cast_sheet.png` em poses individuais, corte cada bounding box + faça alinhamento de altura mantendo o pé colado na base (`bottom: 0`) antes de usar em `walkLayers`.
