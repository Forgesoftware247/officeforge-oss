'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { isTypingTarget } from '@/lib/search-query.mjs';
import '@/app/a11y.css';
import Icon from '@/components/ui/Icon';

const LINKS = [
  { href: '/', label: 'Dashboard', icon: 'dashboard' },
  { href: '/tasks', label: 'Tasks', icon: 'checklist' },
  { href: '/pipeline', label: 'Pipeline', icon: 'pipeline' },
  { href: '/workspace', label: 'Workspace', icon: 'workspace' },
  { href: '/setup', label: 'Setup', icon: 'settings' },
  { href: '/search', label: 'Search', icon: 'search' },
];

export default function AppNav() {
  const path = usePathname();
  const router = useRouter();
  // "/" jumps to Search from anywhere (like Gmail, GitHub, Slack), unless the
  // user is typing in a field. The search box autofocuses on arrival.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      e.preventDefault();
      const box = document.querySelector<HTMLInputElement>('form[role="search"] input[name="q"]');
      if (box) box.focus();
      else router.push('/search');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);
  if (path === '/unlock' || path.startsWith('/unlock/')) return null;
  return (
    <>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <nav className="app-nav" aria-label="Oak Office">
      {LINKS.map((l) => {
        const active = l.href === '/' ? path === '/' : path.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}>
            <Icon name={l.icon} size={18} />
            <span>{l.label}</span>
          </Link>
        );
      })}
    </nav>
    </>
  );
}
