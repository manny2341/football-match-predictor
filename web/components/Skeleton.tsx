export function Skeleton({
  className = "",
  width,
  height,
}: {
  className?: string;
  width?: string | number;
  height?: string | number;
}) {
  return (
    <div
      className={`skeleton ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}

export function PickCardSkeleton() {
  return (
    <div className="card p-4 flex items-center justify-between gap-4">
      <div className="flex-1 space-y-2">
        <Skeleton height={14} width="40%" />
        <Skeleton height={12} width="60%" />
      </div>
      <Skeleton height={40} width={64} className="rounded-lg" />
    </div>
  );
}

export function PickListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <PickCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="card p-6 space-y-3">
      <Skeleton height={12} width={80} />
      <Skeleton height={32} width={120} />
      <Skeleton height={10} width={140} />
    </div>
  );
}

export function MatchCardSkeleton() {
  return (
    <div className="card p-4 space-y-3">
      <Skeleton height={10} width={80} />
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 flex-1">
          <Skeleton height={32} width={32} className="rounded-full" />
          <Skeleton height={14} width="60%" />
        </div>
        <Skeleton height={14} width={40} />
        <div className="flex items-center gap-2 flex-1 justify-end">
          <Skeleton height={14} width="60%" />
          <Skeleton height={32} width={32} className="rounded-full" />
        </div>
      </div>
    </div>
  );
}
