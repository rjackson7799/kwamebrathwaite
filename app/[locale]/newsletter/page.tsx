import { getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { NewsletterSignupForm } from '@/components/features/newsletter/NewsletterSignupForm'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('newsletterSignup')
  return { title: t('title'), description: t('body') }
}

export default async function NewsletterSignupPage() {
  const t = await getTranslations('newsletterSignup')
  return (
    <div className="container-page section-spacing">
      <div className="max-w-2xl mx-auto py-16 md:py-24">
        <h1 className="font-heading text-4xl md:text-5xl font-light leading-tight mb-6 text-black dark:text-[#F0F0F0]">
          {t('title')}
        </h1>
        <p className="text-lg leading-[1.8] text-gray-body dark:text-[#C0C0C0] mb-10">{t('body')}</p>
        <NewsletterSignupForm />
      </div>
    </div>
  )
}
