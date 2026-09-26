export default function UpdatesLoading() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 md:py-14" role="status" aria-label="Loading product updates">
      <div className="h-9 w-56 rounded-ds-sm bg-ds-hover animate-pulse" />
      <div className="mt-4 h-4 w-full max-w-xl rounded-ds-sm bg-ds-hover animate-pulse" />
      <div className="mt-8 space-y-4">
        {[0, 1, 2].map((item) => (
          <div key={item} className="h-40 rounded-2xl border border-ds-border bg-ds-raised animate-pulse" />
        ))}
      </div>
      <span className="sr-only">Loading product updates…</span>
    </div>
  );
}
