/** Gold, silver and bronze for 1st, 2nd and 3rd place. Colours live in styles.css. */
export const PODIUM = {
  1: { label: "1st", text: "text-gold", bg: "bg-gold-bg", bar: "bg-gold" },
  2: { label: "2nd", text: "text-silver", bg: "bg-silver-bg", bar: "bg-silver" },
  3: { label: "3rd", text: "text-bronze", bg: "bg-bronze-bg", bar: "bg-bronze" },
} as const;

export const podium = (place: number | undefined) => (place === 1 || place === 2 || place === 3 ? PODIUM[place] : null);
