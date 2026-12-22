// Admin → the "Needs you" counts: what waits for an admin, per part of Admin. A part the admin
// may not see is left out (undefined).

export type AdminAttention = {
  /** Orders placed and not yet being prepared. */
  newOrders?: number;
  /** Services waiting for approval, and service owners' papers to check. */
  servicesWaiting?: number;
  servicePapers?: number;
  serviceWithdrawals?: number;
  /** Shop owners' products waiting for approval, and their papers to check. */
  productsWaiting?: number;
  shopPapers?: number;
  shopWithdrawals?: number;
  /** Customers' reports not answered yet. */
  reportsOpen?: number;
  /** Customers' support messages waiting for an answer. */
  supportWaiting?: number;
  /** Dealer applications to answer, and dealers' withdrawals to send. */
  dealersWaiting?: number;
  dealerWithdrawals?: number;
};
