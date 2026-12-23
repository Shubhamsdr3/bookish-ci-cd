type Props = {
  branches: string[];
  value: string;
  onChange: (branch: string) => void;
};

export function BranchPicker({ branches, value, onChange }: Props) {
  return (
    <label className="branch-picker">
      Branch
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {branches.map((branch) => (
          <option key={branch} value={branch}>
            {branch}
          </option>
        ))}
      </select>
    </label>
  );
}
