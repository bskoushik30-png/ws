import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-lg bg-stone-200/70 dark:bg-stone-800/70',
        className
      )}
    />
  );
}
