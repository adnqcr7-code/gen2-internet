/**
 * Hash router for the GEN2 browser SPA.
 *
 * Routes (hash-based so the bridge needs no SPA fallback):
 *   #/                  home
 *   #/publish            publisher
 *   #/c/<cid>            content viewer
 *   #/explore[?q=…]     node content explorer
 *   #/peers              mirror + node settings
 *   #/identity           identity manager
 */

export type RouteName = 'home' | 'publish' | 'view' | 'explore' | 'peers' | 'identity' | 'site' | 'person' | 'watch';

export interface Route {
  name: RouteName;
  cid?: string;
  query?: string;
  did?: string;
  siteName?: string;
}

export function parseHash(hash: string): Route {
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  const [pathPart = '/', queryPart = ''] = clean.split('?');
  const params = new URLSearchParams(queryPart);
  const segments = pathPart.split('/').filter(Boolean);

  if (segments.length === 0) return { name: 'home' };
  const [first, second] = segments;
  if (first === 'publish') return { name: 'publish' };
  if (first === 'explore') return { name: 'explore', query: params.get('q') ?? '' };
  if (first === 'peers') return { name: 'peers' };
  if (first === 'identity') return { name: 'identity' };
  if (first === 'c' && typeof second === 'string' && second.length > 0) {
    return { name: 'view', cid: second };
  }
  if (first === 'site' && second && segments[2]) {
    return {
      name: 'site',
      did: decodeURIComponent(second),
      siteName: segments[2],
    };
  }
  if (first === 'watch' && second) return { name: 'watch', cid: second };
  if (first === 'person' && second) {
    return { name: 'person', did: decodeURIComponent(second) };
  }
  return { name: 'home' };
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'publish':
      return '#/publish';
    case 'view':
      return `#/c/${route.cid ?? ''}`;
    case 'explore':
      return route.query ? `#/explore?q=${encodeURIComponent(route.query)}` : '#/explore';
    case 'peers':
      return '#/peers';
    case 'identity':
      return '#/identity';
    case 'site':
      return `#/site/${encodeURIComponent(route.did ?? '')}/${route.siteName ?? ''}`;
    case 'person':
      return `#/person/${encodeURIComponent(route.did ?? '')}`;
    case 'watch':
      return `#/watch/${route.cid ?? ''}`;
  }
}

type RouteListener = (route: Route) => void;

/** Subscribe to hash changes; immediately fires with the current route. */
export function startRouter(listener: RouteListener): () => void {
  const fire = (): void => listener(parseHash(location.hash));
  window.addEventListener('hashchange', fire);
  fire();
  return () => window.removeEventListener('hashchange', fire);
}

/** Navigate without a full reload. */
export function navigate(route: Route): void {
  const href = routeHref(route);
  if (location.hash === href) {
    // Same hash: force a re-render for view routes.
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = href;
  }
}
