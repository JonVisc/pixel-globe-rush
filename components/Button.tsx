import type { ComponentProps } from "react";

type ButtonProps = ComponentProps<"button"> & { tone?: "neutral" | "red" };

export function Button({ className, tone = "neutral", type = "button", ...props }: ButtonProps) {
  return <button {...props} type={type} className={className ? `ui-button ${className}` : "ui-button"} data-tone={tone} />;
}

type CloseButtonProps = Omit<ButtonProps, "aria-label" | "children" | "className"> & { label: string };

export function CloseButton({ label, ...props }: CloseButtonProps) {
  return <Button {...props} className="panel-close" aria-label={label}>×</Button>;
}
