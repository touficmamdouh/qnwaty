import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '../../chatgpt-auth';
import { createHandlers } from '../../../lib/http';
import { AppError } from '../../../lib/types';

export const dynamic = 'force-dynamic';
const handlers = createHandlers({
  getOwner: async () => (await getChatGPTUser())?.userId ?? null,
  getDatabase: () => { if (!env.DB) throw new AppError('قاعدة المكتبة غير متاحة حاليًا. حاول مرة أخرى.', 503); return env.DB; },
  getApiKey: () => env.YOUTUBE_API_KEY,
});
export const GET = handlers.GET;
export const POST = handlers.POST;
