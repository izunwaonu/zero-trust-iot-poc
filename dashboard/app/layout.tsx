import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Zero-Trust Blockchain IoT Gateway Dashboard',
  description: 'Master Thesis PoC — Edge Access Control & Traffic-Split Surveillance Monitor',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          backgroundColor: '#f4f6f9',
          color: '#111827',
        }}
      >
        {children}
      </body>
    </html>
  );
}
