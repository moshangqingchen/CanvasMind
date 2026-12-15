import type { HTMLAttributes, ReactNode } from "react";
import { CircleCheck, CircleAlert, Info, TriangleAlert } from "lucide-react";
import styles from "./controls.module.css";

export interface BannerProps extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "role"> {
  tone: "info" | "warning" | "danger" | "success";
  children: ReactNode;
  action?: ReactNode;
  role?: "status" | "alert" | "note";
  ariaLabel?: string;
}

/** Business facts and recovery actions belong to the caller; color is status. */
export function Banner({ tone, children, action, role = "status", ariaLabel, className = "", ...props }: BannerProps) {
  const Icon = { info: Info, warning: TriangleAlert, danger: CircleAlert, success: CircleCheck }[tone];
  return <div {...props} className={`${styles.banner} ${className}`} data-tone={tone} role={role} aria-label={ariaLabel ?? props["aria-label"]}>
    <Icon className={styles.bannerIcon} size={16} aria-hidden="true" />
    <div className={styles.bannerBody}>{children}</div>
    {action != null && <div className={styles.bannerAction}>{action}</div>}
  </div>;
}
