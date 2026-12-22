export const siteLinks: {
  instagram: { handle: string; url: string };
  email: string;
  /** Placeholder phone number used by the shared ContactBlock. The display
   *  string is human-formatted; the tel: URI is kept plain-digit alongside.
   *  TODO(pre-prod): swap in Jason's real business line before launch. See
   *  docs/legal-review.md pre-prod placeholders section. */
  phone: { display: string; tel: string };
  venmo: { handle: string; url: string };
  /** Replace with in-app booking URL when it ships. Null renders a /signup fallback. */
  booking: string | null;
} = {
  instagram: {
    handle: "@swimcoach_jason",
    url: "https://instagram.com/swimcoach_jason",
  },
  /** Swap for a business address before launch */
  email: "jasonalcidesguzman@gmail.com",
  phone: {
    display: "(949) 555-0123",
    tel: "+19495550123",
  },
  venmo: {
    handle: "@Jason-Guzman-18",
    url: "https://venmo.com/u/Jason-Guzman-18",
  },
  booking: null,
};
