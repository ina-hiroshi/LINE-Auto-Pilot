type SwitchProps = { label: string; checked: boolean; disabled?: boolean; onChange: () => void }

/** 入・切をその場で切り替えるスイッチ。押せる範囲は44pxにする。 */
export default function Switch({ label, checked, disabled = false, onChange }: SwitchProps) {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className='group inline-flex h-11 w-12 shrink-0 cursor-pointer items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50'
    >
      <span
        aria-hidden='true'
        className={
          'flex h-7 w-12 items-center rounded-full p-0.5 transition-colors duration-200 ' +
          (checked ? 'bg-primary-600' : 'bg-gray-300')
        }
      >
        <span
          className={
            'h-6 w-6 rounded-full bg-white transition-transform duration-200 motion-reduce:transition-none ' +
            (checked ? 'translate-x-5' : 'translate-x-0')
          }
        />
      </span>
    </button>
  )
}
