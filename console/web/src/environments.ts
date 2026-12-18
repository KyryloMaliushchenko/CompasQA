/**
 * Where each product runs, behind its mark in the header.
 *
 * These URLs are the team's and nothing serves them, so they live here, as a list to edit, and
 * the page claims nothing else about them: it opens a page, which is all a link does. An empty
 * list draws nothing — the header shows no product rather than a guessed URL.
 *
 * `production` is written down here, by the author who knows which one it is. The agent keeps its
 * own list (`PRODUCTION_HOSTS` in its .env) and refuses those hosts in code; mark the same ones.
 */
export interface ProductEnvironment {
  name: string
  url: string
  /** Shown as such. Opening it is harmless — what is not is pointing a scan or a load run at it. */
  production?: boolean
}

export interface Product {
  name: string
  /** A mark in web/public/, drawn at this width; without one the name is shown as text. */
  logo?: string
  width?: number
  /** The UI suite runs against this product: its environments are the ones a run is offered on. */
  suite?: boolean
  environments: ProductEnvironment[]
}

export const PRODUCTS: Product[] = [
  // Fill in your own. For example:
  // {
  //   name: 'Shop',
  //   suite: true,
  //   environments: [
  //     { name: 'Test', url: 'https://test.shop.example.com/' },
  //     { name: 'Staging', url: 'https://staging.shop.example.com/' },
  //     { name: 'Production', url: 'https://shop.example.com/', production: true },
  //   ],
  // },
]

/**
 * What the team calls the environment at this URL — "SIT" — when this list has it, and its host
 * otherwise. Matched by host alone: a run records the base URL it was pointed at, and Staging's
 * entry may carry a path. Nothing is derived from the name of a host this list does not hold.
 */
export function environmentName(url: string): string {
  let host: string
  try {
    host = new URL(url).host
  } catch {
    return url
  }
  for (const product of PRODUCTS) {
    for (const environment of product.environments) {
      try {
        if (new URL(environment.url).host === host) return environment.name
      } catch {
        // An entry that is not a URL names nothing.
      }
    }
  }
  return host
}
