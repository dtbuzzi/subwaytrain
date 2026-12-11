// SUBWAYTRAIN — API de contas, skins resgatadas e Top Global (Netlify Blobs)
import { getStore } from '@netlify/blobs';
import type { Config, Context } from '@netlify/functions';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

type Usuario = {
  nick: string;
  salt: string;
  hash: string;
  recorde: number;
  skins: string[];
  tokens: string[];
  criadoEm: number;
};
type EntradaTop = { nick: string; tempo: number; em: number };

// Códigos secretos -> skin desbloqueada
const CODIGOS: Record<string, string> = {
  ENALDO28: 'enaldinho',
  DOOM: 'destino',
  SPIDER: 'aranha',
};
const MAX_TOP = 100;
const MAX_TEMPO = 4 * 60 * 60; // 4h: acima disso o tempo é descartado
const NICK_RE = /^[\p{L}\p{N} _.\-]{3,16}$/u;

const contas = () => getStore({ name: 'subwaytrain-contas', consistency: 'strong' });
const ranking = () => getStore({ name: 'subwaytrain-top', consistency: 'strong' });

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const erro = (msg: string, status = 400) => json({ erro: msg }, status);

const chaveNick = (nick: string) => 'u/' + encodeURIComponent(nick.trim().toLowerCase());
const hashSenha = (senha: string, salt: string) => scryptSync(senha, salt, 32).toString('hex');
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

function senhaConfere(senha: string, u: Usuario) {
  const a = Buffer.from(hashSenha(senha, u.salt), 'hex');
  const b = Buffer.from(u.hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const publico = (u: Usuario) => ({ nick: u.nick, recorde: u.recorde || 0, skins: u.skins || [] });

async function lerUsuario(nick: unknown): Promise<Usuario | null> {
  if (typeof nick !== 'string' || !nick.trim()) return null;
  return (await contas().get(chaveNick(nick), { type: 'json' })) as Usuario | null;
}
const salvarUsuario = (u: Usuario) => contas().setJSON(chaveNick(u.nick), u);

function novoToken(u: Usuario) {
  const token = randomBytes(24).toString('hex');
  u.tokens = [hashToken(token), ...(u.tokens || [])].slice(0, 6);
  return token;
}

async function autenticar(body: any): Promise<Usuario | Response> {
  const u = await lerUsuario(body?.nick);
  if (!u || typeof body?.token !== 'string' || !(u.tokens || []).includes(hashToken(body.token))) {
    return erro('Sessão inválida. Faça login novamente.', 401);
  }
  return u;
}

async function lerTop(): Promise<EntradaTop[]> {
  const top = (await ranking().get('global', { type: 'json' })) as EntradaTop[] | null;
  return Array.isArray(top) ? top : [];
}

async function registrarNoTop(nick: string, tempo: number) {
  const top = await lerTop();
  const idx = top.findIndex((e) => e.nick.toLowerCase() === nick.toLowerCase());
  if (idx >= 0) {
    if (top[idx].tempo >= tempo) return;
    top.splice(idx, 1);
  }
  top.push({ nick, tempo, em: Date.now() });
  top.sort((a, b) => b.tempo - a.tempo || a.em - b.em);
  await ranking().setJSON('global', top.slice(0, MAX_TOP));
}

export default async (req: Request, context: Context) => {
  const rota = context.params?.route || new URL(req.url).pathname.split('/').pop() || '';

  if (req.method === 'GET') {
    if (rota === 'top') {
      const top = await lerTop();
      return json({ top: top.map(({ nick, tempo }) => ({ nick, tempo })) });
    }
    return erro('Rota não encontrada.', 404);
  }
  if (req.method !== 'POST') return erro('Método não permitido.', 405);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return erro('Corpo da requisição inválido.');
  }

  switch (rota) {
    case 'register': {
      const nick = typeof body?.nick === 'string' ? body.nick.trim() : '';
      const senha = typeof body?.senha === 'string' ? body.senha : '';
      if (!NICK_RE.test(nick)) return erro('O nick deve ter de 3 a 16 caracteres (letras, números, espaço, _ . -).');
      if (senha.length < 4 || senha.length > 64) return erro('A senha precisa ter de 4 a 64 caracteres.');
      if (await lerUsuario(nick)) return erro('Esse nick já está em uso. Escolha outro ou faça login.', 409);
      const salt = randomBytes(16).toString('hex');
      const u: Usuario = {
        nick, salt, hash: hashSenha(senha, salt), recorde: 0, skins: [], tokens: [], criadoEm: Date.now(),
      };
      const token = novoToken(u);
      await salvarUsuario(u);
      return json({ token, usuario: publico(u) }, 201);
    }

    case 'login': {
      const u = await lerUsuario(body?.nick);
      if (!u || typeof body?.senha !== 'string' || !senhaConfere(body.senha, u)) {
        return erro('Nick ou senha incorretos.', 401);
      }
      const token = novoToken(u);
      await salvarUsuario(u);
      return json({ token, usuario: publico(u) });
    }

    case 'me': {
      const u = await autenticar(body);
      if (u instanceof Response) return u;
      return json({ usuario: publico(u) });
    }

    case 'redeem': {
      const u = await autenticar(body);
      if (u instanceof Response) return u;
      const codigo = typeof body?.codigo === 'string' ? body.codigo.trim().toUpperCase() : '';
      const skin = CODIGOS[codigo];
      if (!skin) return erro('Código inválido.');
      const jaTinha = (u.skins || []).includes(skin);
      if (!jaTinha) {
        u.skins = [...(u.skins || []), skin];
        await salvarUsuario(u);
      }
      return json({ skin, jaTinha, usuario: publico(u) });
    }

    case 'score': {
      const u = await autenticar(body);
      if (u instanceof Response) return u;
      const tempo = Number(body?.tempo);
      if (!Number.isFinite(tempo) || tempo <= 0 || tempo > MAX_TEMPO) return erro('Tempo inválido.');
      const t = Math.round(tempo * 1000) / 1000;
      const novoRecorde = t > (u.recorde || 0);
      if (novoRecorde) {
        u.recorde = t;
        await salvarUsuario(u);
        await registrarNoTop(u.nick, t);
      }
      return json({ novoRecorde, usuario: publico(u) });
    }
  }
  return erro('Rota não encontrada.', 404);
};

export const config: Config = {
  path: '/api/:route',
};
