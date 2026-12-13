import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col items-center gap-1 text-center">
          <Link href="/" className="font-serif text-xl font-semibold tracking-tight">
            Job Hunter
          </Link>
          <p className="text-sm text-muted-foreground">Resume Modifier</p>
        </div>
        {children}
        <p className="text-center text-xs text-muted-foreground">
          Your resume is stored exactly as uploaded and only you can read it.
        </p>
      </div>
    </div>
  );
}
