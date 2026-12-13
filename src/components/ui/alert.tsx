import * as React from "react";

import { cn } from "@/lib/utils";

const tone = {
  info: "border-border bg-muted text-foreground",
  warning: "border-warning/30 bg-warning/10 text-warning",
  destructive: "border-destructive/30 bg-destructive/10 text-destructive",
  success: "border-success/30 bg-success/10 text-success",
} as const;

export interface AlertProps extends React.ComponentProps<"div"> {
  variant?: keyof typeof tone;
  title?: string;
}

export function Alert({ className, variant = "info", title, children, ...props }: AlertProps) {
  return (
    <div
      role="alert"
      className={cn("rounded-xl border px-4 py-3 text-sm", tone[variant], className)}
      {...props}
    >
      {title ? <p className="mb-1 font-medium">{title}</p> : null}
      {children}
    </div>
  );
}
