import { PageSkeleton } from '@/components/StateViews';

// Shown instantly while a force-dynamic page queries the database, so a
// slow Neon cold start reads as "loading", not as a frozen screen.
export default function Loading() {
  return <PageSkeleton label="Loading Oak Office" />;
}
