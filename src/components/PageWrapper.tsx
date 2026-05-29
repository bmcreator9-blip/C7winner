import { ReactNode } from "react";

interface Props {
  children: ReactNode;
  className?: string;
}

/**
 * Pass-through wrapper.
 *
 * Previously this added a 400ms blur+slide enter animation on every route
 * mount, which caused a visible delay on slow Android devices ("tap → wait
 * → render"). Killing the animation makes navigation feel instant. The
 * `page-enter` class is left in CSS for opt-in usage on hero surfaces only.
 */
export default function PageWrapper({ children, className }: Props) {
  return (
    <div className={className} style={{ minHeight: "100%" }}>
      {children}
    </div>
  );
}
