import { ClipboardCheck, Gauge, ListChecks } from "lucide-react";

/** Three steps, and they are a sequence: choose, read, decide. The third
 *  step is where the record comes in, which is the product's whole claim. */
export function HowItWorks({ leagueCount }: { leagueCount: number }) {
  const steps = [
    {
      Icon: ListChecks,
      title: "Choose a match",
      body: `Any upcoming fixture across ${leagueCount} leagues, from the Premier League to the Brasileirão.`,
    },
    {
      Icon: Gauge,
      title: "Read the numbers",
      body: "The chance of each result, the fair odds, and the risks that could make the prediction wrong.",
    },
    {
      Icon: ClipboardCheck,
      title: "Decide, then check us",
      body: "The call is yours. Every pick we publish is saved before kickoff and graded win or loss, in public.",
    },
  ];
  return (
    <section aria-labelledby="how-it-works" className="py-2">
      <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">How it works</div>
      <h2 id="how-it-works" className="mt-2 font-display text-ds-xl font-bold text-ds-fg">A second opinion in under a minute</h2>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {steps.map(({ Icon, title, body }, i) => (
          <li key={title} className="rounded-ds-lg border border-ds-border bg-ds-raised p-5">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ds-md border border-ds-accent/40 bg-ds-accent/10 text-ds-accent">
                <Icon size={20} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className="text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">Step {i + 1}</span>
            </div>
            <h3 className="mt-4 text-ds-base font-semibold text-ds-fg">{title}</h3>
            <p className="mt-1 text-ds-sm leading-relaxed text-ds-muted">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
