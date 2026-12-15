"use client";
import { useState, type ReactNode } from "react";
import type { ParameterPresentationGroup } from "../../../lib/parameter-field-presentation";
import { Disclosure } from "../../../components/ui/Disclosure";

/** Video/music retain their existing descriptor-driven controls and validation. */
export function VideoFields({ groups, renderFields }: {
  groups: readonly ParameterPresentationGroup[];
  renderFields: (group: ParameterPresentationGroup) => ReactNode;
}) {
  const moreContainsIssues = groups.some(group => group.key === "more" && group.forceOpen);
  const [moreOpen, setMoreOpen] = useState(moreContainsIssues);
  // Preserve the existing video semantics: corrections stay mounted and visible.
  if (moreContainsIssues && !moreOpen) setMoreOpen(true);
  return <>{groups.map(group => {
    const fields = renderFields(group);
    if (!fields) return null;
    return group.key === "more" ? <Disclosure key={group.key} label={group.label} className="parameter-section parameter-more-fields"
      open={Boolean(group.forceOpen || moreOpen)} onOpenChange={open => { if (!group.forceOpen) setMoreOpen(open); }}>
      {group.forceOpen && <small className="parameter-help">含需修改的参数，修正前保持展开。</small>}{fields}
    </Disclosure> : <section key={group.key} className="parameter-section" aria-label={group.label} data-parameter-section={group.key}>
      <h4 className="parameter-section-heading">{group.label}</h4>{fields}
    </section>;
  })}</>;
}
