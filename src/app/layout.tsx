import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'KDP Image Variant Studio',
  description: 'Standalone senior-friendly KDP coloring-book image generation workspace.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="light" suppressHydrationWarning>
    <head>
      <script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=localStorage.getItem('kdp-studio-theme')==='dark'?'dark':'light'}catch{}" }} />
    </head>
    <body>{children}</body>
  </html>;
}
