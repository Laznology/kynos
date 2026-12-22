import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../../lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums transition-colors",
  {
    defaultVariants: {
      variant: "default",
    },
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground border-transparent",
        destructive:
          "bg-destructive/10 border-transparent text-[var(--danger-ink)]",
        info: "bg-accent text-accent-foreground border-transparent",
        outline: "border-border text-foreground",
        secondary: "border-border bg-secondary text-secondary-foreground",
        success: "bg-success/15 border-transparent text-[var(--success-ink)]",
        warning: "bg-warning/20 border-transparent text-[var(--warning-ink)]",
      },
    },
  }
);

export interface BadgeProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export const Badge = ({ className, variant, ...props }: BadgeProps) => (
  <div className={cn(badgeVariants({ variant }), className)} {...props} />
);
