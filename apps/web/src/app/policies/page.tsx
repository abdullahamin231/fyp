import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Icon } from "@/components/ui/icon";
import { PolicyWorkbench } from "@/components/policies/policy-workbench";
import { listRules } from "@/lib/data/rules";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Policy Configuration",
  description:
    "Define cross-tool consistency rules, trigger conditions, temporal thresholds, and recipient escalation policies.",
};

export default async function PoliciesPage() {
  const rules = await listRules();
  return (
    <AppShell>
      {/* Title section */}
      <div className="pt-2">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col gap-2 max-w-3xl">
            <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
              Policies
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/audit"
              className="flex items-center gap-2 px-3.5 py-2 rounded-md border border-outline-variant bg-surface-container-low hover:bg-surface-container text-on-surface font-body-sm text-body-sm transition-colors"
            >
              <Icon name="history_edu" className="text-[18px]" />
              <span>Audit Log</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Master / detail grid — list + rule builder */}
      <PolicyWorkbench rules={rules} />
    </AppShell>
  );
}
