"use client";

import { useEffect, useRef, useState } from "react";
import { celebrate } from "../../components/celebrate";
import { formatMoney } from "../../lib/money";

type PaymentState = {
  orderNumber: string;
  paymentStatus: "paid" | "pending" | "cancelled" | "unpaid";
  currency: "ETB" | "USD";
  amountDue: number;
  hasGift: boolean;
  recipientNotified: boolean;
};

// Where Chapa sends the buyer back. The payment is checked on our server with
// Chapa's verify API; this page only shows the result.
export default function PaymentResult({ orderId }: { orderId: string }) {
  const [state, setState] = useState<PaymentState | null>(null);
  const [error, setError] = useState("");
  const [waitedOut, setWaitedOut] = useState(false);
  const [paying, setPaying] = useState(false);
  const celebrated = useRef(false);

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
      setError("We couldn't tell which order this payment was for. Check My orders.");
      return;
    }
    let stopped = false;
    let tries = 0;
    const check = async () => {
      tries += 1;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/payment`, { cache: "no-store" });
        if (response.status === 401) {
          setError("Sign in to see this order's payment.");
          return;
        }
        if (!response.ok) throw new Error();
        const result = await response.json() as PaymentState;
        if (stopped) return;
        setState(result);
        if (result.paymentStatus === "pending" && tries < 8) {
          window.setTimeout(() => void check(), 2000);
        } else if (result.paymentStatus === "pending") {
          setWaitedOut(true);
        }
      } catch {
        if (!stopped && tries < 15) window.setTimeout(() => void check(), 2500);
        else setError("We couldn't check your payment right now. Check My orders in a moment.");
      }
    };
    void check();
    return () => {
      stopped = true;
    };
  }, [orderId]);

  useEffect(() => {
    if (state?.paymentStatus === "paid" && !celebrated.current) {
      celebrated.current = true;
      window.setTimeout(() => celebrate({ y: window.innerHeight * 0.35 }), 250);
    }
  }, [state]);

  async function payAgain() {
    setPaying(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/pay`, { method: "POST" });
      const result = await response.json().catch(() => ({})) as { checkoutUrl?: string; paid?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error || "We couldn't open the payment page.");
      if (result.checkoutUrl) window.location.assign(result.checkoutUrl);
      else window.location.reload();
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : "We couldn't open the payment page.");
      setPaying(false);
    }
  }

  const paid = state?.paymentStatus === "paid";
  const pending = state?.paymentStatus === "pending";
  const cancelled = state?.paymentStatus === "cancelled";

  return (
    <main className="recipient-page payment-page">
      <header className="recipient-topbar">
        <a className="wordmark recipient-wordmark" href="/">
          <span className="brand-en">Mesbo</span><span className="brand-am" lang="am">መስቦ</span>
        </a>
        <span className="recipient-secure-label"><span>✦</span> SECURE PAYMENT · CHAPA</span>
      </header>
      <section className="recipient-card payment-card" aria-live="polite">
        {error ? (
          <>
            <span className="payment-icon payment-icon-warn" aria-hidden="true">!</span>
            <h1>Something&apos;s<br /><em>not quite right.</em></h1>
            <p className="payment-text">{error}</p>
            <a className="button button-dark" href="/account/orders">Go to My orders <span>→</span></a>
          </>
        ) : !state || (pending && !waitedOut) ? (
          <>
            <span className="spinner spinner-dark" aria-hidden="true" />
            <p className="recipient-kicker">CONFIRMING WITH CHAPA</p>
            <h1>Just a<br /><em>moment…</em></h1>
            <p className="payment-text">We&apos;re checking your payment{state ? ` for order ${state.orderNumber}` : ""}. Please don&apos;t close this page.</p>
          </>
        ) : paid ? (
          <>
            <span className="payment-icon" aria-hidden="true">✓</span>
            <p className="recipient-kicker">PAYMENT RECEIVED</p>
            <h1>Thank you,<br /><em>it&apos;s on its way.</em></h1>
            <p className="payment-amount">{formatMoney(state.amountDue, state.currency)}</p>
            <p className="payment-text">
              Order <b>{state.orderNumber}</b> is paid and confirmed.
              {state.hasGift ? (state.recipientNotified ? " We've texted the recipient that a gift is coming, with their message code." : " Your message is attached; we'll print its QR for the parcel.") : ""}
            </p>
            <a className="button button-dark" href="/account/orders">Track my order <span>→</span></a>
            <a className="text-button" href="/">Back to the shop</a>
          </>
        ) : (
          <>
            <span className="payment-icon payment-icon-warn" aria-hidden="true">×</span>
            <p className="recipient-kicker">{cancelled ? "ORDER EXPIRED" : "PAYMENT NOT COMPLETED"}</p>
            <h1>{cancelled ? <>This order<br /><em>has expired.</em></> : <>Your payment<br /><em>didn&apos;t go through.</em></>}</h1>
            <p className="payment-text">
              {cancelled
                ? "It wasn't paid within 2 hours, so it was cancelled and nothing was charged. Please place it again from the shop."
                : waitedOut
                  ? `We haven't received the payment for order ${state.orderNumber} yet. If you finished paying, it will show as paid in My orders shortly. Otherwise, try again.`
                  : `Nothing was charged for order ${state.orderNumber}. You can try again; the order is held for 2 hours.`}
            </p>
            {cancelled
              ? <a className="button button-dark" href="/">Back to the shop <span>→</span></a>
              : <button type="button" className="button button-dark" onClick={() => void payAgain()} disabled={paying}>{paying ? "Opening Chapa…" : <>Try paying again <span>↗</span></>}</button>}
            <a className="text-button" href="/account/orders">My orders</a>
          </>
        )}
      </section>
      <footer className="recipient-footer">
        <a href="/">Mesbo · መስቦ</a>
        <span>Payments processed by Chapa</span>
      </footer>
    </main>
  );
}
