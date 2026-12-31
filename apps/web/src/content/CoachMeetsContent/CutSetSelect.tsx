import FilterSelect from "@/components/FilterSelect";

interface CutSetSelectProps {
  sets: readonly { key: string; name: string }[];
  value: string;
  onChange: (setKey: string) => void;
}

export default function CutSetSelect({
  sets,
  value,
  onChange,
}: CutSetSelectProps) {
  return (
    <FilterSelect
      label="Cut set"
      shape="fitted"
      value={value}
      options={sets.map((set) => ({ value: set.key, label: set.name }))}
      onChange={onChange}
    />
  );
}
