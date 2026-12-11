import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Candidate Assessment Scorecard | ASHVANCE TECH',
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function ReportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
