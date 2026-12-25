import React, { useState, useEffect } from 'react'
import * as AvatarPrimitive from '@radix-ui/react-avatar'
import { cn, getInitials } from '@/lib/utils'
import { normalizeAssetUrl, resolveBrandLogoFallback } from '@/lib/companyLogo'

interface AvatarProps {
  src?: string | null
  name?: string
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
  fallbackClassName?: string
}

const sizeMap = {
  xs: 'h-6 w-6 text-xs',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
}

export function Avatar({ src, name, size = 'md', className, fallbackClassName }: AvatarProps) {
  return (
    <AvatarPrimitive.Root
      className={cn(
        'relative flex shrink-0 overflow-hidden rounded-full',
        sizeMap[size],
        className
      )}
    >
      {src && (
        <AvatarPrimitive.Image
          src={src}
          alt={name || 'Avatar'}
          className="aspect-square h-full w-full object-cover"
        />
      )}
      <AvatarPrimitive.Fallback
        className={cn(
          'flex h-full w-full items-center justify-center rounded-full bg-primary-100 text-primary-800 font-semibold',
          fallbackClassName
        )}
      >
        {name ? getInitials(name) : '?'}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  )
}

// ─── Company Logo (Resilient with brand & monogram fallback) ────────────────

export interface CompanyLogoProps {
  logo?: string | null
  name: string
  className?: string
  imgClassName?: string
  fallbackClassName?: string
  fallbackText?: string
  fallbackIcon?: React.ReactNode
  loading?: 'lazy' | 'eager'
}

export function CompanyLogo({
  logo,
  name,
  className,
  imgClassName,
  fallbackClassName,
  fallbackText,
  fallbackIcon,
  loading = 'lazy',
}: CompanyLogoProps) {
  const normalizedLogo = normalizeAssetUrl(logo)
  const brandFallback = resolveBrandLogoFallback(name)
  const [src, setSrc] = useState(normalizedLogo)
  const [failed, setFailed] = useState(!normalizedLogo)

  useEffect(() => {
    setSrc(normalizedLogo)
    setFailed(!normalizedLogo)
  }, [normalizedLogo])

  const handleError = () => {
    if (brandFallback && src !== brandFallback) {
      setSrc(brandFallback)
    } else {
      setFailed(true)
    }
  }

  if (!failed && src) {
    return (
      <div
        className={cn(
          'relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-white p-1',
          className
        )}
      >
        <img
          src={src}
          alt={name}
          loading={loading}
          decoding="async"
          onError={handleError}
          className={cn('h-full w-full object-contain select-none', imgClassName)}
        />
      </div>
    )
  }

  const label = fallbackText ?? (getInitials(name || 'C').slice(0, 2) || 'C')

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold select-none',
        fallbackClassName ?? className
      )}
    >
      {fallbackIcon ?? label}
    </div>
  )
}

// ─── Company Logo Avatar ────────────────────────────────────────────────────

export function CompanyAvatar({
  logo,
  name,
  size = 'md',
  className,
}: {
  logo?: string | null
  name: string
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}) {
  return (
    <CompanyLogo
      logo={logo}
      name={name}
      className={cn('border-gray-100', sizeMap[size], className)}
      fallbackClassName={cn(
        'border border-gray-100 bg-gradient-to-br from-primary-100 to-primary-200 text-primary-800',
        sizeMap[size],
        className
      )}
      fallbackText={getInitials(name || 'C').slice(0, 2)}
    />
  )
}
