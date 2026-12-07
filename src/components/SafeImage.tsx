import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';

export function SafeImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className={`${className} bg-gradient-to-br from-[#14213D] to-[#0F9D92] flex flex-col items-center justify-center text-white p-4`}
      >
        <Building2 className="w-8 h-8 opacity-80 mb-2" aria-hidden="true" />
        <span className="text-xs font-medium text-center opacity-90">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
