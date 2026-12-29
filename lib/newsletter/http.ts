import { NextRequest, NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { requireAdmin } from '@/lib/api/admin'
import { errorResponse, ErrorCodes } from '@/lib/api/response'

type Params = Record<string, string>

/** An error whose message is safe and useful to show in the admin. */
export class UserError extends Error {
  constructor(message: string, readonly status = 400, readonly code: string = ErrorCodes.VALIDATION_ERROR) {
    super(message)
  }
}

/** Admin check and error handling shared by the newsletter admin routes. */
export function adminRoute(
  handler: (request: NextRequest, context: { user: User; params: Params }) => Promise<NextResponse>
) {
  return async (request: NextRequest, { params }: { params: Promise<Params> }) => {
    const { user, errorResponse: authError } = await requireAdmin(request)
    if (authError) return authError
    try {
      return await handler(request, { user: user!, params: (await params) ?? {} })
    } catch (error) {
      if (error instanceof UserError) return errorResponse(error.code, error.message, error.status)
      console.error(`newsletter admin ${request.method} ${request.nextUrl.pathname}:`, error)
      return errorResponse(ErrorCodes.INTERNAL_ERROR, 'Something went wrong. Please try again.', 500)
    }
  }
}

export async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    throw new UserError('Invalid request body')
  }
}
