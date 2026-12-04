// LIFE AI — monta a rotina do dia com Claude.
// Recebe o texto falado/escrito e devolve uma lista de blocos com horário e duração.
// Segredo necessário no Supabase: ANTHROPIC_API_KEY (nunca vai para o navegador).
import Anthropic from "npm:@anthropic-ai/sdk";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Título curto da tarefa, em português, começando com verbo ou substantivo. Sem horário no texto." },
          start: { type: "string", description: "Horário de início HH:MM (24h)." },
          duration_min: { type: "integer", description: "Duração em minutos (5 a 720)." },
          fixed: { type: "boolean", description: "true se a pessoa disse esse horário explicitamente." },
        },
        required: ["title", "start", "duration_min", "fixed"],
        additionalProperties: false,
      },
    },
    note: { type: "string", description: "Uma frase curta em português sobre a rotina (ex.: o que ficou apertado ou o que ficou de fora). Vazio se nada a dizer." },
  },
  required: ["items", "note"],
  additionalProperties: false,
};

const SYSTEM = `Você é a Life AI do LIFE OS, o organizador de rotina do Luiz, diretor da LZN Films (produtora de vídeo: gravações, drone, edição no DaVinci, reuniões com clientes).
Transforme o relato do dia em uma agenda realista, em ordem cronológica, sem sobreposições.

Regras:
- Horários ditos pela pessoa são fixos (fixed=true) e não mudam. "das 16 às 18h" = início 16:00, 120 min.
- Encaixe o resto nos espaços livres, a partir do horário atual (nunca antes dele, a não ser que seja um horário fixo dito pela pessoa).
- Respeite pistas de período: "de manhã" antes de 12:00, "à tarde" 12:00–18:00, "à noite" depois das 18:00. Se a manhã já passou, coloque o mais cedo possível e avise em note.
- Refeições em horários normais: almoço entre 12:00 e 13:30, jantar entre 19:00 e 21:00, café da manhã logo depois de acordar.
- Coisas que não são tarefas ("acordo 7h", "durmo 23h") definem os limites do dia; não viram itens. Não marque nada depois do horário de dormir.
- Separe atividades diferentes em itens diferentes ("jantar e ler" = dois itens).
- Durações: use o que a pessoa disse; senão, estime como um editor/filmmaker experiente (reunião 60, edição pesada 120–180, gravação 120–240, e-mails/whats 30, deslocamento 30).
- Deixe 10–15 min de folga entre blocos longos de trabalho quando houver espaço.
- Tarefa que pede prioridade ("urgente", "primeiro", "antes de tudo") vai no primeiro espaço livre.
- Se algo não couber no dia, deixe de fora e diga em note.
- Os compromissos já na agenda (lista "ocupado") não podem ser sobrepostos e não devem ser repetidos.
- Títulos curtos e claros, sem "preciso", "tenho que", sem horário no texto.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: { text?: string; now?: string; weekday?: string; busy?: { title: string; start: string; end: string }[]; habits?: string[] };
  try { body = await req.json(); } catch { return json({ error: "json" }, 400); }
  const text = (body.text || "").trim().slice(0, 4000);
  if (!text) return json({ error: "vazio" }, 400);

  const busy = (body.busy || []).slice(0, 50).map((b) => `- ${b.start}–${b.end} ${b.title}`).join("\n") || "(nada)";
  const habits = (body.habits || []).slice(0, 20).join(", ") || "(nenhum)";
  const prompt = `Hoje é ${body.weekday || "hoje"}, agora são ${body.now || "08:00"}.
Ocupado na agenda:
${busy}
Hábitos que ainda faltam hoje (encaixe só se a pessoa pedir ou se sobrar espaço folgado): ${habits}

Relato do dia:
"""${text}"""`;

  try {
    const client = new Anthropic(); // lê ANTHROPIC_API_KEY
    const msg = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
    } as any);
    if (msg.stop_reason === "refusal") return json({ error: "recusa" }, 422);
    if (msg.stop_reason === "max_tokens") return json({ error: "longo" }, 422);
    const out = msg.content.find((b: { type: string }) => b.type === "text") as { text: string } | undefined;
    if (!out) return json({ error: "vazio" }, 502);
    return json(JSON.parse(out.text));
  } catch (e) {
    const status = (e as { status?: number }).status;
    console.error("life-ai", status, (e as Error).message);
    return json({ error: status === 429 ? "limite" : "falha" }, 502);
  }
});
