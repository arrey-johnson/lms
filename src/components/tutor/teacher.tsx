import Image from "next/image";

export function Teacher({ speaking }: { speaking: boolean }) {
  return (
    <div className="tutor-teacher h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#f7f5f0] shadow-sm ring-2 ring-white" aria-hidden>
      <Image
        key={speaking ? "talking" : "still"}
        src={speaking ? "/tutor/teacher.gif" : "/tutor/teacher.png"}
        alt=""
        width={speaking ? 480 : 1024}
        height={speaking ? 393 : 844}
        unoptimized={speaking}
        className="tutor-teacher-figure h-full w-full max-w-none object-cover"
      />
      <style>{`
        .tutor-teacher-figure {
          transform: scale(2.2);
          transform-origin: 39% 22%;
        }
      `}</style>
    </div>
  );
}
