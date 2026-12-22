import React from 'react';
import { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-stone-50/50 px-6 py-14 text-center dark:border-stone-800 dark:bg-stone-900/40">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
        <Icon className="h-6 w-6" />
      </div>
      <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-stone-500 dark:text-stone-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
