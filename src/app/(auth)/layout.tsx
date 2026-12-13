import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Link href="/" className="text-base font-semibold tracking-tight">
          Resume Modifier
        </Link>
        {children}
        <p className="text-xs text-muted-foreground">
          Your resume is stored exactly as uploaded and only you can read it.
        </p>
      </div>
    </div>
  );
}
