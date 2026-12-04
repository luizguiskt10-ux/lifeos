# LZN BOT · v0.1

O personagem 3D do ecossistema LZN e a interface visual do LZN Assistant dentro do Live OS.

**Para integrar:** copie esta pasta para dentro do projeto do Live OS e peça ao Claude Code:
> Leia `lzn-bot/docs/INTEGRACAO_CLAUDE_CODE.md` e execute, começando pelo Passo 0 (análise), sem editar nada antes de me mostrar o plano.

**Para ver:** abra `demo/index.html` no Chrome (precisa de internet para carregar o Three.js).

## Status
| Pronto e testado | Depende da integração com o Live OS |
|---|---|
| Personagem 3D procedural com 8 estados e micro-animações | Busca real no Cloud / LZN Library (provider `search`) |
| Olhos expressivos, fones que reagem à voz, anéis, partículas, holograma | Navegação real (providers `open` / `agenda`) |
| Balões, painel, resultados, central de avisos, histórico, ajustes | Progresso e tarefas reais (`progress` / `tasks`) |
| Desvio do cursor sem bloquear elementos clicáveis | Perguntas livres para o cérebro do LZN Assistant (`ask`) |
| Voz pt-BR (Chrome), atalho ⌥L, Esc, indicador de microfone, palavra-chave opcional | Notificações disparadas por eventos reais (Supabase etc.) |
| Interpretação de comandos em português (testada com os exemplos do briefing) | App flutuante no macOS (Tauri), proposto no doc |
| Economia de energia (fps por estado, pausa em aba oculta), modo reduzir movimento | Modelo `.glb` profissional (opcional, estrutura pronta) |

Docs: `docs/DESIGN.md` (personagem) · `docs/INTEGRACAO_CLAUDE_CODE.md` (integração).
