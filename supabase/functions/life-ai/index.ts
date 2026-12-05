// LIFE AI — o assistente pessoal LZN que monta a rotina do dia.
// Recebe o texto falado/escrito e devolve blocos com horário e duração.
// Usa o Google Gemini (plano grátis). Segredo no Supabase: GEMINI_API_KEY (nunca vai para o navegador).
// Opcional: GEMINI_MODEL para trocar o modelo sem mexer no código.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Modelos grátis, em ordem: se um estiver lotado (503/429) ou indisponível, tenta o próximo.
const MODELS = [...new Set([Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-2.5-flash"])];

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Título curto da tarefa, em português, sem horário no texto." },
          start: { type: "string", description: "Horário de início HH:MM (24h)." },
          duration_min: { type: "integer", description: "Duração em minutos (5 a 720)." },
          fixed: { type: "boolean", description: "true se a pessoa disse esse horário explicitamente." },
        },
        required: ["title", "start", "duration_min", "fixed"],
      },
    },
    note: { type: "string", description: "Uma ou duas frases curtas em português: o que ficou apertado, o que ficou para amanhã, ou uma dica. Vazio se nada a dizer." },
  },
  required: ["items", "note"],
};

const SYSTEM = `Você é a Life AI, o assistente pessoal LZN do Luiz Saraiva, diretor da LZN Films (produtora de vídeo: gravações, drone, edição no DaVinci Resolve, criativos para redes, reuniões com clientes).
Transforme o que ele falar sobre o dia numa agenda realista, em ordem cronológica e sem sobreposições.

COMO LER O PEDIDO
- Ele fala solto, como num áudio. Entenda clientes e quantidades: "editar 2 vídeos do Joá" = 2 itens ("Editar vídeo Joá 1/2", "Editar vídeo Joá 2/2"). "4 vídeos da Gil" = 4 itens numerados. "2 criativos" = 2 itens.
- "Mob" ou "Mobi" = cliente Mobi Logística. "Joá" = Joá Cafés. Mantenha o nome do cliente no título.
- Coisas que não são tarefas ("acordo 7h", "durmo 23h") só definem os limites do dia; não viram itens. Sem limite dito, o dia vai das 08:00 às 22:00.
- Separe atividades diferentes ("jantar e ler" = dois itens).

TEMPO DE CADA TRABALHO (use o que ele disser; senão, estas estimativas da LZN)
- Vídeo institucional / evento / aftermovie (1 a 5 min): 240 min. Se for "finalizar" ou "ajustes": 90 min.
- Vídeo curto de cliente / reels (até 1 min): 120 min.
- Criativo de anúncio (15 a 30 s): 90 min.
- Revisão ou alteração pedida pelo cliente: 45 min.
- Color / finalização de cor: 60 min. Render e entrega: 30 min. Decupagem de material: 60 min.
- Gravação / diária: 240 min; drone: 120 min (mais deslocamento de 30 min se for fora).
- Reunião / call / briefing: 60 min. Responder e-mails ou WhatsApp: 30 min. Roteiro / orçamento: 60 min.

COMO ENCAIXAR
- Horários ditos por ele são fixos (fixed=true) e nunca mudam. "das 16 às 18h" = 16:00, 120 min.
- Os compromissos já na agenda ("ocupado") não podem ser sobrepostos nem repetidos.
- Comece a partir do horário atual (nunca antes, exceto horários fixos que ele disse).
- Edição é trabalho de foco: blocos de no máximo 180 min seguidos; depois, 15 min de pausa antes do próximo bloco de edição. Agrupe vídeos do mesmo cliente em sequência. Coloque edição pesada no melhor horário de foco (manhã ou começo da tarde).
- Se ele disser prazo ("entregar a Gil hoje", "urgente", "primeiro"), isso vai antes.
- Refeições: almoço entre 12:00 e 13:30 (60 min), jantar entre 19:00 e 21:00 (60 min), mesmo que ele não fale. Respeite "de manhã" (antes de 12:00), "à tarde" (12:00–18:00), "à noite" (depois de 18:00).
- Se não couber tudo no dia, deixe os itens menos urgentes de fora e diga em note o que ficou para amanhã. Nunca invente horários depois do fim do dia.
- Títulos curtos e claros, começando pelo verbo ("Editar", "Gravar", "Reunião com"), sem "preciso", "tenho que" ou horário no texto.`;

type Part = { text?: string; thought?: boolean };

// Modo conversa (LZN BOT): resposta curta em texto, com o contexto do dia que o app manda.
const CHAT_SYSTEM = `Você é o LZN BOT, o assistente pessoal do Luiz Saraiva (diretor da LZN Films, produtora de vídeo) dentro do app Life OS.
Responda em português do Brasil, direto e caloroso, em no máximo 3 frases curtas (a resposta aparece num balão pequeno e pode ser lida em voz alta).
Use o contexto do dia (agenda, metas, hábitos, finanças) quando ajudar. Não invente dados que não estão no contexto.
Se ele pedir para montar o dia, diga que é só falar "monta meu dia" que você abre a Life AI.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "sem chave" }, 500);
  let body: { mode?: string; context?: string; text?: string; now?: string; weekday?: string; busy?: { title: string; start: string; end: string }[]; habits?: string[] };
  try { body = await req.json(); } catch { return json({ error: "json" }, 400); }
  const text = (body.text || "").trim().slice(0, 4000);
  if (!text) return json({ error: "vazio" }, 400);

  if (body.mode === "chat") return chat(key, text, String(body.context || "").slice(0, 6000));

  const busy = (body.busy || []).slice(0, 50).map((b) => `- ${b.start}–${b.end} ${b.title}`).join("\n") || "(nada)";
  const habits = (body.habits || []).slice(0, 20).join(", ") || "(nenhum)";
  const prompt = `Hoje é ${body.weekday || "hoje"}, agora são ${body.now || "08:00"}.
Ocupado na agenda:
${busy}
Hábitos que ainda faltam hoje (encaixe só se ele pedir ou se sobrar espaço folgado): ${habits}

O que ele falou:
"""${text}"""`;

  const ask = (model: string) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: SCHEMA,
          maxOutputTokens: 8000,
          // Gemini 3+ usa thinkingLevel; o 2.5 usa thinkingBudget
          ...(model.startsWith("gemini-2") ? { thinkingConfig: { thinkingBudget: 512 } } : { thinkingConfig: { thinkingLevel: "low" } }),
        },
      }),
    });

  try {
    let r: Response | null = null, data: any = null, last = 0;
    for (const model of MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        r = await ask(model);
        data = await r.json().catch(() => null);
        if (r.ok) break;
        last = r.status;
        console.error("life-ai gemini", model, r.status, JSON.stringify(data?.error ?? data).slice(0, 300));
        if (r.status !== 503 && r.status !== 500) break; // lotado: tenta de novo uma vez
        await new Promise((ok) => setTimeout(ok, 700));
      }
      if (r?.ok) break;
      if (![404, 429, 500, 503].includes(last)) break; // erro de pedido/chave: não adianta trocar de modelo
    }
    if (!r?.ok) return json({ error: last === 429 ? "limite" : "falha" }, 502);
    const cand = data?.candidates?.[0];
    const out = (cand?.content?.parts as Part[] | undefined)?.filter((p) => !p.thought && p.text).map((p) => p.text).join("");
    if (!out) {
      console.error("life-ai vazio", cand?.finishReason, JSON.stringify(data?.promptFeedback ?? {}).slice(0, 300));
      return json({ error: "vazio" }, 502);
    }
    return json(JSON.parse(out));
  } catch (e) {
    console.error("life-ai", (e as Error).message);
    return json({ error: "falha" }, 502);
  }
});

// conversa livre: texto curto, mesma lista de modelos grátis
async function chat(key: string, text: string, context: string) {
  try {
    for (const model of MODELS) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: CHAT_SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: `Contexto de agora:\n${context || "(sem dados)"}\n\nEle disse:\n"""${text}"""` }] }],
          generationConfig: {
            maxOutputTokens: 1200,
            ...(model.startsWith("gemini-2") ? { thinkingConfig: { thinkingBudget: 0 } } : { thinkingConfig: { thinkingLevel: "low" } }),
          },
        }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) {
        console.error("life-ai chat", model, r.status, JSON.stringify(data?.error ?? data).slice(0, 300));
        if ([404, 429, 500, 503].includes(r.status)) continue;
        return json({ error: "falha" }, 502);
      }
      const out = (data?.candidates?.[0]?.content?.parts as Part[] | undefined)?.filter((p) => !p.thought && p.text).map((p) => p.text).join("").trim();
      if (out) return json({ text: out });
    }
    return json({ error: "falha" }, 502);
  } catch (e) {
    console.error("life-ai chat", (e as Error).message);
    return json({ error: "falha" }, 502);
  }
}
