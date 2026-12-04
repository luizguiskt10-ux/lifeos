# LZN BOT no Life OS — passagem de trabalho (04/12/2026)

Branch: `feat/lzn-bot` (criada a partir de `feat/life-ai-claude-temas`). Nenhum arquivo do app foi alterado ainda.

## Feito
- Etapa 1 (análise) concluída e **aprovada pelo Luiz**, com os padrões abaixo.
- Pacote original copiado, intocado, em `lzn-bot/`. Cópia de trabalho em `bot/` (ainda idêntica a `lzn-bot/src/`, sem o wrapper React).
- Prints "antes" dos 8 estados em `lzn-bot/docs/prints/antes/` (demo original, palco ampliado para 400×480).

## Fatos do projeto (não é React/Next)
- App = um único `index.html` em JS puro + Supabase UMD (CDN 2.45.4). Sem package.json, sem build, sem three.js.
- Rotas por hash: `go(v)` (index.html ~668). Telas: inicio, agenda, metas, habitos, livros, financas, saude, ideias, mac.
- Área logada: `showUser(u)` (~742), via `onAuthStateChange` (~732). Montar o bot ali, uma vez; destruir no logout.
- Tokens (index.html 24–29): `--bg #0A0A0B`, `--card #0F0F10`, `--card2 #141416`, `--line #2E2E31`, `--line2 #4A4A4E`, `--ink #F4F4F2`, `--body #D8D8D4`, `--mut #A9A9AD`, destaque `--cy #3DE8FF` + `--bl #2F4BFF` + `--vi #8A5CFF`, `--grad`. Temas `data-theme="golden"|"aurora"` trocam `--cy/--bl/--vi` → o bot deve reler as cores ao mudar o tema.
- Fontes: Unbounded 800 (títulos), Inter (texto), JetBrains Mono maiúsculo .14em (rótulos). Raio 8px. Vidro `rgba(15,15,16,.78)` + blur 18px (`.panel` ~85). Toast (~140): vidro .94, blur 14, faixa de 3px com `--grad` à esquerda. Cantos de visor `.vf` (~64). Grão: SVG feTurbulence (~307).
- z-index: fundo 0, conteúdo 1, abas 5, sheet 8, toast 9. Abas embaixo no celular (60px + safe area); menu lateral de 232px no desktop (≥ breakpoint ~169).
- Não existe busca no Cloud/LZN Library. A Life AI (`supabase/functions/life-ai`, Gemini, chamada por `askLifeAI()` ~1126) só monta rotina; não responde perguntas livres.
- Sem central de notificações: `toast()` (~635) + `checkReminders()` (~997, avisa 5 min antes de item da agenda) + Notification do navegador. Sem Realtime; `refreshAll` a cada 60 s.
- Dados: `plan_items`/`day_plans` (agenda), `cal-feed` (iPhone), `goals`, `habits`/`habit_checks`, `fin_entries`, `books`, `health_logs`, `ideas`, `videos`. Estado em `S` (ex.: `S.items`).

## Plano aprovado (falta fazer)
1. **CSS** (`bot/lzn-bot.css`): apontar `--lzn-*` para os tokens acima; raio 8px; vidro do `.panel`; grão do app; rótulos em JetBrains Mono, título em Unbounded; avisos com faixa de 3px `--grad` (como o toast); cantos de visor no painel; no mobile, bot acima da barra de abas; z-index abaixo do toast/sheet se cobrir.
2. **Personagem** (`bot/lzn-bot-core.js`): objeto `THEME` no topo (casco grafite verniz, tecido `--card2` com grão, cromo claro, solado `--ink`, luz = `--cy`); `--cy` só em olhos, anéis, anel dos fones, partículas e holograma; contraluz `--bl`/`--vi`; método para reaplicar cores ao trocar tema.
3. **Problemas vistos nos prints "antes"** (corrigir):
   - enquadramento: personagem pequeno no palco, sobra muito espaço em cima; aproximar a câmera;
   - visor parece aquário transparente e o boné quase some → visor mais escuro/opaco, boné e aba legíveis;
   - corpo quase todo preto, pouco recorte;
   - `listening`: mão não encosta no fone (fica afastada à direita);
   - `thinking`: mão não chega ao queixo (fica na frente do peito);
   - `sleep`: não parece sentado (pernas para frente, braços abertos);
   - `success`: no meio do pulo a cabeça sai do quadro.
   - Depois: prints "depois" de cada estado, dos balões, avisos e painel.
4. **Instalar** em `index.html`: importmap three@0.170.0 (CDN jsdelivr, igual à demo), `<link>` do CSS, `bot/lifeos-bot.js` (cola) montado em `showUser`, destruído no logout.
5. **Providers**: `open`/`agenda` → `go()`; `tasks` → itens de hoje não concluídos; `progress` → itens concluídos do dia + `goals`. **`search` e `ask` ficam sem provider** (o bot diz que não está conectado). Nunca dados de exemplo.
6. **Avisos**: em `checkReminders`, além do toast, chamar `bot.notify({ id: 'item-'+id, type: 'reminder', ... })`. Toast continua sendo a fonte da verdade; não criar segunda lista persistida.
7. Desempenho M1: idle está a 30 fps contínuos (`FPS` no core) — considerar baixar; render já pausa com aba oculta.
8. Testar logado, preencher o checklist de `INTEGRACAO_CLAUDE_CODE.md` e relatório (integrado × depende de serviço externo: voz no Safari, app desktop macOS/Tauri, modelo .glb).

## Como testar
`python3 -m http.server 8765 --bind 127.0.0.1` na raiz do projeto → `http://127.0.0.1:8765/lzn-bot/demo/index.html` (demo original, `window.lznBot`) e `http://127.0.0.1:8765/` (app).

## Regras do Luiz
Branch própria, preservar originais, não alterar páginas sem necessidade, não duplicar Cloud/IA, nada irreversível sem confirmação, testar de verdade antes de dizer que funciona.
