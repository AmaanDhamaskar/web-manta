// Which requests the builder's routes answer: those made by the builder's own
// pages, or by a tool with no page at all (curl). Every route runs this check
// first, for reads as well as changes (docs/architecture.md, "The project API":
// Same origin).
//
// What this check protects against is other websites open in the person's own
// browser: a browser sends these headers truthfully. It does NOT keep other
// machines out. Any client on the network can send `Host: localhost`, an
// `Origin` and a `Sec-Fetch-Site` of its choosing. What keeps other machines out
// is that the server listens on this machine only: `npm run dev` and the
// production server's `npm run start --workspace @builder/app` (the root has no
// `start` script) bind to 127.0.0.1 (`apps/builder/package.json`), and so does
// the browser tests' server. `listen.test.ts` guards that against accident: it
// lists every script the walk finds, the root's workspaces and the browser
// tests' servers as written, so a new or changed one fails until someone lists
// it on purpose. It can't see a server started from code (`node -e`, a custom
// server file) or settings filled in from outside its list.
// Started with another hostname (`next start -H 0.0.0.0`, say), the builder
// gives every site to anyone on the network, to read, change and delete,
// because v0 has no sign-in.
//
// 1. The `Host` the request was sent to must name this machine: `localhost`,
//    `127.0.0.1` or `[::1]`, on any port. A web page elsewhere that points its
//    own name at 127.0.0.1 (DNS rebinding) sends its own name here, and is
//    refused, so it can neither change nor read a site.
// 2. When the request carries an `Origin`, its host (with its port) must be the
//    `Host`: a page of the builder sends the address it was loaded from. So
//    `localhost:3000` and `127.0.0.1:3000` are each the same origin only as
//    themselves, as a browser sees them; another port on this machine is
//    another site. `Origin: null` (a sandboxed frame, a file) is refused.
// 3. With no `Origin`, a browser's `Sec-Fetch-Site` must be `same-origin` or
//    `none` (an address typed in); `same-site` (another port) and `cross-site`
//    are refused. That covers what browsers send without an `Origin`: a picture,
//    a link followed from another site.
// 4. With neither, the request is not a browser's acting for a web page (curl,
//    a script): it is answered. Such a client can forge every header above, so
//    refusing it would protect nothing; the loopback-only address is what
//    limits it to this machine, where it could read the data folder anyway.
//
// `X-Forwarded-Host` and `Forwarded` are never read: the builder runs on one
// machine in v0, and serving it behind a proxy, or to other machines, needs a
// configured list of hosts that a later task adds.

const thisMachine = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type OriginCheck =
  | { ok: true }
  /** `reason` is for the server's log: which rule refused it. */
  | { ok: false; reason: string };

const refuse = (reason: string): OriginCheck => ({ ok: false, reason });

/** `host` ("localhost:3000") as a URL's host on `protocol`: lowercase, with a default port left out. */
function normalHost(host: string, protocol: string): string | undefined {
  try {
    const url = new URL(`${protocol}//${host}`);
    // A Host header is a host and a port, nothing else.
    if (url.username !== "" || url.password !== "" || url.pathname !== "/") return undefined;
    if (url.search !== "" || url.hash !== "") return undefined;
    return url.host;
  } catch {
    return undefined;
  }
}

/** Whether a request with these headers, sent to `url`, comes from this machine and the builder's own pages. */
export function checkOrigin(headers: Headers, url: string): OriginCheck {
  // Node always passes the Host header on; the request's own address is used only without one.
  const host = headers.get("host") ?? new URL(url).host;
  const sentTo = normalHost(host, "http:");
  if (sentTo === undefined) return refuse("host unreadable");
  if (!thisMachine.has(new URL(`http://${sentTo}`).hostname))
    return refuse("host not this machine");

  const origin = headers.get("origin");
  if (origin !== null) {
    let from: URL;
    try {
      from = new URL(origin);
    } catch {
      return refuse("origin unreadable");
    }
    if (from.protocol !== "http:" && from.protocol !== "https:") return refuse("origin not http");
    if (from.host !== normalHost(host, from.protocol)) return refuse("origin is another site");
    return { ok: true };
  }

  const site = headers.get("sec-fetch-site");
  if (site === null || site === "same-origin" || site === "none") return { ok: true };
  return refuse(`sec-fetch-site ${site.slice(0, 20)}`);
}
