import type { ReactNode } from "react";

export function Definition({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="definition">
      <strong>Definition · {title}</strong>
      {children}
    </div>
  );
}
