"use client";

import { RefreshCw } from "lucide-react";
import { requestSupplierBalance, useSupplierBalance } from "../lib/client-supplier-billing";
import { balancePresentation } from "../lib/supplier-billing-display";
import styles from "./supplier-balance.module.css";

export function SupplierBalance({ supplierId, refreshable, compact, className }: {
  supplierId?: string; refreshable?: boolean; compact?: boolean; className?: string;
}) {
  const account = useSupplierBalance(supplierId);
  if (!supplierId) return null;
  const { label, title, stale } = balancePresentation(account, compact);
  return <span data-supplier-balance="" data-stale={stale || undefined} title={title}
    className={[styles.balance, className].filter(Boolean).join(" ")}>
    <span>{label}</span>
    {refreshable && account?.configured && <button type="button" className={styles.refresh}
      aria-label="刷新账户余额" disabled={account.busy} title="刷新账户余额"
      onClick={event => { event.stopPropagation(); requestSupplierBalance(supplierId, true); }}>
      <RefreshCw size={13} aria-hidden="true" className={account.busy ? styles.spin : undefined} />
    </button>}
  </span>;
}
