import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";

/**
 * Native `<details>` disclosure for provenance and other supporting material.
 * The answer stays on the page; the machinery is one click away.
 */
export function Disclosure({
  title,
  description,
  children,
  defaultOpen = false,
  className = "",
}: {
  title: string;
  description?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  return (
    <details
      open={defaultOpen}
      className={`group rounded-xl border border-outline-variant bg-surface-container-low ${className}`}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-headline-sm text-headline-sm font-semibold text-on-surface">
            {title}
          </span>
          {description ? (
            <span className="mt-0.5 block font-body-sm text-body-sm text-muted">{description}</span>
          ) : null}
        </span>
        <Icon
          name="expand_more"
          className="shrink-0 text-[20px] text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="border-t border-outline-variant px-4 py-4">{children}</div>
    </details>
  );
}
