import { CrownIcon } from "@hugeicons/core-free-icons";
import { podium } from "../lib/podium";
import { Icon } from "./Icon";

/** A place in a ranking: a crown badge for 1st to 3rd, a plain number after that, a dash for none. */
export function Place({ place }: { place: number | undefined }) {
  const p = podium(place);
  if (!p) return <span className="font-mono text-xs text-ink-muted tabular-nums sm:text-sm">{place ?? "–"}</span>;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border-2 border-ink px-1.5 py-0.5 font-mono text-[11px] font-bold ${p.bg} ${p.text}`}>
      <Icon icon={CrownIcon} size={13} />
      <span className="text-ink">{p.label}</span>
    </span>
  );
}
