export function Stamps({ stamps, needed }: { stamps: number; needed: number }) {
  return (
    <div
      role="img"
      aria-label={`${Math.min(stamps, needed)} of ${needed} stamps`}
      className="grid grid-cols-5 gap-2"
    >
      {Array.from({ length: needed }, (_, index) => (
        <span
          key={index}
          className={`flex aspect-square items-center justify-center rounded-full border-2 text-xl ${
            index < stamps
              ? "border-primary bg-primary text-primary-foreground"
              : "border-dashed text-muted-foreground"
          }`}
        >
          {index < stamps ? "★" : index + 1}
        </span>
      ))}
    </div>
  );
}
