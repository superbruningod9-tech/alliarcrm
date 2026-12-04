import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface HelpOrigin {
  page?: string;
  route?: string;
  section?: string;
  element?: string;
  location?: string;
  /** CSS selector or stable `data-help-id`. */
  target?: string;
  /** What this help refers to. */
  source?: string;
}

export interface ButtonGuide {
  name: string;
  page?: string;
  location?: string;
  section?: string;
  what: string;
  why: string;
  whenToUse?: string;
  before?: string;
  after?: string;
  sideEffects?: string;
  whenDisabled?: string;
  requiredPermission?: string;
  keyboard?: string;
  aria?: string;
  target?: string;
  related?: string[];
  commonMistakes?: string[];
  fix?: string;
}

export function GuidedHelp({
  id,
  title,
  explanation,
  why,
  origin,
  button,
  children,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  title?: string;
  explanation?: string;
  why?: string;
  origin?: HelpOrigin;
  button?: ButtonGuide;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  const helpId = id ?? button?.name ?? title;
  const location = origin?.location ?? button?.location ?? origin?.section ?? button?.section;
  const page = origin?.page ?? button?.page ?? origin?.route;
  return (
    <div
      className={cn("relative", className)}
      data-help-id={helpId}
      data-help-title={title ?? button?.name}
      data-help-explanation={explanation ?? button?.what}
      data-help-why={why ?? button?.why}
      data-help-location={location}
      data-help-page={page}
      data-help-section={origin?.section ?? button?.section}
      data-help-target={origin?.target ?? button?.target}
      aria-label={ariaLabel ?? title ?? button?.name}
    >
      {children}
    </div>
  );
}

/** Non-wrapper helper for any element that supports data attributes. */
export function helpProps(p: {
  id: string;
  title?: string;
  explanation?: string;
  why?: string;
  location?: string;
  page?: string;
  section?: string;
  target?: string;
}) {
  return {
    "data-help-id": p.id,
    "data-help-title": p.title,
    "data-help-explanation": p.explanation,
    "data-help-why": p.why,
    "data-help-location": p.location,
    "data-help-page": p.page,
    "data-help-section": p.section,
    "data-help-target": p.target ?? `[data-help-id="${p.id}"]`,
  } as const;
}
