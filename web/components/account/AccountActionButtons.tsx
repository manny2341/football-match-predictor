"use client";

import Link from "next/link";
import type { ReactNode } from "react";

interface ActionProps {
  icon: ReactNode;
  label: string;
  desc?: string;
  href?: string;
  onClick?: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

function ActionRow({ icon, label, desc, href, onClick, destructive, disabled }: ActionProps) {
  const cls = `motion-press group flex items-center gap-3 p-3.5 rounded-xl border text-left w-full transition-all duration-200 min-h-[56px] ${
    destructive
      ? "bg-transparent border-outline-subtle text-ink-tertiary hover:border-danger/30 hover:text-danger"
      : "bg-surface-base/60 border-outline-subtle text-ink-primary hover:border-ng-green/40 hover:bg-surface-hover"
  } ${disabled ? "opacity-40 pointer-events-none" : ""}`;

  const content = (
    <>
      <div className={`shrink-0 w-9 h-9 rounded-xl grid place-items-center text-lg border transition-colors ${
        destructive ? "bg-transparent border-outline-subtle" : "bg-surface-hover border-outline-subtle group-hover:border-ng-green/40"
      }`}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-body-sm font-semibold">{label}</div>
        {desc && <div className="text-caption text-ink-tertiary mt-0.5">{desc}</div>}
      </div>
      <span className={`shrink-0 transition-transform duration-200 ${destructive ? "text-ink-tertiary" : "text-ink-tertiary group-hover:text-ds-accent group-hover:translate-x-0.5"}`}>→</span>
    </>
  );

  if (href) return <Link href={href} className={cls}>{content}</Link>;
  return <button type="button" onClick={onClick} disabled={disabled} className={cls}>{content}</button>;
}

interface Props {
  onChangePlan?: () => void;
  onUpdatePayment?: () => void;
  onBillingHistory?: () => void;
  onCancel?: () => void;
  cancelling?: boolean;
  cancelled?: boolean;
  paymentLabel?: string;
  paymentDescription?: string;
  paymentWorking?: boolean;
}

/**
 * Membership action section. Primary actions on top (Manage / Payment /
 * Billing), destructive actions grouped at the bottom with muted styling
 * so the cancellation flow doesn't dominate the page.
 */
export function AccountActionButtons({
  onChangePlan, onUpdatePayment, onBillingHistory, onCancel, cancelling, cancelled,
  paymentLabel = "Payment help",
  paymentDescription = "Contact support about a payment method",
  paymentWorking = false,
}: Props) {
  return (
    <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 space-y-3">
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold px-1">
        Membership actions
      </div>
      <div className="grid gap-1.5">
        <ActionRow icon="⚙️" label="Change plan" desc="Compare current plans and prices" onClick={onChangePlan} />
        <ActionRow
          icon="💳"
          label={paymentWorking ? "Opening Paystack…" : paymentLabel}
          desc={paymentDescription}
          onClick={onUpdatePayment}
          disabled={paymentWorking}
        />
        <ActionRow icon="📄" label="View payment history" desc="See payment dates, amounts and references" onClick={onBillingHistory} />
      </div>
      {(onCancel || cancelled) && (
        <div className="pt-2 mt-2 border-t border-outline-subtle/60 grid gap-1.5">
          <div className="text-[10px] text-ink-tertiary uppercase tracking-widest font-semibold px-1">
            Manage access
          </div>
          <ActionRow
            icon="✕"
            label={cancelled ? "Renewal cancelled" : cancelling ? "Cancelling renewal…" : "Cancel renewal"}
            desc={cancelled ? "Access remains active until the current period ends" : "Stop future Paystack renewals"}
            onClick={onCancel}
            destructive
            disabled={cancelling || cancelled}
          />
        </div>
      )}
    </div>
  );
}
