type SwitchProps = {
  id?: string;
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
};

export function SettingSwitch({ id, label, checked, onChange }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      className="studio-setting-switch"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span aria-hidden="true" />
    </button>
  );
}
