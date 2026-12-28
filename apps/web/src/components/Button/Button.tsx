import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type Ref } from "react";

type Variant = "primary" | "outline";

type ButtonAsButton = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  href?: undefined;
};

type ButtonAsAnchor = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: Variant;
  href: string;
};

type ButtonProps = ButtonAsButton | ButtonAsAnchor;

// Base + variant class contract. Shared across both the <button> and <a>
// polymorphs so a styling tweak lands in one place. The transform
// transition is spelled out so :active snaps to scale(0.97) with the
// 160ms ease-out curve specified by the animate skill.
const BASE_CLASSES =
  "inline-flex items-center justify-center rounded-button font-bold text-sm min-h-[52px] px-7 cursor-pointer transition-[colors,transform,opacity] duration-200 motion-reduce:transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]";

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    "bg-button-primary-background text-button-primary-text active:scale-[0.97] motion-reduce:active:scale-100",
  outline:
    "border-2 border-button-outline text-button-outline active:scale-[0.97] motion-reduce:active:scale-100",
};

function ButtonInner(props: ButtonProps, ref: Ref<HTMLButtonElement | HTMLAnchorElement>) {
  const { variant = "primary", className = "", children } = props;
  const merged = `${BASE_CLASSES} ${VARIANT_CLASSES[variant]} ${className}`;

  if (props.href !== undefined) {
    const { variant: _variant, className: _className, children: _children, ...anchorProps } = props;
    return (
      <a ref={ref as Ref<HTMLAnchorElement>} className={merged} {...anchorProps}>
        {children}
      </a>
    );
  }

  const { variant: _variant, className: _className, children: _children, ...buttonProps } = props;
  return (
    <button ref={ref as Ref<HTMLButtonElement>} className={merged} {...buttonProps}>
      {children}
    </button>
  );
}

const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(ButtonInner);
Button.displayName = "Button";

export default Button;
