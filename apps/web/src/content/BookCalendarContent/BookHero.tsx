export default function BookHero() {
  return (
    <section
      aria-labelledby="book-hero-title"
      className="bg-section text-text-on-section px-page pt-6 pb-1 tablet:pt-10 desktop:pb-0"
    >
      <div className="mx-auto max-w-content">
        <h1
          id="book-hero-title"
          className="font-heading text-[1.75rem] leading-[1.1] tablet:text-[2rem] desktop:text-[2.5rem]"
        >
          Book a lesson.
        </h1>
        <p className="mt-1.5 text-[14px] text-text-secondary-on-section tablet:text-[16px]">
          Pick who, when and where.
        </p>
      </div>
    </section>
  );
}
