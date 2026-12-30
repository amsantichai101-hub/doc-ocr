import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold leading-4 transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-brand-soft text-brand-soft-foreground",
        solid: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-border bg-subtle text-foreground",
        outline: "border-input bg-surface text-foreground",
        success:
          "border-status-success/25 bg-status-success-soft text-status-success",
        warning:
          "border-status-warning/25 bg-status-warning-soft text-status-warning",
        danger:
          "border-status-danger/25 bg-status-danger-soft text-status-danger",
        info: "border-status-info/25 bg-status-info-soft text-status-info",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
