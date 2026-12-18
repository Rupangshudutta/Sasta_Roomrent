import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Account deleted", robots: { index: false } };

export default function AccountDeletedPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-bold">Your account has been deleted</h1>
      <p className="text-muted max-w-md">
        Your personal details are removed and you have been signed out. You are welcome back any
        time with a new account.
      </p>
      <Link href="/" className="text-primary underline-offset-2 hover:underline">
        Go to the home page
      </Link>
    </main>
  );
}
