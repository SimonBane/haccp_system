"use client";

import type { StarterCheck, TargetResponse } from "@haccp/shared";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";
import { useCorrectiveSeed } from "../../hooks/use-corrective-seed";
import {
  emptyBuilderState,
  starterBuilderState,
  toBuilderState,
  type BuilderState,
} from "../../lib/check-builder";
import { decimalSeparator } from "../../lib/measurement";
import { CheckBuilder } from "../builder/check-builder";
import { CreateHeader } from "./create-header";
import { TemplateStep } from "./template-step";

type Props = {
  /** A check to copy, which skips choosing a starting point. */
  duplicateOf: StarterCheck | null;
  initialTargets?: TargetResponse[];
  initialTargetsReadAt?: string;
  initialLocationId?: string;
};

/** A link here always starts over; only Back returns to a check that is half made. */
export function CheckCreateView(props: Props) {
  const { bfcacheId } = useRouter();
  const [round, setRound] = useState(0);

  return (
    <NewCheck
      {...props}
      key={`${bfcacheId}:${round}`}
      onDone={() => setRound((current) => current + 1)}
    />
  );
}

/** Pick a starting point, then build: name, category and fields are all set in the builder. */
function NewCheck({
  duplicateOf,
  initialTargets,
  initialTargetsReadAt,
  initialLocationId,
  onDone,
}: Props & { onDone: () => void }) {
  const locale = useLocale();
  const separator = decimalSeparator(locale);
  const seed = useCorrectiveSeed();
  // A copy keeps its source's answers, even none; a starter gets its category's usual ones.
  const [initial, setInitial] = useState<BuilderState | null>(() =>
    duplicateOf ? toBuilderState(duplicateOf, separator) : null,
  );

  if (initial) {
    return (
      <CheckBuilder
        mode={{
          kind: "create",
          initial,
          // A copy was opened from the checks list, so that is where it goes back to.
          onBack: duplicateOf ? undefined : () => setInitial(null),
        }}
        initialTargets={initialTargets}
        initialTargetsReadAt={initialTargetsReadAt}
        initialLocationId={initialLocationId}
        onDone={onDone}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <CreateHeader />
      <TemplateStep
        onPick={(picked) =>
          setInitial(
            picked
              ? starterBuilderState(picked, separator, seed(picked.category))
              : emptyBuilderState(),
          )
        }
      />
    </div>
  );
}
