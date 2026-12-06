import type { MiddlewareHandler } from 'hono';

/**
 * The server binds to 127.0.0.1, so only this computer can connect to it. A
 * web browser on this computer can, though, on behalf of any page it has
 * open. Two ways a page from somewhere else gets a request in:
 *
 * - It posts straight at http://localhost:<port>. The browser sends a body
 *   typed text/plain without asking first, and the routes parse JSON
 *   whatever the type. Such a request names the page it came from in
 *   `Origin`.
 * - DNS rebinding: its own domain is pointed at 127.0.0.1, so the browser
 *   treats this server as that site and lets the page read the answers too.
 *   Such a request is addressed, in `Host`, to that domain.
 *
 * So a request is answered only if it is addressed to this computer by a
 * loopback name, and, when the browser says which page sent it, that page
 * was itself served from this computer.
 *
 * The page's port is not compared with the address's. In development the
 * page is Vite's (5173) and Vite's proxy re-addresses its requests to the
 * API's own port, so the two differ for the game's own requests. Nothing is
 * given up by that: a program on this computer can reach the port without
 * a browser at all.
 */
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

const NOT_ADDRESSED_HERE = 'this server answers only requests addressed to localhost';
const NOT_A_LOCAL_PAGE = 'this server answers only pages served from this computer';

/** The name in a Host header (`name` or `name:port`), or null if it is
 *  anything a URL would read as more than that: a path, a user, a query. */
function hostName(host: string): string | null {
  if (!/^[A-Za-z0-9.\-[\]:]+$/.test(host)) return null;
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/** Why a request is refused, or null if it is answered. `addressedTo` is
 *  the Host the request named; `origin` is the Origin header, if any. */
export function refusal(addressedTo: string, origin: string | undefined): string | null {
  const name = hostName(addressedTo);
  if (name === null || !LOOPBACK_NAMES.has(name)) return NOT_ADDRESSED_HERE;
  if (origin === undefined) return null;

  let page: URL;
  try {
    page = new URL(origin);
  } catch {
    // Includes the literal "null" a sandboxed or file:// page sends.
    return NOT_A_LOCAL_PAGE;
  }
  const isWebPage = page.protocol === 'http:' || page.protocol === 'https:';
  return isWebPage && LOOPBACK_NAMES.has(page.hostname) ? null : NOT_A_LOCAL_PAGE;
}

/** Refuses, with a 403 that says nothing about the database, any request
 *  that {@link refusal} would not answer. */
export const localOnly: MiddlewareHandler = async (c, next) => {
  // A real request always carries Host (the Node adapter builds the URL from
  // it). `app.request('/path')` in tests carries none; its URL is localhost.
  const addressedTo = c.req.header('host') ?? new URL(c.req.url).host;
  const reason = refusal(addressedTo, c.req.header('origin'));
  if (reason !== null) return c.json({ error: reason }, 403);
  return next();
};
