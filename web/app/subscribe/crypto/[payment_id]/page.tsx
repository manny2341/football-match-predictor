"use client";

import { AlertTriangle, Check, CheckCircle2, Copy } from "lucide-react";
/**
 * /subscribe/crypto/[payment_id] — USDT payment landing page.
 *
 * The network is read from the payment, never assumed. This page hardcoded
 * "TRON (TRC-20)" while rendering whatever deposit address the server
 * issued — so after collection moved to BEP-20 and Polygon it displayed an
 * 0x address under an instruction to send on Tron. Following that costs the
 * customer their money, which makes it the most dangerous string on the site.
 *
 * Flow:
 *   1. Fetch payment record → show deposit address, expected USDT, QR code
 *   2. Poll /subscribe/crypto/status/{id} every 8s until status = "paid"
 *   3. On confirmed, show success + redirect to /account
 *
 * CryptAPI fires two callbacks (0-conf pending, then 1-conf settled). We
 * only flip tier on the 1-conf callback, so users see "detected" then
 * "confirmed" progression.
 */
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useSession } from "@/lib/useSession";
import { authHeader } from "@/lib/supabase";

interface CryptoStatus {
  payment_id: string;
  status: "pending" | "paid" | "expired" | string;
  tier: string;
  deposit_address: string;
  expected_amount: number;
  coin?: string;
  coin_label?: string;
  qr_code_url?: string | null;
  explorer_url?: string | null;
  value_received: number;
  txid: string | null;
  confirmations: number;
}

export default function CryptoPaymentPage() {
  const params = useParams();
  const router = useRouter();
  const { user, loading: sessionLoading } = useSession();
  const paymentId = String(params?.payment_id || "");
  const [status, setStatus] = useState<CryptoStatus | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"addr" | "amount" | null>(null);

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");

  useEffect(() => {
    if (!sessionLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/subscribe/crypto/${paymentId}`)}`);
    }
  }, [sessionLoading, user, router, paymentId]);

  useEffect(() => {
    if (!paymentId || sessionLoading || !user?.email) return;
    let stopped = false;
    async function poll() {
      try {
        const r = await fetch(`${apiBase}/subscribe/crypto/status/${paymentId}`, {
          cache: "no-store",
          headers: await authHeader(),
        });
        if (!r.ok) {
          const message = r.status === 404
            ? "This payment link was not found."
            : r.status === 401 || r.status === 403
              ? "This payment belongs to a different account."
              : `Payment status is unavailable (${r.status}).`;
          if (!stopped) setError(message);
          if ([401, 403, 404].includes(r.status)) return;
          throw new Error(message);
        }
        const s: CryptoStatus = await r.json();
        if (stopped) return;
        setStatus(s);
        if (s.status === "paid") {
          setTimeout(() => router.push("/account"), 2000);
          return;   // stop polling
        }
      } catch (e) {
        if (!stopped) setError(e instanceof Error ? e.message : "Couldn't reach server.");
      }
      if (!stopped) setTimeout(poll, 8000);
    }
    poll();
    return () => { stopped = true; };
  }, [paymentId, apiBase, router, sessionLoading, user?.email]);

  // Fetch QR once we know the deposit address. CryptAPI's /qrcode/ endpoint
  // returns JSON { qr_code: "<base64 png>" }, not a raw image — an <img src>
  // pointing at the endpoint fails to render. We fetch + decode + set a data:
  // URL that <img> can render directly.
  useEffect(() => {
    const url = status?.qr_code_url;
    if (!url || qrDataUrl) return;
    fetch(url)
      .then((r) => r.json())
      .then((j) => {
        if (j?.qr_code) setQrDataUrl(`data:image/png;base64,${j.qr_code}`);
      })
      .catch(() => { /* leave QR blank; address text is still copyable */ });
  }, [status?.qr_code_url, qrDataUrl]);

  async function copyToClipboard(text: string, which: "addr" | "amount") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* ignore */ }
  }

  if (sessionLoading || !user || !status) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center text-ink-tertiary" role={error ? "alert" : "status"}>
        {error ? <span className="text-danger">{error}</span> : "Loading payment…"}
      </div>
    );
  }

  const address = status.deposit_address;

  if (status.status === "paid") {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 text-center space-y-4 border-ng-green/50">
          {/* Sized on the icon, not the wrapper: text-6xl does nothing to an
              SVG with an explicit size, so the confirmation tick rendered at
              16px on the one screen that should feel like it worked. */}
          <div className="flex justify-center text-ng-green">
            <CheckCircle2 size={56} strokeWidth={2} aria-hidden="true" />
          </div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">Payment confirmed</h1>
          <p className="text-ink-secondary text-body-sm">
            Your <b className="text-ink-primary">{status.tier}</b> tier is active. Redirecting to your account…
          </p>
        </div>
      </div>
    );
  }

  const pctReceived = Math.min(1, (status.value_received || 0) / status.expected_amount);
  // Both derived from the payment itself. Empty rather than guessed: naming
  // the wrong network is worse than naming none, because the customer acts
  // on it.
  const networkLabel = status.coin_label || "";
  const network = networkLabel.replace(/^USDT on /, "");

  if (status.status === "expired") {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center border-ds-warn/40">
          <AlertTriangle className="mx-auto text-ds-warn" size={44} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h1 font-bold text-ink-primary">Payment link expired</h1>
          <p className="text-ink-secondary text-body-sm">Do not send funds to this address. Start a new checkout to receive current payment instructions.</p>
          <Link href="/pricing" className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-ds-accent px-5 font-semibold text-ds-accent-fg">Return to pricing</Link>
        </div>
      </div>
    );
  }

  if (!networkLabel || !status.qr_code_url) {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="card p-8 space-y-4 text-center border-danger/40" role="alert">
          <AlertTriangle className="mx-auto text-danger" size={44} strokeWidth={1.75} aria-hidden="true" />
          <h1 className="font-display text-h1 font-bold text-ink-primary">Payment instructions unavailable</h1>
          <p className="text-ink-secondary text-body-sm">Do not send funds until the payment network can be confirmed. Return to your account or contact support.</p>
          <Link href="/account" className="inline-flex min-h-[44px] items-center justify-center text-ds-accent underline">Back to account</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="card p-8 space-y-6">
        <div className="text-center">
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold">
            Pay with USDT{network ? ` · ${network}` : ""}
          </div>
          <h1 className="font-display text-h1 font-bold text-ink-primary mt-2 capitalize">
            {status.tier} tier
          </h1>
          <div className="font-display text-hero text-brand-gradient font-extrabold my-3">
            ${status.expected_amount.toFixed(2)}
          </div>
          <div className="text-ink-secondary text-body-sm">
            Send this exact amount{networkLabel ? ` as ${networkLabel}` : ""}.
          </div>
        </div>

        <div className="flex justify-center">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt={`USDT deposit QR for ${network}`} className="w-56 h-56 bg-white rounded-lg p-2" />
          ) : (
            <div className="w-56 h-56 bg-surface-base border border-outline-subtle rounded-lg flex items-center justify-center text-ink-tertiary text-caption">
              Loading QR…
            </div>
          )}
        </div>

        {address && (
          <div className="space-y-2">
            <div className="text-caption text-ink-tertiary font-semibold uppercase tracking-widest">
              Deposit address
            </div>
            <div className="flex gap-2">
              <code className="flex-1 min-w-0 bg-surface-base border border-outline-subtle rounded-md px-3 py-2 text-caption text-ink-primary break-all">
                {address}
              </code>
              <button
                type="button"
                onClick={() => copyToClipboard(address, "addr")}
                aria-label="Copy wallet address"
                className="min-h-[44px] min-w-[44px] bg-surface-base border border-outline-subtle hover:border-ng-green text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-md transition-colors shrink-0"
              >
                {copied === "addr"
                  ? <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                  : <Copy size={16} strokeWidth={2} aria-hidden="true" />}
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="text-caption text-ink-tertiary font-semibold uppercase tracking-widest">
            Exact amount
          </div>
          <div className="flex gap-2">
            <code className="flex-1 bg-surface-base border border-outline-subtle rounded-md px-3 py-2 text-body font-bold text-ink-primary tabular-nums">
              {status.expected_amount.toFixed(2)} USDT
            </code>
            <button
              type="button"
              onClick={() => copyToClipboard(status.expected_amount.toFixed(2), "amount")}
              aria-label="Copy exact amount"
              className="min-h-[44px] min-w-[44px] bg-surface-base border border-outline-subtle hover:border-ng-green text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-md transition-colors shrink-0"
            >
              {copied === "amount"
                  ? <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                  : <Copy size={16} strokeWidth={2} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Live progress */}
        <div className="space-y-2 pt-2 border-t border-outline-subtle">
          <div className="flex items-center justify-between text-caption">
            <span className="text-ink-tertiary uppercase tracking-widest font-semibold">Status</span>
            <span className="text-ds-accent font-bold">
              {status.confirmations > 0
                ? `Detected · ${status.confirmations} confirmation${status.confirmations === 1 ? "" : "s"}`
                : "Waiting for transaction…"}
            </span>
          </div>
          <div className="w-full h-2 bg-surface-base rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-brand transition-all"
              style={{ width: `${Math.max(4, pctReceived * 100)}%` }}
            />
          </div>
          <div className="text-caption text-ink-tertiary tabular-nums">
            Received: {(status.value_received || 0).toFixed(4)} / {status.expected_amount.toFixed(2)} USDT
          </div>
        </div>

        {status.txid && status.explorer_url && (
          <div className="text-caption text-ink-tertiary break-all">
            Tx: <a
              href={status.explorer_url}
              target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center text-ds-accent hover:underline"
            >{status.txid.slice(0, 12)}…</a>
          </div>
        )}

        <div className="pt-4 border-t border-outline-subtle text-caption text-ink-tertiary leading-relaxed">
          <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />{" "}
          <b>
            {networkLabel
              ? `Send ${networkLabel} only.`
              : "Send on the network shown above only."}
          </b>{" "}
          Any other network will not be credited and cannot be recovered.
          Underpayment stays pending — you can top up with a second
          transaction.
          <div className="mt-3">
            <Link href="/account" className="inline-flex min-h-[44px] items-center text-ds-accent hover:underline">← Back to account</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
