# LZN BOT — bíblia do personagem

## Conceito
O LZN BOT é a identidade viva do ecossistema LZN: a cara do LZN Assistant dentro do Live OS.
Não é mascote infantil nem chatbot corporativo. É um **piloto de estúdio**: compacto, rápido,
confiante, com cultura streetwear e acabamento de produto premium.

Frase-guia: *"Ele trabalha enquanto você cria."*

## Por que ele é assim (cada escolha tem um motivo)
| Elemento | Motivo |
|---|---|
| Cabeça grande, corpo compacto | Expressão concentrada no rosto; lê bem em 150–300 px de tela. |
| Visor escuro com olhos de luz | Os olhos são a única "tela" de expressão: mudam por estado sem precisar de boca. |
| Boné LZN, aba levemente de lado | Assinatura streetwear; o wordmark LZN fica sempre visível no topo. |
| Fones com anel de luz | É o "órgão" da voz: acendem e pulsam com o nível do microfone ao ouvir. |
| Moletom técnico granulado | Liga o personagem à textura granulada do Live OS. |
| Cromado só nas juntas, gola, punhos e cadarço | Brilho dosado: premium sem virar brinquedo. |
| Tênis chunky branco | Único bloco claro do corpo: dá peso, base e atitude. |
| Anéis de energia | Aparecem só quando ele está trabalhando (pensar, buscar, comemorar). |

## Paleta e materiais
Monocromático, como a identidade LZN: preto, grafite e branco. **A luz é o acento.**
O contraste vem de material (verniz × tecido × cromo) e de recorte de luz, não de cor.
- Casco: preto verniz com clearcoat (reflete o ambiente).
- Tecido: grafite fosco com grão.
- Cromo: quase branco, rugosidade baixa.
- Luz: branco puro, aditivo.

Se o Live OS tiver uma cor de destaque oficial, ela entra **apenas** nos elementos de luz
(olhos, anéis, anel dos fones) por uma única constante — nunca no corpo.

## Estados
| Estado | Quando | Corpo | Olhos | Efeitos | Balão |
|---|---|---|---|---|---|
| `idle` | Padrão | Respira, balança leve; micro-ações aleatórias a cada 4–10 s (inclina a cabeça, olha de lado, espreguiça, pulinho, ajusta o fone) | Confiantes, piscam, seguem o cursor | — | — |
| `hover` | Cursor chega devagar | Inclina na direção do cursor | Arregalados | — | — |
| desvio | Cursor chega rápido ou o bot cobre algo clicável | Susto rápido e desliza para a borda; volta em ~2,6 s | Surpresos | — | — |
| `listening` | Voz ativada | Mão no fone, cabeça inclinada | Arregalados, mais brilho | Anel dos fones pulsa com a voz | "Estou ouvindo…" + ondas |
| `thinking` | Processando | Mão no queixo, flutua de leve | Foco (um olho menor) | Anéis giram, partículas | — |
| `searching` | Buscando no Cloud | Opera um holograma com a mão | Varredura | Holograma com a busca e o progresso | — |
| `success` | Concluiu | Pulo com giro, braços para cima | Felizes (^ ^) | Anéis e partículas no máximo | "Pronto! Encontrei." |
| `deliver` | Chegou notificação | Acena | Olha para o card | Leve | Card conectado ao bot |
| `sleep` | Sem uso por 2 min (ajustável) | Sentado, cabeça caída | Fechados | Brilho baixo, 12 fps | "Modo descanso… Até a próxima!" |

## Voz da marca (textos)
Curto, direto, brasileiro, sem gíria forçada. Nunca promete o que não fez.
- Saudação do painel: **"Qual vai ser a próxima?"**
- Ouvindo: "Estou ouvindo…"
- Sucesso: "Pronto! Encontrei."
- Sem resultado: "Não encontrei nada."
- Sem integração: "Ainda não estou conectado a isso."
- Avisos: "Nova missão disponível." · "Boa evolução!" · "Temos novidades." · "Atualização financeira." · "Ei, não esquece!"

## Regras do personagem
- Nunca cobre conteúdo: desvia de cursor rápido e de elementos clicáveis da página.
- Nunca mostra dado inventado: avisos só de eventos reais; função sem integração é dita como tal.
- Microfone sempre explícito: indicador no topo enquanto ativo; escuta contínua é opcional e desligada por padrão.
- Movimento com propósito: respeita "reduzir movimento" do sistema e tem ajuste próprio.

## Modelo 3D profissional (próximo nível)
A versão atual é procedural (feita em código, leve, ~0 KB de assets). Para o acabamento final do
conceito, encomende ou gere um `.glb`:
- Até ~25k triângulos, texturas 1K–2K (KTX2/Basis), um único material PBR por grupo.
- Rig humanoide simples + bone/blendshape para os olhos **ou** mantenha os olhos como tela (recomendado: os olhos continuam desenhados pelo código).
- Animações com estes nomes exatos: `idle`, `hover`, `listening`, `thinking`, `searching`, `success`, `sleep`, `deliver`.
- Passe `modelUrl` para `createLznBot`: o módulo troca o personagem sem mudar a API.
