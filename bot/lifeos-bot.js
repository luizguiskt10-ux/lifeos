/*
 * LZN BOT × LIFE OS — cola
 * ------------------------
 * Monta o LZN BOT quando alguém entra no Life OS e desmonta ao sair.
 * Tudo que o bot mostra vem do próprio Life OS (window.lifeOS, exposto pelo index.html):
 * o cliente Supabase com a sessão do usuário (RLS), o estado S e a navegação go().
 * Nenhum dado de exemplo, nenhuma segunda biblioteca, nenhuma chave secreta.
 *
 * Eventos que o index.html emite (uma linha cada, sem mudar o comportamento do app):
 *   lifeos:user     { user }           entrou / saiu
 *   lifeos:agenda   {}                 agenda recarregada (a cada minuto e a cada mudança)
 *   lifeos:reminder { item, minutes }  item da agenda começa em até 5 min (mesmo aviso do toast)
 */
import { createLznBot } from './lzn-bot.js';

const L = () => window.lifeOS;                    // ponte com o app (sb, S, go)
let bot = null, offs = [];

/* ---------- utilidades ---------- */
const hm = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dmy = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const like = (s) => `%${String(s).replace(/[%_,()]/g, ' ').trim()}%`;
const VIEWS = {
  inicio: ['inicio', 'home', 'hoje', 'painel', 'live os', 'life os'], agenda: ['agenda', 'calendario', 'rotina', 'dia'],
  metas: ['metas', 'meta', 'objetivos', 'progresso'], habitos: ['habitos', 'habito', 'treino', 'treinos'],
  livros: ['livros', 'livro', 'leitura'], financas: ['financas', 'financeiro', 'dinheiro', 'entradas', 'gastos'],
  saude: ['saude', 'sono', 'peso'], ideias: ['ideias', 'ideia', 'referencias', 'referencias visuais'], mac: ['mac', 'ajustes', 'configuracoes', 'aparencia', 'tema'],
};
const viewFor = (target) => {
  const t = norm(target);
  return Object.keys(VIEWS).find((v) => VIEWS[v].some((w) => t === w || t.startsWith(w + ' ') || t.endsWith(' ' + w))) || null;
};
const todayItems = () => (L().S.items || []).filter((i) => i.starts_at && new Date(i.starts_at).toDateString() === new Date().toDateString());

/* ---------- busca no Life OS (dados reais do Supabase, com a sessão do usuário) ---------- */
const STOP = new Set('meu minha meus minhas o a os as de da do das dos no na nos nas um uma uns umas aquele aquela aqueles aquelas arquivo arquivos sobre com para pra por que e ultimo ultima ultimos ultimas'.split(' '));
async function searchLifeOS(query, { signal, onProgress }) {
  const { sb } = L();
  const q = norm(query);
  const year = (q.match(/\b(20\d{2})\b/) || [])[1];
  const latest = /\bultim[oa]\b|\bmais recente\b/.test(q);          // "meu último projeto" = 1 resultado
  const wantProjects = /\bprojet|\bvideo|\bedic|\btrabalh/.test(q);
  const terms = q.replace(/\b20\d{2}\b/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w))
    .filter((w) => !(wantProjects && /^(projetos?|videos?|edicoes|edicao|trabalhos?)$/.test(w)))
    .filter((w) => !/^(referencias?|visuais?|ideias?)$/.test(w));
  const wantIdeas = /\breferenc|\bideia/.test(q);
  const term = terms.join(' ');
  const range = (col, qb) => (year ? qb.gte(col, `${year}-01-01`).lt(col, `${+year + 1}-01-01`) : qb);
  const jobs = [];
  if (wantProjects || term) {
    jobs.push(async () => {
      let r = sb.from('videos').select('id,name,project,created_at').order('created_at', { ascending: false }).limit(latest ? 1 : 12);
      if (term) r = r.or(`name.ilike.${like(term)},project.ilike.${like(term)}`);
      const { data } = await range('created_at', r).abortSignal(signal);
      return (data || []).map((v) => ({ id: 'v' + v.id, title: v.name || v.project, subtitle: `Vídeo${v.project ? ' · ' + v.project : ''} · ${dmy(v.created_at)}`, kind: 'video', at: v.created_at, view: 'inicio' }));
    });
    jobs.push(async () => {
      let r = sb.from('edit_projects').select('project,day').order('day', { ascending: false }).limit(60);
      if (term) r = r.ilike('project', like(term));
      const { data } = await range('day', r).abortSignal(signal);
      const seen = new Map();
      for (const p of data || []) if (!seen.has(p.project)) seen.set(p.project, p.day);
      return [...seen].slice(0, latest ? 1 : 12).map(([project, day]) => ({ id: 'p' + project, title: project, subtitle: `Projeto editado no DaVinci · ${dmy(day + 'T12:00')}`, kind: 'project', at: day, view: 'inicio' }));
    });
  }
  if (wantIdeas || term) {
    jobs.push(async () => {
      let r = sb.from('ideas').select('id,body,source,created_at').order('created_at', { ascending: false }).limit(10);
      if (term) r = r.ilike('body', like(term));
      const { data } = await range('created_at', r).abortSignal(signal);
      return (data || []).map((i) => ({ id: 'i' + i.id, title: i.body.length > 70 ? i.body.slice(0, 69) + '…' : i.body, subtitle: `Ideia · ${dmy(i.created_at)}`, kind: 'doc', at: i.created_at, view: 'ideias' }));
    });
  }
  if (term) {
    jobs.push(async () => {
      const { data } = await range('starts_at', sb.from('plan_items').select('id,title,starts_at,done_at').ilike('title', like(term)).order('starts_at', { ascending: false }).limit(8)).abortSignal(signal);
      return (data || []).map((i) => ({ id: 't' + i.id, title: i.title, subtitle: `Agenda · ${i.starts_at ? dmy(i.starts_at) + ' ' + hm(i.starts_at) : 'sem horário'}${i.done_at ? ' · feito' : ''}`, kind: 'event', at: i.starts_at, view: 'agenda' }));
    });
    jobs.push(async () => {
      const { data } = await sb.from('goals').select('id,title,current_value,target_value,unit').ilike('title', like(term)).limit(5).abortSignal(signal);
      return (data || []).map((g) => ({ id: 'g' + g.id, title: g.title, subtitle: `Meta · ${g.current_value}/${g.target_value} ${g.unit || ''}`, kind: 'task', view: 'metas' }));
    });
    jobs.push(async () => {
      const { data } = await sb.from('books').select('id,title,author').or(`title.ilike.${like(term)},author.ilike.${like(term)}`).limit(5).abortSignal(signal);
      return (data || []).map((b) => ({ id: 'b' + b.id, title: b.title, subtitle: `Livro${b.author ? ' · ' + b.author : ''}`, kind: 'doc', view: 'livros' }));
    });
  }
  if (!jobs.length) return [];
  let done = 0;
  const parts = await Promise.all(jobs.map((j) => j().catch(() => []).finally(() => onProgress(++done / jobs.length))));
  let out = parts.flat();
  if (latest) out = out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 1);
  return out;
}

/* ---------- respostas rápidas com os dados que o app já tem ---------- */
function quickAnswer(t) {
  const items = todayItems(), now = Date.now();
  if (/\b(proximo|proxima|agora|depois)\b.*\b(compromisso|tarefa|reuniao|call|agenda)\b|o que (eu )?(tenho|faco) agora/.test(t)) {
    const next = items.filter((i) => !i.done_at && Date.parse(i.ends_at || i.starts_at) >= now).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    return next ? { text: `Próximo: ${next.title}, às ${hm(next.starts_at)}.` } : { text: items.length ? 'Não tem mais nada na agenda de hoje.' : 'A agenda de hoje está vazia. Quer montar o dia com a Life AI?' };
  }
  if (/\b(o que|quais?).*(tenho|tem|agenda).*(hoje|dia)\b|\bminha agenda\b/.test(t)) {
    if (!items.length) return { text: 'A agenda de hoje está vazia. Fala "monta meu dia" e eu abro a Life AI.' };
    return { text: `Hoje: ${items.slice(0, 4).map((i) => `${hm(i.starts_at)} ${i.title}`).join(', ')}${items.length > 4 ? ` e mais ${items.length - 4}` : ''}.` };
  }
  if (/\bmetas?\b/.test(t) && !/\b(abre|abrir|abra)\b/.test(t)) {
    const g = (L().S.goals || []).filter((x) => !x.completed_at);
    if (!g.length) return { text: 'Nenhuma meta em andamento agora.' };
    return { text: g.slice(0, 3).map((x) => `${x.title}: ${x.target_value ? Math.round(100 * (x.current_value || 0) / x.target_value) + '%' : 'em andamento'}`).join(' · ') };
  }
  if (/\b(oi|ola|e ai|eai|fala|bom dia|boa tarde|boa noite)\b/.test(t) && t.split(' ').length <= 4) {
    const pend = items.filter((i) => !i.done_at).length;
    return { text: pend ? `Fala, LZN! Você tem ${pend} ${pend === 1 ? 'coisa' : 'coisas'} na agenda de hoje. Bora?` : 'Fala, LZN! Agenda limpa por enquanto. Quer montar o dia?' };
  }
  return null;
}

/* ---------- providers: cada um usa o que o Life OS já tem ---------- */
const providers = {
  search: searchLifeOS,
  async open(target) {
    if (target && typeof target === 'object') { bot?.close(); L().go(target.view || 'inicio'); return true; }   // item de resultado
    if (/^projet/.test(norm(target))) { setTimeout(() => bot?.search('últimos projetos'), 50); return true; }
    const v = viewFor(target);
    if (!v) return false;
    bot?.close(); L().go(v); return true;
  },
  async agenda() { bot?.close(); L().go('agenda'); return true; },
  async tasks() {
    const items = todayItems().filter((i) => !i.done_at);
    if (!items.length) return { title: 'Nada pendente hoje.', body: todayItems().length ? 'Tudo da agenda de hoje está feito.' : 'A agenda de hoje está vazia.' };
    const now = Date.now();
    const late = items.filter((i) => Date.parse(i.ends_at || i.starts_at) < now).length;
    return {
      title: `${items.length} ${items.length === 1 ? 'tarefa pendente' : 'tarefas pendentes'} hoje.`,
      body: items.slice(0, 3).map((i) => `${hm(i.starts_at)} ${i.title}`).join(' · ') + (late ? ` (${late} atrasada${late > 1 ? 's' : ''})` : ''),
      items: items.map((i) => ({ id: 't' + i.id, title: i.title, subtitle: `${hm(i.starts_at)}${i.ends_at ? '–' + hm(i.ends_at) : ''}`, kind: 'event', view: 'agenda' })),
    };
  },
  async progress() {
    const items = todayItems(), done = items.filter((i) => i.done_at).length;
    const goals = (L().S.goals || []).filter((g) => !g.completed_at);
    if (!items.length) return { title: 'Sem agenda hoje ainda.', body: goals.length ? `${goals.length} meta(s) em andamento.` : 'Monte o dia com a Life AI.' };
    const p = done / items.length;
    const title = p >= 1 ? 'Dia fechado!' : p >= 0.5 ? 'Boa evolução!' : 'Bora pra cima.';
    return { title, body: `Você concluiu ${Math.round(p * 100)}% da agenda de hoje (${done} de ${items.length}).`, progress: p };
  },
  async ask(text) {
    // "monta meu dia / organiza minha rotina…" → a Life AI que já existe, com o pedido já escrito
    if (/\b(monta|montar|organiza|organizar|planeja|planejar)\b.*\b(dia|rotina|agenda|amanha|hoje)\b/.test(norm(text))) {
      bot?.close(); L().go('agenda', 'aiTxt');
      setTimeout(() => { const t = document.getElementById('aiTxt'); if (t) t.value = text.replace(/^\s*(lzn|l z n|elzen)[,\s]*/i, ''); }, 300);
      return { text: 'Abri a Life AI com o seu pedido. Confira e toque em Montar rotina.' };
    }
    // perguntas do dia a dia: resposta na hora, com os dados que o app já tem
    const quick = quickAnswer(norm(text));
    if (quick) return quick;
    // pergunta livre → Life AI em modo conversa, com o resumo do dia
    try {
      const { data, error } = await L().sb.functions.invoke('life-ai', { body: { mode: 'chat', text: text.slice(0, 1000), context: dayContext() } });
      const answer = !error && typeof data?.text === 'string' ? data.text.trim() : '';
      if (answer) return { text: answer };
    } catch (e) { /* sem rede ou cérebro fora do ar: cai na resposta abaixo */ }
    return { text: 'Essa eu ainda não sei responder. Posso buscar no Life OS, abrir uma tela, mostrar suas tarefas e o progresso do dia, ou montar seu dia.' };
  },
};

// resumo curto do dia para a conversa (só dados que já estão no app)
function dayContext() {
  const { S } = L(), today = new Date().toISOString().slice(0, 10), m0 = today.slice(0, 8) + '01';
  const items = todayItems();
  const ag = items.length ? items.map((i) => `${hm(i.starts_at)} ${i.title}${i.done_at ? ' (feito)' : ''}`).join('; ') : 'vazia';
  const goals = (S.goals || []).filter((g) => !g.completed_at).map((g) => `${g.title} (${g.current_value ?? 0}/${g.target_value} ${g.unit || ''})`).join('; ') || 'nenhuma';
  const habs = (S.habits || []).map((h) => `${h.title}${(S.checks || []).some((c) => c.habit_id === h.id && c.day === today) ? ' ✓' : ''}`).join(', ') || 'nenhum';
  const fin = (S.fin || []).filter((f) => f.occurred_on >= m0).reduce((a, f) => a + (f.kind === 'receita' ? 1 : -1) * +f.amount_cents, 0);
  return `Agora: ${new Date().toLocaleString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
Agenda de hoje: ${ag}
Metas em andamento: ${goals}
Hábitos: ${habs}
Saldo do mês: R$ ${(fin / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
}

/* ---------- notificações: só de eventos reais do Life OS ---------- */
const seen = { reminder: new Set(), late: new Set(), goals: null, fin: null, pct: null, day: '' };
function checkEvents() {
  if (!bot || !L()) return;
  const { S } = L();
  const today = new Date().toDateString();
  if (seen.day !== today) { seen.day = today; seen.pct = seen.pct == null ? null : 0; seen.late.clear(); }

  // "Nova missão disponível.": item que começa em até 5 min (o app também mostra o toast)
  for (const i of todayItems()) {
    if (i.done_at || seen.reminder.has(i.id)) continue;
    const dt = Date.parse(i.starts_at) - Date.now();
    if (dt > 0 && dt <= 5 * 60000) remind(i, Math.max(1, Math.round(dt / 60000)));
  }
  // "Ei, não esquece!": item de hoje que já terminou e não foi marcado como feito (uma vez por item)
  const now = Date.now();
  for (const i of todayItems()) {
    if (i.done_at || seen.late.has(i.id)) continue;
    const end = Date.parse(i.ends_at || i.starts_at);
    if (end < now && now - end < 3 * 3600e3) {
      seen.late.add(i.id);
      bot.notify({ id: 'late-' + i.id, type: 'reminder', title: 'Ei, não esquece!', body: `${i.title} (${hm(i.starts_at)}) ainda está pendente.`, priority: 'normal',
        actions: [{ id: 'agenda', label: 'Ver agenda', primary: true }] });
    }
  }
  // "Boa evolução!": a agenda de hoje passou de 50%, 70% ou 100%
  const items = todayItems();
  if (items.length >= 2) {
    const p = items.filter((i) => i.done_at).length / items.length;
    const mark = [1, 0.7, 0.5].find((m) => p >= m) || 0;
    if (seen.pct == null) seen.pct = mark;                 // ao abrir o app, só registra onde o dia está
    else if (mark > seen.pct) {
      bot.notify({ id: 'pct-' + today, type: 'progress', title: mark >= 1 ? 'Dia fechado!' : 'Boa evolução!', body: `Você concluiu ${Math.round(p * 100)}% da agenda de hoje.`, progress: p, priority: 'low' });
      seen.pct = mark;
    }
  }
  // meta conquistada (completed_at novo desde a última leitura)
  const goalsDone = new Set((S.goals || []).filter((g) => g.completed_at).map((g) => g.id));
  if (seen.goals) for (const g of S.goals || []) if (goalsDone.has(g.id) && !seen.goals.has(g.id))
    bot.notify({ id: 'goal-' + g.id, type: 'progress', title: 'Meta conquistada!', body: g.title, progress: 1, priority: 'normal', actions: [{ id: 'metas', label: 'Ver metas', primary: true }] });
  seen.goals = goalsDone;
  // valores novos vindos de outro aparelho (o que foi lançado aqui já tem o toast do app)
  const fin = new Set((S.fin || []).map((f) => f.id));
  if (seen.fin && Date.now() - lastLocalSave > 15000) {
    const fresh = (S.fin || []).filter((f) => !seen.fin.has(f.id));
    if (fresh.length) bot.notify({ id: 'fin-' + fresh[0].id, type: 'finance', title: 'Atualização financeira.', body: `${fresh.length} ${fresh.length === 1 ? 'novo valor registrado' : 'novos valores registrados'}.`, priority: 'normal', actions: [{ id: 'financas', label: 'Ver finanças', primary: true }] });
  }
  seen.fin = fin;
}
let lastLocalSave = 0;
const onSubmit = (e) => { if (e.target?.closest?.('#quickIn, #finForm, [id^="fin"]')) lastLocalSave = Date.now(); };

/* projeto novo vindo do Mac (LZN DOT → videos), checado junto com a agenda */
let lastVideoAt = null;
async function checkProjects() {
  if (!bot || !L()) return;
  const { data } = await L().sb.from('videos').select('id,name,project,created_at').order('created_at', { ascending: false }).limit(1);
  const v = data?.[0];
  if (!v) return;
  if (lastVideoAt && v.created_at > lastVideoAt)
    bot.notify({ id: 'video-' + v.id, type: 'project', title: 'Temos novidades.', body: `Vídeo concluído: ${v.name}${v.project ? ' · ' + v.project : ''}.`, priority: 'normal' });
  lastVideoAt = v.created_at;
}

function remind(item, minutes) {
  if (!bot || seen.reminder.has(item.id)) return;
  seen.reminder.add(item.id);
  bot.notify({ id: 'rem-' + item.id, type: 'mission', title: 'Nova missão disponível.', body: `${item.title} às ${hm(item.starts_at)} (em ${minutes} min).`, priority: 'high',
    actions: [{ id: 'agenda', label: 'Abrir agenda', primary: true }] });
}

/* ---------- montar / desmontar ---------- */
function mount() {
  if (bot) return;
  bot = createLznBot({
    providers,
    labels: {
      app: 'Life OS', where: 'no Life OS', searchTitle: 'Pesquisar no Life OS', searchSub: 'Projetos, vídeos, ideias, agenda, metas e livros',
      placeholder: 'Buscar no Life OS ou dar um comando…', holo: 'BUSCANDO NO LIFE OS',
      notConnectedSub: 'Por enquanto eu busco, abro telas, mostro tarefas e progresso e monto o dia.',
    },
    ...(window.lznBotOptions || {}),   // o app de Mac injeta voz nativa e ajustes próprios
  });
  window.lznBot = bot;
  offs.push(bot.on('action', ({ actionId }) => {
    if (actionId === 'agenda' || actionId === 'metas' || actionId === 'financas') L().go(actionId);
  }));
  const onRem = (e) => { const { item, minutes } = e.detail || {}; if (item) remind(item, minutes); };
  const onAgenda = () => { checkEvents(); checkProjects(); };
  document.addEventListener('lifeos:reminder', onRem);
  document.addEventListener('lifeos:agenda', onAgenda);
  document.addEventListener('submit', onSubmit, true);
  setTimeout(onAgenda, 1500);   // o app pode ter carregado a agenda antes do bot
  offs.push(() => document.removeEventListener('lifeos:reminder', onRem), () => document.removeEventListener('lifeos:agenda', onAgenda),
    () => document.removeEventListener('submit', onSubmit, true));
}
function unmount() {
  offs.forEach((f) => f()); offs = [];
  bot?.destroy(); bot = null; delete window.lznBot;
  seen.reminder.clear(); seen.late.clear(); seen.goals = null; seen.fin = null; seen.pct = null; lastVideoAt = null;
}

// no Mac o robô fica sempre na tela (mesmo antes do login, para você ver que ele está ali)
const ALWAYS = !!window.lznBotAlwaysOn;
document.addEventListener('lifeos:user', (e) => {
  if (e.detail?.user) { mount(); return; }
  if (!ALWAYS) { unmount(); return; }
  mount();
  setTimeout(() => bot?.say?.('Oi, eu sou o LZN BOT.', 'Entra com a sua conta do Life OS aqui em cima e eu começo a trabalhar.', { ttl: 12000, speak: false }), 900);
});
if (window.lifeOS?.user || ALWAYS) mount();   // o módulo carregou depois do login (ou é o Mac)
