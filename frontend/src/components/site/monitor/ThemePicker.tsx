type Props = {
  themes: { id: string; name: string; accent: string }[]
  selected: string
  onSelect: (id: string) => void
}

export default function ThemePicker({ themes, selected, onSelect }: Props) {
  return (
    <div className="monitor-themes">
      {themes.map((theme) => (
        <button
          key={theme.id}
          type="button"
          aria-pressed={selected === theme.id}
          onClick={() => onSelect(theme.id)}
        >
          <span style={{ backgroundColor: theme.accent }} aria-hidden="true" />
          {theme.name}
        </button>
      ))}
    </div>
  )
}
