type AvatarProps = { name?: string | null; src?: string | null; size?: number };

export default function Avatar({ name, src, size = 44 }: AvatarProps) {
  const initial = (name || 'F').trim().charAt(0).toUpperCase();
  return (
    <span className="fd-avatar" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase URLs */}
      {src ? <img src={src} alt="" /> : initial}
    </span>
  );
}
