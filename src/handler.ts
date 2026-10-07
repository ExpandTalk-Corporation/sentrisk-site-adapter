import { constantTimeEqual } from './auth.js';
import { CONTRACT_VERSION, DraftSchema, NewPageSchema, PatchSchema, type Capability, type Storage } from './contract.js';
import { ContractError, errorResponse, json } from './errors.js';
import { ADAPTER_VERSION } from './version.js';

export interface HandlerOptions {
  key: string | undefined;
  storage: Storage;
  platform: string;
  onError?: (err: unknown) => void;
}

// Matched on the path suffix: the base path (e.g. /functions/v1/sentrisk-ci) is unknown.
const ROUTE = /\/ci\/(health|posts|pages|resolve|patch|drafts|publish|new-page|rules)(?:\/([^/]+))?\/?$/;
const POST_ROUTES = new Set(['patch', 'drafts', 'publish', 'new-page']);
const ROUTE_CAPABILITY: Record<string, Capability | null> = {
  health: null, posts: 'posts', pages: 'pages', resolve: 'resolve',
  patch: 'patch', drafts: 'drafts', publish: 'publish', 'new-page': 'new_page',
  rules: 'rules',
};

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = raw === null ? fallback : Number.parseInt(raw, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ContractError('invalid_body');
  }
}

async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ContractError('invalid_body');
  }
}

export function createSentriskHandler(opts: HandlerOptions): (req: Request) => Promise<Response> {
  const onError = opts.onError ?? ((err: unknown) => console.error('[sentrisk-adapter]', err));
  if (!opts.key) onError(new Error('SENTRISK_CI_KEY is not set; every request will be rejected'));
  const { storage } = opts;

  return async (req: Request): Promise<Response> => {
    try {
      const provided = req.headers.get('x-sentrisk-ci-key') ?? '';
      if (!opts.key || !provided || !constantTimeEqual(provided, opts.key)) throw new ContractError('unauthorized');

      const url = new URL(req.url);
      const match = url.pathname.match(ROUTE);
      if (!match) throw new ContractError('not_found');
      const route = match[1] as string;
      if ((req.method === 'POST') !== POST_ROUTES.has(route)) throw new ContractError('not_found');
      if (storage.writeMode === 'queue' && (route === 'publish' || route === 'new-page')) throw new ContractError('queue_only');
      const capability = ROUTE_CAPABILITY[route];
      if (capability && !storage.capabilities.includes(capability)) throw new ContractError('not_supported');
      const id = match[2] === undefined ? undefined : decodeId(match[2]);

      switch (route) {
        case 'health':
          return json(200, {
            contract: CONTRACT_VERSION,
            adapter: '@sentrisk/site-adapter',
            adapter_version: ADAPTER_VERSION,
            platform: opts.platform,
            storage: storage.name,
            write_mode: storage.writeMode,
            capabilities: storage.capabilities,
            languages: storage.languages,
          });
        case 'posts': {
          if (id !== undefined) {
            const post = await storage.getPost(id);
            if (!post) throw new ContractError('not_found');
            return json(200, post);
          }
          const page = clampInt(url.searchParams.get('page'), 1, 1, 100_000);
          const perPage = clampInt(url.searchParams.get('per_page'), 20, 1, 50);
          const { posts, total } = await storage.listPosts({
            page,
            perPage,
            type: url.searchParams.get('post_type') ?? undefined,
            lang: url.searchParams.get('lang') ?? undefined,
          });
          return json(200, { posts, total, page, per_page: perPage, pages: Math.ceil(total / perPage) });
        }
        case 'pages': {
          const pages = await storage.listPages();
          return json(200, { pages, total: pages.length });
        }
        case 'resolve': {
          const target = url.searchParams.get('url');
          if (!target) throw new ContractError('invalid_body');
          const result = await storage.resolve(target);
          if (!result) throw new ContractError('not_found');
          return json(200, result);
        }
        case 'patch': {
          if (id === undefined) throw new ContractError('not_found');
          const body = PatchSchema.safeParse(await readJson(req));
          if (!body.success) throw new ContractError('invalid_body');
          const result = await storage.patch(id, body.data);
          return json('queued' in result ? 202 : 200, result);
        }
        case 'drafts': {
          if (id !== undefined) throw new ContractError('not_found');
          const body = DraftSchema.safeParse(await readJson(req));
          if (!body.success) throw new ContractError('invalid_body');
          const result = await storage.createDraft(body.data);
          return json('queued' in result ? 202 : 201, result);
        }
        case 'publish': {
          if (id === undefined) throw new ContractError('not_found');
          if (!storage.publish) throw new ContractError('not_supported');
          return json(200, await storage.publish(id));
        }
        case 'new-page': {
          if (id !== undefined) throw new ContractError('not_found');
          const body = NewPageSchema.safeParse(await readJson(req));
          if (!body.success) throw new ContractError('invalid_body');
          if (!storage.createPage) throw new ContractError('not_supported');
          return json(201, await storage.createPage(body.data));
        }
        case 'rules': {
          if (id !== undefined) throw new ContractError('not_found');
          if (!storage.getRules) throw new ContractError('not_supported');
          return json(200, await storage.getRules());
        }
      }
      throw new ContractError('not_found');
    } catch (err) {
      if (err instanceof ContractError) return errorResponse(err);
      onError(err);
      return errorResponse(new ContractError('internal'));
    }
  };
}
