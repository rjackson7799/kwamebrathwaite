export class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message)
  }
}

/** Fetches an admin endpoint and returns its data, or throws a message fit to show. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let json
  try {
    const res = await fetch(`/api/admin/${path}`, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    json = await res.json()
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.')
  }
  if (!json.success) throw new ApiError(json.error?.message ?? 'Something went wrong.', json.error?.code)
  return json.data as T
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

export const inputClass =
  'w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-black'
export const primaryButton =
  'px-4 py-2 bg-black text-white text-sm font-medium rounded-md hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed'
export const secondaryButton =
  'px-4 py-2 border border-gray-300 text-gray-700 bg-white text-sm font-medium rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed'
export const cardClass = 'bg-white border border-gray-200 rounded-lg p-6'

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}
