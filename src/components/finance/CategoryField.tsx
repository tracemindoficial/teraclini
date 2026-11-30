import { Button } from "@/components/ui/button";
import { categoryOptions, categorySuggestions, type CategoryDirection, type FinanceCategory } from "@/lib/finance-organization";

export const financeSelectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function CategoryField({ direction, categories, usage, value, onChange, fallback }: {
  direction: CategoryDirection;
  categories: FinanceCategory[];
  usage: Record<string, number>;
  value: string;
  onChange: (value: string) => void;
  fallback?: string;
}) {
  const options = categoryOptions(direction, categories);
  if (value && fallback && !options.some((item) => item.value === value)) options.push({ value, label: fallback });
  const suggestions = categorySuggestions(direction, options, usage);
  return (
    <div className="grid min-w-0 gap-2">
      <label className="grid gap-1.5 text-sm font-medium">
        Categoria
        <select required className={financeSelectClass} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Selecione uma categoria</option>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Mais usadas:</span>
          {suggestions.map((option) => (
            <Button key={option.value} type="button" size="sm" variant={value === option.value ? "secondary" : "outline"}
              className="h-auto max-w-full whitespace-normal py-1 text-xs" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
              {option.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
