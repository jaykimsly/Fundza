// next/navigation outside Next.
export const useRouter = () => ({ push() {}, replace() {}, refresh() {} });
export const usePathname = () => '/';
export const useSearchParams = () => new URLSearchParams();
