import { describe, expect, it } from "vitest";

import { buildDocx } from "../src/lib/docx";
import type { ResumeData } from "../src/lib/types";

function resume(): ResumeData {
  return {
    contact: {
      fullName: "Katherine Johnson",
      headline: "Senior Analyst",
      location: "Hampton, VA",
      email: "katherine@example.com",
      phone: "",
      links: "",
    },
    summary: "Turns complex calculations into clear and reliable decisions.",
    hardSkills: ["Data analysis", "Python"],
    softSkills: ["Communication"],
    languages: ["English"],
    experience: [],
    projects: [],
    education: [],
  };
}

describe("DOCX export", () => {
  it("creates a valid Open Packaging ZIP with resume text and required Word parts", () => {
    const docx = buildDocx(resume());
    const source = Buffer.from(docx).toString("latin1");

    expect(Array.from(docx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(source).toContain("[Content_Types].xml");
    expect(source).toContain("word/document.xml");
    expect(source).toContain("Katherine Johnson");
    expect(source).toContain("Turns complex calculations into clear and reliable decisions.");
    expect(source).toContain("PK\u0005\u0006");
  });
});
