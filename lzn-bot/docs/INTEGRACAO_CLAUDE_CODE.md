# LZN BOT → Live OS · instruções para o Claude Code

> Cole este arquivo (ou peça "leia lzn-bot/docs/INTEGRACAO_CLAUDE_CODE.md e execute") no Claude Code,
> com a pasta `lzn-bot/` copiada para dentro do projeto do Live OS.

## Objetivo
Integrar o LZN BOT, um personagem 3D que é a interface visual do LZN Assistant, ao Live OS **sem**
mudar o design system, sem remover funções e sem duplicar o Cloud ou a IA.
O módulo já está pronto e testado como peça isolada (ver `demo/index.html`).
Seu trabalho é **conectar**, não recriar.

## O que já existe neste pacote
| Arquivo | O que é |
|---|---|
| `src/lzn-bot-core.js` | Personagem 3D procedural (Three.js) + máquina de estados + render econômico (30 fps parado, 60 em ação, 12 dormindo, pausa com a aba oculta). Aceita `.glb` via `modelUrl`. |
| `src/lzn-bot.js` | Interface: palco, balões, painel "Qual vai ser a próxima?", resultados, central de notificações, histórico, ajustes, desvio do cursor, atalhos, sons. API pública e eventos. |
| `src/lzn-voice.js` | Voz pt-BR (Web Speech API), palavra-chave "LZN" opcional, medidor de nível, `parseCommand()` testado. |
| `src/lzn-bot.css` | Estilos, todos baseados em variáveis `--lzn-*`. |
| `src/react/LznBot.tsx` | Wrapper React/Next.js. |
| `demo/index.html` | Demonstração funcional de todos os estados (dados de exemplo). |
| `build/build.mjs` | Regera a demo a partir de `src/`. |
| `docs/DESIGN.md` | Bíblia do personagem: conceito, estados, textos, regras. |

## Passo 0 — Analise antes de tocar em qualquer coisa
1. Mapeie o projeto: framework e versão (esperado: Next.js + Supabase), roteamento (app/ ou pages/), layout raiz autenticado.
2. Design system: onde estão os tokens (cores, raio, blur, tipografia, grão), o componente de card e o de notificação.
3. Cloud / LZN Library: qual função/serviço faz a busca em projetos, arquivos, referências e documentos. **Use essa, não crie outra.**
4. LZN Assistant: onde está o "cérebro" (rota de API, server action, edge function) que responde perguntas.
5. Eventos reais: de onde vêm agenda, tarefas, metas/progresso, finanças e atualizações de projeto (tabelas Supabase, realtime, cron).
6. Dependências: se `three` já existe, use a mesma versão; se não, instale `three` (módulo testado com 0.170).
7. Apresente esse mapa ao Luiz **antes** de editar, com a lista exata de arquivos que serão criados/alterados.

## Passo 1 — Instalar o módulo
- Copie `src/` para `components/lzn-bot/` (ou o padrão do projeto).
- `npm i three` (se ainda não existir).
- Monte uma única vez no layout raiz autenticado com import dinâmico (`ssr: false`), usando `react/LznBot.tsx`.
- Não altere nenhuma página existente além desse ponto de montagem.

## Passo 2 — Encaixar no design system
No CSS global (ou no tema), aponte as variáveis para os tokens que já existem. Exemplo:
```css
:root {
  --lzn-font: var(--font-sans);
  --lzn-ink: var(--color-foreground);
  --lzn-glass: var(--card-glass);
  --lzn-line: var(--border-subtle);
  --lzn-radius: var(--radius-xl);
  --lzn-blur: var(--blur-card);
  --lzn-z: 60; /* acima do conteúdo, abaixo de modais do sistema */
}
```
Se o Live OS já tem textura de grão, troque `--lzn-grain` pela mesma. Não reescreva `lzn-bot.css`.

## Passo 3 — Conectar os providers (sem duplicar nada)
O bot só mostra o que os providers retornam. Função sem provider = o bot diz "Ainda não estou conectado a isso".
```ts
const providers: LznProviders = {
  // busca existente do Cloud / LZN Library
  search: async (query, { signal, onProgress }) => {
    const r = await cloudSearch(query, { signal });            // <- função que JÁ existe
    return r.map((x) => ({ id: x.id, title: x.name, subtitle: x.meta, kind: x.type, href: x.url }));
  },
  open: async (target) => { router.push(resolveRoute(target)); return true; },  // 'projetos', item de resultado...
  agenda: async () => { router.push('/agenda'); return true; },
  progress: async () => getTodayProgress(),                   // { title, body, progress }
  tasks: async () => getPendingTasks(),                       // { title, body, items? }
  ask: async (text, { signal }) => askAssistant(text, { signal }), // cérebro do LZN Assistant
};
```
Respeite as permissões atuais: os providers rodam com a sessão do usuário; nada de chave secreta no front.

## Passo 4 — Notificações a partir de eventos reais
Ligue `bot.notify()` aos eventos que já existem (ex.: Supabase Realtime, triggers, jobs). Nunca dispare aviso de exemplo em produção.
```ts
bot.notify({
  id: `task-${task.id}`,                       // id estável evita duplicar
  type: 'reminder',                            // mission | progress | project | finance | reminder | info
  title: 'Ei, não esquece!',
  body: task.title,
  priority: task.due_soon ? 'high' : 'normal', // high fica até dispensar
  actions: [{ id: 'open', label: 'Abrir', primary: true }],
});
bot.on('action', ({ noteId, actionId }) => { /* abrir, adiar, concluir — com confirmação se for irreversível */ });
```
Se o Live OS já tiver uma central de notificações, o bot **entrega** o aviso e a central continua sendo a fonte da verdade: use o evento `notify` para sincronizar, não crie uma segunda lista persistida.

## Passo 5 — Voz
- Já funciona no Chrome/Edge (Web Speech, pt-BR). Safari: limitado.
- Atalho: `⌥ L` (Option + L). `Esc` cancela. Indicador de microfone no topo enquanto ativo.
- Escuta contínua por "LZN" é opcional, desligada por padrão e nunca religa sozinha ao recarregar.
- Resposta falada (`speechSynthesis`) existe como opção beta nos Ajustes.
- Se o app desktop for nativo, troque `createVoice` por uma implementação nativa com a **mesma API** (`listenOnce`, `cancel`, `setWakeWord`, `speak`).

## Passo 6 — macOS (preparar, não implementar agora)
Avalie a stack atual e proponha ao Luiz:
- **Tauri 2** (recomendado para M1: leve, nativo): janela extra `transparent: true`, `decorations: false`, `alwaysOnTop: true`, `skipTaskbar: true`, carregando uma rota `/bot` que renderiza só o `<LznBot/>`.
- Clique atravessando áreas vazias: `setIgnoreCursorEvents` alternado conforme o cursor estiver sobre o personagem/painel.
- Notificações sincronizadas pelo mesmo canal (Supabase Realtime), sem depender do navegador aberto.
- Minimizar para ícone: já existe nos Ajustes (`minimized`).
- Electron só se o projeto já usar.

## Regras (não negociáveis)
- Não alterar páginas sem necessidade; não remover funções; não substituir o design system.
- Não duplicar o mecanismo do Cloud nem a IA.
- Não criar notificações falsas nem dados de exemplo em produção.
- Nada irreversível sem confirmação.
- Preservar arquivos originais (trabalhe em branch).
- Manter fluidez no MacBook M1 (meta: < 3% de CPU com o bot parado, render pausa com a aba oculta).
- Testar cada etapa de verdade antes de dizer que funciona; documentar o que depende de serviço externo.

## Checklist de aceite
- [ ] Bot aparece em todas as telas autenticadas, sem cobrir botões (testar desvio).
- [ ] Clique abre o painel; `Esc` fecha; Tab navega; foco visível.
- [ ] Busca real no Cloud retorna e abre itens reais.
- [ ] "LZN, abre minha agenda" navega; "progresso" e "tarefas" usam dados reais.
- [ ] Notificação real chega com animação de entrega e pode ser dispensada.
- [ ] Voz em pt-BR no Chrome com indicador de microfone; escuta contínua só quando ligada.
- [ ] Sem erros no console; CPU baixa com o bot parado; render pausa com a aba oculta.
- [ ] Relatório final: o que está integrado e o que depende de serviço externo.

## API de referência
```ts
const bot = createLznBot({ providers, modelUrl?, sleepAfterMs?, labels?, mount? });
bot.notify(n) / bot.dismiss(id) / bot.clearNotifications()
bot.search(q) / bot.command(text) / bot.listen() / bot.cancel()
bot.open('home'|'results'|'notes'|'history'|'settings') / bot.close()
bot.say(title, sub?, { ttl?, wave?, speak? })
bot.setState(state) / bot.getState() / bot.sleep() / bot.wake()
bot.setProvider(name, fn) / bot.getSettings() / bot.setSettings(patch)
bot.on('state'|'command'|'notify'|'action'|'open'|'result', fn)   // retorna função para remover
bot.destroy()
```

## Observação sobre o modelo `.glb`
Com `modelUrl`, o módulo esconde o personagem procedural e toca as animações do arquivo pelo nome do estado.
Os olhos desenhados por código (expressões) ficam no personagem procedural; para levá-los ao `.glb`,
aplique a textura dos olhos (`createEyes().tex`) no material da malha do visor do modelo. Esse ajuste
depende do modelo final e ainda não foi feito.
