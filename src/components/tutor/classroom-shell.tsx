import { Caveat } from "next/font/google";

const hand = Caveat({
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600", "700"],
  variable: "--font-hand",
  display: "swap",
});

export function ClassroomShell({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${hand.variable} h-dvh overflow-hidden bg-[#f7f5f0] text-[#2c2a26]`}>{children}</div>
  );
}
