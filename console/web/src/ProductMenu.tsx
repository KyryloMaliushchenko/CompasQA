import { useEffect, useRef, useState } from 'react'
import type { Product } from './environments.ts'
import './ProductMenu.css'

/**
 * A product's mark in the header, and the environments it runs on behind it.
 *
 * A tester opens these all day and otherwise keeps them in a bookmark folder or in their head,
 * so the page that is already about those environments may as well hold them. It only opens a
 * page — nothing here scans, measures or signs in.
 *
 * Production is named as such. Opening it is harmless; what is not is forgetting which one you
 * were on, and the environment section a screen below says the same word about the same host.
 *
 * A product with no environments is just its mark: a menu with nothing in it would be a worse
 * answer than no menu, and a guessed URL would be worse than both.
 */
export function ProductMenu({ product }: { product: Product }) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (!menu.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      // Escape puts the focus back where it came from, or it lands at the top of the document.
      if (event.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const logo = product.logo ? (
    <img src={product.logo} alt={product.name} className="product-logo" width={product.width} height={32} />
  ) : (
    <span className="product-name">{product.name}</span>
  )
  if (product.environments.length === 0) return logo

  return (
    <div className="product-menu" ref={menu}>
      <button
        type="button"
        ref={button}
        className="product-button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`${product.name} environments`}
        onClick={() => setOpen((was) => !was)}
      >
        {/* The button carries the name, so repeating it as alt text would read it out twice. */}
        {product.logo ? (
          <img src={product.logo} alt="" className="product-logo" width={product.width} height={32} />
        ) : (
          <span className="product-name" aria-hidden="true">
            {product.name}
          </span>
        )}
      </button>
      {open && (
        <ul className="product-environments">
          {product.environments.map((environment) => (
            <li key={environment.url}>
              <a href={environment.url} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
                <span className="name">
                  {environment.name}
                  {/* Not the word "production" again — the row is already called that. What the
                      badge is for is the part the name does not say: this one has real users. */}
                  {environment.production && <span className="badge missing">real users</span>}
                </span>
                <span className="meta">{hostOf(environment.url)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The host is what tells two environments apart; the path is noise under the name. */
function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
