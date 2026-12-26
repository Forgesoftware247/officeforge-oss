import MyTasksBoard from '@/components/MyTasksBoard';
import seed from '@/data/my-tasks.json';
import { parseBoard } from '@/lib/my-tasks.mjs';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'My Tasks · Oak Office',
  description: 'Demo owner tasks — Approve, Kill, or Later. File-backed until Oak Office has its own database.',
};

export default function TasksPage() {
  const board = parseBoard(seed);
  return <MyTasksBoard board={board} />;
}
