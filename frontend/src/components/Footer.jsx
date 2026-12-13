export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-4 text-center text-sm text-slate-500 sm:flex-row sm:px-6 sm:text-left lg:px-8">
        <p>&copy; {year} Event Ticket Booking System</p>
        <p>Built with React, Vite &amp; Tailwind CSS</p>
      </div>
    </footer>
  );
}
