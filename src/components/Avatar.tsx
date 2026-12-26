import { useState } from 'react';
import { Building2, MapPin, Car, CreditCard, Landmark } from 'lucide-react';
import { EntityCore } from '../types/schema';
import { STATUS_META } from '../data/presets';
import { getInitials } from '../utils/text';

interface AvatarProps {
  core: EntityCore;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'rounded-square';
  showRing?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<string, { box: string; text: string; icon: number }> = {
  xs: { box: 'w-8 h-8', text: 'text-xs', icon: 14 },
  sm: { box: 'w-11 h-11', text: 'text-sm', icon: 18 },
  md: { box: 'w-16 h-16', text: 'text-lg', icon: 24 },
  lg: { box: 'w-20 h-20', text: 'text-xl', icon: 28 },
  xl: { box: 'w-full aspect-square max-w-[260px]', text: 'text-5xl', icon: 56 },
};

export function Avatar({
  core,
  size = 'md',
  shape = 'rounded-square',
  showRing = true,
  className = '',
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const spec = SIZE_CLASSES[size];
  const radiusClass = shape === 'circle' ? 'rounded-full' : size === 'xl' ? 'rounded-2xl' : 'rounded-xl';
  const statusMeta = STATUS_META[core.status] || STATUS_META.active;
  const ringClass = showRing
    ? `ring-2 ring-offset-2 ring-offset-white ${statusMeta.ringClass}`
    : 'border border-slate-200';

  const hasValidPhoto = Boolean(core.photo) && !imgFailed;

  if (hasValidPhoto) {
    return (
      <div
        className={`${spec.box} ${radiusClass} ${ringClass} overflow-hidden bg-slate-100 shrink-0 ${className}`}
      >
        <img
          src={core.photo}
          alt={core.name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-top select-none"
          draggable={false}
        />
      </div>
    );
  }

  // Polished SVG monogram / domain icon fallback
  const isCompany = core.type === 'company';
  const isLocation = core.type === 'location';
  const isVehicle = core.type === 'vehicle';
  const isAccount = core.type === 'account';
  const isAsset = core.type === 'asset';

  const bgStyle = isCompany
    ? 'bg-gradient-to-br from-[#0f1f3d] to-[#1e3a6d] text-[#e5cfa0]'
    : isLocation
    ? 'bg-gradient-to-br from-slate-700 to-slate-900 text-slate-100'
    : isVehicle
    ? 'bg-gradient-to-br from-sky-800 to-sky-950 text-sky-100'
    : isAccount
    ? 'bg-gradient-to-br from-emerald-800 to-emerald-950 text-emerald-100'
    : isAsset
    ? 'bg-gradient-to-br from-[#7c5819] to-[#b48a3e] text-[#fff8eb]'
    : core.status === 'suspect'
    ? 'bg-gradient-to-br from-amber-900 to-amber-700 text-amber-50'
    : core.status === 'deceased'
    ? 'bg-gradient-to-br from-slate-600 to-slate-500 text-slate-100'
    : 'bg-gradient-to-br from-[#13284f] to-[#274478] text-[#f6eedd]';

  return (
    <div
      className={`${spec.box} ${radiusClass} ${ringClass} ${bgStyle} flex items-center justify-center shrink-0 select-none ${className}`}
      aria-label={core.name}
    >
      {isCompany ? (
        <Building2 size={spec.icon} strokeWidth={1.6} />
      ) : isLocation ? (
        <MapPin size={spec.icon} strokeWidth={1.6} />
      ) : isVehicle ? (
        <Car size={spec.icon} strokeWidth={1.6} />
      ) : isAccount ? (
        <CreditCard size={spec.icon} strokeWidth={1.6} />
      ) : isAsset ? (
        <Landmark size={spec.icon} strokeWidth={1.6} />
      ) : (
        <span className={`${spec.text} font-bold tracking-tight`}>{getInitials(core.name)}</span>
      )}
    </div>
  );
}
