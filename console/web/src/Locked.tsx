import './Locked.css'

/**
 * What a browser without the console's key sees instead of the page (server/src/access.ts). The
 * server answers its API to the browser `qa-compass console` opened, and to nobody else on the
 * machine — so this browser has to be given the key, from a terminal of the same user.
 */
export function Locked() {
  return (
    <main className="locked">
      <h1>QA Compass</h1>
      <p>
        This browser has not been given your console's key, so QA Compass shows nothing here: the console acts with your
        Jira and QMetry tokens, and answers only the browser you open it in.
      </p>
      <p>In a terminal, run</p>
      <pre>
        <code>qa-compass console</code>
      </pre>
      <p>
        and it opens here with the key. For another browser, <code>qa-compass console --link</code> prints a link to paste
        into it — keep that link to yourself.
      </p>
    </main>
  )
}
