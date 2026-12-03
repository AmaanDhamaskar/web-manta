// The home page until the builder's own home (M4) takes its place: what the
// builder is for, and that it is not ready yet.
export default function HomePage() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-1 px-4 py-10 sm:px-6">
      <h1 className="text-large font-semibold text-fg-strong">Website Builder</h1>
      <p className="text-body text-fg">
        This is where you&rsquo;ll describe your website, watch it take shape and make it yours. It
        isn&rsquo;t ready yet.
      </p>
    </main>
  );
}
