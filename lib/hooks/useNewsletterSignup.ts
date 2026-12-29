'use client'

import { useState, type FormEvent } from 'react'
import { useLocale } from 'next-intl'
import { useTurnstile, turnstileEnabled } from '@/components/ui/TurnstileField'

export type SignupStatus = 'idle' | 'success' | 'alreadySubscribed' | 'error' | 'rateLimited' | 'captcha'

/** Newsletter signup shared by the footer and /newsletter. */
export function useNewsletterSignup(honeypotId: string) {
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitStatus, setSubmitStatus] = useState<SignupStatus>('idle')
  // Turnstile only loads once someone starts using the form, not on every page
  // view (the footer is on every page).
  const [turnstileArmed, setTurnstileArmed] = useState(false)
  const turnstile = useTurnstile()
  const locale = useLocale()
  const canSubmit = !turnstileEnabled || (turnstileArmed && turnstile.ready)
  const armTurnstile = () => setTurnstileArmed(true)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email || isSubmitting) return
    if (!canSubmit) {
      // Submitted before the check finished (e.g. Enter on an autofilled
      // field). Arm it; the button shows "Getting ready" until it can send.
      armTurnstile()
      return
    }

    setIsSubmitting(true)
    setSubmitStatus('idle')

    try {
      const honeypot = (document.getElementById(honeypotId) as HTMLInputElement)?.value || ''
      const response = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, locale, website: honeypot, turnstileToken: turnstile.token }),
      })

      if (response.status === 403) {
        setSubmitStatus('captcha')
      } else if (response.status === 429) {
        setSubmitStatus('rateLimited')
      } else if (response.ok) {
        const data = await response.json()
        setSubmitStatus(data.data?.alreadySubscribed ? 'alreadySubscribed' : 'success')
        setEmail('')
      } else {
        setSubmitStatus('error')
      }
    } catch {
      setSubmitStatus('error')
    } finally {
      setIsSubmitting(false)
      turnstile.reset()
    }
  }

  return {
    email, setEmail, isSubmitting, submitStatus, turnstile, turnstileArmed, armTurnstile, canSubmit, handleSubmit,
  }
}
