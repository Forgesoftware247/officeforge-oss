import MyTasksBoard from '@/components/MyTasksBoard';
import seed from '@/data/other-tasks.json';
import { parseBoard } from '@/lib/my-tasks.mjs';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Other Businesses Tasks · Oak Office',
  description: 'Forge Software and Forge Inventions tasks. File-backed until Oak Office has its own database.',
};

export default function OtherTasksPage() {
  const board = parseBoard(seed);
  return <MyTasksBoard board={board} />;
}
