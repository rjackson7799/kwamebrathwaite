'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/admin/newsletter/issues', label: 'Issues' },
  { href: '/admin/newsletter/templates', label: 'Templates' },
  { href: '/admin/newsletter', label: 'Subscribers' },
  { href: '/admin/newsletter/lists', label: 'Uploaded lists' },
  { href: '/admin/newsletter/do-not-email', label: 'Do not email' },
]

export function NewsletterTabs() {
  const pathname = usePathname()
  return (
    <nav aria-label="Newsletter sections" className="bg-white border-b border-gray-200 px-8 flex flex-wrap gap-x-6">
      {TABS.map(({ href, label }) => {
        const active = href === '/admin/newsletter' ? pathname === href : pathname.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`py-3 text-sm font-medium border-b-2 ${
              active ? 'border-black text-black' : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
