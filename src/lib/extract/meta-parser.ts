import { isTag } from "domhandler";
import { findAll, nextElementSibling, textContent } from "domutils";
import { parse, serialize } from "parse5";
import { adapter } from "parse5-htmlparser2-tree-adapter";

export interface ParseResult {
  jobTitle: string | null;
  company: string | null;
  location: string | null;
}

const locationLabelTags = new Set(["strong", "b", "dt", "label", "span"]);
const metadataTags = new Set(["script", "meta", "title", ...locationLabelTags]);

export function parseMetaTags(html: string): ParseResult {
  const document = parse(html, { treeAdapter: adapter });
  const metadata = findAll((element) => metadataTags.has(element.name), document.children);
  const title = metadata
    .filter((element) => element.name === "title")
    .map(textContent)
    .join("")
    .trim();
  let jobTitle: string | null = null;
  let company: string | null = null;
  let location: string | null = null;

  // Try JSON-LD first (most structured)
  for (const element of metadata) {
    if (element.name !== "script" || element.attribs.type?.toLowerCase() !== "application/ld+json") continue;
    try {
      const data = JSON.parse(serialize(element, { treeAdapter: adapter }));
      const posting = data["@type"] === "JobPosting" ? data : null;
      if (posting) {
        if (posting.title) jobTitle = posting.title;
        if (posting.hiringOrganization?.name) {
          company = posting.hiringOrganization.name;
        }
        if (posting.jobLocation) {
          const locations = Array.isArray(posting.jobLocation) ? posting.jobLocation : [posting.jobLocation];
          const locParts = locations.map((loc: { address?: { addressLocality?: string; addressRegion?: string } }) => {
            const addr = loc.address;
            if (!addr) return null;
            return [addr.addressLocality, addr.addressRegion].filter(Boolean).join(", ");
          }).filter(Boolean);
          if (locParts.length) location = locParts.join("; ");
        }
      }
    } catch {
      // Invalid JSON, skip
    }
  }

  // Try Open Graph tags
  const openGraph = (property: string) =>
    metadata.find(
      (element) => element.name === "meta" && element.attribs.property === property,
    )?.attribs.content || null;
  if (!jobTitle) {
    jobTitle = openGraph("og:title");
  }
  if (!company) {
    company = openGraph("og:site_name");
  }

  // Fallback to <title>, stripping "in Location | Company" suffixes
  if (!jobTitle) {
    // Remove " | Company" or " - Company" suffix
    let titleFallback = title.replace(/\s*[|–—-]\s*[^|–—-]+$/, "").trim();
    // Remove " in Location" suffix
    titleFallback = titleFallback.replace(/\s+in\s+.+$/i, "").trim();
    if (titleFallback) jobTitle = titleFallback;
  }

  // Location fallback: look for "Location:" label in HTML
  if (!location) {
    for (const element of metadata) {
      if (!locationLabelTags.has(element.name)) continue;
      const text = textContent(element).trim();
      if (/^(Location|Locations|Multiple Locations):?$/i.test(text)) {
        // The value might be a text node right after the label element
        const parent = element.parent;
        const parentText = parent && isTag(parent) ? textContent(parent).trim() : "";
        const match = parentText.match(/(?:Location|Locations|Multiple Locations):?\s*(.+)/i);
        if (match && match[1].length < 100) {
          location = match[1].trim();
          break;
        }
        // Or in the next sibling element
        const next = nextElementSibling(element);
        const val = next ? textContent(next).trim() : "";
        if (val && val.length < 100) {
          location = val;
          break;
        }
      }
    }
  }

  // Location fallback: parse from title tag "Job Title in Location | Company"
  if (!location) {
    const inMatch = title.match(/\bin\s+(.+?)(?:\s*\||\s*[-–—]|\s*$)/i);
    if (inMatch && inMatch[1].length < 80) {
      location = inMatch[1].trim();
    }
  }

  return { jobTitle, company, location };
}
