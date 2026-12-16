import { describe, expect, it } from "vitest";
import { submissionSchema } from "./projects";

const good = {
  projectName: "Aperture",
  about: "A tool for campus photographers.",
  why: "Students need a simple way to pay.",
  partnerIntegration: "Payment links and webhooks.",
  liveUrl: "https://aperture-website.example.workers.dev",
  presentationUrl: "https://drive.google.com/file/d/abc/view",
  githubUrl: "",
};

const problem = (patch: Partial<typeof good>) => {
  const r = submissionSchema.safeParse({ ...good, ...patch });
  return r.success ? null : r.error.issues[0];
};

describe("submission links", () => {
  it("accepts a live site with a Drive demo", () => {
    expect(problem({})).toBeNull();
  });

  it("refuses two links stuck together, the way a team pasted them", () => {
    for (const liveUrl of [
      "https://aperture-website.example.workers.devhttps//drive.google.com/file/d/1/view",
      "https://aperture-website.example.workers.devhttps://drive.google.com/file/d/1/view",
      "https://site.vercel.apphttp://other.com",
    ]) {
      const p = problem({ liveUrl });
      expect(p?.path).toEqual(["liveUrl"]);
      expect(p?.message).toBe("Your project link has two links stuck together. Put just one link here.");
    }
    expect(problem({ presentationUrl: "https://youtu.be/xhttps://loom.com/y" })?.path).toEqual(["presentationUrl"]);
    expect(problem({ githubUrl: "https://github.com/a/bhttps://github.com/c/d" })?.path).toEqual(["githubUrl"]);
  });

  it("refuses a video or Drive file as the project link", () => {
    for (const liveUrl of [
      "https://drive.google.com/file/d/1/view",
      "https://docs.google.com/presentation/d/1",
      "https://www.youtube.com/watch?v=1",
      "https://youtu.be/1",
      "https://www.loom.com/share/1",
      "https://vimeo.com/1",
    ]) {
      const p = problem({ liveUrl });
      expect(p?.path).toEqual(["liveUrl"]);
      expect(p?.message).toBe("Your project link should open your live app. Put videos and Google Drive files in the demo box.");
    }
  });

  it("keeps links that only mention http in the path or look like a blocked host", () => {
    expect(problem({ liveUrl: "https://myapp.vercel.app/?next=http" })).toBeNull();
    expect(problem({ liveUrl: "https://notyoutube.com" })).toBeNull();
    expect(problem({ liveUrl: "https://drive-app.netlify.app" })).toBeNull();
  });
});
