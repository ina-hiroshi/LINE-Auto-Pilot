type Props = {
  label: string
  available: boolean
  selected: boolean
  onSelect: () => void
  styles: { availableBtn: string; unavailableBtn: string; selectedBtn: string }
}

export default function SlotButton({ label, available, selected, onSelect, styles }: Props) {
  const baseClassName = "monitor-slot";
  const statusClassName = selected ? styles.selectedBtn : available ? styles.availableBtn : styles.unavailableBtn;
  const className = [baseClassName, statusClassName].filter(Boolean).join(" ");

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      disabled={!available}
      onClick={onSelect}
      className={className}
    >
      {selected ? "✓" : available ? "◯" : "×"}
    </button>
  );
}
