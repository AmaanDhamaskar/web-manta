import type { CSSProperties } from 'react'
import { useLook } from '../looks'
import './BrandMark.css'

// This project's copy leaves out the kit's bundled registry of other companies'
// marks (kit/brands). BrandMark takes the caller's own artwork (`src`) or
// draws the neutral initial tile; see ../../README.md.
export type BrandMarkProps = {
  /** The accessible label, and the initial drawn when there is no artwork. */
  name: string
  src?: string | undefined
  size?: number | undefined
  width?: number | undefined
  tile?: boolean | undefined
  className?: string | undefined
  style?: CSSProperties | undefined
}

/** A caller-supplied logo. On a tile the mark is inset; bare (`tile={false}`,
 * an app header's logo) it fills `size`. A name without artwork keeps the
 * neutral initial tile. */
export function BrandMark({ name, src, size = 28, width, tile = true, className, style }: BrandMarkProps) {
  const { fidelity } = useLook()
  const frameWidth = width ?? size
  return (
    <span className={`ss-brand${className ? ` ${className}` : ''}`} data-tile={tile || undefined} style={{ width: frameWidth, height: size, borderRadius: Math.round(size * 0.24), ...style }} role="img" aria-label={name}>
      {src && fidelity !== 'minimal'
        ? // eslint-disable-next-line @next/next/no-img-element -- portable kit part: the caller's own artwork at a fixed illustration size, inside a scaled stage; next/image would tie the kit to Next.js
          <img src={src} alt="" draggable={false} />
        : <span className="ss-brand__initial" style={{ fontSize: Math.round(size * (size < 24 ? 0.5 : 0.42)) }}>{fidelity === 'minimal' ? '' : name.trim()[0]?.toUpperCase()}</span>}
    </span>
  )
}
