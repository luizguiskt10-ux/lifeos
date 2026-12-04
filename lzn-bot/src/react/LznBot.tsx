'use client';
/*
 * Wrapper React/Next.js do LZN BOT.
 * Use com import dinâmico (o bot usa WebGL e window, não roda no servidor):
 *
 *   const LznBot = dynamic(() => import('@/components/lzn-bot/react/LznBot'), { ssr: false });
 *   <LznBot providers={providers} onReady={(bot) => (window.lznBot = bot)} />
 *
 * Monte UMA vez, no layout raiz autenticado, para o bot persistir entre páginas.
 */
import { useEffect, useRef } from 'react';
import { createLznBot } from '../lzn-bot.js';
import '../lzn-bot.css';

export type LznProviders = {
  search?: (query: string, ctx: { signal: AbortSignal; onProgress: (p: number) => void }) => Promise<
    { id?: string; title: string; subtitle?: string; kind?: 'folder' | 'project' | 'doc' | 'file' | 'video' | 'event' | 'task' | 'reference' | 'image'; href?: string }[]
  >;
  open?: (target: unknown) => Promise<boolean | void>;
  agenda?: (target: string) => Promise<boolean | void>;
  progress?: () => Promise<{ title: string; body?: string; progress?: number }>;
  tasks?: () => Promise<{ title: string; body?: string; items?: unknown[] }>;
  ask?: (text: string, ctx: { signal: AbortSignal }) => Promise<string | { text: string; results?: unknown[] }>;
};

export type LznBotApi = ReturnType<typeof createLznBot>;

export default function LznBot({
  providers,
  modelUrl,
  onReady,
}: {
  providers: LznProviders;
  modelUrl?: string;
  onReady?: (bot: LznBotApi) => void;
}) {
  const botRef = useRef<LznBotApi | null>(null);
  const providersRef = useRef(providers);
  providersRef.current = providers;

  useEffect(() => {
    // providers lidos sempre na versão mais recente (sem recriar o bot)
    const live = Object.fromEntries(
      (['search', 'open', 'agenda', 'progress', 'tasks', 'ask'] as const).map((k) => [
        k,
        providers[k] ? (...args: unknown[]) => (providersRef.current[k] as (...a: unknown[]) => unknown)?.(...args) : null,
      ]),
    );
    const bot = createLznBot({ providers: live, modelUrl });
    botRef.current = bot;
    onReady?.(bot);
    return () => { bot.destroy(); botRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUrl]);

  return null;
}
