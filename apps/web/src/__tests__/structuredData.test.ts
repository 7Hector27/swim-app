import { describe, expect, it } from "vitest";

import {
  buildStructuredData,
  serializeStructuredData,
} from "../content/HomepageContent/structuredData";
import { siteLinks } from "../lib/siteLinks";

describe("homepage structured data", () => {
  const serialized = serializeStructuredData(buildStructuredData("https://example.test"));

  it("links Jason Guzman, the business and his Instagram on the configured domain", () => {
    const [business, coach] = JSON.parse(serialized)["@graph"];
    expect(business).toMatchObject({ name: "Axiom Aquatics", url: "https://example.test/" });
    expect(coach).toMatchObject({
      name: "Jason Guzman",
      worksFor: { "@id": business["@id"] },
      sameAs: [siteLinks.instagram.url],
    });
  });

  it("never publishes the placeholder phone number", () => {
    expect(serialized).not.toContain(siteLinks.phone.tel);
    expect(serialized).not.toContain("telephone");
  });

  it("cannot close its own script tag", () => {
    expect(serializeStructuredData({ name: "</script>" })).not.toContain("<");
  });
});
