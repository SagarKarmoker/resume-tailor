import type { Metadata } from "next";

import { LandingPage } from "@/components/marketing/landing-page";

export const metadata: Metadata = {
  title: "Tailor your resume without losing its format",
  description:
    "Upload the resume you already use, paste a job posting, and get the same document back with the changes marked before you download.",
};

export default function HomePage() {
  return <LandingPage />;
}
