export default function HomePage() {
  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <span className="inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-indigo-700">
          Frontend Ready
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Event Ticket Booking System
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
          Application shell configured with React, Vite, Tailwind CSS, React
          Router, and Axios. Feature modules will be added in upcoming steps.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Responsive Layout
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Shared navigation bar, fluid main container, and footer across all
            screen sizes.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Client Routing
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Configured with React Router including a fallback 404 page for
            unknown routes.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:col-span-2 lg:col-span-1">
          <h2 className="text-base font-semibold text-slate-900">
            Axios API Client
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Centralized Axios instance connected via environment configuration.
          </p>
        </div>
      </div>
    </section>
  );
}
