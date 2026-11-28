# Minerador Local de Perfis de História Narrada em 2D (`scripts/mining`)

Minerador em Node.js (ESM) para descoberta, qualificação, ranking e extração estrutural de perfis de **história narrada / terror / mistério em 2D** no **TikTok** e **YouTube Shorts** (Facebook excluído).

## Critérios de Qualificação (Aprovados pelo Nathan)

- **TikTok:**
  - Mínimo de **10.000 seguidores**;
  - **Vários vídeos** (`>= 2`, consistentes acima da mediana do perfil, não um acidente isolado) com **duração >= 1 minuto (60s)** e **>= 100.000 visualizações nos 30 dias** após a publicação.
  - **Proteção Anti-CAPTCHA:** Usa o navegador virtual do Cockpit (`Scripts/cockpit-browser.js` + `http://127.0.0.1:3333/api/browser/action`). Se aparecer CAPTCHA, tela de login ou *"sou robô"*, o script **para imediatamente**, chama `POST /api/browser/assist` com o motivo, avise o Nathan e aguarda `controlMode` voltar a `"view"`.
- **YouTube Shorts:**
  - Mínimo de **1.000 inscritos**;
  - Projeção perto de **10 milhões de visualizações de Shorts em 90 dias** (`>= 7M` entra como "perto de 10M"; `10M` é a meta).
  - Usa `youtube-sr` nativamente e, se houver chave da API oficial do YouTube configurada no ambiente (`ytKey()`), consulta também a API oficial do YouTube Data v3.

## Comandos (Sempre via `cockpit-bg.js` para execuções longas)

### 1. Checagem de sintaxe
```bash
node --check scripts/mining/miner.mjs
```

### 2. Teste rápido (2 hashtags e 3 perfis)
```bash
node "C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-bg.js" --title "Minerador 2D - teste rápido" --cwd "C:/Users/natha/Documents/project/darktube" -- node scripts/mining/miner.mjs --quick-test --hashtags "#historiadeterror,#misterio" --profiles "tiktok:@conto_urbano,youtube:Contos de Terror,youtube:Mundo Sombras"
```

### 3. Rodada completa nas 5 hashtags/termos oficiais
```bash
node "C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-bg.js" --title "Minerador 2D - Completo" --cwd "C:/Users/natha/Documents/project/darktube" -- node scripts/mining/miner.mjs --stage all
```

### 4. Consultar andamento e logs da tarefa em background
```bash
node "C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-bg.js" --status
node "C:/Users/natha/Documents/project/Agentes de Desenvolvimento/Scripts/cockpit-bg.js" --logs <TASK_ID> 60
```

## Arquivos Gerados

- `out/mining_ranking.json`: Ranking estruturado com métricas por perfil, vídeos avaliados, `viewsPerDay` e status de aprovação.
- `out/mining_ranking.md`: Resumo executivo em Markdown com tabela comparativa.
- `out/mining/<perfil>/<video>/`:
  - `meta_e_comentarios.json`: Título, views, data, duração, hashtags e comentários mais curtidos.
  - `transcricao_cadencia.json`: Métricas de ritmo de fala e pausas medidas da transcrição.
  - `frames/frame_001.jpg...`: Quadros extraídos via `ffmpeg` (**1 frame/s nos primeiros 10s** e **1 frame a cada 3s após 10s**).
  - `padroes_estrutura.json`: **Somente estrutura narrativa** (arquétipo do gancho dos 3 primeiros segundos, número e tempo das viradas, ritmo de fala em WPM, tipo de imagem 2D e fecho), sem copiar falas literais nem enredos.
