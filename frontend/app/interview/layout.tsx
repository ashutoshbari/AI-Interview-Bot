import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Live AI Interview Session | ASHVANCE TECH',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function InterviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
