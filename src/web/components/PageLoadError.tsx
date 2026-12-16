/** Shown instead of the router's developer screen when a page can't load (usually a dropped connection). */
export function PageLoadError() {
  return (
    <div className="wrap py-10">
      <p className="text-lg">This page didn&apos;t load. Try again, and check your connection if it keeps happening.</p>
      <button type="button" className="btn-primary mt-4" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}
