import { parseMetaTags } from "@/lib/extract/meta-parser";

describe("parseMetaTags", () => {
  it("extracts from Open Graph tags", () => {
    const html = `
      <html><head>
        <meta property="og:title" content="Software Engineer at Google" />
        <meta property="og:site_name" content="Google Careers" />
      </head><body></body></html>
    `;
    const result = parseMetaTags(html);
    expect(result.jobTitle).toBe("Software Engineer at Google");
    expect(result.company).toBe("Google Careers");
  });

  it("decodes HTML entities in Open Graph attributes from a common fragment", () => {
    const html = `
      <meta property="og:title" content="R&amp;D Engineer at Acme">
      <meta property="og:site_name" content="Acme &amp; Co">
    `;
    const result = parseMetaTags(html);
    expect(result.jobTitle).toBe("R&D Engineer at Acme");
    expect(result.company).toBe("Acme & Co");
  });

  it("extracts from JSON-LD structured data", () => {
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@type": "JobPosting",
            "title": "Product Manager",
            "hiringOrganization": { "name": "Meta" }
          }
        </script>
      </head><body></body></html>
    `;
    const result = parseMetaTags(html);
    expect(result.jobTitle).toBe("Product Manager");
    expect(result.company).toBe("Meta");
  });

  it("prefers JSON-LD fields over Open Graph fallbacks", () => {
    const html = `
      <html><head>
        <meta property="og:title" content="Other role">
        <meta property="og:site_name" content="Other company">
        <script type="application/ld+json">
          {"@type":"JobPosting","title":"Platform Engineer","hiringOrganization":{"name":"Example Inc"}}
        </script>
      </head><body></body></html>
    `;
    const result = parseMetaTags(html);
    expect(result.jobTitle).toBe("Platform Engineer");
    expect(result.company).toBe("Example Inc");
  });

  it("strips the company suffix from the <title> fallback", () => {
    const html = `
      <html><head><title>Data Analyst - Stripe</title></head><body></body></html>
    `;
    const result = parseMetaTags(html);
    expect(result.jobTitle).toBe("Data Analyst");
    expect(result.company).toBeNull();
  });

  it("reads a location value from the element after its label", () => {
    const html = `
      <div><strong>Location:</strong><span>New York, NY</span></div>
    `;
    const result = parseMetaTags(html);
    expect(result.location).toBe("New York, NY");
  });

  it("returns nulls for empty HTML", () => {
    const result = parseMetaTags("<html><head></head><body></body></html>");
    expect(result.jobTitle).toBeNull();
    expect(result.company).toBeNull();
  });
});
