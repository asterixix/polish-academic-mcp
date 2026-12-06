import { Button } from "@/components/ui/button";
import { Copy } from "lucide-react";

/** Plain markup, no client React needed: `scripts/site.ts` handles every `[data-copy]` click. */
export function CopyButton({
  text,
  label = "Kopiuj",
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  return (
    <Button type="button" variant="outline" size="sm" className={className} data-copy={text}>
      <Copy aria-hidden="true" />
      <span aria-live="polite">{label}</span>
    </Button>
  );
}
