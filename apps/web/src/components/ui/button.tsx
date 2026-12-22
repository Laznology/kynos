import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "../../lib/utils";

export const buttonVariants = cva(
  "focus-visible:ring-ring rounded-control inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-[background-color,border-color,color,transform] duration-150 [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:outline-none active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        default: "h-10 px-4 text-sm",
        icon: "size-10 p-0",
        lg: "h-11 px-5 text-sm",
        sm: "h-8 px-3 text-xs",
      },
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-cobalt-deep",
        commerce: "bg-primary text-primary-foreground hover:bg-cobalt-deep",
        marketing: "bg-foreground text-background hover:opacity-90",
        destructive:
          "border-destructive/30 bg-destructive text-destructive-foreground hover:bg-destructive/90 border",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        link: "text-accent-foreground underline-offset-4 hover:underline",
        outline:
          "border-border text-foreground hover:bg-accent hover:text-accent-foreground border bg-transparent",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
      },
    },
  }
);

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = ({
  asChild = false,
  className,
  size,
  variant,
  type = "button",
  ...props
}: ButtonProps) => {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ className, size, variant }))}
      {...props}
    />
  );
};
