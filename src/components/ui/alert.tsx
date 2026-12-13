import * as React from "react";

import { cn } from "@/lib/utils";

const tone = {
  info: "border-border bg-muted text-foreground",
  warning: "border-warning/40 bg-warning/10 text-foreground",
  destructive: "border-destructive/40 bg-destructive/10 text-foreground",
  success: "border-success/40 bg-success/10 text-foreground",
} as const;

export interface AlertProps extends React.ComponentProps<"div"> {
  variant?: keyof typeof tone;
  title?: string;
}

export function Alert({ className, variant = "info", title, children, ...props }: AlertProps) {
  return (
    <div
      role="alert"
      className={cn("rounded-md border px-4 py-3 text-sm", tone[variant], className)}
      {...props}
    >
      {title ? <p className="mb-1 font-medium">{title}</p> : null}
      {children}
    </div>
  );
}
