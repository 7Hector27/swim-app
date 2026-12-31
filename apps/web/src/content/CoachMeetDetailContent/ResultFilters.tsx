import PillSwitch from "@/components/PillSwitch";

import type { ResultFilter } from "./helpers";

interface ResultFiltersProps {
  value: ResultFilter;
  swimmerCount: number;
  onChange: (filter: ResultFilter) => void;
}

export default function ResultFilters({
  value,
  swimmerCount,
  onChange,
}: ResultFiltersProps) {
  const options: { value: ResultFilter; label: string }[] = [
    { value: "all", label: `All ${swimmerCount}` },
    { value: "pbs", label: "PBs" },
    { value: "new_cuts", label: "New cuts" },
    { value: "dq", label: "DQ" },
  ];

  return (
    <PillSwitch
      label="Filter results"
      options={options}
      value={value}
      onChange={onChange}
    />
  );
}
