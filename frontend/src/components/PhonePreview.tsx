import { RotateCw } from 'lucide-react'
import type { RefObject } from 'react'

type PhonePreviewProps = { src: string; caption: string; refreshKey: number; iframeRef: RefObject<HTMLIFrameElement | null>; onRefresh: () => void }

/** お客様のスマホでの見え方。実際のページを枠の中に出す。 */
export default function PhonePreview({ src, caption, refreshKey, iframeRef, onRefresh }: PhonePreviewProps) {
  return (
    <div className='mx-auto w-full max-w-[340px]'>
      <div className='mb-3 flex items-center justify-between gap-3'>
        <p className='text-sm text-gray-600'>お客様の画面：<span className='font-bold text-gray-900'>{caption}</span></p>
        <button
          type='button'
          onClick={onRefresh}
          aria-label='プレビューを読み込み直す'
          className='flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-200 hover:text-gray-900'
        >
          <RotateCw size={18} aria-hidden />
        </button>
      </div>
      <div className='h-[640px] overflow-hidden rounded-[2.25rem] border-[7px] border-gray-900 bg-white'>
        <iframe
          key={refreshKey}
          ref={iframeRef}
          src={src}
          title='お客様の画面のプレビュー'
          className='h-full w-full'
        />
      </div>
    </div>
  )
}
