import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Verify Identity | ASHVANCE TECH',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function VerifyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
