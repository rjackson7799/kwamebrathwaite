'use client'

import { useTranslations } from 'next-intl'
import { TurnstileField } from '@/components/ui/TurnstileField'
import { useNewsletterSignup } from '@/lib/hooks/useNewsletterSignup'

export function NewsletterSignupForm() {
  const t = useTranslations('newsletterSignup')
  const tFooter = useTranslations('footer.newsletter')
  const tTurnstile = useTranslations('turnstile')
  const signup = useNewsletterSignup('signup-website')
  const { submitStatus: status } = signup
  const failed = status === 'error' || status === 'rateLimited' || status === 'captcha'

  return (
    <div>
      <form
        onSubmit={signup.handleSubmit} onFocus={signup.armTurnstile} onPointerDown={signup.armTurnstile}
        className="max-w-md"
      >
        <label htmlFor="signup-email" className="block mb-3 text-sm text-gray-body dark:text-[#C0C0C0]">
          {t('emailLabel')}
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="signup-email" type="email" required autoComplete="email" value={signup.email}
            onChange={(e) => signup.setEmail(e.target.value)} disabled={signup.isSubmitting}
            className="flex-1 px-4 py-3 bg-transparent border border-gray-400 dark:border-[#666666] text-black dark:text-[#F0F0F0]"
          />
          {/* Honeypot field for spam protection */}
          <input type="text" name="website" id="signup-website" tabIndex={-1} autoComplete="off" style={{ display: 'none' }} />
          <button
            type="submit" disabled={signup.isSubmitting || (signup.turnstileArmed && !signup.canSubmit)}
            className="bg-black text-white dark:bg-[#F0F0F0] dark:text-black px-8 py-3 text-sm uppercase tracking-[0.15em] hover:opacity-80 disabled:opacity-50"
          >
            {signup.turnstileArmed && !signup.canSubmit ? tTurnstile('preparing') : tFooter('subscribe')}
          </button>
        </div>
      </form>
      {signup.turnstileArmed && <TurnstileField {...signup.turnstile.fieldProps} theme="auto" className="mt-3" />}
      {status !== 'idle' && (
        <p role={failed ? 'alert' : 'status'} className={`mt-4 ${failed ? 'text-red-700 dark:text-red-400' : 'text-black dark:text-[#F0F0F0]'}`}>
          {status === 'captcha' ? tTurnstile('rejected') : tFooter(status)}
        </p>
      )}
    </div>
  )
}
