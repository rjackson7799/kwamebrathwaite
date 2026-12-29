'use client'

import { useState, useRef, useCallback } from 'react'
import Image from 'next/image'
import { MediaBrowserModal } from './MediaBrowserModal'

interface ImageUploaderProps {
  bucket: 'artworks' | 'exhibitions' | 'press' | 'hero' | 'about' | 'archive' | 'newsletter'
  value?: string | null
  onChange: (url: string | null) => void
  onThumbnailChange?: (url: string | null) => void
  aspectRatio?: string
  maxSizeMB?: number
  disabled?: boolean
}

export function ImageUploader({
  bucket,
  value,
  onChange,
  onThumbnailChange,
  aspectRatio = '4/5',
  maxSizeMB = 10,
  disabled = false,
}: ImageUploaderProps) {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [showBrowser, setShowBrowser] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }, [])

  const uploadFile = async (file: File) => {
    setError(null)
    setUploading(true)

    try {
      // Validate file type
      if (!file.type.startsWith('image/')) {
        throw new Error('Please select an image file')
      }

      // Validate file size
      const sizeMB = file.size / (1024 * 1024)
      if (sizeMB > maxSizeMB) {
        throw new Error(`File size must be less than ${maxSizeMB}MB`)
      }

      // Step 1: Get a signed upload URL (tiny JSON request — no Vercel body limit)
      const urlRes = await fetch('/api/admin/media/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bucket, filename: file.name, contentType: file.type }),
      })
      const urlData = await urlRes.json()
      if (!urlData.success) {
        throw new Error(urlData.error?.message || 'Failed to get upload URL')
      }

      const { signedUrl, publicUrl } = urlData.data

      // Step 2: Upload directly to Supabase Storage (bypasses Vercel body size limit)
      const uploadRes = await fetch(signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      })
      if (!uploadRes.ok) {
        throw new Error('Failed to upload image')
      }

      onChange(publicUrl)
    } catch (err) {
      console.error('Upload error:', err)
      setError(err instanceof Error ? err.message : 'Failed to upload image')
    } finally {
      setUploading(false)
    }
  }

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setDragActive(false)

      if (disabled || uploading) return

      const file = e.dataTransfer.files?.[0]
      if (file) {
        uploadFile(file)
      }
    },
    [disabled, uploading]
  )

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      uploadFile(file)
    }
  }

  const handleRemove = () => {
    onChange(null)
    onThumbnailChange?.(null)
    if (inputRef.current) {
      inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      {value ? (
        // Image preview
        <div className="relative group">
          <div
            className="relative rounded-lg overflow-hidden bg-gray-100 border border-gray-200"
            style={{ aspectRatio }}
          >
            <Image
              src={value}
              alt="Uploaded image"
              fill
              className="object-cover"
              sizes="(max-width: 768px) 100vw, 400px"
            />
          </div>
          {!disabled && (
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-3 py-1.5 bg-white text-sm font-medium rounded-md hover:bg-gray-100"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={handleRemove}
                className="px-3 py-1.5 bg-red-600 text-white text-sm font-medium rounded-md hover:bg-red-700"
              >
                Remove
              </button>
            </div>
          )}
        </div>
      ) : (
        // Upload zone + Browse
        <div className="space-y-3">
          <div
            className={`
              relative border-2 border-dashed rounded-lg p-8
              flex flex-col items-center justify-center
              transition-colors cursor-pointer
              ${dragActive ? 'border-black bg-gray-50' : 'border-gray-300 hover:border-gray-400'}
              ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
            `}
            style={{ aspectRatio }}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() => !disabled && !uploading && inputRef.current?.click()}
          >
            {uploading ? (
              <div className="flex flex-col items-center gap-2">
                <div className="w-8 h-8 border-2 border-black border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-gray-500">Uploading...</p>
              </div>
            ) : (
              <>
                <UploadIcon className="w-10 h-10 text-gray-400 mb-3" />
                <p className="text-sm text-gray-600 text-center">
                  <span className="font-medium text-black">Click to upload</span> or drag and drop
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  PNG, JPG, WebP up to {maxSizeMB}MB
                </p>
              </>
            )}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => setShowBrowser(true)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
            >
              <BrowseIcon className="w-4 h-4" />
              Browse Media Library
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="text-sm text-red-600">{error}</p>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleChange}
        disabled={disabled || uploading}
        className="hidden"
      />

      <MediaBrowserModal
        open={showBrowser}
        onClose={() => setShowBrowser(false)}
        onSelect={(url) => {
          onChange(url)
          setError(null)
        }}
        bucket={bucket}
      />
    </div>
  )
}

function BrowseIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5z" />
    </svg>
  )
}

function UploadIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
    </svg>
  )
}
