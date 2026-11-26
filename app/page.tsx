import { requireChatGPTUser } from './chatgpt-auth';
import LibraryClient from './library-client';
export const dynamic = 'force-dynamic';
export default async function Home() {
  const user = await requireChatGPTUser('/');
  return <LibraryClient displayName={user.displayName} />;
}
