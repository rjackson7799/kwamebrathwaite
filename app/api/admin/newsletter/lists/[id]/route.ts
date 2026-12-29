import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { newsletterDb } from '@/lib/newsletter/db'
import { adminRoute, UserError } from '@/lib/newsletter/http'

// DELETE /api/admin/newsletter/lists/:id - delete a list and its contacts.
// Do-not-email records and past send results are kept.
export const DELETE = adminRoute(async (_request, { user, params }) => {
  if (!z.string().uuid().safeParse(params.id).success) throw new UserError('List not found', 404)
  const { data, error } = await newsletterDb()
    .from('newsletter_lists').delete().eq('id', params.id).select('id, name')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new UserError('List not found', 404)
  if (user.email) await logActivity(user.email, 'delete', 'newsletter_list', data[0].id, data[0].name)
  return successResponse({ deleted: true })
})
