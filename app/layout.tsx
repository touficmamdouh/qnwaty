import type { Metadata } from 'next';
import './fonts.css';
import './globals.css';
export const metadata: Metadata = {
  metadataBase: new URL('https://qanaaty-library-t9.doubleyew9.chatgpt.site'),
  title: 'قنواتي | مكتبتك على الويب',
  description: 'قنواتك المفضلة وفيديوهاتك وقوائم المشاهدة، في مكتبة شخصية متزامنة بين أجهزتك.',
  robots: { index: false, follow: false },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar" dir="rtl"><body>{children}</body></html>;
}
