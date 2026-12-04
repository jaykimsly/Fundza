// next/link outside Next: a plain anchor, enough to render the app's view components to HTML.
import { createElement } from 'react';

export default function Link({ href, children, ...props }) {
  return createElement('a', { href: typeof href === 'string' ? href : String(href?.pathname ?? ''), ...props }, children);
}
