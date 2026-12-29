export default function Loading() {
  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#111110]">
      <div className="h-16 border-b border-[#E4E0D8] dark:border-[#2E2D2A] px-6 flex items-center justify-between">
        <div className="h-6 w-28 rounded bg-[#E9E6DF] dark:bg-[#222220] animate-pulse" />
        <div className="h-8 w-20 rounded-md bg-[#E9E6DF] dark:bg-[#222220] animate-pulse" />
      </div>
      <div className="mx-auto max-w-6xl px-6 py-10 space-y-6">
        <div className="h-8 w-56 rounded bg-[#E9E6DF] dark:bg-[#222220] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-48 rounded-xl border border-[#E4E0D8] bg-white dark:border-[#2E2D2A] dark:bg-[#181817] animate-pulse"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
