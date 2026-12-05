import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant px-6 py-10 text-center">
      <Icon name={icon} className="text-[26px] text-muted" />
      <p className="font-body-md text-body-md font-medium text-on-surface">{title}</p>
      {description ? (
        <p className="max-w-md font-body-sm text-body-sm text-muted">{description}</p>
      ) : null}
      {action}
    </div>
  );
}
