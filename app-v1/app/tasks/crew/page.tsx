import MyTasksBoard from '@/components/MyTasksBoard';
import seed from '@/data/crew-tasks.json';
import { parseBoard } from '@/lib/my-tasks.mjs';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Harbor Lawn Care Tasks · Oak Office',
  description: 'Open Harbor Lawn Care demo tasks. File-backed until Oak Office has its own database.',
};

export default function CrewTasksPage() {
  const board = parseBoard(seed);
  return <MyTasksBoard board={board} />;
}
